"""
Compara las voces candidatas para og y escribe un reporte con la eleccion.

Mide, para cada voz, sobre frases tipicas de og:
  - inteligibilidad: Whisper (small) transcribe lo dicho -> % de palabras bien
  - latencia: segundos hasta tener el audio de la primera frase (lo que espera Davis)
  - calidad: DNSMOS P.835 (modelo ONNX de Microsoft, local) -> OVRL de 1 a 5

Regla de eleccion (plan, Tarea 7.4): fuera las de < 95 % de inteligibilidad o
> 2 s de latencia; de las que quedan, la de mayor OVRL; si dos quedan a menos
de 0,1, gana la de acento chileno (og es chilena).

    python pruebas/evaluar_voces.py [--reporte <md>]
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unicodedata

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(AQUI, "..")
sys.path.insert(0, APP)
import preparar  # noqa: E402

CANDIDATAS = ["edge:es-CL-CatalinaNeural", "kokoro:ef_dora", "edge:en-US-AvaMultilingualNeural",
              "edge:en-US-EmmaMultilingualNeural"]
CHILENAS = {"edge:es-CL-CatalinaNeural"}

FRASES = [
    "Hola Davis, te escucho.",
    "Son las tres y cuarto de la tarde.",
    "Listo, te deje el resumen en la memoria.",
    "El build de og va en la tarea cuatro de diez.",
    "Mañana se esperan lluvias en Santiago, con una máxima de dieciséis grados.",
    "Ojo, la sesión del punto de venta te está pidiendo un permiso.",
    "No encontré ese archivo; ¿me dices en qué carpeta está?",
    "Perfecto, lo dejo anotado para el lunes a primera hora.",
]


def normal(t):
    t = "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")
    return re.findall(r"[a-z0-9ñ]+", t)


def acierto(ref, hip):
    """Proporcion de palabras de la referencia que aparecen en orden (LCS)."""
    a, b = normal(ref), normal(hip)
    m = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a)):
        for j in range(len(b)):
            m[i + 1][j + 1] = m[i][j] + 1 if a[i] == b[j] else max(m[i][j + 1], m[i + 1][j])
    return m[-1][-1] / max(len(a), 1)


class Dnsmos:
    """DNSMOS P.835 (github.com/microsoft/DNS-Challenge), igual que dnsmos_local.py."""
    LARGO = int(9.01 * 16000)

    def __init__(self, ruta):
        import onnxruntime as ort
        self.s = ort.InferenceSession(ruta, providers=["CPUExecutionProvider"])
        self.p_ovr = np.poly1d([-0.06766283, 1.11546468, 0.04602535])
        self.p_sig = np.poly1d([-0.08397278, 1.22083953, 0.0052439])
        self.p_bak = np.poly1d([-0.13166888, 1.60915514, -0.39604546])

    def __call__(self, audio16k):
        a = audio16k.astype(np.float32)
        while len(a) < self.LARGO:
            a = np.append(a, a)
        a = a[: self.LARGO]
        sig, bak, ovr = self.s.run(None, {"input_1": a[np.newaxis, :]})[0][0]
        return float(self.p_sig(sig)), float(self.p_bak(bak)), float(self.p_ovr(ovr))


class Boca:
    """voz.py vivo, como lo usa og."""

    def __init__(self):
        self.p = subprocess.Popen([sys.executable, os.path.join(APP, "voz.py")], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
        json.loads(self.p.stdout.readline())

    def decir(self, texto, voz, salida):
        t0 = time.perf_counter()
        self.p.stdin.write(json.dumps({"id": 1, "texto": texto, "salida": salida, "voz": voz}) + "\n")
        self.p.stdin.flush()
        r = json.loads(self.p.stdout.readline())
        return r, time.perf_counter() - t0

    def cerrar(self):
        self.p.stdin.close()
        self.p.wait(timeout=30)


def elegir(filas):
    vivas = [f for f in filas if f["inteligibilidad"] >= 0.95 and f["latencia_p50"] <= 2.0 and f["falla"] == 0]
    if not vivas:
        return "edge:es-CL-CatalinaNeural", "ninguna cumple; queda Catalina"
    vivas.sort(key=lambda f: -f["ovrl"])
    mejor = vivas[0]
    for f in vivas[1:]:
        if mejor["ovrl"] - f["ovrl"] < 0.1 and f["voz"] in CHILENAS and mejor["voz"] not in CHILENAS:
            return f["voz"], f"empata (< 0,1) con {mejor['voz']} y es chilena"
    return mejor["voz"], "mayor calidad DNSMOS entre las que cumplen"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reporte", default=os.path.join(APP, "evaluacion-voces.md"))
    a = ap.parse_args()
    from faster_whisper import WhisperModel
    from faster_whisper.audio import decode_audio
    w = WhisperModel("small", device="cpu", compute_type="int8")
    mos = Dnsmos(os.path.join(preparar.carpeta_modelos(), "dnsmos", "sig_bak_ovr.onnx"))
    boca = Boca()
    tmp = tempfile.mkdtemp(prefix="og-voces-")
    filas = []
    for voz in CANDIDATAS:
        acs, lats, ms, falla, usadas = [], [], [], 0, set()
        boca.decir("Hola.", voz, os.path.join(tmp, "calentar.mp3"))      # carga del modelo fuera de la medicion
        for i, f in enumerate(FRASES):
            r, dt = boca.decir(f, voz, os.path.join(tmp, f"{voz.replace(':', '_')}_{i}.mp3"))
            if not r.get("ruta") or r.get("voz_usada") != voz:
                falla += 1
                usadas.add(r.get("voz_usada"))
                continue
            lats.append(dt)
            audio = decode_audio(r["ruta"], sampling_rate=16000)
            segs, _ = w.transcribe(audio, language="es", beam_size=5, without_timestamps=True, condition_on_previous_text=False)
            acs.append(acierto(f, " ".join(s.text for s in segs)))
            ms.append(mos(audio))
        fila = {"voz": voz, "falla": falla, "usadas": sorted(x for x in usadas if x),
                "inteligibilidad": float(np.mean(acs)) if acs else 0.0,
                "latencia_p50": float(np.median(lats)) if lats else 99.0,
                "latencia_max": float(np.max(lats)) if lats else 99.0,
                "sig": float(np.mean([m[0] for m in ms])) if ms else 0.0,
                "bak": float(np.mean([m[1] for m in ms])) if ms else 0.0,
                "ovrl": float(np.mean([m[2] for m in ms])) if ms else 0.0}
        filas.append(fila)
        print(json.dumps(fila, ensure_ascii=False), flush=True)
    boca.cerrar()
    voz, porque = elegir(filas)
    L = ["# Evaluacion de voces para og", "", f"Generado por `pruebas/evaluar_voces.py` el {time.strftime('%Y-%m-%d %H:%M')}.",
         f"{len(FRASES)} frases tipicas de og por voz. Audios en `{tmp}`.", "",
         "| voz | inteligibilidad (Whisper) | latencia mediana | latencia max | DNSMOS SIG | BAK | OVRL | fallas |",
         "|---|---|---|---|---|---|---|---|"]
    for f in filas:
        L.append(f"| {f['voz']} | {f['inteligibilidad'] * 100:.1f} % | {f['latencia_p50']:.2f} s | {f['latencia_max']:.2f} s | "
                 f"{f['sig']:.2f} | {f['bak']:.2f} | {f['ovrl']:.2f} | {f['falla']} {' '.join(f['usadas'])} |")
    L += ["", f"**Elegida: `{voz}`** — {porque}.", "",
          "Regla: fuera las de < 95 % de inteligibilidad o > 2 s de latencia mediana; de las que quedan, mayor OVRL; "
          "si dos quedan a menos de 0,1, gana la chilena. Catalina queda siempre de respaldo."]
    with open(a.reporte, "w", encoding="utf-8") as fh:
        fh.write("\n".join(L) + "\n")
    print("ELEGIDA", voz, "-", porque)
    print("reporte:", a.reporte)


if __name__ == "__main__":
    main()
