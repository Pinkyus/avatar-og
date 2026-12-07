# Plan: despertar a og por voz

Spec: `docs/superpowers/specs/2026-11-23-despertar-a-og-por-voz-design.md` (aprobada por Davis, 2026-11-23).

## Donde vive el codigo

- App: `C:\Users\josse\AppData\Local\Programs\og-avatar\` (en adelante **APP**). No es repositorio git: no hay commits; al cerrar cada tarea se copia lo tocado al respaldo `OneDrive\Documentos\Starog\Automatización\avatar-og\app\` (regla de la app: mantenerlo sincronizado).
- Python: `C:\Users\josse\AppData\Local\Programs\Python\Python312\python.exe` (en adelante **PY**).
- Datos operativos: `~/.og` (en adelante **DATOS**). Los modelos van en `DATOS\modelos\`.
- Pruebas JS: `pruebas\prueba-og.js` (36 ok al empezar) + las nuevas; se corren con `electron.exe` y `ELECTRON_RUN_AS_NODE=1`. Pruebas Python: `PY -m unittest discover -s pruebas -p "prueba_*.py"` desde APP.

## Hechos del PC que condicionan el diseño (averiguados antes de planificar)

- og esta corriendo AHORA y esta sesion es una corrida hija de ese proceso: **no se puede reiniciar ni matar la og real durante el build** (mataria el build). Todo lo que necesite una og viva se prueba con una instancia aislada (`OG_PERFIL`, `OG_DATOS`, `OG_INICIO`, `OG_SIN_BOT`).
- Microfono por defecto: "External Mic (Realtek)"; salida por defecto: "Auriculares". CPU i5-10300H (8 hilos), 16 GB RAM.
- Ya instalados: faster-whisper 1.2.1 (modelo `small` en cache), edge-tts, onnxruntime, numpy, psutil. Instalables por pip: vosk, sounddevice, kokoro-onnx (probado).
- Vosk espanol chico (`vosk-model-small-es-0.42`, 38 MB) tiene "oye", "hey", "ey", "og" en su vocabulario (no "hog"). En modo gramatica reconoce bien "oye" pero confunde "og" con "ok"/"hoy"/"lo": sirve como detector **permisivo** ("cree oir"), no como juez. El juez es Whisper.
- Whisper con `initial_prompt="Oye og."` convierte algunos "Oye, ok" en "Oye og." → el prompt de confirmacion se elige midiendo con el corpus (Tarea 3), no a ojo.
- Internet lento (~300 KB/s): las descargas necesitan reintentos y reanudar.
- `spawn('powershell.exe')` desde Electron sale al instante sin ejecutar (leccion vieja): nada de PowerShell desde main.js.
- La carpeta Inicio (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`) es real (no virtualizada). Electron trae `shell.writeShortcutLink`.

## Arquitectura (decidida)

```
oido.py (Python, vivo siempre)              main.js (Electron)
  - transcribe rutas (como antes)    <-->     despertar.js  (maquina de estados, timers)
  - {"cmd":"escuchar"/"pausar"}               llamada.js    (usa el oido compartido)
  - microfono -> VAD -> Vosk (gatillo)        og.html       (mic de la llamada, interrupcion)
    -> Whisper (confirma) -> evento           arranque.js   (acceso directo en Inicio)
       {"evento":"despertar","resto":...}     preparar.py   (paquetes y modelos)
```

- **Un solo oido**: `oido.py` pasa a ser el proceso de Whisper de og para todo: transcribe lo de la llamada (protocolo viejo intacto: una ruta por linea → `{"texto"}`) y, cuando main se lo pide, escucha el microfono buscando "Oye og"/"Hey og". Motivo: Whisper queda cargado una sola vez (RAM) y la llamada que sigue al despertar empieza sin "Conectando..." de varios segundos.
- Mientras hay llamada, el oido deja de escuchar el microfono (la ventana ya lo escucha) y vuelve a escuchar cuando la llamada termina.
- Toda la logica con decisiones (segmentar, gatillo, confirmar, estados, eco) vive en funciones puras con pruebas; los procesos solo las cablean.

---

## Tarea 1: Logica pura del oido (`oido_logica.py`)

Funciones sin microfono ni modelos, para probarlas solas.

