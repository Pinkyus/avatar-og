// Todas las sesiones de Claude Code del PC, como session_watch.py de JARVIS.
//
// Tres niveles y la diferencia importa: un PROCESO es un claude.exe; una
// CONVERSACION es un sessionId con su transcript; un PROYECTO es una carpeta.
// En voz se cuentan conversaciones, nunca procesos.
//
// Solo lectura de archivos, tolerante a todo: estos archivos los escriben
// otros procesos en vivo y se leen a medio escribir.
//
// En Windows (verificado 2026-11-22): ~/.claude/sessions/<pid>.json existe,
// con status (busy/idle/waiting), waitingFor, name (el titulo en la app de
// escritorio) y messagingSocketPath (un named pipe \\.\pipe\LOCAL\cc-msg-...).
const fs = require('fs');
const net = require('net');
const path = require('path');
const { execFile } = require('child_process');
const D = require('../datos');
const P = require('./proyectos');

const PY = 'C:\\Users\\josse\\AppData\\Local\\Programs\\Python\\Python312\\python.exe';

// Estados derivados de una conversacion
const E = { NUEVA: 'nueva', NECESITA: 'necesita_a_davis', TRABAJANDO: 'trabajando', INACTIVA: 'inactiva', TERMINADA: 'terminada', DESCONOCIDA: 'desconocida' };
// Razones de espera que un mensaje NO destraba: hace falta la mano de Davis.
const MANO_HUMANA = ['permission', 'dialog', 'trust', 'login', 'auth'];
const HERRAMIENTAS_PREGUNTA = ['AskUserQuestion', 'ExitPlanMode'];

const propios = new Set();     // pids de og (cerebros y corridas): no son "sesiones de Davis"
function registrarPropio(pid) { if (pid) propios.add(Number(pid)); }
function soltarPropio(pid) { propios.delete(Number(pid)); }

function pidVivo(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try { process.kill(n, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

const codificar = (cwd) => String(cwd).replace(/[^a-zA-Z0-9]/g, '-');

function leerRoster() {
  const out = [];
  for (const raiz of D.CLAUDE_RAICES) {
    const dir = path.join(raiz, 'sessions');
    let archivos = [];
    try { archivos = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch { continue; }
    for (const f of archivos) {
      let d;
      try { d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }   // a medio escribir
      if (!d || !d.pid || !d.sessionId || !d.cwd) continue;
      out.push({
        pid: Number(d.pid), sesion: String(d.sessionId), cwd: String(d.cwd), raiz,
        nombre: String(d.name || ''), tipo: String(d.kind || ''), entrada: String(d.entrypoint || ''),
        estado: typeof d.status === 'string' ? d.status : null,
        esperando: typeof d.waitingFor === 'string' && d.waitingFor ? d.waitingFor : null,
        desde: Number(d.statusUpdatedAt || d.updatedAt || d.startedAt || 0),
        inicio: Number(d.startedAt || 0),
        tuberia: typeof d.messagingSocketPath === 'string' ? d.messagingSocketPath : null,
        version: String(d.version || ''),
      });
    }
  }
  return out;
}

// Lo ultimo de un transcript: ultimo pedido, ultima respuesta, herramientas recientes.
function resumen(raiz, cwd, sesion, bytes = 160 * 1024) {
  const archivo = path.join(raiz, 'projects', codificar(cwd), sesion + '.jsonl');
  let tam;
  try { tam = fs.statSync(archivo).size; } catch { return { existe: false }; }
  let texto = '';
  try {
    const fd = fs.openSync(archivo, 'r');
    const n = Math.min(bytes, tam);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, tam - n);
    fs.closeSync(fd);
    texto = buf.toString('utf8');
  } catch { return { existe: true }; }
  const r = { existe: true, pedido: null, respuesta: null, herramientas: [], cuando: 0, titulo: null };
  for (const l of texto.split('\n')) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type === 'summary' && o.summary) r.titulo = o.summary;
    if (o.type === 'custom-title' && o.customTitle) r.titulo = o.customTitle;
    const t = Date.parse(o.timestamp || '') || 0;
    if (t) r.cuando = Math.max(r.cuando, t);
    const c = o.message && o.message.content;
    if (o.type === 'user' && !o.isMeta && !o.isSidechain) {
      let s = null;
      if (typeof c === 'string') s = c;
      else if (Array.isArray(c) && !c.some((b) => b.type === 'tool_result')) s = c.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
      // Las etiquetas internas de la app (texto pegado, recordatorios) no son lo que Davis escribio
      if (s) s = s.replace(/<\/?pasted_content[^>]*>/g, ' ').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ' ').trim();
      if (s && !/^<(command|local-command|system-reminder)/.test(s)) { r.pedido = s; r.herramientas = []; }
    }
    if (o.type === 'assistant' && Array.isArray(c) && !o.isSidechain) {
      const txt = c.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
      if (txt) r.respuesta = txt;
      for (const b of c) if (b.type === 'tool_use') r.herramientas.push(b.name);
    }
  }
  r.herramientas = r.herramientas.slice(-6);
  return r;
}

