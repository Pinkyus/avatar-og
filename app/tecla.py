#!/usr/bin/env python3
"""
Aprieta UNA tecla en la consola de un proceso (una sesion de Claude Code en
consola), para responder un aviso de permiso o un dialogo.

    python tecla.py <pid> <return|escape|1-9>

Es lo mas peligroso de og: manda una pulsacion a otro programa. Por eso:
 1. El destino es el PID exacto: se engancha a SU consola (AttachConsole) y
    escribe en SU bufer de entrada (WriteConsoleInputW). No usa el foco ni
    "la ventana de adelante": si no puede engancharse, no aprieta NADA.
 2. El vocabulario es cerrado: Enter, Escape o un digito 1-9. Nunca texto.
 3. Nunca lanza excepcion: imprime una palabra (ok, sin_consola, error, tecla_invalida).

(JARVIS hace lo mismo en macOS con AppleScript y la tty de Terminal.app.)
"""
import ctypes
import sys
from ctypes import wintypes

TECLAS = {"return": (0x0D, "\r"), "escape": (0x1B, "\x1b")}
for _d in "123456789":
    TECLAS[_d] = (0x30 + int(_d), _d)

GENERIC_READ, GENERIC_WRITE = 0x80000000, 0x40000000
FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING = 1, 2, 3
KEY_EVENT = 0x0001
INVALID = ctypes.c_void_p(-1).value


class KEY_EVENT_RECORD(ctypes.Structure):
    _fields_ = [("bKeyDown", wintypes.BOOL), ("wRepeatCount", wintypes.WORD),
                ("wVirtualKeyCode", wintypes.WORD), ("wVirtualScanCode", wintypes.WORD),
                ("uChar", wintypes.WCHAR), ("dwControlKeyState", wintypes.DWORD)]


class _Evento(ctypes.Union):
    _fields_ = [("KeyEvent", KEY_EVENT_RECORD), ("_relleno", ctypes.c_byte * 16)]


class INPUT_RECORD(ctypes.Structure):
    _fields_ = [("EventType", wintypes.WORD), ("Event", _Evento)]


def main() -> str:
    if len(sys.argv) != 3 or not sys.argv[1].isdigit():
        return "error"
    pid, nombre = int(sys.argv[1]), sys.argv[2].lower()
    if nombre not in TECLAS:
        return "tecla_invalida"
    vk, ch = TECLAS[nombre]
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateFileW.restype = wintypes.HANDLE
    user32 = ctypes.WinDLL("user32")
    scan = user32.MapVirtualKeyW(vk, 0)

    k32.FreeConsole()
    if not k32.AttachConsole(wintypes.DWORD(pid)):
        return "sin_consola"
    try:
        h = k32.CreateFileW("CONIN$", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE,
                            None, OPEN_EXISTING, 0, None)
        if not h or h == INVALID:
            return "sin_consola"
        registros = (INPUT_RECORD * 2)()
        for i, abajo in enumerate((True, False)):
            registros[i].EventType = KEY_EVENT
            ke = registros[i].Event.KeyEvent
            ke.bKeyDown, ke.wRepeatCount, ke.wVirtualKeyCode = abajo, 1, vk
            ke.wVirtualScanCode, ke.uChar, ke.dwControlKeyState = scan, ch, 0
        escritos = wintypes.DWORD(0)
        ok = k32.WriteConsoleInputW(h, registros, 2, ctypes.byref(escritos))
        k32.CloseHandle(h)
        return "ok" if ok and escritos.value == 2 else "error"
    finally:
        k32.FreeConsole()


if __name__ == "__main__":
    try:
        r = main()
    except Exception:  # nunca revienta: el llamador siempre recibe una palabra
        r = "error"
    # La consola se solto: se escribe a stdout original (heredado del padre)
    try:
        sys.stdout.write(r + "\n")
        sys.stdout.flush()
    except Exception:
        pass
