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
const { estaAbajo, huella, claves, atencion, agrupar, resultadoDe, misma, pasa } = new Function(m[1] + '; return { estaAbajo, huella, claves, atencion, agrupar, resultadoDe, misma, pasa };')();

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

console.log('\nInicio: franja de atencion y proyectos');
const AHORA = Date.parse('2026-12-08T12:00:00Z');
const iso = (horas) => new Date(AHORA - horas * 3600000).toISOString();
const corr = (id, estado, ruta, horas = 1, extra = {}) => ({ id, estado, ruta, proyecto: ruta.split('\\').pop(), tipo: 'corrida', creada: iso(horas + 1), terminada: iso(horas), ...extra });
const base = () => ({
  proyectos: [{ nombre: 'taller', ruta: 'C:\\p\\taller', sesiones: 1, necesitan: 1 }, { nombre: 'huerto', ruta: 'C:\\p\\huerto', sesiones: 0, necesitan: 0 }, { nombre: 'quieto', ruta: 'C:\\p\\quieto', sesiones: 0, necesitan: 0 }],
  corridas: [corr('a', 'corriendo', 'C:\\p\\taller'), corr('b', 'terminada', 'C:\\p\\huerto'), corr('c', 'fallo', 'C:/p/taller/'), corr('d', 'corriendo', 'C:\\tmp\\x'),
    corr('e', 'terminada', 'C:\\p\\taller', 100), corr('f', 'cancelada', 'C:\\p\\huerto')],
  sesiones: [{ sesion: 's1', estado: 'necesita_a_davis', razon: 'permission', nombreVoz: 'el horno' }, { sesion: 's2', estado: 'trabajando', nombreVoz: 'otra' }],
  specs: [{ ruta: 'C:\\p\\huerto', rel: 'docs\\a.md', proyecto: 'huerto', estado: 'pendiente' }, { ruta: 'C:\\p\\huerto', rel: 'docs\\b.md', proyecto: 'huerto', estado: 'aprobada' }],
});
prueba('misma ruta con / o \\, mayusculas y barra final', () => { assert.ok(misma('C:/P/Taller/', 'c:\\p\\taller')); assert.ok(!misma('C:\\p\\taller2', 'C:\\p\\taller')); });
prueba('franja: fallo, permiso, terminada sin revisar y spec sin aprobar; lo urgente primero', () => {
  const a = atencion(base(), [], AHORA);
  assert.deepStrictEqual(a.map((x) => x.tipo + ':' + x.id), ['corrida:c', 'sesion:s1', 'corrida:b', 'spec:C:\\p\\huerto|docs\\a.md']);
  assert.ok(a[1].texto.startsWith('permiso pendiente'), a[1].texto);
  assert.ok(a[2].texto.startsWith('termino, sin revisar'), a[2].texto);
});
prueba('franja: lo revisado, lo cancelado y lo terminado bien hace mas de 3 dias no piden atencion', () => {
  const a = atencion(base(), ['b', 'c'], AHORA);
  assert.deepStrictEqual(a.map((x) => x.id), ['s1', 'C:\\p\\huerto|docs\\a.md']);
});
prueba('un fallo de hace mas de 3 dias que Davis nunca abrio sigue pidiendo atencion (y no se archiva)', () => {
  const d = { proyectos: [], sesiones: [], specs: [], corridas: [corr('v', 'fallo', 'C:\\p\\x', 24 * 10), corr('t', 'tiempo', 'C:\\p\\x', 24 * 30), corr('w', 'terminada', 'C:\\p\\x', 24 * 10)] };
  assert.deepStrictEqual(atencion(d, [], AHORA).map((x) => x.id), ['v', 't']);
  const g = agrupar(d, [], AHORA);
  assert.deepStrictEqual(g.sueltas.map((c) => c.id), ['v', 't']);
  assert.deepStrictEqual(g.historial.map((c) => c.id), ['w']);
  assert.deepStrictEqual(atencion(d, ['v', 't'], AHORA), []);   // abierto: deja de pedirla
});
prueba('franja vacia: todo en orden', () => assert.deepStrictEqual(atencion({ corridas: [], sesiones: [], specs: [] }, [], AHORA), []));
prueba('proyectos: cada corrida a la vista dentro de su proyecto; las sin proyecto, sueltas', () => {
  const g = agrupar(base(), [], AHORA);
  const t = Object.fromEntries(g.tarjetas.map((x) => [x.p.nombre, x.corridas.map((c) => c.id)]));
  assert.deepStrictEqual(t, { taller: ['a', 'c'], huerto: ['b'] });
  assert.deepStrictEqual(g.sueltas.map((c) => c.id), ['d']);
  assert.deepStrictEqual(g.otros.map((p) => p.nombre), ['quieto']);
  assert.deepStrictEqual(g.historial.map((c) => c.id), ['e', 'f']);
});
prueba('estado de la tarjeta: te necesita > trabajando > sin aprobar > terminada', () => {
  const e = Object.fromEntries(agrupar(base(), [], AHORA).tarjetas.map((x) => [x.p.nombre, x.estado]));
  assert.deepStrictEqual(e, { taller: 'necesita_a_davis', huerto: 'pendiente' });
  const d = base(); d.proyectos[0].necesitan = 0; d.specs = [];
  const e2 = Object.fromEntries(agrupar(d, ['c'], AHORA).tarjetas.map((x) => [x.p.nombre, x.estado]));
  assert.deepStrictEqual(e2, { taller: 'trabajando', huerto: 'terminada' });
});
prueba('revisada: sale de la tarjeta y va al historial', () => {
  const g = agrupar(base(), ['b'], AHORA);
  assert.ok(!g.tarjetas.some((x) => x.corridas.some((c) => c.id === 'b')));
  assert.ok(g.historial.some((c) => c.id === 'b'));
});
prueba('archivo: revisada, cancelada o terminada bien hace mas de 3 dias van al historial', () => {
  const h = agrupar(base(), ['b'], AHORA).historial.map((c) => c.id).sort();
  assert.deepStrictEqual(h, ['b', 'e', 'f']);
});
prueba('filtro trabajando: solo las activas; sin otros proyectos', () => {
  const g = agrupar(base(), [], AHORA, 'trabajando');
  assert.deepStrictEqual(g.tarjetas.map((x) => [x.p.nombre, x.corridas.map((c) => c.id)]), [['taller', ['a']]]);
  assert.deepStrictEqual(g.sueltas.map((c) => c.id), ['d']);
  assert.deepStrictEqual(g.otros, []);
  assert.deepStrictEqual(g.historial, []);
});
prueba('filtro: la tarjeta guarda su estado real aunque el filtro esconda la corrida que lo causa', () => {
  const g = agrupar(base(), [], AHORA, 'trabajando');
  assert.strictEqual(g.tarjetas[0].estado, 'necesita_a_davis');
});
prueba('filtro por revisar y terminadas', () => {
  const r = agrupar(base(), [], AHORA, 'revisar');
  assert.deepStrictEqual(r.tarjetas.map((x) => x.p.nombre + ':' + x.corridas.map((c) => c.id)), ['taller:c', 'huerto:b']);
  const t = agrupar(base(), [], AHORA, 'terminadas');
  assert.deepStrictEqual(t.historial.map((c) => c.id), ['e', 'f']);
  assert.ok(pasa({ estado: 'cancelada' }, 'terminadas', [], AHORA) && !pasa({ estado: 'corriendo' }, 'terminadas', [], AHORA));
});
prueba('resultado: el error, si no lo ultimo que dijo al terminar', () => {
  assert.strictEqual(resultadoDe({ estado: 'fallo', error: 'se cayo' }, [{ t: 'fin', v: 'listo' }]), 'se cayo');
  assert.strictEqual(resultadoDe({ estado: 'terminada' }, [{ t: 'fin', v: 'uno' }, { t: 'texto', v: 'x' }, { t: 'fin', v: 'PR #3 abierto' }]), 'PR #3 abierto');
  assert.ok(/trabajando/.test(resultadoDe({ estado: 'corriendo' }, [])));
});

console.log(`\n${ok} ok, ${mal} mal`);
process.exit(mal ? 1 : 0);
