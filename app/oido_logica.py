"""
Logica pura del oido de og: sin microfono ni modelos, para poder probarla sola.

- Segmentador: corta el audio del microfono en "cosas dichas" (segmentos de voz)
  por energia, con un piso de ruido que se adapta y medio segundo de pre-roll
  para no comerse la primera silaba.
- es_gatillo: lo que el detector liviano (Vosk con gramatica) tiene que haber
  oido para que valga la pena despertar a Whisper.
- confirmar: el juez final sobre el texto de Whisper. Solo "Oye og"/"Hey og" al
  comienzo de lo dicho despiertan a og; devuelve tambien lo que venia despues
  ("Oye og, ¿que hora es?" -> "¿que hora es?").
"""
import re
import unicodedata

import numpy as np

RATE = 16000
BLOQUE = 800            # 50 ms a 16 kHz

# Pista que recibe Whisper al confirmar. No basta: con o sin ella Whisper casi
# nunca escribe "og" (sale "Oh Jack", "Hey, Ag"); ver docs/voz/evaluacion-despertar.md.
PROMPT_CONFIRMAR = "Encendido. Conversación de Davis con og, su asistente."

# Lo que Vosk puede elegir; [unk] absorbe todo lo demas.
# "encendido": palabra que Whisper si escribe bien (a "og" casi nunca lo oye); decision de Davis 2026-12-09.
ENCENDIDO = "encendido"
GRAMATICA = ["encendido", "oye og", "hey og", "ey og", "oye", "hey", "ey", "[unk]"]
_SALUDOS_GATILLO = {"oye", "hey", "ey", ENCENDIDO}

# Como escribe Whisper el saludo y el nombre.
_SALUDOS = {"oye", "oie", "oi", "hey", "ey", "ei", "hei", "jey"}
_NOMBRES = {"og", "hog", "ohg", "oge", "ogue", "ogg"}
_PEGADOS = {s + n for s in _SALUDOS for n in _NOMBRES}       # "oyeog"

# Whisper no conoce "og": lo escribe como suena ("Hey, ag", "Oye, ack", "O Jack").
# Lista cerrada de parecidos FONETICOS a "og" (nunca ok/hoy/ojo/oh/o, que son
# palabras reales que siguen a "oye"). Solo valen tras un saludo al comienzo.
NOMBRES_TOLERANTES = _NOMBRES | {"ag", "ak", "ack", "act", "hag", "hack", "jack", "jag", "ach"}
SALUDOS_TOLERANTES = _SALUDOS | {"hej", "kei", "jei", "o"}     # "O Jack" = "Oye og" mal oido
_RELLENO = {"eh", "ah", "em", "mm", "este"}


