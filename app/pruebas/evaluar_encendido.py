"""
Evalua el despertar "encendido" con voces TTS reales (edge-tts), ruido y distancia,
por la cadena real del oido: Segmentador -> Vosk (GRAMATICA) -> Whisper small con
PROMPT_CONFIRMAR (los mismos argumentos que oido.transcribir_confirmar) -> confirmar.

    set OG_CORPUS=<carpeta temporal>
    python pruebas/evaluar_encendido.py [--reporte <md>]
"""
import argparse
import os
import sys
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, ".."))
sys.path.insert(0, AQUI)

import corpus as C  # noqa: E402
from oido_detector import Detector, GatilloVosk, cargar_vosk  # noqa: E402
import oido_logica as L  # noqa: E402
import preparar  # noqa: E402

POSITIVOS = {
    "solo": "Encendido.",
    "hora": "Encendido, ¿qué hora es?",
    "build": "Encendido, ¿cómo va el build?",
    "tablero": "Encendido. Abre el tablero.",
}
NEGATIVOS = {
    "horno": "El horno quedó encendido.",
    "esta": "¿Está encendido el computador?",
    "luz": "Dejé la luz encendida.",
    "encendi": "Encendí la tele.",
    "enciende": "Enciende la luz.",
    "entendido": "Entendido, gracias.",
    "encendedor": "Encendedor, ¿dónde está?",
    "debate": "Un debate encendido en el Congreso.",
    "en_serio": "En serio, no sé.",
    "atendido": "Atendido, pase por favor.",
}
TELE_EXTRA = [
    "El debate siguió encendido hasta la madrugada. Los vecinos dejaron las luces encendidas.",
    "Encendido el motor, el piloto esperó la señal. Encendido, apagado, encendido: así estuvo toda la noche.",
]


def items():
    os.makedirs(C.CARPETA, exist_ok=True)
    out = []
    for vi, voz in enumerate(C.VOCES):
        for k, t in POSITIVOS.items():
            a = C._clip(f"enc_pos_{k}__{voz}", t, voz)
            if a is None:
                continue
            for db in (0, -12, -20):
                out.append(("positivo", f"{k}__{voz}__{db}dB", C.enmarcar(C.con_distancia(a, db, vi), semilla=vi)))
        for k, t in NEGATIVOS.items():
            a = C._clip(f"enc_neg_{k}__{voz}", t, voz)
            if a is not None:
                out.append(("negativo", f"{k}__{voz}", C.enmarcar(a, semilla=vi)))
    for i, t in enumerate(TELE_EXTRA):
        partes = [C._clip(f"enc_tele_{i}__{v}", t, v) for v in C.VOCES[:4]]
        for j, a in enumerate(p for p in partes if p is not None):
            out.append(("tele", f"tele_extra{i}_{j}", C.enmarcar(a, semilla=j)))
    out.append(("tele", "tele", C.enmarcar(C.tele())))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reporte", default=os.path.join(AQUI, "..", "..", "docs", "voz", "evaluacion-encendido.md"))
    a = ap.parse_args()
    from faster_whisper import WhisperModel
    w = WhisperModel("small", device="cpu", compute_type="int8")
    ms = []

    def transcribir(seg):
        t0 = time.perf_counter()
        segs, _ = w.transcribe(seg, language="es", beam_size=3, vad_filter=False,
                               condition_on_previous_text=False, without_timestamps=True,
                               initial_prompt=L.PROMPT_CONFIRMAR)
        texto = " ".join(s.text.strip() for s in segs).strip()   # segs es perezoso: Whisper corre aqui
        ms.append(1000 * (time.perf_counter() - t0))
        return texto

    g = GatilloVosk(cargar_vosk(preparar.ruta_modelo("vosk-model-small-es-0.42")))
    its = items()
    res = []   # (grupo, nombre, desperto, textos whisper)
    for grupo, nombre, audio in its:
        oidos, desp = [], 0

        def tr(seg, oidos=oidos):
            t = transcribir(seg)
            oidos.append(t)
            return t
        d = Detector(g, tr)
        for i in range(0, len(audio) - L.BLOQUE + 1, L.BLOQUE):
            for e in d.alimentar(audio[i:i + L.BLOQUE]):
                if e[0] == "despertar":
                    desp += 1
        res.append((grupo, nombre, desp, oidos))
        print(grupo, nombre, desp, oidos, flush=True)

    pos = [r for r in res if r[0] == "positivo"]
    neg = [r for r in res if r[0] == "negativo"]
    tel = [r for r in res if r[0] == "tele"]
    lineas = ["# Evaluacion del despertar \"encendido\" (corpus TTS)", "",
              f"Generado por `app/pruebas/evaluar_encendido.py` el {time.strftime('%Y-%m-%d %H:%M')}.",
              "Cadena real del oido: Segmentador -> Vosk (gramatica) -> Whisper small (PROMPT_CONFIRMAR) -> confirmar.",
              f"{len(C.VOCES)} voces edge-tts (CL, MX, AR, ES, PE, CO, multilingues); positivos a 0, -12 y -20 dB.", "",
              "| | resultado |", "|---|---|",
              f"| positivos que despiertan | {sum(1 for r in pos if r[2])}/{len(pos)} |"]
    for db in (0, -12, -20):
        sub = [r for r in pos if r[1].endswith(f"__{db}dB")]
        lineas.append(f"| a {db} dB | {sum(1 for r in sub if r[2])}/{len(sub)} |")
    for k in POSITIVOS:
        sub = [r for r in pos if r[1].startswith(k + "__")]
        lineas.append(f"| frase \"{POSITIVOS[k]}\" | {sum(1 for r in sub if r[2])}/{len(sub)} |")
    lineas += [f"| negativos que despiertan (deben ser 0) | {sum(1 for r in neg if r[2])}/{len(neg)} |",
               f"| tele: despertares | {sum(r[2] for r in tel)} |",
               f"| ms por confirmacion de Whisper | {sum(ms) / max(len(ms), 1):.0f} |", ""]
    malos = [r for r in neg + tel if r[2]] + [r for r in pos if not r[2]]
    if malos:
        lineas += ["## Fallos (lo que oyo Whisper)", ""]
        lineas += [f"- {r[0]} `{r[1]}`: {r[3]}" for r in malos]
    with open(a.reporte, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lineas) + "\n")
    print("\n".join(lineas[:20]))


if __name__ == "__main__":
    main()
