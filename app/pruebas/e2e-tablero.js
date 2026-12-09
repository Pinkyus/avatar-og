// Prueba de punta a punta del tablero con una og AISLADA (otro perfil, otros
// datos, sin bot, sin microfono, sin Claude): una corrida falsa con muchos
// eventos que siguen llegando y datos que cambian mientras se lee. Comprueba
// que el scroll no se mueve solo y que los eventos bajan solos si ya estabas abajo.
//
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\e2e-tablero.js
// El tablero vive en un iframe del panel (og.html): cada paso corre dentro del
// iframe y el veredicto va al titulo de og.html (= titulo de la ventana).
// Deja las capturas del panel en la carpeta que imprime (og-2.png ... -5).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'og-e2e-tablero-'));
const dir = (d) => { const r = path.join(BASE, d); fs.mkdirSync(r, { recursive: true }); return r; };
const CAP = dir('cap'), DATOS = dir('datos'), BOT = dir('bot');
const ID = '20261207-000000-e2e';
const CORR = path.join(DATOS, 'corridas', ID);
fs.mkdirSync(CORR, { recursive: true });

let tokens = 1000, final = 'terminada';
const estado = () => fs.writeFileSync(path.join(CORR, 'estado.json'), JSON.stringify({
  id: ID, tipo: 'corrida', proyecto: 'e2e', ruta: BASE, estado: final, modelo: 'sonnet', error: final === 'fallo' ? 'se cayo a mitad (prueba)' : undefined,
  prompt: Array.from({ length: 80 }, (_, i) => `Linea ${i + 1} del encargo`).join('\n'),
  creada: new Date(Date.now() - 600000).toISOString(), terminada: new Date().toISOString(),
  tokens: { entrada: tokens, salida: 10 },
}));
let n = 0;
const evento = () => fs.appendFileSync(path.join(CORR, 'eventos.jsonl'),
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: `Evento ${++n}` }] } }) + '\n');
estado();
for (let i = 0; i < 100; i++) evento();
fs.writeFileSync(path.join(BOT, 'memoria.md'), '- prueba\n');
const LARGO = path.join(BOT, 'memoria', 'largo.md');
fs.mkdirSync(path.dirname(LARGO), { recursive: true });
const memoria = () => fs.writeFileSync(LARGO, '# Largo\n' + Array.from({ length: 150 }, (_, i) => `hecho ${i} (${tokens})`).join('\n'));
memoria();

// En la pagina: estaAbajo existe en tablero.html; el veredicto va al titulo y a una banda visible
const PRE = `const d = (ms) => new Promise((r) => setTimeout(r, ms));
const bl = (v) => [...document.querySelectorAll('#' + v + '-det .bloque')];
const medio = (e) => { e.scrollTop = (e.scrollHeight - e.clientHeight) / 2; return e.scrollTop; };
const veredicto = (paso, ok, r) => { let b = document.getElementById('e2e'); if (!b) { b = document.createElement('div'); b.id = 'e2e';
  b.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9;background:#000;color:#fff;padding:8px;font:13px Consolas;border:2px solid ' + (ok ? '#7bd389' : '#f06e5e'); document.body.append(b); }
  b.textContent = paso + (ok ? ' OK ' : ' MAL ') + JSON.stringify(r); marca(b.textContent); };
// Los veredictos se acumulan en el titulo: ninguno se pierde entre dos lecturas
const marca = (t) => { (window.__vs = window.__vs || []).push(t); const D = parent.document; D.title = D.title.split(' || ')[0] + ' || ' + window.__vs.join(' ;; '); };`;
const PASOS = [
  // 1) encargo y eventos a la mitad; pasan ~3 refrescos con datos y eventos nuevos
  `(async () => { ${PRE}
    let [enc, ev] = bl('corridas').slice(-2); const a = [medio(enc), medio(ev), ev.children.length];
    await d(11000);
    const [enc2, ev2] = bl('corridas').slice(-2);
    const r = { encargo: [a[0], enc2.scrollTop], eventos: [a[1], ev2.scrollTop], n: [a[2], ev2.children.length], repintado: enc !== enc2 };
    veredicto('P1', a[0] > 0 && a[1] > 0 && r.encargo[0] === r.encargo[1] && r.eventos[0] === r.eventos[1] && r.n[1] > r.n[0], r);
  })()`,
  // 2) eventos abajo: llegan nuevos y la lista los sigue
  `(async () => { ${PRE}
    let ev = bl('corridas').pop(); ev.scrollTop = ev.scrollHeight; const n0 = ev.children.length;
    await d(9000);
    ev = bl('corridas').pop();
    const r = { n: [n0, ev.children.length], falta: ev.scrollHeight - ev.scrollTop - ev.clientHeight };
    veredicto('P2', r.n[1] > r.n[0] && r.falta <= 8, r);
  })()`,
  // 3) otra pestana (Memoria) con un archivo que cambia: el bloque no se mueve
  `(async () => { ${PRE}
    ir('memoria'); sel.memoria = 'memoria\\\\largo.md'; ir('memoria'); await d(300);
    const b = bl('memoria')[0]; const a = medio(b);
    await d(11000);
    const b2 = bl('memoria')[0];
    const r = { bloque: [a, b2.scrollTop], repintado: b !== b2, texto: b2.textContent.slice(-12) };
    veredicto('P3', a > 0 && r.bloque[0] === r.bloque[1], r);
  })()`,
  // 4) la corrida termina en fallo mientras miras: aparece el bloque Error y nada se corre
  `(async () => { ${PRE}
    ir('corridas'); await d(500);
    let [enc, ev] = bl('corridas').slice(-2); const a = medio(enc); ev.scrollTop = ev.scrollHeight;
    marca('P4 listo');
    await d(11000);
    const bs = bl('corridas'); const [enc2, ev2] = bs.slice(-2);
    const r = { bloques: bs.length, encargo: [a, enc2.scrollTop], faltaEventos: ev2.scrollHeight - ev2.scrollTop - ev2.clientHeight };
    veredicto('P4', a > 0 && r.bloques === 3 && r.encargo[0] === r.encargo[1] && r.faltaEventos <= 8, r);
  })()`,
];

