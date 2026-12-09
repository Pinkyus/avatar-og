// Pruebas de llamada.js y proceso-vivo.js con oido, voz y cerebro falsos:
// nada llama a Claude ni a Whisper.
//   ELECTRON_RUN_AS_NODE=1 electron.exe pruebas\prueba-llamada.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'og-llamada-'));
if (!process.env.OG_DATOS) { process.env.OG_DATOS = path.join(tmp, 'datos'); process.env.OG_BOT = path.join(tmp, 'bot'); }
fs.mkdirSync(process.env.OG_BOT, { recursive: true });
// Una skill critico de mentira (OG_CRITICO solo vale con OG_PERFIL, como en una og aislada)
process.env.OG_PERFIL = path.join(tmp, 'perfil');
process.env.OG_CRITICO = path.join(tmp, 'critico');
fs.mkdirSync(path.join(process.env.OG_CRITICO, 'critico'), { recursive: true });
fs.writeFileSync(path.join(process.env.OG_CRITICO, 'critico', 'SKILL.md'), '# Critico de prueba\n');

const APP = path.join(__dirname, '..');
const { crearLlamada } = require(path.join(APP, 'llamada'));
const { procesoVivo } = require(path.join(APP, 'proceso-vivo'));
const critico = require(path.join(APP, 'herramientas', 'critico'));

let ok = 0, mal = 0;
async function prueba(nombre, fn) {
  try { await fn(); ok++; console.log('  ok   ' + nombre); }
  catch (e) { mal++; console.log('  MAL  ' + nombre + '\n       ' + String(e.stack || e).split('\n').slice(0, 4).join('\n       ')); }
}

function oidoFalso(texto) {
  const o = { pedidos: [], cerrado: false, iniciado: 0 };
  o.iniciar = async () => { o.iniciado++; };
  o.pedir = async (linea) => { o.pedidos.push(linea); return { texto }; };
  o.cerrar = () => { o.cerrado = true; };
  return o;
}
function bocaFalsa() {
  const b = { pedidos: [], cerrado: false };
  b.iniciar = async () => {};
  b.pedir = async (linea) => {
    const p = JSON.parse(linea);
    b.pedidos.push(p);
    fs.writeFileSync(p.salida, 'audio:' + p.texto);
    return { id: p.id, ruta: p.salida, voz_usada: p.voz };
  };
  b.cerrar = () => { b.cerrado = true; };
  return b;
}
function cerebroFalso(respuesta) {
  return () => {
    const c = { preguntas: [], pensando: false };
    c.preguntar = async (t, alPedazo) => {
      c.preguntas.push(t);
      for (let i = 0; i < respuesta.length; i += 7) alPedazo(respuesta.slice(i, i + 7));
      return respuesta;
    };
    c.parar = () => false; c.cerrar = () => {}; c.nuevaConversacion = () => {}; c.calentar = () => {}; c.memoriaAlDia = () => {};
    return c;
  };
}
function armar({ texto = 'hola og', respuesta = 'Son las tres. Que mas necesitas?', voz = 'kokoro:ef_dora' } = {}) {
  const oido = oidoFalso(texto);
  const boca = bocaFalsa();
  const avisos = [];
  const l = crearLlamada({
    tmp, log: path.join(tmp, 'bot.log'), traza: () => {}, aviso: (e) => avisos.push(e),
    modelo: () => 'sonnet', oido, boca, crearCerebro: cerebroFalso(respuesta), voz: () => voz,
  });
  return { l, oido, boca, avisos };
}

