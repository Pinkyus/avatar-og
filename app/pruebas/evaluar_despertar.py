"""
Evalua el detector de "Oye og" con el corpus (pruebas/corpus.py) y escribe un
reporte. Corre la cadena real: Segmentador -> Vosk (gatillo) -> Whisper ->
confirmar, alimentando el audio en bloques de 50 ms como el microfono.

    python pruebas/evaluar_despertar.py [--reporte <md>] [--cache <json>] [--configs small/contexto,...]

Whisper corre UNA vez por configuracion (modelo + prompt + hotwords) sobre los
MISMOS segmentos que el gatillo dejo pasar, y lo transcrito queda en --cache
(si se corta, retoma). Despues se comparan sin costo las variantes de
confirmacion (estricta, tolerante, tolerante + Vosk oyo "og").
"""
import argparse
import json
import os
import sys
import time
from collections import Counter, defaultdict

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, ".."))
sys.path.insert(0, AQUI)

from corpus import corpus, RATE  # noqa: E402
from oido_detector import Detector, GatilloVosk, cargar_vosk  # noqa: E402
import oido_logica as L  # noqa: E402
import preparar  # noqa: E402

CONTEXTO = "Conversación de Davis con og, su asistente."
# nombre -> (modelo, initial_prompt, hotwords)
CONFIGS = {
    "small/sin_prompt": ("small", None, None),
    "small/contexto": ("small", CONTEXTO, None),
    "small/oye_og": ("small", "Oye og.", None),
    "small/hot_og": ("small", None, "og"),
    "small/hot_og+contexto": ("small", CONTEXTO, "og"),
    "base/sin_prompt": ("base", None, None),
    "base/contexto": ("base", CONTEXTO, None),
    "base/hot_og": ("base", None, "og"),
    "base/hot_og+contexto": ("base", CONTEXTO, "og"),
}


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
    for _grupo, nombre, audio in items:
        cands = []
        ultimo = {"t": ""}

        def transcribir(seg, cands=cands, ultimo=ultimo):
            cands.append((ultimo["t"], seg))
            return ""

        d = Detector(g, transcribir)
        for i in range(0, len(audio) - L.BLOQUE + 1, L.BLOQUE):
            for e in d.alimentar(audio[i:i + L.BLOQUE]):
                if e[0] == "candidato":
                    ultimo["t"] = e[1]
        res[nombre] = cands
    return res


def transcribir_todo(cands, cfg, cache, ruta_cache):
    """Llena cache[cfg] = {"ms": x, "textos": {clip: [[vosk, whisper], ...]}}."""
    if cfg in cache:
        return
    from faster_whisper import WhisperModel
    mod, prompt, hot = CONFIGS[cfg]
    w = WhisperModel(mod, device="cpu", compute_type="int8")
    t_w, n_w, textos = 0.0, 0, {}
    for n, cs in cands.items():
        textos[n] = []
        for vosk, seg in cs:
            t1 = time.perf_counter()
            segs, _ = w.transcribe(seg, language="es", beam_size=3, vad_filter=False,
                                   condition_on_previous_text=False, without_timestamps=True,
                                   initial_prompt=prompt, hotwords=hot)
            texto = " ".join(s.text.strip() for s in segs).strip()
            t_w += time.perf_counter() - t1
            n_w += 1
            textos[n].append([vosk, texto])
    cache[cfg] = {"ms": 1000 * t_w / max(n_w, 1), "textos": textos}
    with open(ruta_cache, "w", encoding="utf-8") as fh:
        json.dump(cache, fh, ensure_ascii=False)
    print(f"{cfg}: {n_w} segmentos, {cache[cfg]['ms']:.0f} ms c/u", flush=True)


def _vosk_oyo_og(vosk):
    return "og" in (vosk or "").split()


# Variantes de confirmacion: (texto_vosk, texto_whisper) -> bool
VARIANTES = {
    "estricta": lambda v, t: L.confirmar(t)[0],
    "tolerante": lambda v, t: L.confirmar(t, L.NOMBRES_TOLERANTES, L.SALUDOS_TOLERANTES)[0],
    "tolerante+vosk_og": lambda v, t: _vosk_oyo_og(v) and L.confirmar(t, L.NOMBRES_TOLERANTES, L.SALUDOS_TOLERANTES)[0],
}


def medir(textos, grupo_de, variante):
    ok = VARIANTES[variante]
    desp = Counter()
    por_dist = defaultdict(lambda: [0, 0])
    falsos, perdidos = [], []
    for n, pares in textos.items():
        g = grupo_de[n]
        woke = [t for v, t in pares if ok(v, t)]
        if woke:
            desp[g] += 1
            if g != "positivo":
                falsos.append(f"{n}: {woke[0]}")
        if g == "positivo":
            db = n.rsplit("__", 1)[1]
            por_dist[db][1] += 1
            por_dist[db][0] += bool(woke)
            if not woke:
                perdidos.append(n + ": " + " | ".join(f"[{v}] {t}" for v, t in pares))
    return desp, por_dist, falsos, perdidos


