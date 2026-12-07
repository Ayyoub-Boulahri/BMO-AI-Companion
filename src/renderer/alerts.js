// Alerts from the monitoring stack (main: src/main/features/monitoring/alerts.js): BMO says what's wrong with
// the computer and how to fix it, then says so again when it's fixed. Alerts wait for a quiet
// moment; critical ones only wait for BMO to finish what it's saying (main has already brought
// the window back from the tray).

const CHECK_MS = 2000;

/**
 * @param {object} deps
 * @param {(line: {emotion: string, text: string}) => Promise} deps.bmoSays  scripted line
 * @param {(opts: {note: string}) => Promise} deps.ask  line written by the AI, in character
 * @param {() => boolean} deps.brainOk  the AI is reachable
 * @param {(opts?: {evenIfHidden?: boolean}) => boolean} deps.isBusy
 * @param {{play: (name: string) => void}} deps.sfx
 */
export function createAlerts({ bmoSays, ask, brainOk, isBusy, sfx }) {
  const queue = []; // { kind: 'firing' | 'resolved', alerts: [...] }, oldest first

  /** From main: { firing: [...], resolved: [...] }. */
  function add({ firing = [], resolved = [] }) {
    // Fixed before BMO got to say it: say neither.
    const fixed = new Set();
    for (const a of resolved) {
      for (const item of queue.filter((q) => q.kind === 'firing')) {
        const before = item.alerts.length;
        item.alerts = item.alerts.filter((x) => x.id !== a.id);
        if (item.alerts.length < before) fixed.add(a.id);
      }
    }
    for (let i = queue.length - 1; i >= 0; i--) if (!queue[i].alerts.length) queue.splice(i, 1);
    const stillResolved = resolved.filter((a) => !fixed.has(a.id));
    if (firing.length) queue.push({ kind: 'firing', alerts: firing });
    if (stillResolved.length) queue.push({ kind: 'resolved', alerts: stillResolved });
  }

  function tick() {
    if (!queue.length) return;
    const item = queue[0];
    const critical = item.kind === 'firing' && item.alerts.some((a) => a.severity === 'critical');
    if (isBusy({ evenIfHidden: critical })) return;
    queue.shift();
    if (item.kind === 'firing') sayFiring(item.alerts, critical);
    else sayResolved(item.alerts);
  }

  function sayFiring(alerts, critical) {
    sfx.play(critical ? 'alarm' : 'tick');
    // The AI words it in BMO's style, unless the problem is the AI itself (slow, failing,
    // offline): then BMO says the rule's text as written.
    if (!brainOk() || alerts.some((a) => a.affectsBmo)) {
      return bmoSays({ emotion: critical ? 'scared' : 'curious', text: scripted(alerts, critical) });
    }
    const problems = alerts.map((a) => `Problem: ${a.summary} What to do: ${a.fix}`).join(' ');
    return ask({
      note: `(Something on the computer needs your friend's attention. ${problems} `
        + 'BMO tells them right now, kindly and clearly, in two to four short sentences: what is wrong and what to do. '
        + `${critical ? 'It is important: sound a little worried.' : 'Stay calm and friendly.'} `
        + 'Keep numbers and command names exactly as given. Do not add an action tag.)',
    });
  }

  function scripted(alerts, critical) {
    if (alerts.length === 1) {
      const intro = critical ? 'Uh oh, friend!' : 'Hey friend, BMO noticed something.';
      return `${intro} ${alerts[0].summary} ${alerts[0].fix}`.trim();
    }
    const parts = alerts.map((a, i) => `${i === 0 ? 'First' : 'Also'}: ${a.summary} ${a.fix}`.trim());
    return `${critical ? 'Uh oh, friend!' : 'Hey friend!'} BMO noticed ${alerts.length} things. ${parts.join(' ')}`;
  }

  function sayResolved(alerts) {
    const lines = alerts.map((a) => a.resolved || `${a.summary.replace(/[.!]+$/, '')}: fixed.`);
    return bmoSays({ emotion: 'proud', text: `Good news! ${lines.join(' ')}` });
  }

  setInterval(tick, CHECK_MS);
  return { add, pending: () => queue.length };
}
