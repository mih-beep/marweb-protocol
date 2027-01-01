// The window of MARWEB. The engine runs apart, in its own process, so a long
// reading never freezes the window. Only its address on 127.0.0.1 is loaded here.
const { app, BrowserWindow, dialog, shell, utilityProcess } = require('electron');
const { join } = require('node:path');

let engine = null;
let window = null;
let address = null;
let leaving = false;

function fail(reason) {
  dialog.showErrorBox('MARWEB', reason);
  app.exit(1);
}

function openWindow() {
  window = new BrowserWindow({
    width: 900,
    height: 760,
    title: 'MARWEB',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Pages of the web open in the user's browser, never in this window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== new URL(address).origin) event.preventDefault();
  });
  window.on('closed', () => (window = null));
  void window.loadURL(address);
}

function startEngine() {
  engine = utilityProcess.fork(join(__dirname, 'engine.mjs'), [], {
    serviceName: 'MARWEB engine',
    env: { ...process.env, MARWEB_HOME: join(app.getPath('userData'), 'data') },
  });
  engine.on('message', (message) => {
    if (message.error) return fail(message.error);
    address = message.url;
    openWindow();
  });
  engine.on('exit', () => {
    engine = null;
    if (leaving) app.quit();
    else fail('The MARWEB engine stopped.');
  });
}

// One instance only: two must not read into the same folder.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  // The engine saves before the application leaves.
  app.on('before-quit', (event) => {
    if (!engine || leaving) return;
    leaving = true;
    event.preventDefault();
    engine.postMessage('stop');
    setTimeout(() => app.exit(0), 5000);
  });
  void app.whenReady().then(startEngine);
}
