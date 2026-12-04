// Pruebas del arranque con Windows (arranque.js) y de la decision del lanzador.
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\prueba-arranque.js
// La parte que escribe el .lnk necesita Electron de verdad: se prueba lanzando
// electron.exe APP --solo-arranque con una carpeta Inicio temporal (OG_INICIO).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'og-arranque-'));
process.env.OG_INICIO = path.join(tmp, 'Inicio');
const arranque = require(path.join(APP, 'arranque'));

let ok = 0, mal = 0;
function prueba(nombre, fn) {
  try { fn(); ok++; console.log('  ok   ' + nombre); }
  catch (e) { mal++; console.log('  MAL  ' + nombre + '\n       ' + String(e.message || e).split('\n').join('\n       ')); }
}

function electron(accion) {
  const salida = path.join(tmp, `salida-${accion}.json`);
  const env = { ...process.env, OG_INICIO: process.env.OG_INICIO, OG_SALIDA: salida };
  delete env.ELECTRON_RUN_AS_NODE;
  spawnSync(process.execPath, [APP, '--solo-arranque', accion], { env, timeout: 30000 });
  return JSON.parse(fs.readFileSync(salida, 'utf8'));
}

console.log('\nArranque con Windows');
prueba('carpeta Inicio: respeta OG_INICIO', () => {
  assert.strictEqual(arranque.carpetaInicio(), process.env.OG_INICIO);
});
prueba('carpeta Inicio real por defecto', () => {
  const v = process.env.OG_INICIO; delete process.env.OG_INICIO;
  try { assert.ok(/Start Menu[\\/]Programs[\\/]Startup$/.test(arranque.carpetaInicio()), arranque.carpetaInicio()); }
  finally { process.env.OG_INICIO = v; }
});
prueba('datos del acceso directo: electron.exe "<APP>" --fondo', () => {
  const d = arranque.datosAcceso('C:\\x\\og-avatar', 'C:\\x\\electron.exe');
  assert.strictEqual(d.target, 'C:\\x\\electron.exe');
  assert.strictEqual(d.args, '"C:\\x\\og-avatar" --fondo');
  assert.strictEqual(d.cwd, 'C:\\x\\og-avatar');
  assert.ok(d.icon.endsWith('icono.ico'));
});
prueba('electron --solo-arranque activar crea og.lnk con esos datos', () => {
  const r = electron('activar');
  assert.strictEqual(r.activo, true, JSON.stringify(r));
  assert.ok(fs.existsSync(path.join(process.env.OG_INICIO, 'og.lnk')));
  assert.ok(/electron\.exe$/i.test(r.acceso.target), JSON.stringify(r.acceso));
  assert.ok(r.acceso.args.endsWith('--fondo'), r.acceso.args);
  assert.strictEqual(path.resolve(r.acceso.args.match(/^"([^"]+)"/)[1]).toLowerCase(), path.resolve(APP).toLowerCase());
  assert.ok(arranque.activo());
});
prueba('electron --solo-arranque desactivar lo borra', () => {
  const r = electron('desactivar');
  assert.strictEqual(r.activo, false);
  assert.ok(!arranque.activo());
});

console.log('\nLanzador: que hacer con la og que ya corre');
const V = '0.2.0';
prueba('ninguna og corriendo -> abrir', () => {
  assert.strictEqual(arranque.decidir({ vivas: [], marca: null, version: V, corridasActivas: 0 }), 'abrir');
});
prueba('corre esta misma version -> abrir (la instancia unica la muestra)', () => {
  assert.strictEqual(arranque.decidir({ vivas: [100], marca: { pid: 100, version: V }, version: V, corridasActivas: 3 }), 'abrir');
});
prueba('corre una og vieja sin corridas -> reiniciar', () => {
  assert.strictEqual(arranque.decidir({ vivas: [100], marca: null, version: V, corridasActivas: 0 }), 'reiniciar');
  assert.strictEqual(arranque.decidir({ vivas: [100], marca: { pid: 100, version: '0.1.0' }, version: V, corridasActivas: 0 }), 'reiniciar');
  assert.strictEqual(arranque.decidir({ vivas: [100], marca: { pid: 55, version: V }, version: V, corridasActivas: 0 }), 'reiniciar');
});
prueba('og vieja con corridas en curso -> esperar (no se toca)', () => {
  assert.strictEqual(arranque.decidir({ vivas: [100], marca: null, version: V, corridasActivas: 1 }), 'esperar');
});

console.log(`\n${ok} ok, ${mal} mal`);
process.exit(mal ? 1 : 0);
