const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('solar', {
  issResolve: () => ipcRenderer.invoke('iss:resolve'),
  live: (url, opts) => ipcRenderer.invoke('live:fetch', url, opts || {}),
  prefs: { all: () => ipcRenderer.sendSync('prefs:all'), set: (key, val) => ipcRenderer.send('prefs:set', key, val) },
  hd: {
    status: () => ipcRenderer.invoke('hd:status'),
    download: (files) => ipcRenderer.invoke('hd:download', files),
    onProgress: (cb) => { ipcRenderer.removeAllListeners('hd:progress'); ipcRenderer.on('hd:progress', (_e, p) => cb(p)); },
  },
});
