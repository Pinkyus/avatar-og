"""
Evalua el detector de "Oye og" con el corpus (pruebas/corpus.py) y escribe un
reporte. Corre la cadena real: Segmentador -> Vosk (gatillo) -> Whisper ->
confirmar, alimentando el audio en bloques de 50 ms como el microfono.

    python pruebas/evaluar_despertar.py [--reporte <md>] [--modelos small,base]

Whisper se evalua con varias configuraciones sobre los MISMOS segmentos que el
gatillo dejo pasar, para elegir con numeros.
"""
import argparse
import json
import os
import sys
import time
from collections import defaultdict

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, ".."))
sys.path.insert(0, AQUI)

from corpus import corpus, RATE  # noqa: E402
from oido_detector import Detector, GatilloVosk, cargar_vosk  # noqa: E402
from oido_logica import BLOQUE, confirmar  # noqa: E402
import preparar  # noqa: E402

PROMPTS = {"sin_prompt": None, "og": "og", "oye_og": "Oye og.", "contexto": "Conversación de Davis con og, su asistente."}


class GatilloMedido(GatilloVosk):
    t = 0.0

    def alimentar(self, audio):
        t0 = time.perf_counter()
        super().alimentar(audio)
        GatilloMedido.t += time.perf_counter() - t0

    def texto(self):
        t0 = time.perf_counter()
        r = super().texto()
        GatilloMedido.t += time.perf_counter() - t0
        return r


