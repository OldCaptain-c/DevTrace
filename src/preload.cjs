const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  scan: (options) => ipcRenderer.invoke('scan', options),
  folder: () => ipcRenderer.invoke('folder'),
  minimize: () => ipcRenderer.send('minimize'),
  fullscreen: () => ipcRenderer.send('fullscreen'),
  theme: (light) => ipcRenderer.send('theme', light),
  compact: (enabled) => ipcRenderer.send('compact', enabled),
})