(async () => {
  console.log('\nLlamada');
  await prueba('usa el oido y la boca compartidos y no los cierra al colgar', async () => {
    const { l, oido, boca } = armar();
    await l.empezar();
    assert.ok(l.activa);
    assert.strictEqual(oido.iniciado, 1);
    l.terminar();
    assert.strictEqual(oido.cerrado, false);
    assert.strictEqual(boca.cerrado, false);
  });
  await prueba('frase(wav): transcribe con el oido y responde por frases', async () => {
    const { l, oido, boca } = armar();
    await l.empezar();
    const dichos = [];
    const r = await l.frase(new Uint8Array([1, 2, 3]), (a) => dichos.push(Buffer.from(a).toString()));
    assert.strictEqual(r, 'Son las tres. Que mas necesitas?');
    assert.strictEqual(oido.pedidos.length, 1);
    assert.ok(dichos.length >= 2, JSON.stringify(dichos));
    assert.ok(boca.pedidos.every((p) => p.voz === 'kokoro:ef_dora'), 'la voz elegida viaja en cada pedido');
  });
  await prueba('fraseTexto: responde sin audio (lo que vino tras "Oye og")', async () => {
    const { l, oido } = armar();
    await l.empezar();
    const dichos = [];
    const r = await l.fraseTexto('que hora es', (a) => dichos.push(a));
    assert.strictEqual(r, 'Son las tres. Que mas necesitas?');
    assert.strictEqual(oido.pedidos.length, 0);
    assert.ok(dichos.length >= 1);
  });
  await prueba('dichoReciente: lo que og va diciendo (para reconocer su eco)', async () => {
    const { l } = armar();
    await l.empezar();
    await l.fraseTexto('que hora es', () => {});
    assert.ok(/Son las tres/.test(l.dichoReciente()), l.dichoReciente());
  });
  await prueba('modo critico por voz: pide confirmar y solo un "si" lo cambia', async () => {
    let cer = null;
    const fabrica = cerebroFalso('Respuesta del cerebro.');
    const l = crearLlamada({ tmp, log: path.join(tmp, 'bot.log'), traza: () => {}, aviso: () => {}, modelo: () => 'sonnet',
      oido: oidoFalso(''), boca: bocaFalsa(), crearCerebro: (o) => (cer = fabrica(o)), voz: () => null });
    await l.empezar();
    assert.ok(/Activo el modo critico/.test(await l.fraseTexto('activa la skill crítico', () => {})));
    assert.strictEqual(critico.activo(), false, 'se activo sin confirmar');
    assert.ok(/Activo el modo critico/.test(l.dichoReciente()), 'la pregunta no quedo como lo dicho (eco)');
    await l.fraseTexto('Sí.', () => {});
    assert.strictEqual(critico.activo(), true);
    await l.fraseTexto('desactiva el crítico', () => {});
    assert.strictEqual(await l.fraseTexto('mi plan es otro', () => {}), 'Respuesta del cerebro.');   // no era un si: sigue normal
    assert.strictEqual(critico.activo(), true);
    for (const casi of ['dale', 'ya']) {   // solo "si" explicito
      await l.fraseTexto('desactiva el crítico', () => {});
      await l.fraseTexto(casi, () => {});
      assert.strictEqual(critico.activo(), true, casi + ' confirmo');
    }
    await l.fraseTexto('desactiva el crítico', () => {});
    await l.fraseTexto('si', () => {});
    assert.strictEqual(critico.activo(), false);
    assert.deepStrictEqual(cer.preguntas, ['mi plan es otro', 'dale', 'ya'], 'las frases del modo no van al cerebro');
    l.terminar();
  });
  await prueba('modo critico por voz: el "si" despues de 15 s no confirma', async () => {
    const l = crearLlamada({ tmp, log: path.join(tmp, 'bot.log'), traza: () => {}, aviso: () => {}, modelo: () => 'sonnet',
      oido: oidoFalso(''), boca: bocaFalsa(), crearCerebro: cerebroFalso('x'), voz: () => null });
    await l.empezar();
    await l.fraseTexto('activa la skill crítico', () => {});
    const ahora = Date.now;
    Date.now = () => ahora() + 16000;
    try { await l.fraseTexto('sí', () => {}); } finally { Date.now = ahora; }
    assert.strictEqual(critico.activo(), false, 'confirmo una pregunta vencida');
    l.terminar();
  });
  await prueba('modo critico por voz: si cortan la pregunta antes de sonar, no queda esperando', async () => {
    let l = null;
    const boca = bocaFalsa();
    const pedir = boca.pedir;
    boca.pedir = async (linea) => { const r = await pedir(linea); if (linea.includes('modo critico')) l.parar(); return r; };
    l = crearLlamada({ tmp, log: path.join(tmp, 'bot.log'), traza: () => {}, aviso: () => {}, modelo: () => 'sonnet',
      oido: oidoFalso(''), boca, crearCerebro: cerebroFalso('x'), voz: () => null });
    await l.empezar();
    const dichos = [];
    await l.fraseTexto('activa la skill crítico', (a) => dichos.push(a));
    assert.strictEqual(dichos.length, 0, 'la pregunta sono igual');
    await l.fraseTexto('sí', () => {});
    assert.strictEqual(critico.activo(), false, 'quedo esperando sin haber preguntado');
    l.terminar();
  });
  await prueba('frase vacia o ruido: devuelve "" sin preguntar', async () => {
    const { l } = armar({ texto: '...' });
    await l.empezar();
    assert.strictEqual(await l.frase(new Uint8Array([1]), () => {}), '');
  });
  await prueba('sin oido inyectado crea el suyo (compatibilidad)', async () => {
    const l = crearLlamada({ tmp, log: path.join(tmp, 'bot.log'), traza: () => {}, aviso: () => {}, modelo: () => 'sonnet',
      boca: bocaFalsa(), crearCerebro: cerebroFalso('x'), voz: () => 'edge:es-CL-CatalinaNeural' });
    assert.ok(l);
  });

  console.log('\nProceso vivo (eventos aparte de las respuestas)');
  await prueba('las lineas con "evento" no se comen la respuesta de un pedido', async () => {
    const hijo = path.join(tmp, 'hijo.js');
    fs.writeFileSync(hijo, `
      process.stdout.write(JSON.stringify({listo:true})+'\\n');
      require('readline').createInterface({input:process.stdin}).on('line', (l) => {
        process.stdout.write(JSON.stringify({evento:'despertar', resto:'x'})+'\\n');
        process.stdout.write(JSON.stringify({texto:'eco:'+l})+'\\n');
      });`);
    const eventos = [];
    const p = procesoVivo('hijo.js', () => {}, { cmd: process.execPath, args: [hijo], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, alEvento: (e) => eventos.push(e) });
    await p.iniciar();
    const r = await p.pedir('hola');
    assert.strictEqual(r.texto, 'eco:hola');
    assert.strictEqual(eventos.length, 1);
    assert.strictEqual(eventos[0].evento, 'despertar');
    p.enviar(JSON.stringify({ cmd: 'x' }));        // enviar sin esperar respuesta
    await new Promise((res) => setTimeout(res, 300));
    p.cerrar();
  });

  console.log(`\n${ok} ok, ${mal} mal`);
  process.exit(mal ? 1 : 0);
})();
