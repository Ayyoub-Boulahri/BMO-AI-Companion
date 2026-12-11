// Alerts (runs in MAIN): asks Alertmanager which alerts are firing (infra/monitoring/alerts.yml) and
// passes the new and resolved ones to the window, where BMO says them. Only with monitoring on
// (BMO_ALERTMANAGER_URL, set by infra/docker/bmo.sh / bmo.ps1). BMO asks every 15 s instead of
// Alertmanager calling BMO (a webhook), so BMO never opens a port on the computer.
const telemetry = require('./telemetry');

const BASE = (process.env.BMO_ALERTMANAGER_URL || '').replace(/\/$/, '');
const POLL_MS = 15000;

let told = new Map(); // fingerprint -> alert BMO has announced and that hasn't ended yet
let timer = null;
let reachable = true;

/** Alertmanager's alert -> what BMO needs (see the annotations in infra/monitoring/alerts.yml). */
function simplify(a) {
  return {
    id: a.fingerprint,
    name: a.labels.alertname,
    severity: a.labels.severity === 'critical' ? 'critical' : 'warning',
    affectsBmo: a.labels.affects_bmo === 'yes',
    summary: a.annotations.summary || a.labels.alertname,
    fix: a.annotations.fix || '',
    resolved: a.annotations.resolved || '',
    active: a.status?.state === 'active', // false: silenced or inhibited
  };
}

async function poll(onUpdate) {
  let list;
  try {
    // All alerts, silenced and inhibited ones too, to tell "silenced" apart from "fixed".
    const res = await fetch(`${BASE}/api/v2/alerts?active=true&silenced=true&inhibited=true`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    list = (await res.json()).map(simplify);
    if (!reachable) telemetry.log.info('alerts', 'Alertmanager reachable again');
    reachable = true;
  } catch (err) {
    // Monitoring stopped or still starting: keep what we know, say nothing.
    if (reachable) telemetry.log.warn('alerts', 'Alertmanager not reachable', { error: err.message });
    reachable = false;
    return;
  }

  const now = new Map(list.map((a) => [a.id, a]));
  const firing = list.filter((a) => a.active && !told.has(a.id));
  const resolved = [];
  for (const [id, a] of told) {
    const current = now.get(id);
    if (!current) resolved.push(a); // gone from Alertmanager: fixed
    if (!current || !current.active) told.delete(id); // silenced/inhibited: forget it quietly
  }
  for (const a of firing) told.set(a.id, a);

  for (const a of firing) telemetry.log.warn('alerts', 'alert firing', { alert: a.name, severity: a.severity });
  for (const a of resolved) telemetry.log.info('alerts', 'alert resolved', { alert: a.name });
  if (firing.length || resolved.length) onUpdate({ firing, resolved });
}

/** Starts asking Alertmanager. onUpdate({ firing: [alert], resolved: [alert] }) on changes. */
function start(onUpdate) {
  if (!BASE || timer) return;
  poll(onUpdate);
  timer = setInterval(() => poll(onUpdate), POLL_MS);
}

function stop() {
  clearInterval(timer);
  timer = null;
}

module.exports = { start, stop, enabled: Boolean(BASE) };
