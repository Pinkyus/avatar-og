// Puente entre la ventana de og (og.html) y main.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('og', {
  // todo lo que main.js le avisa a la ventana (estados, audio, tarjetas, diario...)
  alRecibir: (fn) => ipcRenderer.on('og', (_e, msg) => fn(msg)),

  // chat escrito
  historial: () => ipcRenderer.invoke('chat-historial'),
  preguntar: (texto, sobre) => ipcRenderer.invoke('chat-preguntar', texto, sobre),   // sobre: lo elegido en el tablero {tipo, id}
  nuevaConversacion: () => ipcRenderer.send('chat-nueva'),

  // llamada
  llamada: (on) => ipcRenderer.send('llamada', on),
  frase: (wav) => ipcRenderer.send('frase', wav),
  interrupcion: (wav) => ipcRenderer.send('interrupcion', wav),
  parar: () => ipcRenderer.send('parar'),
  terminoDeHablar: () => ipcRenderer.send('termino-de-hablar'),
  vozEmpezo: () => ipcRenderer.send('voz-empezo'),
  usuarioActivo: () => ipcRenderer.send('usuario-activo'),

  // "Oye og": pausar (ms) o reanudar (0), voces y arranque con Windows
  pausarEscucha: (ms) => ipcRenderer.send('pausar-escucha', ms),
  voces: () => ipcRenderer.invoke('voces'),
  probarVoz: (voz) => ipcRenderer.invoke('probar-voz', voz),
  arranqueWindows: () => ipcRenderer.invoke('arranque-windows'),
  ponerArranqueWindows: (v) => ipcRenderer.send('arranque-windows', v),

  // tarjetas: cancelar una accion antes de que ocurra, aprobar una spec
  cancelarAccion: (id) => ipcRenderer.send('cancelar-accion', id),
  confirmarAccion: (id) => ipcRenderer.send('confirmar-accion', id),
  aprobarSpec: (ruta, rel, sha256) => ipcRenderer.invoke('aprobar-spec', { ruta, rel, sha256 }),

  // ajustes y ventanas
  ajustes: () => ipcRenderer.invoke('ajustes'),
  ajustar: (cambios) => ipcRenderer.send('ajustar', cambios),
  abrirTablero: () => ipcRenderer.send('abrir-tablero'),
  salir: () => ipcRenderer.send('salir'),
});

// El tablero (tablero.html) va dentro de esta ventana, en un iframe: este es su
// puente. Solo lectura, salvo cancelar una corrida, aprobar una spec y abrir una carpeta o el PR de una corrida.
contextBridge.exposeInMainWorld('tablero', {
  datos: () => ipcRenderer.invoke('tablero-datos'),
  eventos: (id) => ipcRenderer.invoke('tablero-eventos', id),
  cancelar: (id) => ipcRenderer.invoke('tablero-cancelar', id),
  aprobar: (ruta, rel, sha256) => ipcRenderer.invoke('tablero-aprobar', { ruta, rel, sha256 }),
  abrir: (ruta) => ipcRenderer.invoke('tablero-abrir', ruta),
  abrirPr: (id) => ipcRenderer.invoke('tablero-abrir-pr', id),
  alCambiar: (fn) => ipcRenderer.on('tablero-cambio', () => fn()),
});
