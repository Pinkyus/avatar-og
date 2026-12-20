// og: asistente de escritorio de Davis, hecha a imagen de JARVIS
// (github.com/ethanplusai/jarvis) y rehecha para Windows. Ver la hoja de ruta
// en OneDrive\...\avatar-og\HOJA-DE-RUTA-JARVIS.md.
//
// Piezas:
//   og.html + orbe.js        el panel (una ventana): tablero al centro, chat a la derecha, orbe chico arriba
//   tablero.html             el tablero dentro del panel: inicio (atencion, proyectos y corridas), sesiones, memoria, specs, uso
//   cerebro.js               un claude.exe vivo por canal (chat, voz)
//   llamada.js + oido/voz.py la llamada: Whisper -> cerebro -> frases -> edge-tts
//   herramientas/            las 35 herramientas, el servidor MCP y el freno de contenido ajeno
//   oido.py + despertar.js   "Oye og": el oido escucha el microfono y despierta a og
//   interrumpir.js           hablarle encima a og: se calla y escucha
//
// Y sigue conectada al bot de Telegram sin tocarlo (bot.log, outbox, diario.md).
const { app, BrowserWindow, Tray, Menu, nativeImage, screen, ipcMain, session, shell, Notification, safeStorage } = require('electron');

// electron.exe <app> --solo-arranque activar|desactivar|leer: solo el acceso
// directo de Inicio y salir (lo usan iniciar-og.cmd y las pruebas).
if (process.argv.includes('--solo-arranque')) {
  require('./arranque').cli(app);
  return;
}
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const D = require('./datos');
D.preparar();
const { crearLlamada } = require('./llamada');
const { crearCerebro, lineaContexto, esParar, esEmpezarDeCero, leerDiario, buscarClaude, entornoLimpio, DIARIO } = require('./cerebro');
const critico = require('./herramientas/critico');
critico.alCambiar((activo) => enviar({ tipo: 'critico', activo }));   // el chip "critico" del chat
// la huella de la ultima SKILL.md cargada: si cambia, og avisa (ajustes ya se cargo arriba: funcion, no valor)
critico.configurar({ leer: () => ajustes.huellaCritico || null, guardar: (h) => { ajustes.huellaCritico = h; guardarAjustes(); } });
const { crearServidor, exigeClic } = require('./herramientas/servidor');
const sesiones = require('./herramientas/sesiones');
const corridas = require('./herramientas/corridas');
const builds = require('./herramientas/builds');
const uso = require('./herramientas/uso');
const proyectos = require('./herramientas/proyectos');
const { procesoVivo, PY } = require('./proceso-vivo');
const { crearDespertar } = require('./despertar');
const { decidirInterrupcion } = require('./interrumpir');

// La app de Claude virtualiza esta carpeta; la ruta UNC lee siempre la real.
// C:\Users\<usuario>\AppData\Local -> \\localhost\C$\Users\<usuario>\AppData\Local
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const CANDIDATAS = [
  path.join('\\\\localhost\\' + LOCAL.replace(/^([A-Za-z]):/, '$1$$'), 'ClaudeTelegramBot'),
  path.join(LOCAL, 'ClaudeTelegramBot'),
];
const DATOS_BOT = CANDIDATAS.find((d) => { try { return fs.existsSync(path.join(d, 'bot.log')); } catch { return false; } }) || CANDIDATAS[1];
const LOG = path.join(DATOS_BOT, 'bot.log');
const OUTBOX = path.join(DATOS_BOT, 'outbox');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// OG_MIC_FALSO=<wav> (solo pruebas): el microfono de la ventana es ese archivo
if (process.env.OG_MIC_FALSO) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.OG_MIC_FALSO);
}
app.setAppUserModelId('og');   // para que las notificaciones de Windows digan "og"
const TMP = path.join(os.tmpdir(), 'og-avatar');
fs.mkdirSync(TMP, { recursive: true });

let win, tray, saliendo = false;

// Ajustes que se guardan entre reinicios (los cambia el menu de la ventana)
const AJUSTES = process.env.OG_AJUSTES || path.join(__dirname, 'ajustes.json');   // OG_AJUSTES: solo pruebas
const ajustes = { voz: true, volumen: 0.8, modeloChat: 'opus', modeloVoz: 'sonnet', avisosEnVoz: true, escuchar: false, vozOg: 'defecto' };
try { Object.assign(ajustes, JSON.parse(fs.readFileSync(AJUSTES, 'utf8'))); } catch {}
delete ajustes.encendido;   // era del monito
if (process.env.OG_MODELO) { ajustes.modeloChat = process.env.OG_MODELO; ajustes.modeloVoz = process.env.OG_MODELO; }   // solo pruebas (no se guarda)

// OG_PERFIL (solo pruebas): otra carpeta de Electron = otra instancia unica,
// para probar og nueva sin tocar la que esta corriendo.
if (process.env.OG_PERFIL) app.setPath('userData', process.env.OG_PERFIL);
// --fondo: lo usa el arranque con Windows. og queda en la bandeja, escuchando.
const FONDO = process.argv.includes('--fondo');
if (!app.requestSingleInstanceLock()) process.exit(0);
app.on('second-instance', (_e, argv) => { if (argv.includes('--tablero')) abrirTablero(); else if (!argv.includes('--fondo')) mostrar(); });
const ARCHIVO_TRAZA = process.env.OG_TRAZA || path.join(TMP, 'og.log');   // OG_TRAZA: solo pruebas
const traza = (m) => { try { fs.appendFileSync(ARCHIVO_TRAZA, `[${new Date().toLocaleTimeString()}] ${m}\n`); } catch {} };
// og.log guarda lo que oye la llamada: no crece para siempre (se vacia al pasar ~5 MB)
try { if (fs.statSync(ARCHIVO_TRAZA).size > 5e6) fs.writeFileSync(ARCHIVO_TRAZA, ''); } catch {}

function enviar(msg) { if (win && !win.isDestroyed()) win.webContents.send('og', msg); }
function alTablero() { if (win && !win.isDestroyed()) win.webContents.send('tablero-cambio'); }

// ───────────────────────── ventana principal ─────────────────────────
function crearVentana() {
  const { workArea } = screen.getPrimaryDisplay();
  // un solo panel: 1280x800 o el tamano que Davis le dejo la ultima vez (sin pasarse de la pantalla)
  // ajustes.json se edita a mano: un tamano raro (texto, null) daria NaN y la ventana no se crearia
  const t = Array.isArray(ajustes.tamano) ? ajustes.tamano : [];
  const [w0, h0] = Number.isFinite(t[0]) && Number.isFinite(t[1]) ? t : [1280, 800];
  const ancho = Math.min(Math.max(w0, 720), workArea.width), alto = Math.min(Math.max(h0, 520), workArea.height);
  win = new BrowserWindow({
    width: ancho, height: alto, minWidth: 720, minHeight: 520,
    x: workArea.x + Math.round((workArea.width - ancho) / 2), y: workArea.y + Math.round((workArea.height - alto) / 2),
    title: 'og', backgroundColor: '#050508', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'icono.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload-og.js'), backgroundThrottling: false },
  });
  win.webContents.on('console-message', (_e, _n, msg) => traza('pagina: ' + msg));
  win.webContents.on('did-finish-load', () => {
    enviar({ tipo: 'volumen', valor: ajustes.volumen });
    enviar({ tipo: 'visible', valor: win.isVisible() });   // con --fondo nace escondida: el tablero no sondea
    enviar({ tipo: 'critico', activo: critico.activo() });   // el chip sobrevive a recargar la pagina
    actualizarBandeja();
  });
  win.once('ready-to-show', () => { if (!FONDO || process.env.OG_CAPTURA_VISIBLE) win.show(); });
  win.on('close', (e) => {
    if (saliendo) return;
    e.preventDefault();
    // cerrar la ventana de una conversacion despertada por voz la termina
    if (despertar.estado().porVoz) colgar();
    esconderVentana(false);
  });
  win.on('resized', () => {
    if (win.isMaximized() || win.isFullScreen()) return;
    if (modoPanel !== 'normal') return;   // el tamano del modo compacto no es el de Davis
    ajustes.tamano = win.getSize();
    // solo el tamano: lo demas en memoria puede traer cambios de prueba (OG_MODELO) que no se guardan
    // si ajustes.json existe pero no se entiende (Davis lo esta editando), no se pisa
    try {
      const guardados = fs.existsSync(AJUSTES) ? JSON.parse(fs.readFileSync(AJUSTES, 'utf8')) : {};
      if (!guardados || typeof guardados !== 'object' || Array.isArray(guardados)) return;
      fs.writeFileSync(AJUSTES, JSON.stringify({ ...guardados, tamano: ajustes.tamano }, null, 2));
    } catch {}
  });
  win.on('show', () => enviar({ tipo: 'visible', valor: true }));
  win.on('hide', () => enviar({ tipo: 'visible', valor: false }));
  win.loadFile('og.html');
  // OG_PRUEBA_JS ejecuta JS en la ventana: solo en una og aislada (OG_PERFIL), nunca por una variable olvidada
  if (process.env.OG_CAPTURA && process.env.OG_PERFIL) modoCaptura(win, 'og');
}

