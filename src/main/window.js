// BMO's window and tray icon. Closing the window hides BMO in the tray (when there is one).
const { app, BrowserWindow, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const settings = require('./settings');

const ROOT = path.join(__dirname, '..', '..'); // the project folder (assets/)

let win = null;
let tray = null;
let quitting = false;
const onClosed = []; // called when the window is gone for good

function createWindow() {
  win = new BrowserWindow({
    width: 460,
    height: 780,
    minWidth: 380,
    minHeight: 640,
    title: 'BMO',
    icon: path.join(ROOT, 'assets', 'icon.png'),
    backgroundColor: '#1b2a33',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // timers, alarms and music keep running while hidden in the tray
    },
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Closing the window only hides BMO when the tray icon is there to bring it back.
  win.on('close', (e) => {
    if (quitting || !tray || !settings.get().closeToTray) return;
    e.preventDefault();
    win.hide();
  });
  // The page's document.hidden doesn't change when the window hides: tell it ourselves.
  win.on('show', () => { updateTray(); win.webContents.send('app:command', 'shown'); });
  win.on('hide', () => { updateTray(); win.webContents.send('app:command', 'hidden'); });
  win.on('closed', () => { win = null; onClosed.forEach((fn) => fn()); });
  return win;
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Sends a message to the page, if the window is still there. */
function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

// ---------- tray ----------
// Click: show/hide BMO. Menu: show/hide, settings, quit.

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray.png')));
  } catch (err) {
    console.warn('[BMO] no tray icon:', err.message); // closing the window will quit
    tray = null;
    return;
  }
  tray.setToolTip('BMO');
  tray.on('click', () => (win?.isVisible() && win.isFocused() ? win.hide() : showWindow()));
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const visible = !!win?.isVisible();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: visible ? 'Hide BMO' : 'Show BMO', click: () => (visible ? win.hide() : showWindow()) },
    { label: 'Settings...', click: () => { showWindow(); win.webContents.send('app:command', 'settings'); } },
    { type: 'separator' },
    { label: 'Quit BMO', click: () => { quitting = true; app.quit(); } },
  ]));
}

module.exports = {
  createWindow,
  createTray,
  showWindow,
  send,
  getWin: () => win,
  setQuitting: () => { quitting = true; },
  onWindowClosed: (fn) => onClosed.push(fn),
};
