// Pruebas de interrumpir.js: cuando Davis le habla a og mientras ella habla.
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\prueba-interrumpir.js
'use strict';
const assert = require('assert');
const path = require('path');
const { crearDetectorVoz, esEco, decidirInterrupcion } = require(path.join(__dirname, '..', 'interrumpir'));
const { esParar } = require(path.join(__dirname, '..', 'cerebro'));

let ok = 0, mal = 0;
function prueba(nombre, fn) {
  try { fn(); ok++; console.log('  ok   ' + nombre); }
  catch (e) { mal++; console.log('  MAL  ' + nombre + '\n       ' + String(e.message || e).split('\n').join('\n       ')); }
}

const MS = 85;   // un bloque de 4096 muestras a 48 kHz
// Simula bloques: [mic, salida] por bloque; devuelve los eventos con su indice
function correr(det, bloques) {
  const ev = [];
  bloques.forEach(([mic, salida], i) => { const e = det.procesar({ mic, salida, ms: MS }); if (e) ev.push([e, i]); });
  return ev;
}
const repetir = (n, x) => Array.from({ length: n }, () => x);
// og hablando: salida fuerte, el microfono oye el eco a 0.3 de la salida (parlantes)
const eco = (n) => repetir(n, [0.06 * 0.3 + 0.002, 0.06]);

console.log('\nDetector de voz sobre el eco');
prueba('el eco solo no dispara (parlantes)', () => {
  const d = crearDetectorVoz();
  assert.deepStrictEqual(correr(d, eco(200)), []);
});
prueba('el eco que sube y baja (frases) tampoco', () => {
  const d = crearDetectorVoz();
  const b = [];
  for (let i = 0; i < 200; i++) { const s = 0.02 + 0.06 * Math.abs(Math.sin(i / 3)); b.push([s * 0.3 + 0.002, s]); }
  assert.deepStrictEqual(correr(d, b), []);
});
prueba('Davis encima del eco: inicio y fin', () => {
  const d = crearDetectorVoz();
  const b = [...eco(60), ...repetir(12, [0.12, 0.06]), ...eco(20)];
  const ev = correr(d, b);
  assert.strictEqual(ev[0] && ev[0][0], 'inicio', JSON.stringify(ev));
  assert.ok(ev[0][1] >= 60 && ev[0][1] <= 64, JSON.stringify(ev));
  assert.ok(ev.some(([e]) => e === 'fin'), JSON.stringify(ev));
});
prueba('un golpe corto (< 250 ms) no es voz', () => {
  const d = crearDetectorVoz();
  const b = [...eco(60), ...repetir(2, [0.2, 0.06]), ...eco(20)];
  assert.deepStrictEqual(correr(d, b), []);
});
prueba('con audifonos (sin eco) una voz normal dispara', () => {
  const d = crearDetectorVoz();
  const b = [...repetir(40, [0.002, 0.06]), ...repetir(6, [0.05, 0.06]), ...repetir(12, [0.002, 0.06])];
  const ev = correr(d, b);
  assert.deepStrictEqual(ev.map(([e]) => e), ['inicio', 'fin']);
});
prueba('habla larga: se corta a los 8 s', () => {
  const d = crearDetectorVoz();
  const b = [...eco(40), ...repetir(Math.ceil(9000 / MS), [0.15, 0.06])];
  const ev = correr(d, b);
  assert.deepStrictEqual(ev.map(([e]) => e), ['inicio', 'fin']);
});
prueba('reiniciar descarta lo que iba', () => {
  const d = crearDetectorVoz();
  correr(d, [...eco(40), ...repetir(5, [0.15, 0.06])]);
  d.reiniciar();
  assert.deepStrictEqual(correr(d, eco(20)), []);
});

console.log('\nEco y decision');
const dicho = 'Hola Davis. Te faltan tres puntos del informe y la entrega es el sabado.';
prueba('lo que og estaba diciendo es eco', () => {
  assert.ok(esEco('te faltan tres puntos del informe', dicho));
  assert.ok(esEco('la entrega es el sábado', dicho));
});
prueba('una frase nueva no es eco', () => {
  assert.ok(!esEco('espera, mejor dime que hora es', dicho));
  assert.ok(!esEco('no, el informe lo entregué ayer', dicho));
});
prueba('vacio o basura cuenta como eco (se ignora)', () => {
  assert.ok(esEco('', dicho));
  assert.ok(esEco('   ', dicho));
  assert.ok(esEco('...', dicho));
});
prueba('decision: parar / seguir-con / ignorar', () => {
  assert.strictEqual(decidirInterrupcion('Para.', dicho, esParar), 'parar');
  assert.strictEqual(decidirInterrupcion('espera', dicho, esParar), 'parar');
  assert.strictEqual(decidirInterrupcion('oye, mejor dime el clima de mañana', dicho, esParar), 'seguir-con');
  assert.strictEqual(decidirInterrupcion('te faltan tres puntos', dicho, esParar), 'ignorar');
  assert.strictEqual(decidirInterrupcion('', dicho, esParar), 'ignorar');
});

console.log(`\n${ok} ok, ${mal} mal`);
process.exit(mal ? 1 : 0);
