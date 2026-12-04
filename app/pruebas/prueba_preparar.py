"""Pruebas de preparar.py: descargas con reanudar/verificar, sin tocar internet."""
import http.server
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import zipfile

APP = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, APP)

os.environ.setdefault("OG_PRUEBA_RAPIDA", "1")   # reintentos sin esperar
import preparar  # noqa: E402


def zip_falso():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("modelo-falso/am/final.mdl", "x" * 5000)
        z.writestr("modelo-falso/README", "hola")
    return b.getvalue()


class Servidor(http.server.BaseHTTPRequestHandler):
    archivos = {}
    pedidos = []
    cortar_en = None          # bytes: simula una conexion que se cae

    def log_message(self, *a):
        pass

    def do_GET(self):
        nombre = self.path.rsplit("/", 1)[-1]
        datos = self.archivos.get(nombre)
        Servidor.pedidos.append((nombre, self.headers.get("Range")))
        if datos is None:
            self.send_response(404)
            self.end_headers()
            return
        ini = 0
        rango = self.headers.get("Range")
        if rango:
            ini = int(rango.split("=")[1].split("-")[0])
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {ini}-{len(datos) - 1}/{len(datos)}")
        else:
            self.send_response(200)
        cuerpo = datos[ini:]
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        if Servidor.cortar_en is not None:
            self.wfile.write(cuerpo[:Servidor.cortar_en])
            Servidor.cortar_en = None
            self.wfile.flush()
            self.connection.shutdown(2)
            return
        self.wfile.write(cuerpo)


class PruebaPreparar(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.zip = zip_falso()
        Servidor.archivos = {"modelo-falso.zip": cls.zip, "archivo.bin": b"y" * 3000}
        cls.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Servidor)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="og-prep-")
        Servidor.pedidos = []
        self.modelo = {"nombre": "modelo-falso", "url": self.base + "/modelo-falso.zip",
                       "tamano": len(self.zip), "tipo": "zip", "carpeta": "modelo-falso"}
        self.avances = []

    def preparar(self, modelos):
        return preparar.preparar_modelos(modelos, self.dir, progreso=self.avances.append)

    def test_descarga_descomprime_y_marca(self):
        self.preparar([self.modelo])
        dest = os.path.join(self.dir, "modelo-falso")
        self.assertTrue(os.path.isfile(os.path.join(dest, "am", "final.mdl")))
        self.assertTrue(preparar.modelo_listo(self.modelo, self.dir))
        self.assertFalse(os.path.exists(os.path.join(self.dir, "modelo-falso.zip")))
        self.assertTrue(any(a.get("pct") == 100 for a in self.avances))

    def test_idempotente(self):
        self.preparar([self.modelo])
        n = len(Servidor.pedidos)
        self.preparar([self.modelo])
        self.assertEqual(len(Servidor.pedidos), n)

    def test_reanuda_si_se_corta(self):
        Servidor.cortar_en = 1000
        self.preparar([self.modelo])
        self.assertTrue(preparar.modelo_listo(self.modelo, self.dir))
        rangos = [r for _, r in Servidor.pedidos if r]
        self.assertTrue(rangos and rangos[0].startswith("bytes=1000"), Servidor.pedidos)

    def test_parcial_corrupto_se_descarta(self):
        with open(os.path.join(self.dir, "modelo-falso.zip.parcial"), "wb") as f:
            f.write(b"z" * (len(self.zip) + 50))       # mas grande de lo que debe: basura
        self.preparar([self.modelo])
        self.assertTrue(preparar.modelo_listo(self.modelo, self.dir))

    def test_tamano_equivocado_es_error(self):
        malo = dict(self.modelo, tamano=len(self.zip) + 1)
        with self.assertRaises(RuntimeError):
            preparar.preparar_modelos([malo], self.dir, progreso=lambda a: None, reintentos=1)
        self.assertFalse(preparar.modelo_listo(malo, self.dir))

    def test_archivo_suelto(self):
        m = {"nombre": "archivo", "url": self.base + "/archivo.bin", "tamano": 3000,
             "tipo": "archivo", "carpeta": "suelto", "archivo": "archivo.bin"}
        self.preparar([m])
        self.assertTrue(os.path.isfile(os.path.join(self.dir, "suelto", "archivo.bin")))
        self.assertTrue(preparar.modelo_listo(m, self.dir))

    def test_faltan_paquetes(self):
        self.assertEqual(preparar.faltan_paquetes([("json", "json"), ("no_existe_xyz", "no-existe-xyz")]),
                         ["no-existe-xyz"])

    def test_cli_revisar_no_toca_nada(self):
        env = dict(os.environ, OG_MODELOS=self.dir)
        r = subprocess.run([sys.executable, os.path.join(APP, "preparar.py"), "--revisar"],
                           capture_output=True, text=True, env=env, timeout=60)
        ult = json.loads(r.stdout.strip().splitlines()[-1])
        self.assertIn("faltan", ult)
        self.assertIn("vosk-model-small-es-0.42", ult["faltan"])
        self.assertEqual(os.listdir(self.dir), [])


if __name__ == "__main__":
    unittest.main()
