const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('puente', {
  alRecibir: (fn) => ipcRenderer.on('og', (_e, msg) => fn(msg)),
  arrastre: (activo) => ipcRenderer.send('arrastre', activo),
  frase: (wav) => ipcRenderer.send('frase', wav),
  interrupcion: (wav) => ipcRenderer.send('interrupcion', wav),
  terminoDeHablar: () => ipcRenderer.send('termino-de-hablar'),
});
