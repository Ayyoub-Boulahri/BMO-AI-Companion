// Built-in alerts (runs in MAIN): the same job as Prometheus + Alertmanager (infra/monitoring/alerts.yml),
// without Docker. Used when the monitoring stack is off (no BMO_ALERTMANAGER_URL). After each
// health sample (health.js, every 30 s) every rule is checked; a rule must hold for `for` before
// BMO says it, and stays on for `keep` after it stops holding, so a value that hovers around the
// threshold doesn't make BMO talk again and again. Same alert objects as alerts.js, so the window
// says them the same way. Keep the sentences in step with alerts.yml.
const events = require('./events');
const health = require('./health');

const MIN = 60000;
const inDocker = () => Boolean(process.env.BMO_DOCKER || process.env.BMO_VOICE_CONTAINER);
const pct = (x) => Math.round(x * 100);
const hasGpu = (s) => Number.isFinite(s.gpu?.memTotalGb) && s.gpu.memTotalGb > 0;

/**
 * name, severity ('critical' brings BMO out of the tray), affectsBmo (BMO's brain itself is the
 * problem: BMO says the text as written), for / keep in ms, check(sample) -> null or the sentences.
 */
const RULES = [
  // ---------- BMO's brain ----------
  {
    name: 'OllamaDown', severity: 'critical', affectsBmo: true, for: MIN, keep: 0,
    check: (s) => (s.ollama && !s.ollama.up ? {
      summary: "BMO's brain is not answering: Ollama is not running.",
      fix: inDocker()
        ? 'Start BMO again with bmo.sh start, or check that the bmo-ollama container is running.'
        : 'Start Ollama: run ollama serve in a terminal, or restart the Ollama service.',
      resolved: "BMO's brain is back!",
    } : null),
  },
  {
    name: 'ModelMissing', severity: 'critical', affectsBmo: true, for: 0, keep: 0,
    check: (s) => (s.ollama?.up && !s.ollama.modelReady ? {
      summary: "BMO's brain has no model to think with.",
      fix: process.env.BMO_MODEL
        ? `Install it with ollama pull ${process.env.BMO_MODEL}, or remove the BMO_MODEL setting.`
        : 'Install one with ollama pull qwen3:14b, or llama3.1:8b on a computer without a big graphics card.',
      resolved: 'BMO has a brain model again.',
    } : null),
  },
  {
    // The model is loaded but part of it is not in GPU memory: replies get several times slower.
    name: 'ModelOnCpu', severity: 'warning', affectsBmo: true, for: 2 * MIN, keep: 5 * MIN,
    check: (s) => (hasGpu(s) && Number.isFinite(s.ollama?.vram) && s.ollama.vram < 0.9 ? {
      summary: `Only ${pct(s.ollama.vram)} percent of BMO's brain fits in the graphics card memory, so the rest runs on the processor and BMO is slow.`,
      fix: "Close games or apps that use the graphics card, or pick a smaller model in BMO's settings.",
      resolved: "BMO's brain fits in the graphics card again.",
    } : null),
  },
  {
    name: 'BmoRepliesSlow', severity: 'warning', affectsBmo: true, for: 0, keep: 0,
    check: () => (events.quantile('llm.first_token', 10 * MIN, 0.9, 3) > 15 ? {
      summary: 'BMO takes more than 15 seconds to start answering.',
      fix: "Close heavy apps, or switch to a smaller AI model in BMO's settings.",
      resolved: 'BMO answers quickly again.',
    } : null),
  },
  {
    name: 'BmoRepliesFailing', severity: 'critical', affectsBmo: true, for: 0, keep: 0,
    check: () => (events.count('llm', 10 * MIN, 'error') >= 3 ? {
      summary: "BMO's brain keeps failing to answer.",
      fix: inDocker() ? 'Restart BMO. If it keeps happening, check that the Ollama container is running.' : 'Restart BMO. If it keeps happening, restart Ollama.',
      resolved: "BMO's brain works again.",
    } : null),
  },

  // ---------- voice, ears, web, tools ----------
  {
    name: 'BmoVoiceFailing', severity: 'warning', affectsBmo: false, for: 0, keep: 0,
    check: () => (events.count('tts', 10 * MIN, 'error') >= 3 ? {
      summary: "BMO's voice keeps failing.",
      fix: inDocker() ? 'Check the internet connection. If it is fine, the voice needs an update: rebuild the voice container.'
        : 'Check the internet connection. If it is fine, update edge-tts: pip install -U edge-tts.',
      resolved: "BMO's voice works again.",
    } : null),
  },
  {
    name: 'BmoEarsFailing', severity: 'warning', affectsBmo: false, for: 0, keep: 0,
    check: () => (events.count('stt', 10 * MIN, 'error') >= 3 ? {
      summary: "BMO's ears keep failing: BMO can't understand what you say.",
      fix: 'Check the microphone, then restart BMO. You can still type to BMO.',
      resolved: "BMO's ears work again.",
    } : null),
  },
  {
    name: 'WebSearchFailing', severity: 'warning', affectsBmo: false, for: 0, keep: 0,
    check: () => (events.count('web', 15 * MIN, 'error') >= 3 ? {
      summary: "BMO can't look things up on the internet.",
      fix: 'Check the internet connection. If it works, the search site may be blocking BMO for a while: try again later.',
      resolved: 'BMO can search the web again.',
    } : null),
  },
  {
    // Tool calling: many actions failing at once (not the ones BMO refused because nobody asked).
    name: 'BmoToolsFailing', severity: 'warning', affectsBmo: false, for: 0, keep: 0,
    check: () => {
      const calls = events.since('tool', 15 * MIN).filter((e) => e.outcome !== 'refused');
      const bad = calls.filter((e) => e.outcome === 'failed' || e.outcome === 'error').length;
      return bad >= 5 && bad > calls.length / 2 ? {
        summary: "Many of BMO's actions failed in the last 15 minutes.",
        fix: 'Open the chat log with Control H to see what went wrong. Restarting BMO can help.',
        resolved: "BMO's actions work again.",
      } : null;
    },
  },

  // ---------- the computer ----------
  {
    name: 'DiskAlmostFull', severity: 'critical', affectsBmo: false, for: 5 * MIN, keep: 10 * MIN,
    check: (s) => (Number.isFinite(s.disk?.freeGb) && s.disk.freeGb < 2.8 ? { // 3 GB
      summary: `The disk is almost full: only ${s.disk.freeGb} GB left.`,
      fix: 'Empty the trash and the Downloads folder. If you build Docker images, docker builder prune frees a lot too.',
      resolved: 'The disk has enough free space again.',
    } : null),
  },
  {
    name: 'MemoryAlmostFull', severity: 'warning', affectsBmo: true, for: 5 * MIN, keep: 5 * MIN,
    check: (s) => (s.memory?.totalGb && s.memory.usedGb / s.memory.totalGb > 0.9 ? {
      summary: `The computer's memory is ${pct(s.memory.usedGb / s.memory.totalGb)}% full, so BMO's brain may get slow.`,
      fix: 'Close apps you are not using, especially browser tabs and games. A smaller AI model also helps.',
      resolved: 'Memory is back to normal.',
    } : null),
  },
  {
    name: 'BatteryLow', severity: 'critical', affectsBmo: false, for: MIN, keep: 0,
    check: (s) => (s.battery && s.battery.percent < 15 && s.battery.pluggedIn === false ? {
      summary: `The battery is low: ${s.battery.percent} percent and not charging.`,
      fix: 'Plug in the charger soon, or save your work.',
      resolved: 'The battery is fine now.',
    } : null),
  },
  {
    name: 'CpuTooHot', severity: 'warning', affectsBmo: false, for: 2 * MIN, keep: 5 * MIN,
    check: (s) => (s.cpu?.temp > 90 ? {
      summary: `The computer is very hot: ${s.cpu.temp} degrees.`,
      fix: 'Make sure the air vents are not blocked, and give it a break from heavy apps or games.',
      resolved: 'The computer has cooled down.',
    } : null),
  },
  {
    name: 'GpuTooHot', severity: 'warning', affectsBmo: false, for: 2 * MIN, keep: 5 * MIN,
    check: (s) => (s.gpu?.temp > 85 ? {
      summary: `The graphics card is very hot: ${s.gpu.temp} degrees.`,
      fix: 'Make sure the air vents are not blocked, and give it a break from games or heavy AI work.',
      resolved: 'The graphics card has cooled down.',
    } : null),
  },
  {
    name: 'GpuMemoryFull', severity: 'warning', affectsBmo: false, for: 5 * MIN, keep: 5 * MIN,
    check: (s) => (hasGpu(s) && s.gpu.memUsedGb / s.gpu.memTotalGb > 0.95 ? {
      summary: `The graphics card memory is ${pct(s.gpu.memUsedGb / s.gpu.memTotalGb)} percent full.`,
      fix: 'Close games, video editors or other AI apps you are not using, or BMO may get slow.',
      resolved: 'The graphics card memory is fine again.',
    } : null),
  },
];

