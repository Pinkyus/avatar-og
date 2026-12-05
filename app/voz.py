#!/usr/bin/env python3
"""
Boca de og: queda corriendo durante la llamada (como oido.py) y convierte cada
frase en audio apenas llega, para que og hable frase por frase mientras Claude
sigue escribiendo. Evita pagar el arranque de Python en cada frase.

Lee una linea JSON por pedido en stdin:
    {"id": 1, "texto": "...", "salida": "C:/.../x.mp3", "voz": "edge:es-CL-CatalinaNeural"}
    {"cmd": "voces"}
Responde una linea JSON por pedido:
    {"id": 1, "ruta": "C:/.../x.mp3", "voz_usada": "..."}  o  {"id": 1, "error": "..."}
    {"voces": [{"id", "nombre", "local"}], "defecto": "..."}   (de voces.json)

Motores ("voz"):
    edge:<voz>     voces neuronales de Microsoft (edge-tts, necesita internet)
    kokoro:<voz>   Kokoro, corre local (modelo en ~/.og/modelos/kokoro)
    windows        la voz de Windows (SAPI), sin internet
Si la voz pedida falla, cae a Catalina (edge) y si eso falla, a Windows.
Sin campo "voz" usa Catalina (o OG_VOZ), como siempre; "defecto" = la elegida en voces.json.
"""
import asyncio
import json
import os
import subprocess
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
BOT = os.path.join(os.path.expanduser("~"), "OneDrive", "Documentos", "Starog", "Automatización", "bot-telegram")
sys.path.insert(0, AQUI)
sys.path.insert(0, BOT)
sys.stdout.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8")

try:
    from hablar import limpiar  # noqa: E402  (la misma limpieza que el bot)
except Exception:  # sin el bot: limpieza minima
    import re

    def limpiar(t: str) -> str:
        t = re.sub(r"`([^`]*)`", r"\1", t or "")
        t = re.sub(r"[*_#>]+", "", t)
        t = re.sub(r"https?://\S+", "un enlace", t)
        return re.sub(r"\s+", " ", t).strip()

import preparar  # noqa: E402

CATALINA = "edge:es-CL-CatalinaNeural"
# La lista y la voz elegida (por pruebas/evaluar_voces.py) viven en voces.json,
# que tambien lee la ventana para el menu "Voz de og".
with open(os.path.join(AQUI, "voces.json"), encoding="utf-8") as _f:
    _CAT = json.load(_f)
VOZ_ELEGIDA = _CAT["defecto"]
VOCES = _CAT["voces"]

_kokoro = None


async def _edge(texto: str, voz: str, salida: str) -> str:
    import edge_tts

    await edge_tts.Communicate(texto, voz).save(salida)
    if not os.path.isfile(salida) or os.path.getsize(salida) < 500:
        raise RuntimeError("edge-tts no genero audio")
    return salida


def con_edge(texto: str, voz: str, salida: str) -> str:
    if os.environ.get("OG_VOZ_SIN_RED"):
        raise RuntimeError("sin red (prueba)")
    return asyncio.run(_edge(texto, voz, salida))


def _wav(ruta: str, audio, rate: int) -> str:
    import wave

    import numpy as np
    with wave.open(ruta, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
    return ruta


def archivos_kokoro():
    d = os.path.join(preparar.carpeta_modelos(), "kokoro")
    for m in ("kokoro-v1.0.onnx", "kokoro-v1.0.fp16.onnx", "kokoro-v1.0.int8.onnx"):
        if os.path.isfile(os.path.join(d, m)) and os.path.isfile(os.path.join(d, "voices-v1.0.bin")):
            return os.path.join(d, m), os.path.join(d, "voices-v1.0.bin")
    return None


def con_kokoro(texto: str, voz: str, salida: str) -> str:
    global _kokoro
    if _kokoro is None:
        f = archivos_kokoro()
        if not f:
            raise RuntimeError("falta el modelo de Kokoro")
        from kokoro_onnx import Kokoro
        _kokoro = Kokoro(*f)
    audio, rate = _kokoro.create(texto, voice=voz, speed=1.0, lang="es")
    return _wav(os.path.splitext(salida)[0] + ".wav", audio, rate)


def con_windows(texto: str, salida: str) -> str:
    """SAPI de Windows: sin internet. Sale en .wav."""
    wav = os.path.splitext(salida)[0] + ".wav"
    txt = os.path.splitext(salida)[0] + ".txt"
    with open(txt, "w", encoding="utf-8") as f:
        f.write(texto)
    ps = (
        "Add-Type -AssemblyName System.Speech;"
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;"
        "try { $s.SelectVoiceByHints('Female','NotSet',0,[Globalization.CultureInfo]'es-MX') } catch {};"
        "$s.SetOutputToWaveFile($env:VOZ_OUT);"
        "$s.Speak([IO.File]::ReadAllText($env:VOZ_IN, [Text.Encoding]::UTF8));"
        "$s.Dispose()"
    )
    try:
        subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
                       env=dict(os.environ, VOZ_IN=txt, VOZ_OUT=wav), check=True,
                       capture_output=True, timeout=60, creationflags=0x08000000)
    finally:
        try:
            os.remove(txt)
        except OSError:
            pass
    if not os.path.isfile(wav) or os.path.getsize(wav) < 1000:
        raise RuntimeError("la voz de Windows no genero audio")
    return wav


def sintetizar(texto: str, voz: str, salida: str) -> str:
    if voz.startswith("edge:"):
        return con_edge(texto, voz[5:], salida)
    if voz.startswith("kokoro:"):
        return con_kokoro(texto, voz[7:], salida)
    if voz == "windows":
        return con_windows(texto, salida)
    raise RuntimeError("voz desconocida: " + voz)


def cadena(voz: str):
    out = []
    for v in (voz, CATALINA, "windows"):
        if v and v not in out:
            out.append(v)
    return out


def main() -> None:
    print(json.dumps({"listo": True}), flush=True)
    for linea in sys.stdin:
        linea = linea.strip()
        if not linea:
            continue
        try:
            pedido = json.loads(linea)
        except ValueError:
            continue
        if pedido.get("cmd") == "voces":
            print(json.dumps({"voces": VOCES, "defecto": VOZ_ELEGIDA}, ensure_ascii=False), flush=True)
            continue
        pid, salida = pedido.get("id"), pedido.get("salida", "")
        texto = limpiar(pedido.get("texto", ""))
        if not texto:
            print(json.dumps({"id": pid, "error": "vacio"}), flush=True)
            continue
        voz = pedido.get("voz") or os.environ.get("OG_VOZ") and ("edge:" + os.environ["OG_VOZ"]) or CATALINA
        if voz == "defecto":
            voz = VOZ_ELEGIDA
        resp = None
        for v in cadena(voz):
            try:
                ruta = sintetizar(texto, v, salida)
                resp = {"id": pid, "ruta": ruta, "voz_usada": v}
                break
            except Exception as e:  # una frase mala no debe tumbar la llamada
                print(f"voz: {v} fallo ({e})", file=sys.stderr, flush=True)
        print(json.dumps(resp or {"id": pid, "error": "no hubo voz"}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
