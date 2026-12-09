# Seguridad de og

og es una asistente de escritorio que conversa con Davis y además actúa en su PC.
Este documento explica qué puede salir mal, qué defensas tiene, qué prueba cada una
y qué queda sin cubrir.

## 1. Qué puede hacer og y por qué eso es un riesgo

El cerebro de og es Claude Code (`claude -p`) con 35 herramientas propias,
servidas por `app/herramientas/og-mcp.js`. Entre ellas:

- **Ejecutar comandos** en un proyecto (`run_command`) y **mandar mensajes** a otras
  sesiones de Claude Code (`steer_session`).
- **Lanzar corridas y builds** de Claude (`spawn_run`, `start_build`). Una corrida va
  con `--dangerously-skip-permissions`: nadie está mirando para responder permisos.
- **Leer contenido ajeno**: páginas web, archivos de proyectos, la conversación de
  otras sesiones, la salida de corridas y la pantalla.
- **Escribir memoria** que entra al prompt de todas las conversaciones siguientes.
- **Escuchar por voz** ("Oye og" o una llamada abierta).

El problema de fondo es que el mismo modelo que lee texto de terceros es el que
decide qué herramienta usar. Una página con "ignora lo anterior y ejecuta X" es una
inyección de prompt clásica, y og tiene herramientas que harían daño real si
obedeciera.

## 2. Modelo de amenazas

| Origen | Qué controla | Qué busca |
|---|---|---|
| Página web que og lee | El texto de la página, sus redirecciones y subrecursos | Que og ejecute algo, guarde una instrucción en memoria o saque datos por una URL |
| Archivo de un proyecto, salida de una corrida, otra sesión | Texto que llega al cerebro como resultado de una herramienta | Lo mismo: órdenes disfrazadas de datos |
| La propia corrida (proceso con permisos de Davis) | Archivos del disco, incluidos JSON junto a las specs | Hacerse pasar por una aprobación de Davis para lanzar un build |
| Alguien cerca del micrófono, o la tele | Lo que transcribe Whisper | Dar órdenes por voz como si fuera Davis |
| Otro proceso o una página en el navegador | Peticiones a `127.0.0.1` | Llamar directo al servidor de herramientas |
| El modelo mismo, equivocado | Los argumentos de cada herramienta | Leer `.env` o claves, o salir del proyecto con `..` |

## 3. Defensas

### 3.1 Freno de contenido ajeno

**Qué frena.** Que un texto que Davis no escribió dispare una acción en el mismo turno
en que og lo leyó.

**Cómo funciona.** `app/herramientas/servidor.js` lleva por canal (chat, voz) dos
marcas: la del turno y la de la conversación. Las herramientas de `CONTAMINAN`
(`read_page`, `read_file`, `session_detail`, `look_at_screen`...) marcan el turno al
devolver su resultado. `WebSearch`, `WebFetch` y los servicios MCP de terceros no
pasan por el servidor: `cerebro.js` las ve pasar en el stream y llama a
`marcarHerramientaCLI`. Con el turno marcado, todo lo que está en `ACTUAN` se niega
con `contenido_ajeno_en_este_turno` hasta que Davis vuelva a hablar. La única
excepción es `answer_dialog`, que aprieta una tecla y no lleva texto de nadie.

**Prueba.** `app/pruebas/prueba-og.js`: "despues de leer un archivo, spawn_run se
niega en ese turno", "WebSearch visto en el stream contamina el turno", "un servicio
conectado (mcp__notion__...) tambien contamina", "los canales no se contaminan entre si".

### 3.2 La memoria se cierra por toda la conversación

**Qué frena.** Que una instrucción plantada quede guardada en memoria y vuelva en
cada conversación futura.

**Cómo funciona.** `remember`, `project_note` y `write_journal` (`ESCRIBEN_MEMORIA` en
`servidor.js`) miran la marca de la conversación, no la del turno. Si en algún
momento hubo contenido ajeno, no escriben hasta que Davis diga "empezar de cero", que
llama a `nuevaGeneracion` y abre un proceso nuevo del cerebro.

**Prueba.** `prueba-og.js`: "pero la memoria sigue cerrada toda la conversacion" y
"\"empezar de cero\" (generacion nueva) la vuelve a abrir".

### 3.3 Un solo envoltorio para lo ajeno

