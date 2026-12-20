# og → JARVIS: hoja de ruta

Pedido de Davis (2026-11-22): que og sea lo más parecido posible a JARVIS
(github.com/ethanplusai/jarvis), o mejor. JARVIS solo corre en macOS, así que
no se instala: se rehace cada capacidad en og (Electron + Node, Windows).
Clon de referencia: `~\jarvis` (en la carpeta del usuario).

Estado: ✅ hecho · 🔨 en esta tanda · ➖ no aplica en Windows (con motivo)

## 1. Cerebro y voz

| JARVIS | og | Estado |
|---|---|---|
| Un `claude -p` vivo, stream-json, respuesta a pedazos | `cerebro.js`, un proceso por canal (voz, chat) | ✅ |
| Habla frase por frase mientras escribe (`SentenceSplitter`) | `crearCortador` + `voz.py` vivo | ✅ |
| Orbe de partículas con estados | `orbe.js` en `og.html` | ✅ |
| Sin clave de API: se borran `ANTHROPIC_*`/`CLAUDE_*` del entorno | `entornoLimpio()` | ✅ |
| Solo sus herramientas: `--tools` en lista blanca + `--strict-mcp-config` + `--setting-sources project` | igual, con servidor MCP propio `og-mcp.js` | ✅ |
| Personalidad en un archivo editable (`jarvis_home/CLAUDE.md`) | `casa/CLAUDE.md`, en español, og en femenino | ✅ |
| Modelo del cerebro configurable (Sonnet por defecto) | ajuste por canal: llamada Sonnet, chat Opus | ✅ |
| Rotación de contexto cuando la conversación crece ("compactando", orbe atenuado) | presupuesto de tokens por canal, rota con resumen al diario | ✅ |
| "start fresh": descarta todo lo leído | "empezar de cero" por voz o chat | ✅ |
| Palabras para cortar: wait/no/stop/cancel/hold on | para/alto/espera/no/cancela/basta... | ✅ |
| Prioridades al hablar: urgente interrumpe, normal, baja se agrupa en la próxima pausa ("Before I forget —") | cola de avisos con las tres prioridades ("Antes de que se me olvide —") | ✅ |
| Voz Fish Audio (de pago) | edge-tts Catalina (gratis), ya andaba | ✅ |
| Micrófono con Web Speech de Chrome | Whisper local en español, ya andaba | ✅ |

## 2. Herramientas (las 32 de JARVIS + búsqueda web)

| Grupo | Herramientas | En og |
|---|---|---|
| Sesiones | `list_sessions`, `session_detail`, `steer_session`, `enable_session_inbox`, `answer_dialog` | Lee `~/.claude/sessions/*.json` (existe en Windows: estado busy/idle y `waitingFor`). Mensajes por *named pipe* en vez de socket Unix. `answer_dialog` solo para sesiones de consola (tecla exacta al proceso, sin depender del foco); las de la app de escritorio se responden en la app. ✅ |
| Trabajo propio | `create_project`, `spawn_run`, `run_status`, `cancel_run`, `list_projects` | Corridas registradas en `datos/corridas/` (JSON), siempre terminan en estado final. ✅ |
| Builds reales | `start_build`, `build_status`, `review_document`, `approve_document`, `run_command`, `open_in_terminal` | Spec en `docs/superpowers/specs/`, plan con casillas, aprobación con huella del texto, "reemplazada" si cambia. `start_build` con `resume` retoma un build cortado sin reescribir el plan (misma sesión de claude si quedó guardada; si no, una nueva que recibe el plan marcado), con la spec aún aprobada y sin otra corrida viva. ✅ |
| Leer código | `repo_overview`, `search_repo`, `read_file`, `open_in_editor` | Node puro (no hay `rg`), con límites y archivos sensibles bloqueados; VS Code para abrir. ✅ |
| Web | `read_page`, `look_at_page`, `open_in_browser`, `github_repo`, `WebSearch`, `WebFetch` | Página leída en una ventana oculta de Electron (sin Playwright); GitHub por su API (no hay `gh`). ✅ |
| Pantalla | `what_is_on_screen`, `look_at_screen` | Lista de ventanas de Windows; captura con Electron como imagen para el cerebro. ✅ |
| Memoria | `remember`, `recall`, `project_note`, `write_journal` | Carpeta de Markdown, un hecho por archivo; `memoria.md` sigue siendo el índice (el bot de Telegram lo sigue leyendo). ✅ |
| Otros | `usage_status`, `connections` | Uso de la suscripción desde `rate_limit_event` (+ avisos al 70/80/90 %); conexiones MCP en `~/.og/conexiones.json`. ✅ |

## 3. Seguridad (se copia la idea, no se relaja)

