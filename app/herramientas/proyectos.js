// Proyectos: de "el taller" o "PoryectoLepra" a una carpeta real.
//
// Se conocen por tres fuentes, sin inventar ninguna: las carpetas donde hubo
// sesiones de Claude Code (el "cwd" escrito en sus transcripts y en el roster),
// las que og creo en og-proyectos, y las de sus corridas. Un nombre que calza
// con varias es una PREGUNTA, nunca una eleccion (regla de JARVIS: "never pick").
const fs = require('fs');
const path = require('path');
const D = require('../datos');

// Normaliza para comparar lo que se dicta: sin tildes, minusculas, sin signos.
const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const PALABRAS_VACIAS = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'proyecto', 'carpeta', 'repo', 'mi', 'en', 'que', 'una', 'un']);

let cache = { cuando: 0, lista: [] };

// Carpetas que no son proyectos de Davis: temporales, las de trabajo interno
// de la app de Claude (Claude-Data\scratch-...) y la casa del cerebro de og.
const local = (process.env.LOCALAPPDATA || path.join(D.HOME, 'AppData', 'Local')).toLowerCase();
function noEsProyecto(ruta) {
  const r = path.resolve(ruta).toLowerCase();
  return r.startsWith(path.join(local, 'temp')) || r.startsWith(path.join(local, 'claude-data')) ||
    r.startsWith(path.resolve(D.DATOS).toLowerCase()) || r.startsWith(path.join(local, 'packages'));
}

// Proyectos que og toco por su ruta (una spec, un build en una carpeta suelta):
// se recuerdan para que aparezcan en el tablero y se puedan nombrar despues.
const REGISTRO = path.join(D.DATOS, 'proyectos-conocidos.json');
function recordar(ruta) {
  const l = D.leerJSON(REGISTRO, []);
  const r = path.resolve(ruta);
  if (!l.some((x) => x.toLowerCase() === r.toLowerCase())) {
    l.push(r);
    try { D.escribirJSON(REGISTRO, l.slice(-200)); } catch {}
    cache.cuando = 0;
  }
}

// Lee el "cwd" de la primera linea util de un transcript (.jsonl) sin cargarlo entero.
function cwdDeTranscript(archivo) {
  try {
    const fd = fs.openSync(archivo, 'r');
    const buf = Buffer.alloc(16384);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    for (const l of buf.toString('utf8', 0, n).split('\n')) {
      const m = l.match(/"cwd":"((?:[^"\\]|\\.)*)"/);
      if (m) return JSON.parse('"' + m[1] + '"');
    }
  } catch {}
  return null;
}

