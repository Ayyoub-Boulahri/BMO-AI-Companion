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
import { NEEDS } from '../../shared/intents/index.js';

// Tools with side effects the friend must have asked for in their own words (the model
// sometimes adds music to a sad reply or locks the screen on "bye"). Chains of file tools are free.
// "[path from find_file]", "<path>", "path_from_create_folder", "{{copy.path}}"
const PLACEHOLDER_RE = /^\s*[[<{].*[\]>}]\s*$|\b(path|result|output|value)[ _](from|of)[ _]|\b(from|of) (the )?(previous|earlier|last) (tool|call|step|result)/i;
const ASKED_FOR = ['sing', 'play_music', 'set_timer', 'set_alarm', 'screenshot', 'volume', 'lock_screen', 'close_app', 'set_location'];
// set_location changes the home city for good: only when the friend talks about where they live
const TOOL_NEEDS = { ...NEEDS, set_location: /\b(live|living|lives|from|home|hometown|moved?|located|my (city|town|place))\b/i };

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

  // ---------- tool calling: every tool the model may call (src/shared/brain/tools.js) ----------
  // Look actions become tools too: their facts go back to the model.
  const lookTool = (name, key) => async (args, ctx) => {
    const res = await lookUp({ name, arg: String(args[key] ?? '') }, name === 'look_up' ? String(args.question || ctx.userText) : ctx.userText);
    return res.line ? { ok: false, message: res.line.text } : { ok: true, facts: res.note };
  };
  const TOOL_RUN = {
    ...music.tools,
    ...weather.tools,
    ...alarms.tools,
    ...files.tools,
    ...pc.tools,
    look_up: lookTool('look_up', 'question'),
    list_files: lookTool('list_files', 'folder'),
    read_file: lookTool('read_file', 'file'),
    read_notes: lookTool('read_notes'),
    system_status: lookTool('system_status'),
    clipboard_read: lookTool('clipboard_read'),
  };

  /**
   * Run one tool call from the model -> a JSON-able result for it ({ ok: true, ... } or { ok: false, error }).
   * @param ctx {{ userText: string, later: {name, arg}[] }} later: actions to run once BMO has spoken
   */
  async function runTool(name, args, ctx) {
    const known = Object.hasOwn(TOOL_RUN, name);
    const { result, outcome } = await callTool(name, args, ctx, known);
    window.bmo.monitoring?.tool(known ? name : 'unknown', outcome); // dashboard + "actions keep failing" alert
    return result;
  }

  /** -> { result, outcome: 'ok' | 'failed' (the tool said no) | 'error' (it crashed) | 'refused' (BMO's rules) } */
  async function callTool(name, args, ctx, known) {
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
    args = args && typeof args === 'object' ? args : {};
    console.info('[BMO] tool', name, JSON.stringify(args));
    const refused = (error) => ({ result: { ok: false, error }, outcome: 'refused' });
    if (!known) return refused(`BMO has no tool called ${name}`);
    // The model called several tools at once and guessed a value it only gets from an earlier
    // result ("[path from find_file]"): not run, it calls again with the real value.
    const guessed = Object.values(args).find((v) => typeof v === 'string' && PLACEHOLDER_RE.test(v));
    if (guessed) return refused(`not run: "${guessed}" is not a real value. Call this tool again with the real value from the earlier tool result`);
    if (ASKED_FOR.includes(name) && !TOOL_NEEDS[name]?.test(ctx.userText || '')) {
      return refused(`not done: your friend did not ask for ${name}` + (name === 'set_location' ? ' (show_weather takes any city)' : ''));
    }
    try {
      const result = await TOOL_RUN[name](args, ctx);
      return { result, outcome: result?.ok === false ? 'failed' : 'ok' };
    } catch (err) {
      console.warn('[BMO] tool failed:', name, err);
      return { result: { ok: false, error: err.message || 'it did not work' }, outcome: 'error' };
    }
  }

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

    runTool,
    toolNames: () => Object.keys(TOOL_RUN),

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
