const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  shell,
} = require('electron');
const { pathToFileURL } = require('url');

const logger = require('./utils/logger.cjs');
const dbManager = require('./db/connection.cjs');
const authService = require('./services/authService.cjs');
const plannerService = require('./services/plannerService.cjs');
const backupService = require('./services/backupService.cjs');
const { registerAllIpcHandlers } = require('./ipc/handlers.cjs');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'planner-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const isDev = !app.isPackaged;
let mainWindow = null;
let isQuitting = false;
let backupTimer = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getAppIconPath() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(process.resourcesPath || '', 'build', 'icon.ico'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return undefined;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'Digital Planner',
    backgroundColor: '#FFFDF5',
    icon: getAppIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: true,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Security: disallow arbitrary navigations & popups inside app window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
    if (isDev && url.startsWith(devUrl)) return;
    if (!isDev && url.startsWith('file://')) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
  });

  // Flush unsaved debounced edits before closing
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    isQuitting = true;

    let finished = false;
    const finishClose = () => {
      if (finished) return;
      finished = true;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.destroy();
      }
    };

    const fallbackTimer = setTimeout(finishClose, 1200);
    ipcMain.once('app:ready-to-close', () => {
      clearTimeout(fallbackTimer);
      finishClose();
    });

    try {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:before-close');
      } else {
        clearTimeout(fallbackTimer);
        finishClose();
      }
    } catch {
      clearTimeout(fallbackTimer);
      finishClose();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.digitalplanner.desktop');

  const userDataDir = app.getPath('userData');
  logger.init(path.join(userDataDir, 'logs'));
  logger.info('Starting Digital Planner desktop app', {
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    userDataDir,
  });

  try {
    dbManager.init(userDataDir);
    authService.init({
      safeStorageAdapter: safeStorage,
      dataDir: dbManager.getPaths().dataDir,
    });
  } catch (err) {
    logger.error('Startup initialization failed', { error: err.message });
    dialog.showErrorBox(
      'Digital Planner Startup Error',
      `Failed to open your local planner database.\n\n${err.message}\n\nData directory: ${userDataDir}`
    );
    app.quit();
    return;
  }

  // Custom protocol to safely serve user attachment files inside userData/attachments
  protocol.handle('planner-media', (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname !== 'attachments') {
        return new Response('Forbidden', { status: 403 });
      }
      const rawName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      const fullPath = plannerService.getAttachmentPath(rawName);
      if (!fs.existsSync(fullPath)) {
        return new Response('Not Found', { status: 404 });
      }
      return net.fetch(pathToFileURL(fullPath).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  registerAllIpcHandlers(() => mainWindow);
  createWindow();

  // Auto-backup scheduler (only runs when profile exists & auto backup is enabled)
  setTimeout(() => {
    if (authService.getProfileRow()) {
      backupService.runScheduledBackupIfDue().catch((err) => {
        logger.warn('Scheduled auto-backup failed', { error: err.message });
      });
    }
  }, 10000);

  backupTimer = setInterval(() => {
    if (authService.getProfileRow()) {
      backupService.runScheduledBackupIfDue().catch((err) => {
        logger.warn('Periodic auto-backup failed', { error: err.message });
      });
    }
  }, 12 * 60 * 60 * 1000);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
  dbManager.close();
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught main-process exception', { error: err.message, stack: err.stack });
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled main-process rejection', { reason: String(reason) });
});
