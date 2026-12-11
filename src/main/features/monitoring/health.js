// Health samples (runs in MAIN): every 30 s, the computer (battery, CPU/GPU heat, memory, disk,
// GPU memory: pc.status()) and BMO's brain (Ollama up, model installed, model in GPU memory).
// The built-in alerts (local-alerts.js) and the dashboard gauges (telemetry.observeComputer) both
// read the latest sample, so nvidia-smi and Ollama are asked once for both.
const pc = require('../pc');
const ollama = require('../brain/ollama');

const EVERY_MS = 30000;

let latest = null; // { at, battery?, cpu?, memory?, disk?, gpu?, ollama }
let timer = null;
const listeners = [];

async function sample() {
  const [computer, brain] = await Promise.allSettled([pc.status(), ollama.health()]);
  latest = {
    ...(computer.status === 'fulfilled' ? computer.value : {}),
    ollama: brain.status === 'fulfilled' ? brain.value : { up: false, modelReady: false, error: brain.reason?.message },
    at: Date.now(),
  };
  for (const fn of listeners) {
    try { fn(latest); } catch (err) { console.warn('[BMO] health listener failed:', err.message); }
  }
  return latest;
}

/** Starts sampling (first sample right away). onSample(sample) after each one. */
function start(onSample) {
  if (onSample) listeners.push(onSample);
  if (timer) return;
  sample();
  timer = setInterval(sample, EVERY_MS);
}

function stop() {
  clearInterval(timer);
  timer = null;
}

/** The latest sample, or a fresh one if there is none yet. */
const read = async () => latest || sample();

module.exports = { start, stop, read, sample, EVERY_MS };
