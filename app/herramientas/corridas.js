// Corridas: sesiones de Claude Code que og lanza y que trabajan solas.
// Como run_executor.py + run_store.py de JARVIS, con sus dos invariantes:
//  1. Todo cambio de estado se ESCRIBE (estado.json) antes de avisarse.
//  2. Toda corrida llega SIEMPRE a un estado final: terminada, fallo, se_paso
//     de tiempo, cancelada o pregunto. Nunca queda pegada en "corriendo".
//
// ~/.og/corridas/<id>/estado.json   el registro (lo lee el tablero)
// ~/.og/corridas/<id>/eventos.jsonl todo lo que dijo el proceso (stream-json)
//
// PERMISOS: igual que JARVIS (JARVIS_SKIP_PERMISSIONS=true por defecto), una
// corrida va con --dangerously-skip-permissions: no hay nadie para contestar un
// aviso de permiso y sin esto se colgaria para siempre. Es un proceso con todos
// los permisos de Davis, en la carpeta del proyecto. Por eso spawn_run y
// start_build pasan por el freno de contenido ajeno.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const D = require('../datos');
const P = require('./proyectos');

const FINALES = new Set(['terminada', 'fallo', 'tiempo', 'cancelada', 'pregunto']);
const MAX_EVENTOS = 20 * 1024 * 1024;

let deps = { spawn, buscarClaude: null, entornoLimpio: null, alCambiar: () => {}, alTerminar: () => {}, registrarPropio: () => {}, soltarPropio: () => {}, traza: () => {} };
function configurar(d) { deps = { ...deps, ...d }; }

const vivas = new Map();   // id -> { proc, timer }

const rutaDe = (id) => path.join(D.CORRIDAS, id);
function leer(id) { return D.leerJSON(path.join(rutaDe(id), 'estado.json'), null); }
function guardar(c) {
  // un estado final ya escrito (ej. la cancelacion) no se pisa con un guardado de "corriendo" que llega despues
  if (!FINALES.has(c.estado)) { const d = leer(c.id); if (d && FINALES.has(d.estado)) return; }
  fs.mkdirSync(rutaDe(c.id), { recursive: true });
  D.escribirJSON(path.join(rutaDe(c.id), 'estado.json'), c);
  try { deps.alCambiar(c); } catch {}
}

function todas() {
  let ids = [];
  try { ids = fs.readdirSync(D.CORRIDAS); } catch {}
  return ids.map(leer).filter(Boolean).sort((a, b) => String(b.creada).localeCompare(String(a.creada)));
}

// Al abrir og: lo que quedo "corriendo" de una sesion anterior ya no tiene
// proceso que lo termine. Se cierra como fallo (invariante 2).
function recuperar() {
  for (const c of todas()) {
    if (!FINALES.has(c.estado) && !vivas.has(c.id)) {
      c.estado = 'fallo';
      c.error = 'og se cerro mientras corria';
      c.terminada = new Date().toISOString();
      guardar(c);
    }
  }
}

// "sonic", "opus 5", "el rapido"... -> opus | sonnet | haiku (o null)
function normalizarModelo(m) {
  const t = P.normal(m);
  if (!t) return null;
  if (/opus|opu|opas|obus/.test(t)) return 'opus';
  if (/sonn?et|sonic|sone|soneto|sonet/.test(t)) return 'sonnet';
  if (/haiku|haikus|jaiku|aiku/.test(t)) return 'haiku';
  return null;
}

