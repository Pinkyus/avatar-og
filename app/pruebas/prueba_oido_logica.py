"""Pruebas de la logica pura del oido (sin microfono ni modelos).

    cd og-avatar && python -m unittest discover -s pruebas -p "prueba_*.py"
"""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from oido_logica import Segmentador, confirmar, es_gatillo, GRAMATICA, BLOQUE  # noqa: E402

RATE = 16000


def silencio(seg, nivel=0.001):
    n = int(RATE * seg)
    rng = np.random.default_rng(1)
    return (rng.standard_normal(n) * nivel).astype(np.float32)


def voz(seg, nivel=0.1):
    t = np.arange(int(RATE * seg)) / RATE
    return (np.sin(2 * np.pi * 220 * t) * nivel).astype(np.float32)


def bloques(audio):
    for i in range(0, len(audio) - BLOQUE + 1, BLOQUE):
        yield audio[i:i + BLOQUE]


def correr(seg, audio):
    eventos = []
    for b in bloques(audio):
        eventos += seg.alimentar(b)
    return eventos


class PruebaConfirmar(unittest.TestCase):
    def test_frases_que_despiertan(self):
        for t in ["Oye og", "Hey og", "Oye, OG.", "ey og", "Oye, hog.", "Hey, o g.", "Oye Og!",
                  "¡Oye, og!", "Eh, oye og", "Oye óg", "Hey, OG", "Oyeog."]:
            ok, _ = confirmar(t)
            self.assertTrue(ok, t)

    def test_resto_de_la_frase(self):
        ok, resto = confirmar("Oye og, ¿qué hora es?")
        self.assertTrue(ok)
        self.assertEqual(resto, "¿qué hora es?")
        ok, resto = confirmar("Hey OG. Ponme música")
        self.assertTrue(ok)
        self.assertEqual(resto, "Ponme música")
        ok, resto = confirmar("Oye og.")
        self.assertEqual(resto, "")

    def test_frases_que_no(self):
        for t in ["Oye, ok", "Oye, hoy no", "Hola", "og", "Oye lo que te digo",
                  "y entonces oye og", "Oye, ojo", "Hey, ¿qué hago?", "", "   ", "Oye okey",
                  "Oye, o sea", "Hoy og", "Oye, ¿hoy?", "Oye, oh"]:
            ok, _ = confirmar(t)
            self.assertFalse(ok, repr(t))


class PruebaEncendido(unittest.TestCase):
    def test_encendido_despierta_con_resto(self):
        self.assertEqual(confirmar("Encendido, ¿qué hora es?"), (True, "¿qué hora es?"))
        self.assertEqual(confirmar("encendido"), (True, ""))
        self.assertTrue(es_gatillo("encendido [unk]"))

    def test_encendido_solo_al_comienzo(self):
        self.assertEqual(confirmar("El horno quedó encendido"), (False, ""))
        self.assertEqual(confirmar("¿Está encendido?")[0], False)


class PruebaGatillo(unittest.TestCase):
    def test_gatillo_acepta_el_saludo_al_inicio(self):
        for t in ["oye og", "oye", "hey og", "ey og", "oye ok", "hey"]:
            self.assertTrue(es_gatillo(t), t)

    def test_gatillo_rechaza(self):
        for t in ["", "[unk]", "og", "hola", "o"]:
            self.assertFalse(es_gatillo(t), t)

    def test_gramatica_tiene_unk(self):
        self.assertIn("[unk]", GRAMATICA)
        self.assertTrue(any("og" in g for g in GRAMATICA))


