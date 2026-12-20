// Prueba de punta a punta de "Oye og" con una og AISLADA (otro perfil, otros
// datos, otra carpeta Inicio): no toca la og que esta corriendo ni gasta la
// suscripcion (OG_CEREBRO_FALSO). El microfono del oido es un archivo
// (OG_OIDO_FUENTE) y el de la ventana tambien puede serlo (OG_MIC_FALSO).
//
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\e2e-despertar.js [caso...]
// casos: despierta, negativo, responde, interrumpe (por defecto todos)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const APP = path.join(__dirname, '..');
const PY = require(path.join(APP, 'proceso-vivo')).PY;
const MODELOS = process.env.OG_MODELOS || path.join(os.homedir(), '.og', 'modelos');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'og-e2e-'));

// Clips del corpus (los genera corpus.py si faltan) a .npy/.wav para las fuentes
function clip(nombre, texto, formato = 'npy', extra = '') {
  const salida = path.join(BASE, `${nombre}.${formato}`);
  const code = `
import sys, numpy as np, wave
sys.path.insert(0, r'${path.join(APP, 'pruebas')}')
import corpus
a = corpus.enmarcar(corpus._clip('${nombre}', ${JSON.stringify(texto)}, 'es-CL-CatalinaNeural'))
${extra}
if r'${salida}'.endswith('.npy'):
    np.save(r'${salida}', a)
else:
    w = wave.open(r'${salida}', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes((np.clip(a, -1, 1) * 32767).astype('<i2').tobytes()); w.close()
`;
  const r = spawnSync(PY, ['-c', code], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('no pude preparar el clip: ' + r.stderr);
  return salida;
}

function lanzar(nombre, env, segundos) {
  const dir = path.join(BASE, nombre);
  for (const d of ['perfil', 'datos', 'bot', 'Inicio', 'cap']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ajustes.json'), JSON.stringify({ escuchar: true })); // viene apagado por defecto
  const traza = path.join(dir, 'og.log');
  const e = {
    ...process.env, OG_PERFIL: path.join(dir, 'perfil'), OG_DATOS: path.join(dir, 'datos'), OG_BOT: path.join(dir, 'bot'),
    OG_INICIO: path.join(dir, 'Inicio'), OG_MODELOS: MODELOS, OG_SIN_BOT: '1', OG_SIN_VIGILANTE: '1', OG_AJUSTES: path.join(dir, 'ajustes.json'), OG_TRAZA: traza, OG_CAPTURA: path.join(dir, 'cap'),
    OG_PRUEBA_ESPERA: '1000', OG_CEREBRO_FALSO: '1', OG_CLAUDE: path.join(dir, 'claude'), OG_PROYECTOS: path.join(dir, 'proyectos'), ...env,   // el tablero no lee sesiones ni proyectos reales
  };
  delete e.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [APP, '--fondo'], { env: e, stdio: 'ignore' });
    const fin = setTimeout(() => { spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F']); }, segundos * 1000);
    p.on('exit', () => {
      clearTimeout(fin);
      let t = ''; try { t = fs.readFileSync(traza, 'utf8'); } catch {}
      // OG_CEREBRO_FALSO: ni la llamada ni el chat arrancan un claude.exe de verdad
      if (/claude arrancado/.test(t)) { mal++; console.log(`  MAL  ${nombre}: arranco un claude real con OG_CEREBRO_FALSO`); }
      resolve({ traza: t, dir });
    });
  });
}

// segundos entre dos lineas de la traza ([hh:mm:ss a. m.] ...)
function hora(l) {
  const m = l.match(/^\[(\d+):(\d+):(\d+)\s*([ap])\.?\s*m\.?\]/i);
  if (!m) return null;
  let h = Number(m[1]) % 12; if (m[4].toLowerCase() === 'p') h += 12;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]);
}
const lineas = (t, re) => t.split('\n').filter((l) => re.test(l));

let ok = 0, mal = 0;
async function caso(nombre, fn) {
  try { await fn(); ok++; console.log('  ok   ' + nombre); }
  catch (e) { mal++; console.log('  MAL  ' + nombre + '\n       ' + String(e.message || e).split('\n').join('\n       ')); }
}