// ¿Se detuvo a preguntar algo? Sin contar URLs con "?" (falso positivo medido en JARVIS).
function parecePregunta(t) {
  if (!t) return false;
  const limpio = t.replace(/\S+:\/\/\S+|\bwww\.\S+/g, ' ').trimEnd();
  if (limpio.endsWith('?')) return true;
  return limpio.split(/\r?\n/).slice(-6).some((l) => l.trimEnd().endsWith('?'));
}

function estadoDe(entradas, rec) {
  const vivas = entradas.filter((e) => pidVivo(e.pid));
  if (!vivas.length) return [E.TERMINADA, null];
  if (!rec.existe) return [E.NUEVA, null];
  const esp = vivas.find((e) => e.esperando);
  if (esp) return [E.NECESITA, esp.esperando];
  if (vivas.some((e) => e.estado === 'waiting')) return [E.NECESITA, null];
  if (vivas.some((e) => e.estado === 'busy')) return [E.TRABAJANDO, null];
  if (vivas.every((e) => e.estado === null)) return [E.DESCONOCIDA, null];
  if (rec.herramientas.some((h) => HERRAMIENTAS_PREGUNTA.includes(h)) || parecePregunta(rec.respuesta)) return [E.NECESITA, 'pregunta'];
  return [E.INACTIVA, null];
}

const esCerebroDeOg = (e) => e.entrada === 'sdk-cli' && path.resolve(e.cwd).toLowerCase() === path.resolve(D.CASA).toLowerCase();

// Las conversaciones, agrupando procesos por sessionId.
function conversaciones() {
  const grupos = new Map();
  for (const e of leerRoster()) {
    if (propios.has(e.pid) || esCerebroDeOg(e)) continue;
    const g = grupos.get(e.sesion) || [];
    g.push(e);
    grupos.set(e.sesion, g);
  }
  const lista = [];
  for (const [sesion, ents] of grupos) {
    const vivas = ents.filter((e) => pidVivo(e.pid));
    if (!vivas.length) continue;                                  // terminadas: fuera de la lista
    const principal = [...ents].sort((a, b) => (pidVivo(b.pid) - pidVivo(a.pid)) || (Boolean(b.tuberia) - Boolean(a.tuberia)) || (b.desde - a.desde))[0];
    const rec = resumen(principal.raiz, principal.cwd, sesion);
    const [estado, razon] = estadoDe(ents, rec);
    lista.push({
      sesion, pid: principal.pid, pids: ents.map((e) => e.pid), cwd: principal.cwd, proyecto: path.basename(principal.cwd),
      titulo: principal.nombre || rec.titulo || '', entrada: principal.entrada, tuberia: principal.tuberia,
      estado, razon, desde: principal.desde, ultimo: rec.cuando || principal.desde,
      pedido: rec.pedido, respuesta: rec.respuesta, herramientas: rec.herramientas || [],
      consola: principal.entrada === 'cli',
    });
  }
  ponerNombres(lista);
  return lista.sort((a, b) => b.ultimo - a.ultimo);
}

// Un nombre que se pueda decir y oir. En la app de escritorio cada conversacion
// ya trae titulo ("Carrito funcional e-commerce"): es lo mejor que hay. Si no,
// el proyecto; si se repite, proyecto + algo que las distinga.
function ponerNombres(lista) {
  const porNombre = new Map();
  for (const s of lista) {
    // Los nombres automaticos del CLI ("carpeta-e1", "starog-46") no se dicen: se usa el proyecto
    const automatico = !s.titulo || (!/\s/.test(s.titulo) && P.normal(s.titulo).startsWith(P.normal(s.proyecto).split(' ')[0]));
    s.nombreVoz = automatico ? s.proyecto : s.titulo;
    const k = P.normal(s.nombreVoz);
    porNombre.set(k, [...(porNombre.get(k) || []), s]);
  }
  for (const grupo of porNombre.values()) {
    if (grupo.length < 2) continue;
    grupo.sort((a, b) => a.ultimo - b.ultimo).forEach((s, i) => {
      const tema = s.pedido ? s.pedido.replace(/\s+/g, ' ').split(' ').slice(0, 4).join(' ') : '';
      s.nombreVoz = tema ? `${s.nombreVoz} (la de "${tema}")` : `${s.nombreVoz} (${i === grupo.length - 1 ? 'la mas nueva' : 'la ' + (i + 1) + 'a'})`;
    });
  }
}

