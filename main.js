// Electron main process: creates the BMO window and hosts the LLM bridge.
const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const ollama = require('./src/llm/ollama');
const tts = require('./src/voice/tts');
const stt = require('./src/voice/stt');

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

app.whenReady().then(() => {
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
