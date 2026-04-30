const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

let mainWindow;

// Función para crear ventana principal
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js')
    },
    autoHideMenuBar: true,
    title: 'Sistema Médico'
  });

  mainWindow.loadURL('http://localhost:3000/nav.html');

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Opcional: Remover menú en producción
  if (process.env.NODE_ENV === 'production') {
    mainWindow.removeMenu();
  }
}

// Función para crear ventana externa (Turnos)
function createExternalWindow(filePath) {
  const externalWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    },
    autoHideMenuBar: true,
    title: 'Turnos - Sistema Médico'
  });

  externalWindow.loadURL(filePath);

  // Opcional: Configuración específica para ventana de Turnos
  externalWindow.on('closed', () => {
    // Lógica adicional si es necesario
  });
}

// Configuración de la aplicación
app.whenReady().then(() => {
  createMainWindow();

  // Manejador para abrir ventana externa
  ipcMain.on('open-external-window', (_, filePath) => {
    createExternalWindow(filePath);
  });

  // Evento para macOS
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

// Cerrar aplicación cuando todas las ventanas estén cerradas (excepto en macOS)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Manejo de errores globales (opcional)
process.on('uncaughtException', (error) => {
  console.error('Error no capturado:', error);
});