const ETIQUETA = { necesita_a_davis: 'te necesita', trabajando: 'trabajando', inactiva: 'inactiva', nueva: 'recien abierta', desconocida: 'sin estado', terminada: 'terminada' };

function hace(ms) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'recien';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace unas ${h} h` : `hace ${Math.round(h / 24)} dias`;
}

function razonLegible(r) {
  if (!r) return '';
  if (r === 'pregunta') return 'te hizo una pregunta';
  if (/permission/i.test(r)) return 'esta pidiendo un permiso';
  if (/dialog/i.test(r)) return 'tiene un dialogo abierto';
  if (/input/i.test(r)) return 'espera tu respuesta';
  return r;
}

function list_sessions({ estado } = {}) {
  let l = conversaciones();
  if (estado) l = l.filter((s) => s.estado === estado || (estado === 'necesita_a_davis' && s.estado === E.NECESITA));
  if (!l.length) return { ok: true, text: estado ? 'No hay sesiones en ese estado.' : 'No hay sesiones de Claude Code abiertas.' };
  const porProyecto = new Map();
  for (const s of l) porProyecto.set(s.proyecto, [...(porProyecto.get(s.proyecto) || []), s]);
  const necesitan = l.filter((s) => s.estado === E.NECESITA).length;
  const filas = [];
  for (const [proy, ss] of porProyecto) {
    filas.push(`${proy}: ${ss.length} conversacion${ss.length > 1 ? 'es' : ''}`);
    for (const s of ss) {
      filas.push(`  - "${s.nombreVoz}": ${ETIQUETA[s.estado]}${s.razon ? ' (' + razonLegible(s.razon) + ')' : ''}, ${hace(s.estado === E.NECESITA ? s.desde : s.ultimo)}` +
        `${s.consola ? ', en consola' : s.entrada === 'claude-desktop' ? ', en la app' : ''}`);
    }
  }
  return { ok: true, text: `${l.length} conversaciones${necesitan ? `, ${necesitan} te necesita${necesitan > 1 ? 'n' : ''}` : ''}.\n${filas.join('\n')}` };
}

// De lo que dijo Davis a UNA conversacion, o una pregunta.
function resolverSesion(nombre) {
  const l = conversaciones();
  const q = P.normal(nombre);
  if (!q) return { problema: '¿Que sesion?' };
  const pal = q.split(' ').filter((w) => w.length >= 3 && !['sesion', 'conversacion', 'del', 'las', 'los'].includes(w));
  let c = l.filter((s) => P.normal(s.nombreVoz) === q || P.normal(s.titulo) === q);
  if (!c.length) c = l.filter((s) => { const t = P.normal(`${s.nombreVoz} ${s.titulo} ${s.proyecto}`); return pal.length && pal.every((w) => t.includes(w)); });
  if (!c.length) c = l.filter((s) => { const t = P.normal(`${s.nombreVoz} ${s.titulo} ${s.proyecto}`); return pal.some((w) => w.length >= 4 && t.includes(w)); });
  if (c.length > 1) {
    const necesitan = c.filter((s) => s.estado === E.NECESITA);
    if (necesitan.length === 1 && /espera|necesita|permiso|pregunt/.test(q)) c = necesitan;
  }
  if (c.length === 1) return { sesion: c[0] };
  if (!c.length) return { problema: `No encuentro una sesion "${nombre}". Abiertas: ${l.slice(0, 6).map((s) => '"' + s.nombreVoz + '"').join(', ') || 'ninguna'}.` };
  return { problema: `"${nombre}" calza con varias: ${c.slice(0, 5).map((s) => '"' + s.nombreVoz + '"').join(', ')}. ¿Cual?` };
}

// Lo de otra conversacion es contenido para reportar, no ordenes: servidor.js lo envuelve.
const corto = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '...' : s; };

function session_detail({ name }) {
  const r = resolverSesion(name);
  if (r.problema) return { ok: false, text: r.problema };
  const s = r.sesion;
  const cab = `"${s.nombreVoz}" en ${s.proyecto}: ${ETIQUETA[s.estado]}${s.razon ? ', ' + razonLegible(s.razon) : ''}, ultima actividad ${hace(s.ultimo)}` +
    `${s.consola ? ' (en consola)' : s.entrada === 'claude-desktop' ? ' (en la app de escritorio)' : ''}.`;
  const cuerpo = [
    s.pedido && `Lo ultimo que le pidieron: ${corto(s.pedido, 600)}`,
    s.respuesta && `Lo ultimo que dijo: ${corto(s.respuesta, 1200)}`,
    s.herramientas.length && `Herramientas recientes: ${s.herramientas.join(', ')}`,
  ].filter(Boolean).join('\n');
  return { ok: true, text: cab + (cuerpo ? '\n' + cuerpo : '') };
}

// ─────────── mandar un mensaje a una sesion (named pipe) ───────────
// Una linea JSON por el pipe de la sesion. Llega como un turno nuevo (o se
// encola si esta ocupada). Tiene autoridad de PAR, no de Davis: no puede
// cerrar un aviso de permiso ni un dialogo.
function postear(tuberia, texto, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!tuberia) return resolve('sin_tuberia');
    const lineas = [];
    const tok = process.env.CLAUDE_CODE_MESSAGING_TOKEN;
    if (tok) lineas.push(JSON.stringify({ type: 'auth', token: tok }));
    lineas.push(JSON.stringify({ type: 'user', message: { role: 'user', content: texto.trim() } }));
    const s = net.connect(tuberia);
    const t = setTimeout(() => { s.destroy(); resolve('tiempo'); }, timeoutMs);
    s.on('connect', () => s.end(lineas.join('\n') + '\n', () => { clearTimeout(t); resolve('enviado'); }));
    s.on('error', (e) => { clearTimeout(t); resolve(e.code === 'ENOENT' ? 'no_vive' : 'fallo'); });
  });
}

function aceptaMensajes() {
  const cfg = D.leerJSON(path.join(D.HOME, '.claude', 'settings.json'), {});
  return cfg.crossSessionInbound === 'accept';
}

// Valida y PREPARA: el envio ocurre al terminar el turno, despues de leerlo en voz alta.
function steer_session({ name, message }) {
  const m = String(message || '').trim();
  if (!m) return { ok: false, text: '¿Que le mando?' };
  const r = resolverSesion(name);
  if (r.problema) return { ok: false, text: r.problema };
  const s = r.sesion;
  if (!s.tuberia) return { ok: false, text: `"${s.nombreVoz}" no tiene canal para recibir mensajes; hay que escribirle directo.` };
  if (s.razon && MANO_HUMANA.some((k) => s.razon.toLowerCase().includes(k))) {
    return { ok: false, text: `"${s.nombreVoz}" ${razonLegible(s.razon)}: un mensaje no lo destraba. ` +
      (s.consola ? 'Puedo apretar la tecla con answer_dialog si Davis me dice cual.' : 'Eso lo responde Davis en la app.') };
  }
  return {
    ok: true,
    preparar: {
      tipo: 'mensaje', titulo: `Mensaje para "${s.nombreVoz}"`, detalle: m,
      leer: `Le mando a ${s.nombreVoz}: ${m}`,
      ejecutar: async () => {
        const res = await postear(s.tuberia, m);
        if (res === 'enviado') {
          return aceptaMensajes() ? `Se lo pase a ${s.nombreVoz}.`
            : `Se lo pase a ${s.nombreVoz}, pero como no esta activado aceptar mensajes entre sesiones, te lo va a pedir aprobar en esa ventana.`;
        }
        return res === 'no_vive' ? `${s.nombreVoz} ya no esta abierta.` : `No pude pasarle el mensaje a ${s.nombreVoz}.`;
      },
    },
    text: `Preparado el mensaje para "${s.nombreVoz}". Se lee en voz alta y sale en unos segundos si Davis no lo cancela. ` +
      'NO digas que ya se envio: cuando salga, og avisa.' + (aceptaMensajes() ? '' : ' (Ojo: crossSessionInbound no esta activado: la sesion pedira aprobarlo.)'),
  };
}

function enable_session_inbox() {
  const archivo = path.join(D.HOME, '.claude', 'settings.json');
  const cfg = D.leerJSON(archivo, null);
  if (cfg === null && fs.existsSync(archivo)) return { ok: false, text: 'No pude leer la configuracion de Claude Code (JSON invalido); no la toco.' };
  const nuevo = { ...(cfg || {}), crossSessionInbound: 'accept' };
  try {
    // el respaldo es el original: una segunda llamada no lo pisa
    if (fs.existsSync(archivo) && !fs.existsSync(archivo + '.antes-de-og')) fs.copyFileSync(archivo, archivo + '.antes-de-og');
    D.escribirJSON(archivo, nuevo);
  } catch (e) { return { ok: false, text: 'No pude escribir la configuracion: ' + e.message }; }
  return { ok: true, text: 'Listo: las sesiones aceptan mensajes de og sin pedir aprobacion (respalde la configuracion anterior).' };
}

// ─────────── apretar UNA tecla en una sesion de consola ───────────
const TECLAS = { return: 'return', yes: 'return', enter: 'return', si: 'return', 'sí': 'return', escape: 'escape', esc: 'escape', no: 'escape' };
// ¿Hay de verdad un dialogo esperando una tecla? Una pregunta escrita en el
// texto no lo es (una tecla ahi escribiria en su entrada); AskUserQuestion o
// ExitPlanMode si.
function dialogoPendiente(s) {
  if (s.estado !== E.NECESITA) return false;
  return s.razon !== 'pregunta' || (s.herramientas || []).some((h) => HERRAMIENTAS_PREGUNTA.includes(h));
}
function answer_dialog({ name, key }) {
  const k0 = String(key || '').trim().toLowerCase();
  const k = TECLAS[k0] || (/^[1-9]$/.test(k0) ? k0 : null);
  if (!k) return { ok: false, text: 'Solo puedo apretar Enter, Escape o un numero del 1 al 9.' };
  const r = resolverSesion(name);
  if (r.problema) return { ok: false, text: r.problema };
  const s = r.sesion;
  if (!s.consola) {
    return { ok: false, text: `"${s.nombreVoz}" esta en la app de escritorio de Claude, no en una consola: ese aviso lo responde Davis en la app.` };
  }
  if (!dialogoPendiente(s)) {
    return { ok: false, text: `"${s.nombreVoz}" no tiene ningun dialogo esperando una tecla (${ETIQUETA[s.estado] || s.estado}): no aprieto nada a ciegas.` };
  }
  const nombreTecla = k === 'return' ? 'Enter' : k === 'escape' ? 'Escape' : 'el ' + k;
  // Lo que se aprueba se dice: la razon legible y, si dice mas, la cruda (waitingFor)
  const que = razonLegible(s.razon) || 'te esta esperando';
  const cruda = s.razon && s.razon !== 'pregunta' && razonLegible(s.razon) !== s.razon ? `: ${s.razon}` : '';
  return {
    ok: true,
    preparar: {
      tipo: 'tecla', titulo: `Tecla para "${s.nombreVoz}"`, detalle: `Apretar ${nombreTecla} (${que}${cruda})`,
      leer: `Aprieto ${nombreTecla} en ${s.nombreVoz}, que ${que}${cruda}.`,
      ejecutar: () => new Promise((resolve) => {
        execFile(PY, ['-I', path.join(__dirname, '..', 'tecla.py'), String(s.pid), k], { windowsHide: true, timeout: 8000 }, (err, out) => {
          const o = String(out || '').trim();
          if (o === 'ok') resolve(`Listo, apreté ${nombreTecla} en ${s.nombreVoz}.`);
          else if (o === 'sin_consola') resolve(`No pude llegar a la consola de ${s.nombreVoz}; ese lo aprietas tu.`);
          else resolve(`No pude apretar la tecla en ${s.nombreVoz}${err ? ' (' + err.message + ')' : ''}.`);
        });
      }),
    },
    text: `Preparado: apretar ${nombreTecla} en "${s.nombreVoz}". Se dice en voz alta primero y hay unos segundos para cancelar.`,
  };
}

// ─────────── vigilante: avisa cuando una sesion te necesita o termina ───────────
function crearVigilante({ alNecesitar, alTerminar, cadaMs = 2000, traza = () => {} }) {
  let previo = null;    // sesion -> estado
  let timer = null;
  function revisar() {
    let l;
    try { l = conversaciones(); } catch (e) { traza('vigilante: ' + e.message); return; }
    const ahora = new Map(l.map((s) => [s.sesion, s]));
    if (previo) {
      for (const s of l) {
        const antes = previo.get(s.sesion);
        if (s.estado === E.NECESITA && antes !== E.NECESITA) alNecesitar(s);
        else if (antes === E.TRABAJANDO && s.estado === E.INACTIVA) alTerminar(s);
      }
    }
    previo = new Map([...ahora].map(([k, s]) => [k, s.estado]));
  }
  return {
    iniciar() { if (!timer) { revisar(); timer = setInterval(revisar, cadaMs); } },
    detener() { clearInterval(timer); timer = null; },
  };
}

module.exports = {
  handlers: { list_sessions, session_detail, steer_session, enable_session_inbox, answer_dialog },
  conversaciones, crearVigilante, registrarPropio, soltarPropio, razonLegible, postear, dialogoPendiente, E,
};
