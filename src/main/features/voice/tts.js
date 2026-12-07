// Text-to-speech through the edge-tts CLI (runs in MAIN). Needs internet.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const settings = require('../../settings');

// Voice and speed come from the settings (defaults: BMO_VOICE / BMO_VOICE_RATE).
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

// Set by infra/docker/bmo.sh / bmo.ps1: edge-tts lives in that container and writes the MP3 to stdout.
const CONTAINER = process.env.BMO_VOICE_CONTAINER;
const bin = CONTAINER ? 'docker' : findEdgeTts();
let counter = 0;

function status() {
  const { voice, rate } = settings.get();
  return bin ? { ok: true, voice, rate } : { ok: false, error: 'edge-tts not found (pip install edge-tts)' };
}

/** "BMO" is said like the show's "Beemo", not spelled out B-M-O (the screen still shows BMO). */
function sayable(text) {
  return String(text).replace(/\bB\.?M\.?O\b/gi, 'Beemo');
}

/** Synthesize one line. Resolves with the MP3 bytes (Buffer). */
function speak(text) {
  if (!bin) return Promise.reject(new Error('edge-tts not found'));
  text = sayable(text);
  const voice = settings.get().voice;
  const args = [`--voice=${voice}`, `--rate=${settings.rateString()}`, `--pitch=${PITCH}`, `--text=${text}`];
  // edge-tts takes about as long as the speech: give long clips more time (~30 ms per character)
  const timeout = Math.min(90000, 15000 + text.length * 30);
  if (CONTAINER) {
    return new Promise((resolve, reject) => {
      const opts = { timeout, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 };
      execFile(bin, ['exec', CONTAINER, 'edge-tts', ...args, '--write-media=-'], opts, (err, stdout, stderr) => {
        if (err?.killed) return reject(new Error(`edge-tts timed out after ${Math.round(timeout / 1000)} s (${text.length} characters)`));
        if (err || !stdout.length) {
          const why = (String(stderr || '') || err?.message || 'no audio').trim().split('\n').pop();
          return reject(new Error(`edge-tts failed: ${why}`));
        }
        resolve(stdout);
      });
    });
  }
  const out = path.join(os.tmpdir(), `bmo-tts-${process.pid}-${counter++}.mp3`);
  args.push(`--write-media=${out}`);
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout }, (err, _stdout, stderr) => {
      if (err) {
        fs.rm(out, { force: true }, () => {});
        if (err.killed) return reject(new Error(`edge-tts timed out after ${Math.round(timeout / 1000)} s (${text.length} characters)`));
        return reject(new Error(`edge-tts failed: ${(stderr || err.message).trim().split('\n').pop()}`));
      }
      fs.readFile(out, (readErr, data) => {
        fs.rm(out, { force: true }, () => {});
        readErr ? reject(readErr) : resolve(data);
      });
    });
  });
}

module.exports = { status, speak };
