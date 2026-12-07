// tts:status          -> { ok, voice?, error? }
// tts:speak text      -> MP3 bytes
// stt:status          -> { ok, ready, model?, error? }
// stt:transcribe pcm  -> text (pcm = mono 16 kHz float32 bytes, max 60s)
const tts = require('./tts');
const stt = require('./stt');
const telemetry = require('../monitoring/telemetry');

function register({ ipcMain }) {
  ipcMain.handle('tts:status', () => tts.status());
  ipcMain.handle('tts:speak', (_e, text) => telemetry.timeVoice('tts', () => tts.speak(String(text).slice(0, 1000))));
  ipcMain.handle('stt:status', () => stt.status());
  ipcMain.handle('stt:transcribe', (_e, pcm) => {
    if (!(pcm instanceof Uint8Array) || pcm.byteLength > 16000 * 4 * 60) throw new Error('bad audio');
    return telemetry.timeVoice('stt', () => stt.transcribe(pcm));
  });
}

module.exports = { register };
