const { contextBridge, ipcRenderer } = require('electron')
async function invoke(channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args)
  if (result.error) throw Error(result.error)
  return result.data
}
contextBridge.exposeInMainWorld('desktop', {
  updateStatus: () => invoke('update:status'),
  checkUpdate: () => invoke('update:check'),
  downloadUpdate: () => invoke('update:download'),
  installUpdate: () => invoke('update:install'),
  openReleases: () => invoke('update:releases'),
  onUpdate: (fn) => ipcRenderer.on('update:state', (_, state) => fn(state)),
  validateSources: (rows) => invoke('sources:validate', rows),
  exportSources: (rows) => invoke('sources:export', rows),
  sourceWebsite: () => invoke('sources:site'),
  searchBooks: (id, source, options) => invoke('online:search', id, source, options),
  bookDetails: (token) => invoke('online:detail', token),
  download: (id, token) => invoke('online:download', id, token),
  cancel: (id) => invoke('online:cancel', id),
  onProgress: (fn) => ipcRenderer.on('online:progress', (_, info) => fn(info)),
  scan: (options) => ipcRenderer.invoke('scan', options),
  folder: () => ipcRenderer.invoke('folder'),
  minimize: () => ipcRenderer.send('minimize'),
  fullscreen: () => ipcRenderer.send('fullscreen'),
  theme: (light) => ipcRenderer.send('theme', light),
  compact: (enabled) => ipcRenderer.send('compact', enabled),
})