def correr_gatillo(items, modelo_vosk):
    """Por item: lista de (texto_gatillo, audio_segmento) que llegaron a Whisper."""
    g = GatilloMedido(modelo_vosk)
    res = {}
    for grupo, nombre, audio in items:
        cands = []
        ultimo = {"t": ""}

        def transcribir(seg, cands=cands, ultimo=ultimo):
            cands.append((ultimo["t"], seg))
            return ""

        d = Detector(g, transcribir)
        for i in range(0, len(audio) - BLOQUE + 1, BLOQUE):
            for e in d.alimentar(audio[i:i + BLOQUE]):
                if e[0] == "candidato":
                    ultimo["t"] = e[1]
        res[nombre] = cands
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reporte", default=os.path.join(AQUI, "..", "evaluacion-despertar.md"))
    ap.add_argument("--modelos", default="small,base")
    ap.add_argument("--prompts", default=",".join(PROMPTS))
    ap.add_argument("--json", default=None)
    a = ap.parse_args()

    items = corpus()
    grupo_de = {n: g for g, n, _ in items}
    dur = defaultdict(float)
    for g, _, au in items:
        dur[g] += len(au) / RATE

    modelo_vosk = cargar_vosk(preparar.ruta_modelo("vosk-model-small-es-0.42"))
    t0 = time.perf_counter()
    cands = correr_gatillo(items, modelo_vosk)
    t_gat = time.perf_counter() - t0
    total_audio = sum(dur.values())

    # Etapa 1: el gatillo
    paso1 = defaultdict(lambda: [0, 0])
    disparos = defaultdict(int)
    for n, cs in cands.items():
        g = grupo_de[n]
        paso1[g][1] += 1
        paso1[g][0] += bool(cs)
        disparos[g] += len(cs)

    from faster_whisper import WhisperModel
    filas = []
    textos = {}
    for mod in a.modelos.split(","):
        w = WhisperModel(mod, device="cpu", compute_type="int8")
        for pk in a.prompts.split(","):
            prompt = PROMPTS[pk]
            t_w, n_w = 0.0, 0
            despiertos = defaultdict(int)
            por_dist = defaultdict(lambda: [0, 0])
            falsos = []
            perdidos = []
            for n, cs in cands.items():
                g = grupo_de[n]
                woke = False
                for _, seg in cs:
                    t1 = time.perf_counter()
                    segs, _ = w.transcribe(seg, language="es", beam_size=3, vad_filter=False,
                                           condition_on_previous_text=False, without_timestamps=True,
                                           initial_prompt=prompt)
                    texto = " ".join(s.text.strip() for s in segs).strip()
                    t_w += time.perf_counter() - t1
                    n_w += 1
                    textos[(mod, pk, n, len(seg))] = texto
                    ok, _ = confirmar(texto)
                    if ok:
                        woke = True
                        if g != "positivo":
                            falsos.append(f"{n}: {texto}")
                if woke:
                    despiertos[g] += 1
                if g == "positivo":
                    db = n.rsplit("__", 1)[1]
                    por_dist[db][1] += 1
                    por_dist[db][0] += woke
                    if not woke:
                        perdidos.append(n + ": " + " | ".join(textos.get((mod, pk, n, len(s)), "?") for _, s in cs))
            filas.append({"modelo": mod, "prompt": pk, "despiertos": dict(despiertos), "por_dist": {k: list(v) for k, v in por_dist.items()},
                          "falsos": falsos, "perdidos": perdidos, "ms_whisper": 1000 * t_w / max(n_w, 1), "n_whisper": n_w})
            print(f"{mod}/{pk}: pos {despiertos['positivo']}/{paso1['positivo'][1]}  falsos {len(falsos)}  {1000 * t_w / max(n_w, 1):.0f} ms", flush=True)
        del w

    L = ["# Evaluacion del despertar (corpus TTS)", "",
         f"Generado por `pruebas/evaluar_despertar.py` el {time.strftime('%Y-%m-%d %H:%M')}.", "",
         "## Corpus", ""]
    for g in ("positivo", "negativo", "tele", "musica"):
        L.append(f"- {g}: {paso1[g][1]} clips, {dur[g] / 60:.1f} min")
    L += ["", "## Etapa 1: gatillo Vosk", "",
          f"- CPU del gatillo: {t_gat:.1f} s para {total_audio / 60:.1f} min de audio "
          f"(Vosk solo: {GatilloMedido.t:.1f} s = {100 * GatilloMedido.t / total_audio:.2f} % de una CPU mientras hay sonido)",
          f"- Positivos que llegan a Whisper: {paso1['positivo'][0]}/{paso1['positivo'][1]}",
          f"- Negativos que llegan a Whisper: {paso1['negativo'][0]}/{paso1['negativo'][1]}",
          f"- Disparos con tele: {disparos['tele']} en {dur['tele'] / 60:.1f} min ({disparos['tele'] / (dur['tele'] / 60):.1f} por minuto)",
          f"- Disparos con musica: {disparos['musica']} en {dur['musica'] / 60:.1f} min", "",
          "## Etapa 2: Whisper confirma", "",
          "| modelo | prompt | positivos | 0 dB | -12 dB | -20 dB | despertares falsos | ms por confirmacion |",
          "|---|---|---|---|---|---|---|---|"]
    for f in filas:
        pd = f["por_dist"]
        c = lambda k: f"{pd.get(k, [0, 0])[0]}/{pd.get(k, [0, 0])[1]}"  # noqa: E731
        L.append(f"| {f['modelo']} | {f['prompt']} | {f['despiertos'].get('positivo', 0)}/{paso1['positivo'][1]} | {c('0dB')} | {c('-12dB')} | {c('-20dB')} | {len(f['falsos'])} | {f['ms_whisper']:.0f} |")
    for f in filas:
        L += ["", f"### {f['modelo']} / {f['prompt']}", "", "Despertares falsos:" if f["falsos"] else "Sin despertares falsos."]
        L += [f"- {x}" for x in f["falsos"]]
        L += ["", f"Positivos perdidos ({len(f['perdidos'])}):"] + [f"- {x}" for x in f["perdidos"][:60]]
    with open(a.reporte, "w", encoding="utf-8") as fh:
        fh.write("\n".join(L) + "\n")
    if a.json:
        with open(a.json, "w", encoding="utf-8") as fh:
            json.dump({"filas": filas, "gatillo": {n: [t for t, _ in cs] for n, cs in cands.items()}}, fh, ensure_ascii=False, indent=1)
    print("reporte:", a.reporte)


if __name__ == "__main__":
    main()
