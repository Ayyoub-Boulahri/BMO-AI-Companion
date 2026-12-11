// Telemetry (runs in MAIN): metrics and logs for the monitoring stack (infra/monitoring/).
// Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set (infra/docker/bmo.sh start --monitoring). When off,
// the OpenTelemetry SDK is never loaded and every function here does nothing (logs still go
// to the console). Nothing personal is recorded: no messages, transcripts or action arguments.
// Failures and timings also go to events.js (always, even when off): the built-in alerts read them.
const { metrics, logs, SeverityNumber } = require('@opentelemetry/api');
const events = require('./events');
const { version } = require('../../../../package.json');

const ENABLED = Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT);
const EXPORT_EVERY_MS = 15000;

let providers = []; // [meterProvider, loggerProvider] once started
let m = null; // instruments, see createInstruments()
let logger = null;

const LATENCY_BUCKETS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 8, 13, 20, 30, 60]; // seconds
const SPEED_BUCKETS = [1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 100]; // tokens per second

function createInstruments(meter) {
  const seconds = (name, description) =>
    meter.createHistogram(name, { unit: 's', description, advice: { explicitBucketBoundaries: LATENCY_BUCKETS } });
  return {
    llmFirstToken: seconds('bmo.llm.time_to_first_token', 'Time until the first word of a reply'),
    llmDuration: seconds('bmo.llm.duration', 'Time for a whole reply (attribute outcome: ok, error, aborted)'),
    llmLoad: seconds('bmo.llm.model_load.duration', 'Time Ollama spent loading the model before replying'),
    llmSpeed: meter.createHistogram('bmo.llm.output_speed', {
      unit: '{token}/s',
      description: 'Tokens generated per second',
      advice: { explicitBucketBoundaries: SPEED_BUCKETS },
    }),
    llmTokens: meter.createCounter('bmo.llm.tokens', { unit: '{token}', description: 'Tokens read (input) and written (output)' }),
    voice: seconds('bmo.voice.duration', 'Speech-to-text (stt) and text-to-speech (tts) time'),
    actions: meter.createCounter('bmo.actions', { unit: '{action}', description: 'PC actions run (open, volume, screenshot...)' }),
    web: meter.createCounter('bmo.web.lookups', { unit: '{lookup}', description: 'Web answers (attribute outcome: ok, empty, error)' }),
    tools: meter.createCounter('bmo.tools.calls', {
      unit: '{call}',
      description: 'Tool calls by the AI (attributes tool, outcome: ok, failed = the tool said no, error = it crashed, refused = not asked for)',
    }),
    selfChecks: meter.createCounter('bmo.tools.self_checks', {
      unit: '{check}',
      description: 'Answers sent back to the AI (kind: claim = said it did something no tool did, promise = said it would check and did not)',
    }),
    toolRounds: meter.createHistogram('bmo.tools.rounds', {
      unit: '{round}',
      description: 'Tool rounds before an answer (0 = answered without tools)',
      advice: { explicitBucketBoundaries: [0, 1, 2, 3, 4, 5, 6] },
    }),
  };
}

function init() {
  if (!ENABLED || providers.length) return;
  // Required here so normal runs never load the SDK. The exporters read the endpoint
  // from OTEL_EXPORTER_OTLP_ENDPOINT themselves.
  const { resourceFromAttributes } = require('@opentelemetry/resources');
  const { MeterProvider, PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics');
  const { LoggerProvider, BatchLogRecordProcessor } = require('@opentelemetry/sdk-logs');
  const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
  const { OTLPLogExporter } = require('@opentelemetry/exporter-logs-otlp-http');

  const resource = resourceFromAttributes({ 'service.name': 'bmo', 'service.version': version });
  const meterProvider = new MeterProvider({
    resource,
    readers: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter(), exportIntervalMillis: EXPORT_EVERY_MS })],
  });
  const loggerProvider = new LoggerProvider({ resource, processors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })] });
  metrics.setGlobalMeterProvider(meterProvider);
  logs.setGlobalLoggerProvider(loggerProvider);
  providers = [meterProvider, loggerProvider];
  m = createInstruments(metrics.getMeter('bmo', version));
  logger = logs.getLogger('bmo', version);
}

/** Sends what's still buffered. -> a Promise while telemetry is on (at most 2s), else null. */
function shutdown() {
  if (!providers.length) return null;
  const done = Promise.allSettled(providers.map((p) => p.shutdown()));
  providers = [];
  m = null;
  logger = null;
  return Promise.race([done, new Promise((r) => setTimeout(r, 2000))]);
}

// ---------- logs ----------
// log.info('pc', 'action ran', { action: 'open' }): to the console, and to Loki when on.
const SEVERITY = {
  info: [SeverityNumber.INFO, console.log],
  warn: [SeverityNumber.WARN, console.warn],
  error: [SeverityNumber.ERROR, console.error],
};

function emit(level, module, message, attributes = {}) {
  const [severityNumber, toConsole] = SEVERITY[level];
  toConsole(`[BMO] ${module}: ${message}`, Object.keys(attributes).length ? attributes : '');
  logger?.emit({ severityNumber, severityText: level.toUpperCase(), body: message, attributes: { module, ...attributes } });
}

const log = {
  info: (module, message, attributes) => emit('info', module, message, attributes),
  warn: (module, message, attributes) => emit('warn', module, message, attributes),
  error: (module, message, attributes) => emit('error', module, message, attributes),
};

// ---------- metrics ----------
const NS = 1e9; // Ollama reports durations in nanoseconds

