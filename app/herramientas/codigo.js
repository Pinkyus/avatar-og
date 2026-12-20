// Leer un repositorio, barato. Como repo_read.py de JARVIS: primitivas sin
// modelo ni red, que el cerebro compone. Para responder sobre codigo nunca se
// lanza una corrida: esto contesta en milisegundos.
//
// Dos reglas en todo el archivo:
//  1. Con limites: profundidad, cantidad de archivos, bytes y tiempo. Una
//     respuesta recortada a tiempo vale mas que una completa que congela la voz.
//  2. Nada sensible, nunca: .env, claves, credenciales, tokens. Estar "dentro
//     del proyecto" es el piso, no el techo.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const P = require('./proyectos');

const IGNORAR_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', 'env', '__pycache__', 'dist', 'build', '.next',
  '.cache', '.pytest_cache', '.mypy_cache', 'target', 'bin', 'obj', '.idea', '.vscode', 'coverage', '.tox', 'site-packages']);
const SENSIBLE = [
  /(^|[\\/])\.env(\..*)?$/i, /\.(pem|key|p12|pfx|keystore|jks|kdbx)$/i, /(^|[\\/])id_(rsa|dsa|ecdsa|ed25519)/i,
  /credential/i, /secret/i, /(^|[\\/])\.credentials\.json$/i, /token/i, /(^|[\\/])\.npmrc$/i, /(^|[\\/])\.netrc$/i,
  /(^|[\\/])\.git-credentials$/i, /(^|[\\/])config\.json$/i,
  /(^|[\\/])\.og[\\/]/i, /conexiones\.json$/i, /mcp-.*\.json$/i, /(^|[\\/])\.git[\\/]config$/i, /hosts\.yml$/i,
  /(^|[\\/])\.ssh[\\/]/i, /\.claude\.json$/i, /(^|[\\/])\.claude[\\/]/i,
  /\.aprobacion\.json$/i, /aprobaciones\.clave/i,
];
const BINARIO = /\.(png|jpe?g|gif|webp|ico|pdf|docx?|xlsx?|pptx?|zip|7z|rar|exe|dll|so|pyc|mp3|wav|mp4|woff2?|ttf|db|sqlite)$/i;
// Windows abre ".env ", ".env." y ".env::$DATA" como .env: se compara el nombre
// sin flujos alternos (":...") ni espacios o puntos finales en cada tramo.
const limpiarNombre = (rel) => String(rel).split(/[\\/]/).map((s) => s.replace(/:.*$/, '').replace(/[ .]+$/, '')).join('/');
const esSensible = (rel) => SENSIBLE.some((re) => re.test(rel) || re.test(limpiarNombre(rel)));

const LENGUAJES = { '.py': 'Python', '.js': 'JavaScript', '.ts': 'TypeScript', '.tsx': 'TypeScript', '.jsx': 'JavaScript',
  '.html': 'HTML', '.css': 'CSS', '.java': 'Java', '.cs': 'C#', '.cpp': 'C++', '.c': 'C', '.go': 'Go', '.rs': 'Rust',
  '.php': 'PHP', '.rb': 'Ruby', '.ps1': 'PowerShell', '.sql': 'SQL', '.md': 'Markdown', '.json': 'JSON', '.kt': 'Kotlin',
  '.dart': 'Dart', '.lua': 'Lua' };

// Recorre el proyecto con limites. Devuelve [{rel, tam}] y si se corto.
function recorrer(raiz, { maxArchivos = 4000, maxProf = 8, plazoMs = 1500 } = {}) {
  const fin = Date.now() + plazoMs;
  const out = [];
  let cortado = false;
  const cola = [[raiz, 0]];
  while (cola.length) {
    if (Date.now() > fin || out.length >= maxArchivos) { cortado = true; break; }
    const [dir, prof] = cola.shift();
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const abs = path.join(dir, e.name);
      const rel = path.relative(raiz, abs);
      if (e.isDirectory()) {
        if (!IGNORAR_DIRS.has(e.name) && !e.name.startsWith('.') && prof < maxProf) cola.push([abs, prof + 1]);
      } else if (e.isFile()) {
        let tam = 0;
        try { tam = fs.statSync(abs).size; } catch {}
        out.push({ rel, tam });
      }
    }
  }
  return { archivos: out, cortado };
}

function proyectoO(args) {
  const r = P.resolver(args.project);
  return r.problema ? { error: { ok: false, text: r.problema } } : { p: r.proyecto };
}

