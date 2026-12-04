// Puente entre el tablero (tablero.html) y main.js. Solo lectura, salvo
// cancelar una corrida, aprobar una spec y abrir una carpeta.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tablero', {
  datos: () => ipcRenderer.invoke('tablero-datos'),
  eventos: (id) => ipcRenderer.invoke('tablero-eventos', id),
  cancelar: (id) => ipcRenderer.invoke('tablero-cancelar', id),
  aprobar: (ruta, rel) => ipcRenderer.invoke('tablero-aprobar', { ruta, rel }),
  abrir: (ruta) => ipcRenderer.invoke('tablero-abrir', ruta),
  alCambiar: (fn) => ipcRenderer.on('tablero-cambio', () => fn()),
});