- **Freno de contenido ajeno** (taint gate): si en un turno og leyó una web, un
  archivo, otra sesión, una corrida o la pantalla, ese turno no puede actuar
  (mandar mensajes, lanzar corridas, ejecutar comandos). Para escribir memoria
  el bloqueo dura toda la generación del cerebro, hasta "empezar de cero".
- **Leer en voz alta antes de actuar** (`steer_session`, `answer_dialog`,
  `run_command`): og dice/muestra exactamente qué va a hacer y hay unos segundos
  para cancelar. En la ventana aparece como tarjeta con "Cancelar".
- Servidor de herramientas solo en 127.0.0.1, con token en un archivo.
- Nunca lee `.env`, claves ni nada fuera del proyecto pedido.

## 4. Avisos en tiempo real

- Vigilante de sesiones cada 2 s. Sesión que queda esperando permiso o
  respuesta → aviso **urgente** (en llamada lo dice al tiro; si no, notificación
  de Windows + tarjeta en la ventana). Sesión que terminó → aviso **bajo**,
  agrupado.
- Corridas y builds que terminan → aviso.
- Límite de 5 h al 70/80/90 % → aviso.

## 5. Propuestas y aprobación

- Lluvia de ideas: una pregunta a la vez; luego 2 o 3 enfoques con el
  recomendado; confirma antes de construir; pregunta el modelo.
- La spec se muestra en la ventana con secciones numeradas: "cambia la 3",
  "quita la 5", "aprobado" (por voz o escribiendo, o con botón).

## 6. Tablero

Dentro del panel de og (bajo el orbe), con seis pestañas: Corridas, Sesiones,
Memoria, Specs, Proyectos, Uso. Desde 2026-12-07 ya no es una ventana aparte:
el botón de cuadritos lo muestra u oculta, y "Tablero" de la bandeja (o
`--tablero`) abre el panel con el tablero a la vista.

## Cómo se usa (2026-11-22)

- **Abrir og**: el acceso directo `og` del escritorio. Un solo panel (1280x800,
  recuerda el tamaño): a la izquierda el orbe y el **tablero**; a la derecha el
  chat, siempre visible, con el micrófono de la **llamada** junto a la caja.
- **Modelos**: menú ⋮ → "Modelo del chat" (Opus por defecto) y "Modelo de la
  llamada" (Sonnet por defecto, responde más rápido).
- **Frenar**: Esc, el menú "Parar a og", o decir "para / espera / no /
  cancela" en la llamada. Cancela también lo que iba a hacer.
- **"empezar de cero"**: dicho o escrito, descarta todo lo leído (reabre la
  memoria si quedó bloqueada por contenido ajeno).
- **Construir algo**: "quiero construir X en <proyecto>" → og pregunta de a
  una → muestra opciones → escribe la spec → "aprobado" o botón → pregunta el
  modelo → arranca el build. Avance: "¿cómo va el build?" o pestaña Corridas.
- **Conectar servicios**: agregar servidores MCP en `~/.og/conexiones.json`
  (bloque `mcpServers`, como en el README de cada servidor) y reiniciar og.
- **Personalidad**: `~/.og/casa/CLAUDE.md` (se copia una vez de la app; esa
  copia es de Davis y nunca se pisa).
- **Pruebas** (no gastan suscripción): doble clic en
  `og-avatar\pruebas\correr-pruebas.cmd` → 36 pruebas.

## Archivos

| Archivo | Qué es |
|---|---|
| `main.js` | La app: el panel, avisos, leer-antes-de-actuar, vigilante, datos del tablero |
| `cerebro.js` | Un claude.exe vivo por canal, rotación, diario, freno |
| `llamada.js`, `oido.py`, `voz.py` | La llamada (Whisper → cerebro → frases → edge-tts) |
| `og.html`, `orbe.js` | El panel: barra, orbe + tablero a la izquierda, chat con tarjetas a la derecha |
| `preload-og.js` | Puente del panel con main.js (`og` y `tablero`) |
| `tablero.html` | El tablero de seis pestañas (va en un iframe dentro de `og.html`) |
| `herramientas/catalogo.js` | Las 35 herramientas que ve el cerebro |
| `herramientas/og-mcp.js` | El servidor MCP que reenvía a og |
| `herramientas/servidor.js` | Freno de contenido ajeno, memoria protegida, preparar acciones |
| `herramientas/*.js` | Sesiones, corridas, builds, código, web, pantalla, memoria, uso, conexiones |
| `tecla.py` | Aprieta UNA tecla en la consola de un PID exacto |
| `casa/CLAUDE.md` | La personalidad (plantilla) |

## Qué queda distinto a propósito

- `answer_dialog` no puede apretar teclas en la app de escritorio de Claude
  (no tiene consola); JARVIS tampoco puede fuera de Terminal.app.
- og no corre en el navegador: es su propia ventana (Davis lo eligió).
- El bot de Telegram sigue siendo aparte (PowerShell) con sus propios permisos.
