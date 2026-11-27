const { contextBridge, ipcRenderer } = require('electron');

// Bridge between the Vandirium web app and the desktop agent.
// Only the trusted Vandirium origin can call these channels;
// main.js validates event.senderFrame.url on every handler.
contextBridge.exposeInMainWorld('vandiriumDesktop', {
  version: '1.0.0',
  getCapabilities: () => ipcRenderer.invoke('vandirium:get-capabilities'),
  executeAction: (action) => ipcRenderer.invoke('vandirium:execute-action', action),
  abort: () => ipcRenderer.invoke('vandirium:abort'),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('vandirium:status', listener);
    return () => ipcRenderer.removeListener('vandirium:status', listener);
  }
});