// Lo que produjo la corrida: sus commits (si la carpeta es un repo git) y el PR que nombro al terminar.
// git va con execFile y argumentos: nada pasa por una consola. Fuera de un repo falla y no se anota nada.
// El .git/config lo pudo tocar la corrida: nada de lo que ahi se configure lanza un programa (firmas, hooks, fsmonitor, pager).
const GIT_SEGURO = ['-c', 'core.fsmonitor=false', '-c', 'core.pager=cat', '-c', 'log.showSignature=false', '-c', 'gpg.program=false', '-c', 'core.hooksPath=NUL'];
const git = (ruta, args, cb) => execFile('git', [...GIT_SEGURO, '-C', ruta, ...args],
  { windowsHide: true, timeout: 10000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (e, out) => cb(e ? null : String(out)));
const PR = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;
const esPr = (u) => typeof u === 'string' && (u.match(PR) || [])[0] === u;

const activaEn = (ruta) => todas().find((c) => !FINALES.has(c.estado) && path.resolve(c.ruta).toLowerCase() === path.resolve(ruta).toLowerCase());

function lanzar({ proyecto, prompt, modelo, tipo = 'corrida', retomar = null, limiteMs = 30 * 60000, extra = {}, alCerrar = null }) {
  const exe = deps.buscarClaude();
  if (!exe) throw new Error('No encuentro claude.exe');
  const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '-' + crypto.randomBytes(3).toString('hex');
  const c = {
    id, tipo, proyecto: proyecto.nombre, ruta: proyecto.ruta, prompt: String(prompt).slice(0, 4000),
    modelo, estado: 'en_cola', creada: new Date().toISOString(), empezada: null, terminada: null,
    sesion: null, pid: null, retoma: retomar, ultimo: '', resultado: '', error: '', tokens: { entrada: 0, salida: 0 },
    modeloReal: null, ...extra,
  };
  guardar(c);
  // Desde donde contar sus commits. No se guarda aca (pisaria una cancelacion): va con el proximo guardar.
  git(proyecto.ruta, ['rev-parse', 'HEAD'], (o) => { if (o && /^[0-9a-f]{40}$/.test(o.trim())) c.inicio = o.trim(); });
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', modelo, '--dangerously-skip-permissions'];
  if (retomar) args.push('--resume', retomar);
  let proc;
  try {
    proc = deps.spawn(exe, args, { cwd: proyecto.ruta, env: deps.entornoLimpio(), windowsHide: true });
  } catch (e) {
    c.estado = 'fallo'; c.error = 'No pude lanzarla: ' + e.message; c.terminada = new Date().toISOString();
    guardar(c); deps.alTerminar(c);
    return c;
  }
  const v = { proc, timer: null };
  vivas.set(id, v);
  deps.registrarPropio(proc.pid);
  c.pid = proc.pid; c.estado = 'corriendo'; c.empezada = new Date().toISOString();
  guardar(c);
  // El encargo va por stdin: sin limite de largo de la linea de comandos
  proc.stdin.on('error', () => {});
  proc.stdin.end(prompt);

  const eventos = fs.createWriteStream(path.join(rutaDe(id), 'eventos.jsonl'), { flags: 'a' });
  let escritos = 0, buf = '', resultado = null, ultimoGuardado = 0;
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    if (escritos < MAX_EVENTOS) { eventos.write(d); escritos += d.length; }
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.type === 'system' && m.subtype === 'init') { c.sesion = m.session_id; c.modeloReal = m.model; guardar(c); }
      if (m.type === 'assistant' && m.message) {
        const txt = (m.message.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
        if (txt) c.ultimo = txt.slice(-600);
        const u = m.message.usage || {};
        c.tokens.entrada += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        c.tokens.salida += u.output_tokens || 0;
        if (Date.now() - ultimoGuardado > 3000) { ultimoGuardado = Date.now(); guardar(c); }
      }
      if (m.type === 'result') resultado = m;
    }
  });
  let errTxt = '';
  proc.stderr.on('data', (d) => { errTxt = (errTxt + d).slice(-2000); });

  if (limiteMs > 0) {
    v.timer = setTimeout(() => { c._porTiempo = true; matar(proc.pid); }, limiteMs);
  }
  eventos.on('error', () => {});   // un disco lleno no tumba og
  // 'close' (no 'exit'): llega cuando el stdout ya se leyo entero, con la linea
  // "result" incluida. 'error' (no se pudo lanzar) tambien la cierra: una sola vez.
  let cerrada = false;
  const cerrar = (code, errLanzar) => {
    if (cerrada) return;
    cerrada = true;
    clearTimeout(v.timer);
    vivas.delete(id);
    deps.soltarPropio(proc.pid);
    eventos.end();
    // Sus commits (los ultimos 10), tambien si la cancelaron. Llega despues del guardar final de abajo.
    if (c.inicio) git(c.ruta, ['log', '--no-show-signature', '--format=%h %s', '-n', '10', c.inicio + '..HEAD', '--'], (o) => {
      const a = leer(id);
      // texto de la corrida: sin caracteres de control ni de formato (bidi, ancho cero) y corto
      if (a && o !== null) { a.commits = o.split('\n').map((l) => l.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 200)).filter(Boolean); guardar(a); }
    });
    const actual = leer(id) || c;
    if (FINALES.has(actual.estado)) return;               // ya la cancelaron
    c.terminada = new Date().toISOString();
    if (errLanzar) { c.estado = 'fallo'; c.error = 'No pude lanzarla: ' + errLanzar.message; }
    else if (c._porTiempo) { c.estado = 'tiempo'; c.error = `Se paso de ${Math.round(limiteMs / 60000)} minutos y la detuve.`; }
    else if (resultado && !resultado.is_error && resultado.subtype === 'success') {
      c.resultado = String(resultado.result || '').slice(0, 6000);
      c.estado = pregunta(c.resultado) ? 'pregunto' : 'terminada';
      const pr = c.resultado.match(PR);
      if (pr) c.pr = pr[0];
    } else {
      c.estado = 'fallo';
      c.error = String((resultado && resultado.result) || errTxt || `salio con codigo ${code}`).slice(0, 1500);
    }
    if (alCerrar) { try { alCerrar(c); } catch {} }   // ultimo dato antes de guardar (ej. el plan de un build)
    delete c._porTiempo;
    guardar(c);
    try { deps.alTerminar(c); } catch {}
  };
  proc.on('close', (code) => cerrar(code));
  proc.on('error', (e) => cerrar(null, e));
  return c;
}