def palabra_tras_saludo(t):
    """Para elegir la lista tolerante: que escribe Whisper despues del saludo."""
    p = [x for x, _ in L._palabras(t)]
    return p[1] if len(p) > 1 and p[0] in L.SALUDOS_TOLERANTES else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reporte", default=os.path.join(AQUI, "..", "..", "docs", "voz", "evaluacion-despertar.md"))
    ap.add_argument("--cache", default=os.path.join(os.environ.get("TEMP", "."), "og-eval-despertar.json"))
    ap.add_argument("--configs", default=",".join(CONFIGS))
    a = ap.parse_args()

    items = corpus()
    grupo_de = {n: g for g, n, _ in items}
    dur = defaultdict(float)
    for g, _, au in items:
        dur[g] += len(au) / RATE
    total_audio = sum(dur.values())

    modelo_vosk = cargar_vosk(preparar.ruta_modelo("vosk-model-small-es-0.42"))
    t0 = time.perf_counter()
    cands = correr_gatillo(items, modelo_vosk)
    t_gat = time.perf_counter() - t0
    paso1 = defaultdict(lambda: [0, 0])
    disparos = defaultdict(int)
    for n, cs in cands.items():
        g = grupo_de[n]
        paso1[g][1] += 1
        paso1[g][0] += bool(cs)
        disparos[g] += len(cs)
    print(f"gatillo: {t_gat:.0f} s; positivos {paso1['positivo'][0]}/{paso1['positivo'][1]}; "
          f"segmentos a Whisper {sum(len(c) for c in cands.values())}", flush=True)

    cache = {}
    if os.path.exists(a.cache):
        with open(a.cache, encoding="utf-8") as fh:
            cache = json.load(fh)
    pedidas = [c for c in a.configs.split(",") if c]
    for cfg in pedidas:
        transcribir_todo(cands, cfg, cache, a.cache)

    npos = paso1["positivo"][1]
    filas = []
    for cfg in pedidas:
        for var in VARIANTES:
            desp, pd, falsos, perdidos = medir(cache[cfg]["textos"], grupo_de, var)
            filas.append((cfg, var, desp, pd, falsos, perdidos, cache[cfg]["ms"]))

    R = ["# Evaluacion del despertar (corpus TTS)", "",
         f"Generado por `app/pruebas/evaluar_despertar.py` el {time.strftime('%Y-%m-%d %H:%M')}.", "",
         "## Corpus", ""]
    for g in ("positivo", "negativo", "tele", "musica"):
        R.append(f"- {g}: {paso1[g][1]} clips, {dur[g] / 60:.1f} min")
    R += ["", "## Etapa 1: gatillo Vosk", "",
          f"- CPU del gatillo: {t_gat:.1f} s para {total_audio / 60:.1f} min de audio "
          f"(Vosk solo: {GatilloMedido.t:.1f} s = {100 * GatilloMedido.t / total_audio:.2f} % de una CPU mientras hay sonido)",
          f"- Positivos que llegan a Whisper: {paso1['positivo'][0]}/{npos}",
          f"- Negativos que llegan a Whisper: {paso1['negativo'][0]}/{paso1['negativo'][1]}",
          f"- Disparos con tele: {disparos['tele']} en {dur['tele'] / 60:.1f} min ({disparos['tele'] / (dur['tele'] / 60):.1f} por minuto)",
          f"- Disparos con musica: {disparos['musica']} en {dur['musica'] / 60:.1f} min", "",
          "## Etapa 2: Whisper confirma", "",
          "Falsos = clips negativos + tele + musica que despertaron a og (deben ser 0).", "",
          "| config Whisper | confirmacion | positivos | 0 dB | -12 dB | -20 dB | falsos | ms por confirmacion |",
          "|---|---|---|---|---|---|---|---|"]
    for cfg, var, desp, pd, falsos, _p, ms in filas:
        c = lambda k: f"{pd.get(k, [0, 0])[0]}/{pd.get(k, [0, 0])[1]}"  # noqa: E731
        R.append(f"| {cfg} | {var} | {desp.get('positivo', 0)}/{npos} ({100 * desp.get('positivo', 0) / npos:.0f} %) | "
                 f"{c('0dB')} | {c('-12dB')} | {c('-20dB')} | {len(falsos)} | {ms:.0f} |")

    # que escribe Whisper tras el saludo, en positivos y en lo demas (todas las configs)
    pos_c, neg_c = Counter(), Counter()
    for cfg in pedidas:
        for n, pares in cache[cfg]["textos"].items():
            for _v, t in pares:
                w = palabra_tras_saludo(t)
                if w:
                    (pos_c if grupo_de[n] == "positivo" else neg_c)[w] += 1
    R += ["", "## Palabra que Whisper escribe despues del saludo (todas las configs)", "",
          "Positivos: " + ", ".join(f"{w} {k}" for w, k in pos_c.most_common(40)), "",
          "Negativos/tele/musica: " + ", ".join(f"{w} {k}" for w, k in neg_c.most_common(40))]
    for cfg, var, _d, _pd, falsos, perdidos, _ms in filas:
        R += ["", f"### {cfg} / {var}", "", "Despertares falsos:" if falsos else "Sin despertares falsos."]
        R += [f"- {x}" for x in falsos]
        R += ["", f"Positivos perdidos ({len(perdidos)}, primeros 25):"] + [f"- {x}" for x in perdidos[:25]]
    os.makedirs(os.path.dirname(os.path.abspath(a.reporte)), exist_ok=True)
    with open(a.reporte, "w", encoding="utf-8") as fh:
        fh.write("\n".join(R) + "\n")
    print("reporte:", a.reporte)


if __name__ == "__main__":
    main()