const CASOS = {
  async despierta() {
    const r = await lanzar('despierta', { OG_OIDO_FUENTE: clip('pos_oye_og__es-CL-CatalinaNeural', 'Oye og.'), OG_OIDO_FUENTE_ESPERA: '2' }, 45);
    const t = r.traza;
    assert.ok(/oido: escuchando "Oye og"/.test(t), 'el oido no empezo a escuchar\n' + t.slice(-1500));
    const d = lineas(t, /DESPERTAR/)[0];
    assert.ok(d, 'no desperto\n' + t.slice(-1500));
    const c = lineas(t, /ventana al centro/)[0];
    assert.ok(c, 'la ventana no aparecio');
    const { ventana: v, pantalla: p } = JSON.parse(c.slice(c.indexOf('{')));
    assert.ok(Math.abs(v.x + v.width / 2 - (p.x + p.width / 2)) <= 2 && Math.abs(v.y + v.height / 2 - (p.y + p.height / 2)) <= 2, 'no esta al centro: ' + c);
    const esc = lineas(t, /sin voz, me escondo/)[0];
    assert.ok(esc, 'no se escondio sola');
    const dt = hora(esc) - hora(c);
    assert.ok(dt >= 7 && dt <= 11, `se escondio a los ${dt}s (esperaba ~8)`);
    const despues = t.slice(t.indexOf('ventana escondida'));
    assert.ok(/oido: escuchando "Oye og"/.test(despues), 'el oido no volvio a escuchar');
    assert.ok(fs.readdirSync(path.join(r.dir, 'cap')).some((f) => f.startsWith('despierta-')), 'sin captura de la ventana despierta');
    console.log(`       ventana ${JSON.stringify(v)} en pantalla ${JSON.stringify(p)}; se escondio a los ${dt}s`);
  },
  async negativo() {
    const neg = clip('neg_oye_hoy_no__es-CL-CatalinaNeural', 'Oye, hoy no.');
    const r = await lanzar('negativo', { OG_OIDO_FUENTE: neg, OG_OIDO_FUENTE_ESPERA: '2' }, 35);
    assert.ok(/oido: escuchando "Oye og"/.test(r.traza), 'el oido no empezo a escuchar');
    assert.ok(!/DESPERTAR/.test(r.traza), 'desperto con "Oye, hoy no"');
    assert.ok(!/ventana al centro/.test(r.traza));
  },
  async responde() {
    const r = await lanzar('responde', { OG_OIDO_FUENTE: clip('pos_oye_og_hora__es-CL-CatalinaNeural', 'Oye og, ¿qué hora es?'), OG_OIDO_FUENTE_ESPERA: '2' }, 75);
    const t = r.traza;
    assert.ok(/llamada oyo \(texto\): .*hora/i.test(t), 'no paso la pregunta a og\n' + t.slice(-2000));
    const resp = lineas(t, /llamada responde/)[0];
    assert.ok(resp, 'og no respondio');
    assert.ok(/primera frase sonando/.test(t), 'og no hablo');
    const esc = lineas(t, /sin voz, me escondo/)[0];
    assert.ok(esc, 'no se escondio despues de responder\n' + t.slice(-1500));
    assert.ok(hora(esc) - hora(resp) >= 5, 'se escondio antes de 5 s tras responder');
    console.log(`       respondio y se escondio ${hora(esc) - hora(resp)}s despues de terminar el turno (incluye lo que tarda en decirlo)`);
  },
  async interrumpe() {
    // la ventana "oye" silencio y, a los 7 s de empezar la llamada, "Espera."
    const mic = clip('neg_espera__es-CL-CatalinaNeural', 'Espera.', 'wav', 'a = np.concatenate([np.zeros(16000 * 7, dtype=np.float32), a * 3, np.zeros(16000 * 30, dtype=np.float32)])');
    const r = await lanzar('interrumpe', { OG_OIDO_FUENTE: clip('pos_oye_og_hora__es-CL-CatalinaNeural', 'Oye og, ¿qué hora es?'), OG_OIDO_FUENTE_ESPERA: '2', OG_MIC_FALSO: mic }, 60);
    const t = r.traza;
    const i = lineas(t, /interrupcion "/);
    assert.ok(i.length, 'no detecto la interrupcion\n' + t.slice(-2000));
    assert.ok(i.some((l) => /-> parar/.test(l)), 'no la tomo como freno: ' + i.join(' | '));
    assert.ok(/PARAR: por voz/.test(t), 'og no se callo');
    console.log('       ' + i[0].slice(0, 120));
  },
};

(async () => {
  const pedidos = process.argv.slice(2).filter((x) => CASOS[x]);
  console.log('\nPunta a punta (og aislada en ' + BASE + ')');
  for (const n of (pedidos.length ? pedidos : Object.keys(CASOS))) await caso(n, CASOS[n]);
  console.log(`\n${ok} ok, ${mal} mal`);
  process.exit(mal ? 1 : 0);
})();
