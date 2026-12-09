// Web: leer y mirar paginas, abrir cosas en el navegador, preguntar por repos.
// JARVIS usa Playwright; og ya trae un navegador (Electron), asi que la pagina
// se abre en una ventana OCULTA con una sesion aparte: sin las cookies de
// Davis, sin Node, sin preload y sin descargas. Asi funcionan tambien las
// paginas armadas con JavaScript.
const { BrowserWindow, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const P = require('./proyectos');
const { crearProxy, destinoPublico } = require('./red');

const MAX_TEXTO = 8000;

function urlValida(u) {
  try {
    const x = new URL(String(u || '').trim());
    return (x.protocol === 'http:' || x.protocol === 'https:') ? x.toString() : null;
  } catch { return null; }
}

// Todo lo que pide la pagina (y cada redireccion) sale por el proxy de red.js:
// nada llega a localhost ni a la red local. "<-loopback>" quita la excepcion que
// Chromium hace sola para localhost, asi eso tambien pasa por el proxy.
let sesionWeb = null;
function sesion() {
  if (sesionWeb) return sesionWeb;
  sesionWeb = (async () => {
    const puerto = await crearProxy().iniciar();
    const s = session.fromPartition('og-web');          // sin "persist:": nada queda guardado
    await s.setProxy({ proxyRules: `127.0.0.1:${puerto}`, proxyBypassRules: '<-loopback>' });
    s.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    s.on('will-download', (e) => e.preventDefault());
    return s;
  })();
  sesionWeb.catch(() => { sesionWeb = null; });
  return sesionWeb;
}

async function conPagina(url, fn, { ancho = 1280, alto = 900 } = {}) {
  // aviso claro; el proxy igual revisa todo lo demas (subrecursos, redirecciones)
  if (!(await destinoPublico(new URL(url).hostname))) throw new Error('esa direccion es de este PC o de la red local, y ahi no entro');
  const w = new BrowserWindow({
    show: false, width: ancho, height: alto,
    webPreferences: { session: await sesion(), sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true, offscreen: false },
  });
  w.webContents.setAudioMuted(true);
  w.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');   // WebRTC tampoco sale por fuera del proxy
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await Promise.race([
      w.loadURL(url, { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36' }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('la pagina tardo demasiado')), 15000)),
    ]).catch((e) => { if (!/ERR_ABORTED/.test(e.message)) throw e; });
    await new Promise((r) => setTimeout(r, 1200));     // deja que el JavaScript de la pagina pinte
    return await fn(w);
  } finally {
    if (!w.isDestroyed()) w.destroy();
  }
}

async function read_page({ url }) {
  const u = urlValida(url);
  if (!u) return { ok: false, text: 'Necesito una direccion http o https.' };
  try {
    const { titulo, texto } = await conPagina(u, async (w) => ({
      titulo: w.webContents.getTitle(),
      texto: await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""', true),
    }));
    const limpio = String(texto || '').replace(/\n{3,}/g, '\n\n').trim();
    return { ok: true, text: `${titulo}\n${u}\n\n${limpio.slice(0, MAX_TEXTO)}${limpio.length > MAX_TEXTO ? '\n(...sigue)' : ''}` };
  } catch (e) {
    return { ok: false, text: `No pude leer la pagina: ${e.message}.` };
  }
}

async function look_at_page({ url }) {
  const u = urlValida(url);
  if (!u) return { ok: false, text: 'Necesito una direccion http o https.' };
  try {
    const { titulo, png } = await conPagina(u, async (w) => {
      const img = await w.webContents.capturePage();
      const chica = img.getSize().width > 1280 ? img.resize({ width: 1280 }) : img;
      return { titulo: w.webContents.getTitle(), png: chica.toPNG() };
    });
    return { ok: true, text: `Captura de ${titulo} (${u}).`, image: { data: png.toString('base64'), mimeType: 'image/png' } };
  } catch (e) {
    return { ok: false, text: `No pude mirar la pagina: ${e.message}.` };
  }
}

async function open_in_browser({ target, project }) {
  const u = urlValida(target);
  // El navegador de Davis tiene sus sesiones: nada de su PC ni de su red local (router, servicios locales)
  // shortcut: se revisa el nombre una vez y el navegador de Davis vuelve a resolverlo y sigue redirecciones sin
  // pasar por el proxy (DNS rebinding o un 302 a la red local siguen posibles); subir a abrirlo via el proxy si importa.
  if (u && !(await destinoPublico(new URL(u).hostname))) return { ok: false, text: 'No abro direcciones de este PC ni de la red local: si es tuyo, abrelo tu.' };
  if (u) { await shell.openExternal(u); return { ok: true, text: 'Abierto en el navegador.' }; }
  // Un archivo: solo si esta dentro de un proyecto conocido
  const r = P.resolver(project || '');
  if (r.problema) return { ok: false, text: project ? r.problema : 'Para abrir un archivo dime de que proyecto es.' };
  if (!P.dentroDe(r.proyecto.ruta, target)) return { ok: false, text: 'Ese archivo esta fuera del proyecto.' };
  const abs = path.resolve(r.proyecto.ruta, target);
  if (!fs.existsSync(abs)) return { ok: false, text: `No existe ${target} en ${r.proyecto.nombre}.` };
  if (!/\.(html?|svg|pdf|png|jpe?g|gif|webp|txt|md)$/i.test(abs)) return { ok: false, text: 'Solo abro en el navegador paginas, imagenes, PDF o texto.' };
  await shell.openExternal('file:///' + abs.replace(/\\/g, '/'));
  return { ok: true, text: `Abri ${path.basename(abs)} en el navegador.` };
}

// GitHub por su API publica (no hay `gh` instalado). Sin token: 60 consultas
// por hora, de sobra para preguntas dichas en voz alta.
async function gh(ruta) {
  const r = await fetch('https://api.github.com' + ruta, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'og-asistente' },
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 404) return null;
  if (r.status === 403) throw new Error('GitHub me limito las consultas por ahora');
  if (!r.ok) throw new Error('GitHub respondio ' + r.status);
  return r.json();
}

async function github_repo({ name }) {
  const n = String(name || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '').replace(/\/$/, '');
  if (!n) return { ok: false, text: '¿Que repositorio?' };
  try {
    let repo = null;
    if (/^[\w.-]+\/[\w.-]+$/.test(n)) repo = await gh('/repos/' + n);
    if (!repo) {
      const palabras = n.replace(/\b(el|la|repo|repositorio|de|del|github)\b/gi, ' ').trim();
      const res = await gh('/search/repositories?per_page=5&q=' + encodeURIComponent(palabras));
      const items = (res && res.items) || [];
      if (!items.length) return { ok: true, text: `No encontre ningun repositorio "${n}" en GitHub.` };
      const exactos = items.filter((i) => i.name.toLowerCase() === palabras.toLowerCase().replace(/\s+/g, '-'));
      if (exactos.length === 1) repo = exactos[0];
      else if (items.length === 1) repo = items[0];
      else {
        const lista = (exactos.length ? exactos : items).slice(0, 5).map((i) => `${i.full_name} (${i.stargazers_count}★)`).join(', ');
        return { ok: true, text: `Calza con varios: ${lista}. ¿Cual?` };
      }
    }
    let readme = '';
    try {
      const rd = await gh(`/repos/${repo.full_name}/readme`);
      if (rd && rd.content) readme = Buffer.from(rd.content, 'base64').toString('utf8').slice(0, 3000);
    } catch {}
    const lic = repo.license ? (repo.license.spdx_id || repo.license.name) : 'sin licencia declarada';
    const texto = [
      `${repo.full_name}: ${repo.description || '(sin descripcion)'}`,
      `Licencia: ${lic}. ${repo.stargazers_count}★, ${repo.forks_count} forks. Lenguaje: ${repo.language || '?'}.`,
      `Ultimo cambio: ${String(repo.pushed_at || '').slice(0, 10)}. ${repo.archived ? 'ARCHIVADO.' : ''}`,
      readme && `README:\n${readme}`,
    ].filter(Boolean).join('\n');
    return { ok: true, text: texto };
  } catch (e) {
    return { ok: false, text: `No pude consultar GitHub: ${e.message}.` };
  }
}

module.exports = { handlers: { read_page, look_at_page, open_in_browser, github_repo } };
