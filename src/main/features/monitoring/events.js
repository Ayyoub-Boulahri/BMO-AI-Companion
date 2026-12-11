// Recent events (runs in MAIN), kept in memory for the built-in alerts (local-alerts.js):
// "the speech-to-text failed", "a reply took 9 s to start"... Only names, outcomes and numbers,
// never what was said. Fed by telemetry.js, so it works with or without the monitoring stack.

const KEEP_MS = 30 * 60 * 1000; // the longest alert window is 15 minutes
const MAX = 2000;

let list = []; // { at, kind, outcome, value }

/** record('stt', 'error') or record('llm.first_token', 'ok', 3.2) */
function record(kind, outcome, value = null) {
  const at = Date.now();
  list.push({ at, kind, outcome, value });
  if (list.length > MAX || list[0].at < at - KEEP_MS) list = list.filter((e) => e.at >= at - KEEP_MS).slice(-MAX);
}

/** Events of a kind in the last `ms` (optionally only one outcome). */
function since(kind, ms, outcome = null) {
  const from = Date.now() - ms;
  return list.filter((e) => e.kind === kind && e.at >= from && (!outcome || e.outcome === outcome));
}

const count = (kind, ms, outcome = null) => since(kind, ms, outcome).length;

/** The q-quantile (0.9 = p90) of the values of a kind in the last `ms`, or null with fewer than `min` values. */
function quantile(kind, ms, q, min = 1) {
  const values = since(kind, ms).map((e) => e.value).filter(Number.isFinite).sort((a, b) => a - b);
  if (values.length < min) return null;
  return values[Math.min(values.length - 1, Math.ceil(q * values.length) - 1)];
}

const clear = () => { list = []; };

module.exports = { record, since, count, quantile, clear };