function pregunta(t) {
  const s = String(t || '').replace(/\S+:\/\/\S+/g, ' ').trim();
  return s.endsWith('?') || s.split(/\r?\n/).slice(-4).some((l) => l.trim().endsWith('?'));
}

function matar(pid) {
  try { execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => {}); } catch {}
}

function cancelar(id) {
  const c = leer(id);
  if (!c || FINALES.has(c.estado)) return false;
  c.estado = 'cancelada'; c.terminada = new Date().toISOString();
  guardar(c);
  const v = vivas.get(id);
  if (v) matar(v.proc.pid);
  try { deps.alTerminar(c); } catch {}
  return true;
}

// "esa", "la del taller", "" -> una corrida, o una pregunta
let ultimaLanzada = null;
function resolver(cual) {
  const l = todas();
  const q = P.normal(cual);
  if (!q || /^(esa|eso|la ultima|ultima|la que lanzaste|esa corrida|ese build)$/.test(q)) {
    const c = (ultimaLanzada && leer(ultimaLanzada)) || l[0];
    return c ? { corrida: c } : { problema: 'No he lanzado ninguna corrida todavia.' };
  }
  const pal = q.split(' ').filter((w) => w.length >= 3 && !['corrida', 'build', 'del', 'las', 'los'].includes(w));
  const c = l.filter((x) => { const t = P.normal(`${x.proyecto} ${x.tipo} ${x.prompt.slice(0, 200)}`); return pal.length && pal.some((w) => t.includes(w)); });
  const activas = c.filter((x) => !FINALES.has(x.estado));
  if (activas.length === 1) return { corrida: activas[0] };
  if (c.length && P.normal(c[0].proyecto).split(' ').some((w) => pal.includes(w))) return { corrida: c[0] };   // la mas reciente de ese proyecto
  if (c.length === 1) return { corrida: c[0] };
  if (!c.length) return { problema: `No encuentro una corrida "${cual}".` };
  return { problema: `Hay varias: ${c.slice(0, 4).map((x) => `${x.tipo} en ${x.proyecto} (${ESTADOS[x.estado] || x.estado})`).join(', ')}. ¿Cual?` };
}

const ESTADOS = { en_cola: 'en cola', corriendo: 'trabajando', terminada: 'terminada', fallo: 'fallo', tiempo: 'se paso de tiempo', cancelada: 'cancelada', pregunto: 'se detuvo a preguntar' };

