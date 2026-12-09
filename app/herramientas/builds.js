// Propuestas, specs y builds reales. Como builds.py + specs.py de JARVIS,
// con un paso mas que pidio Davis: ver las propuestas.
//
//  propose_options -> tarjetas con 2-4 enfoques en la ventana de og
//  draft_spec      -> la spec escrita DENTRO del proyecto y mostrada con
//                     secciones numeradas y boton Aprobar
//  approve_document-> NO aprueba: muestra la spec con su boton Aprobar. La
//                     aprobacion es un ACTO de Davis (boton en og o el tablero,
//                     por IPC): un JSON al lado de la spec con la huella
//                     (sha256) del texto exacto y una firma HMAC con una clave
//                     que vive en el perfil de Electron, fuera del alcance del
//                     modelo. Un JSON escrito por otro (una corrida, el modelo)
//                     no tiene firma valida: cuenta como "pendiente".
//  start_build     -> solo arranca sobre una spec APROBADA tal como esta
//                     (JARVIS la da por aprobada al arrancar; og la exige)
//  build_status    -> avance leido de las casillas del plan, nunca adivinado
//
// La numeracion es el mecanismo, no adorno: Davis dice "cambia la 3" y tiene
// que ser la misma seccion en la pantalla y para el cerebro. Por eso hay UNA
// funcion que numera (secciones) y todos la usan.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const P = require('./proyectos');
const C = require('./corridas');
const { esSensible } = require('./codigo');

const SPECS = path.join('docs', 'superpowers', 'specs');
const PLANES = path.join('docs', 'superpowers', 'plans');

let deps = { mostrar: () => {}, clave: null };
function configurar(d) { deps = { ...deps, ...d }; }

const hoy = () => new Date().toISOString().slice(0, 10);
const slug = (s) => P.normal(s).split(' ').filter(Boolean).slice(0, 6).join('-').slice(0, 50) || 'spec';
const sha = (t) => crypto.createHash('sha256').update(String(t).replace(/\r\n/g, '\n')).digest('hex');

