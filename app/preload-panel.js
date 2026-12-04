const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('og', {
  ajustes: () => ipcRenderer.invoke('ajustes'),
  ajustar: (cambios) => ipcRenderer.send('ajustar', cambios),
  saludar: () => ipcRenderer.send('saludar'),
  salir: () => ipcRenderer.send('salir'),
  abrirChat: () => ipcRenderer.send('abrir-chat'),
  llamada: (on) => ipcRenderer.send('llamada', on),
  enLlamada: () => ipcRenderer.invoke('en-llamada'),
  alEstadoLlamada: (fn) => ipcRenderer.on('estado-llamada', (_e, x) => fn(x)),
});