// Modo prueba: OG_CAPTURA=<carpeta> guarda capturas del panel (el tablero
// va dentro) para revisarlas sin mirar la pantalla. OG_PRUEBA_JS corre algo antes.
function modoCaptura(w, nombre) {
  w.webContents.once('did-finish-load', async () => {
    const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
    await dormir(4000);
    const guardar = async (n) => fs.writeFileSync(path.join(process.env.OG_CAPTURA, `${nombre}-${n}.png`), (await w.webContents.capturePage()).toPNG());
    await guardar(1);
    // Uno o varios scripts (JSON con una lista): una captura despues de cada uno
    const crudo = process.env.OG_PRUEBA_JS;
    let pasos = [];
    if (crudo) { try { pasos = JSON.parse(crudo); } catch { pasos = [crudo]; } if (!Array.isArray(pasos)) pasos = [crudo]; }
    for (let i = 0; i < pasos.length; i++) {
      try { await w.webContents.executeJavaScript(pasos[i]); } catch (e) { traza('prueba js: ' + e.message); }
      await dormir(Number(process.env.OG_PRUEBA_ESPERA || 6000));
      await guardar(i + 2);
    }
    traza('capturas listas ' + nombre);
  });
}

function mostrar() {
  if (!win || win.isDestroyed()) return crearVentana();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// El tablero ya no es otra ventana: vive en el panel. Abrirlo muestra el panel con el tablero a la vista.
function abrirTablero() {
  if (modoPanel === 'compacto') crecerPanel();
  mostrar();
  enviar({ tipo: 'ver-tablero' });
}

// Despertada por voz, og no tapa la pantalla: panel compacto (orbe y chat, sin
// tablero) al centro. Si Davis abre el tablero, crece a su tamano normal; al
// esconderse vuelve todo a como estaba (el tamano lo repone esconderVentana).
let modoPanel = 'normal';   // normal | compacto | crecido
function panelCompacto(area) {
  if (modoPanel === 'crecido') return win.getBounds();
  modoPanel = 'compacto';
  win.setMinimumSize(380, 520);
  enviar({ tipo: 'compacto', valor: true });
  return { width: Math.min(520, area.width), height: Math.min(800, area.height) };
}
function crecerPanel() {
  if (modoPanel !== 'compacto') return;   // ya crecida: no recentrar si Davis la movio
  modoPanel = 'crecido';
  const d = screen.getDisplayMatching(win.getBounds()).workArea;
  const width = Math.min(boundsNormales.width, d.width), height = Math.min(boundsNormales.height, d.height);
  win.setBounds({ x: Math.round(d.x + (d.width - width) / 2), y: Math.round(d.y + (d.height - height) / 2), width, height });
  win.setMinimumSize(720, 520);
}
function panelNormal() {
  if (modoPanel === 'normal') return;
  modoPanel = 'normal';
  win.setMinimumSize(720, 520);
  enviar({ tipo: 'compacto', valor: false });
}

function guardarAjustes() {
  fs.writeFileSync(AJUSTES, JSON.stringify(ajustes, null, 2));
  enviar({ tipo: 'volumen', valor: ajustes.volumen });
  enviar({ tipo: 'ajustes', valor: ajustes });
}

// ───────────────────────── servidor de herramientas ─────────────────────────
const servidor = crearServidor({
  traza,
  alUsar: (canal, tool, ok) => {
    // la memoria que escribio un cerebro no debe reiniciarlo a el mismo
    if (ok && ['remember', 'project_note', 'write_journal'].includes(tool)) cerebroDe(canal)?.memoriaAlDia();
    if (ok) alTablero();
  },
});

// ───────────────────────── avisos (prioridades, como speech.py) ─────────────────────────
// urgente: una sesion te necesita -> en llamada se dice al tiro; si no, notificacion de Windows
// normal:  una corrida termino, el uso cruzo un umbral -> en llamada, en la proxima pausa
// baja:    una sesion termino -> se agrupan y se dicen juntas ("Antes de que se me olvide: ...")
const avisos = { bajos: [], timerBajos: null };
async function avisar(texto, prioridad = 'normal', extra = {}) {
  traza(`aviso ${prioridad}: ${texto}`);
  enviar({ tipo: 'tarjeta', tarjeta: { tipo: 'aviso', prioridad, texto, ...extra } });
  if (prioridad === 'baja') {
    avisos.bajos.push(texto);
    clearTimeout(avisos.timerBajos);
    avisos.timerBajos = setTimeout(soltarBajos, 20000);
    return;
  }
  if (llamada.activa && ajustes.avisosEnVoz) return decirEnLlamada(texto, prioridad === 'urgente');
  if (prioridad === 'urgente' || !(win && win.isVisible() && win.isFocused())) notificar(texto);
}
async function soltarBajos() {
  if (!avisos.bajos.length) return;
  if (llamada.activa && (llamada.pensando)) { avisos.timerBajos = setTimeout(soltarBajos, 5000); return; }
  const t = avisos.bajos.length === 1 ? avisos.bajos[0] : 'Antes de que se me olvide: ' + avisos.bajos.join(' ');
  avisos.bajos = [];
  if (llamada.activa && ajustes.avisosEnVoz) decirEnLlamada(t, false);
}
async function decirEnLlamada(texto, urgente) {
  const audio = await llamada.sintetizarAviso(texto);
  if (audio) enviar({ tipo: 'decir', audio, urgente });
  return Boolean(audio);
}
function notificar(texto) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: 'og', body: texto.slice(0, 250), icon: path.join(__dirname, 'icono.png'), silent: false });
    n.on('click', mostrar);
    n.show();
  } catch {}
}

uso.alCruzarUmbral((texto) => avisar(texto, 'normal'));