// ─────────── numeracion: la UNICA funcion que numera ───────────
// Seccion 0: lo que esta antes del primer "## " (titulo). Luego 1..N por cada "## ".
function secciones(texto) {
  const lineas = String(texto).replace(/\r\n/g, '\n').split('\n');
  const out = [{ n: 0, titulo: '', lineas: [] }];
  for (const l of lineas) {
    const m = l.match(/^##\s+(.+?)\s*$/);
    if (m && !l.startsWith('###')) out.push({ n: out.length, titulo: m[1].replace(/^\d+[.)]\s*/, ''), lineas: [] });
    else out[out.length - 1].lineas.push(l);
  }
  const h1 = out[0].lineas.find((l) => /^#\s+/.test(l));
  out[0].titulo = h1 ? h1.replace(/^#\s+/, '') : '';
  return out.map((s) => ({ n: s.n, titulo: s.titulo, cuerpo: s.lineas.join('\n').trim() }));
}

// ─────────── aprobacion ───────────
const archivoAprob = (abs) => abs.replace(/\.md$/i, '') + '.aprobacion.json';
// La firma ata la huella a ESTA ruta: copiar una aprobacion valida a otra spec no sirve.
const firma = (abs, huella) => crypto.createHmac('sha256', deps.clave).update(path.resolve(abs).toLowerCase() + '\n' + huella).digest('hex');
function firmaValida(abs, a) {
  if (!deps.clave || !a || typeof a.sha256 !== 'string' || typeof a.firma !== 'string') return false;
  const esperada = Buffer.from(firma(abs, a.sha256)), dada = Buffer.from(a.firma);
  return dada.length === esperada.length && crypto.timingSafeEqual(dada, esperada);
}
function estadoDoc(abs) {
  let texto;
  try { texto = fs.readFileSync(abs, 'utf8'); } catch { return 'no_existe'; }
  let a = null;
  try { a = JSON.parse(fs.readFileSync(archivoAprob(abs), 'utf8')); } catch {}
  if (!firmaValida(abs, a)) return 'pendiente';
  return a.sha256 === sha(texto) ? 'aprobada' : 'reemplazada';
}
// Solo la llama main.js desde el boton Aprobar (IPC). Ninguna herramienta del cerebro.
// shaVisto: la huella del texto que mostraba la tarjeta. Si el archivo cambio desde
// entonces, Davis aprobaria algo que no vio: se niega. (Esto reemplaza el freno
// "spec_recien_escrita": el modelo ya no aprueba, y lo aprobado es lo que se vio.)
function aprobar(ruta, rel, shaVisto) {
  if (!deps.clave) throw new Error('sin clave de aprobaciones');
  const abs = path.resolve(String(ruta || ''), String(rel || ''));
  if (!specsDe(ruta).some((s) => mismaRuta(s.abs, abs))) throw new Error('eso no es una spec del proyecto');
  const huella = sha(fs.readFileSync(abs, 'utf8'));
  if (!shaVisto || huella !== shaVisto) throw new Error('la spec cambio; revisala de nuevo');
  fs.writeFileSync(archivoAprob(abs), JSON.stringify({ sha256: huella, firma: firma(abs, huella), aprobada: new Date().toISOString(), por: 'Davis' }, null, 2));
  return abs;
}
// La clave vive en el perfil de Electron (userData), nunca en el proyecto ni en ~/.og,
// y las herramientas de og (read_file, draft_spec...) no llegan ahi. Con safeStorage
// (DPAPI) se guarda cifrada; si no hay, en claro (se nota en el nombre).
// LIMITE, sin exagerar: un proceso que corre como Davis puede leer el perfil y pedirle
// a DPAPI que la descifre. Una corrida (--dangerously-skip-permissions) es ese proceso:
// la firma frena JSONs escritos a ciegas, no a codigo que se proponga robar la clave.
// avisar(texto): para lo que Davis tiene que saber (se dice en la ventana).
function claveDe(dir, safeStorage, avisar = () => {}) {
  const cifrada = Boolean(safeStorage && safeStorage.isEncryptionAvailable());
  if (!cifrada) avisar('No hay cifrado del sistema (safeStorage): la clave de las aprobaciones queda sin cifrar en el perfil de og.');
  const f = path.join(dir, cifrada ? 'aprobaciones.clave.dpapi' : 'aprobaciones.clave');
  // La del otro modo (safeStorage aparecio o desaparecio): no sirve aqui; se aparta y se avisa
  const otro = path.join(dir, cifrada ? 'aprobaciones.clave' : 'aprobaciones.clave.dpapi');
  if (fs.existsSync(otro)) {
    fs.renameSync(otro, otro + '.ilegible-' + Date.now());
    avisar('La clave de las aprobaciones cambio de modo de cifrado: las specs aprobadas antes hay que aprobarlas de nuevo con el boton.');
  }
  let b = null;
  try { b = fs.readFileSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (b) {
    let k = null;
    try { k = Buffer.from(cifrada ? safeStorage.decryptString(b) : b.toString('utf8'), 'hex'); } catch {}
    if (k && k.length === 32) return k;
    // No se regenera en silencio: la vieja se guarda aparte y Davis sabe que tiene que re-aprobar
    fs.renameSync(f, f + '.ilegible-' + Date.now());
    avisar('No pude leer la clave de las aprobaciones, asi que hice una nueva: las specs aprobadas antes hay que aprobarlas de nuevo con el boton.');
  }
  const hex = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, cifrada ? safeStorage.encryptString(hex) : hex, { mode: 0o600, flag: 'wx' });
  return Buffer.from(hex, 'hex');
}

function specsDe(ruta) {
  const dir = path.join(ruta, SPECS);
  try {
    return fs.readdirSync(dir).filter((f) => /\.md$/i.test(f))
      .map((f) => ({ abs: path.join(dir, f), rel: path.join(SPECS, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
  } catch { return []; }
}

// Un documento del proyecto: el pedido por ruta o la spec mas nueva.
function documento(p, rel) {
  if (rel) {
    if (!P.dentroDe(p.ruta, rel)) return { problema: 'Ese documento esta fuera del proyecto.' };
    const abs = path.resolve(p.ruta, rel);
    // Solo documentos Markdown, y nunca uno sensible (review_document lee su texto)
    const relReal = path.relative(P.real(p.ruta), P.real(abs));
    if (!/\.md$/i.test(relReal) || esSensible(relReal)) return { problema: 'Solo leo specs y planes en Markdown (.md), y nada con claves.' };
    return fs.existsSync(abs) ? { abs, rel: path.relative(p.ruta, abs) } : { problema: `No existe ${rel} en ${p.nombre}.` };
  }
  const s = specsDe(p.ruta)[0];
  return s ? s : { problema: `${p.nombre} no tiene ninguna spec todavia.` };
}

// Lo que se manda a la ventana para dibujar la spec
function vistaSpec(p, doc) {
  const texto = fs.readFileSync(doc.abs, 'utf8');
  const estado = estadoDoc(doc.abs);
  let vieja = false;   // aprobacion sin firma: de antes del cambio de seguridad
  if (estado === 'pendiente') { try { vieja = !JSON.parse(fs.readFileSync(archivoAprob(doc.abs), 'utf8')).firma; } catch {} }
  return { tipo: 'spec', proyecto: p.nombre, ruta: p.ruta, rel: doc.rel, estado, sha256: sha(texto), secciones: secciones(texto),
    ...(vieja ? { nota: 'Aprobacion de antes del cambio de seguridad: apruebala de nuevo con el boton.' } : {}) };
}

// ─────────── herramientas ───────────
function propose_options({ title, options, recommended, why }) {
  const ops = (Array.isArray(options) ? options : []).slice(0, 4).map((o, i) => ({
    n: i + 1, label: String(o.label || `Opcion ${i + 1}`).slice(0, 80), summary: String(o.summary || '').slice(0, 400),
    pros: String(o.pros || '').slice(0, 240), cons: String(o.cons || '').slice(0, 240),
  }));
  if (ops.length < 2) return { ok: false, text: 'Una propuesta necesita al menos dos opciones.' };
  const rec = Number(recommended) >= 1 && Number(recommended) <= ops.length ? Number(recommended) : null;
  deps.mostrar({ tipo: 'opciones', titulo: String(title || 'Opciones').slice(0, 120), opciones: ops, recomendada: rec, porque: String(why || '').slice(0, 300) });
  return { ok: true, text: `Mostre ${ops.length} opciones en la ventana${rec ? `, con la ${rec} marcada como recomendada` : ''}. Espera a que Davis elija (clic o de palabra).` };
}

function draft_spec({ project, title, markdown }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const p = r.proyecto;
  const t = String(title || '').trim();
  let md = String(markdown || '').trim();
  if (!t || !md) return { ok: false, text: 'Me falta el titulo o el texto de la spec.' };
  if (!/^#\s+/m.test(md.split('\n')[0])) md = `# ${t}\n\n${md}`;
  if (!/^##\s+/m.test(md)) return { ok: false, text: 'La spec necesita secciones con titulos "## " para poder numerarlas.' };
  const dir = path.join(p.ruta, SPECS);
  fs.mkdirSync(dir, { recursive: true });
  const existente = fs.readdirSync(dir).find((f) => f.endsWith(`-${slug(t)}-design.md`));
  const nombre = existente || `${hoy()}-${slug(t)}-design.md`;
  const abs = path.join(dir, nombre);
  fs.writeFileSync(abs, md + '\n', 'utf8');
  const doc = { abs, rel: path.join(SPECS, nombre) };
  const vista = vistaSpec(p, doc);
  deps.mostrar(vista);
  const lista = vista.secciones.filter((s) => s.n > 0).map((s) => `${s.n}. ${s.titulo}`).join('; ');
  return { ok: true, text: `${existente ? 'Corregi' : 'Escribi'} la spec "${t}" en ${p.nombre} y se la mostre a Davis (${vista.estado === 'reemplazada' ? 'la aprobacion anterior ya no vale' : 'pendiente de aprobacion'}). Secciones: ${lista}.` };
}

function review_document({ project, section, path: rel }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const d = documento(r.proyecto, rel);
  if (d.problema) return { ok: false, text: d.problema };
  const vista = vistaSpec(r.proyecto, d);
  deps.mostrar(vista);
  const est = { aprobada: 'aprobada', pendiente: 'sin aprobar', reemplazada: 'cambio despues de aprobarse: necesita aprobacion otra vez' }[vista.estado];
  const n = section === undefined || section === null || section === '' ? null : Number(section);
  if (n === null) {
    // el envoltorio de contenido ajeno lo pone servidor.js
    return { ok: true, text: `${vista.secciones[0].titulo} (${est}). Secciones:\n` +
      vista.secciones.filter((s) => s.n > 0).map((s) => `${s.n}. ${s.titulo}`).join('\n') };
  }
  const s = vista.secciones.find((x) => x.n === n);
  if (!s || n === 0) return { ok: false, text: `No hay seccion ${n}; van de la 1 a la ${vista.secciones.length - 1}.` };
  return { ok: true, text: `${n}. ${s.titulo}\n${s.cuerpo.slice(0, 3000)}` };
}

// El modelo no puede aprobar: solo le muestra a Davis la spec con el boton Aprobar.
function approve_document({ project, path: rel }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const d = documento(r.proyecto, rel);
  if (d.problema) return { ok: false, text: d.problema };
  const vista = vistaSpec(r.proyecto, d);
  deps.mostrar(vista);
  if (vista.estado === 'aprobada') return { ok: true, text: `La spec de ${r.proyecto.nombre} ya esta aprobada tal como esta.` };
  return { ok: true, text: `Le mostre la spec de ${r.proyecto.nombre} a Davis. Yo no puedo aprobarla: solo cuenta cuando Davis aprieta el boton Aprobar en la ventana o en el tablero. Diselo en una frase.` };
}

const ENCARGO_BUILD = (spec) => `[Build largo: no hay nadie presente] Vas a construir un proyecto real a partir de un diseño ya decidido, de principio a fin, en una sola sesion larga. Nadie esta mirando y nadie puede responder: ninguna respuesta te puede llegar, asi que terminar tu turno para preguntar algo significa que el trabajo simplemente no se hace. No hay limite de tiempo; tomate lo que el trabajo honestamente necesite.

EL DISEÑO ESTA DECIDIDO Y APROBADO. Davis lo reviso y lo aprobo; esta escrito en este proyecto en:

    ${spec}

Lee ese archivo antes que nada. NO hagas lluvia de ideas, NO reabras el diseño, NO presentes un plan, un diseño ni opciones para aprobar, y NO uses ninguna skill que exija que un humano apruebe algo antes de implementar (si tienes superpowers:brainstorming, su aprobacion ya esta dada: es el archivo de arriba). Trata la spec como el requisito que es; donde no diga algo, mira el paso 6.

Despues haz todo el proceso tu, en este orden:

1. PLAN. Antes de tocar codigo escribe un plan de implementacion por fases en ${PLANES.replace(/\\/g, '/')}/ (si tienes superpowers:writing-plans, usala). Justo debajo del titulo del plan escribe la linea "Spec: ${spec}" (asi se sabe de que spec es el plan). Cada tarea lleva un titulo "## Tarea N: <titulo>" y se divide en pasos "- [ ]", cada uno lo bastante chico para terminarlo y verificarlo solo.

2. REVISA Y CORRIGE TU PROPIO PLAN antes de ejecutar una linea. Leelo contra la spec y busca lo que esta mal: requisitos de la spec que ninguna tarea cubre, tareas que se contradicen o contradicen la spec, pasos vagos o con relleno, un orden que te haria construir sobre algo que aun no existe, y cualquier cosa que un lector no podria ejecutar sin preguntar. Arreglalo todo en el archivo del plan. Hazlo al menos una vez, y otra cada vez que el plan deje de calzar con la realidad: la revision es de donde sale la calidad.

3. EJECUTA tarea por tarea. Si tienes superpowers:subagent-driven-development, un subagente implementador por tarea y luego un subagente revisor sobre su trabajo; si no, hazlo tu, con el mismo cuidado: implementar, y luego revisar con ojos frescos antes de seguir.

4. PRUEBAS PRIMERO EN TODO. Para cada tarea, primero la prueba que falla y despues el codigo que la pasa. Antes de dar por terminada una tarea o el build, corre las pruebas, lee la salida real y nunca reportes algo como hecho por haberlo escrito. Si algo se rompe, depura con metodo, no adivinando.

5. MARCA LAS CASILLAS A MEDIDA QUE AVANZAS. Apenas un paso este hecho y verificado, edita el plan y cambia su "- [ ]" por "- [x]". Ese archivo es la unica forma en que Davis ve cuanto llevas: mantenlo al dia y honesto; nunca marques algo que no este terminado y verificado.

6. NADIE PUEDE RESPONDER UNA PREGUNTA. Donde la spec deje una eleccion abierta, decidela tu por sus meritos, escribe la decision y el motivo en el plan bajo la tarea que corresponde, y sigue. Una pregunta al final de tu turno no construye nada.

7. LA VARA QUE TIENE QUE PASAR. Tiene que funcionar al primer intento sin configurar nada: si necesitas saber algo del PC, averigualo tu; nunca abras con un formulario o una pregunta pidiendole a Davis que escriba algo. Ningun dialogo que no se pueda cerrar. El camino feliz del README es UN comando, no una lista de pasos. La interfaz no es un agregado de ultimo minuto: es parte de lo que construyes y tiene la misma exigencia que la logica. Antes de reportar el build terminado, ejecuta lo que construiste exactamente como lo haria alguien por primera vez, desde cero, y confirma que todo esto se cumple.

Este es Windows: usa comandos y rutas de Windows (PowerShell), no de Linux.

Si el proyecto es un repositorio git, haz un commit por cada tarea completada y nunca hagas push. Cuando la ultima tarea este marcada y las pruebas pasen, detente y di en pocas lineas que construiste y como se ejecuta.`;

// Retomar: el plan y lo marcado se respetan. Con la sesion guardada claude ya
// tiene todo el contexto; sin ella, una sesion nueva recibe las reglas y el plan.
const RETOMA_BUILD = (spec, plan) => `[Retomando un build cortado: no hay nadie presente] Este build se corto a medias (por ejemplo, por el limite de uso). La spec aprobada sigue en ${spec}. ` +
  (plan ? `El plan ya existe en ${plan}: NO lo reescribas ni empieces de nuevo. Lo marcado con "- [x]" ya esta hecho; comprueba rapido que el ultimo paso marcado de verdad quedo bien y sigue desde la primera casilla sin marcar, marcando a medida que avanzas.`
    : 'Sigue exactamente donde quedaste, con el plan que ya tengas escrito; no empieces otro.') +
  ' Las reglas del build siguen valiendo: nadie puede responder preguntas, pruebas primero, casillas al dia y honestas.';

const AVISO_SPEC_CAMBIO = 'OJO: la spec cambio desde que empezo este build (Davis aprobo la version nueva). Leela de nuevo antes de seguir: si una tarea pendiente ya no calza, corrigela en el plan sin borrar lo marcado, y si algo ya hecho contradice la spec nueva, agrega una tarea para ajustarlo.';

const mismaRuta = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function start_build({ project, model, path: rel, resume }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const p = r.proyecto;
  const d = documento(p, rel);
  if (d.problema) return { ok: false, text: d.problema + (resume ? '' : ' Escribela primero con draft_spec y muestrasela.') };
  // Los builds anteriores de ESTA spec, el mas nuevo primero (todas() ya viene ordenada)
  const previos = resume ? C.todas().filter((c) => c.tipo === 'build' && c.spec && mismaRuta(c.ruta, p.ruta) && mismaRuta(path.resolve(p.ruta, c.spec), d.abs)) : [];
  if (resume && !previos.length) return { ok: false, text: `No hay un build anterior de esa spec en ${p.nombre} que retomar. Para empezarlo, llama start_build sin resume.` };
  const modelo = C.normalizarModelo(model) || (previos[0] && previos[0].modelo);
  if (!modelo) return { ok: false, text: '¿En que modelo corre el build, Opus para algo de verdad o Sonnet? Preguntale a Davis y llamame otra vez con su respuesta.' };
  const est = estadoDoc(d.abs);
  if (est !== 'aprobada') {
    deps.mostrar(vistaSpec(p, d));
    return { ok: false, text: est === 'reemplazada'
      ? `La spec cambio despues de que Davis la aprobo: se la volvi a mostrar; necesita su "aprobado" de nuevo antes de ${resume ? 'retomar' : 'construir'}.`
      : 'Davis todavia no aprueba la spec: se la mostre en la ventana. Cuando diga "aprobado" (o apriete el boton), arranco.' };
  }
  const act = C.activaEn(p.ruta);
  if (act) return { ok: false, text: `Ya hay ${act.tipo === 'build' ? 'un build' : 'una corrida'} trabajando en ${p.nombre}. No lanzo otro para lo mismo.` };
  const spec = d.rel.replace(/\\/g, '/');
  const huella = sha(fs.readFileSync(d.abs, 'utf8'));
  if (!resume) {
    const c = C.lanzar({ proyecto: p, prompt: ENCARGO_BUILD(spec), modelo, tipo: 'build', limiteMs: 6 * 3600000, extra: { spec: d.rel, sha256: huella },
      alCerrar: (b) => { const f = planConSpec(p, d.abs); if (f) b.plan = path.relative(p.ruta, f).replace(/\\/g, '/'); } });
    C.marcarUltima(c.id);
    if (c.estado === 'fallo') return { ok: false, text: `No pude arrancar el build: ${c.error}. Al menos la spec esta escrita.` };
    return { ok: true, text: `Construyendo ${p.nombre} con ${modelo}: la spec esta aprobada y ya esta planificando. Te aviso cuando termine; "¿como va?" lo respondo leyendo su plan.` };
  }
  const plan = planDeSpec(p, previos, d.abs);
  const pr = plan && progreso(p.ruta, plan);
  if (pr && !pr.actual) return { ok: false, text: `Todas las casillas del plan de ${p.nombre} ya estan marcadas: no hay nada que retomar. Cuentale a Davis y pregunta si falta algo.` };
  // Solo la corrida MAS NUEVA: si su --resume fallo antes de guardar sesion, el
  // siguiente intento cae solo en sesion nueva con el plan (sin bucle en una sesion muerta).
  const sesion = previos[0].sesion || null;
  if (!sesion && !plan) return { ok: false, text: `No encuentro el plan de esa spec en ${p.nombre} (ningun plan dice "Spec: " con ella al principio) y el build anterior no guardo su sesion: no hay de donde retomar sin arriesgar seguir un plan equivocado. Lanzalo de nuevo con start_build sin resume.` };
  const planRel = plan ? path.relative(p.ruta, plan).replace(/\\/g, '/') : null;
  // Davis re-aprobo una spec distinta desde lo ultimo que de verdad trabajo (la corrida
  // mas nueva que llego a tener sesion; si ninguna, la primera): el build tiene que saberlo.
  // Un retomar que murio antes de init no cuenta, asi su aviso no se pierde.
  const base = previos.find((c) => c.sesion) || previos[previos.length - 1];
  const cambio = Boolean(base.sha256) && base.sha256 !== huella;
  let prompt = RETOMA_BUILD(spec, planRel);
  if (cambio) prompt += ' ' + AVISO_SPEC_CAMBIO;
  if (!sesion) {
    prompt += `\n\nEl plan tal como esta ahora (${planRel}):\n\n${fs.readFileSync(plan, 'utf8')}\n\n` +
      `Esta es una sesion nueva, asi que aqui van las reglas originales del build. El paso 1 ya esta hecho (el plan existe): no escribas otro.\n\n${ENCARGO_BUILD(spec)}`;
  }
  const c = C.lanzar({ proyecto: p, prompt, modelo, tipo: 'build', retomar: sesion, limiteMs: 6 * 3600000, extra: { spec: d.rel, plan: planRel, sha256: huella } });
  C.marcarUltima(c.id);
  if (c.estado === 'fallo') return { ok: false, text: `No pude retomar el build: ${c.error}. El plan sigue intacto.` };
  const donde = pr ? `, desde la tarea ${pr.actual.n}: ${pr.actual.titulo} (${pr.hechas} de ${pr.tareas.length} tareas ya hechas)` : '';
  return { ok: true, text: `Retome el build de ${p.nombre} con ${modelo} ${sesion ? 'en la misma sesion de Claude' : 'en una sesion nueva que recibio el plan'}${donde}. El plan no se reescribe.${cambio ? ' Ojo: la spec cambio desde que empezo el build (Davis aprobo otra version); se lo avise para que ajuste lo pendiente.' : ''} Te aviso cuando termine.` };
}

// ─────────── avance, leido del plan ───────────
function planDe(ruta) {
  const dir = path.join(ruta, PLANES);
  try {
    const f = fs.readdirSync(dir).filter((x) => /\.md$/i.test(x)).map((x) => ({ abs: path.join(dir, x), t: fs.statSync(path.join(dir, x)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    return f ? f.abs : null;
  } catch { return null; }
}
// El plan de UNA spec: el que guardo una corrida anterior o el mas nuevo que la
// declara con "Spec: <ruta>" al principio. Nunca "el mas nuevo del proyecto" a secas.
function planDeSpec(p, previos, specAbs) {
  const guardado = previos.find((c) => c.plan);
  // La ruta viene de un JSON en disco: solo vale un .md de la carpeta de planes, dentro del proyecto
  const abs = guardado && path.resolve(p.ruta, String(guardado.plan));
  if (abs && /\.md$/i.test(abs) && mismaRuta(path.dirname(abs), path.join(p.ruta, PLANES)) &&
    P.dentroDe(p.ruta, abs) && fs.existsSync(abs)) return abs;
  return planConSpec(p, specAbs);
}
// Una mencion en el cuerpo no basta (un plan de otra spec puede citarla): tiene
// que ser la linea "Spec: <ruta>" en las primeras 10, comparada como ruta.
function declaraSpec(abs, raiz, specAbs) {
  let cabeza;
  try { cabeza = fs.readFileSync(abs, 'utf8').split(/\r?\n/).slice(0, 10); } catch { return false; }
  return cabeza.some((l) => {
    const m = l.replace(/[*`]/g, '').match(/^\s*Spec:\s*(.+?)\s*$/i);
    return Boolean(m) && mismaRuta(path.resolve(raiz, m[1]), specAbs);
  });
}
function planConSpec(p, specAbs) {
  const dir = path.join(p.ruta, PLANES);
  let l = [];
  try { l = fs.readdirSync(dir).filter((x) => /\.md$/i.test(x)).map((x) => path.join(dir, x)); } catch {}
  // dentroDe tambien descarta un plan que sea una junction hacia fuera del proyecto
  return l.filter((abs) => P.dentroDe(p.ruta, abs)).map((abs) => ({ abs, t: fs.statSync(abs).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.abs).find((abs) => declaraSpec(abs, p.ruta, specAbs)) || null;
}
function progreso(ruta, f = planDe(ruta)) {
  if (!f) return null;
  let texto;
  try { texto = fs.readFileSync(f, 'utf8'); } catch { return null; }
  const tareas = [];
  for (const l of texto.split(/\r?\n/)) {
    const h = l.match(/^#{2,4}\s+(?:Tarea|Task)\s+(\d+)\s*[:.\-—]\s*(.+?)\s*$/i);
    if (h) { tareas.push({ n: Number(h[1]), titulo: h[2].replace(/[*_`]+/g, ''), hechos: 0, total: 0 }); continue; }
    const cb = l.match(/^\s*[-*]\s+\[([ xX])\]/);
    if (cb && tareas.length) { tareas[tareas.length - 1].total++; if (cb[1] !== ' ') tareas[tareas.length - 1].hechos++; }
  }
  if (!tareas.length) return null;
  // Una tarea sin pasos nunca cuenta como hecha (seria mentir sobre el avance)
  const hecha = (t) => t.total > 0 && t.hechos === t.total;
  return { archivo: f, tareas, hechas: tareas.filter(hecha).length, actual: tareas.find((t) => !hecha(t)) || null };
}

function build_status({ project }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const p = r.proyecto;
  const b = C.todas().find((c) => c.tipo === 'build' && path.resolve(c.ruta).toLowerCase() === path.resolve(p.ruta).toLowerCase());
  const pr = progreso(p.ruta);
  const partes = [];
  if (b) partes.push(`Build en ${p.nombre}: ${C.ESTADOS[b.estado] || b.estado}, ${C.FINALES.has(b.estado) ? 'duro' : 'lleva'} ${C.duracion(b)}.`);
  else partes.push(`No he lanzado ningun build en ${p.nombre}.`);
  if (!pr) partes.push(b && !C.FINALES.has(b.estado) ? 'Todavia esta planificando (no hay plan escrito aun).' : 'No hay un plan con tareas.');
  else {
    partes.push(`Plan: ${pr.hechas} de ${pr.tareas.length} tareas terminadas.` + (pr.actual ? ` Va en la tarea ${pr.actual.n}: ${pr.actual.titulo} (${pr.actual.hechos}/${pr.actual.total} pasos).` : ' Todas marcadas.'));
  }
  if (b && b.error) partes.push('Error: ' + b.error.slice(0, 300));
  return { ok: true, text: partes.join(' ') };
}

// ─────────── terminal ───────────
// Dos barreras, como en JARVIS: (1) solo caracteres sin significado para la
// shell: sin ; & | > < ` $ ( ) ni saltos de linea, asi no hay nada que
// encadenar; (2) el primer token arranca un proyecto, o es un archivo que
// existe DENTRO del proyecto. Y la tercera, la real: se lee en voz alta antes.
const LANZADORES = new Set(['npm', 'pnpm', 'yarn', 'bun', 'npx', 'node', 'deno', 'python', 'python3', 'py', 'uv', 'uvicorn',
  'gunicorn', 'flask', 'streamlit', 'pytest', 'make', 'cargo', 'go', 'ruby', 'rails', 'bundle', 'php', 'dotnet', 'hugo',
  'jekyll', 'vite', 'next', 'serve', 'http-server', 'java', 'mvn', 'gradle', 'flutter', 'dart']);
const PERMITIDO = /^[A-Za-z0-9 _\-./:=,+@\\]+$/;

function problemaComando(cmd, ruta) {
  const t = String(cmd || '').trim();
  if (!t) return 'No habia nada que ejecutar.';
  if (t.length > 160) return 'Ese comando es muy largo para leerlo en voz alta: dame el corto con que arranca el proyecto.';
  if (!PERMITIDO.test(t)) return 'Solo ejecuto un comando simple: sin tuberias, sin punto y coma, nada encadenado.';
  const primero = t.split(' ')[0];
  if (LANZADORES.has(primero.toLowerCase().replace(/\.exe$/, ''))) return null;
  if (/[\\/]/.test(primero) || /\.(ps1|bat|cmd|py|js)$/i.test(primero)) {
    if (P.dentroDe(ruta, primero) && fs.existsSync(path.resolve(ruta, primero))) return null;
    return `No hay ${primero} en ese proyecto, asi que no ejecute nada.`;
  }
  return `No arranco cosas con "${primero}": ejecuto el comando que el proyecto documenta y nada mas.`;
}
function documentado(cmd, ruta) {
  for (const f of ['README.md', 'readme.md', 'README.txt', 'package.json', 'Makefile', 'pyproject.toml']) {
    try { if (fs.readFileSync(path.join(ruta, f), 'utf8').slice(0, 60000).includes(cmd.trim())) return true; } catch {}
  }
  return false;
}

function abrirTerminal(ruta, comando) {
  const args = ['-w', 'new', 'new-tab', '-d', ruta, 'powershell.exe', '-NoExit'];
  if (comando) args.push('-Command', comando);
  const h = spawn('wt.exe', args, { detached: true, stdio: 'ignore', windowsHide: false });
  h.on('error', () => {
    // Sin Windows Terminal: una consola clasica
    const h2 = spawn('cmd.exe', ['/c', 'start', '""', '/D', ruta, 'powershell.exe', '-NoExit', ...(comando ? ['-Command', comando] : [])], { detached: true, stdio: 'ignore' });
    h2.unref();
  });
  h.unref();
}

function run_command({ project, command }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  const p = r.proyecto;
  const prob = problemaComando(command, p.ruta);
  if (prob) return { ok: false, text: prob };
  const cmd = String(command).trim();
  const doc = documentado(cmd, p.ruta);
  return {
    ok: true,
    preparar: {
      tipo: 'comando', titulo: `Ejecutar en ${p.nombre}`, detalle: cmd,
      leer: `Ejecuto ${cmd} en ${p.nombre}${doc ? '' : ', aunque no lo veo documentado en el proyecto'}.`,
      ejecutar: async () => { abrirTerminal(p.ruta, cmd); return `Listo, ${cmd} esta corriendo en una terminal en ${p.nombre}.`; },
    },
    text: `Preparado: ejecutar "${cmd}" en ${p.nombre} (${doc ? 'es el comando que documenta el proyecto' : 'no lo veo documentado en el proyecto: dilo'}). Se lee en voz alta y hay unos segundos para cancelar.`,
  };
}

function open_in_terminal({ project }) {
  const r = P.resolver(project);
  if (r.problema) return { ok: false, text: r.problema };
  abrirTerminal(r.proyecto.ruta, null);
  return { ok: true, text: `Abri una terminal en ${r.proyecto.nombre}.` };
}

module.exports = {
  handlers: { propose_options, draft_spec, review_document, approve_document, start_build, build_status, run_command, open_in_terminal },
  configurar, secciones, estadoDoc, aprobar, claveDe, specsDe, vistaSpec, progreso, problemaComando,
};
