// Ollama client — runs in the Electron MAIN process (Node fetch, no CORS issues).
// The renderer talks to it through IPC (see ./ipc.js + src/preload).

const settings = require('../../settings');
const telemetry = require('../monitoring/telemetry');

const BASE = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');

// First installed model from this list wins, unless BMO_MODEL is set. Models that are good at
// tool calling come first: with them BMO chains real actions (see src/shared/brain/tools.js).
const PREFERRED = ['qwen3:14b', 'qwen2.5:14b', 'qwen3:8b', 'qwen2.5:7b', 'llama3.1:8b', 'llama3:8b', 'mistral:latest', 'mistral', 'phi3:mini', 'phi3:latest'];
// Models whose tool calling is too unreliable for chains: they keep the [ACTION:...] tags.
const NO_TOOLS_RE = /^(llama3(\.\d)?|mistral|phi3)(:|$)/;

let cachedModel = null;
const capsCache = new Map(); // model -> ['completion', 'tools', 'thinking', ...]

/** What the model can do, from /api/show (cached). */
async function capabilities(model) {
  if (capsCache.has(model)) return capsCache.get(model);
  let caps = [];
  try {
    const res = await fetch(`${BASE}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) caps = (await res.json()).capabilities || [];
  } catch { /* older Ollama: no tools */ }
  capsCache.set(model, caps);
  return caps;
}

/** Tool mode: the model supports tools, is good at them, and BMO_TOOLS is not 0. */
const toolsFor = (model, caps) => process.env.BMO_TOOLS !== '0'
  && caps.includes('tools') && (process.env.BMO_TOOLS === '1' || !NO_TOOLS_RE.test(model));

async function listModels() {
  const res = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`Ollama /api/tags HTTP ${res.status}`);
  const { models = [] } = await res.json();
  return models.map((m) => m.name);
}

/** -> { ok: true, model, models, tools } | { ok: false, error, models? }  (tools: BMO chains tool calls) */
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
  const caps = await capabilities(model);
  return { ok: true, model, models, tools: toolsFor(model, caps) };
}

/**
 * Streaming chat. Calls onDelta(textChunk) as tokens arrive.
 * Without tools, resolves with the full text. With tools (Ollama's function definitions),
 * resolves with { content, toolCalls: [{ function: { name, arguments } }] }.
 * @param {{messages: object[], tools?: object[], signal?: AbortSignal, onDelta?: (s: string) => void}} p
 */
async function chat({ messages, tools, signal, onDelta }) {
  const run = { started: performance.now(), firstToken: null, stats: null };
  const seconds = (t) => (t - run.started) / 1000;
  try {
    const reply = await streamChat({ messages, tools, signal, onDelta }, run);
    telemetry.llmReply({
      model: cachedModel,
      outcome: 'ok',
      seconds: seconds(performance.now()),
      firstToken: run.firstToken && seconds(run.firstToken),
      stats: run.stats,
    });
    return tools ? reply : reply.content;
  } catch (err) {
    const outcome = signal?.aborted ? 'aborted' : 'error';
    telemetry.llmReply({ model: cachedModel, outcome, seconds: seconds(performance.now()) });
    if (outcome === 'error') telemetry.log.error('llm', 'reply failed', { model: cachedModel || 'unknown', error: err.message });
    throw err;
  }
}

/** The streaming request itself. Fills run.firstToken (time of the first word) and run.stats. */
async function streamChat({ messages, tools, signal, onDelta }, run) {
  if (!cachedModel) {
    const s = await status();
    if (!s.ok) throw new Error(s.error);
  }
  const caps = await capabilities(cachedModel);
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      model: cachedModel,
      messages,
      ...(tools?.length ? { tools } : {}),
      // qwen3 & co. think before answering by default: too slow for a chatty friend
      ...(caps.includes('thinking') ? { think: false } : {}),
      stream: true,
      keep_alive: '30m',
      // num_predict: room for full answers (steps, explanations); num_ctx: the long prompt + web pages fit
      // (tool mode: a bit less random, so names and paths are copied exactly; more room for tool results)
      options: { temperature: tools ? 0.6 : 0.8, top_p: 0.9, num_predict: 700, num_ctx: tools ? 12288 : 8192, repeat_penalty: 1.1 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama /api/chat HTTP ${res.status}: ${await res.text()}`);

  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  let sent = 0; // tool mode: text already passed to onDelta
  const toolCalls = [];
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
      if (msg.message?.tool_calls?.length) toolCalls.push(...msg.message.tool_calls);
      const delta = msg.message?.content || '';
      if (delta) {
        run.firstToken ??= performance.now();
        full += delta;
        if (!tools) { onDelta?.(delta); continue; }
        // Tool mode: never show a tool call the model wrote as text (see textToolCalls).
        const safe = full.slice(0, shownUpTo(full));
        if (safe.length > sent) { onDelta?.(safe.slice(sent)); sent = safe.length; }
      }
    }
  }
  if (!tools) return { content: full, toolCalls };
  // qwen sometimes writes "<tool_call>{json}</tool_call>" in the text (after a few words) instead of
  // a real tool call, and Ollama passes it on as text: turn it into a real call.
  const fromText = textToolCalls(full);
  if (fromText.calls.length && !toolCalls.length) toolCalls.push(...fromText.calls);
  return { content: fromText.calls.length || fromText.text !== full ? fromText.text : full, toolCalls };
}