// ───────────────────────── leer antes de actuar ─────────────────────────
// Lo que el cerebro preparo (mensaje, tecla, comando) se anuncia al terminar
// su turno, con unos segundos para cancelar (boton, Esc o "para"), y recien ahi
// se ejecuta. Como _perform_staged_steers de JARVIS.
const VENTANA_CANCELAR_MS = 6000;
const pendientes = new Map();   // id -> { cancelar(), confirmar() }
const ESPERA_CLIC_MS = 3 * 60000;   // lo que llego por voz espera un clic; sin clic en 3 min, no se hace
let nAccion = 0;
let corte = 0;   // sube con cada "para"/Esc: lo que quedaba por hacer de un turno ya no se hace
async function procesarPreparadas(canal) {
  const lista = servidor.tomarPreparadas(canal);
  const miCorte = corte;
  let cortado = false;   // cancelar una accion cancela tambien las que venian despues
  for (const a of lista) {
    if (cortado || corte !== miCorte) { traza('accion descartada (cancelaste antes): ' + a.titulo); continue; }
    const id = 'a' + (++nAccion);
    let cancelada = false;
    const clic = exigeClic(a);
    const fin = new Promise((resolve) => pendientes.set(id, { cancelar: () => { cancelada = true; resolve(); }, confirmar: resolve }));
    // La lectura: en la llamada se dice; siempre se muestra la tarjeta con cuenta regresiva
    let espera = a.ms || VENTANA_CANCELAR_MS;
    if (llamada.activa) {
      const audio = await llamada.sintetizarAviso(a.leer);
      if (audio) { enviar({ tipo: 'decir', audio }); espera += Math.round(audio.length / 6); }   // ~48 kbps: bytes/6 = ms
    }
    enviar({ tipo: 'tarjeta', tarjeta: { tipo: 'accion', id, titulo: a.titulo, detalle: a.detalle, ms: espera, confirmar: clic } });
    if (clic) await Promise.race([fin, new Promise((r) => setTimeout(() => { cancelada = true; r(); }, ESPERA_CLIC_MS))]);
    else await Promise.race([fin, new Promise((r) => setTimeout(r, espera))]);
    pendientes.delete(id);
    if (cancelada) { cortado = true; enviar({ tipo: 'accion-fin', id, texto: 'Cancelado.' }); traza('accion cancelada: ' + a.titulo); continue; }
    let r;
    try { r = await a.ejecutar(); } catch (e) { r = 'No resulto: ' + e.message; }
    traza('accion hecha: ' + a.titulo + ' -> ' + r);
    enviar({ tipo: 'accion-fin', id, texto: r });
    if (llamada.activa) decirEnLlamada(r, false);
  }
}
function cancelarPendientes() {
  corte++;
  for (const p of pendientes.values()) p.cancelar();
  servidor.descartarPreparadas('chat');
  servidor.descartarPreparadas('voz');
}
ipcMain.on('cancelar-accion', (_e, id) => { const p = pendientes.get(id); if (p) p.cancelar(); });
ipcMain.on('confirmar-accion', (_e, id) => { const p = pendientes.get(id); if (p) p.confirmar(); });

// ───────────────────────── chat escrito ─────────────────────────
const ESTILO_CHAT = [
  'Estas en el CHAT de tu ventana: Davis lee lo que escribes (no se dice en voz alta).',
  'Directa y breve: normalmente dos o tres frases. Si hay que enumerar, guiones. Sin tablas ni titulos.',
  'Las tarjetas de opciones y la spec aparecen en esta misma ventana, arriba de tu respuesta: si mostraste',
  'una, NO repitas su contenido; una frase que remita a ella ("Te deje tres opciones; yo iria por la 2.") basta.',
].join('\n');
const alEstadoCerebro = (e) => enviar({ tipo: 'cerebro', estado: e });
// OG_CEREBRO_FALSO=1 (solo pruebas): la llamada y el chat responden un texto fijo
// sin llamar a Claude (ni arrancar claude.exe), para probar de punta a punta gratis.
const cerebroDeLlamada = process.env.OG_CEREBRO_FALSO ? () => {
  const c = { pensando: false };
  let vivo = null;
  c.preguntar = (t, alPedazo) => new Promise((resolve) => {
    const r = 'Son las tres y cuarto. Si quieres te aviso cuando sea la hora de salir, o te leo lo que tienes pendiente para hoy, que no es poco. Tambien puedo revisar como va el build de og.';
    c.pensando = true; let i = 0;
    const paso = () => {
      if (vivo === null) { c.pensando = false; return resolve(null); }
      if (i >= r.length) { c.pensando = false; vivo = null; return resolve(r); }
      alPedazo(r.slice(i, i + 12)); i += 12; vivo = setTimeout(paso, 60);
    };
    vivo = setTimeout(paso, 400);
  });
  c.parar = () => { if (vivo) { clearTimeout(vivo); vivo = null; return true; } return false; };
  c.cerrar = () => {}; c.nuevaConversacion = () => {}; c.calentar = () => {}; c.memoriaAlDia = () => {};
  return c;
} : undefined;
const cerebroChat = cerebroDeLlamada ? cerebroDeLlamada() : crearCerebro({
  canal: 'chat', estilo: ESTILO_CHAT, log: LOG, traza, servidor,
  modelo: () => ajustes.modeloChat, alEstado: alEstadoCerebro, alUso: alTablero,
});
const cerebroDe = (canal) => (canal === 'voz' ? llamada.cerebro : canal === 'chat' ? cerebroChat : null);

function parsearDiario(lineas) {
  const out = [];
  let canal = '';
  for (const l of lineas) {
    let m = l.match(/^\[[^\]]+\]\s+Davis\s*\(([^)]*)\):\s*(.*)$/);
    if (m) { canal = m[1]; out.push({ quien: 'yo', canal, texto: m[2] }); continue; }
    m = l.match(/^\[[^\]]+\]\s+og(?: \(con contenido ajeno\))?:\s*(.*)$/);
    if (m) out.push({ quien: 'og', canal, texto: m[1] });
  }
  return out;
}

ipcMain.handle('chat-historial', () => {
  cerebroChat.calentar();
  return parsearDiario(leerDiario(20).split('\n').filter(Boolean));
});
// Lo elegido en el tablero se busca aca (no se cree lo que mande la pagina): una corrida por su id, un proyecto conocido por su ruta
function contextoDelTablero(s) {
  if (!s || typeof s.id !== 'string') return null;
  if (s.tipo === 'corrida') { const c = corridas.leer(s.id.replace(/[^\w-]/g, '')); return c ? lineaContexto({ ...c, tipo: 'corrida', tipoCorrida: c.tipo }) : null; }
  if (s.tipo === 'proyecto') { const p = proyectos.listar().find((x) => x.ruta === s.id); return p ? lineaContexto({ ...p, tipo: 'proyecto' }) : null; }
  return null;
}
// Lo elegido vuelve ajeno el turno y la memoria queda cerrada: se avisa una vez por conversacion
let avisadoAjeno = false;
ipcMain.handle('chat-preguntar', async (_e, texto, sobre) => {
  if (esEmpezarDeCero(texto)) {
    cerebroChat.nuevaConversacion();
    cerebroChat.calentar();
    avisadoAjeno = false;
    return 'Listo, empece de cero: no tengo nada leido.';
  }
  // "activa/desactiva la skill critico": solo con lo que Davis escribio, antes de juntarlo con nada
  const c = critico.aplicar(texto);
  if (c && !c.resto) return c.respuesta;
  if (c && c.aviso) enviar({ tipo: 'diario', quien: 'og', texto: c.aviso, canal: '' });
  if (c) texto = c.resto;
  const ctx = contextoDelTablero(sobre);
  // lo elegido ya no existe (se borro la corrida, se movio el proyecto): la ventana suelta el chip
  if (sobre && !ctx) { traza('chat: lo elegido en el tablero ya no existe'); enviar({ tipo: 'sin-contexto', id: sobre.id }); }
  if (ctx) traza('chat: contexto del tablero: ' + ctx.texto.replace(/\s+/g, ' ').slice(0, 200) + (ctx.ajeno ? ' (frena: ' + ctx.ajeno + ')' : ''));
  if (ctx && ctx.ajeno && !avisadoAjeno) { avisadoAjeno = true; enviar({ tipo: 'diario', quien: 'og', texto: "con esto elegido, og no guarda memoria hasta 'empezar de cero'", canal: '' }); }
  const r = await cerebroChat.preguntar(texto, (pedazo) => enviar({ tipo: 'chat-pedazo', texto: pedazo }), ctx);
  if (r !== null) procesarPreparadas('chat');
  return r;
});
ipcMain.on('chat-nueva', () => { cerebroChat.nuevaConversacion(); avisadoAjeno = false; });