const env = {
  ...process.env, OG_PERFIL: dir('perfil'), OG_DATOS: DATOS, OG_BOT: BOT, OG_INICIO: dir('Inicio'), OG_PROYECTOS: dir('proyectos'),
  OG_SIN_BOT: '1', OG_SIN_VIGILANTE: '1', OG_TRAZA: path.join(BASE, 'og.log'), OG_AJUSTES: path.join(BASE, 'ajustes.json'), OG_SIN_ARRANQUE: '1', OG_CEREBRO_FALSO: '1', OG_OIDO_FUENTE: ';', OG_TABLERO: '1',
  OG_CAPTURA: CAP, OG_PRUEBA_ESPERA: '500',
  // modoCaptura corre OG_PRUEBA_JS en og.html: cada paso se evalua dentro del iframe del tablero
  OG_PRUEBA_JS: JSON.stringify(PASOS.map((s) => `document.getElementById('tablero').contentWindow.eval(${JSON.stringify(s)})`)),
};
delete env.ELECTRON_RUN_AS_NODE;

// Mientras corre: cada 2 s un evento nuevo y datos distintos (tokens, memoria)
const goteo = setInterval(() => { evento(); tokens += 7; estado(); memoria(); }, 2000);
const p = spawn(process.execPath, [APP, '--fondo'], { env, stdio: 'ignore' });
const fin = setTimeout(() => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']), 100000);
// El titulo de la ventana de og lleva el veredicto de cada paso
const titulos = new Set();
function leer() {
  const r = spawnSync('powershell', ['-NoProfile', '-Command',
    `Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue | ForEach-Object { $_.MainWindowTitle }`], { encoding: 'utf8' });
  const t = (r.stdout || '').trim(); if (t.includes(' || ')) for (const v of t.split(' || ')[1].split(' ;; ')) titulos.add(v);
  if (titulos.has('P4 listo')) final = 'fallo';
}
const mirar = setInterval(() => {
  leer();
  // tras la ultima captura: una lectura mas (el veredicto pudo cambiar despues de la anterior) y cerrar
  if (fs.existsSync(path.join(CAP, `og-${PASOS.length + 1}.png`))) { leer(); spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); }
}, 1000);
p.on('exit', () => {
  clearTimeout(fin); clearInterval(goteo); clearInterval(mirar);
  leer();   // por si la ventana alcanzo a quedar viva
  const vistos = [...titulos];
  for (const l of vistos) console.log('  ' + l);
  console.log('capturas: ' + CAP);
  let mal = 0;
  for (const paso of ['P1', 'P2', 'P3', 'P4']) {
    const l = vistos.find((x) => /^P\d (OK|MAL) /.test(x) && x.startsWith(paso + ' '));
    try { assert.ok(l && l.startsWith(paso + ' OK'), paso + ': ' + (l || 'sin veredicto')); console.log('  ok   ' + paso); }
    catch (e) { mal++; console.log('  MAL  ' + e.message); }
  }
  process.exit(mal ? 1 : 0);
});
