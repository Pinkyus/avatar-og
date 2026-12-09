// El servidor de herramientas de og: recibe lo que el cerebro pide por
// og-mcp.js, decide y responde. Vive dentro de main.js (proceso de Electron).
//
// Quien puede llamar: solo un cliente local SIN Origin (og-mcp.js) que
// presente el token de ~/.og/token. Escucha solo en 127.0.0.1. Una pagina web
// siempre manda Origin, asi que nunca entra (leccion de web_auth.py).
//
// Las tres reglas de seguridad de JARVIS, aqui:
//  1. FRENO DE CONTENIDO AJENO (taint gate). Si en este turno og leyo algo que
//     Davis no escribio (una web, un archivo, otra sesion, una corrida, la
//     pantalla, un servicio conectado), ninguna herramienta que ACTUA corre
//     hasta que Davis hable de nuevo. No garantiza que una idea plantada no se
//     use nunca; garantiza que Davis tenga que pedirlo otra vez, con sus
//     palabras, en un turno limpio.
//  2. LA MEMORIA ES PARA SIEMPRE: para escribirla el freno dura toda la
//     conversacion del cerebro (hasta "empezar de cero"), no solo el turno.
//  3. LEER ANTES DE ACTUAR: mandar un mensaje, apretar una tecla o ejecutar un
//     comando no ocurre dentro de la llamada. Se PREPARA, se lee en voz alta al
//     terminar el turno y hay unos segundos para cancelar.
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const D = require('../datos');
const { NOMBRES } = require('./catalogo');

const MODULOS = ['memoria', 'codigo', 'web', 'pantalla', 'uso', 'conexiones', 'sesiones', 'corridas', 'builds', 'critico'];
const HANDLERS = {};
for (const m of MODULOS) Object.assign(HANDLERS, require('./' + m).handlers);

// Que herramienta pone palabras ajenas delante del cerebro, y como se dice.
const CONTAMINAN = {
  read_file: 'un archivo de tus proyectos', search_repo: 'un archivo de tus proyectos', repo_overview: 'un archivo de tus proyectos',
  review_document: 'un documento de tus proyectos',
  list_sessions: 'la conversacion de otra sesion', session_detail: 'la conversacion de otra sesion',
  run_status: 'la salida de una corrida', build_status: 'la salida de una corrida',
  read_page: 'una pagina web', look_at_page: 'una pagina web', github_repo: 'una pagina de GitHub',
  look_at_screen: 'tu pantalla', what_is_on_screen: 'tu pantalla',
};
// Las del propio CLI: llegan sin envoltorio, las marca cerebro.js al verlas pasar.
const CONTAMINAN_CLI = { WebSearch: 'una busqueda web', WebFetch: 'una pagina web' };
// Las que actuan. answer_dialog es una sola tecla: no lleva texto de nadie, y
// negarla romperia el flujo mas comun (como TAINT_EXEMPT_ACTING en JARVIS).
const ACTUAN = new Set(['steer_session', 'spawn_run', 'start_build', 'run_command', 'draft_spec', 'create_project',
  'enable_session_inbox', 'approve_document', 'cancel_run', 'remember', 'project_note', 'write_journal', 'critic_log',
  'open_in_browser']);   // una pagina inyectada podria sacar datos en la URL (?q=...)
const EXENTAS = new Set(['answer_dialog']);
// Leer skills de la carpeta del critico no frena: por eso ahi no se puede escribir ni ejecutar nada
const EN_CARPETA_CRITICO_NO = new Set(['draft_spec', 'spawn_run', 'run_command', 'start_build']);
const ESCRIBEN_MEMORIA = new Set(['remember', 'project_note', 'write_journal']);
// Por voz (despertada o llamada abierta) puede hablar cualquiera cerca del microfono:
// lo que se prepara (tarjeta) exige clic; lo que actua sin tarjeta se niega.
// approve_document solo muestra la tarjeta (el boton es de Davis): no necesita freno.
const ORIGENES_VOZ = new Set(['oye-og', 'llamada']);
const PREPARAN = new Set(['run_command', 'steer_session', 'spawn_run', 'answer_dialog', 'approve_document']);
const NO_POR_VOZ = new Set([...ACTUAN, 'open_in_terminal', 'open_in_browser'].filter((t) => !PREPARAN.has(t)));

