// Pruebas de la logica pura del tablero (el bloque <puras> de tablero.html):
// cuando repintar y cuando bajar solo la lista de eventos.
//
//   electron.exe (con ELECTRON_RUN_AS_NODE=1) pruebas\prueba-tablero.js
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const html = fs.readFileSync(path.join(__dirname, '..', 'tablero.html'), 'utf8');
const m = html.match(/\/\/ <puras>[^\n]*\n([\s\S]*?)\/\/ <\/puras>/);
assert.ok(m, 'tablero.html no tiene el bloque <puras>');
const { estaAbajo, huella, claves } = new Function(m[1] + '; return { estaAbajo, huella, claves };')();

let ok = 0, mal = 0;
function prueba(nombre, fn) {
  try { fn(); ok++; console.log('  ok   ' + nombre); }
  catch (e) { mal++; console.log('  MAL  ' + nombre + '\n       ' + String(e.message || e).split('\n').join('\n       ')); }
}

console.log('\nTablero');
const caja = (scrollTop, scrollHeight = 1000, clientHeight = 300) => ({ scrollTop, scrollHeight, clientHeight });
prueba('abajo del todo cuenta como abajo', () => assert.ok(estaAbajo(caja(700))));
prueba('a unos px del final tambien (zoom, decimales)', () => assert.ok(estaAbajo(caja(693.5))));
prueba('a la mitad no esta abajo', () => assert.ok(!estaAbajo(caja(350))));
prueba('arriba no esta abajo', () => assert.ok(!estaAbajo(caja(0))));
prueba('si todo cabe, esta abajo (los eventos nuevos se ven)', () => assert.ok(estaAbajo(caja(0, 200, 300))));

const datos = (ahora, estado = 'corriendo') => ({ corridas: [{ id: 'a', estado }], sesiones: [], ahora });
const sel = { corridas: 'a' };
const T = 60000 * 28_333_333;   // inicio de un minuto
prueba('misma informacion a otra hora: misma huella (no se repinta)', () =>
  assert.strictEqual(huella(datos(T), sel, 'corridas', T), huella(datos(T + 4000), sel, 'corridas', T + 4000)));
prueba('cambia un estado: otra huella', () =>
  assert.notStrictEqual(huella(datos(T), sel, 'corridas', T), huella(datos(T, 'terminada'), sel, 'corridas', T)));
prueba('cambia lo elegido: otra huella', () =>
  assert.notStrictEqual(huella(datos(T), sel, 'corridas', T), huella(datos(T), { corridas: 'b' }, 'corridas', T)));
prueba('pasan 30 s: otra huella (los "hace N min" no se atrasan)', () =>
  assert.notStrictEqual(huella(datos(T), sel, 'corridas', T), huella(datos(T), sel, 'corridas', T + 30000)));
prueba('otra pestana: otra huella', () =>
  assert.notStrictEqual(huella(datos(T), sel, 'corridas', T), huella(datos(T), sel, 'uso', T)));

prueba('claves: aparece un bloque Error y Encargo/Eventos conservan su clave', () => {
  const antes = claves(['corridas-det', 'h2:Encargo', 'h2:Lo que va haciendo']);
  const despues = claves(['corridas-det', 'h2:Error', 'h2:Encargo', 'h2:Lo que va haciendo']);
  for (const k of antes) assert.ok(despues.includes(k), k);
});
prueba('claves repetidas se numeran (no se pisan)', () => assert.deepStrictEqual(claves(['bloque', 'bloque', 'x']), ['bloque', 'bloque#2', 'x']));

console.log(`\n${ok} ok, ${mal} mal`);
process.exit(mal ? 1 : 0);
