const { contextBridge, ipcRenderer } = require('electron');

// Exponemos de forma segura la API de Electron al renderer
contextBridge.exposeInMainWorld('electronAPI', {
    // Para abrir ventana externa (Turnos)
    openExternalWindow: (filePath) => {
        ipcRenderer.send('open-external-window', filePath);
    },

    // Para recibir mensajes del main process (opcional)
    on: (channel, callback) => {
        const validChannels = ['notification']; // Ejemplo: canales permitidos
        if (validChannels.includes(channel)) {
            ipcRenderer.on(channel, (event, ...args) => callback(...args));
        }
    },

    // Para enviar mensajes al main process (opcional)
    send: (channel, data) => {
        const validChannels = ['log', 'update-preference']; // Ejemplo: canales permitidos
        if (validChannels.includes(channel)) {
            ipcRenderer.send(channel, data);
        }
    }
});

// Bloqueamos acceso a APIs no expuestas (seguridad adicional)
contextBridge.exposeInMainWorld('electron', {
    doNotUse: '¡Usa electronAPI en su lugar!'
});