function duracion(c) {
  const ini = Date.parse(c.empezada || c.creada), fin = c.terminada ? Date.parse(c.terminada) : Date.now();
  const m = Math.round((fin - ini) / 60000);
  return m < 1 ? 'menos de un minuto' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// ─────────── herramientas ───────────
function spawn_run({ project, prompt, model, resume }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const p = String(prompt || '').trim();
  if (!p) return { ok: false, text: 'Me falta el encargo.' };
  const modelo = normalizarModelo(model);
  if (!modelo) return { ok: false, text: '¿En que modelo la corro, Opus o Sonnet? Preguntale a Davis y llamame otra vez con su respuesta.' };
  const act = activaEn(r.proyecto.ruta);
  if (act) return { ok: false, text: `Ya hay ${act.tipo === 'build' ? 'un build' : 'una corrida'} trabajando en ${r.proyecto.nombre}. Espera a que termine o cancelala.` };
  let retomar = null;
  if (resume) {
    const previa = todas().find((c) => path.resolve(c.ruta).toLowerCase() === path.resolve(r.proyecto.ruta).toLowerCase() && c.sesion);
    retomar = previa ? previa.sesion : null;
  }
  const encargo = `[Trabajo desatendido: nadie puede responder preguntas] ${p}\n\n` +
    'Nadie esta mirando y nadie puede contestar: si terminas tu turno con una pregunta, el trabajo no se hace. ' +
    'Donde algo no este claro, decide tu con buen criterio, anota la decision y sigue. Al final di en pocas lineas que hiciste.';
  const que = retomar ? 'una corrida que sigue el trabajo anterior' : 'una corrida nueva';
  // Como run_command y steer_session: se prepara, se lee y hay unos segundos para cancelar
  return {
    ok: true,
    preparar: {
      tipo: 'corrida', titulo: `Corrida en ${r.proyecto.nombre} (${modelo})`, detalle: p.slice(0, 600),
      leer: `Lanzo ${que} en ${r.proyecto.nombre} con ${modelo}: ${p.slice(0, 200)}`,
      ejecutar: async () => {
        const otra = activaEn(r.proyecto.ruta);
        if (otra) return `No la lance: ya hay ${otra.tipo === 'build' ? 'un build' : 'una corrida'} trabajando en ${r.proyecto.nombre}.`;
        const c = lanzar({ proyecto: r.proyecto, prompt: encargo, modelo, retomar });
        ultimaLanzada = c.id;
        return c.estado === 'fallo' ? `No pude lanzarla: ${c.error}` : `Lance ${que} en ${r.proyecto.nombre} con ${modelo}. Te aviso cuando termine.`;
      },
    },
    text: `Preparada ${que} en ${r.proyecto.nombre} con ${modelo}. Se lee en voz alta y arranca en unos segundos si Davis no la cancela. ` +
      'NO digas que ya arranco: cuando arranque, og avisa.',
  };
}

function run_status({ which } = {}) {
  const r = resolver(which);
  if (r.problema) return { ok: false, text: r.problema };
  const c = r.corrida;
  const partes = [`${c.tipo === 'build' ? 'Build' : 'Corrida'} en ${c.proyecto} (${c.modeloReal || c.modelo}): ${ESTADOS[c.estado] || c.estado}, ${FINALES.has(c.estado) ? 'duro' : 'lleva'} ${duracion(c)}.`];
  if (c.error) partes.push(`Error: ${c.error.slice(0, 400)}`);
  const dicho = c.resultado || c.ultimo;
  if (dicho) partes.push(dicho.slice(-1500));   // el envoltorio de contenido ajeno lo pone servidor.js
  return { ok: true, text: partes.join('\n') };
}

function cancel_run({ which }) {
  const r = resolver(which);
  if (r.problema) return { ok: false, text: r.problema };
  const c = r.corrida;
  if (FINALES.has(c.estado)) return { ok: true, text: `Esa ya estaba ${ESTADOS[c.estado]}.` };
  cancelar(c.id);
  return { ok: true, text: `Detuve ${c.tipo === 'build' ? 'el build' : 'la corrida'} en ${c.proyecto}.` };
}

function list_projects() {
  const l = P.listar({ fresco: true }).filter((p) => p.existe);
  if (!l.length) return { ok: true, text: 'No conozco proyectos todavia.' };
  return { ok: true, text: l.slice(0, 30).map((p) => `- ${p.nombre}: ${p.ruta}`).join('\n') };
}

function create_project({ name, description }) {
  const n = P.nombreSeguro(name);
  if (!n) return { ok: false, text: 'Ese nombre no sirve para una carpeta: usa letras, numeros, espacios o guiones.' };
  fs.mkdirSync(D.PROYECTOS, { recursive: true });
  const ruta = path.join(D.PROYECTOS, n);
  try {
    fs.mkdirSync(ruta);           // sin recursive: falla si ya existe (atomico, nunca reutiliza)
  } catch (e) {
    if (e.code === 'EEXIST') return { ok: false, text: `Ya existe un proyecto "${n}". No lo toco.` };
    return { ok: false, text: 'No pude crear la carpeta: ' + e.message };
  }
  if (description) fs.writeFileSync(path.join(ruta, 'README.md'), `# ${name}\n\n${String(description).trim()}\n`, 'utf8');
  P.listar({ fresco: true });
  return { ok: true, text: `Cree el proyecto ${n} en og-proyectos.` };
}

module.exports = {
  handlers: { spawn_run, run_status, cancel_run, list_projects, create_project },
  configurar, recuperar, lanzar, todas, leer, cancelar, activaEn, normalizarModelo, duracion, esPr, ESTADOS, FINALES,
  marcarUltima: (id) => { ultimaLanzada = id; },
};
