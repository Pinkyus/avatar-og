// Puente entre la ventana de og (og.html) y main.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('og', {
  // todo lo que main.js le avisa a la ventana (estados, audio, tarjetas, diario...)
  alRecibir: (fn) => ipcRenderer.on('og', (_e, msg) => fn(msg)),

  // chat escrito
  historial: () => ipcRenderer.invoke('chat-historial'),
  preguntar: (texto) => ipcRenderer.invoke('chat-preguntar', texto),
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
  aprobarSpec: (ruta, rel) => ipcRenderer.invoke('aprobar-spec', { ruta, rel }),

  // ajustes y ventanas
  ajustes: () => ipcRenderer.invoke('ajustes'),
  ajustar: (cambios) => ipcRenderer.send('ajustar', cambios),
  abrirTablero: () => ipcRenderer.send('abrir-tablero'),
  salir: () => ipcRenderer.send('salir'),
});
