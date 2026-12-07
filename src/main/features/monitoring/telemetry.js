// Telemetry (runs in MAIN): metrics and logs for the monitoring stack (infra/monitoring/).
// Off unless OTEL_EXPORTER_OTLP_ENDPOINT is set (infra/docker/bmo.sh start --monitoring). When off,
// the OpenTelemetry SDK is never loaded and every function here does nothing (logs still go
// to the console). Nothing personal is recorded: no messages, transcripts or action arguments.
const { metrics, logs, SeverityNumber } = require('@opentelemetry/api');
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
    return result;
  } catch (err) {
    m?.voice.record((performance.now() - started) / 1000, { kind, outcome: 'error' });
    log.warn('voice', `${kind} failed`, { kind, error: err.message });
    throw err;
  }
}

/** One PC action (open, volume, screenshot...). outcome: 'ok' | 'error'. */
function action(name, outcome) {
  m?.actions.add(1, { action: name, outcome });
}

/**
 * Battery and CPU temperature, which the collector's host metrics don't have (needed for the
 * battery / heat alerts). read() is called at each export and resolves like pc.status():
 * { battery?: { percent, pluggedIn }, cpu?: { temp } }. Missing values are skipped.
 */
function observeComputer(read) {
  if (!ENABLED) return;
  const meter = metrics.getMeter('bmo', version);
  const battery = meter.createObservableGauge('bmo.battery.level', { unit: '%', description: 'Battery charge' });
  const plugged = meter.createObservableGauge('bmo.battery.plugged_in', { description: '1 when the charger is plugged in, else 0' });
  const temp = meter.createObservableGauge('bmo.cpu.temperature', { unit: 'Cel', description: 'CPU package temperature' });
  meter.addBatchObservableCallback(async (result) => {
    try {
      const s = await read();
      if (Number.isFinite(s.battery?.percent)) result.observe(battery, s.battery.percent);
      if (typeof s.battery?.pluggedIn === 'boolean') result.observe(plugged, s.battery.pluggedIn ? 1 : 0);
      if (Number.isFinite(s.cpu?.temp)) result.observe(temp, s.cpu.temp);
    } catch { /* no reading this time */ }
  }, [battery, plugged, temp]);
}

module.exports = { ENABLED, init, shutdown, log, llmReply, timeVoice, action, observeComputer };
