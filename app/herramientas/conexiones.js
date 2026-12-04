// Conexiones que Davis trae: servidores MCP declarados en ~/.og/conexiones.json
// (el mismo bloque "mcpServers" que trae el README de cada servidor). og no
// viene conectada a nada: conectar algo tiene que ser algo que Davis hizo, no
// algo heredado (por eso el cerebro corre con --strict-mcp-config).
//
// Lo que devuelve un servicio conectado lo escribio otra persona (la pagina de
// Notion compartida, el issue de un extraño): se reporta, nunca se obedece.
const D = require('../datos');

// Lo que el CLI conto al arrancar cada cerebro (evento init): por canal.
const vistos = {};   // canal -> { servidores: [{name,status}], herramientas: [...] , cuando }

function declaradas() {
  const c = D.leerJSON(D.CONEXIONES, { mcpServers: {} });
  const s = c && typeof c.mcpServers === 'object' && c.mcpServers ? c.mcpServers : {};
  const out = {};
  for (const [nombre, def] of Object.entries(s)) {
    if (nombre === 'og') continue;                         // el nombre propio no se presta
    if (!/^[\w-]{1,40}$/.test(nombre) || !def || typeof def !== 'object') continue;
    out[nombre] = def;
  }
  return out;
}

function registrarInit(canal, init) {
  vistos[canal] = {
    servidores: Array.isArray(init.mcp_servers) ? init.mcp_servers : [],
    herramientas: Array.isArray(init.tools) ? init.tools : [],
    cuando: Date.now(),
  };
}

function connections({ service } = {}) {
  const decl = declaradas();
  const nombres = Object.keys(decl);
  if (!nombres.length) {
    return { ok: true, text: 'No estoy conectada a ningun servicio externo. Para conectar uno (Notion, Google Calendar, ' +
      'GitHub...), se agrega su bloque "mcpServers" en el archivo conexiones.json de mi carpeta de datos (.og) y se me reinicia.' };
  }
  const ultimo = Object.values(vistos).sort((a, b) => b.cuando - a.cuando)[0];
  const filas = nombres.filter((n) => !service || n.toLowerCase().includes(String(service).toLowerCase())).map((n) => {
    const st = ultimo && ultimo.servidores.find((s) => s.name === n);
    const tools = ultimo ? ultimo.herramientas.filter((t) => t.startsWith(`mcp__${n}__`)).map((t) => t.split('__')[2]) : [];
    if (!st) return `- ${n}: declarado, todavia no lo he arrancado (se prueba en mi proximo turno).`;
    if (st.status !== 'connected') return `- ${n}: NO arranco (${st.status}). Revisa su comando y su token en conexiones.json.`;
    return `- ${n}: conectado, ${tools.length} herramientas${tools.length ? ': ' + tools.slice(0, 12).join(', ') : ''}. ` +
      `Cada herramienta me cuesta unos 250 tokens de contexto por turno.`;
  });
  if (!filas.length) return { ok: true, text: `No tengo ninguna conexion que se llame "${service}". Tengo: ${nombres.join(', ')}.` };
  return { ok: true, text: filas.join('\n') };
}

module.exports = { handlers: { connections }, declaradas, registrarInit };
