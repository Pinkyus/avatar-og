const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('og', {
  historial: () => ipcRenderer.invoke('chat-historial'),
  preguntar: (texto) => ipcRenderer.invoke('chat-preguntar', texto),
  nuevaConversacion: () => ipcRenderer.send('chat-nueva'),
  // El diario cambia cuando hablas por Telegram o por la llamada: el chat se entera
  alDiario: (fn) => ipcRenderer.on('chat-diario', (_e, x) => fn(x)),
});