function repo_overview(args) {
  const { p, error } = proyectoO(args);
  if (error) return error;
  const { archivos, cortado } = recorrer(p.ruta);
  const cuenta = {};
  for (const a of archivos) {
    const l = LENGUAJES[path.extname(a.rel).toLowerCase()];
    if (l) cuenta[l] = (cuenta[l] || 0) + 1;
  }
  const lenguajes = Object.entries(cuenta).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, n]) => `${l} (${n})`).join(', ');
  const carpetas = [...new Set(archivos.map((a) => a.rel.split(path.sep)[0]).filter((x, _, arr) => x))]
    .filter((x) => archivos.some((a) => a.rel.startsWith(x + path.sep))).slice(0, 15);
  const raiz = archivos.filter((a) => !a.rel.includes(path.sep)).map((a) => a.rel).filter((r) => !esSensible(r)).slice(0, 25);
  let readme = '';
  const r = archivos.find((a) => /^readme(\.md|\.txt)?$/i.test(a.rel));
  if (r) { try { readme = fs.readFileSync(path.join(p.ruta, r.rel), 'utf8').slice(0, 2500); } catch {} }
  let git = '';
  try { if (fs.existsSync(path.join(p.ruta, '.git'))) git = 'Es un repositorio git.'; } catch {}
  const partes = [
    `Proyecto ${p.nombre} (${p.ruta}). ${archivos.length}${cortado ? '+' : ''} archivos. ${git}`,
    lenguajes && `Lenguajes: ${lenguajes}.`,
    carpetas.length && `Carpetas: ${carpetas.join(', ')}.`,
    raiz.length && `En la raiz: ${raiz.join(', ')}.`,
    readme && `README:\n${readme}`,
  ].filter(Boolean);
  return { ok: true, text: partes.join('\n') };
}

function search_repo(args) {
  const { p, error } = proyectoO(args);
  if (error) return error;
  const q = String(args.query || '');
  if (!q.trim()) return { ok: false, text: '¿Que texto busco?' };
  const ql = q.toLowerCase();
  const { archivos, cortado } = recorrer(p.ruta, { plazoMs: 1200 });
  const fin = Date.now() + 1800;
  const hits = [];
  let presupuesto = 40 * 1024 * 1024;
  for (const a of archivos) {
    if (Date.now() > fin || hits.length >= 40) break;
    if (BINARIO.test(a.rel) || esSensible(a.rel) || a.tam > 1024 * 1024) continue;
    presupuesto -= a.tam;
    if (presupuesto < 0) break;
    let texto;
    try { texto = fs.readFileSync(path.join(p.ruta, a.rel), 'utf8'); } catch { continue; }
    if (!texto.toLowerCase().includes(ql)) continue;
    texto.split(/\r?\n/).forEach((l, i) => {
      if (hits.length < 40 && l.toLowerCase().includes(ql)) hits.push(`${a.rel}:${i + 1}: ${l.trim().slice(0, 160)}`);
    });
  }
  if (!hits.length) return { ok: true, text: `No aparece "${q}" en ${p.nombre}${cortado ? ' (revise solo parte: es grande)' : ''}.` };
  return { ok: true, text: `"${q}" en ${p.nombre}:\n${hits.join('\n')}${hits.length >= 40 ? '\n(hay mas)' : ''}` };
}

function read_file(args) {
  const { p, error } = proyectoO(args);
  if (error) return error;
  const rel = String(args.path || '').trim();
  if (!rel) return { ok: false, text: '¿Que archivo?' };
  if (!P.dentroDe(p.ruta, rel)) return { ok: false, text: 'Ese archivo esta fuera del proyecto: no lo leo.' };
  const abs = path.resolve(p.ruta, rel);
  // Con la ruta real: un nombre corto 8.3 (ENV~1) se expande a .env antes de revisarlo
  const relReal = path.relative(P.real(p.ruta), P.real(abs));
  if (esSensible(relReal)) return { ok: false, text: 'Ese archivo puede tener claves o credenciales: no lo leo.' };
  if (BINARIO.test(relReal)) return { ok: false, text: 'Es un archivo binario; no lo puedo leer como texto.' };
  let texto;
  try { texto = fs.readFileSync(abs, 'utf8'); } catch { return { ok: false, text: `No existe ${relReal} en ${p.nombre}.` }; }
  const lineas = texto.split(/\r?\n/);
  let desde = 0;
  const around = String(args.around || '').trim();
  if (around) {
    const n = parseInt(around, 10);
    if (!isNaN(n) && String(n) === around) desde = Math.max(0, n - 40);
    else {
      const i = lineas.findIndex((l) => l.toLowerCase().includes(around.toLowerCase()));
      if (i >= 0) desde = Math.max(0, i - 40);
    }
  }
  const trozo = lineas.slice(desde, desde + 160).map((l, i) => `${desde + i + 1}: ${l}`).join('\n');
  const total = lineas.length;
  return { ok: true, text: `${relReal} (${total} lineas, mostrando ${desde + 1}-${Math.min(total, desde + 160)}):\n${trozo}` };
}

const VSCODE = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe');
function open_in_editor(args) {
  const { p, error } = proyectoO(args);
  if (error) return error;
  const objetivos = [p.ruta];
  if (args.path) {
    if (!P.dentroDe(p.ruta, args.path)) return { ok: false, text: 'Ese archivo esta fuera del proyecto.' };
    objetivos.push(path.resolve(p.ruta, args.path));
  }
  if (!fs.existsSync(VSCODE)) return { ok: false, text: 'No encuentro VS Code instalado.' };
  // Argumentos en lista, sin shell: nada de lo dictado se interpreta como comando
  const h = spawn(VSCODE, objetivos, { detached: true, stdio: 'ignore', windowsHide: false });
  h.unref();
  return { ok: true, text: `Abri ${args.path ? path.basename(args.path) + ' de ' : ''}${p.nombre} en VS Code.` };
}

module.exports = {
  handlers: { repo_overview, search_repo, read_file, open_in_editor },
  esSensible,
};