/**
 * One LLM reply.
 * @param {{model: string|null, outcome: 'ok'|'error'|'aborted', seconds: number,
 *          firstToken?: number|null, stats?: object|null}} r  stats = Ollama's final "done" message
 */
function llmReply({ model, outcome, seconds, firstToken = null, stats = null }) {
  if (outcome !== 'aborted') events.record('llm', outcome);
  if (outcome === 'ok' && firstToken != null) events.record('llm.first_token', 'ok', firstToken);
  if (!m) return;
  const attrs = { model: model || 'unknown' };
  m.llmDuration.record(seconds, { ...attrs, outcome });
  if (outcome !== 'ok') return;
  if (firstToken != null) m.llmFirstToken.record(firstToken, attrs);
  if (!stats) return;
  if (stats.load_duration) m.llmLoad.record(stats.load_duration / NS, attrs);
  if (stats.prompt_eval_count) m.llmTokens.add(stats.prompt_eval_count, { ...attrs, type: 'input' });
  if (stats.eval_count) {
    m.llmTokens.add(stats.eval_count, { ...attrs, type: 'output' });
    if (stats.eval_duration) m.llmSpeed.record(stats.eval_count / (stats.eval_duration / NS), attrs);
  }
}

/** Runs fn (speech-to-text or text-to-speech), recording how long it took and whether it failed. */
async function timeVoice(kind, fn) {
  const started = performance.now();
  try {
    const result = await fn();
    m?.voice.record((performance.now() - started) / 1000, { kind, outcome: 'ok' });
    events.record(kind, 'ok');
    return result;
  } catch (err) {
    m?.voice.record((performance.now() - started) / 1000, { kind, outcome: 'error' });
    events.record(kind, 'error');
    log.warn('voice', `${kind} failed`, { kind, error: err.message });
    throw err;
  }
}

/** One PC action (open, volume, screenshot...). outcome: 'ok' | 'error'. */
function action(name, outcome) {
  m?.actions.add(1, { action: name, outcome });
}

/** One web answer. outcome: 'ok' | 'empty' (nothing found) | 'error' (every source failed). */
function webLookup(outcome) {
  events.record('web', outcome);
  m?.web.add(1, { outcome });
}

/** One tool call by the AI (tool calling mode). outcome: 'ok' | 'failed' | 'error' | 'refused'. */
function tool(name, outcome) {
  events.record('tool', outcome);
  m?.tools.add(1, { tool: name, outcome });
}

/** An answer sent back to the AI once. kind: 'claim' | 'promise'. */
function selfCheck(kind) {
  events.record('self_check', kind);
  m?.selfChecks.add(1, { kind });
}

/** How many tool rounds one answer needed. */
function toolRounds(n) {
  m?.toolRounds.record(n);
}

/**
 * What the collector's host metrics don't have (needed for the alerts): battery, CPU and GPU
 * temperature, GPU memory, and BMO's brain (Ollama). read() is called at each export and returns
 * health.js's latest sample: { battery?: { percent, pluggedIn }, cpu?: { temp },
 * gpu?: { temp, memUsedGb, memTotalGb }, ollama?: { up, modelReady, model, vram } }. Missing values are skipped.
 */
function observeComputer(read) {
  if (!ENABLED) return;
  const meter = metrics.getMeter('bmo', version);
  const gauge = (name, unit, description) => meter.createObservableGauge(name, { ...(unit ? { unit } : {}), description });
  const g = {
    battery: gauge('bmo.battery.level', '%', 'Battery charge'),
    plugged: gauge('bmo.battery.plugged_in', '', '1 when the charger is plugged in, else 0'),
    temp: gauge('bmo.cpu.temperature', 'Cel', 'CPU package temperature'),
    gpuTemp: gauge('bmo.gpu.temperature', 'Cel', 'NVIDIA GPU temperature'),
    gpuMem: gauge('bmo.gpu.memory.utilization', '1', 'Share of the NVIDIA GPU memory in use (0 to 1)'),
    up: gauge('bmo.ollama.up', '', '1 when Ollama answers, else 0'),
    ready: gauge('bmo.ollama.model_ready', '', '1 when a model BMO can use is installed, else 0'),
    vram: gauge('bmo.llm.model_vram', '1', 'Share of the loaded model that is in GPU memory (below 1 = partly on the CPU, slow)'),
  };
  meter.addBatchObservableCallback(async (result) => {
    try {
      const s = await read();
      const put = (gaugeOf, value, attrs) => { if (Number.isFinite(value)) result.observe(gaugeOf, value, attrs); };
      put(g.battery, s.battery?.percent);
      if (typeof s.battery?.pluggedIn === 'boolean') result.observe(g.plugged, s.battery.pluggedIn ? 1 : 0);
      put(g.temp, s.cpu?.temp);
      put(g.gpuTemp, s.gpu?.temp);
      if (s.gpu?.memTotalGb) put(g.gpuMem, s.gpu.memUsedGb / s.gpu.memTotalGb);
      if (s.ollama) {
        result.observe(g.up, s.ollama.up ? 1 : 0);
        if (s.ollama.up) result.observe(g.ready, s.ollama.modelReady ? 1 : 0);
        if (s.gpu) put(g.vram, s.ollama.vram, { model: s.ollama.loaded || 'unknown' }); // CPU-only computers: always 0, not a problem
      }
    } catch { /* no reading this time */ }
  }, Object.values(g));
}

module.exports = { ENABLED, init, shutdown, log, llmReply, timeVoice, action, webLookup, tool, selfCheck, toolRounds, observeComputer };