// Tarjetas: elegir una opcion o aprobar la spec desde la ventana
ipcMain.handle('aprobar-spec', (_e, { ruta, rel, sha256 }) => {
  try {
    const abs = builds.aprobar(ruta, rel, sha256);
    const vista = builds.vistaSpec({ nombre: path.basename(ruta), ruta }, { abs, rel });
    enviar({ tipo: 'tarjeta', tarjeta: vista });
    alTablero();
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

// Lo que se habla por Telegram aparece en la ventana
let posDiario = 0;
try { posDiario = fs.statSync(DIARIO).size; } catch {}
function revisarDiario() {
  let tam;
  try { tam = fs.statSync(DIARIO).size; } catch { return; }
  if (tam < posDiario) posDiario = 0;
  if (tam === posDiario) return;
  let texto = '';
  try {
    const fd = fs.openSync(DIARIO, 'r');
    const buf = Buffer.alloc(tam - posDiario);
    fs.readSync(fd, buf, 0, buf.length, posDiario);
    fs.closeSync(fd);
    texto = buf.toString('utf8');
  } catch { return; }
  posDiario = tam;
  for (const m of parsearDiario(texto.split(/\r?\n/))) {
    if (m.canal !== 'chat' && m.canal !== 'voz') enviar({ tipo: 'diario', ...m });
  }
}

// ───────────────────────── llamada ─────────────────────────
// ───────────────────────── el oido compartido ─────────────────────────
// Un solo Whisper para todo: transcribe la llamada y escucha "Oye og".
const estadoOido = { listo: false, escuchando: false, deseado: false, error: '', preparando: '' };
let reintentosOido = 0;
const oido = procesoVivo('oido.py', traza, {
  alEvento: (m) => alEventoOido(m),
  alTerminar: () => {
    estadoOido.listo = false; estadoOido.escuchando = false; actualizarBandeja();
    if (saliendo) return;
    const ms = Math.min(60000, 3000 * 2 ** reintentosOido++);
    traza(`oido se cayo; lo levanto en ${ms / 1000}s`);
    setTimeout(iniciarOido, ms);
  },
});
function iniciarOido() {
  if (saliendo) return;
  oido.iniciar().then(() => {
    estadoOido.listo = true; reintentosOido = 0;
    traza('oido listo');
    aplicarOido();
  }).catch(() => {});
}
function aplicarOido() {
  if (!estadoOido.listo) return;
  oido.enviar(JSON.stringify({ cmd: estadoOido.deseado ? 'escuchar' : 'pausar' }));
}
function alEventoOido(m) {
  if (m.evento === 'estado') { traza('oido: ' + (m.escuchando ? 'escuchando "Oye og"' : 'no escucha')); estadoOido.escuchando = m.escuchando; if (m.escuchando) estadoOido.error = ''; actualizarBandeja(); return; }
  if (m.evento === 'candidato') { traza('oido: cree oir "' + m.gatillo + '"'); return; }
  if (m.evento === 'rechazado') { traza('oido: no era para mi: ' + m.texto); return; }
  if (m.evento === 'despertar') {
    traza(`oido: DESPERTAR "${m.texto}" resto="${m.resto}"`);
    despertar.alDespertar({ texto: m.texto, resto: m.resto });
    return;
  }
  if (m.evento === 'error') {
    traza('oido error: ' + m.motivo + ' ' + (m.detalle || ''));
    if (m.motivo === 'falta-modelo' || m.motivo === 'falta-paquete') prepararOido();
    else { estadoOido.error = m.motivo; actualizarBandeja(); }
  }
}

// Si faltan paquetes o modelos, se preparan solos (preparar.py) y el oido se
// reinicia al terminar. Davis no tiene que instalar nada.
let preparandoOido = false;
function prepararOido() {
  if (preparandoOido) return;
  preparandoOido = true;
  estadoOido.preparando = 'preparando el oido';
  actualizarBandeja();
  const { spawn } = require('child_process');
  const p = spawn(PY, [path.join(__dirname, 'preparar.py')], { windowsHide: true });
  let buf = '', error = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.paso) { estadoOido.preparando = `${m.paso} ${m.pct || 0}%`; actualizarBandeja(); }
      if (m.error) error = m.error;
    }
  });
  p.on('exit', (c) => {
    preparandoOido = false;
    estadoOido.preparando = '';
    traza(`preparar.py termino ${c} ${error}`);
    if (c === 0) { oido.cerrar(); }          // alTerminar lo vuelve a levantar con todo listo
    else { estadoOido.error = 'no pude preparar el oido'; actualizarBandeja(); }
  });
}

// La boca (voz.py) tambien queda compartida: la usan la llamada y "Probar voz".
const boca = procesoVivo('voz.py', traza);
const vozElegida = () => ajustes.vozOg || 'defecto';


const llamada = crearLlamada({
  tmp: TMP, log: LOG, traza, servidor, oido, boca, voz: vozElegida,
  ...(cerebroDeLlamada ? { crearCerebro: cerebroDeLlamada } : {}),
  modelo: () => ajustes.modeloVoz, alEstado: alEstadoCerebro, alUso: alTablero,
  alTerminarTurno: (canal) => procesarPreparadas(canal),
  aviso: (e) => {
    enviar({ tipo: 'estado-llamada', ...e });
    if (e.estado === 'pensando') enviar({ tipo: 'pensar', valor: true });
    if (['escuchando', 'colgado', 'error', 'hablando'].includes(e.estado)) enviar({ tipo: 'pensar', valor: false });
  },
});
let hablando = false;              // la ventana tiene audio sonando (lo dice 'termino-de-hablar')
const decirAudio = (audio) => { hablando = true; enviar({ tipo: 'decir', audio }); };
async function empezarLlamada({ porVoz = false } = {}) {
  if (!porVoz) { mostrar(); despertar.llamadaEmpezo(); }
  await llamada.empezar();
  if (llamada.activa) enviar({ tipo: 'llamada', valor: true, porVoz });
}
function colgar() {
  llamada.terminar();
  hablando = false;
  enviar({ tipo: 'callar' });
  enviar({ tipo: 'llamada', valor: false });
  despertar.llamadaTermino();
}
ipcMain.on('llamada', async (_e, on) => {
  if (on) return empezarLlamada();
  colgar();
});
// Un turno de la llamada (frase grabada o texto ya transcrito): mientras dura,
// og no se esconde; al terminar, si no hay audio sonando, empieza a contar.
async function turno(fn) {
  servidor.origen('voz', despertar.estado().porVoz ? 'oye-og' : 'llamada');
  despertar.pensando(true);
  let r = '';
  try { r = await fn(); } catch (err) { traza('turno: ' + err.message); }
  despertar.pensando(false);
  enviar({ tipo: 'frase-lista' });
  if (llamada.activa && !r) enviar({ tipo: 'estado-llamada', estado: 'escuchando', texto: 'Te escucho' });
  if (!r) despertar.fraseDescartada();
  else if (!hablando) despertar.terminoDeHablar();
  return r;
}
ipcMain.on('frase', (_e, wav) => turno(() => llamada.frase(wav, decirAudio)));
function fraseTexto(texto) {
  enviar({ tipo: 'esperando', valor: true });
  return turno(() => llamada.fraseTexto(texto, decirAudio));
}

