// Prueba de punta a punta del tablero con una og AISLADA (otro perfil, otros
// datos, sin bot, sin microfono, sin Claude) y datos FICTICIOS (el repo es
// publico): proyectos de mentira, una sesion que pide permiso, una spec sin
// aprobar y corridas falsas, una con muchos eventos que siguen llegando.
// Comprueba la pantalla de inicio (franja de atencion, proyectos con sus
// corridas, sueltas, historial), que el scroll del detalle no se mueve solo y
// que los eventos bajan solos si ya estabas abajo.
//
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\e2e-tablero.js
//   (OG_E2E_TAMANO=900x760 para otro tamano de ventana; OG_E2E_SIN_BANDA=1 para capturas sin el veredicto encima)
// El tablero vive en un iframe del panel (og.html): cada paso corre dentro del
// iframe y el veredicto va al titulo de og.html (= titulo de la ventana).
// Deja las capturas del panel en la carpeta que imprime (og-1.png, og-2.png ...).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFile } = require('child_process');

const APP = path.join(__dirname, '..');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'og-e2e-tablero-'));
const dir = (d) => { const r = path.join(BASE, d); fs.mkdirSync(r, { recursive: true }); return r; };
const CAP = dir('cap'), DATOS = dir('datos'), BOT = dir('bot'), PROYS = dir('proyectos'), CLAUDE = dir('claude');
const TALLER = dir('proyectos/taller-demo'), HUERTO = dir('proyectos/huerto-demo'); dir('proyectos/bitacora-demo');
const ID = '20261207-000000-e2e';
const CORR = path.join(DATOS, 'corridas', ID);
fs.mkdirSync(CORR, { recursive: true });

// Otras corridas: una terminada sin revisar, una suelta (fuera de todo proyecto) y una vieja (historial)
const otra = (id, datos) => { fs.mkdirSync(path.join(DATOS, 'corridas', id), { recursive: true });
  fs.writeFileSync(path.join(DATOS, 'corridas', id, 'estado.json'), JSON.stringify({ id, tipo: 'corrida', modelo: 'haiku', tokens: { entrada: 900, salida: 40 }, ...datos })); };
const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
otra('20261207-000001-huerto', { proyecto: 'huerto-demo', ruta: HUERTO, estado: 'terminada', prompt: 'Medir la humedad de las macetas', creada: hace(90), terminada: hace(60),
  commits: ['a1b2c3d Riego <b>por goteo</b>'], pr: 'https://github.com/demo/huerto-demo/pull/7' });   // lo que produjo: el texto de git no se interpreta
otra('20261201-000002-vieja', { proyecto: 'taller-demo', ruta: TALLER, estado: 'terminada', prompt: 'Ordenar las herramientas', creada: hace(9000), terminada: hace(8990) });
const suelta = () => otra('20261207-000003-suelta', { proyecto: 'notas-sueltas', ruta: dir('notas-sueltas'), estado: 'corriendo', prompt: 'Resumir las notas de la semana', creada: hace(5) });
suelta();
// Una spec sin aprobar en huerto-demo
const SPECS = path.join(HUERTO, 'docs', 'superpowers', 'specs');
fs.mkdirSync(SPECS, { recursive: true });
fs.writeFileSync(path.join(SPECS, '2026-12-07-riego.md'), '# Riego automatico\n\n## 1. Sensor\nUn sensor por maceta.\n\n## 2. Valvula\nAbre cuando falta agua.\n');
// Una sesion de Claude Code (ficticia) que pide permiso: el pid es el de esta prueba, que sigue vivo
const SES = 'ses-demo-1';
fs.mkdirSync(path.join(CLAUDE, 'sessions'), { recursive: true });
fs.writeFileSync(path.join(CLAUDE, 'sessions', process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: SES, cwd: TALLER, status: 'waiting', waitingFor: 'permission',
  name: 'Arreglar el horno', entrypoint: 'claude-desktop', startedAt: Date.now() - 300000, statusUpdatedAt: Date.now() - 60000 }));
const TRANS = path.join(CLAUDE, 'projects', TALLER.replace(/[^a-zA-Z0-9]/g, '-'));
fs.mkdirSync(TRANS, { recursive: true });
fs.writeFileSync(path.join(TRANS, SES + '.jsonl'), JSON.stringify({ type: 'user', cwd: TALLER, timestamp: hace(4), message: { role: 'user', content: 'Revisa el termostato del horno' } }) + '\n');

