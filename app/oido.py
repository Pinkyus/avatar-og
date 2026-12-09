#!/usr/bin/env python3
"""
El oido de og: un solo proceso con Whisper cargado, que

  1. transcribe lo que dices en la llamada (protocolo de siempre):
        stdin:  una ruta de audio por linea
        stdout: {"texto": "..."}            (una linea por ruta, en orden)

  2. escucha el microfono buscando "Oye og" / "Hey og" cuando main se lo pide:
        stdin:  {"cmd": "escuchar"} | {"cmd": "pausar"} | {"cmd": "salir"}
        stdout: {"evento": "estado", "escuchando": true|false}
                {"evento": "candidato", "gatillo": "oye og"}
                {"evento": "despertar", "texto": "Oye og, ¿que hora es?", "resto": "¿que hora es?"}
                {"evento": "rechazado", "texto": "Oye, ok."}
                {"evento": "error", "motivo": "falta-modelo" | "microfono" | "falta-paquete", "detalle": "..."}

El audio del microfono se procesa aqui mismo, en el PC: nada sale. En pausa el
microfono se cierra cuando termina la confirmacion en curso (hasta unos s). Detector: oido_detector.py.

Pruebas: OG_OIDO_FUENTE=<wav|npy>[;...] reemplaza el microfono por archivos
(tras OG_OIDO_FUENTE_ESPERA s, a velocidad real, y despues silencio).
Modelo Whisper: WHISPER_MODEL (por defecto "small").
"""
import json
import os
import queue
import sys
import threading
import time

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TQDM_DISABLE", "1")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8")

import numpy as np  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402

from oido_logica import BLOQUE, RATE, PROMPT_CONFIRMAR  # noqa: E402

PROMPT_LLAMADA = "Conversación de Davis con og, su asistente."

_salida = threading.Lock()
_whisper = threading.Lock()


def decir(d):
    with _salida:
        print(json.dumps(d, ensure_ascii=False), flush=True)


def log(m):
    print("oido: " + str(m), file=sys.stderr, flush=True)


modelo = WhisperModel(os.environ.get("WHISPER_MODEL", "small"), device="cpu", compute_type="int8")


def transcribir_ruta(ruta):
    try:
        with _whisper:
            segs, _ = modelo.transcribe(ruta, language="es", beam_size=3, vad_filter=True,
                                        initial_prompt=PROMPT_LLAMADA)
            return " ".join(s.text.strip() for s in segs).strip()
    except Exception as e:  # una frase mala no debe tumbar la llamada
        log(e)
        return ""


def transcribir_confirmar(audio):
    with _whisper:
        segs, _ = modelo.transcribe(audio, language="es", beam_size=3, vad_filter=False,
                                    condition_on_previous_text=False, without_timestamps=True,
                                    initial_prompt=PROMPT_CONFIRMAR)
        return " ".join(s.text.strip() for s in segs).strip()


# ───────────────────────── fuentes de audio ─────────────────────────
class FuenteMicrofono:
    """Microfono por defecto de Windows, 16 kHz mono, bloques de 50 ms."""

    def __init__(self):
        import sounddevice as sd
        self.sd = sd
        self.q = queue.Queue(maxsize=200)
        self.stream = sd.InputStream(samplerate=RATE, channels=1, dtype="float32", blocksize=BLOQUE,
                                     callback=self._cb)
        self.stream.start()

    def _cb(self, datos, frames, tiempo, estado):
        try:
            self.q.put_nowait(datos[:, 0].copy())
        except queue.Full:
            pass

    def leer(self, timeout=2.0):
        return self.q.get(timeout=timeout)

    def cerrar(self):
        try:
            self.stream.stop()
            self.stream.close()
        except Exception:
            pass


class FuenteArchivo:
    """Para pruebas: entrega archivos como si fueran el microfono."""

    def __init__(self, rutas, espera=1.0, velocidad=1.0):
        partes = [np.zeros(int(RATE * espera), dtype=np.float32)]
        for r in rutas:
            if r.endswith(".npy"):
                partes.append(np.load(r).astype(np.float32))
            else:
                from faster_whisper.audio import decode_audio
                partes.append(decode_audio(r, sampling_rate=RATE).astype(np.float32))
        self.audio = np.concatenate(partes)
        self.i = 0
        self.paso = BLOQUE / RATE / max(velocidad, 0.01)
        self.t = time.monotonic()
        self.rng = np.random.default_rng(0)

    def leer(self, timeout=2.0):
        self.t += self.paso
        espera = self.t - time.monotonic()
        if espera > 0:
            time.sleep(espera)
        if self.i + BLOQUE <= len(self.audio):
            b = self.audio[self.i:self.i + BLOQUE]
            self.i += BLOQUE
            return b
        return (self.rng.standard_normal(BLOQUE) * 0.001).astype(np.float32)

    def cerrar(self):
        pass