// Freno: corta lo que og este pensando, lo calla y cancela lo que iba a hacer.
function pararTodo(motivo) {
  traza('PARAR: ' + motivo);
  hablando = false;
  const cortado = [llamada.parar(), cerebroChat.parar()].some(Boolean);
  cancelarPendientes();
  enviar({ tipo: 'callar' });
  enviar({ tipo: 'pensar', valor: false });
  if (llamada.activa) enviar({ tipo: 'estado-llamada', estado: 'escuchando', texto: cortado ? 'Parada. Te escucho' : 'Te escucho' });
}
ipcMain.on('parar', () => pararTodo('boton o Esc'));

// Davis le hablo encima a og (mientras pensaba o hablaba). La ventana ya bajo
// el volumen; aqui se decide con el texto (interrumpir.js):
//   parar      -> se calla y escucha
//   seguir-con -> se calla y toma lo que dijo como su nueva pregunta
//   ignorar    -> era el eco de og: sigue hablando a volumen normal
ipcMain.on('interrupcion', async (_e, wav) => {
  let texto = '';
  try { texto = await llamada.interrupcion(wav); } catch (err) { traza('interrupcion: ' + err.message); }
  const decision = decidirInterrupcion(texto, llamada.dichoReciente(), esParar);
  traza(`interrupcion "${texto.slice(0, 80)}" -> ${decision}`);
  enviar({ tipo: 'interrupcion-fin', decision });
  if (decision === 'ignorar') return;
  pararTodo('por voz: "' + texto + '"');
  if (decision === 'seguir-con') {
    // la frase anterior todavia puede estar cerrando su turno: un respiro
    setTimeout(() => { if (llamada.activa) fraseTexto(texto); }, 150);
  }
});

ipcMain.on('termino-de-hablar', () => {
  hablando = false;
  if (llamada.activa && !llamada.pensando) enviar({ tipo: 'estado-llamada', estado: 'escuchando', texto: 'Te escucho' });
  despertar.terminoDeHablar();
  if (avisos.bajos.length) { clearTimeout(avisos.timerBajos); avisos.timerBajos = setTimeout(soltarBajos, 1500); }
});
ipcMain.on('voz-empezo', () => despertar.vozEmpezo());
ipcMain.on('usuario-activo', () => despertar.usuarioActivo());

// ───────────────────────── "Oye og" ─────────────────────────
// Ventana al centro de la pantalla donde esta el mouse, encima de todo
// mientras dura la conversacion; al esconderse vuelve a su lugar de siempre.
let boundsNormales = null;
function mostrarAlCentro() {
  if (!win || win.isDestroyed()) crearVentana();
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  clearInterval(fundido); fundido = null;   // un despertar a mitad del fundido lo cancela (opacidad 1 mas abajo)
  if (win.isMaximized()) win.unmaximize();   // maximizada, getBounds daria la pantalla entera
  if (!boundsNormales) boundsNormales = win.getBounds();
  const { width, height } = panelCompacto(d);
  const b = { x: Math.round(d.x + (d.width - width) / 2), y: Math.round(d.y + (d.height - height) / 2), width, height };
  win.setBounds(b);
  win.setOpacity(1);
  win.setAlwaysOnTop(true, 'floating');
  if (win.isMinimized()) win.restore();
  win.show();
  win.moveTop();
  win.focus();
  traza('despertar: ventana al centro ' + JSON.stringify({ ventana: win.getBounds(), pantalla: d }));
  if (process.env.OG_CAPTURA && process.env.OG_PERFIL) {
    setTimeout(async () => { try { fs.writeFileSync(path.join(process.env.OG_CAPTURA, `despierta-${Date.now()}.png`), (await win.webContents.capturePage()).toPNG()); } catch {} }, 1500);
  }
  enviar({ tipo: 'despertada' });
}
let fundido = null;   // el intervalo del fundido al esconderse
function esconderVentana(conFundido = true) {
  if (!win || win.isDestroyed()) return;
  const fin = () => {
    win.hide();
    win.setOpacity(1);
    win.setAlwaysOnTop(false);
    if (boundsNormales) { win.setBounds(boundsNormales); boundsNormales = null; panelNormal(); }
    traza('ventana escondida');
  };
  if (!conFundido || !win.isVisible()) return fin();
  let o = 1;
  clearInterval(fundido);
  const t = fundido = setInterval(() => {
    o -= 0.1;
    if (o <= 0 || win.isDestroyed()) { clearInterval(t); fundido = null; if (!win.isDestroyed()) fin(); return; }
    win.setOpacity(o);
  }, 25);
}
const despertar = crearDespertar({
  traza,
  mostrar: mostrarAlCentro,
  esconder: () => esconderVentana(true),
  empezarLlamada: () => { llamadaLista = empezarLlamada({ porVoz: true }); },
  terminarLlamada: () => colgar(),
  oidoEscuchar: (v) => { estadoOido.deseado = v; aplicarOido(); actualizarBandeja(); },
  mandarTexto: (t) => { (llamadaLista || Promise.resolve()).then(() => fraseTexto(t)); },
  puedeEsconder: () => pendientes.size === 0 && !llamada.pensando && !hablando,
  alCambiar: (e) => { traza('despertar: ' + JSON.stringify(e)); actualizarBandeja(); },
});
let llamadaLista = null;