let tokens = 1000, final = 'corriendo';
const estado = () => fs.writeFileSync(path.join(CORR, 'estado.json'), JSON.stringify({
  id: ID, tipo: 'corrida', proyecto: 'taller-demo', ruta: TALLER, estado: final, modelo: 'sonnet', error: final === 'fallo' ? 'se cayo a mitad (prueba)' : undefined,
  prompt: Array.from({ length: 80 }, (_, i) => `Linea ${i + 1} del encargo`).join('\n'),
  creada: new Date(Date.now() - 600000).toISOString(), terminada: final === 'fallo' ? new Date().toISOString() : undefined,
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
const franja = () => parent.document.getElementById('atencion').textContent;
const sobre = () => { const s = parent.document.getElementById('sobre'); return s.hidden ? '' : s.textContent.replace('×', ''); };
const nombres = () => [...document.querySelectorAll('#inicio .tarjeta .cab b')].map((b) => b.textContent);
const tarjeta = (n) => [...document.querySelectorAll('#inicio .tarjeta')].find((t) => t.querySelector('.cab b').textContent === n);
const medio = (e) => { e.scrollTop = (e.scrollHeight - e.clientHeight) / 2; return e.scrollTop; };
const veredicto = (paso, ok, r) => { let b = document.getElementById('e2e'); if (!b) { b = document.createElement('div'); b.id = 'e2e';
  b.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:9;background:#000;color:#fff;padding:8px;font:13px Consolas;border:2px solid ' + (ok ? '#7bd389' : '#f06e5e'); document.body.append(b); }
  ${process.env.OG_E2E_SIN_BANDA ? "b.style.display = 'none';" : ''}
  b.textContent = paso + (ok ? ' OK ' : ' MAL ') + JSON.stringify(r); marca(b.textContent); };
// Los veredictos se acumulan en el titulo: ninguno se pierde entre dos lecturas
const marca = (t) => { (window.__vs = window.__vs || []).push(t); const D = parent.document; D.title = D.title.split(' || ')[0] + ' || ' + window.__vs.join(' ;; '); };`;
const PASOS = [
  // 0) inicio: franja con lo que pide atencion; proyectos con sus corridas; sueltas; historial
  `(async () => { ${PRE}
    await d(1500);
    const taller = tarjeta('taller-demo'), hist = document.querySelector('#inicio details.historial');
    const r = { tarjetas: nombres(), franja: franja(), corridaTaller: !!(taller && taller.querySelector('.fila .avance')), historial: hist ? hist.querySelectorAll('.fila').length : -1,
      sueltaAdentro: !!(tarjeta('sueltas') && tarjeta('sueltas').textContent.includes('notas-sueltas')) };
    r.plegado = !hist.open && !document.querySelector('#inicio details.otros').open;
    veredicto('P0', [...r.tarjetas].sort().join() === 'huerto-demo,sueltas,taller-demo' && r.corridaTaller && r.sueltaAdentro && r.historial === 1 && r.plegado &&
      ['Necesita tu atencion · 3', 'permiso pendiente · Arreglar el horno', 'termino, sin revisar · corrida en huerto-demo', 'spec sin aprobar · huerto-demo'].every((t) => r.franja.includes(t)), r);
  })()`,
  // 1) se abre el detalle de la corrida: encargo y eventos a la mitad; pasan ~3 refrescos con datos y eventos nuevos
  `(async () => { ${PRE}
    abrirCorrida(datos.corridas.find((c) => c.id === '${ID}')); await d(1500);
    let [enc, ev] = bl('detalle').slice(-2); const a = [medio(enc), medio(ev), ev.children.length];
    await d(11000);
    const [enc2, ev2] = bl('detalle').slice(-2);
    const r = { encargo: [a[0], enc2.scrollTop], eventos: [a[1], ev2.scrollTop], n: [a[2], ev2.children.length], repintado: enc !== enc2, sobre: sobre() };
    veredicto('P1', a[0] > 0 && a[1] > 0 && r.encargo[0] === r.encargo[1] && r.eventos[0] === r.eventos[1] && r.n[1] > r.n[0] && r.sobre === 'sobre: corrida en taller-demo', r);
  })()`,
  // 2) eventos abajo: llegan nuevos y la lista los sigue
  `(async () => { ${PRE}
    let ev = bl('detalle').pop(); ev.scrollTop = ev.scrollHeight; const n0 = ev.children.length;
    await d(9000);
    ev = bl('detalle').pop();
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
  // 4) la corrida termina en fallo mientras miras: el resultado dice el error, nada se corre y,
  //    como la estas mirando, no aparece en la franja
  `(async () => { ${PRE}
    ir('detalle'); await d(500);
    let [enc, ev] = bl('detalle').slice(-2); const a = medio(enc); ev.scrollTop = ev.scrollHeight;
    marca('P4 listo');
    await d(11000);
    const bs = bl('detalle'); const [enc2, ev2] = bs.slice(-2);
    const r = { bloques: bs.length, resultado: bs[0].textContent, encargo: [a, enc2.scrollTop], faltaEventos: ev2.scrollHeight - ev2.scrollTop - ev2.clientHeight, franja: franja() };
    veredicto('P4', a > 0 && r.bloques === 3 && r.resultado.includes('se cayo') && r.encargo[0] === r.encargo[1] && r.faltaEventos <= 8 && !r.franja.includes('fallo'), r);
  })()`,
  // 5) desde la franja se abre la terminada sin revisar (con sus commits y su PR); al volver ya no pide atencion y paso al historial
  `(async () => { ${PRE}
    ir('inicio'); await d(300);
    [...parent.document.querySelectorAll('#atencion .item')].find((b) => b.textContent.includes('sin revisar')).click(); await d(300);
    const enDetalle = actual === 'detalle' && document.querySelector('#detalle-det h1').textContent;
    const commits = bl('detalle')[1].textContent, negrita = !!document.querySelector('#detalle-det .bloque b');
    const prB = [...document.querySelectorAll('#detalle-det button.acc')].find((b) => b.textContent.startsWith('Abrir PR')), pr = prB && prB.textContent;
    // si main no lo pudo abrir, lo dice (puente falso: ningun navegador se abre en la prueba)
    const puente = window.tablero; window.tablero = { ...puente, abrirPr: async () => false };
    prB.click(); await d(100); const noPudo = prB.nextElementSibling.textContent; window.tablero = puente;
    document.querySelector('#detalle-det button.volver').click(); await d(4500);
    const hist = document.querySelector('#inicio details.historial');
    const r = { enDetalle, commits, negrita, pr, noPudo, actual, franja: franja(), huerto: tarjeta('huerto-demo') && tarjeta('huerto-demo').querySelectorAll('.fila').length, historial: hist.querySelectorAll('.fila').length };
    veredicto('P5', r.enDetalle === 'Corrida en huerto-demo' && r.commits === 'a1b2c3d Riego <b>por goteo</b>' && !r.negrita && r.pr === 'Abrir PR demo/huerto-demo/pull/7' && r.noPudo === 'No pude abrirlo' && r.actual === 'inicio' && !r.franja.includes('sin revisar') && r.huerto === 0 && r.historial === 3, r);   // la vieja, la de huerto y la que fallo en P4
  })()`,
  // 6) chat contextual: se elige un proyecto, el chip dice "sobre: huerto-demo", el mensaje se va con ese
  //    contexto (lo revisa el log al final) y al quitar el chip se suelta la seleccion
  `(async () => { ${PRE}
    abrirProyecto(datos.proyectos.find((p) => p.nombre === 'huerto-demo')); await d(300);
    const chip = sobre(), D = parent.document;
    D.getElementById('caja').value = 'como va esto?'; D.getElementById('btnEnviar').click();
    await d(4000);
    const respondio = [...D.querySelectorAll('#hilo .msg.og')].some((m) => m.textContent.includes('Son las tres'));
    ir('inicio'); await d(300);
    const marcada = !!document.querySelector('#inicio .tarjeta.sel');
    D.getElementById('btnSoltar').click(); await d(300);
    const r = { chip, respondio, marcada, despues: sobre(), ctx: sel.ctx, marcadaDespues: !!document.querySelector('#inicio .tarjeta.sel') };
    veredicto('P6', r.chip === 'sobre: huerto-demo' && r.respondio && r.marcada && r.despues === '' && r.ctx === null && !r.marcadaDespues, r);
  })()`,
  // 7) filtros por estado y el historial plegado, que sigue abierto tras un refresco si Davis lo abrio
  `(async () => { ${PRE}
    const filtro = (k) => document.querySelector('#inicio .filtros button[data-clave="' + k + '"]');
    filtro('trabajando').click(); await d(200);
    const trabajando = nombres();
    filtro('terminadas').click(); await d(200);
    const terminadas = { tarjetas: nombres(), historial: document.querySelectorAll('#inicio details.historial .fila').length };
    filtro('todas').click(); await d(200);
    document.querySelector('#inicio details.historial summary').click(); await d(4500);
    const r = { trabajando, terminadas, todas: nombres().length, abierto: document.querySelector('#inicio details.historial').open,
      claves: [...document.querySelectorAll('#inicio .filtros button')].map((b) => b.dataset.clave).join(), titulo: document.querySelector('#inicio details.historial summary').textContent };
    veredicto('P7', r.trabajando.join() === 'sueltas' && r.terminadas.tarjetas.length === 0 && r.terminadas.historial === 3 && r.todas === 3 && r.abierto &&
      r.claves === 'todas,trabajando,revisar,terminadas' && r.titulo === 'Historial (3)', r);
  })()`,
  // 8) lo elegido ya no existe (una corrida borrada): al mandar, main avisa y el chip se va
  `(async () => { ${PRE}
    const D = parent.document;
    parent.ponerContexto({ tipo: 'corrida', id: '20261207-999999-borrada', titulo: 'corrida en ninguna-parte' });
    const antes = sobre();
    D.getElementById('caja').value = 'y esto?'; D.getElementById('btnEnviar').click();
    await d(4000);
    const despues = sobre();
    // si Davis elige otra cosa mientras tanto, el aviso (con el id de la que se fue) no le quita el chip nuevo
    parent.ponerContexto({ tipo: 'corrida', id: '20261207-999999-borrada', titulo: 'corrida en ninguna-parte' });
    D.getElementById('caja').value = 'y esto otro?'; D.getElementById('btnEnviar').click();
    parent.ponerContexto({ tipo: 'proyecto', id: datos.proyectos.find((p) => p.nombre === 'huerto-demo').ruta, titulo: 'huerto-demo' });
    await d(4000);
    const r = { antes, despues, otraElegida: sobre() };
    D.getElementById('btnSoltar').click();
    veredicto('P8', r.antes === 'sobre: corrida en ninguna-parte' && r.despues === '' && r.otraElegida === 'sobre: huerto-demo', r);
  })()`,
  // 9) franja con mas de 6: muestra 6 y "y N más", que abre el resto; una corrida elegida (turno ajeno) avisa una sola vez
  `(async () => { ${PRE}
    const D = parent.document, real = datos, items = () => [...D.querySelectorAll('#atencion .item')].map((b) => b.textContent);
    datos = { ...real, specs: [...real.specs, ...Array.from({ length: 6 }, (_, i) => ({ ruta: 'x' + i, rel: 'r', estado: 'pendiente', proyecto: 'demo-' + i }))] };
    pintarFranja();
    const antes = items();
    const masB = D.querySelector('#atencion .item.mas'), aria = [masB.getAttribute('aria-expanded'), masB.getAttribute('aria-label')];
    masB.click();
    const despues = items(), foco = D.activeElement.textContent;
    datos = real; pintarFranja();
    abrirCorrida(datos.corridas.find((c) => c.id === '${ID}')); await d(300);
    for (const t of ['que paso?', 'y ahora?']) { D.getElementById('caja').value = t; D.getElementById('btnEnviar').click(); await d(3500); }
    const avisos = [...D.querySelectorAll('#hilo .msg.og')].filter((m) => m.textContent.includes("og no guarda memoria hasta 'empezar de cero'")).length;
    const r = { antes: antes.length, mas: antes[antes.length - 1], aria, despues: despues.length, foco, avisos };
    veredicto('P9', r.antes === 7 && r.mas === 'y 2 más' && r.aria.join() === 'false,Mostrar 2 más' && r.despues === 8 && !despues.some((t) => t.startsWith('y ')) && r.foco === despues[6] && r.avisos === 1, r);
  })()`,
];

const tam = (process.env.OG_E2E_TAMANO || '').split('x').map(Number);
if (tam.length === 2 && tam.every(Number.isFinite)) fs.writeFileSync(path.join(BASE, 'ajustes.json'), JSON.stringify({ tamano: tam }));
const env = {
  ...process.env, OG_PERFIL: dir('perfil'), OG_DATOS: DATOS, OG_BOT: BOT, OG_INICIO: dir('Inicio'), OG_PROYECTOS: PROYS, OG_CLAUDE: CLAUDE,
  OG_SIN_BOT: '1', OG_SIN_VIGILANTE: '1', OG_TRAZA: path.join(BASE, 'og.log'), OG_AJUSTES: path.join(BASE, 'ajustes.json'), OG_SIN_ARRANQUE: '1', OG_CEREBRO_FALSO: '1', OG_OIDO_FUENTE: ';', OG_TABLERO: '1',
  OG_CAPTURA: CAP, OG_PRUEBA_ESPERA: '500',
  // modoCaptura corre OG_PRUEBA_JS en og.html: cada paso se evalua dentro del iframe del tablero
  OG_PRUEBA_JS: JSON.stringify(PASOS.map((s) => `document.getElementById('tablero').contentWindow.eval(${JSON.stringify(s)})`)),
};
delete env.ELECTRON_RUN_AS_NODE;

// Mientras corre: cada 2 s un evento nuevo y datos distintos (tokens, memoria)
// (y las corridas "corriendo" se reescriben: al abrir, og cierra como fallo las que no tienen proceso)
const goteo = setInterval(() => { evento(); tokens += 7; estado(); memoria(); suelta(); }, 2000);
const p = spawn(process.execPath, [APP, '--fondo'], { env, stdio: 'ignore' });
const fin = setTimeout(() => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']), 150000);
// El titulo de la ventana de og lleva el veredicto de cada paso
const titulos = new Set();
const PS = ['-NoProfile', '-Command', `Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue | ForEach-Object { $_.MainWindowTitle }`];
function anotar(salida) {
  const t = (salida || '').trim(); if (t.includes(' || ')) for (const v of t.split(' || ')[1].split(' ;; ')) titulos.add(v);
  if (titulos.has('P4 listo')) final = 'fallo';
}
const leer = () => anotar(spawnSync('powershell', PS, { encoding: 'utf8' }).stdout);
// Sin bloquear: powershell tarda ~1 s y un spawnSync cada segundo frenaria el goteo de eventos
let leyendo = false;
const mirar = setInterval(() => {
  if (leyendo) return;
  leyendo = true;
  execFile('powershell', PS, { encoding: 'utf8' }, (_e, salida) => {
    leyendo = false; anotar(salida);
    // tras la ultima captura: una lectura mas (el veredicto pudo cambiar despues de la anterior) y cerrar
    if (fs.existsSync(path.join(CAP, `og-${PASOS.length + 1}.png`))) { leer(); spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); }
  });
}, 1000);
p.on('exit', () => {
  clearTimeout(fin); clearInterval(goteo); clearInterval(mirar);
  leer();   // por si la ventana alcanzo a quedar viva
  const vistos = [...titulos];
  for (const l of vistos) console.log('  ' + l);
  console.log('capturas: ' + CAP);
  let mal = 0;
  // P6: el mensaje llego al cerebro con el proyecto elegido
  let log = ''; try { log = fs.readFileSync(path.join(BASE, 'og.log'), 'utf8'); } catch {}
  if (/chat: contexto del tablero: \[Davis tiene elegido en el tablero un proyecto\..*proyecto: huerto-demo/.test(log)) console.log('  ok   P6 contexto en el log');
  else { mal++; console.log('  MAL  P6: el log no tiene el contexto del tablero'); }
  if (/chat: lo elegido en el tablero ya no existe/.test(log)) console.log('  ok   P8 aviso en el log');
  else { mal++; console.log('  MAL  P8: el log no dice que lo elegido ya no existe'); }
  for (const paso of PASOS.map((_, i) => 'P' + i)) {
    const l = vistos.find((x) => /^P\d+ (OK|MAL) /.test(x) && x.startsWith(paso + ' '));
    try { assert.ok(l && l.startsWith(paso + ' OK'), paso + ': ' + (l || 'sin veredicto')); console.log('  ok   ' + paso); }
    catch (e) { mal++; console.log('  MAL  ' + e.message); }
  }
  process.exit(mal ? 1 : 0);
});
