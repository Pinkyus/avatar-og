"""
El detector de "Oye og" en dos pasos, sin microfono (lo alimenta oido.py, o la
evaluacion con archivos):

  1. Segmentador: corta lo que se dice en segmentos.
  2. Gatillo liviano (Vosk con una gramatica minima) mira SOLO el comienzo de
     cada segmento limpio (despues de un silencio). Si no cree oir el saludo,
     el segmento se ignora entero: Whisper ni se entera (asi se ahorra CPU con
     la tele prendida).
  3. Si el gatillo acepta, se junta el segmento completo y Whisper lo
     transcribe; `confirmar` decide. Solo eso despierta a og.

alimentar(bloque float32) -> lista de eventos:
  ("candidato", texto_gatillo)
  ("despertar", texto_whisper, resto)
  ("rechazado", texto_whisper)
"""
import json

import numpy as np

from oido_logica import GRAMATICA, Segmentador, confirmar, es_gatillo, RATE


class Detector:
    def __init__(self, gatillo, transcribir, ventana=1.6, segmentador=None):
        self.gatillo = gatillo
        self.transcribir = transcribir
        self.ventana = ventana            # segundos del comienzo que mira el gatillo
        self.seg = segmentador or Segmentador()
        self.estado = None                # None | "mirando" | "candidato" | "ignorando"
        self.mirado = 0

    def reiniciar(self):
        self.seg.reiniciar()
        self.estado = None
        self.mirado = 0

    def _decidir(self, ev):
        t = self.gatillo.texto()
        if es_gatillo(t):
            self.estado = "candidato"
            ev.append(("candidato", t))
        else:
            self.estado = "ignorando"

    def alimentar(self, bloque):
        ev = []
        for e in self.seg.alimentar(bloque):
            if e[0] == "inicio":
                if e[2]:
                    self.estado = "mirando"
                    self.gatillo.nuevo()
                    self.gatillo.alimentar(e[1])
                    self.mirado = len(e[1])
                else:
                    self.estado = "ignorando"
            elif e[0] == "voz":
                if self.estado == "mirando":
                    self.gatillo.alimentar(e[1])
                    self.mirado += len(e[1])
                    if self.mirado >= self.ventana * RATE:
                        self._decidir(ev)
            elif e[0] == "fin":
                if self.estado == "mirando":
                    self._decidir(ev)
                if self.estado == "candidato":
                    texto = (self.transcribir(e[1]) or "").strip()
                    ok, resto = confirmar(texto)
                    ev.append(("despertar", texto, resto) if ok else ("rechazado", texto))
                self.estado = None
        return ev


class GatilloVosk:
    """Vosk con gramatica: barato, y solo corre sobre el comienzo de cada segmento."""

    def __init__(self, modelo, gramatica=GRAMATICA):
        import vosk
        vosk.SetLogLevel(-1)
        self._vosk = vosk
        self.modelo = modelo
        self.gramatica = json.dumps(gramatica)
        self.rec = None

    def nuevo(self):
        self.rec = self._vosk.KaldiRecognizer(self.modelo, RATE, self.gramatica)

    def alimentar(self, audio):
        pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
        self.rec.AcceptWaveform(pcm)

    def texto(self):
        try:
            return json.loads(self.rec.FinalResult()).get("text", "")
        except Exception:
            return ""


def cargar_vosk(carpeta):
    import vosk
    vosk.SetLogLevel(-1)
    return vosk.Model(carpeta)
