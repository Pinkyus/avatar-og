#!/usr/bin/env python3
"""
Le da ordenes al monito og (la app de escritorio) escribiendo comando.json.

    python og.py ir X Y [izq]      ir a pensar junto al punto X,Y (pixeles de pantalla, como pc.py)
    python og.py ventana "titulo"  ir junto a la ventana cuyo titulo contiene ese texto
    python og.py volver            volver a su lugar
    python og.py pensar | nopensar

Despues de que el bot responde, el monito vuelve solo a su lugar a los 8 s.
"""

import ctypes
import json
import os
import sys
import time
from ctypes import wintypes

COMANDO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "comando.json")
ANCHO = 260  # ancho de la ventana del monito

try:
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # coordenadas fisicas, igual que pc.py
except Exception:
    pass
user32 = ctypes.windll.user32


def escribir(cmd: dict) -> None:
    cmd["id"] = time.time()
    tmp = COMANDO + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cmd, f)
    os.replace(tmp, COMANDO)


def buscar_ventana(texto: str):
    texto = texto.lower()
    hallados = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cada(hwnd, _):
        if not user32.IsWindowVisible(hwnd) or user32.IsIconic(hwnd):
            return True
        n = user32.GetWindowTextLengthW(hwnd)
        if not n:
            return True
        buf = ctypes.create_unicode_buffer(n + 1)
        user32.GetWindowTextW(hwnd, buf, n + 1)
        titulo = buf.value
        if texto in titulo.lower() and titulo != "og - avatar":
            r = wintypes.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(r))
            hallados.append((titulo, (r.left, r.top, r.right, r.bottom)))
        return True

    user32.EnumWindows(cada, 0)
    return hallados


def junto_a_ventana(rect):
    """Elige el punto y el lado: afuera a la derecha, si no cabe a la izquierda, si no adentro."""
    l, t, r, b = rect
    ancho_pantalla = user32.GetSystemMetrics(0)
    y = t + (b - t) * 0.45
    if r + ANCHO <= ancho_pantalla:
        return r, y, 1
    if l - ANCHO >= 0:
        return l, y, -1
    return r - ANCHO + 30, b - 200, 1  # maximizada: adentro, abajo a la derecha, mirando hacia el contenido


def main(a):
    if not a:
        print(__doc__)
        return 1
    accion = a[0].lower()
    if accion == "ir" and len(a) >= 3:
        lado = -1 if len(a) > 3 and a[3].lower().startswith("izq") else 1
        escribir({"accion": "ir", "x": int(float(a[1])), "y": int(float(a[2])), "lado": lado})
    elif accion == "ventana" and len(a) >= 2:
        h = buscar_ventana(a[1])
        if not h:
            print(f"No encuentro una ventana visible con '{a[1]}'")
            return 1
        if len(h) > 1:
            print("Varias coinciden, uso la primera (la de mas arriba):")
            for titulo, _ in h:
                print("  -", titulo)
        x, y, lado = junto_a_ventana(h[0][1])
        escribir({"accion": "ir", "x": int(x), "y": int(y), "lado": lado})
        print(f"og va junto a: {h[0][0]}")
    elif accion == "volver":
        escribir({"accion": "volver"})
    elif accion in ("pensar", "nopensar"):
        escribir({"accion": "pensar", "valor": accion == "pensar"})
    else:
        print(__doc__)
        return 1
    print("ok")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
