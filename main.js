// Electron main process: creates the BMO window and tray icon, and hosts the IPC bridge.
const { app, BrowserWindow, ipcMain, session, protocol, net, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const settings = require('./src/settings');
const ollama = require('./src/llm/ollama');
const tts = require('./src/voice/tts');
const stt = require('./src/voice/stt');
const weather = require('./src/modules/weather');
const music = require('./src/modules/music');
const pc = require('./src/modules/pc');
const web = require('./src/modules/web');
const telemetry = require('./src/telemetry');
const alerts = require('./src/modules/alerts');

// Music reaches the renderer as bmo-media://local/<n> or bmo-media://deezer/<id>.
// CORS headers let the renderer's WebAudio analyser read the samples (visualizer).
protocol.registerSchemesAsPrivileged([
  { scheme: 'bmo-media', privileges: { standard: true, secure: true, stream: true, corsEnabled: true, supportFetchAPI: true } },
]);

let win = null;
let tray = null;
let quitting = false;

function createWindow() {
  win = new BrowserWindow({
    width: 460,
    height: 780,
    minWidth: 380,
    minHeight: 640,
    title: 'BMO',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: '#1b2a33',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // timers, alarms and music keep running while hidden in the tray
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // Closing the window only hides BMO when the tray icon is there to bring it back.
  win.on('close', (e) => {
    if (quitting || !tray || !settings.get().closeToTray) return;
    e.preventDefault();
    win.hide();
  });
  // The page's document.hidden doesn't change when the window hides: tell it ourselves.
  win.on('show', () => { updateTray(); win.webContents.send('app:command', 'shown'); });
  win.on('hide', () => { updateTray(); win.webContents.send('app:command', 'hidden'); });
  win.on('closed', () => { win = null; web.close(); }); // the hidden search window must not keep BMO running
  return win;
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ---------- tray ----------
// Click: show/hide BMO. Menu: show/hide, settings, quit.

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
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

// ---------- settings IPC ----------
// settings:get        -> settings + { voices, modelForced }
// settings:set patch  -> settings (invalid keys/values are ignored)
// app:show            -> brings the window back (alarm ringing while BMO is in the tray)
const settingsView = () => ({ ...settings.get(), voices: settings.VOICES, modelForced: process.env.BMO_MODEL || '' });
ipcMain.handle('settings:get', settingsView);
ipcMain.handle('settings:set', (_e, patch) => {
  settings.set(patch);
  return settingsView();
});
ipcMain.on('app:show', showWindow);
settings.onChange((changed) => {
  if (changed.includes('model')) ollama.reset();
});

// ---------- LLM IPC ----------
// llm:status            -> { ok, model, models, error }
// llm:chat {id, messages} -> full text; streams 'llm:delta' {id, delta} to the sender
// llm:abort id          -> cancels a running chat
const running = new Map();

ipcMain.handle('llm:status', () => ollama.status());

ipcMain.handle('llm:chat', async (event, { id, messages }) => {
  const ctrl = new AbortController();
  running.set(id, ctrl);
  try {
    return await ollama.chat({
      messages,
      signal: ctrl.signal,
      onDelta: (delta) => {
        if (!event.sender.isDestroyed()) event.sender.send('llm:delta', { id, delta });
      },
    });
  } catch (err) {
    if (ctrl.signal.aborted) return ''; // interrupted by a newer message: not an error
    throw err;
  } finally {
    running.delete(id);
  }
});

ipcMain.on('llm:abort', (_e, id) => running.get(id)?.abort());

// ---------- TTS IPC ----------
// tts:status      -> { ok, voice?, error? }
// tts:speak text  -> MP3 bytes
ipcMain.handle('tts:status', () => tts.status());
ipcMain.handle('tts:speak', (_e, text) => telemetry.timeVoice('tts', () => tts.speak(String(text).slice(0, 1000))));

// ---------- STT IPC ----------
// stt:status          -> { ok, ready, model?, error? }
// stt:transcribe pcm  -> text (pcm = mono 16 kHz float32 bytes, max 60s)
ipcMain.handle('stt:status', () => stt.status());
ipcMain.handle('stt:transcribe', (_e, pcm) => {
  if (!(pcm instanceof Uint8Array) || pcm.byteLength > 16000 * 4 * 60) throw new Error('bad audio');
  return telemetry.timeVoice('stt', () => stt.transcribe(pcm));
});

// ---------- modules IPC ----------
// weather:get place?   -> { place, country, temp, feels, desc, icon, ... } (no place = BMO_CITY)
// weather:defaultCity  -> BMO_CITY or ''
// music:find query     -> { source: 'local'|'deezer', title, artist, url } | null
// music:status         -> { dir, localCount }
ipcMain.handle('weather:get', (_e, place) => weather.get(place ? String(place).slice(0, 80) : ''));
ipcMain.handle('weather:defaultCity', () => weather.defaultCity());
ipcMain.handle('music:find', (_e, query) => music.find(String(query || '').slice(0, 120)));
ipcMain.handle('music:status', () => music.status());

// ---------- PC actions IPC ----------
// Fixed actions only (see src/modules/pc.js); each resolves { ok, kind, label, ... } or { ok: false, error }.
// pc:open what | pc:search query | pc:note text | pc:screenshot window? | pc:volume arg | pc:lock | pc:files folder
const str = (v, max = 200) => String(v ?? '').slice(0, max);
// safe(name, fn): never throws, and counts each run for the monitoring (name only, no arguments).
const safe = (name, fn) => async (...args) => {
  try {
    const result = await fn(...args);
    telemetry.action(name, result?.ok === false ? 'error' : 'ok');
    return result;
  } catch (err) {
    telemetry.action(name, 'error');
    telemetry.log.warn('pc', 'action failed', { action: name, error: err.message });
    return { ok: false, error: err.message };
  }
};
ipcMain.handle('pc:open', safe('open', (_e, what) => pc.open(str(what, 500))));
ipcMain.handle('pc:search', safe('search', (_e, q) => pc.search(str(q))));
ipcMain.handle('pc:note', safe('note', (_e, text) => pc.note(str(text, 500))));
ipcMain.handle('pc:screenshot', safe('screenshot', (_e, target) => pc.screenshot(win?.getBounds(), str(target, 80))));
ipcMain.handle('pc:volume', safe('volume', (_e, arg) => pc.volume(str(arg, 30))));
ipcMain.handle('pc:lock', safe('lock', () => pc.lock()));
ipcMain.handle('pc:files', safe('files', (_e, folder) => pc.files(str(folder, 500))));
// pc:notes | pc:status | pc:clipboardRead | pc:clipboardWrite text
// pc:close name really  (really=false only counts the windows, for BMO's "close it?" question)
ipcMain.handle('pc:notes', safe('notes', () => pc.readNotes()));
ipcMain.handle('pc:status', safe('status', () => pc.status()));
ipcMain.handle('pc:clipboardRead', safe('clipboardRead', () => pc.clipboardRead()));
ipcMain.handle('pc:clipboardWrite', safe('clipboardWrite', (_e, text) => pc.clipboardWrite(str(text, 5000))));
const ownXid = () => { try { return win ? win.getNativeWindowHandle().readUInt32LE(0) : 0; } catch { return 0; } };
ipcMain.handle('pc:close', safe('close', (_e, name, really) => pc.closeApp(str(name, 60), { really: really === true, ownXid: ownXid() })));
// pc:create 'file'|'folder' where name text -> a new file/folder in any folder of home (never overwrites)
ipcMain.handle('pc:create', safe('create', (_e, type, where, name, text) => {
  if (type === 'file') return pc.createFile(str(where, 500), str(name, 80), str(text, 5000));
  if (type === 'folder') return pc.createFolder(str(where, 500), str(name, 80));
  return { ok: false, error: 'unknown type' };
}));
// pc:find query | pc:read name | pc:write name text (adds at the end) | pc:openFile name   (see src/modules/pc.js)
ipcMain.handle('pc:find', safe('find', (_e, query) => pc.find(str(query, 80))));
ipcMain.handle('pc:read', safe('read', (_e, name) => pc.readText(str(name, 500))));
ipcMain.handle('pc:write', safe('write', (_e, name, text) => pc.writeFile(str(name, 500), str(text, 5000))));
ipcMain.handle('pc:openFile', safe('openFile', (_e, name) => pc.openFile(str(name, 500))));
// web:lookUp question home -> { ok, kind:'web', source, label, facts, url } (see src/modules/web.js)
// web:open url -> opens a source page in the browser (http(s) only)
ipcMain.handle('web:lookUp', safe('lookUp', (_e, question, home) => web.lookUp(str(question, 200), { home: str(home, 60) })));
ipcMain.handle('web:open', safe('openLink', (_e, url) => {
  const u = new URL(str(url, 2000));
  if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'not a web link' };
  require('electron').shell.openExternal(u.href);
  return { ok: true };
}));
ipcMain.handle('pc:reveal', safe('reveal', (_e, file) => {
  // shows a file BMO made, found or used in the file manager: only inside the home folder, never hidden folders
  const f = path.resolve(str(file, 500));
  if (!pc.inHome(f)) return { ok: false, error: 'not allowed' };
  require('electron').shell.showItemInFolder(f);
  return { ok: true };
}));

async function serveMedia(request) {
  const target = music.resolve(request.url);
  if (!target) return new Response('not found', { status: 404 });
  const res = await net.fetch(target.file ? pathToFileURL(target.file).href : target.url, {
    headers: request.headers.get('range') ? { range: request.headers.get('range') } : {},
  });
  const headers = new Headers(res.headers);
  headers.set('access-control-allow-origin', '*');
  return new Response(res.body, { status: res.status, headers });
}

// One BMO at a time: launching it again shows the running one (handy when it hides in the tray).
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', showWindow);

app.whenReady().then(() => {
  if (!primary) return;
  telemetry.init(); // only with OTEL_EXPORTER_OTLP_ENDPOINT (docker/bmo.sh start --monitoring)
  telemetry.observeComputer(() => pc.status()); // battery + CPU temperature, for the alerts
  telemetry.log.info('app', 'started', { version: app.getVersion() });
  settings.init(app.getPath('userData'));
  protocol.handle('bmo-media', serveMedia);
  // The microphone is the only permission BMO needs (push-to-talk).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(permission === 'media' && (details.mediaTypes || []).every((t) => t === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  stt.start(); // load the speech model in the background
  createWindow();
  createTray();
  // Monitoring alerts (only with BMO_ALERTMANAGER_URL): critical ones bring BMO out of the tray.
  win.webContents.once('did-finish-load', () => alerts.start((update) => {
    if (update.firing.some((a) => a.severity === 'critical')) showWindow();
    if (win && !win.isDestroyed()) win.webContents.send('alerts:update', update);
  }));
  setTimeout(web.warmUp, 8000); // open DuckDuckGo in the hidden search window, so the first search is quicker
  app.on('activate', showWindow);
});

app.on('before-quit', () => { quitting = true; });
app.on('will-quit', (event) => {
  stt.stop();
  alerts.stop();
  // With monitoring on, send the last metrics and logs before exiting.
  const flushing = telemetry.shutdown();
  if (flushing) {
    event.preventDefault();
    flushing.finally(() => app.exit(0));
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