// Don't tell a symptom while its cause is being told (same as inhibit_rules in alertmanager.yml):
// target -> the alerts that explain it. It is told later if it still holds once the cause is fixed.
const INHIBITED_BY = {
  BmoRepliesSlow: ['MemoryAlmostFull', 'CpuTooHot', 'GpuTooHot', 'ModelOnCpu', 'OllamaDown', 'ModelMissing'],
  BmoRepliesFailing: ['OllamaDown', 'ModelMissing'],
  ModelMissing: ['OllamaDown'],
  ModelOnCpu: ['OllamaDown'],
  GpuMemoryFull: ['ModelOnCpu'],
};

// Causes are checked before their symptoms, so a cause that starts now already holds them back.
const depth = (name) => Math.max(0, ...(INHIBITED_BY[name] || []).map((c) => depth(c) + 1));
const ORDER = [...RULES].sort((a, b) => depth(a.name) - depth(b.name));

let state = new Map(); // name -> { pendingSince, firing, lastTrue, alert }

function alertOf(rule, text) {
  return { id: `local:${rule.name}`, name: rule.name, severity: rule.severity, affectsBmo: rule.affectsBmo, active: true, ...text };
}

/** Checks every rule against a sample -> { firing: [alert], resolved: [alert] } (what changed). */
function evaluate(sample, now = Date.now()) {
  const firing = [];
  const resolved = [];
  for (const rule of ORDER) {
    let text = null;
    try { text = rule.check(sample); } catch (err) { console.warn('[BMO] alert rule failed:', rule.name, err.message); }
    const st = state.get(rule.name) || { pendingSince: null, firing: false, lastTrue: 0, alert: null };
    if (text) {
      st.pendingSince ??= now;
      st.lastTrue = now;
      const cause = (INHIBITED_BY[rule.name] || []).find((name) => state.get(name)?.firing);
      if (!st.firing && now - st.pendingSince >= rule.for && !cause) {
        st.firing = true;
        st.alert = alertOf(rule, text);
        firing.push(st.alert);
      }
    } else {
      st.pendingSince = null;
      if (st.firing && now - st.lastTrue >= rule.keep) {
        st.firing = false;
        resolved.push(st.alert);
        st.alert = null;
      }
    }
    state.set(rule.name, st);
  }
  return { firing, resolved };
}

/** Starts checking after each health sample. onUpdate({ firing, resolved }) on changes. */
function start(onUpdate) {
  health.start((sample) => {
    const update = evaluate(sample);
    for (const a of update.firing) console.warn(`[BMO] alert firing: ${a.name}`);
    for (const a of update.resolved) console.info(`[BMO] alert resolved: ${a.name}`);
    if (update.firing.length || update.resolved.length) onUpdate(update);
  });
}

/** The alerts firing now (for tests and the settings panel). */
const firingNow = () => [...state.values()].filter((s) => s.firing).map((s) => s.alert);
const reset = () => { state = new Map(); };

module.exports = { start, evaluate, firingNow, reset, RULES };
