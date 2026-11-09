// Timer / alarm: one at a time. Ticks every 250ms; the controller draws it.

export class Timer {
  /**
   * @param {{ onTick?: (msLeft: number, t: Timer) => void, onRing?: (t: Timer) => void, onClear?: () => void }} hooks
   */
  constructor({ onTick, onRing, onClear } = {}) {
    Object.assign(this, { onTick, onRing, onClear });
    this.endsAt = 0;
    this.label = '';
    this.kind = null; // 'timer' | 'alarm'
    this.interval = null;
  }

  get active() { return this.endsAt > 0; }
  get msLeft() { return Math.max(0, this.endsAt - Date.now()); }

  /** @param seconds countdown length */
  startTimer(seconds) {
    this.#start(Date.now() + seconds * 1000, 'timer', formatDuration(seconds));
  }

  /**
   * @param hhmm "HH:MM" (24-hour), the next time it comes around
   * @returns {boolean} false if the time can't be read
   */
  startAlarm(hhmm) {
    const m = /^(\d{1,2})[:h.](\d{2})/.exec(hhmm.trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return false;
    const at = new Date();
    at.setHours(+m[1], +m[2], 0, 0);
    if (at <= new Date()) at.setDate(at.getDate() + 1);
    this.#start(at.getTime(), 'alarm', at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    return true;
  }

  clear() {
    const was = this.active;
    clearInterval(this.interval);
    this.interval = null;
    this.endsAt = 0;
    this.kind = null;
    if (was) this.onClear?.();
  }

  /** One line for the LLM's context. */
  describe() {
    if (!this.active) return '';
    return this.kind === 'alarm'
      ? `An alarm is set for ${this.label}.`
      : `A timer is running: ${formatDuration(Math.ceil(this.msLeft / 1000))} left.`;
  }

  #start(endsAt, kind, label) {
    clearInterval(this.interval);
    Object.assign(this, { endsAt, kind, label });
    const tick = () => {
      const left = this.msLeft;
      this.onTick?.(left, this);
      if (left <= 0) {
        clearInterval(this.interval);
        this.interval = null;
        this.endsAt = 0;
        this.onRing?.(this);
      }
    };
    this.interval = setInterval(tick, 250);
    tick();
  }
}

/** 300 -> "5 minutes", 90 -> "1 minute 30 seconds" */
export function formatDuration(s) {
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const part = (n, w) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(h, 'hour'), part(m, 'minute'), part(sec, 'second')].filter(Boolean).join(' ') || '0 seconds';
}

/** ms -> "4:59" or "1:02:03" */
export function clock(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** "300", "5m", "5 minutes", "1h30" -> seconds, or null */
export function parseSeconds(arg) {
  const a = String(arg).trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(a)) return Math.round(+a);
  let total = 0;
  let found = false;
  for (const [, n, unit] of a.matchAll(/(\d+(?:\.\d+)?)\s*(h|hours?|hrs?|m|mins?|minutes?|s|secs?|seconds?)?/g)) {
    found = true;
    const u = unit?.[0] || 's';
    total += +n * (u === 'h' ? 3600 : u === 'm' ? 60 : 1);
  }
  return found ? Math.round(total) : null;
}
