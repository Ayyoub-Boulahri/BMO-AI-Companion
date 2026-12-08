// User settings (runs in MAIN), saved as JSON in Electron's userData folder.
// Environment variables give the defaults; BMO_MODEL still forces the model.
const fs = require('fs');
const path = require('path');

const envRate = parseInt(process.env.BMO_VOICE_RATE || '+25', 10);

const DEFAULTS = {
  name: '', // what BMO calls the user ('' = "friend")
  model: '', // Ollama model tag ('' = automatic pick)
  voice: process.env.BMO_VOICE || 'en-GB-MaisieNeural',
  rate: Number.isFinite(envRate) ? envRate : 25, // speech speed, percent
  closeToTray: true, // closing the window hides BMO in the tray
  alerts: true, // BMO says when something is wrong (disk, battery, heat, its brain, voice, ears...)
};

// Edge voices offered in the settings panel (any other Edge voice works through BMO_VOICE).
const VOICES = [
  { id: 'en-GB-MaisieNeural', label: 'Maisie (UK, child)' },
  { id: 'en-US-AnaNeural', label: 'Ana (US, child)' },
  { id: 'en-US-JennyNeural', label: 'Jenny (US)' },
  { id: 'en-GB-SoniaNeural', label: 'Sonia (UK)' },
  { id: 'en-AU-NatashaNeural', label: 'Natasha (Australia)' },
  { id: 'en-US-GuyNeural', label: 'Guy (US)' },
];

// key -> is this value valid?
const RULES = {
  name: (v) => typeof v === 'string' && v.trim().length <= 40 && !/[\n\r[\]]/.test(v),
  model: (v) => typeof v === 'string' && v.length <= 100 && /^[\w.:/-]*$/.test(v),
  voice: (v) => typeof v === 'string' && /^[a-z]{2,3}-[A-Z]{2}-\w+Neural$/.test(v),
  rate: (v) => Number.isInteger(v) && v >= -50 && v <= 100,
  closeToTray: (v) => typeof v === 'boolean',
  alerts: (v) => typeof v === 'boolean',
};

let file = null;
let data = { ...DEFAULTS };
const listeners = [];

function init(dir) {
  file = path.join(dir, 'settings.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    data = { ...DEFAULTS, ...clean(saved) };
  } catch {
    data = { ...DEFAULTS };
  }
}

/** Keeps only known keys with valid values. */
function clean(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (k in RULES && RULES[k](v)) out[k] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

const get = () => ({ ...data });

/** Merge a patch, save it and notify listeners with the changed keys. */
function set(patch) {
  const next = clean(patch);
  const changed = Object.keys(next).filter((k) => next[k] !== data[k]);
  if (!changed.length) return get();
  data = { ...data, ...next };
  if (file) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (err) {
      console.warn('[BMO] could not save settings:', err.message);
    }
  }
  listeners.forEach((fn) => fn(changed, get()));
  return get();
}

const onChange = (fn) => listeners.push(fn);

/** edge-tts rate string: 25 -> "+25%". */
const rateString = (r = data.rate) => `${r >= 0 ? '+' : ''}${r}%`;

module.exports = { init, get, set, onChange, rateString, VOICES, DEFAULTS };
