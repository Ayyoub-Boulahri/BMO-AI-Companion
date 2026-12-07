// Timer / alarm: set_timer / set_alarm / stop_timer, the chip top-right, the last-5-seconds countdown and ringing.
import { Timer, clock, parseSeconds } from './timer.js';

const RING_MAX_MS = 60000;
const $ = (id) => document.getElementById(id);

/** @param {{ face, sfx, bmoSays, turn: () => number, onRing?: () => void }} ctx  onRing: e.g. stop the music */
export function createAlarms({ face, sfx, bmoSays, turn, onRing = () => {} }) {
  const chip = $('timer-chip');
  const countdown = $('countdown');
  let lastShown = null;
  let ringing = null; // { stop() } while an alarm rings

  const timer = new Timer({
    onTick: (left, tm) => {
      chip.hidden = false;
      chip.textContent = tm.kind === 'alarm' ? `alarm ${tm.label}` : clock(left);
      const s = Math.ceil(left / 1000);
      if (s <= 5 && s > 0) {
        if (lastShown !== s) {
          lastShown = s;
          countdown.hidden = false;
          countdown.textContent = String(s);
          countdown.classList.remove('pop');
          void countdown.offsetWidth; // restart the animation
          countdown.classList.add('pop');
          sfx.play(s === 1 ? 'tickLast' : 'tick');
          if (s === 5) face.setEmotion('excited');
        }
      } else {
        countdown.hidden = true;
        lastShown = null;
      }
    },
    onRing: (tm) => {
      chip.hidden = true;
      countdown.hidden = true;
      lastShown = null;
      ring(tm.kind === 'alarm'
        ? { emotion: 'excited', text: `Ding ding ding! It is ${tm.label}! Wake up, wake up, friend!` }
        : { emotion: 'excited', text: `Ding ding ding! Time is up! BMO counted ${tm.label} for you!` });
    },
    onClear: () => {
      chip.hidden = true;
      countdown.hidden = true;
      lastShown = null;
    },
  });

  function ring(line) {
    stopRinging();
    window.bmo.app?.show(); // BMO may be hiding in the tray
    onRing();
    face.setEmotion('dramatic');
    const started = Date.now();
    let loop = null;
    const jingle = () => { if (Date.now() - started > RING_MAX_MS) return stopRinging(); sfx.play('alarm'); };
    ringing = { stop: () => clearInterval(loop) };
    jingle();
    loop = setInterval(jingle, 3000);
    // Dismiss on any click or key press (after a moment, so the current one doesn't count).
    setTimeout(() => {
      if (!ringing) return;
      const dismiss = () => stopRinging();
      window.addEventListener('pointerdown', dismiss, { once: true, capture: true });
      window.addEventListener('keydown', dismiss, { once: true, capture: true });
      const prev = ringing.stop;
      ringing.stop = () => {
        prev();
        window.removeEventListener('pointerdown', dismiss, { capture: true });
        window.removeEventListener('keydown', dismiss, { capture: true });
      };
    }, 500);
    setTimeout(() => bmoSays(line), 1300);
  }

  function stopRinging() {
    ringing?.stop();
    ringing = null;
  }

  async function setTimer(arg, t, finished) {
    const secs = parseSeconds(arg);
    if (!secs || secs > 24 * 3600) {
      await finished;
      if (t !== turn()) return;
      return bmoSays({ emotion: 'confused', text: 'BMO did not understand how long the timer should be. Can you say it again?' });
    }
    timer.startTimer(secs);
  }

  async function setAlarm(arg, t, finished) {
    if (timer.startAlarm(arg)) return;
    await finished;
    if (t !== turn()) return;
    bmoSays({ emotion: 'confused', text: 'BMO did not understand what time the alarm should ring.' });
  }

  // Tool calling (see actions.js runTool)
  const tools = {
    set_timer({ seconds }) {
      const secs = Math.round(Number(seconds)) || parseSeconds(String(seconds || ''));
      if (!secs || secs < 1 || secs > 24 * 3600) return { ok: false, error: 'the duration is not between 1 second and 24 hours' };
      timer.startTimer(secs);
      return { ok: true, timer: timer.describe() };
    },
    set_alarm({ time }) {
      if (!timer.startAlarm(String(time || ''))) return { ok: false, error: 'the time must be HH:MM on the 24-hour clock' };
      return { ok: true, alarm: timer.describe() };
    },
    stop_timer() {
      const was = timer.active;
      stopRinging();
      timer.clear();
      return { ok: true, cancelled: was ? 'the timer or alarm' : 'nothing was running' };
    },
  };

  return {
    tools,
    timer,
    setTimer,
    setAlarm,
    stop() { stopRinging(); return timer.clear(); },
    stopRinging,
    get ringing() { return !!ringing; },
    context: () => (timer.active ? timer.describe() : null),
  };
}