ipcMain.handle('ajustes', () => ajustes);
ipcMain.on('ajustar', (_e, cambios) => {
  for (const k of ['voz', 'volumen', 'modeloChat', 'modeloVoz', 'avisosEnVoz', 'vozOg']) if (k in cambios) ajustes[k] = cambios[k];
  if ('escuchar' in cambios) ponerEscucha(Boolean(cambios.escuchar));
  guardarAjustes();
});
ipcMain.handle('voces', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'voces.json'), 'utf8')); } catch { return { voces: [] }; } });
// "Probar voz": una frase con la voz elegida, por los parlantes
ipcMain.handle('probar-voz', async (_e, vozId) => {
  try {
    await boca.iniciar();
    const salida = path.join(TMP, `prueba-voz-${Date.now()}.mp3`);
    const r = await boca.pedir(JSON.stringify({ id: 0, texto: 'Hola Davis, asi sueno yo. Dime "encendido" cuando me necesites.', salida, voz: vozId || vozElegida() }));
    if (!r.ruta) return { ok: false };
    const audio = fs.readFileSync(r.ruta);
    fs.rmSync(r.ruta, { force: true });
    enviar({ tipo: 'hablar', audio });
    return { ok: true, voz: r.voz_usada };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.on('pausar-escucha', (_e, ms) => { if (ms) despertar.pausar(ms); else despertar.reanudar(); });

// Escuchar "Oye og" prendido/apagado (se guarda); pausar es por un rato (no se guarda)
function ponerEscucha(v) {
  ajustes.escuchar = v;
  if (v) { despertar.reanudar(); despertar.encender(); } else despertar.apagar();
}
function estadoParaVentana() {
  const e = despertar.estado();
  return { ...e, oidoListo: estadoOido.listo, escuchando: estadoOido.escuchando, error: estadoOido.error, preparando: estadoOido.preparando };
}
ipcMain.on('salir', () => { saliendo = true; app.quit(); });
ipcMain.on('abrir-tablero', abrirTablero);

// ───────────────────────── tablero ─────────────────────────
function datosTablero() {
  const listaCorridas = corridas.todas().slice(0, 80);
  let convs = [];
  try { convs = sesiones.conversaciones(); } catch {}
  // memoria: indice + archivos
  let indice = '';
  try { indice = D.leerTexto(D.MEMORIA_INDICE); } catch {}
  const archivosMem = [];
  const recorrer = (dir, base) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const r = path.join(dir, e.name);
      if (e.isDirectory()) recorrer(r, path.join(base, e.name));
      else if (e.name.endsWith('.md')) { try { archivosMem.push({ rel: path.join(base, e.name), t: fs.statSync(r).mtimeMs, texto: D.leerTexto(r).slice(0, 4000) }); } catch {} }
    }
  };
  recorrer(D.MEMORIA_DIR, 'memoria');
  archivosMem.sort((a, b) => b.t - a.t);
  // proyectos + specs
  const projs = proyectos.listar().filter((p) => p.existe).slice(0, 40);
  const specs = [];
  const vistas = projs.map((p) => {
    const ss = builds.specsDe(p.ruta);
    for (const s of ss) {
      try { specs.push({ ...builds.vistaSpec(p, s), t: s.t }); } catch {}
    }
    const rs = listaCorridas.filter((c) => path.resolve(c.ruta).toLowerCase() === path.resolve(p.ruta).toLowerCase());
    const cs = convs.filter((c) => path.resolve(c.cwd).toLowerCase() === path.resolve(p.ruta).toLowerCase());
    let prog = null;
    try { prog = builds.progreso(p.ruta); } catch {}
    return { nombre: p.nombre, ruta: p.ruta, fuentes: p.fuentes, ultimo: p.ultimo, corridas: rs.length, sesiones: cs.length,
      necesitan: cs.filter((c) => c.estado === 'necesita_a_davis').length, specs: ss.length, progreso: prog && { hechas: prog.hechas, total: prog.tareas.length, actual: prog.actual } };
  });
  specs.sort((a, b) => b.t - a.t);
  return {
    corridas: listaCorridas.map((c) => ({ ...c, duracion: corridas.duracion(c) })),
    sesiones: convs.map((s) => ({ ...s, pedido: (s.pedido || '').slice(0, 400), respuesta: (s.respuesta || '').slice(0, 800) })),
    memoria: { indice, archivos: archivosMem.slice(0, 120) },
    specs, proyectos: vistas,
    uso: { ventanas: uso.snapshot(), porProyecto: usoPorProyecto() },
    home: D.HOME, ahora: Date.now(),
  };
}
ipcMain.handle('tablero-datos', () => datosTablero());
ipcMain.handle('tablero-cancelar', (_e, id) => { const ok = corridas.cancelar(id); alTablero(); return ok; });
ipcMain.handle('tablero-eventos', (_e, id) => {
  try {
    const f = path.join(D.CORRIDAS, String(id).replace(/[^\w-]/g, ''), 'eventos.jsonl');
    const crudo = fs.readFileSync(f, 'utf8');
    const out = [];
    for (const l of crudo.split('\n').slice(-400)) {
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.type === 'assistant') for (const b of (m.message && m.message.content) || []) {
        if (b.type === 'text' && b.text.trim()) out.push({ t: 'texto', v: b.text });
        if (b.type === 'tool_use') out.push({ t: 'herramienta', v: `${b.name} ${JSON.stringify(b.input).slice(0, 160)}` });
      }
      if (m.type === 'result') out.push({ t: 'fin', v: String(m.result || m.subtype).slice(0, 2000) });
    }
    return out.slice(-150);
  } catch { return []; }
});
// Solo abre carpetas conocidas (un proyecto o una corrida): nunca una ruta cualquiera que llegue de la pagina
ipcMain.handle('tablero-abrir', (_e, ruta) => {
  if (typeof ruta !== 'string' || !path.isAbsolute(ruta) || !fs.existsSync(ruta) || !fs.statSync(ruta).isDirectory()) return false;   // solo carpetas: nunca un .bat, .exe o .lnk
  const raices = [D.CORRIDAS, ...proyectos.listar().map((p) => p.ruta)];
  if (!raices.some((r) => proyectos.dentroDe(r, ruta))) return false;
  shell.openPath(ruta);
  return true;
});
// El PR de una corrida: la URL sale de lo guardado (nunca de la pagina) y se abre por open_in_browser
ipcMain.handle('tablero-abrir-pr', async (_e, id) => {
  const c = corridas.leer(String(id).replace(/[^\w-]/g, ''));
  if (!c || !corridas.esPr(c.pr)) return false;
  return (await require('./herramientas/web').handlers.open_in_browser({ target: c.pr })).ok;
});
ipcMain.handle('tablero-aprobar', (_e, { ruta, rel, sha256 }) => {
  try { builds.aprobar(ruta, rel, sha256); } catch (e) { traza('tablero-aprobar: ' + e.message); alTablero(); return false; }
  alTablero(); return true;
});