class PruebaSegmentador(unittest.TestCase):
    def test_un_segmento_con_preroll(self):
        s = Segmentador()
        ev = correr(s, np.concatenate([silencio(1.0), voz(0.8), silencio(1.2)]))
        tipos = [e[0] for e in ev]
        self.assertEqual(tipos.count("inicio"), 1)
        self.assertEqual(tipos.count("fin"), 1)
        fin = [e for e in ev if e[0] == "fin"][0]
        dur = len(fin[1]) / RATE
        # voz 0.8 + pre-roll ~0.5 + cola de silencio ~0.7
        self.assertGreater(dur, 1.6)
        self.assertLess(dur, 2.3)

    def test_inicio_trae_preroll_y_es_limpio(self):
        s = Segmentador()
        ev = correr(s, np.concatenate([silencio(1.0), voz(0.5), silencio(1.0)]))
        ini = [e for e in ev if e[0] == "inicio"][0]
        self.assertGreaterEqual(len(ini[1]) / RATE, 0.45)   # pre-roll
        self.assertTrue(ini[2])                             # limpio

    def test_silencio_no_genera_nada(self):
        s = Segmentador()
        self.assertEqual(correr(s, silencio(5.0)), [])

    def test_click_corto_no_es_voz(self):
        s = Segmentador()
        ev = correr(s, np.concatenate([silencio(1.0), voz(0.05), silencio(1.0)]))
        self.assertEqual(ev, [])

    def test_segmento_largo_se_corta_y_el_siguiente_no_es_limpio(self):
        s = Segmentador(max_seg=3.0)
        # habla seguida (silabas fuertes y debiles), mas larga que el maximo
        habla = np.concatenate([voz(0.2, 0.3) if i % 2 else voz(0.2, 0.08) for i in range(25)])
        ev = correr(s, np.concatenate([silencio(1.0), habla, silencio(1.0)]))
        inicios = [e for e in ev if e[0] == "inicio"]
        self.assertGreaterEqual(len(inicios), 2)
        self.assertTrue(inicios[0][2])
        self.assertFalse(inicios[1][2])

    def test_piso_de_ruido_se_adapta(self):
        s = Segmentador()
        # ruido de fondo constante mas fuerte que el umbral minimo: no debe ser "voz" eterna
        ev = correr(s, silencio(10.0, nivel=0.02))
        self.assertLessEqual(len([e for e in ev if e[0] == "inicio"]), 2)
        ev = correr(s, np.concatenate([voz(0.8, nivel=0.3), silencio(1.5, nivel=0.02)]))
        self.assertEqual([e[0] for e in ev].count("fin"), 1)

    def test_pausa_corta_no_parte_el_segmento(self):
        s = Segmentador()
        ev = correr(s, np.concatenate([silencio(1.0), voz(0.5), silencio(0.3), voz(0.5), silencio(1.2)]))
        self.assertEqual([e[0] for e in ev].count("inicio"), 1)

    def test_reiniciar_descarta_lo_que_iba(self):
        s = Segmentador()
        correr(s, np.concatenate([silencio(1.0), voz(0.5)]))
        s.reiniciar()
        ev = correr(s, silencio(1.5))
        self.assertEqual([e[0] for e in ev].count("fin"), 0)


if __name__ == "__main__":
    unittest.main()


# ───────────── Detector (Tarea 3): gatillo y Whisper falsos ─────────────
from oido_detector import Detector  # noqa: E402


class GatilloFalso:
    def __init__(self, texto):
        self.texto_fijo, self.recibido, self.reinicios = texto, 0, 0

    def nuevo(self):
        self.reinicios += 1
        self.recibido = 0

    def alimentar(self, audio):
        self.recibido += len(audio)

    def texto(self):
        return self.texto_fijo


class PruebaDetector(unittest.TestCase):
    def armar(self, gatillo, whisper):
        self.llamadas = []

        def transcribir(audio):
            self.llamadas.append(len(audio))
            return whisper

        self.g = GatilloFalso(gatillo)
        return Detector(self.g, transcribir)

    def correr(self, d, audio):
        ev = []
        for b in bloques(audio):
            ev += d.alimentar(b)
        return ev

    def test_despierta_con_resto(self):
        d = self.armar("oye og", "Oye og, ¿qué hora es?")
        ev = self.correr(d, np.concatenate([silencio(1.0), voz(1.2), silencio(1.2)]))
        tipos = [e[0] for e in ev]
        self.assertEqual(tipos, ["candidato", "despertar"])
        self.assertEqual(ev[1][2], "¿qué hora es?")
        self.assertEqual(len(self.llamadas), 1)

    def test_whisper_rechaza(self):
        d = self.armar("oye og", "Oye, ok.")
        ev = self.correr(d, np.concatenate([silencio(1.0), voz(0.8), silencio(1.2)]))
        self.assertEqual([e[0] for e in ev], ["candidato", "rechazado"])

    def test_sin_gatillo_no_llama_a_whisper(self):
        d = self.armar("[unk]", "Oye og")
        ev = self.correr(d, np.concatenate([silencio(1.0), voz(0.8), silencio(1.2)]))
        self.assertEqual(ev, [])
        self.assertEqual(self.llamadas, [])

    def test_gatillo_solo_mira_el_comienzo(self):
        d = self.armar("oye og", "Oye og")
        d.ventana = 1.0
        self.correr(d, np.concatenate([silencio(1.0), voz(4.0), silencio(1.2)]))
        # el gatillo recibio ~1 s (+ pre-roll), no los 4 s
        self.assertLess(self.g.recibido / RATE, 1.7)

    def test_segmento_continuacion_no_gatilla(self):
        d = self.armar("oye og", "Oye og")
        d.seg = Segmentador(max_seg=2.0)
        habla = np.concatenate([voz(0.2, 0.3) if i % 2 else voz(0.2, 0.08) for i in range(20)])
        ev = self.correr(d, np.concatenate([silencio(1.0), habla, silencio(1.2)]))
        # solo el primer segmento (limpio) pudo despertar
        self.assertLessEqual([e[0] for e in ev].count("despertar"), 1)
        self.assertEqual(self.g.reinicios, 1)

    def test_reiniciar(self):
        d = self.armar("oye og", "Oye og")
        self.correr(d, np.concatenate([silencio(1.0), voz(0.5)]))
        d.reiniciar()
        self.assertEqual(self.correr(d, silencio(2.0)), [])