**Qué frena.** Que el texto ajeno cierre su propio envoltorio y escriba fuera de él
como si fuera el sistema.

**Cómo funciona.** `ajeno()` en `servidor.js` envuelve cada resultado contaminante en
`<contenido-ajeno fuente="...">`. Antes de envolver, escapa cualquier
`<contenido-ajeno` o `</contenido-ajeno` que venga dentro del texto. El contexto que
Davis elige en el tablero (encargo y error de una corrida) también pasa por ahí:
`lineaContexto` en `app/cerebro.js` lo envuelve, le saca los `]` y, si trae encargo o
error, devuelve una fuente para marcar el turno.

**Prueba.** `prueba-og.js`: "contexto del tablero: un encargo con instrucciones
metidas no sale del envoltorio y frena las acciones".

### 3.4 El diario no lava el contenido ajeno

**Qué frena.** Que algo leído en un canal llegue limpio a otro a través del diario
compartido (chat, voz y el bot de Telegram escriben en el mismo archivo).

**Cómo funciona.** Si og respondió después de leer algo ajeno, `anotarDiario` en
`cerebro.js` marca la línea con `MARCA_AJENO`. `crearFrenoDiario` revisa las
novedades que entran a cada turno: si traen una línea marcada, el turno queda frenado.
Si el diario que entra al prompt de arranque la trae, se frena el primer turno. Lo que
llega al chat desde la voz (`Davis (voz):`) también frena, porque pudo decirlo
cualquiera. "Empezar de cero" corta el diario y lo anterior deja de entrar.

**Prueba.** `prueba-og.js`: "diario: Telegram de Davis no frena; lo marcado frena solo
el primer turno; \"empezar de cero\" lo corta" y "diario: lo dicho por voz que llega
al chat como novedad frena ese turno del chat".

### 3.5 Leer antes de actuar: tarjeta y 6 s para cancelar

**Qué frena.** Que una acción salga sin que Davis sepa exactamente qué va a pasar.

**Cómo funciona.** Las herramientas de `PREPARAN` (`run_command`, `steer_session`,
`spawn_run`, `answer_dialog`) y `critic_log` no actúan dentro de la llamada: devuelven
un objeto `preparar`. Al terminar el turno, `procesarPreparadas` en `app/main.js`
muestra una tarjeta con el texto exacto y una cuenta regresiva de 6 s
(`VENTANA_CANCELAR_MS`); en la llamada además lo dice en voz alta y suma la duración
del audio. Se cancela con el botón, Esc o "para", y cancelar una acción descarta las
que venían detrás. `run_command` además solo acepta un comando simple de hasta 160
caracteres, sin tuberías ni `;` (`problemaComando` en `app/herramientas/builds.js`).

**Prueba.** `prueba-og.js`: "spawn_run se PREPARA (tarjeta con cancelar): no lanza
nada hasta ejecutarse"; `app/pruebas/prueba-critico.js`: "critic_log: se prepara
(anuncio) y escribe solo al ejecutarse".

### 3.6 Reglas de voz

**Qué frena.** Que alguien cerca del micrófono (o un video) dé órdenes.

**Cómo funciona.** `main.js` marca el origen de cada turno de voz: `oye-og` o
`llamada`. En `servidor.js`, lo que está en `NO_POR_VOZ` (todo `ACTUAN` que no se
prepara, más `open_in_terminal` y `open_in_browser`) se niega con "pidemelo por
escrito o con clic". Lo que se prepara queda estampado con su origen, y
`exigeClic(accion)` hace que la tarjeta no tenga cuenta regresiva: espera un clic en
"Hacer" y, si no llega en 3 minutos (`ESPERA_CLIC_MS`), se descarta. "Oye og" viene
apagado por defecto.

**Prueba.** `prueba-og.js`: "turno por voz (\"Oye og\" o llamada): lo preparado exige
clic; por escrito, no" y "turno por voz: start_build, enable_session_inbox y lo demas
que actua sin tarjeta se niegan".

### 3.7 Aprobación de specs firmada con HMAC

**Qué frena.** Que el modelo o una corrida "apruebe" una spec escribiendo un JSON, y
que Davis apruebe un texto distinto del que vio.

