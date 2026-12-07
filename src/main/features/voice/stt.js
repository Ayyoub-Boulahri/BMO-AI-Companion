// Speech-to-text (runs in MAIN): keeps stt_server.py (faster-whisper) running and
// sends it the recorded PCM. Started at launch so the model is loaded before first use.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SERVER = path.join(__dirname, 'stt_server.py');
const MODEL = process.env.BMO_STT_MODEL || 'small.en';
// Set by infra/docker/bmo.sh / bmo.ps1: run the worker inside that container (this folder is mounted at /app).
const CONTAINER = process.env.BMO_VOICE_CONTAINER;

function findPython() {
  if (process.env.BMO_PYTHON) return process.env.BMO_PYTHON;
  const home = os.homedir();
  const candidates = [
    path.join(home, 'miniconda3', 'bin', 'python'),
    path.join(home, 'anaconda3', 'bin', 'python'),
    ...(process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, 'python3')),
  ];
  for (const p of candidates) {
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* keep looking */ }
  }
  return null;
}

let proc = null;
let state = { ok: false, ready: false, error: 'not started' };
let readyWaiters = [];
const pending = new Map(); // id -> { resolve, reject }
let nextId = 1;

function fail(error) {
  state = { ok: false, ready: false, error };
  for (const p of pending.values()) p.reject(new Error(error));
  pending.clear();
  readyWaiters.forEach((r) => r());
  readyWaiters = [];
}

function start() {
  if (proc) return;
  let cmd;
  let args;
  if (CONTAINER) {
    cmd = 'docker';
    args = ['exec', '-i', '-e', `BMO_STT_MODEL=${MODEL}`, CONTAINER, 'python', '-I', '/app/stt_server.py'];
  } else {
    cmd = findPython();
    if (!cmd) return fail('python not found (set BMO_PYTHON)');
    args = ['-I', SERVER]; // -I: isolated mode, don't import modules from the current directory.
  }
  state = { ok: true, ready: false, model: MODEL };
  proc = spawn(cmd, args, {
    env: { ...process.env, BMO_STT_MODEL: MODEL },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let out = '';
  proc.stdout.on('data', (chunk) => {
    out += chunk;
    let nl;
    while ((nl = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, nl);
      out = out.slice(nl + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.ready) {
        state = { ok: true, ready: true, model: msg.model };
        readyWaiters.forEach((r) => r());
        readyWaiters = [];
      } else if (msg.fatal) {
        fail(`speech recognition failed: ${msg.fatal}`);
      } else if (pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.reject(new Error(msg.error)) : p.resolve(msg.text || '');
      }
    }
  });

  let errTail = '';
  proc.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
  proc.on('error', (err) => { proc = null; fail(err.message); });
  proc.on('exit', (code) => {
    proc = null;
    if (state.ok) {
      const last = errTail.trim().split('\n').filter((l) => !/warn/i.test(l)).pop();
      fail(`speech recognition stopped (exit ${code})${last ? `: ${last}` : ''}`);
    }
  });
}

function stop() {
  state.ok = false;
  proc?.kill();
  proc = null;
}

function status() {
  return { ok: state.ok, ready: state.ready, model: state.model, error: state.error };
}

/**
 * @param {Buffer|Uint8Array} pcm mono 16 kHz float32 samples
 * @returns {Promise<string>} the transcript ('' if nothing was said)
 */
async function transcribe(pcm) {
  if (!proc && !state.ok) start(); // retry after a crash
  if (!state.ok) throw new Error(state.error);
  if (!state.ready) await new Promise((r) => readyWaiters.push(r));
  if (!state.ok) throw new Error(state.error);
  const id = nextId++;
  const bytes = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    proc.stdin.write(JSON.stringify({ id, bytes: bytes.length }) + '\n');
    proc.stdin.write(bytes);
  });
}

module.exports = { start, stop, status, transcribe, MODEL };
