// Windows desktop shell. The built site is served from http://localhost so that
// Firebase Auth, IndexedDB and the camera behave as they do in a browser.
const { app, BrowserWindow, Menu, dialog, session, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// The port must never change: saved local data is tied to the origin.
const PORT = 47831;
const ORIGIN = `http://localhost:${PORT}`;
const ROOT = path.join(__dirname, '..', 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

let mainWindow = null;

function serve(req, res) {
  let file = path.join(ROOT, 'index.html');
  try {
    const pathname = decodeURIComponent(new URL(req.url, ORIGIN).pathname);
    const candidate = path.join(ROOT, pathname);
    if (candidate.startsWith(ROOT + path.sep) && fs.statSync(candidate).isFile()) file = candidate;
  } catch {
    // unknown route: fall back to index.html
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

function isInside(url) {
  return url === 'about:blank' || url.startsWith(`${ORIGIN}/`);
}

function isAuthPopup(url) {
  return /^https:\/\/([a-z0-9-]+\.firebaseapp\.com\/__\/auth\/|accounts\.google\.com\/)/.test(url);
}

function openExternal(url) {
  if (/^(https?|mailto|tel|whatsapp):/i.test(url)) void shell.openExternal(url);
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (isInside(url) || isAuthPopup(url)) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true } };
    }
    openExternal(url);
    return { action: 'deny' };
  });
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 600,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isInside(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  void mainWindow.loadURL(`${ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|almakhzan)[^ ]*/gi, '');
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([{ role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }])
    );
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
      callback(
        contents.getURL().startsWith(`${ORIGIN}/`) &&
          ['media', 'clipboard-sanitized-write', 'clipboard-read'].includes(permission)
      );
    });
    const server = http.createServer(serve);
    server.on('error', (err) => {
      dialog.showErrorBox('تعذر تشغيل البرنامج', `المنفذ ${PORT} مستخدم.\n${err.message}`);
      app.quit();
    });
    server.listen(PORT, '127.0.0.1', createWindow);
  });
  app.on('window-all-closed', () => app.quit());
}
