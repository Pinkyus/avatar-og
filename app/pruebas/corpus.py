"""
Corpus repetible para probar el despertar sin Davis: frases dichas por voces
TTS variadas (positivas y parecidas), "tele" (parrafos pegados de varias voces),
musica sintetica, y variantes de distancia (mas bajo + ruido de fondo).

Cachea en ~/.og/pruebas-corpus (o OG_CORPUS). Necesita internet solo la
primera vez (edge-tts).

    python pruebas/corpus.py      genera lo que falte y lista el corpus
"""
import asyncio
import os
import sys

import numpy as np

RATE = 16000
CARPETA = os.environ.get("OG_CORPUS") or os.path.join(os.path.expanduser("~"), ".og", "pruebas-corpus")

VOCES = [
    "es-CL-CatalinaNeural", "es-CL-LorenzoNeural", "es-MX-JorgeNeural", "es-MX-DaliaNeural",
    "es-AR-TomasNeural", "es-AR-ElenaNeural", "es-ES-AlvaroNeural", "es-ES-ElviraNeural",
    "es-PE-AlexNeural", "es-CO-GonzaloNeural", "es-CO-SalomeNeural",
    "en-US-BrianMultilingualNeural", "en-US-AvaMultilingualNeural",
]

POSITIVOS = {
    "oye_og": "Oye og.",
    # "Hey og." sin coma lo leen pegado ("Jeyog"): ninguna persona lo dice asi
    "hey_og": "Hey, og.",
    "ey_og": "Ey, og.",
    "oye_coma_og": "Oye, og.",
    "oye_og_hora": "Oye og, ¿qué hora es?",
    "hey_og_build": "Hey, og, ¿cómo va el build?",
}

NEGATIVOS = {
    "oye_ok": "Oye, ok.",
    "oye_hoy_no": "Oye, hoy no.",
    "oye_lo_que": "Oye lo que te digo.",
    "hey_que_hago": "Hey, ¿qué hago?",
    "hola": "Hola, ¿cómo estás?",
    "o_sea": "O sea, no sé.",
    "ojo": "Ojo con eso.",
    "oye_hugo": "Oye, ¿y Hugo?",
    "oye_once": "Oye, ¿hoy hay once?",
    "hey_todo_bien": "Hey, ¿todo bien?",
    "oye_oh": "Oye, oh, qué rico.",
    "oye_vamos": "Oye, ¿vamos?",
    "ok_gracias": "Ok, gracias.",
    "oye_hogar": "Oye, el hogar está listo.",
    "oye_ocho": "Oye, son las ocho.",
}

TELE = [
    "Buenas noches. En las noticias de hoy, el gobierno anunció nuevas medidas económicas para las regiones del sur.",
    "—Oye, Hugo, ¿viste lo que pasó anoche? —No, ¿qué pasó? —Se fue la luz en todo el barrio.",
    "Y atención, que viene el contragolpe, centro al área, cabezazo y gol. ¡Gol, gol de la selección!",
    "Hey, ¿qué tal? Bienvenidos a un nuevo capítulo. Hoy vamos a preparar unas empanadas de pino.",
    "Mañana se esperan lluvias en la zona central, con temperaturas entre ocho y dieciséis grados.",
    "—Oye, ¿hoy no ibas a llamar a tu mamá? —Sí, ok, ahora la llamo. —Ojo, que es tarde.",
    "El ministro señaló que el proyecto de ley será votado la próxima semana en el Congreso.",
    "Hey, ok, ok, tranquilo. Oye, hoy no quiero discutir, ¿ya?",
]


def ruta(nombre):
    return os.path.join(CARPETA, nombre + ".npy")


async def _tts(texto, voz, mp3, rate="+0%"):
    import edge_tts
    for intento in range(4):
        try:
            await edge_tts.Communicate(texto, voz, rate=rate).save(mp3)
            if os.path.getsize(mp3) > 500:
                return
        except Exception:
            await asyncio.sleep(1 + intento)
    raise RuntimeError(f"edge-tts no pudo: {voz} {texto}")


def _decodificar(mp3):
    from faster_whisper.audio import decode_audio
    return decode_audio(mp3, sampling_rate=RATE).astype(np.float32)