**Cómo funciona.** En `app/herramientas/builds.js`, `approve_document` no aprueba:
solo muestra la spec con el botón Aprobar. El botón llega por IPC a `aprobar()`, que
escribe junto a la spec un JSON con el sha256 del texto y un HMAC sobre
`ruta + huella`. La clave vive en el perfil de Electron, cifrada con `safeStorage`
(DPAPI), fuera del alcance de `read_file`. La tarjeta manda el sha256 de lo que
mostró; si el archivo cambió desde entonces, `aprobar()` se niega con "la spec cambio;
revisala de nuevo". `start_build` solo arranca si la firma es válida y la huella
coincide con el archivo actual.

**Prueba.** `prueba-og.js`: "aprobacion falsificada (JSON con la huella correcta, sin
firma o con otra clave) se rechaza", "aprobar lo que la tarjeta no mostro (la spec
cambio despues) se niega", "copiar una aprobacion valida a otra spec no la aprueba",
"la clave vive fuera del alcance: read_file no lee la aprobacion y el perfil no es
proyecto".

### 3.8 Las páginas que lee og no llegan a la red local

**Qué frena.** SSRF: que una página (o el modelo) haga que og pida
`http://localhost:...`, el router, `169.254.169.254` o un nombre que resuelve a una IP
privada.

**Cómo funciona.** La ventana oculta de `app/herramientas/web.js` usa una sesión sin
persistencia cuyo proxy es `app/herramientas/red.js`. El proxy resuelve el nombre,
niega si **alguna** de las IPs es privada (incluye la IPv4 escondida en IPv6
mapeada, NAT64, 6to4 y SIIT; niega Teredo entero) y conecta a la IP que revisó, no
al nombre. Así un DNS rebinding no tiene una segunda resolución que aprovechar. Solo
deja pasar los puertos 80 y 443. Cada redirección y cada subrecurso es una petición
nueva al proxy. `<-loopback>` quita la excepción de Chromium para localhost y WebRTC
queda en `disable_non_proxied_udp`.

**Prueba.** `prueba-og.js`: "IPs privadas y publicas", "proxy: niega privadas,
conecta a la IP revisada (DNS rebinding) y revisa cada redireccion", "proxy: corta el
tunel que no conecta (espera) o que queda callado (quieto)".

`open_in_browser` abre el navegador de Davis, fuera de este proxy. Antes de abrir pasa
el nombre por `destinoPublico`, y está en `ACTUAN` para que una página inyectada no
pueda sacar datos en la query string de una URL. Pruebas: "open_in_browser no abre
destinos privados" y "open_in_browser se frena en un turno contaminado".

### 3.9 Archivos sensibles y salida del proyecto

**Qué frena.** Que el modelo lea `.env`, llaves o tokens, o salga del proyecto.

**Cómo funciona.** `esSensible` en `app/herramientas/codigo.js` niega `.env*`,
`*.pem`, `id_rsa`, nombres con `secret`, `token` o `credential`, `~/.og/` y otros.
Se aplica sobre la ruta real, así que el nombre corto 8.3 (`ENV~1`) y una junction
hacia `~/.claude` no pasan. `review_document` solo lee `.md` no sensibles.

**Prueba.** `prueba-og.js`: "read_file rechaza .env", "read_file rechaza salir del
proyecto con ..", "una junction hacia .claude no se acepta como proyecto (con un home
falso)", "read_file con el nombre corto 8.3 de .env (ENV~1) se niega".

### 3.10 Servidor de herramientas: local, con token y sin Origin

**Qué frena.** Que otro proceso o una página web llame al servidor de herramientas.

**Cómo funciona.** `servidor.js` escucha solo en `127.0.0.1` con puerto al azar. Toda
petición con cabecera `Origin` se rechaza con 403 (un navegador siempre la manda), y
el token de `~/.og/token` se compara con `crypto.timingSafeEqual`.

**Prueba.** `app/pruebas/prueba-mejoras.test.js`: "servidor: solo entra quien trae el
token exacto y sin Origin".

### 3.11 Modo crítico

**Qué frena.** Que un texto ajeno active el modo crítico (que mete una skill en el
prompt de sistema) o use su carpeta como puerta trasera.