// Tokens por proyecto en los ultimos 7 dias, leidos de los transcripts de
// Claude Code (como usage_scan.py, mas simple). Cacheado: es caro.
let cacheUso = { t: 0, datos: [] };
function usoPorProyecto() {
  if (Date.now() - cacheUso.t < 120000) return cacheUso.datos;
  const desde = Date.now() - 7 * 86400000;
  const totales = new Map();
  const fin = Date.now() + 2500;
  for (const raiz of D.CLAUDE_RAICES) {
    let dirs = [];
    try { dirs = fs.readdirSync(path.join(raiz, 'projects'), { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const d of dirs) {
      const dir = path.join(raiz, 'projects', d.name);
      let archivos = [];
      try { archivos = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
      for (const f of archivos) {
        if (Date.now() > fin) break;
        const abs = path.join(dir, f);
        let st; try { st = fs.statSync(abs); } catch { continue; }
        if (st.mtimeMs < desde || st.size > 60 * 1024 * 1024) continue;
        let texto; try { texto = fs.readFileSync(abs, 'utf8'); } catch { continue; }
        let cwd = null;
        const tot = totales.get(d.name) || { proyecto: d.name, entrada: 0, salida: 0, conversaciones: 0 };
        tot.conversaciones++;
        for (const l of texto.split('\n')) {
          if (!l.includes('"usage"')) { if (!cwd) { const m = l.match(/"cwd":"((?:[^"\\]|\\.)*)"/); if (m) cwd = JSON.parse('"' + m[1] + '"'); } continue; }
          let o; try { o = JSON.parse(l); } catch { continue; }
          if (Date.parse(o.timestamp || 0) < desde) continue;
          const u = o.message && o.message.usage;
          if (!u) continue;
          tot.entrada += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
          tot.salida += u.output_tokens || 0;
          if (!cwd && o.cwd) cwd = o.cwd;
        }
        if (cwd) {
          const casa = path.resolve(cwd).toLowerCase() === path.resolve(D.CASA).toLowerCase();
          tot.proyecto = casa ? 'og (su cerebro)' : path.basename(cwd);
          tot.descartar = !casa && proyectos.noEsProyecto(cwd);
        }
        totales.set(d.name, tot);
      }
    }
  }
  cacheUso = { t: Date.now(), datos: [...totales.values()].filter((x) => !x.descartar && x.entrada + x.salida > 0).sort((a, b) => (b.entrada + b.salida) - (a.entrada + a.salida)).slice(0, 20) };
  return cacheUso.datos;
}

// ───────────────────────── corridas y vigilante ─────────────────────────
corridas.configurar({
  buscarClaude: () => buscarClaude(LOG), entornoLimpio, traza,
  registrarPropio: sesiones.registrarPropio, soltarPropio: sesiones.soltarPropio,
  alCambiar: () => alTablero(),
  alTerminar: (c) => {
    const que = c.tipo === 'build' ? 'El build' : 'La corrida';
    const frases = {
      terminada: `${que} en ${c.proyecto} termino.`,
      pregunto: `${que} en ${c.proyecto} se detuvo a preguntar algo, asi que no construyo nada. Preguntame que queria.`,
      fallo: `${que} en ${c.proyecto} fallo.`,
      tiempo: `${que} en ${c.proyecto} se paso de tiempo y la detuve.`,
      cancelada: `${que} en ${c.proyecto} quedo cancelada.`,
    };
    avisar(frases[c.estado] || `${que} en ${c.proyecto} termino.`, c.estado === 'pregunto' || c.estado === 'fallo' ? 'urgente' : 'normal', { proyecto: c.proyecto });
  },
});
builds.configurar({ mostrar: (tarjeta) => { enviar({ tipo: 'tarjeta', tarjeta }); alTablero(); } });

const vigilante = sesiones.crearVigilante({
  traza,
  alNecesitar: (s) => avisar(`"${s.nombreVoz}" te necesita: ${sesiones.razonLegible(s.razon) || 'esta esperando'}.`, 'urgente', { sesion: s.nombreVoz }),
  alTerminar: (s) => avisar(`"${s.nombreVoz}" termino.`, 'baja', { sesion: s.nombreVoz }),
});

// ───────────────────────── bandeja ─────────────────────────
// El icono se pone gris cuando og no esta escuchando "Oye og" (pausa, apagado,
// preparando o sin microfono); el tooltip dice por que.
let iconoNormal, iconoGris;
function crearIconos() {
  iconoNormal = nativeImage.createFromPath(path.join(__dirname, 'icono.png')).resize({ width: 16, height: 16 });
  const { width, height } = iconoNormal.getSize();
  const bmp = Buffer.from(iconoNormal.toBitmap());
  for (let i = 0; i < bmp.length; i += 4) {
    const g = Math.round(0.3 * bmp[i + 2] + 0.59 * bmp[i + 1] + 0.11 * bmp[i]);
    bmp[i] = bmp[i + 1] = bmp[i + 2] = g; bmp[i + 3] = Math.round(bmp[i + 3] * 0.6);
  }
  iconoGris = nativeImage.createFromBitmap(bmp, { width, height });
}
const hora = (t) => new Date(t).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
function textoEstado() {
  const e = despertar.estado();
  if (estadoOido.preparando) return 'preparando el oido: ' + estadoOido.preparando;
  if (e.modo === 'apagado') return '"encendido" apagado';
  if (e.modo === 'pausado') return 'en pausa hasta las ' + hora(e.hasta);
  if (e.modo === 'conversando') return 'conversando';
  if (estadoOido.error === 'microfono') return 'no encuentro el microfono';
  if (estadoOido.error) return estadoOido.error;
  if (!estadoOido.escuchando) return 'preparando el oido';
  return 'te escucho si dices "encendido"';
}
function actualizarBandeja() {
  enviar({ tipo: 'despertar-estado', valor: { ...estadoParaVentana(), texto: textoEstado() } });
  if (!tray || tray.isDestroyed()) return;
  const e = despertar.estado();
  const oyendo = e.modo === 'conversando' || (e.modo === 'escuchando' && estadoOido.escuchando);
  tray.setImage(oyendo ? iconoNormal : iconoGris);
  tray.setToolTip('og — ' + textoEstado());
  const arranque = require('./arranque');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir og', click: mostrar },
    { label: 'Llamar a og', click: () => empezarLlamada() },
    { label: 'Tablero', click: abrirTablero },
    { type: 'separator' },
    { label: 'Escuchar «encendido»', type: 'checkbox', checked: ajustes.escuchar, click: (i) => { ponerEscucha(i.checked); guardarAjustes(); } },
    e.modo === 'pausado'
      ? { label: 'Volver a escuchar ahora', click: () => despertar.reanudar() }
      : { label: 'Pausar 1 hora', enabled: ajustes.escuchar, click: () => despertar.pausar(60 * 60 * 1000) },
    { label: 'Arrancar con Windows', type: 'checkbox', checked: arranque.activo(), click: (i) => { ponerArranque(i.checked); } },
    { type: 'separator' },
    { label: 'Cerrar og', click: () => { saliendo = true; app.quit(); } },
  ]));
}
function ponerArranque(v) {
  const arranque = require('./arranque');
  try { if (v) arranque.activar(shell); else arranque.desactivar(); } catch (e) { traza('arranque: ' + e.message); }
  ajustes.arranqueWindows = v;
  guardarAjustes();
  actualizarBandeja();
}
ipcMain.on('arranque-windows', (_e, v) => ponerArranque(Boolean(v)));
ipcMain.handle('arranque-windows', () => require('./arranque').activo());
function crearBandeja() {
  crearIconos();
  tray = new Tray(iconoGris);
  tray.on('click', mostrar);
  actualizarBandeja();
}

// ───────────────────────── Telegram (bot.log y outbox) ─────────────────────────
let posLog = 0;
try { posLog = fs.statSync(LOG).size; } catch {}
function revisarLog() {
  let tam;
  try { tam = fs.statSync(LOG).size; } catch { return; }
  if (tam < posLog) posLog = 0;
  if (tam === posLog) return;
  let texto = '';
  try {
    const fd = fs.openSync(LOG, 'r');
    const buf = Buffer.alloc(tam - posLog);
    fs.readSync(fd, buf, 0, buf.length, posLog);
    fs.closeSync(fd);
    texto = buf.toString('utf8');
  } catch { return; }   // bloqueado o rotando: se lee en la proxima vuelta
  posLog = tam;
  for (const linea of texto.split(/\r?\n/)) {
    if (/^\[\d\d:\d\d:\d\d\] <\d+> /.test(linea)) enviar({ tipo: 'pensar', valor: true });
    else if (/\] (respondido|PARADO)/.test(linea)) enviar({ tipo: 'pensar', valor: false });
  }
}

const vistos = new Map();
const hechos = new Set();
try { for (const f of fs.readdirSync(OUTBOX)) hechos.add(f); } catch {}
function revisarOutbox() {
  let archivos;
  try { archivos = fs.readdirSync(OUTBOX).filter((f) => /^voz-.*\.(mp3|wav)$/i.test(f) && !hechos.has(f)); } catch { return; }
  for (const f of archivos) {
    const ruta = path.join(OUTBOX, f);
    let tam;
    try { tam = fs.statSync(ruta).size; } catch { continue; }
    const v = vistos.get(f) || { tam: -1, veces: 0 };
    v.veces = (tam === v.tam && tam > 1000) ? v.veces + 1 : 0;
    v.tam = tam;
    vistos.set(f, v);
    if (v.veces >= 2) {
      hechos.add(f); vistos.delete(f);
      try {
        const datos = fs.readFileSync(ruta);
        traza(`voz ${f} (${datos.length} bytes)`);
        if (ajustes.voz && !llamada.activa) enviar({ tipo: 'hablar', audio: datos });
      } catch {}
    }
  }
}

// El bot va unido a og: si no esta corriendo, se levanta con su .cmd (un
// spawn de powershell desde Electron sale al instante sin ejecutar el script).
const BOT_PS1 = path.join(os.homedir(), 'OneDrive', 'Documentos', 'Starog', 'Automatización', 'bot-telegram', 'claude-telegram-bot.ps1');
const LANZADORES = [
  path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'ClaudeTelegramBot.cmd'),
  path.join(path.dirname(BOT_PS1), 'iniciar-bot.cmd'),
];
const HAY_BOT = "if (Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match '-File .*(claude-telegram-bot\\.ps1|CLAUDE~1\\.PS1)' }) { exit 0 } else { exit 1 }";
function iniciarBot() {
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', HAY_BOT], { windowsHide: true, timeout: 15000 });
    if (r.status === 0) { traza('bot ya corriendo'); return; }
    if (!fs.existsSync(BOT_PS1)) { traza('bot no encontrado: ' + BOT_PS1); return; }
    const lanzador = LANZADORES.find((l) => { try { return fs.existsSync(l); } catch { return false; } });
    if (!lanzador) { traza('no encuentro ningun .cmd para arrancar el bot'); return; }
    shell.openPath(lanzador).then((err) => { if (err) traza('no pude abrir el lanzador: ' + err); });
    traza('bot lanzado con ' + path.basename(lanzador) + ', comprobando...');
    setTimeout(() => {
      const v = spawnSync('powershell.exe', ['-NoProfile', '-Command', HAY_BOT], { windowsHide: true, timeout: 15000 });
      traza(v.status === 0 ? 'bot iniciado y vivo' : 'BOT NO ARRANCO (mira bot-arranque.log y bot.log)');
    }, 10000);
  } catch (err) { traza('iniciarBot: ' + err.message); }
}