- [x] 1.1 Escribir `pruebas/prueba_oido_logica.py` (unittest) que falle: `Segmentador` (VAD por energia con piso de ruido adaptable, pre-roll de 0,5 s, exige >= 0,4 s de silencio antes del inicio, corta tras `silencio_fin` s, maximo `max_seg` s), `es_gatillo(texto_vosk)`, `confirmar(texto_whisper) -> (bool, resto)`, `GRAMATICA`.
- [x] 1.2 Casos de `confirmar`: si "Oye og", "Hey og", "Oye, OG.", "ey og", "Oye og, ¿que hora es?" (resto "¿que hora es?"), "Oye, hog", "Hey, o g"; no "Oye, ok", "Oye, hoy no", "Hola", "og" solo, "Oye lo que te digo", "y entonces oye og" (no al inicio), "Oye, ojo", "Hey, ¿que hago?".
- [x] 1.3 Implementar `oido_logica.py` hasta que las pruebas pasen; correrlas y leer la salida.
- [x] 1.4 Revision con ojos frescos (casos borde: texto vacio, tildes, mayusculas, signos ¡¿); copiar al respaldo.

## Tarea 2: Preparacion automatica de paquetes y modelos (`preparar.py`)

Que og funcione al primer intento sin que Davis instale nada.

- [x] 2.1 Prueba que falla `pruebas/prueba_preparar.py`: con `OG_DATOS` temporal y un servidor HTTP local (`http.server` en un hilo) que sirve un zip falso: descarga, verifica tamano, descomprime, es idempotente (segunda vez no descarga), re-descarga si el archivo quedo corrupto/incompleto, reanuda con `Range`; `faltan_paquetes(["json", "no_existe_xyz"]) == ["no_existe_xyz"]`; emite progreso como lineas JSON.
- [x] 2.2 Implementar `preparar.py`: lista RECURSOS (paquetes pip: vosk, sounddevice; modelo `vosk-model-small-es-0.42`: URL, tamano del zip 39 817 833 bytes, carpeta resultante). Modos: `--revisar` (imprime `{"faltan": [...]}` sin tocar nada) y normal (`PY -m pip install <faltantes>`, descarga a `<zip>.parcial` con reintentos y `Range`, verifica tamano, descomprime a carpeta temporal y renombra). Una linea JSON por avance (`{"paso","pct"}`) y al final `{"listo": true}` o `{"error": "..."}`. Carpeta de modelos: `OG_MODELOS` o `DATOS\modelos`. URL base sobreescribible con `OG_URL_MODELOS` (solo pruebas).
- [x] 2.3 Correr las pruebas; luego correr `preparar.py` de verdad contra `DATOS\modelos` y verificar que el modelo queda en `DATOS\modelos\vosk-model-small-es-0.42`.
- [x] 2.4 Revision; respaldo.

Decision: los paquetes se instalan en el Python de siempre (PY) con `pip install`, sin entorno virtual: es el mismo Python que ya usan `oido.py`/`voz.py`/el bot; un venv duplicaria faster-whisper (cientos de MB) sin beneficio.

## Tarea 3: Detector, corpus de prueba y ajuste con numeros

Sin Davis no hay voz real: se fabrica un corpus repetible con voces TTS variadas y se ajusta el detector midiendo. El detector es una clase sin microfono, asi la evaluacion y `oido.py` usan exactamente el mismo codigo.

