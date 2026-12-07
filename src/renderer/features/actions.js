// The action router: app.js sends the LLM's [ACTION:name:arg] tags here, and adds context() to the prompt.
// Each feature lives in its own folder and only gets what it needs (no feature imports another one).
import { createActionCard } from '../ui/action-card.js';
import { createConfirm } from '../ui/confirm.js';
import { createMusic } from './music/music.js';
import { createWeather } from './weather/weather.js';
import { createAlarms } from './timer/alarms.js';
import { createFiles } from './files/files.js';
import { createPc } from './pc/pc.js';
import { createWeb } from './web/web.js';

/**
 * @param {{ face, sfx, bmoSays: (line: {emotion, text}) => Promise<void>,
 *           ask: (opts: {note: string}) => Promise<void>, turn: () => number, history: () => object[],
 *           userName?: () => string }} deps
 */
export function createActions({ face, sfx, bmoSays, ask, turn, history, userName = () => '' }) {
  /** The friend's last message, and BMO's answer before it (what "copy that" / "save that" means). */
  const lastUserText = () => history().findLast((m) => m.role === 'user')?.text || '';
  function lastAnswer() {
    const h = history();
    const lastUser = h.findLastIndex((m) => m.role === 'user');
    // all of BMO's lines after the friend's previous message ("let BMO check..." + the answer after the look-up)
    const before = h.slice(0, lastUser < 0 ? h.length : lastUser);
    const prevUser = before.findLastIndex((m) => m.role === 'user');
    return before.slice(prevUser + 1).filter((m) => m.role === 'bmo').map((m) => m.text).join('\n\n');
  }

  const card = createActionCard();
  const confirm = createConfirm({ bmoSays });
  const base = { face, sfx, bmoSays, ask, turn };
  const music = createMusic(base);
  const weather = createWeather(base);
  const alarms = createAlarms({ ...base, onRing: () => music.player.stop() });
  const files = createFiles({ ...base, card, userName, lastAnswer });
  const pc = createPc({ ...base, card, confirm, files, lastAnswer });
  const web = createWeb({ card, homeCity: () => weather.homeCity });

  // "Look" actions: BMO reads something, then talks about it. When the friend's words make the
  // request clear, app.js fetches it BEFORE the reply (lookUp -> a note in the prompt), so there
  // is one answer. When only the model asked for it, BMO says "let me look" and answers in a
  // second reply. Each returns { note } (facts for the LLM) or { line } (a scripted answer).
  const LOOKS = { ...files.looks, ...pc.looks, ...web.looks };

  /** Runs a look action; -> { note } | { line } (errors become a line). */
  async function lookUp({ name, arg }, userText) {
    try {
      return await LOOKS[name](arg, userText);
    } catch (err) {
      console.warn('[BMO] look failed:', name, err);
      return { line: { emotion: 'sad', text: 'Oh no, BMO tried to look, but something went wrong.' } };
    }
  }

  /** The model asked to look: BMO already said "let me look", so the answer is a second reply. */
  async function lookLater(action, t, finished) {
    const res = await lookUp(action, lastUserText());
    await finished;
    if (t !== turn()) return;
    if (res.line) return bmoSays(res.line);
    return ask({ note: `${res.note} Do not add an action tag.` });
  }

  return {
    player: music.player,
    timer: alarms.timer,

    /**
     * Run an action from BMO's reply.
     * @param {{name: string, arg: string}} action
     * @param {number} t the turn the reply belongs to (stale results are dropped)
     * @param {Promise<void>} finished resolves when BMO has finished saying the reply
     */
    run({ name, arg }, t, finished) {
      console.info('[BMO] action', name, arg);
      if (Object.hasOwn(LOOKS, name)) return lookLater({ name, arg }, t, finished);
      switch (name) {
        case 'play_music': return music.play(arg, t, finished);
        case 'stop_music': return music.player.stop();
        case 'sing': return music.sing(t, finished);
        case 'show_weather': return weather.show(arg, t, finished);
        case 'set_location': return arg && weather.setLocation(arg, t, finished);
        case 'set_timer': return alarms.setTimer(arg, t, finished);
        case 'set_alarm': return alarms.setAlarm(arg, t, finished);
        case 'stop_timer': return alarms.stop();
        case 'open': case 'search_web': case 'take_note': case 'volume':
          return arg ? pc.action(name, arg, t, finished) : undefined;
        case 'screenshot': return pc.screenshot(arg, t, finished);
        case 'lock_screen': return pc.lock(t, finished);
        case 'close_app': return arg ? pc.closeApp(arg, t, finished) : undefined;
        case 'clipboard_copy': return pc.copy(arg, t, finished);
        case 'create_file':
        case 'create_folder': return files.create(name, arg, t, finished);
        case 'write_file': return arg ? files.write(arg, t, finished) : undefined;
        default: return undefined;
      }
    },

    /** Facts about right now, for the system prompt. */
    context() {
      return [weather.context(), music.context(), alarms.context(), ...files.context()].filter(Boolean);
    },

    /** True while something is going on that an idle comment should not interrupt. */
    busy: () => music.player.playing || alarms.ringing || confirm.waiting || (alarms.timer.active && alarms.timer.msLeft < 10000),

    stopRinging: alarms.stopRinging,

    /** Actions whose data BMO can fetch before replying (see LOOKS). */
    canLookUp: (name) => Object.hasOwn(LOOKS, name),
    lookUp,
    /** Actions done without asking the LLM at all (a scripted line is enough). */
    isDirect: (name) => name === 'close_app' || name === 'clipboard_copy',
    runDirect({ name, arg }, t) {
      console.info('[BMO] direct action', name, arg);
      if (name === 'close_app') return pc.closeApp(arg, t, Promise.resolve());
      if (name === 'clipboard_copy') return pc.copy(arg, t, Promise.resolve(), true);
      return undefined;
    },

    /**
     * The friend answered while BMO waits for a yes/no: true if the message was the answer.
     * Anything else cancels the question (and is handled as a normal message).
     */
    answer: confirm.answer,
    get asking() { return confirm.waiting; },

    /** Home city from the settings panel. -> weather there; throws if the city is not found. */
    setHome: weather.setHome,
    get homeCity() { return weather.homeCity; },
  };
}
