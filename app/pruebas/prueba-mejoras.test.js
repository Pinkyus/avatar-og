// Pruebas offline (node --test) de las reglas de seguridad: confinamiento de
// lectura, envoltorio de contenido ajeno y aprobacion de specs. No llaman a
// Claude ni lanzan procesos.
//
//   set OG_DATOS / OG_BOT a carpetas de prueba, y:
//   node --test pruebas\prueba-mejoras.test.js
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

// En node puro no hay Electron: web.js y pantalla.js solo lo usan al llamarse.
const cargar = Module._load;
Module._load = function (pedido, ...resto) { return pedido === 'electron' ? {} : cargar.call(this, pedido, ...resto); };

if (!process.env.OG_DATOS || !process.env.OG_BOT) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'og-mejoras-'));
  process.env.OG_DATOS = path.join(tmp, 'datos');
  process.env.OG_BOT = path.join(tmp, 'bot');
}
process.env.OG_PROYECTOS = path.join(process.env.OG_DATOS, '..', 'og-proyectos');
fs.mkdirSync(process.env.OG_BOT, { recursive: true });

const APP = path.join(__dirname, '..');
const D = require(path.join(APP, 'datos'));
D.preparar();
const P = require(path.join(APP, 'herramientas', 'proyectos'));
const { crearServidor } = require(path.join(APP, 'herramientas', 'servidor'));

const PROY = path.join(D.PROYECTOS, 'proyecto-mejoras');
const FUERA = path.join(D.PROYECTOS, '..', 'fuera-del-proyecto');
fs.mkdirSync(PROY, { recursive: true });
fs.mkdirSync(FUERA, { recursive: true });
fs.writeFileSync(path.join(PROY, '.env'), 'CLAVE=secreta\n');
fs.writeFileSync(path.join(FUERA, 'secreto.txt'), 'no deberia leerse\n');

const srv = crearServidor();
const h = (tool, args, canal = 'chat') => srv.ejecutar(tool, args, canal);

test('resolver rechaza el home, la raiz y AppData como proyecto', () => {
  for (const r of [os.homedir(), path.parse(os.homedir()).root, process.env.LOCALAPPDATA, path.join(os.homedir(), '.ssh')]) {
    if (!r || !fs.existsSync(r)) continue;
    assert.ok(P.resolver(r).problema, r);
  }
  assert.ok(P.carpetaPrivada(path.join(os.homedir(), '.og', 'x')));
  assert.ok(P.carpetaPrivada(path.join(os.homedir(), '.config')));
  assert.ok(!P.carpetaPrivada(PROY), 'la carpeta de proyectos de og vale');
  assert.ok(P.resolver(PROY).proyecto);
});

test('read_file niega nombres sensibles nuevos', async () => {
  srv.nuevoTurno('chat');
  for (const rel of ['conexiones.json', 'mcp-chat.json', '.git/config', 'gh/hosts.yml', '.ssh/known_hosts', '.claude.json', '.claude/settings.json', 'x/.og/datos.txt']) {
    const abs = path.join(PROY, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, 'dato\n');
    const r = await h('read_file', { project: PROY, path: rel });
    assert.ok(!r.ok && /claves|credenciales/.test(r.text), `${rel}: ${r.text}`);
  }
});

test('read_file niega .env disfrazado (espacio, punto final, flujo alterno)', async () => {
  srv.nuevoTurno('chat');
  for (const rel of ['.env ', '.env.', '.env::$DATA', '.ENV']) {
    const r = await h('read_file', { project: PROY, path: rel });
    assert.ok(!r.ok && /claves|credenciales/.test(r.text), `${JSON.stringify(rel)}: ${r.text}`);
  }
});

test('dentroDe: una junction que sale del proyecto no cuenta como dentro', (t) => {
  const enlace = path.join(PROY, 'salida');
  try { fs.symlinkSync(FUERA, enlace, 'junction'); } catch (e) { t.skip('no pude crear la junction: ' + e.code); return; }
  assert.ok(!P.dentroDe(PROY, 'salida/secreto.txt'));
  assert.ok(!P.dentroDe(PROY, 'salida/no-existe.txt'));
  assert.ok(P.dentroDe(PROY, '.env'));
});

test('dentroDe funciona con una raiz que termina en separador', () => {
  const raiz = path.parse(PROY).root;
  assert.ok(P.dentroDe(raiz, PROY));
  assert.ok(P.dentroDe(PROY + path.sep, '.env'));
});