def _sin_tildes(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")


def _palabras(texto: str):
    """Palabras normalizadas con su posicion final en el texto original."""
    out = []
    for m in re.finditer(r"[\w']+", texto):
        out.append((_sin_tildes(m.group(0).lower()), m.end()))
    return out


def es_gatillo(texto_vosk: str) -> bool:
    """El detector liviano cree haber oido el saludo al comienzo."""
    pal = [p for p in (texto_vosk or "").split() if p != "[unk]"]
    return bool(pal) and pal[0] in _SALUDOS_GATILLO


def confirmar(texto: str, nombres=None, saludos=None):
    """(despierta, resto). Solo si lo dicho EMPIEZA con el saludo + og.
    nombres/saludos: otras listas (solo para la evaluacion)."""
    nombres = nombres or _NOMBRES
    saludos = saludos or _SALUDOS
    pegados = _PEGADOS if nombres is _NOMBRES and saludos is _SALUDOS else {s + n for s in saludos for n in nombres}
    pal = _palabras(texto or "")
    i = 0
    while i < len(pal) and pal[i][0] in _RELLENO:
        i += 1
    fin = None
    if i < len(pal) and pal[i][0] == ENCENDIDO and nombres is _NOMBRES:
        fin = pal[i][1]
    elif i < len(pal) and pal[i][0] in pegados:
        fin = pal[i][1]
    elif i + 1 < len(pal) and pal[i][0] in saludos:
        n = pal[i + 1][0]
        if n in nombres:
            fin = pal[i + 1][1]
        elif n == "o" and i + 2 < len(pal) and pal[i + 2][0] in ("g", "ge"):
            fin = pal[i + 2][1]
    if fin is None:
        return False, ""
    resto = texto[fin:].lstrip(" \t\r\n,.;:!¡-—…")
    return True, resto.strip()


def _rms(b) -> float:
    return float(np.sqrt(np.mean(np.square(b, dtype=np.float64)))) if len(b) else 0.0


class Segmentador:
    """Corta el audio en segmentos de voz.

    alimentar(bloque float32) devuelve una lista de eventos:
      ("inicio", audio_preroll_y_bloque, limpio)  empieza a hablar alguien
      ("voz", bloque)                              sigue el segmento
      ("fin", audio_completo)                      se callo (o se paso de largo)
    limpio = antes hubo silencio de verdad (no es la continuacion de un
    segmento cortado por largo). Un saludo solo cuenta en un inicio limpio.
    """

    def __init__(self, rate=RATE, bloque=BLOQUE, preroll=0.5, silencio_fin=0.7,
                 max_seg=8.0, min_voz=0.1, umbral_min=0.008, factor=3.0):
        self.rate, self.bloque = rate, bloque
        self.n_preroll = max(1, int(round(preroll * rate / bloque)))
        self.n_silencio_fin = max(1, int(round(silencio_fin * rate / bloque)))
        self.n_max = int(max_seg * rate / bloque)
        self.n_min_voz = max(1, int(round(min_voz * rate / bloque)))
        self.umbral_min, self.factor = umbral_min, factor
        self.piso = umbral_min / factor
        self.reiniciar()
        self._cortado = False

    def reiniciar(self):
        self.previo = []          # pre-roll
        self.pendiente = []       # bloques con voz que aun no confirman inicio
        self.en_seg = False
        self.trozos = []
        self.rms_seg = []
        self.silencio = 0
        self._cortado = False

    @property
    def umbral(self):
        return max(self.umbral_min, self.piso * self.factor)

    def alimentar(self, b):
        rms = _rms(b)
        hay_voz = rms > self.umbral
        ev = []
        if not self.en_seg:
            if hay_voz:
                self.pendiente.append(b)
                if len(self.pendiente) >= self.n_min_voz:
                    self.en_seg = True
                    self.trozos = self.previo + self.pendiente
                    self.rms_seg = [_rms(t) for t in self.trozos]
                    self.previo, self.pendiente = [], []
                    self.silencio = 0
                    ev.append(("inicio", np.concatenate(self.trozos), not self._cortado))
                    self._cortado = False
            else:
                # un ruidito suelto no es voz: vuelve al pre-roll
                for p in self.pendiente:
                    self._al_previo(p)
                self.pendiente = []
                self._al_previo(b)
                self.piso = self.piso * 0.95 + rms * 0.05      # aprende el ruido de fondo
            return ev
        self.trozos.append(b)
        self.rms_seg.append(rms)
        ev.append(("voz", b))
        self.silencio = 0 if hay_voz else self.silencio + 1
        largo = len(self.trozos) >= self.n_max
        if self.silencio >= self.n_silencio_fin or largo:
            ev.append(("fin", np.concatenate(self.trozos)))
            if largo:
                # Nadie habla 8 s sin respirar: era ruido de fondo constante
                # (ventilador, lluvia). El piso sube hasta quedar sobre ese ruido.
                self.piso = max(self.piso, float(np.median(self.rms_seg)) * 1.3 / self.factor)
            self.en_seg = False
            self.trozos, self.rms_seg = [], []
            self.silencio = 0
            self._cortado = largo
            self.previo = []
        return ev

    def _al_previo(self, b):
        self.previo.append(b)
        if len(self.previo) > self.n_preroll:
            self.previo.pop(0)
