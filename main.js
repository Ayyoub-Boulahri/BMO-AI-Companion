// Electron main process: creates the BMO window and hosts the LLM bridge.
const { app, BrowserWindow, ipcMain, session, protocol, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const ollama = require('./src/llm/ollama');
const tts = require('./src/voice/tts');
const stt = require('./src/voice/stt');
const weather = require('./src/modules/weather');
const music = require('./src/modules/music');

// Music reaches the renderer as bmo-media://local/<n> or bmo-media://deezer/<id>.
// CORS headers let the renderer's WebAudio analyser read the samples (visualizer).
protocol.registerSchemesAsPrivileged([
  { scheme: 'bmo-media', privileges: { standard: true, secure: true, stream: true, corsEnabled: true, supportFetchAPI: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 460,
    height: 780,
    minWidth: 380,
    minHeight: 640,
    title: 'BMO',
    backgroundColor: '#1b2a33',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  return win;
}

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
ipcMain.handle('tts:speak', (_e, text) => tts.speak(String(text).slice(0, 1000)));

// ---------- STT IPC ----------
// stt:status          -> { ok, ready, model?, error? }
// stt:transcribe pcm  -> text (pcm = mono 16 kHz float32 bytes, max 60s)
ipcMain.handle('stt:status', () => stt.status());
ipcMain.handle('stt:transcribe', (_e, pcm) => {
  if (!(pcm instanceof Uint8Array) || pcm.byteLength > 16000 * 4 * 60) throw new Error('bad audio');
  return stt.transcribe(pcm);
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

app.whenReady().then(() => {
  protocol.handle('bmo-media', serveMedia);
  // The microphone is the only permission BMO needs (push-to-talk).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(permission === 'media' && (details.mediaTypes || []).every((t) => t === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  stt.start(); // load the speech model in the background
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => stt.stop());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
