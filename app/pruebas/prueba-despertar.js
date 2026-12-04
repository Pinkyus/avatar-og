// Pruebas de despertar.js (la maquina de estados de "Oye og") con un reloj falso.
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\prueba-despertar.js
'use strict';
const assert = require('assert');
const path = require('path');
const { crearDespertar } = require(path.join(__dirname, '..', 'despertar'));

let ok = 0, mal = 0;
function prueba(nombre, fn) {
  try { fn(); ok++; console.log('  ok   ' + nombre); }
  catch (e) { mal++; console.log('  MAL  ' + nombre + '\n       ' + String(e.message || e).split('\n').join('\n       ')); }
}

// Reloj falso: avanzar(ms) dispara los timers vencidos en orden
function relojFalso() {
  let t = 0, n = 0;
  const timers = new Map();
  return {
    ahora: () => t,
    setTimeout: (fn, ms) => { const id = ++n; timers.set(id, { fn, en: t + ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    avanzar(ms) {
      const fin = t + ms;
      for (;;) {
        let prox = null;
        for (const [id, x] of timers) if (x.en <= fin && (!prox || x.en < prox[1].en)) prox = [id, x];
        if (!prox) break;
        timers.delete(prox[0]);
        t = prox[1].en;
        prox[1].fn();
      }
      t = fin;
    },
  };
}

function armar(extra = {}) {
  const r = relojFalso();
  const log = [];
  let oido = null;
  let puede = true;
  const d = crearDespertar({
    reloj: r,
    mostrar: () => log.push('mostrar'),
    esconder: () => log.push('esconder'),
    empezarLlamada: () => log.push('llamar'),
    terminarLlamada: () => log.push('colgar'),
    oidoEscuchar: (v) => { oido = v; log.push('oido:' + v); },
    mandarTexto: (t) => log.push('texto:' + t),
    puedeEsconder: () => puede,
    alCambiar: () => {},
    ...extra,
  });
  return { d, r, log, oido: () => oido, setPuede: (v) => { puede = v; } };
}

console.log('\nDespertar');
prueba('encendido: el oido escucha', () => {
  const { d, oido } = armar();
  d.encender();
  assert.strictEqual(oido(), true);
  assert.strictEqual(d.estado().modo, 'escuchando');
});
prueba('despertar sin resto: muestra, llama, el oido se calla', () => {
  const { d, log, oido } = armar();
  d.encender();
  d.alDespertar({ texto: 'Oye og', resto: '' });
  assert.deepStrictEqual(log.slice(-3), ['mostrar', 'llamar', 'oido:false']);
  assert.strictEqual(oido(), false);
  assert.strictEqual(d.estado().modo, 'conversando');
});
prueba('despertar con resto: manda la pregunta', () => {
  const { d, log } = armar();
  d.encender();
  d.alDespertar({ texto: 'Oye og, que hora es', resto: 'que hora es' });
  assert.ok(log.includes('texto:que hora es'), log.join());
});
prueba('sin voz 8 s tras despertar: se esconde y el oido vuelve', () => {
  const { d, r, log, oido } = armar();
  d.encender();
  d.alDespertar({ resto: '' });
  r.avanzar(7900);
  assert.ok(!log.includes('esconder'));
  r.avanzar(200);
  assert.ok(log.includes('colgar') && log.includes('esconder'), log.join());
  assert.strictEqual(oido(), true);
  assert.strictEqual(d.estado().modo, 'escuchando');
});
prueba('tras responder: 5 s sin voz y se esconde', () => {
  const { d, r, log } = armar();
  d.encender();
  d.alDespertar({ resto: 'que hora es' });
  r.avanzar(20000);                       // og pensando y hablando: nada se esconde
  assert.ok(!log.includes('esconder'));
  d.terminoDeHablar();
  r.avanzar(4900);
  assert.ok(!log.includes('esconder'));
  r.avanzar(200);
  assert.ok(log.includes('esconder'));
});
prueba('si Davis habla dentro de los 5 s, sigue la conversacion', () => {
  const { d, r, log } = armar();
  d.encender();
  d.alDespertar({ resto: 'hola' });
  d.terminoDeHablar();
  r.avanzar(3000);
  d.vozEmpezo();
  r.avanzar(30000);
  assert.ok(!log.includes('esconder'));
  d.terminoDeHablar();                     // og respondio de nuevo
  r.avanzar(5100);
  assert.ok(log.includes('esconder'));
});
prueba('frase descartada (ruido): vuelve a contar 5 s', () => {
  const { d, r, log } = armar();
  d.encender();
  d.alDespertar({ resto: 'hola' });
  d.terminoDeHablar();
  r.avanzar(3000);
  d.vozEmpezo();
  r.avanzar(1000);
  d.fraseDescartada();
  r.avanzar(4900);
  assert.ok(!log.includes('esconder'));
  r.avanzar(200);
  assert.ok(log.includes('esconder'));
});
prueba('pensando: el timer se suspende', () => {
  const { d, r, log } = armar();
  d.encender();
  d.alDespertar({ resto: '' });
  d.pensando(true);
  r.avanzar(60000);
  assert.ok(!log.includes('esconder'));
});
prueba('si no se puede esconder (accion pendiente, audio sonando) espera otro poco', () => {
  const { d, r, log, setPuede } = armar();
  d.encender();
  d.alDespertar({ resto: '' });
  setPuede(false);
  r.avanzar(8100);
  assert.ok(!log.includes('esconder'));
  setPuede(true);
  r.avanzar(5100);
  assert.ok(log.includes('esconder'));
});
prueba('usuario activo (tecla o clic): ya no se esconde sola', () => {
  const { d, r, log } = armar();
  d.encender();
  d.alDespertar({ resto: '' });
  d.usuarioActivo();
  d.terminoDeHablar();
  r.avanzar(60000);
  assert.ok(!log.includes('esconder'));
});
prueba('Davis colgo: termina la sesion y el oido vuelve', () => {
  const { d, r, log, oido } = armar();
  d.encender();
  d.alDespertar({ resto: '' });
  d.llamadaTermino();
  assert.strictEqual(oido(), true);
  r.avanzar(20000);
  assert.ok(!log.includes('esconder'));
  assert.strictEqual(d.estado().modo, 'escuchando');
});
prueba('llamada abierta a mano: el oido se calla y no se esconde sola', () => {
  const { d, r, log, oido } = armar();
  d.encender();
  d.llamadaEmpezo();
  assert.strictEqual(oido(), false);
  r.avanzar(60000);
  assert.ok(!log.includes('esconder'));
  d.llamadaTermino();
  assert.strictEqual(oido(), true);
});
prueba('despertar ignorado si esta en pausa o apagado', () => {
  const { d, log } = armar();
  d.encender();
  d.pausar(60 * 60 * 1000);
  d.alDespertar({ resto: '' });
  assert.ok(!log.includes('mostrar'));
  d.reanudar();
  d.apagar();
  d.alDespertar({ resto: '' });
  assert.ok(!log.includes('mostrar'));
});
prueba('pausar 1 hora: el oido se apaga y vuelve solo', () => {
  const { d, r, oido } = armar();
  d.encender();
  d.pausar(60 * 60 * 1000);
  assert.strictEqual(oido(), false);
  assert.strictEqual(d.estado().modo, 'pausado');
  assert.strictEqual(d.estado().hasta, 60 * 60 * 1000);
  r.avanzar(60 * 60 * 1000 + 1);
  assert.strictEqual(oido(), true);
  assert.strictEqual(d.estado().modo, 'escuchando');
});
prueba('apagar: el oido se apaga; encender lo vuelve', () => {
  const { d, oido } = armar();
  d.encender();
  d.apagar();
  assert.strictEqual(oido(), false);
  assert.strictEqual(d.estado().modo, 'apagado');
  d.encender();
  assert.strictEqual(oido(), true);
});
prueba('no repite ordenes al oido si nada cambio', () => {
  const { d, log } = armar();
  d.encender();
  d.encender();
  d.reanudar();
  assert.strictEqual(log.filter((x) => x.startsWith('oido:')).length, 1);
});
prueba('alCambiar avisa los cambios de modo', () => {
  const modos = [];
  const { d } = armar({ alCambiar: (e) => modos.push(e.modo) });
  d.encender(); d.alDespertar({ resto: '' }); d.llamadaTermino(); d.apagar();
  assert.deepStrictEqual(modos, ['escuchando', 'conversando', 'escuchando', 'apagado']);
});

console.log(`\n${ok} ok, ${mal} mal`);
process.exit(mal ? 1 : 0);
