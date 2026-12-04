// Las herramientas de og, expuestas al cerebro como servidor MCP por stdio.
// Equivalente a jarvis_mcp.py: delgado a proposito. No guarda estado ni sabe
// nada de sesiones: cada llamada se reenvia a og (main.js) por HTTP local con
// un token, y og decide, aplica el freno de contenido ajeno y recorta el
// resultado. JSON-RPC a mano: sin dependencias.
//
// Lo lanza claude.exe segun el --mcp-config que arma cerebro.js, con
// electron.exe en modo Node (ELECTRON_RUN_AS_NODE=1). Variables:
//   OG_URL         http://127.0.0.1:<puerto>/herramienta
//   OG_TOKEN_FILE  archivo con el token
//   OG_CANAL       voz | chat | ... (para saber de que turno viene la llamada)
'use strict';
const fs = require('fs');
const http = require('http');
const readline = require('readline');
const { HERRAMIENTAS } = require('./catalogo');

const PROTOCOLO = '2024-11-05';
// Cada herramienta de og debe terminar bien dentro de esto. Lo largo (leer en
// voz alta, esperar a que cancelen) NO va dentro de la llamada: se prepara y
// se ejecuta al terminar el turno. Leccion de JARVIS: si aqui se corta por
// tiempo, la accion igual ocurre y el cerebro anuncia un fallo que no fue.
const LIMITE_MS = 25000;

function token() {
  try { return fs.readFileSync(process.env.OG_TOKEN_FILE || '', 'utf8').trim(); } catch { return ''; }
}

function reenviar(herramienta, argumentos) {
  return new Promise((resolve) => {
    let url;
    try { url = new URL(process.env.OG_URL || 'http://127.0.0.1:0/herramienta'); } catch { return resolve({ ok: false, text: 'og no me dijo donde esta.' }); }
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname)) {
      return resolve({ ok: false, text: 'og solo atiende en este PC.' });
    }
    const cuerpo = JSON.stringify({ tool: herramienta, arguments: argumentos, canal: process.env.OG_CANAL || '' });
    const req = http.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(cuerpo), Authorization: 'Bearer ' + token() },
      timeout: LIMITE_MS,
    }, (res) => {
      let datos = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { datos += d; });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve({ ok: false, text: `og rechazo la llamada (${res.statusCode}).` });
        try {
          const p = JSON.parse(datos);
          resolve({ ok: Boolean(p.ok), text: String(p.text || ''), image: p.image });
        } catch { resolve({ ok: false, text: 'og respondio algo ilegible.' }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, text: 'og no respondio a tiempo.' }); });
    req.on('error', () => resolve({ ok: false, text: 'No pude hablar con og (la app no esta abierta).' }));
    req.end(cuerpo);
  });
}

// Una imagen solo pasa si viene bien formada: un bloque roto tumbaria todo el
// resultado, y la mitad de texto igual sirve.
function bloqueImagen(img) {
  if (!img || typeof img.data !== 'string' || !img.data || typeof img.mimeType !== 'string') return null;
  return { type: 'image', data: img.data, mimeType: img.mimeType };
}

async function atender(msg) {
  const { method } = msg;
  const id = msg.id;
  const esNotificacion = !('id' in msg);
  let r;
  if (method === 'notifications/initialized' || method === 'initialized') return null;
  if (method === 'initialize') {
    r = { jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOLO, capabilities: { tools: {} }, serverInfo: { name: 'og', version: '1.0.0' } } };
  } else if (method === 'ping') {
    r = { jsonrpc: '2.0', id, result: {} };
  } else if (method === 'tools/list') {
    r = { jsonrpc: '2.0', id, result: { tools: HERRAMIENTAS } };
  } else if (method === 'tools/call') {
    const p = msg.params || {};
    const args = p.arguments || {};
    if (typeof args !== 'object' || Array.isArray(args)) {
      r = { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Los argumentos deben ser un objeto.' }], isError: true } };
    } else {
      const res = await reenviar(String(p.name || ''), args);
      const contenido = [{ type: 'text', text: res.text }];
      const img = bloqueImagen(res.image);
      if (img) contenido.push(img);
      r = { jsonrpc: '2.0', id, result: { content: contenido, isError: !res.ok } };
    }
  } else {
    r = { jsonrpc: '2.0', id, error: { code: -32601, message: 'Metodo desconocido: ' + method } };
  }
  return esNotificacion ? null : r;
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (linea) => {
  linea = linea.trim();
  if (!linea) return;
  let msg;
  try { msg = JSON.parse(linea); } catch { return; }       // una linea basura no mata al servidor
  if (!msg || typeof msg !== 'object') return;
  let r;
  try { r = await atender(msg); } catch (e) { r = { jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: 'Error interno: ' + e.message } }; }
  if (r) process.stdout.write(JSON.stringify(r) + '\n');
});
rl.on('close', () => process.exit(0));
