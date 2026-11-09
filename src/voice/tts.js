// Text-to-speech through the edge-tts CLI (runs in MAIN). Needs internet.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VOICE = process.env.BMO_VOICE || 'en-GB-MaisieNeural';
const RATE = process.env.BMO_VOICE_RATE || '+25%';
const PITCH = '+15Hz';

// edge-tts is often installed in a conda/pip bin dir that isn't on Electron's PATH.
function findEdgeTts() {
  if (process.env.BMO_EDGE_TTS) return process.env.BMO_EDGE_TTS;
  const home = os.homedir();
  const dirs = [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(home, '.local', 'bin'),
    path.join(home, 'miniconda3', 'bin'),
    path.join(home, 'anaconda3', 'bin'),
  ];
  for (const d of dirs) {
    const p = path.join(d, process.platform === 'win32' ? 'edge-tts.exe' : 'edge-tts');
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* keep looking */ }
  }
  return null;
}

const bin = findEdgeTts();
let counter = 0;

function status() {
  return bin ? { ok: true, voice: VOICE } : { ok: false, error: 'edge-tts not found (pip install edge-tts)' };
}

/** Synthesize one line. Resolves with the MP3 bytes (Buffer). */
function speak(text) {
  if (!bin) return Promise.reject(new Error('edge-tts not found'));
  const out = path.join(os.tmpdir(), `bmo-tts-${process.pid}-${counter++}.mp3`);
  const args = [`--voice=${VOICE}`, `--rate=${RATE}`, `--pitch=${PITCH}`, `--text=${text}`, `--write-media=${out}`];
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 15000 }, (err, _stdout, stderr) => {
      if (err) {
        fs.rm(out, { force: true }, () => {});
        return reject(new Error(`edge-tts failed: ${(stderr || err.message).trim().split('\n').pop()}`));
      }
      fs.readFile(out, (readErr, data) => {
        fs.rm(out, { force: true }, () => {});
        readErr ? reject(readErr) : resolve(data);
      });
    });
  });
}

module.exports = { status, speak, VOICE };