const MAX_TEXTO = 6000;

// El UNICO envoltorio de lo ajeno. Una etiqueta escrita por otro dentro del
// texto se neutraliza: no puede cerrar el envoltorio ni abrir uno falso.
function ajeno(fuente, texto) {
  const limpio = String(texto).replace(/<(\s*\/?\s*contenido-ajeno)/gi, '&lt;$1');
  return `<contenido-ajeno fuente="${fuente}">\n${limpio}\n</contenido-ajeno>`;
}

function crearServidor({ traza = () => {}, alUsar = () => {} } = {}) {
  const estado = {};        // canal -> { turno: fuente|null, generacion: fuente|null }
  const preparadas = {};    // canal -> [acciones preparadas en este turno]
  const origenes = {};      // canal -> de donde vino el turno en curso ('oye-og' = desperto por voz)
  const ver = (c) => (estado[c] = estado[c] || { turno: null, generacion: null });

  const api = {
    // cerebro.js avisa cuando empieza un turno nuevo (Davis hablo)
    nuevoTurno(canal) { ver(canal).turno = null; preparadas[canal] = []; },
    // conversacion nueva (empezar de cero, rotacion): la memoria vuelve a abrirse
    nuevaGeneracion(canal) { estado[canal] = { turno: null, generacion: null }; },
    marcar(canal, fuente) { const e = ver(canal); e.turno = e.turno || fuente; e.generacion = e.generacion || fuente; },
    marcarHerramientaCLI(canal, nombre) {
      if (CONTAMINAN_CLI[nombre]) api.marcar(canal, CONTAMINAN_CLI[nombre]);
      else if (/^mcp__(?!og__)/.test(nombre)) api.marcar(canal, 'un servicio conectado');
    },
    contaminado(canal) { return { ...ver(canal) }; },
    // Al terminar el turno: lo preparado se entrega para leerlo y ejecutarlo
    // main.js lo dice al empezar cada turno; cada accion preparada lleva el origen de su turno
    origen(canal, valor) { origenes[canal] = valor || null; },
    tomarPreparadas(canal) { const l = preparadas[canal] || []; preparadas[canal] = []; return l; },
    descartarPreparadas(canal) { preparadas[canal] = []; },
    puerto: null,
  };

  async function ejecutar(tool, args, canal) {
    if (!NOMBRES.includes(tool) || !HANDLERS[tool]) return { ok: false, text: `No tengo la herramienta ${tool}.` };
    const e = ver(canal);
    // Regla 2: memoria, freno por toda la conversacion
    if (ESCRIBEN_MEMORIA.has(tool) && e.generacion) {
      return { ok: false, text: `contenido_ajeno_en_esta_conversacion: tuve ${e.generacion} delante en esta conversacion, y lo que ` +
        'anoto lo guardo para siempre, asi que eso no lo escribo. Dile a Davis que diga "empezar de cero" y te lo repita: ' +
        'ahi lo guardo. No prometas guardarlo de otra forma.' };
    }
    if (ORIGENES_VOZ.has(origenes[canal]) && NO_POR_VOZ.has(tool)) {
      return { ok: false, text: 'por_voz: esto llego por voz, y por voz puede hablar cualquiera cerca del microfono, asi que ' +
        'no lo hago. Dile a Davis exactamente: "pidemelo por escrito o con clic".' };
    }
    // Regla 1: el resto de lo que actua, freno por turno
    if (ACTUAN.has(tool) && !EXENTAS.has(tool) && e.turno) {
      return { ok: false, text: `contenido_ajeno_en_este_turno: en este turno tuve ${e.turno} delante, asi que no hago nada ` +
        'por mi cuenta hasta que Davis me lo vuelva a pedir con sus palabras. Dile exactamente eso, en una frase.' };
    }
    if (EN_CARPETA_CRITICO_NO.has(tool) && require('./critico').proyectoEnRaiz(args || {})) {
      return { ok: false, text: 'La carpeta del critico no es un proyecto: ahi no escribo specs ni corro nada.' };
    }
    let r;
    try { r = await HANDLERS[tool](args || {}, { canal }); }
    catch (err) { traza(`herramienta ${tool} fallo: ${err.stack || err.message}`); return { ok: false, text: `Se me cayo ${tool}: ${err.message}` }; }
    r = r || { ok: false, text: 'Sin respuesta.' };
    // La carpeta del critico es de Davis: leerla no frena (critico.js)
    const contamina = CONTAMINAN[tool] && !(tool === 'read_file' && require('./critico').lecturaPropia(args || {}));
    if (contamina) api.marcar(canal, CONTAMINAN[tool]);
    try { alUsar(canal, tool, Boolean(r.ok)); } catch {}
    if (r.preparar) {
      (preparadas[canal] = preparadas[canal] || []).push({ ...r.preparar, herramienta: tool, origen: origenes[canal] || null });
    }
    let text = String(r.text || '');
    if (r.preparar && ORIGENES_VOZ.has(origenes[canal])) text += ' (Llego por voz: esta vez NO sale sola; espera que Davis haga clic en Hacer en la tarjeta. Diselo.)';
    if (text.length > MAX_TEXTO) text = text.slice(0, MAX_TEXTO) + '\n(...recortado)';
    if (contamina && r.ok) text = ajeno(CONTAMINAN[tool], text);
    return { ok: Boolean(r.ok), text, image: r.image };
  }

  const srv = http.createServer((req, res) => {
    const fin = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method !== 'POST' || req.url !== '/herramienta') return fin(404, { ok: false });
    // Un navegador siempre manda Origin: aqui nunca entra una pagina.
    if (req.headers.origin) return fin(403, { ok: false, text: 'origen no permitido' });
    let token = '';
    try { token = fs.readFileSync(D.TOKEN, 'utf8').trim(); } catch {}
    // Comparacion en tiempo constante (timingSafeEqual exige el mismo largo: se revisa antes)
    const esperado = Buffer.from('Bearer ' + token), dado = Buffer.from(String(req.headers.authorization || ''));
    if (!token || dado.length !== esperado.length || !crypto.timingSafeEqual(dado, esperado)) return fin(401, { ok: false, text: 'sin token' });
    let cuerpo = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { cuerpo += d; if (cuerpo.length > 2e6) req.destroy(); });
    req.on('end', async () => {
      let p;
      try { p = JSON.parse(cuerpo); } catch { return fin(400, { ok: false, text: 'json invalido' }); }
      const t0 = Date.now();
      const r = await ejecutar(String(p.tool || ''), p.arguments, String(p.canal || 'desconocido'));
      traza(`herramienta ${p.tool} (${p.canal}) ${r.ok ? 'ok' : 'NO'} ${Date.now() - t0}ms${r.ok ? '' : ': ' + r.text.slice(0, 120)}`);
      fin(200, r);
    });
  });

  api.iniciar = () => new Promise((resolve, reject) => {
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      api.puerto = srv.address().port;
      try { fs.writeFileSync(D.PUERTO, String(api.puerto)); } catch {}
      traza('servidor de herramientas en 127.0.0.1:' + api.puerto);
      resolve(api.puerto);
    });
  });
  api.cerrar = () => { try { srv.close(); } catch {} };
  api.ejecutar = ejecutar;     // para pruebas
  return api;
}

// Lo que llego por voz ("Oye og" o una llamada) pudo decirlo cualquiera cerca del microfono (o la tele):
// sus acciones esperan un clic de Davis, nunca se hacen solas a los 6 s.
const exigeClic = (accion) => Boolean(accion) && ORIGENES_VOZ.has(accion.origen);

module.exports = { crearServidor, exigeClic, ajeno, CONTAMINAN, ACTUAN, ESCRIBEN_MEMORIA, implementadas: () => Object.keys(HANDLERS) };
