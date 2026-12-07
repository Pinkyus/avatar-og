"""Pruebas de oido.py como proceso: protocolo viejo + escuchar "Oye og".

Usa una fuente de archivo (OG_OIDO_FUENTE) en vez del microfono, y los clips
del corpus (pruebas/corpus.py; se generan solos si faltan, necesita internet
la primera vez). Carga Whisper de verdad: tarda un poco.
"""
import json
import os
import queue
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import wave

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(AQUI, "..")
sys.path.insert(0, AQUI)
sys.path.insert(0, APP)

import corpus  # noqa: E402

TMP = tempfile.mkdtemp(prefix="og-oido-")


def clip(nombre, texto, voz="es-CL-CatalinaNeural"):
    a = corpus._clip(nombre, texto, voz)
    return corpus.enmarcar(a)


def guardar(nombre, audio):
    r = os.path.join(TMP, nombre)
    if r.endswith(".npy"):
        np.save(r, audio)
    else:
        with wave.open(r, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
    return r


POSITIVO = guardar("positivo.npy", clip("pos_oye_og_hora__es-CL-CatalinaNeural", "Oye og, ¿qué hora es?"))
NEGATIVO = guardar("negativo.npy", np.concatenate([clip("neg_oye_hoy_no__es-CL-CatalinaNeural", "Oye, hoy no."),
                                                   clip("neg_hola__es-CL-CatalinaNeural", "Hola, ¿cómo estás?")]))
FRASE_WAV = guardar("frase.wav", clip("neg_hola__es-CL-CatalinaNeural", "Hola, ¿cómo estás?"))


class Oido:
    def __init__(self, **env):
        e = dict(os.environ)
        e.update({k: str(v) for k, v in env.items()})
        self.p = subprocess.Popen([sys.executable, os.path.join(APP, "oido.py")], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", env=e)
        self.q = queue.Queue()
        threading.Thread(target=self._leer, daemon=True).start()
        self.esperar(lambda m: m.get("listo"), 120)

    def _leer(self):
        for linea in self.p.stdout:
            try:
                self.q.put(json.loads(linea))
            except ValueError:
                pass

    def esperar(self, cond, seg):
        fin = time.time() + seg
        vistos = []
        while time.time() < fin:
            try:
                m = self.q.get(timeout=max(0.05, fin - time.time()))
            except queue.Empty:
                break
            vistos.append(m)
            if cond(m):
                return m, vistos
        return None, vistos

    def escribir(self, s):
        self.p.stdin.write(s + "\n")
        self.p.stdin.flush()

    def cerrar(self):
        try:
            self.p.stdin.close()
            self.p.wait(timeout=15)
        except Exception:
            self.p.kill()
        self.p.stdout.close()


class PruebaOidoProceso(unittest.TestCase):
    def test_a_protocolo_viejo_transcribe_rutas(self):
        o = Oido()
        o.escribir(FRASE_WAV)
        m, _ = o.esperar(lambda m: "texto" in m, 60)
        o.cerrar()
        self.assertIsNotNone(m)
        self.assertIn("hola", m["texto"].lower())

    # Falla conocida: Whisper no transcribe "og" (escribe "O Jack"); ninguna config
    # llega a 75 % sin falsos. Ver docs/voz/evaluacion-despertar.md. Quitar al cambiar la palabra.
    @unittest.expectedFailure
    def test_b_escuchar_despierta_con_resto(self):
        # Depende del PROMPT_CONFIRMAR de oido_logica (lo elige la Tarea 3.3):
        # el segmentador entrega el clip entero (medido: no corta el inicio); con
        # "Conversacion de Davis con og..." Whisper small escribe "O Jack, ¿que
        # hora es?" (0 de 78 positivos del corpus confirman); con "Oye og." este
        # clip sale "Oye og, que hora es?" (33 de 78).
        o = Oido(OG_OIDO_FUENTE=POSITIVO, OG_OIDO_FUENTE_ESPERA="0.5")
        o.escribir(json.dumps({"cmd": "escuchar"}))
        est, _ = o.esperar(lambda m: m.get("evento") == "estado", 30)
        self.assertTrue(est and est["escuchando"], est)
        m, vistos = o.esperar(lambda m: m.get("evento") == "despertar", 40)
        o.cerrar()
        self.assertIsNotNone(m, vistos)
        self.assertIn("hora", m["resto"].lower())

    def test_c_negativo_no_despierta(self):
        o = Oido(OG_OIDO_FUENTE=NEGATIVO, OG_OIDO_FUENTE_ESPERA="0.5")
        o.escribir(json.dumps({"cmd": "escuchar"}))
        m, vistos = o.esperar(lambda m: m.get("evento") == "despertar", 14)
        o.cerrar()
        self.assertIsNone(m, vistos)

    def test_d_pausar_deja_de_escuchar(self):
        o = Oido(OG_OIDO_FUENTE=POSITIVO, OG_OIDO_FUENTE_ESPERA="3")
        o.escribir(json.dumps({"cmd": "escuchar"}))
        o.esperar(lambda m: m.get("evento") == "estado", 30)
        o.escribir(json.dumps({"cmd": "pausar"}))
        est, _ = o.esperar(lambda m: m.get("evento") == "estado", 10)
        self.assertFalse(est["escuchando"])
        m, vistos = o.esperar(lambda m: m.get("evento") == "despertar", 10)
        o.cerrar()
        self.assertIsNone(m, vistos)

    def test_e_transcribe_mientras_escucha(self):
        o = Oido(OG_OIDO_FUENTE=NEGATIVO, OG_OIDO_FUENTE_ESPERA="0.2")
        o.escribir(json.dumps({"cmd": "escuchar"}))
        o.escribir(FRASE_WAV)
        o.escribir(FRASE_WAV)
        m1, v1 = o.esperar(lambda m: "texto" in m, 60)
        m2, v2 = o.esperar(lambda m: "texto" in m, 60)
        o.cerrar()
        self.assertIsNotNone(m1, v1)
        self.assertIsNotNone(m2, v2)

    def test_f_sin_modelo_avisa_y_sigue_transcribiendo(self):
        vacio = tempfile.mkdtemp(prefix="og-sin-modelo-")
        o = Oido(OG_MODELOS=vacio, OG_OIDO_FUENTE=POSITIVO)
        o.escribir(json.dumps({"cmd": "escuchar"}))
        m, vistos = o.esperar(lambda m: m.get("evento") == "error", 30)
        self.assertIsNotNone(m, vistos)
        self.assertEqual(m["motivo"], "falta-modelo")
        o.escribir(FRASE_WAV)
        t, _ = o.esperar(lambda m: "texto" in m, 60)
        o.cerrar()
        self.assertIsNotNone(t)


if __name__ == "__main__":
    unittest.main()
