"""Pruebas de voz.py: motores de voz, eleccion por pedido y respaldo a Catalina.

Las que usan edge-tts necesitan internet (es la voz de siempre de og); si no hay
red se saltan con aviso.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import unittest

APP = os.path.join(os.path.dirname(__file__), "..")
PY = sys.executable


def hay_red():
    try:
        socket.create_connection(("speech.platform.bing.com", 443), timeout=4).close()
        return True
    except OSError:
        return False


RED = hay_red()


class Voz:
    def __init__(self, **env):
        e = dict(os.environ)
        e.update(env)
        self.p = subprocess.Popen([PY, os.path.join(APP, "voz.py")], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, text=True, encoding="utf-8", env=e)
        assert json.loads(self.p.stdout.readline()).get("listo")

    def pedir(self, d):
        self.p.stdin.write(json.dumps(d) + "\n")
        self.p.stdin.flush()
        return json.loads(self.p.stdout.readline())

    def cerrar(self):
        self.p.stdin.close()
        self.p.wait(timeout=20)
        self.p.stdout.close()


class PruebaVoz(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="og-voz-")
        self.vacio = tempfile.mkdtemp(prefix="og-modelos-vacio-")

    def salida(self, n):
        return os.path.join(self.dir, f"f{n}.mp3")

    def test_lista_de_voces(self):
        v = Voz()
        r = v.pedir({"cmd": "voces"})
        v.cerrar()
        ids = [x["id"] for x in r["voces"]]
        self.assertIn("edge:es-CL-CatalinaNeural", ids)
        self.assertTrue(any(i.startswith("kokoro:") for i in ids), ids)
        self.assertIn("defecto", r)

    @unittest.skipUnless(RED, "sin internet")
    def test_protocolo_viejo_sin_voz_es_catalina(self):
        v = Voz()
        r = v.pedir({"id": 1, "texto": "Hola Davis.", "salida": self.salida(1)})
        v.cerrar()
        self.assertEqual(r["id"], 1)
        self.assertTrue(os.path.getsize(r["ruta"]) > 1000)
        self.assertEqual(r["voz_usada"], "edge:es-CL-CatalinaNeural")

    @unittest.skipUnless(RED, "sin internet")
    def test_voz_edge_pedida(self):
        v = Voz()
        r = v.pedir({"id": 2, "texto": "Hola Davis.", "salida": self.salida(2), "voz": "edge:en-US-AvaMultilingualNeural"})
        v.cerrar()
        self.assertEqual(r["voz_usada"], "edge:en-US-AvaMultilingualNeural")
        self.assertTrue(os.path.getsize(r["ruta"]) > 1000)

    @unittest.skipUnless(RED, "sin internet")
    def test_kokoro_sin_modelo_cae_a_catalina(self):
        v = Voz(OG_MODELOS=self.vacio)
        r = v.pedir({"id": 3, "texto": "Hola Davis.", "salida": self.salida(3), "voz": "kokoro:ef_dora"})
        v.cerrar()
        self.assertEqual(r["voz_usada"], "edge:es-CL-CatalinaNeural")
        self.assertTrue(os.path.isfile(r["ruta"]))

    def test_sin_red_cae_a_windows(self):
        v = Voz(OG_MODELOS=self.vacio, OG_VOZ_SIN_RED="1")
        r = v.pedir({"id": 4, "texto": "Hola Davis.", "salida": self.salida(4), "voz": "kokoro:ef_dora"})
        v.cerrar()
        self.assertEqual(r["voz_usada"], "windows")
        self.assertTrue(os.path.getsize(r["ruta"]) > 1000)
        self.assertTrue(r["ruta"].endswith(".wav"))

    def test_voz_desconocida_cae_a_catalina_o_windows(self):
        v = Voz(OG_VOZ_SIN_RED="1")
        r = v.pedir({"id": 5, "texto": "Hola.", "salida": self.salida(5), "voz": "nada:raro"})
        v.cerrar()
        self.assertIn(r["voz_usada"], ("edge:es-CL-CatalinaNeural", "windows"))

    @unittest.skipUnless(RED, "sin internet")
    def test_defecto_es_la_elegida(self):
        import json as _j
        elegida = _j.load(open(os.path.join(APP, "voces.json"), encoding="utf-8"))["defecto"]
        v = Voz()
        r = v.pedir({"id": 7, "texto": "Hola.", "salida": self.salida(7), "voz": "defecto"})
        v.cerrar()
        self.assertEqual(r["voz_usada"], elegida)

    def test_texto_vacio(self):
        v = Voz()
        r = v.pedir({"id": 6, "texto": "  **  ", "salida": self.salida(6)})
        v.cerrar()
        self.assertEqual(r.get("error"), "vacio")


if __name__ == "__main__":
    unittest.main()
