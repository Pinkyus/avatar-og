// Llamada con og: escucha por el microfono, Claude responde y og lo dice en
// voz alta. Flujo por cada cosa que dices:
//   wav (desde og.html) -> oido.py (whisper) -> cerebro.js (claude vivo, a pedazos)
//   -> cortador de frases -> voz.py (una frase a la vez) -> mp3 -> og.html (cola)
// og empieza a hablar la primera frase mientras Claude sigue escribiendo el resto.
const fs = require('fs');
const path = require('path');
const cerebroReal = require('./cerebro');
const { crearCortador, esEmpezarDeCero } = cerebroReal;
const { procesoVivo } = require('./proceso-vivo');
const critico = require('./herramientas/critico');

// "si" para confirmar algo por voz: solo "si"/"sí" explicito (sin signos ni tildes)
const CONFIRMAR_MS = 15000;
const esSi = (texto) => /^si$/.test(
  String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim());

// Lo propio de este canal; el resto del system prompt lo arma cerebro.js
const ESTILO = [
  'Estas en una LLAMADA DE VOZ con Davis. Todo lo que escribes se dice en voz alta, frase por',
  'frase, apenas la terminas. Una frase es lo ideal, dos el maximo (mas solo si pide detalle).',
  'Empieza con una frase corta que ya diga algo. Sin listas, simbolos, markdown ni enlaces.',
  'Lo que oyes paso por Whisper: si algo no tiene sentido, puede ser un error de transcripcion; preguntale.',
].join('\n');