const TOOL_TAG = '<tool_call>';

/** How much of the streamed text can be shown: everything before "<tool_call>" (or a start of it at the end). */
function shownUpTo(text) {
  const at = text.indexOf(TOOL_TAG);
  if (at >= 0) return at;
  for (let n = Math.min(TOOL_TAG.length - 1, text.length); n > 0; n--) {
    if (TOOL_TAG.startsWith(text.slice(-n))) return text.length - n;
  }
  return text.length;
}

/** "<tool_call>{"name": ..., "arguments": {...}}</tool_call>" blocks in the text -> { calls, text without them }. */
function textToolCalls(text) {
  const calls = [];
  const rest = text.replace(/<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>|$)/g, (_m, body) => {
    try {
      const j = JSON.parse(body);
      if (typeof j.name === 'string') calls.push({ function: { name: j.name, arguments: j.arguments ?? j.parameters ?? {} } });
    } catch { /* not JSON: dropped from the text anyway */ }
    return '';
  });
  return { calls, text: rest.replace(/\n{3,}/g, '\n\n').trim() };
}

/** Forget the picked model (the settings changed): the next call picks again. */
function reset() { cachedModel = null; capsCache.clear(); }

/**
 * For the alerts (monitoring/health.js): is Ollama up, is a model BMO can use installed, and how
 * much of the loaded model sits in GPU memory (vram < 1: the GPU is full, part runs on the CPU, slow).
 * -> { up, modelReady, model, error?, loaded?, vram? }
 */
async function health() {
  const s = await status();
  if (!s.ok && !s.models) return { up: false, modelReady: false, error: s.error };
  const out = { up: true, modelReady: s.ok, model: s.ok ? s.model : null, ...(s.ok ? {} : { error: s.error }) };
  try {
    const res = await fetch(`${BASE}/api/ps`, { signal: AbortSignal.timeout(3000) });
    const { models = [] } = res.ok ? await res.json() : {};
    const loaded = models.find((m) => m.name === out.model || m.model === out.model);
    if (loaded?.size > 0) Object.assign(out, { loaded: loaded.name, vram: +(Math.min(1, (loaded.size_vram || 0) / loaded.size)).toFixed(3) });
  } catch { /* older Ollama: no /api/ps */ }
  return out;
}

module.exports = { status, health, chat, listModels, reset, BASE, textToolCalls, shownUpTo };
