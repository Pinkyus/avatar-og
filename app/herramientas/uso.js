// Lo ultimo que el CLI dijo sobre los limites de la suscripcion de Davis.
// Como usage_store.py de JARVIS: og corre con su login, no con una clave de
// API, asi que no hay "gasto"; lo que hay son dos ventanas (5 horas y 7 dias).
// Ese numero llega en un solo lugar: el `rate_limit_event` que el CLI manda
// mientras hay un turno en curso. cerebro.js se lo pasa a registrar().
//
// LA REGLA: lo no medido es un estado. Una ventana que nadie ha visto vuelve
// como "sin medir", nunca como 0 %.
const D = require('../datos');

const NOMBRES = { five_hour: 'de 5 horas', seven_day: 'de 7 dias', seven_day_opus: 'de 7 dias (Opus)', seven_day_sonnet: 'de 7 dias (Sonnet)' };
const UMBRALES = [0.7, 0.8, 0.9];   // og ya avisaba en estos (memoria del 2026-09-14)

let alAvisar = () => {};
function alCruzarUmbral(fn) { alAvisar = fn; }

function leer() { return D.leerJSON(D.USO, { ventanas: {}, avisados: {} }); }

function registrar(info) {
  if (!info || typeof info !== 'object') return;
  const u = leer();
  const ahora = Date.now();
  const ventanas = info.unifiedWindows && typeof info.unifiedWindows === 'object' ? info.unifiedWindows : {};
  // Algunas versiones mandan solo la ventana del evento, sin unifiedWindows
  if (!Object.keys(ventanas).length && info.rateLimitType) {
    ventanas[info.rateLimitType] = { utilization: info.utilization, resetsAt: info.resetsAt, status: info.status };
  }
  for (const [k, v] of Object.entries(ventanas)) {
    if (!v || typeof v !== 'object') continue;
    const util = typeof v.utilization === 'number' ? v.utilization : null;
    u.ventanas[k] = { utilizacion: util, renueva: v.resetsAt ? v.resetsAt * 1000 : null, estado: v.status || null, medido: ahora };
    // Avisos al cruzar 70/80/90 %, una vez por ciclo de la ventana
    if (util !== null) {
      const ciclo = `${k}:${v.resetsAt || ''}`;
      const ya = (u.avisados[ciclo] || 0);
      const cruzado = UMBRALES.filter((t) => util >= t).pop();
      if (cruzado && cruzado > ya) {
        u.avisados[ciclo] = cruzado;
        const fin = v.resetsAt ? `, se renueva ${cuando(v.resetsAt * 1000)}` : '';
        alAvisar(`Ojo: vas en ${Math.round(util * 100)} % de la ventana ${NOMBRES[k] || k}${fin}`.replace(/\.?$/, '.'), k);
      }
    }
  }
  // Los avisos viejos no se acumulan para siempre
  const claves = Object.keys(u.avisados);
  if (claves.length > 40) for (const c of claves.slice(0, claves.length - 40)) delete u.avisados[c];
  try { D.escribirJSON(D.USO, u); } catch {}
}

function hace(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'recien';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} dias`;
}
function cuando(ms) {
  const m = Math.round((ms - Date.now()) / 60000);
  if (m <= 0) return 'ya';
  if (m < 60) return `en ${m} min`;
  const d = new Date(ms);
  const hoy = new Date();
  const hora = d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === hoy.toDateString() ? `hoy a las ${hora}` : `el ${d.toLocaleDateString('es-CL', { weekday: 'long' })} a las ${hora}`;
}

function snapshot() {
  const u = leer();
  return ['five_hour', 'seven_day', ...Object.keys(u.ventanas).filter((k) => !['five_hour', 'seven_day'].includes(k))]
    .map((k) => ({ clave: k, nombre: NOMBRES[k] || k, ...(u.ventanas[k] || { utilizacion: null, renueva: null, medido: null }) }));
}

function usage_status() {
  const filas = snapshot().filter((v) => v.clave === 'five_hour' || v.clave === 'seven_day' || v.utilizacion !== null);
  const texto = filas.map((v) => v.utilizacion === null
    ? `Ventana ${v.nombre}: sin medir todavia (se mide cuando hablo con Claude).`
    : `Ventana ${v.nombre}: ${Math.round(v.utilizacion * 100)} % usado${v.renueva ? `, se renueva ${cuando(v.renueva)}` : ''} (medido ${hace(v.medido)}).`).join('\n');
  return { ok: true, text: texto };
}

module.exports = { handlers: { usage_status }, registrar, snapshot, alCruzarUmbral };
