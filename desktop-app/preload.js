// Preload bridge exposed to the renderer. The main process owns the network
// and the filesystem; no Node API crosses the context boundary.
//
// Preload scripts run as sandboxed CommonJS regardless of the package's
// `"type": "module"`, so this file uses `require`, not ESM imports.
const { contextBridge, ipcRenderer } = require('electron');

let moveProgressCallback = null;

ipcRenderer.on('luker:data-move-progress', (_event, progress) => {
    if (typeof moveProgressCallback === 'function') {
        moveProgressCallback(progress);
    }
});

contextBridge.exposeInMainWorld('LukerDesktop', {
    platform: process.platform,
    arch: process.arch,
    installFlavour: ipcRenderer.sendSync('luker:install-flavour'),
    getDataDirectory: () => ipcRenderer.invoke('luker:get-data-directory'),
    chooseDataDirectory: () => ipcRenderer.invoke('luker:choose-data-directory'),
    getStartupFailure: () => ipcRenderer.invoke('luker:get-startup-failure'),
    retryStartup: (options) => ipcRenderer.invoke('luker:retry-startup', options),
    openStartupDataDirectory: () => ipcRenderer.invoke('luker:open-startup-data-directory'),
    setOpenExternalLinksInBrowser: (enabled) => ipcRenderer.invoke('luker:external-link-policy', Boolean(enabled)),
    onDataMoveProgress: (callback) => {
        moveProgressCallback = callback;
    },
});