// oido: el oido compartido de og (main.js lo crea y lo mantiene vivo, porque
// tambien escucha "Oye og"); si no viene, la llamada crea y cierra el suyo.
// boca / crearCerebro: inyectables para las pruebas. voz(): la voz elegida.
function crearLlamada({ tmp, log, traza, aviso, modelo, servidor, alEstado, alUso, alTerminarTurno = () => {},
  oido: oidoCompartido = null, boca: bocaDada = null, crearCerebro = cerebroReal.crearCerebro, voz = () => null }) {
  let activa = false;
  let vuelta = 0;          // sube con cada "para" o colgada: lo de vueltas viejas se descarta
  const oido = oidoCompartido || procesoVivo('oido.py', traza);
  const boca = bocaDada || procesoVivo('voz.py', traza);
  const cerebro = crearCerebro({ canal: 'voz', estilo: ESTILO, log, traza, modelo, servidor, alEstado, alUso });
  let dichoUltimo = '';    // lo que og dijo en el ultimo turno (para reconocer su eco)
  let criticoPendiente = null;   // { accion: 'activar'|'desactivar', hasta } esperando el "si" de Davis

  async function transcribir(ruta) {
    const r = await oido.pedir(ruta);
    return String(r.texto || '').trim();
  }

  let nFrase = 0;
  async function sintetizar(texto) {
    const mp3 = path.join(tmp, `frase-${Date.now()}-${++nFrase}.mp3`);
    const pedido = { id: nFrase, texto, salida: mp3 };
    const v = voz();
    if (v) pedido.voz = v;
    const r = await boca.pedir(JSON.stringify(pedido));
    if (!r.ruta || !fs.existsSync(r.ruta)) return null;
    const datos = fs.readFileSync(r.ruta);
    fs.rmSync(r.ruta, { force: true });
    return datos;
  }

  return {
    get activa() { return activa; },
    get pensando() { return cerebro.pensando; },
    get cerebro() { return cerebro; },
    dichoReciente() { return dichoUltimo; },

    // Un aviso dicho por og fuera de un turno (lectura antes de actuar, una
    // sesion que te necesita...). Devuelve el mp3 o null.
    async sintetizarAviso(texto) {
      if (!activa) return null;
      return sintetizar(texto);
    },

    // Freno de mano: corta el claude.exe del turno y descarta las frases que
    // faltaban por decir. Devuelve true si habia un turno pensando.
    parar() { vuelta++; return cerebro.parar(); },

    // Transcribe una frase corta mientras og piensa o habla, para ver si le
    // dijiste que pare. Devuelve el texto (quien decide es main.js).
    async interrupcion(wav) {
      if (!activa) return '';
      const ruta = path.join(tmp, `corte-${Date.now()}.wav`);
      fs.writeFileSync(ruta, Buffer.from(wav));
      const texto = await transcribir(ruta);
      fs.rmSync(ruta, { force: true });
      return texto;
    },

    async empezar() {
      if (activa) return;
      activa = true;
      vuelta++;
      criticoPendiente = null;   // un "si" de otra llamada no confirma nada
      cerebro.nuevaConversacion();
      cerebro.calentar();              // claude arranca mientras whisper carga
      aviso({ estado: 'conectando', texto: 'Conectando...' });
      try {
        await Promise.all([oido.iniciar(), boca.iniciar()]);
      } catch (e) {
        activa = false;
        traza('llamada: ' + e.message);
        aviso({ estado: 'error', texto: 'No pude abrir el oido o la voz.' });
        return;
      }
      if (!activa) return;
      aviso({ estado: 'escuchando', texto: 'Te escucho' });
    },

    terminar() {
      activa = false;
      vuelta++;
      cerebro.parar();
      cerebro.cerrar();
      if (!oidoCompartido) oido.cerrar();
      if (!bocaDada) boca.cerrar();
      aviso({ estado: 'colgado', texto: '' });
    },

    // Escucha una frase tuya y responde hablando por pedazos: cada frase de og
    // se entrega con decir(audio) apenas esta sintetizada. Devuelve el texto
    // completo de og, '' si no habia nada que responder, o null si la frenaste.
    async frase(wav, decir) {
      if (!activa) return '';
      const mia = vuelta;
      const vigente = () => activa && mia === vuelta;
      const ruta = path.join(tmp, `frase-${Date.now()}.wav`);
      fs.writeFileSync(ruta, Buffer.from(wav));
      aviso({ estado: 'pensando', texto: 'Entendiendo...' });
      const texto = await transcribir(ruta);
      fs.rmSync(ruta, { force: true });
      traza('llamada oyo: ' + texto);
      if (!vigente()) return '';
      return responder(texto, decir, mia);
    },

    // Lo mismo que frase(), pero con el texto ya escrito: lo que Davis dijo
    // despues de "Oye og" (ya lo transcribio el oido) o lo que dijo al
    // interrumpir a og.
    async fraseTexto(texto, decir) {
      if (!activa) return '';
      traza('llamada oyo (texto): ' + texto);
      return responder(String(texto || '').trim(), decir, vuelta);
    },
  };

  async function responder(texto, decir, mia) {
    const vigente = () => activa && mia === vuelta;
    if (texto.replace(/[^\p{L}]/gu, '').length < 2) { aviso({ estado: 'escuchando', texto: 'Te escucho' }); return ''; }
    aviso({ estado: 'pensando', texto: '"' + texto + '"', dijiste: texto });

    // -> true si de verdad se dijo (no la cortaron mientras se sintetizaba)
    const decirFijo = async (r) => {
      const audio = await sintetizar(r);
      if (!audio || !vigente()) return false;
      aviso({ estado: 'hablando', texto: r });
      decir(audio);
      return true;
    };

    // Modo critico por voz: lo que oye el microfono puede no ser Davis (un video,
    // la tele), asi que se confirma: "¿activo el modo critico?" "si", antes de 15 s.
    const pendiente = criticoPendiente && Date.now() < criticoPendiente.hasta ? criticoPendiente.accion : null;
    criticoPendiente = null;
    if (pendiente && esSi(texto)) {
      const r = critico.cambiar(pendiente).respuesta;
      await decirFijo(r);
      return r;
    }
    const d = critico.detectar(texto);
    if (d) {
      const pregunta = d.accion === 'activar' ? '¿Activo el modo critico?' : '¿Desactivo el modo critico?';
      // solo queda esperando el "si" si la pregunta llego a sonar
      if (await decirFijo(pregunta)) {
        criticoPendiente = { accion: d.accion, hasta: Date.now() + CONFIRMAR_MS };
        dichoUltimo = pregunta;   // para reconocer su eco
      }
      return pregunta;
    }

    // "empezar de cero": descarta todo lo leido, sin preguntarle a Claude
    if (esEmpezarDeCero(texto)) {
      cerebro.nuevaConversacion();
      cerebro.calentar();
      const r = 'Listo, empece de cero: no tengo nada leido.';
      await decirFijo(r);
      return r;
    }

    // Frases -> voz en orden: mientras una se sintetiza, la anterior ya suena
    const t0 = Date.now();
    let dicho = '';
    dichoUltimo = '';
    let cadena = Promise.resolve();
    const decirFrase = (f) => {
      cadena = cadena.then(async () => {
        if (!vigente()) return;
        const audio = await sintetizar(f);
        if (!audio || !vigente()) return;
        if (!dicho) traza(`llamada: primera frase sonando a los ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        dicho += (dicho ? ' ' : '') + f;
        dichoUltimo = dicho;
        aviso({ estado: 'hablando', texto: dicho });
        decir(audio);
      });
    };
    const cortador = crearCortador(decirFrase);

    const respuesta = await cerebro.preguntar(texto, (delta) => { if (vigente()) cortador.push(delta); });
    if (respuesta === null || mia !== vuelta) {   // la frenaste a media idea
      traza('llamada: turno parado');
      if (activa) aviso({ estado: 'escuchando', texto: 'Te escucho' });
      return null;
    }
    cortador.fin();
    await cadena;
    // Si no llego nada a pedazos (por ejemplo, el aviso de que falta la
    // sesion de Claude), se dice la respuesta entera de una vez.
    if (!dicho && respuesta && vigente()) {
      decirFrase(respuesta);
      await cadena;
    }
    traza('llamada responde: ' + String(respuesta).slice(0, 200));
    alTerminarTurno('voz');
    return respuesta;
  }
}

module.exports = { crearLlamada };