function descubrir() {
  const carpetas = new Map();   // ruta normalizada -> {nombre, ruta, fuentes:Set, ultimo}
  const agregar = (ruta, fuente, cuando = 0) => {
    if (!ruta) return;
    let r;
    try { r = path.resolve(ruta); } catch { return; }
    if (r === path.resolve(D.HOME) || r === path.parse(r).root) return;   // el home no es un proyecto
    if (fuente !== 'og' && noEsProyecto(r)) return;
    if (require('./critico').dentroDeRaiz(r)) return;   // la carpeta del critico no es un proyecto
    const k = r.toLowerCase();
    const p = carpetas.get(k) || { nombre: path.basename(r), ruta: r, fuentes: new Set(), ultimo: 0 };
    p.fuentes.add(fuente);
    p.ultimo = Math.max(p.ultimo, cuando);
    carpetas.set(k, p);
  };
  // 1) transcripts de Claude Code
  for (const raiz of D.CLAUDE_RAICES) {
    const proj = path.join(raiz, 'projects');
    let dirs = [];
    try { dirs = fs.readdirSync(proj, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const d of dirs) {
      let archivos = [];
      try {
        archivos = fs.readdirSync(path.join(proj, d.name)).filter((f) => f.endsWith('.jsonl'))
          .map((f) => { const ruta = path.join(proj, d.name, f); return { ruta, t: fs.statSync(ruta).mtimeMs }; })
          .sort((a, b) => b.t - a.t);
      } catch { continue; }
      if (!archivos.length) continue;
      const cwd = cwdDeTranscript(archivos[0].ruta);
      if (cwd && path.resolve(cwd).toLowerCase() !== path.resolve(D.CASA).toLowerCase()) agregar(cwd, 'sesiones', archivos[0].t);
    }
  }
  // 2) los que creo og
  try {
    for (const d of fs.readdirSync(D.PROYECTOS, { withFileTypes: true })) {
      if (d.isDirectory()) agregar(path.join(D.PROYECTOS, d.name), 'og', fs.statSync(path.join(D.PROYECTOS, d.name)).mtimeMs);
    }
  } catch {}
  // 2b) los que og toco por su ruta
  for (const r of D.leerJSON(REGISTRO, [])) {
    try { agregar(r, 'og', fs.statSync(r).mtimeMs); } catch {}
  }
  // 3) los de corridas
  try {
    for (const id of fs.readdirSync(D.CORRIDAS)) {
      const e = D.leerJSON(path.join(D.CORRIDAS, id, 'estado.json'), null);
      if (e && e.ruta) agregar(e.ruta, 'corridas', Date.parse(e.creada) || 0);
    }
  } catch {}
  return [...carpetas.values()]
    .map((p) => ({ ...p, fuentes: [...p.fuentes], existe: fs.existsSync(p.ruta) }))
    .sort((a, b) => b.ultimo - a.ultimo);
}

function listar({ fresco = false } = {}) {
  if (fresco || Date.now() - cache.cuando > 15000) cache = { cuando: Date.now(), lista: descubrir() };
  return cache.lista;
}

// Devuelve { proyecto } o { problema: 'frase para decir' }.
function resolver(referencia) {
  const ref = String(referencia || '').trim();
  if (!ref) return { problema: '¿En que proyecto?' };
  // Una ruta absoluta que existe se acepta tal cual, salvo carpetas que no son proyectos
  if (path.isAbsolute(ref) && fs.existsSync(ref) && fs.statSync(ref).isDirectory()) {
    if (carpetaPrivada(ref)) return { problema: 'Esa carpeta no es un proyecto: no la toco.' };
    if (!require('./critico').dentroDeRaiz(ref)) recordar(ref);   // la carpeta del critico no es un proyecto del tablero
    return { proyecto: { nombre: path.basename(ref), ruta: path.resolve(ref) } };
  }
  const lista = listar().filter((p) => p.existe);
  const r = normal(ref);
  const palabras = r.split(' ').filter((w) => w && !PALABRAS_VACIAS.has(w));
  // exacto por nombre de carpeta
  let c = lista.filter((p) => normal(p.nombre) === r || normal(p.nombre).replace(/ /g, '') === r.replace(/ /g, ''));
  // si no, por palabras: todas las palabras dichas aparecen en la ruta
  if (!c.length && palabras.length) {
    c = lista.filter((p) => { const n = normal(p.ruta); return palabras.every((w) => n.includes(w)); });
  }
  // si no, alguna palabra larga calza con el nombre (errores de dictado tipicos)
  if (!c.length && palabras.length) {
    c = lista.filter((p) => palabras.some((w) => w.length >= 4 && normal(p.nombre).includes(w)));
  }
  if (c.length === 1) return { proyecto: c[0] };
  if (!c.length) {
    const ejemplos = lista.slice(0, 6).map((p) => p.nombre).join(', ');
    return { problema: `No encuentro un proyecto que se llame "${ref}". Los que conozco: ${ejemplos}.` };
  }
  // Varios: si todos son la misma carpeta con distinto padre, se nombran con el padre
  const nombres = c.slice(0, 6).map((p) => `${p.nombre} (en ${path.basename(path.dirname(p.ruta))})`).join(', ');
  return { problema: `"${ref}" calza con varios: ${nombres}. ¿Cual?` };
}

// Nombre de carpeta seguro a partir de algo dictado: solo letras, numeros, espacio, - y _.
function nombreSeguro(nombre) {
  const n = String(nombre || '').trim();
  if (!n || n.length > 60) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(n)) return null;
  return n.replace(/\s+/g, '-');
}

// La ruta real: sigue junctions y symlinks. Si no existe, la del ancestro que si existe + el resto.
function real(p) {
  let x = p, resto = '';
  for (;;) {
    try { return path.join(fs.realpathSync.native(x), resto); } catch {}
    const padre = path.dirname(x);
    if (padre === x) return p;
    resto = path.join(path.basename(x), resto);
    x = padre;
  }
}
const contiene = (r, p) => {
  r = r.toLowerCase(); p = p.toLowerCase();
  return p === r || p.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
};

// ¿`ruta` esta DENTRO de `raiz`? Resolviendo ambas (.., mayusculas, rutas absolutas)
// y tambien sus rutas reales: una junction que sale del proyecto no cuenta como dentro.
function dentroDe(raiz, ruta) {
  const r = path.resolve(raiz);
  const p = path.resolve(raiz, ruta);
  return contiene(r, p) && contiene(real(r), real(p));
}

// Carpetas que nunca se aceptan como proyecto por ruta: el home, la raiz de una
// unidad, AppData, carpetas con punto del home (.og, .ssh, .claude, .config) y lo
// que noEsProyecto descarta. La carpeta de proyectos de og siempre vale.
// Se mira la ruta escrita Y la real: una junction (o un nombre corto 8.3) hacia .claude no pasa.
function carpetaPrivada(ruta) {
  return privada(path.resolve(ruta)) || privada(real(path.resolve(ruta)));
}
function privada(r) {
  if (contiene(path.resolve(D.PROYECTOS), r) || contiene(real(path.resolve(D.PROYECTOS)), r)) return false;
  const home = path.resolve(D.HOME);
  if (r.toLowerCase() === home.toLowerCase() || r === path.parse(r).root || noEsProyecto(r)) return true;
  const appdata = [process.env.LOCALAPPDATA, process.env.APPDATA, path.join(home, 'AppData')].filter(Boolean);
  if (appdata.some((a) => contiene(path.resolve(a), r))) return true;
  return contiene(home, r) && path.relative(home, r).split(path.sep).some((s) => s.startsWith('.'));
}

module.exports = { listar, resolver, nombreSeguro, dentroDe, normal, recordar, noEsProyecto, carpetaPrivada, real };