// ───────────────────────── arranque ─────────────────────────
app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, permiso, cb) => cb(permiso === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, permiso) => permiso === 'media');
  traza('inicio (og/JARVIS), datos en ' + D.DATOS);
  // La clave que firma las aprobaciones: en el perfil de Electron, fuera del alcance del cerebro
  const avisosClave = [];
  try { builds.configurar({ clave: builds.claveDe(app.getPath('userData'), safeStorage, (t) => { traza('clave de aprobaciones: ' + t); avisosClave.push(t); }) }); }
  catch (e) { traza('sin clave de aprobaciones: ' + e.message); avisosClave.push('No pude preparar la clave de las aprobaciones: por ahora no se pueden aprobar specs.'); }
  setTimeout(() => avisosClave.forEach((t) => avisar(t, 'urgente')), 3000);   // cuando la ventana ya esta
  try { await servidor.iniciar(); } catch (e) { traza('NO arranco el servidor de herramientas: ' + e.message); }
  corridas.recuperar();
  if (!process.env.OG_SIN_BOT) setTimeout(iniciarBot, 1500);   // OG_SIN_BOT=1: probar og sin levantar el bot
  crearVentana();
  crearBandeja();
  escribirVivo();
  // Arranque con Windows: se deja puesto la primera vez (la spec lo pide);
  // si Davis lo apaga desde el menu, se respeta.
  if (ajustes.arranqueWindows !== false && !process.env.OG_SIN_ARRANQUE) {
    try { require('./arranque').activar(shell); } catch (e) { traza('arranque: ' + e.message); }
  }
  iniciarOido();
  if (ajustes.escuchar) despertar.encender(); else actualizarBandeja();
  if (!process.env.OG_SIN_VIGILANTE) vigilante.iniciar();   // OG_SIN_VIGILANTE=1: una og de prueba no avisa por las sesiones reales
  // OG_SIN_BOT=1: tampoco lee el log ni el outbox reales del bot (no reproduce sus voces)
  if (!process.env.OG_SIN_BOT) { setInterval(revisarLog, 400); setInterval(revisarOutbox, 300); }
  setInterval(revisarDiario, 500);
  if (process.argv.includes('--tablero') || process.env.OG_TABLERO) abrirTablero();
  if (process.env.OG_PRUEBA_FLUJO) setTimeout(flujoDePrueba, 1500);
  if (process.env.OG_PRUEBA_HERRAMIENTAS) setTimeout(pruebaHerramientasDeVentana, 1500);
  // OG_PRUEBA_DESPERTAR=<ms> (solo una og aislada): despierta como si el oido hubiera oido "Oye og", para ver el panel compacto
  if (process.env.OG_PRUEBA_DESPERTAR && process.env.OG_PERFIL) setTimeout(() => despertar.alDespertar({}), Number(process.env.OG_PRUEBA_DESPERTAR) || 6000);
});

// OG_PRUEBA_HERRAMIENTAS=1: las herramientas que solo corren dentro de la app
// (web, pantalla) y GitHub, sin el cerebro. De las imagenes solo se anota el
// tamaño: nada de la pantalla de Davis se guarda.
async function pruebaHerramientasDeVentana() {
  const h = (tool, args) => servidor.ejecutar(tool, args, 'prueba');
  servidor.nuevoTurno('prueba');
  const resumen = (r) => ({ ok: r.ok, texto: r.text.slice(0, 160).replace(/\s+/g, ' '), imagen: r.image ? `${Math.round(r.image.data.length * 0.75 / 1024)} KB ${r.image.mimeType}` : null });
  for (const [tool, args] of [['read_page', { url: 'https://example.com' }], ['look_at_page', { url: 'https://example.com' }],
    ['github_repo', { name: 'ethanplusai/jarvis' }], ['github_repo', { name: 'jarvis' }], ['what_is_on_screen', {}], ['look_at_screen', {}], ['read_page', { url: 'file:///C:/Windows/win.ini' }]]) {
    const t0 = Date.now();
    let r; try { r = await h(tool, args); } catch (e) { r = { ok: false, text: 'EXCEPCION ' + e.message }; }
    traza(`prueba herramienta ${tool} ${JSON.stringify(args)} ${Date.now() - t0}ms -> ${JSON.stringify(tool === 'what_is_on_screen' ? { ok: r.ok, texto: `${r.text.split('\n').length} lineas` } : resumen(r))}`);
  }
  traza('prueba herramientas: contaminado tras leer = ' + JSON.stringify(servidor.contaminado('prueba')));
  traza('prueba herramientas lista');
}

// OG_PRUEBA_FLUJO=<carpeta de un proyecto de prueba>: recorre las piezas
// visuales por el camino real (las mismas herramientas que usa el cerebro),
// sin gastar la suscripcion. Solo para probar.
async function flujoDePrueba() {
  const proy = process.env.OG_PRUEBA_FLUJO;
  const h = (tool, args) => servidor.ejecutar(tool, args, 'chat');
  servidor.nuevoTurno('chat');
  servidor.origen('chat', process.env.OG_PRUEBA_ORIGEN);
  traza('flujo prueba: ' + JSON.stringify(await h('propose_options', { title: 'Como guardar el carrito', recommended: 2, why: 'es lo mas simple que sobrevive a cerrar la app',
    options: [{ label: 'En memoria', summary: 'Un diccionario en Python; se pierde al cerrar.', pros: 'cero configuracion', cons: 'no persiste' },
      { label: 'Archivo JSON', summary: 'Se guarda en carrito.json junto al programa.', pros: 'persiste y se lee a mano', cons: 'un usuario a la vez' },
      { label: 'SQLite', summary: 'Una base de datos local.', pros: 'consultas y varios usuarios', cons: 'mas codigo' }] })));
  traza('flujo prueba: ' + JSON.stringify(await h('draft_spec', { project: proy, title: 'Carrito con persistencia',
    markdown: '## Objetivo\nQue el carrito sobreviva a cerrar la app.\n\n## Que debe hacer\n- Guardar al agregar o quitar.\n- Cargar al abrir.\n\n## Restricciones\nSolo biblioteca estandar de Python.\n\n## Fuera de alcance\nVarios usuarios.\n\n## Enfoque elegido\nArchivo JSON.\n\n## Como se prueba\npytest con un archivo temporal.' })));
  avisar('"Carrito funcional e-commerce" te necesita: esta pidiendo un permiso.', 'urgente');
  traza('flujo prueba: ' + JSON.stringify(await h('run_command', { project: proy, command: 'python demo.py' })));
  procesarPreparadas('chat');
  // la prueba cancela: no abre una terminal de verdad (con OG_PRUEBA_ORIGEN=oye-og, pasados los 6 s: no debe haberse hecho sola)
  setTimeout(cancelarPendientes, process.env.OG_PRUEBA_ORIGEN ? 9000 : 2500);
}
app.on('before-quit', () => {
  saliendo = true; llamada.terminar(); cerebroChat.cerrar(); vigilante.detener(); servidor.cerrar();
  oido.cerrar(); boca.cerrar();
  try { const v = D.leerJSON(VIVO, {}); if (v.pid === process.pid) fs.rmSync(VIVO, { force: true }); } catch {}
});

// og-vivo.json: con esto iniciar-og.cmd sabe que la og que corre es esta version.
const VERSION = require('./package.json').version;
const VIVO = path.join(D.DATOS, 'og-vivo.json');
function escribirVivo() {
  try { D.escribirJSON(VIVO, { pid: process.pid, version: VERSION, desde: new Date().toISOString() }); } catch (e) { traza('og-vivo: ' + e.message); }
}
app.on('window-all-closed', () => { if (saliendo) app.quit(); });