def _clip(nombre, texto, voz, rate="+0%"):
    r = ruta(nombre)
    if os.path.exists(r):
        return np.load(r)
    mp3 = r[:-4] + ".mp3"
    try:
        asyncio.run(_tts(texto, voz, mp3, rate))
    except RuntimeError as e:      # algunas voces no dicen ciertas frases: se omite el clip
        print("aviso:", e, file=sys.stderr)
        return None
    a = _decodificar(mp3)
    os.remove(mp3)
    np.save(r, a)
    return a


def ruido_fondo(seg, nivel, semilla=0):
    rng = np.random.default_rng(semilla)
    blanco = rng.standard_normal(int(RATE * seg))
    # "rosado" barato: blanco filtrado (mas grave, como una pieza con ventilador)
    k = np.ones(8) / 8
    r = np.convolve(blanco, k, mode="same")
    return (r / (np.std(r) + 1e-9) * nivel).astype(np.float32)


def musica(seg=60.0):
    r = ruta("musica")
    if os.path.exists(r):
        return np.load(r)
    t = np.arange(int(RATE * seg)) / RATE
    acordes = [(220, 277, 330), (196, 247, 294), (175, 220, 262), (196, 247, 294)]
    a = np.zeros_like(t)
    for i, ac in enumerate(acordes * int(seg / 8 + 1)):
        ini, fin = int(i * 2 * RATE), int((i + 1) * 2 * RATE)
        if ini >= len(t):
            break
        tt = t[ini:fin]
        for f in ac:
            a[ini:fin] += np.sin(2 * np.pi * f * tt) * 0.06
    # bombo y caja: golpes cada medio segundo
    rng = np.random.default_rng(3)
    for k in range(int(seg * 2)):
        p = int(k * 0.5 * RATE)
        n = int(0.08 * RATE)
        env = np.exp(-np.arange(n) / (0.015 * RATE))
        golpe = (np.sin(2 * np.pi * 60 * np.arange(n) / RATE) * 0.5 if k % 2 == 0 else rng.standard_normal(n) * 0.2) * env
        a[p:p + n] += golpe[: len(a[p:p + n])]
    a = a.astype(np.float32)
    np.save(r, a)
    return a


def tele():
    """~3-4 minutos de 'tele': parrafos de varias voces pegados con pausas cortas."""
    r = ruta("tele")
    if os.path.exists(r):
        return np.load(r)
    partes = []
    for i, voz in enumerate(VOCES[:11]):
        for j, texto in enumerate(TELE):
            if (i + j) % 3:
                continue
            c = _clip(f"tele_{i}_{j}", texto, voz)
            if c is not None:
                partes.append(c)
            partes.append(np.zeros(int(RATE * (0.25 + 0.5 * ((i * j) % 3))), dtype=np.float32))
    a = np.concatenate(partes)
    np.save(r, a)
    return a


def con_distancia(a, db, semilla=0):
    """Mas lejos: mas bajo y con el ruido de la pieza."""
    if db == 0:
        return a
    return (a * 10 ** (db / 20) + ruido_fondo(len(a) / RATE, 0.003, semilla)).astype(np.float32)


def enmarcar(a, antes=1.0, despues=1.5, nivel=0.0015, semilla=0):
    """Silencio de pieza antes y despues (como lo oiria el microfono)."""
    return np.concatenate([ruido_fondo(antes, nivel, semilla), a, ruido_fondo(despues, nivel, semilla + 1)])


def corpus():
    """[(grupo, nombre, audio)] grupo: positivo | negativo | tele | musica."""
    os.makedirs(CARPETA, exist_ok=True)
    out = []
    for vi, voz in enumerate(VOCES):
        for k, texto in POSITIVOS.items():
            a = _clip(f"pos_{k}__{voz}", texto, voz)
            if a is None:
                continue
            for db in (0, -12, -20):
                out.append(("positivo", f"{k}__{voz}__{db}dB", enmarcar(con_distancia(a, db, vi), semilla=vi)))
        for k, texto in NEGATIVOS.items():
            a = _clip(f"neg_{k}__{voz}", texto, voz)
            if a is not None:
                out.append(("negativo", f"{k}__{voz}", enmarcar(a, semilla=vi)))
    out.append(("tele", "tele", enmarcar(tele())))
    out.append(("musica", "musica", enmarcar(musica())))
    return out


if __name__ == "__main__":
    c = corpus()
    for g in ("positivo", "negativo", "tele", "musica"):
        xs = [a for gg, _, a in c if gg == g]
        print(g, len(xs), f"{sum(len(a) for a in xs) / RATE / 60:.1f} min")
    sys.exit(0)
