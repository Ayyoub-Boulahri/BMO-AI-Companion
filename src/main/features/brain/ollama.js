// Ollama client — runs in the Electron MAIN process (Node fetch, no CORS issues).
// The renderer talks to it through IPC (see ./ipc.js + src/preload).

const settings = require('../../settings');
const telemetry = require('../monitoring/telemetry');

const BASE = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');

// First installed model from this list wins, unless BMO_MODEL is set.
const PREFERRED = ['llama3.1:8b', 'llama3:8b', 'mistral:latest', 'mistral', 'phi3:mini', 'phi3:latest'];

let cachedModel = null;

async function listModels() {
  const res = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`Ollama /api/tags HTTP ${res.status}`);
  const { models = [] } = await res.json();
  return models.map((m) => m.name);
}

/** -> { ok: true, model, models } | { ok: false, error, models? } */
async function status() {
  let models;
  try {
    models = await listModels();
  } catch (err) {
    cachedModel = null;
    return { ok: false, error: `Ollama is not reachable at ${BASE} (${err.message})` };
  }
  // BMO_MODEL is strict; the model chosen in the settings falls back to the automatic pick
  // when it has been removed from Ollama.
  const wanted = process.env.BMO_MODEL;
  const chosen = settings.get().model;
  const find = (name) => models.find((m) => m === name || m === `${name}:latest`) || null;
  let model = null;
  if (wanted) model = find(wanted);
  else model = (chosen && find(chosen)) || PREFERRED.find((p) => models.includes(p)) || models[0] || null;

  if (!model) {
    return {
      ok: false,
      models,
      error: wanted ? `Model "${wanted}" is not installed (ollama pull ${wanted})` : 'No models installed (ollama pull llama3.1:8b)',
    };
  }
  cachedModel = model;
  return { ok: true, model, models };
}

/**
 * Streaming chat. Calls onDelta(textChunk) as tokens arrive; resolves with the full text.
 * @param {{messages: {role: string, content: string}[], signal?: AbortSignal, onDelta?: (s: string) => void}} p
 */
async function chat({ messages, signal, onDelta }) {
  const run = { started: performance.now(), firstToken: null, stats: null };
  const seconds = (t) => (t - run.started) / 1000;
  try {
    const text = await streamChat({ messages, signal, onDelta }, run);
    telemetry.llmReply({
      model: cachedModel,
      outcome: 'ok',
      seconds: seconds(performance.now()),
      firstToken: run.firstToken && seconds(run.firstToken),
      stats: run.stats,
    });
    return text;
  } catch (err) {
    const outcome = signal?.aborted ? 'aborted' : 'error';
    telemetry.llmReply({ model: cachedModel, outcome, seconds: seconds(performance.now()) });
    if (outcome === 'error') telemetry.log.error('llm', 'reply failed', { model: cachedModel || 'unknown', error: err.message });
    throw err;
  }
}

/** The streaming request itself. Fills run.firstToken (time of the first word) and run.stats. */
async function streamChat({ messages, signal, onDelta }, run) {
  if (!cachedModel) {
    const s = await status();
    if (!s.ok) throw new Error(s.error);
  }
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model: cachedModel,
      messages,
      stream: true,
      keep_alive: '30m',
      // num_predict: room for full answers (steps, explanations); num_ctx: the long prompt + web pages fit
      options: { temperature: 0.8, top_p: 0.9, num_predict: 700, num_ctx: 8192, repeat_penalty: 1.1 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama /api/chat HTTP ${res.status}: ${await res.text()}`);

  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.error) throw new Error(msg.error);
      if (msg.done) run.stats = msg; // token counts and timings
      const delta = msg.message?.content || '';
      if (delta) {
        run.firstToken ??= performance.now();
        full += delta;
        onDelta?.(delta);
      }
    }
  }
  return full;
}

/** Forget the picked model (the settings changed): the next call picks again. */
function reset() { cachedModel = null; }

module.exports = { status, chat, listModels, reset, BASE };
