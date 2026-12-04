// "Oye og": la maquina de estados que decide cuando el oido escucha, cuando se
// muestra og y cuando se vuelve a esconder sola. Sin Electron: main.js le pasa
// las funciones que hacen cosas, y las pruebas le pasan un reloj falso.
//
// Modos (para la bandeja y el chip de la ventana):
//   escuchando   el oido espera "Oye og" / "Hey og"
//   conversando  og esta en una llamada (despertada por voz o abierta a mano)
//   pausado      Davis la pauso por un rato (hasta = cuando vuelve)
//   apagado      Davis apago el "Oye og"
//
// Reglas (spec 2026-11-23):
//   - Al despertar: ventana al centro, llamada, el oido se calla (la ventana ya oye).
//   - Despues de que og responde: 5 s sin voz -> se esconde. Si Davis habla, sigue.
//   - Tras "Oye og" a secas espera 8 s la primera frase (decision del plan).
//   - Si Davis toca la ventana (tecla o clic) ya no se esconde sola.
'use strict';

function crearDespertar({
  reloj = { ahora: Date.now, setTimeout, clearTimeout },
  mostrar, esconder, empezarLlamada, terminarLlamada, oidoEscuchar, mandarTexto,
  puedeEsconder = () => true, alCambiar = () => {}, traza = () => {},
  esperaPrimera = 8000, esperaDespues = 5000,
}) {
  let encendido = false;
  let pausaHasta = null, timerPausa = null;
  let sesion = null;              // conversacion despertada por voz: { auto: bool }
  let llamadaManual = false;
  let piensa = false;
  let timer = null;
  let oidoActual = null;
  let modoAvisado = null;

  const enLlamada = () => Boolean(sesion) || llamadaManual;

  function estado() {
    if (enLlamada()) return { modo: 'conversando', porVoz: Boolean(sesion) };
    if (!encendido) return { modo: 'apagado' };
    if (pausaHasta !== null) return { modo: 'pausado', hasta: pausaHasta };
    return { modo: 'escuchando' };
  }

  function actualizar() {
    const debe = encendido && pausaHasta === null && !enLlamada();
    if (debe !== oidoActual) { oidoActual = debe; oidoEscuchar(debe); }
    const e = estado();
    if (e.modo !== modoAvisado) { modoAvisado = e.modo; alCambiar(e); }
  }

  function limpiarTimer() { if (timer !== null) { reloj.clearTimeout(timer); timer = null; } }

  function contar(ms) {
    limpiarTimer();
    if (!sesion || !sesion.auto || piensa) return;
    timer = reloj.setTimeout(vencio, ms);
  }

  function vencio() {
    timer = null;
    if (!sesion || !sesion.auto || piensa) return;
    if (!puedeEsconder()) { contar(esperaDespues); return; }   // accion pendiente o audio sonando
    traza('despertar: sin voz, me escondo');
    sesion = null;
    terminarLlamada();
    esconder();
    actualizar();
  }

  return {
    estado,
    encender() { encendido = true; actualizar(); },
    apagar() { encendido = false; actualizar(); },
    pausar(ms) {
      if (timerPausa !== null) reloj.clearTimeout(timerPausa);
      pausaHasta = reloj.ahora() + ms;
      timerPausa = reloj.setTimeout(() => { timerPausa = null; pausaHasta = null; actualizar(); }, ms);
      actualizar();
    },
    reanudar() {
      if (timerPausa !== null) { reloj.clearTimeout(timerPausa); timerPausa = null; }
      pausaHasta = null;
      actualizar();
    },

    alDespertar({ resto = '' } = {}) {
      if (estado().modo !== 'escuchando') return false;
      sesion = { auto: true };
      piensa = false;
      mostrar();
      empezarLlamada();
      actualizar();
      if (resto && resto.trim()) mandarTexto(resto.trim());
      else contar(esperaPrimera);
      return true;
    },

    // og termino de decir su respuesta (la cola de audio quedo vacia)
    terminoDeHablar() { if (!piensa) contar(esperaDespues); },
    // Davis empezo a decir algo: no esconder
    vozEmpezo() { limpiarTimer(); },
    // lo que dijo era ruido o vacio: se vuelve a contar
    fraseDescartada() { contar(esperaDespues); },
    pensando(v) { piensa = Boolean(v); if (piensa) limpiarTimer(); },
    usuarioActivo() { if (sesion) { sesion.auto = false; limpiarTimer(); } },

    llamadaEmpezo() { if (!sesion) { llamadaManual = true; actualizar(); } },
    // la llamada termino por lo que sea (colgo, error, cerro la ventana)
    llamadaTermino() {
      limpiarTimer();
      sesion = null;
      llamadaManual = false;
      piensa = false;
      actualizar();
    },
  };
}

module.exports = { crearDespertar };