_archivo = None


def abrir_fuente():
    global _archivo
    f = os.environ.get("OG_OIDO_FUENTE")
    if f:
        # una sola fuente para todo el proceso: al volver de una pausa sigue
        # donde iba (un microfono no repite lo que ya oyo)
        if _archivo is None:
            _archivo = FuenteArchivo([x for x in f.split(";") if x], float(os.environ.get("OG_OIDO_FUENTE_ESPERA", "1")),
                                     float(os.environ.get("OG_OIDO_FUENTE_VELOCIDAD", "1")))
        _archivo.t = time.monotonic()
        return _archivo
    return FuenteMicrofono()


# ───────────────────────── escucha ─────────────────────────
class Escucha:
    def __init__(self):
        self.hilo = None
        self.parar = threading.Event()
        self.vosk = None

    @property
    def activa(self):
        return self.hilo is not None and self.hilo.is_alive()

    def _preparar_detector(self):
        if self.vosk:
            return True
        try:
            import vosk  # noqa: F401
        except ImportError:
            decir({"evento": "error", "motivo": "falta-paquete", "detalle": "vosk"})
            return False
        import preparar
        carpeta = preparar.ruta_modelo("vosk-model-small-es-0.42")
        if not os.path.isfile(os.path.join(carpeta, preparar.MARCA)):
            decir({"evento": "error", "motivo": "falta-modelo", "detalle": carpeta})
            return False
        from oido_detector import cargar_vosk
        self.vosk = cargar_vosk(carpeta)
        return True

    def empezar(self):
        if self.activa:
            decir({"evento": "estado", "escuchando": True})
            return
        if not self._preparar_detector():
            decir({"evento": "estado", "escuchando": False})
            return
        # evento propio por hilo: si un hilo viejo sigue confirmando con Whisper
        # tras una pausa (join con timeout), no revive ni comparte estado
        self.parar = threading.Event()
        self.hilo = threading.Thread(target=self._correr, args=(self.parar,), daemon=True)
        self.hilo.start()
        decir({"evento": "estado", "escuchando": True})

    def detener(self):
        if self.activa:
            self.parar.set()
            self.hilo.join(timeout=5)
        self.hilo = None
        decir({"evento": "estado", "escuchando": False})

    def _correr(self, parar):
        from oido_detector import Detector, GatilloVosk
        detector = Detector(GatilloVosk(self.vosk), transcribir_confirmar)
        espera = 2
        while not parar.is_set():
            try:
                fuente = abrir_fuente()
            except Exception as e:
                decir({"evento": "error", "motivo": "microfono", "detalle": str(e)[:200]})
                if parar.wait(espera):
                    return
                espera = min(espera * 2, 60)
                continue
            espera = 2
            detector.reiniciar()
            try:
                while not parar.is_set():
                    try:
                        b = fuente.leer(timeout=2.0)
                    except queue.Empty:
                        raise RuntimeError("el microfono dejo de mandar audio")
                    for e in detector.alimentar(b):
                        if parar.is_set():      # pausado mientras Whisper confirmaba
                            break
                        if e[0] == "candidato":
                            decir({"evento": "candidato", "gatillo": e[1]})
                        elif e[0] == "despertar":
                            decir({"evento": "despertar", "texto": e[1], "resto": e[2]})
                        elif e[0] == "rechazado":
                            decir({"evento": "rechazado", "texto": e[1]})
            except Exception as e:  # se desenchufo el microfono, cambio el dispositivo...
                decir({"evento": "error", "motivo": "microfono", "detalle": str(e)[:200]})
                parar.wait(1)
            finally:
                fuente.cerrar()


def main():
    escucha = Escucha()
    decir({"listo": True})
    for linea in sys.stdin:
        linea = linea.strip()
        if not linea:
            continue
        if linea.startswith("{"):
            try:
                cmd = json.loads(linea).get("cmd")
            except ValueError:
                continue
            if cmd == "escuchar":
                escucha.empezar()
            elif cmd == "pausar":
                escucha.detener()
            elif cmd == "salir":
                break
            continue
        decir({"texto": transcribir_ruta(linea)})
    escucha.parar.set()


if __name__ == "__main__":
    main()