- [x] 3.0a Prueba que falla en `pruebas/prueba_oido_logica.py`: `Detector(reconocer_gatillo, transcribir)` (ambos inyectados, falsos en la prueba) recibe bloques con `alimentar(bloque)` y devuelve eventos: `candidato` cuando el gatillo acepta el primer tramo, `despertar`/`rechazado` tras confirmar el segmento completo; no llama a `transcribir` si el gatillo no acepto; no gatilla a mitad de un segmento largo.
- [x] 3.0b Implementar `oido_detector.py` (`Detector` + `GatilloVosk(modelo)` real) y pasar la prueba.
- [x] 3.1 `pruebas/corpus.py`: genera (y cachea en `DATOS\pruebas-corpus\`) clips 16 kHz: positivos "Oye og", "Hey og", "Oye og, ¿que hora es?", "Oye, og" con >= 8 voces (es-CL, es-MX, es-AR, es-ES, es-PE, es-CO, en-US multilingues); negativos parecidos ("Oye, ok", "Oye, hoy no", "Oye lo que te digo", "Hey, ¿que hago?", "Hola, ¿como estas?", "o sea", "ojo") + 3 minutos de "tele" (parrafos de noticias/programa leidos por varias voces, pegados) + musica sintetica (acordes con ritmo); variantes de distancia: atenuado -12 dB y -20 dB con ruido de fondo.
- [ ] 3.2 `pruebas/evaluar_despertar.py`: corre la cadena completa (Segmentador → Vosk gramatica → Whisper confirmar) sobre cada clip (como si fuera microfono, en bloques) y reporta: aciertos por positivos, despertares falsos en negativos/tele/musica, disparos de Vosk por minuto de tele (costo de CPU), latencia de confirmacion. Escribe el reporte en `docs/superpowers/plans/2026-11-23-evaluacion-despertar.md`.
- [ ] 3.3 Ajustar con el reporte: gramatica de Vosk, palabras gatillo, `initial_prompt` de Whisper (sin prompt / "og" neutral / otro), modelo de confirmacion (`small` vs `base`), umbrales del segmentador. Criterio: **0 despertares falsos** en todos los negativos, tele y musica; maximo acierto en positivos (meta >= 90 % a volumen normal). Anotar aqui la decision y los numeros.
- [ ] 3.4 Pasar los valores elegidos a los valores por defecto de `oido_logica.py` y agregar a `prueba_oido_logica.py` los casos de texto que salieron del corpus; correr las pruebas.

## Tarea 4: `oido.py` escucha el microfono y confirma

- [x] 4.1 Pruebas que fallan `pruebas/prueba_oido_proceso.py`: lanza `oido.py` como subproceso con `OG_OIDO_FUENTE=<wav>` (fuente de archivo en vez de microfono: tras `OG_OIDO_FUENTE_ESPERA` s entrega el wav en bloques a velocidad real y despues silencio sin fin; los modelos se leen de `OG_MODELOS`, por defecto `DATOS\modelos`) y verifica: (a) protocolo viejo: escribir una ruta → `{"texto": ...}`; (b) `{"cmd":"escuchar"}` con un clip positivo → `{"evento":"despertar","texto":...,"resto":...}`; (c) clip negativo → ningun `despertar`; (d) `{"cmd":"pausar"}` → `{"evento":"estado","escuchando":false}` y no hay eventos; (e) un pedido de transcripcion mientras escucha se responde igual y en orden; (f) con `OG_MODELOS` vacio → `{"evento":"error","motivo":"falta-modelo"}` y la transcripcion sigue funcionando.
- [x] 4.2 Implementar en `oido.py`: hilo lector de stdin (rutas = transcribir, JSON = comandos), hilo de escucha (sounddevice 16 kHz mono, bloques de 50 ms; o la fuente de archivo) que alimenta el `Detector` de la Tarea 3; Whisper con un candado (nunca dos transcripciones a la vez); escritura a stdout con candado (lineas nunca mezcladas). Microfono cerrado del todo en pausa. Reabre el microfono si se cae (cambio de dispositivo) con espera creciente.
- [x] 4.3 Correr las pruebas.
  - 2026-12-07: 5 de 6 ok. test_b falla por el prompt de confirmacion, no por oido.py: el segmentador entrega el clip entero, y Whisper small con `PROMPT_CONFIRMAR` actual escribe "O Jack, ¿Qué hora es?" (0/78 positivos del corpus confirman; con "Oye og." 33/78 y este clip pasa). Se arregla al elegir el prompt en 3.3/3.4.
- [x] 4.4 Medir CPU en reposo: `oido.py` escuchando el microfono real en silencio 60 s, con psutil (promedio por proceso, % de una CPU). Meta: < 2 %. Anotar numero.
  - 2026-12-07: **0,76 % de un nucleo** (0,09 % del total, 8 hilos), RAM 486 MB (Whisper `small` cargado); 60 s tras 10 s de calentamiento, sin eventos; el PC tenia otra evaluacion pesada corriendo. Sin guardar audio.
- [ ] 4.5 Revision; respaldo. Comprobar que la og vieja que esta corriendo sigue pudiendo usar `oido.py` (protocolo viejo) — es el mismo archivo.

## Tarea 5: Maquina de estados del despertar (`despertar.js`)

- [x] 5.1 Prueba que falla `pruebas/prueba-despertar.js` (con reloj falso inyectado): estados `escuchando`/`despierta`/`pausado`/`apagado`; `alDespertar(resto)` → pide mostrar ventana + empezar llamada + pausar el oido; sin `resto` espera la primera frase 8 s y si no hay voz → esconder; con `resto` la manda como primera frase; `terminoDeHablar` → 5 s → esconder; `vozEmpezo` cancela; frase descartada (vacia) → vuelve a contar 5 s; `pensando`/acciones pendientes no cuentan; `usuarioActivo` (tecla/clic en la ventana) cancela el esconder para esa conversacion; al esconder o colgar → el oido vuelve a escuchar; `pausar(ms)` y su fin; `apagar`/`encender`; una llamada abierta a mano no se esconde sola.
- [x] 5.2 Implementar `despertar.js` (sin Electron: recibe funciones `mostrar`, `esconder`, `empezarLlamada`, `terminarLlamada`, `oidoEscuchar(bool)`, `mandarTexto`, `ahora`, `setTimeout`).
- [x] 5.3 Correr las pruebas; revision; respaldo.

Decision: la primera espera tras "Oye og" es 8 s (la spec solo fija los 5 s despues de responder; tras despertarla uno a veces piensa que pedir). Decision: si Davis toca la ventana (tecla o clic) durante una conversacion despertada por voz, ya no se esconde sola: esta usandola a mano.

## Tarea 6: Interrumpir a og mientras habla (`interrumpir.js`)

- [x] 6.1 Prueba que falla `pruebas/prueba-interrumpir.js`: `crearDetectorVoz()` decide "Davis empezo a hablar" con el nivel del mic y el nivel de lo que og esta sonando (aprende la ganancia del eco; con audifonos el eco es ~0): el eco solo no dispara; voz por encima del eco >= 250 ms si; `esEco(texto, dicho)`: "hola davis te faltan tres puntos" contra lo que og dijo → eco; "espera dime otra cosa" → no eco; texto vacio → eco; `decidirInterrupcion(texto, dicho)` → `'parar'` (palabra de freno), `'seguir-con'` (frase nueva: og se calla y la toma como pregunta), `'ignorar'` (eco).
- [x] 6.2 Implementar `interrumpir.js` (UMD: `module.exports` en Node, `window.Interrumpir` en og.html).
- [x] 6.3 Correr pruebas; revision; respaldo.

Decision: mientras se transcribe lo que oyo, og baja su volumen al 25 % (no se calla al tiro, porque podria ser su propio eco); si era Davis se calla del todo y lo escucha; si era eco, vuelve el volumen. Asi la interrupcion se siente inmediata y el eco no la corta.

## Tarea 7: Voz mas natural, con Catalina de respaldo

Decision: ElevenLabs queda fuera de la comparacion: exige cuenta y clave de API (Davis tendria que configurarla, contra la vara de "sin configurar nada") y es de pago por caracter. Kokoro corre local y gratis, y es el otro ejemplo que da la spec.

- [x] 7.1 Prueba que falla `pruebas/prueba_voz.py`: `voz.py` acepta `{"voz": "<motor:voz>"}` por pedido; motores `edge:<nombre>` y `kokoro:<voz>`; si el motor pedido falla (kokoro sin modelo, edge sin red simulada con variable) cae a `edge:es-CL-CatalinaNeural` y si eso falla a la voz de Windows; responde `{"ruta", "voz_usada"}`. Lista de voces `{"cmd":"voces"}`.
- [x] 7.2 Implementar en `voz.py` (Kokoro con kokoro-onnx: escribe WAV; modelo en `DATOS\modelos\kokoro`).
- [ ] 7.3 `pruebas/evaluar_voces.py`: para cada candidata (Catalina; Kokoro `ef_dora`; edge `en-US-AvaMultilingualNeural`, `en-US-EmmaMultilingualNeural`; `es-CL-LorenzoNeural` no: og es mujer) sintetiza 8 frases tipicas de og y mide: inteligibilidad (Whisper → % de palabras bien), latencia de la primera frase, y calidad DNSMOS (modelo ONNX de Microsoft, `sig_bak_ovr.onnx`, local). Reporte en `docs/superpowers/plans/2026-11-23-evaluacion-voces.md`.
- [ ] 7.4 Elegir la voz por defecto con la regla: descartar las con < 95 % de inteligibilidad o > 2 s de latencia; de las que quedan, la de mayor DNSMOS OVRL; si dos estan a menos de 0,1, gana la de acento chileno (og es chilena). Anotar decision y numeros aqui. Si la elegida necesita modelo (Kokoro), agregarlo a RECURSOS de `preparar.py` y a su prueba.
- [ ] 7.5 Correr pruebas; revision; respaldo. (La og vieja que corre usa `voz.py`: el protocolo viejo sin campo `voz` debe seguir funcionando igual.)

## Tarea 8: Integracion en og (main.js, llamada.js, og.html)

- [x] 8.1 Pruebas que fallan en `pruebas/prueba-llamada.js` (cerebro, oido y voz falsos inyectados; nada llama a Claude): `crearLlamada({ oido, crearCerebro })` usa el oido compartido y no lo cierra al colgar; `llamada.fraseTexto(texto, decir)` responde igual que `frase` pero sin audio; `llamada.dichoReciente()` devuelve lo que og va diciendo (para el eco); la voz elegida viaja en cada pedido a `voz.py`.
- [x] 8.2 `llamada.js`: inyeccion de `oido`/`crearCerebro`, `fraseTexto`, `dichoReciente`, voz por ajuste. Correr pruebas (las 36 viejas tambien).
- [x] 8.3 `main.js`: arrancar el oido compartido al inicio; conectar `despertar.js` (mostrar = ventana al centro de la pantalla donde esta el mouse, siempre encima mientras dura, guardando y devolviendo la posicion anterior; esconder con desvanecido); eventos `despertar`/`estado`/`error` del oido → traza, bandeja y ventana; IPC nuevos `voz-empezo`, `usuario-activo`, `interrupcion` con la decision de `interrumpir.js` (`parar` / `seguir-con` → `pararTodo` + `fraseTexto` / `ignorar` → devolver volumen); ajustes nuevos `escuchar` (true por defecto) y `vozOg`. Modo prueba `OG_CEREBRO_FALSO=1`: el cerebro de la llamada responde un texto fijo largo sin llamar a Claude (solo pruebas; no se guarda en ajustes).
  Hecho (2026-12-07, ya venia de la app instalada; unido al panel unico: al despertar usa `panelCompacto`, al esconder `panelNormal`). `OG_CEREBRO_FALSO=1` ahora tambien reemplaza el cerebro del CHAT: una og de prueba no arranca ningun claude.exe (e2e-despertar lo revisa en la traza).
- [x] 8.4 `og.html`: avisar `voz-empezo` al empezar a grabar una frase; `usuario-activo` en tecla/clic; interrupcion con `interrumpir.js` (bajar volumen, mandar el audio entero de lo que dijo hasta 8 s, restaurar o callar segun respuesta); sonido corto al despertar (dos tonos, respeta el volumen); orbe en pausa cuando la ventana esta oculta (menos CPU).
  Hecho (venia de la app instalada): `voz-empezo`, `usuario-activo`, interrupcion con `interrumpir.js`, dos tonos con el volumen, orbe en pausa con la ventana oculta (`visible`).
- [ ] 8.5 Punta a punta con instancia aislada (`OG_PERFIL`, `OG_DATOS`, `OG_SIN_BOT=1`, `OG_OIDO_FUENTE`, `OG_CAPTURA`), leyendo la traza: (a) clip "Oye og" → ventana visible y centrada (bounds en la traza + captura) → llamada activa → a los 8 s sin voz se esconde → el oido vuelve a escuchar; (b) clip negativo → la ventana nunca aparece.
- [ ] 8.6 Punta a punta con `OG_CEREBRO_FALSO=1` y clip "Oye og, ¿que hora es?": og responde hablando (voz real) → al terminar cuenta 5 s → se esconde. Y con microfono falso de Chromium (`OG_MIC_FALSO=<wav>` → `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture`) que dice "espera" mientras og habla: la traza muestra la interrupcion y og se calla.
- [ ] 8.7 Revision; respaldo.

## Tarea 9: Arranque con Windows, pausa y apagado faciles

- [x] 9.1 Prueba que falla `pruebas/prueba-arranque.js`: parte pura de `arranque.js`: `carpetaInicio()` (respeta `OG_INICIO`), `datosAcceso(APP, electron)` → `{target: electron.exe, args: '"<APP>" --fondo', cwd: APP, icon}`; parte de Electron probada lanzando `electron.exe APP --solo-arranque activar|leer|desactivar` con `OG_INICIO` temporal y `OG_SALIDA=<json>` (main hace eso y sale antes del candado de instancia unica): activar crea `og.lnk` con esos datos (leido con `shell.readShortcutLink`), desactivar lo borra. Y la decision del lanzador `decidir({vivas, marca, corridasActivas})`: ninguna → `abrir`; og nueva (pid = marca y version actual) → `abrir` (la instancia unica la muestra); og vieja sin corridas → `reiniciar`; og vieja con corridas → `esperar` (no la toca y lo dice).
- [x] 9.2 Implementar `arranque.js`, el modo `--solo-arranque` de main.js, el lanzador `lanzar.js` (corre con electron como Node) y `iniciar-og.cmd`: 1) `preparar.py` mostrando el avance en la consola, 2) `electron APP --solo-arranque activar` salvo que Davis lo haya apagado (`ajustes.arranqueWindows === false`), 3) `decidir(...)` y actuar (reiniciar = `taskkill /PID <main> /F` solo de la og vieja), 4) `start "" electron.exe APP` (muestra la ventana). main.js escribe `DATOS\og-vivo.json` (pid, version) al arrancar.
  Hecho (venia de la app instalada). Probado solo con `OG_INICIO` temporal (prueba-arranque: 9 ok); nunca contra la carpeta Inicio real.
- [x] 9.3 `--fondo`: og arranca sin mostrar ventana (solo bandeja) y con el oido escuchando; si faltan paquetes o modelos corre `preparar.py` en segundo plano, lo dice en el tooltip y en el chip, y al terminar arranca el oido. Medir la CPU de og completa (todos sus electron.exe + oido.py) oculta y en silencio, 60 s: meta < 3 % del total del PC. Anotar numero.
  CPU (2026-12-07): og aislada con `--fondo`, oculta, oido escuchando una fuente de archivo en silencio (`OG_OIDO_FUENTE=;`, ruido 0,001), 60 s tras 40 s de calentar: **3,7 % de una CPU = 0,46 % del PC** (electron gpu 2,9 %, oido.py 0,5 %, resto ~0,3 %). Meta < 3 %: cumple. Pendiente medir con el microfono real (4.4, rama voz-oido).
- [x] 9.4 Bandeja: "Escuchar «Oye og»" (casilla), "Pausar 1 hora", "Arrancar con Windows" (casilla); icono gris y tooltip "en pausa hasta HH:MM" cuando esta en pausa. Ventana: chip junto al nombre ("Oye og" / "en pausa" / "preparando oido"), que con un clic pausa o reanuda; en el menu ⋮ las mismas casillas + "Voz de og" (lista) + "Probar voz".
  Hecho: chip en la cabecera del panel; bandeja y menu con las casillas.
- [x] 9.5 Correr pruebas; capturas de la ventana con el chip y el menu en los tres estados (instancia aislada) y revisarlas.
  Capturas revisadas: `docs/voz/chip-escuchando-menu.png`, `chip-pausa-menu.png`, `chip-preparando-menu.png` (se regeneran con `pruebas/capturas-oido.js`).
- [ ] 9.6 Revision; respaldo.

Decision: arranque por acceso directo en la carpeta Inicio (no registro): es visible y se apaga desde la propia og o desde "Aplicaciones de inicio" de Windows; y esa carpeta no esta virtualizada.

## Tarea 10: README de un comando y prueba como primera vez

- [x] 10.1 `README.md` en APP: el camino feliz es UN comando (`& "$env:LOCALAPPDATA\Programs\og-avatar\iniciar-og.cmd"`); despues, que decir, como pausar/apagar, que hace si no te oye.
  Hecho: README actualizado al panel compacto y al chip del panel.
Nota: "reiniciar el computador y confirmar que arranca solo" no se hace dentro del build: reiniciar mata esta sesion antes de poder verificar o reportar. En su lugar se ejecuta exactamente lo que el acceso directo de Inicio ejecuta (destino + argumentos leidos del .lnk) y se verifica que og queda en bandeja escuchando; el reinicio real queda como primera prueba de Davis.

- [ ] 10.2 Desde cero (aislado: `OG_DATOS`, `OG_PERFIL`, `OG_INICIO` vacios; desinstalar vosk/sounddevice (y kokoro-onnx si aplica) del Python): correr el comando tal cual. Verificar: instala y descarga solo, sin preguntas ni dialogos; crea el acceso directo de Inicio; og queda en bandeja escuchando; un clip "Oye og" por los parlantes (prueba acustica real: parlantes → microfono) o por `OG_OIDO_FUENTE` la despierta al centro; se esconde sola; el destino exacto del .lnk creado arranca og en bandeja; CPU en reposo medida.
- [ ] 10.3 Correr TODAS las pruebas (JS + Python) y leer la salida.
- [ ] 10.4 Correr el comando de verdad (no aislado): deja el acceso directo real en Inicio y los modelos en `~/.og`; como hay una corrida en curso (este build), NO reinicia la og viva y lo dice: la og nueva toma el control al reiniciar el PC o al volver a correr el comando.
- [ ] 10.5 Actualizar `HOJA-DE-RUTA-JARVIS.md`, respaldo completo de la app, memoria de og.
