#!/usr/bin/env python3
"""
Deja listo lo que necesita el oido (y la voz) de og: paquetes de Python y
modelos locales. Lo corren iniciar-og.cmd (mostrando el avance) y og misma al
arrancar si algo falta. Es idempotente: si todo esta, no hace nada.

    python preparar.py            instala y descarga lo que falte
    python preparar.py --revisar  solo dice que falta (no toca nada)

Habla en lineas JSON por stdout:
    {"paso": "Descargando el oido (38 MB)", "pct": 42}
    {"faltan": [...]}            (--revisar)
    {"listo": true}  o  {"error": "..."}

Modelos en OG_MODELOS o ~/.og/modelos.
"""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

# (nombre para importar, nombre en pip)
PAQUETES = [
    ("vosk", "vosk"),
    ("sounddevice", "sounddevice"),
]

MODELOS = [
    {
        "nombre": "vosk-model-small-es-0.42",
        "que": "el oido de og",
        "url": "https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip",
        "tamano": 39817833,
        "tipo": "zip",
        "carpeta": "vosk-model-small-es-0.42",
    },
]

MARCA = ".completo"


def carpeta_modelos() -> str:
    if os.environ.get("OG_MODELOS"):
        return os.environ["OG_MODELOS"]
    datos = os.environ.get("OG_DATOS") or os.path.join(os.path.expanduser("~"), ".og")
    return os.path.join(datos, "modelos")


def ruta_modelo(nombre: str) -> str:
    """Carpeta de un modelo por su nombre (la usan oido.py y voz.py)."""
    for m in MODELOS:
        if m["nombre"] == nombre:
            return os.path.join(carpeta_modelos(), m["carpeta"])
    return os.path.join(carpeta_modelos(), nombre)


def faltan_paquetes(paquetes=PAQUETES):
    return [pip for mod, pip in paquetes if importlib.util.find_spec(mod) is None]


def modelo_listo(m, base) -> bool:
    return os.path.isfile(os.path.join(base, m["carpeta"], MARCA))


def _mb(n):
    return f"{n / 1e6:.0f} MB"


def descargar(url, destino, tamano, progreso, reintentos=8, etiqueta=""):
    """Descarga a destino.parcial reanudando con Range; verifica el tamano."""
    parcial = destino + ".parcial"
    if os.path.exists(parcial) and tamano and os.path.getsize(parcial) > tamano:
        os.remove(parcial)                              # basura de otra version
    ultimo_pct = -1
    for intento in range(reintentos):
        ya = os.path.getsize(parcial) if os.path.exists(parcial) else 0
        if tamano and ya == tamano:
            break
        pedido = urllib.request.Request(url, headers={"User-Agent": "og-preparar/1"})
        if ya:
            pedido.add_header("Range", f"bytes={ya}-")
        try:
            with urllib.request.urlopen(pedido, timeout=30) as r:
                if ya and r.status != 206:              # el servidor no reanuda: desde cero
                    ya = 0
                with open(parcial, "ab" if ya else "wb") as f:
                    while True:
                        trozo = r.read(256 * 1024)
                        if not trozo:
                            break
                        f.write(trozo)
                        ya += len(trozo)
                        if tamano:
                            pct = min(99, int(ya * 100 / tamano))
                            if pct != ultimo_pct:
                                ultimo_pct = pct
                                progreso({"paso": f"Descargando {etiqueta} ({_mb(tamano)})", "pct": pct})
            if not tamano or os.path.getsize(parcial) >= tamano:
                break
        except Exception as e:  # red lenta o cortada: se reintenta desde donde iba
            progreso({"paso": f"La descarga se corto ({e.__class__.__name__}), reintento", "pct": max(ultimo_pct, 0)})
            time.sleep(min(2 ** intento, 20) if not os.environ.get("OG_PRUEBA_RAPIDA") else 0.05)
    final = os.path.getsize(parcial) if os.path.exists(parcial) else 0
    if tamano and final != tamano:
        if final > tamano:
            os.remove(parcial)
        raise RuntimeError(f"no pude descargar {url} ({final} de {tamano} bytes)")
    os.replace(parcial, destino)


def instalar_modelo(m, base, progreso, reintentos=8):
    os.makedirs(base, exist_ok=True)
    final = os.path.join(base, m["carpeta"])
    etiqueta = m.get("que", m["nombre"])
    if m["tipo"] == "zip":
        z = os.path.join(base, m["nombre"] + ".zip")
        descargar(m["url"], z, m["tamano"], progreso, reintentos, etiqueta)
        progreso({"paso": f"Descomprimiendo {etiqueta}", "pct": 100})
        tmp = tempfile.mkdtemp(prefix=".desc-", dir=base)
        try:
            with zipfile.ZipFile(z) as zf:
                zf.extractall(tmp)
            dentro = os.path.join(tmp, m["carpeta"])
            origen = dentro if os.path.isdir(dentro) else tmp
            if os.path.isdir(final):
                shutil.rmtree(final)
            shutil.move(origen, final)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
            try:
                os.remove(z)
            except OSError:
                pass
    else:  # un archivo suelto (por ejemplo un modelo ONNX)
        os.makedirs(final, exist_ok=True)
        descargar(m["url"], os.path.join(final, m["archivo"]), m["tamano"], progreso, reintentos, etiqueta)
        progreso({"paso": f"Listo {etiqueta}", "pct": 100})
    with open(os.path.join(final, MARCA), "w", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S"))


def preparar_modelos(modelos, base, progreso, reintentos=8):
    for m in modelos:
        if not modelo_listo(m, base):
            instalar_modelo(m, base, progreso, reintentos)


def _url(m):
    """OG_URL_MODELOS (solo pruebas) reemplaza el servidor de cada modelo."""
    base = os.environ.get("OG_URL_MODELOS")
    if not base:
        return m
    return dict(m, url=base.rstrip("/") + "/" + m["url"].rsplit("/", 1)[-1])


def instalar_paquetes(nombres, progreso):
    progreso({"paso": "Instalando " + ", ".join(nombres), "pct": 0})
    r = subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                        "--no-input", "-q", *nombres],
                       capture_output=True, text=True, creationflags=0x08000000)
    if r.returncode != 0:
        raise RuntimeError("pip no pudo instalar " + ", ".join(nombres) + ": " + (r.stderr or r.stdout)[-400:])
    importlib.invalidate_caches()


def faltantes():
    base = carpeta_modelos()
    return faltan_paquetes() + [m["nombre"] for m in MODELOS if not modelo_listo(m, base)]


def main():
    decir = lambda d: print(json.dumps(d, ensure_ascii=False), flush=True)  # noqa: E731
    if "--revisar" in sys.argv:
        decir({"faltan": faltantes()})
        return 0
    try:
        p = faltan_paquetes()
        if p:
            instalar_paquetes(p, decir)
        preparar_modelos([_url(m) for m in MODELOS], carpeta_modelos(), decir)
    except Exception as e:
        decir({"error": str(e)})
        return 1
    decir({"listo": True})
    return 0


if __name__ == "__main__":
    sys.exit(main())
