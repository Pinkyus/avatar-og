// Interrumpir a og mientras habla (spec 2026-11-23: "si Davis le habla
// mientras og esta hablando, og se calla y lo escucha").
//
// El problema es el eco: por los parlantes og se oye a si misma. Por eso:
//   1. crearDetectorVoz (en la ventana): compara el nivel del microfono con el
//      nivel de lo que og esta sonando y aprende cuanto eco llega (con
//      audifonos ~0). Solo avisa "inicio" cuando hay voz CLARAMENTE por encima
//      del eco durante >= 250 ms, y "fin" tras 600 ms de silencio (o 8 s).
//   2. Mientras se transcribe, og baja el volumen (no se calla todavia).
//   3. decidirInterrupcion (en main): con el texto de Whisper decide
//        'parar'      dijo una palabra de freno: og se calla y escucha
//        'seguir-con' dijo otra cosa: og se calla y lo toma como su pregunta
//        'ignorar'    era el eco de og (o nada): vuelve el volumen
// Sirve en Node (module.exports) y en la ventana (window.Interrumpir).
(function (raiz) {
  'use strict';

  function crearDetectorVoz({ umbralMin = 0.02, gananciaInicial = 0.4, minVozMs = 250, silencioFinMs = 600, maxMs = 8000, refractarioMs = 300 } = {}) {
    let g = gananciaInicial;            // cuanto de la salida vuelve por el microfono
    let salidas = [0, 0, 0];            // el eco llega un poco despues: maximo de los ultimos bloques
    let vozMs = 0, silMs = 0, durMs = 0, enVoz = false, quietoMs = refractarioMs;

    function reiniciar() { vozMs = 0; silMs = 0; durMs = 0; enVoz = false; quietoMs = refractarioMs; }

    // piso: umbral minimo segun el ruido de la pieza (lo aprende la ventana)
    function procesar({ mic, salida, ms, piso = 0 }) {
      salidas.push(salida); salidas.shift();
      const sal = Math.max(...salidas);
      const umbral = Math.max(umbralMin, piso, sal * g * 2.5 + 0.004);
      const hay = mic > umbral;
      if (!enVoz) {
        // aprender el eco solo con lo que parece eco (no con la voz de Davis)
        if (sal > 0.01 && !hay) {
          const r = mic / sal;
          if (r < g * 2) g = g * 0.9 + r * 0.1;
        }
        if (hay && quietoMs >= refractarioMs) {
          vozMs += ms;
          if (vozMs >= minVozMs) { enVoz = true; silMs = 0; durMs = vozMs; return 'inicio'; }
        } else {
          vozMs = 0;
          quietoMs = hay ? 0 : quietoMs + ms;
        }
        return null;
      }
      durMs += ms;
      silMs = hay ? 0 : silMs + ms;
      if (silMs >= silencioFinMs || durMs >= maxMs) {
        enVoz = false; vozMs = 0; quietoMs = hay ? 0 : silMs;
        return 'fin';
      }
      return null;
    }

    return { procesar, reiniciar, get ganancia() { return g; }, get enVoz() { return enVoz; } };
  }

  const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const palabras = (t) => (sinTildes(t).match(/[a-zñ]+/g) || []).filter((p) => p.length >= 3);

  // Lo que oyo es lo que og misma estaba diciendo (o no se entendio nada)
  function esEco(texto, dicho) {
    const ps = palabras(texto);
    if (!ps.length) return true;
    const de = new Set(palabras(dicho));
    const dentro = ps.filter((p) => de.has(p)).length;
    return dentro / ps.length >= 0.6;
  }

  function decidirInterrupcion(texto, dicho, esParar) {
    if (esParar && esParar(texto)) return 'parar';
    if (esEco(texto, dicho)) return 'ignorar';
    return 'seguir-con';
  }

  const api = { crearDetectorVoz, esEco, decidirInterrupcion };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Interrumpir = api;
})(typeof window !== 'undefined' ? window : globalThis);
