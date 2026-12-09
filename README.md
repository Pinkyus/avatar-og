# og

Asistente de escritorio con voz para Windows. Dices **"Oye og"**, suena un *tilín*,
aparece un orbe de partículas al centro de la pantalla y te escucha. Responde
hablando, frase por frase mientras piensa, y puede actuar en el PC: revisar tus
sesiones de Claude Code, leer páginas web, mirar la pantalla, lanzar trabajos y
recordar cosas entre conversaciones.

Nació de la idea de [JARVIS](https://github.com/ethanplusai/jarvis), que solo corre
en macOS. og no es un port: cada capacidad se rehízo para Windows, en español, y con
reglas de seguridad propias. La comparación punto por punto está en
[HOJA-DE-RUTA-JARVIS.md](HOJA-DE-RUTA-JARVIS.md).

## Qué hace

- **Despierta por voz** con "Oye og" y se esconde sola si no le hablas.
  Puedes interrumpirla hablándole encima, o con "para" o "espera".
- **Oído local:** el micrófono se procesa en el PC con Vosk (palabra de
  activación) y Whisper (transcripción). Al cerebro solo le llega el texto.
- **Cerebro:** Claude Code (`claude -p` en modo stream), con un proceso por canal
  (llamada de voz y chat), rotación de contexto cuando la conversación crece y
  personalidad en un archivo editable ([app/casa/CLAUDE.md](app/casa/CLAUDE.md)).
- **Voz:** edge-tts (Catalina, español de Chile), que habla mientras el texto llega.
- **Más de 30 herramientas** expuestas por un servidor MCP propio
  ([app/herramientas/og-mcp.js](app/herramientas/og-mcp.js)):

| Grupo | Ejemplos |
|---|---|
| Sesiones de Claude Code | ver cuáles están ocupadas o esperando, mandarles un mensaje, responder un diálogo |
| Trabajo propio | crear proyectos, lanzar corridas y builds con spec aprobada, ver su estado |
| Código | resumen de un repo, buscar, leer archivos, abrir en el editor |
| Web | leer y mirar páginas, consultar repos de GitHub, buscar |
| Pantalla | qué ventanas hay, captura de pantalla |
| Memoria | recordar, buscar recuerdos, notas por proyecto, diario |

- **Avisos en tiempo real:** si una sesión queda esperando permiso, og lo dice al
  tiro; los avisos menos urgentes se agrupan para la próxima pausa.

## Seguridad

Una asistente que puede actuar en el PC necesita frenos:

- **Freno de contenido ajeno:** si en un turno og leyó una web, un archivo, otra
  sesión o la pantalla, ese turno no puede mandar mensajes, lanzar trabajos ni
  ejecutar comandos. Así un texto malicioso en una página no puede darle órdenes.
- **Dice antes de actuar:** antes de mandar un mensaje a una sesión o ejecutar un
  comando, og muestra exactamente qué va a hacer y deja unos segundos para cancelar.
- El servidor de herramientas escucha solo en `127.0.0.1` y pide un token.
- Nunca lee `.env` ni claves.

Modelo de amenazas, cada defensa con su prueba y los límites conocidos: [docs/seguridad.md](docs/seguridad.md).

## Cómo está hecho

| Parte | Archivos |
|---|---|
| Ventana, bandeja y arranque | `app/main.js`, `app/arranque.js`, `app/despertar.js` (Electron) |
| Orbe de partículas | `app/orbe.js` (three.js) |
| Cerebro | `app/cerebro.js`, `app/llamada.js`, `app/interrumpir.js` |
| Oído | `app/oido.py`, `app/oido_detector.py`, `app/oido_logica.py` (Python) |
| Voz | `app/voz.py`, `app/voces.json` |
| Herramientas | `app/herramientas/` (Node, servidor MCP) |
| Pruebas | `app/pruebas/` (Node y Python; no gastan la suscripción) |

## Cómo empezó

La primera versión de og era un monito 2D que vivía en el escritorio
([monito-2d.html](monito-2d.html)). Después pasó a ser el orbe de partículas con voz.

<img src="og-escritorio.png" alt="Primera versión de og: un monito en el escritorio" width="220"> <img src="menu-og.png" alt="Menú de la primera versión" width="260">

## Uso

Instrucciones de uso, pausa y solución de problemas en [app/README.md](app/README.md).

Requisitos: Windows, Node.js, Python 3.12 y [Claude Code](https://claude.com/claude-code)
con sesión iniciada.

---

Hecho por [Davis](https://github.com/Pinkyus), con Claude Code como compañero de desarrollo.