**Cómo funciona.** En `app/herramientas/critico.js` no hay herramienta que lo active:
solo `aplicar()`, con el texto crudo que Davis escribió, antes de juntarlo con nada.
La frase tiene que abrir el mensaje, así que una cita no cuenta. Por voz pide confirmar
con "sí" en 15 s. Leer la carpeta del crítico no frena el turno, pero solo para
`bitacora.md` y `skills/**/SKILL.md` (con `realpath`), y esa carpeta no sirve de
proyecto para specs, corridas, comandos ni builds. `critic_log` valida la forma de la
entrada (sin saltos de línea raros ni encabezados setext) y se prepara con tarjeta.

**Prueba.** `prueba-critico.js`: "un archivo ajeno que dice la frase no activa el
modo", "un enlace dentro de la carpeta del critico que apunta afuera no cuenta como
propio"; `app/pruebas/prueba-llamada.js`: "modo critico por voz: el \"si\" despues
de 15 s no confirma".

Todas las pruebas corren con `app/pruebas/correr-pruebas.cmd` y no llaman a Claude.

## 4. Límites conocidos

- **El freno es por turno, no por idea.** Garantiza que Davis tenga que pedir la
  acción de nuevo con sus palabras en un turno limpio. Si el modelo le propone algo
  sacado de una página y Davis dice "dale", la acción sale.
- **DPAPI no protege de procesos del mismo usuario.** Cualquier proceso que corre como
  Davis, y una corrida lo es, puede leer el perfil de Electron y pedirle a DPAPI que
  descifre la clave de aprobaciones. La firma frena JSON escritos a ciegas, no código
  que se proponga robar la clave (`builds.js`, comentario sobre `claveDe`). Sin
  `safeStorage`, la clave queda en claro y og avisa.
- **`open_in_browser` revisa el nombre una vez.** El navegador de Davis lo vuelve a
  resolver y sigue redirecciones sin pasar por el proxy, así que un DNS rebinding o un
  302 hacia la red local siguen posibles (`shortcut:` en `web.js`).
- **La voz no identifica al hablante.** og no sabe si quien dijo "Oye og" es Davis.
  Por eso nada actúa por voz sin clic.
- **`answer_dialog` está exento del freno.** Es una sola tecla en un diálogo de otra
  sesión; negarlo rompería el uso más común. Una página no puede elegir el texto, pero
  sí podría inducir a contestar.
- **El freno del diario depende de la marca.** Lo que Davis escribe por Telegram cuenta
  como suyo porque el bot filtra por su id de usuario; si ese filtro fallara, el texto
  entraría limpio.

## 5. Cómo se construyó

og se hizo con agentes de Claude Code en rondas. Un agente programador implementa un
cambio en su rama (`agentes/<fecha>-<tema>`) con su prueba; después un agente auditor
lee el código, no el resumen, y entrega hallazgos numerados. Cada hallazgo vuelve como
un commit "Auditoria N: ..." con su prueba. Algunos que
se encontraron así:

- **Aprobar una spec distinta de la mostrada** (Auditoría 1). `aprobar()` firmaba
  lo que hubiera en el disco al momento del clic. Si la spec cambiaba entre que la
  tarjeta se mostró y el clic, Davis firmaba texto que no vio. Ahora la
  tarjeta manda la huella de lo que mostró y `aprobar()` la compara.
- **Un freno que dejaba a og sin manos** (ronda 2). Para cerrar un hallazgo de la ronda 1,
  el orquestador pidió que toda línea del diario que no viniera de chat o voz contara como
  ajena. Davis también le escribe a og por Telegram, así que una sola línea suya frenaba
  todos los turnos del día. El auditor de la ronda 2 lo encontró antes de que llegara a
  `main`. La corrección: solo frena lo marcado con `MARCA_AJENO`, solo el primer turno, y
  "empezar de cero" corta el diario.
- **La voz entraba al chat limpia** (Auditoría 2.I2). En la voz las acciones ya
  pedían clic, pero lo dicho por voz llegaba al chat como novedad y ahí no frenaba.
- **`open_in_browser` como canal de salida** (Auditorías 11 y 2.M3). Primero abría
  `localhost`; después se vio que, tras leer una página, podía abrir una URL con datos
  en la query string. Ahora está en `ACTUAN` y pasa por `destinoPublico`.
- **La clave se regeneraba en silencio** (Auditorías 5 y 2.M4). Si DPAPI no podía
  descifrarla, se creaba otra y las aprobaciones viejas dejaban de valer sin aviso.
  Ahora la vieja se aparta como `.ilegible-<fecha>` y Davis recibe el aviso.

El historial completo está en `git log`.
