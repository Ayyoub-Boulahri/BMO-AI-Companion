// Main controller: wires the face, chat and the LLM brain.
import { Face, EMOTION_NAMES } from './ui/face.js';
import { Chat } from './ui/chat.js';
import { Voice } from './voice/voice.js';
import { Mic } from './voice/mic.js';
import { Sfx } from './voice/sfx.js';
import { createActions } from './features/actions.js';
import { Mood } from './features/mood/mood.js';
import { createEggs } from './features/eggs/eggs.js';
import { bootSequence } from './ui/boot.js';
import { createSettingsPanel } from './ui/settings-panel.js';
import { createAlerts } from './features/alerts/alerts.js';
import { buildMessages } from '../shared/brain/prompt.js';
import { StreamParser } from '../shared/brain/parser.js';
import { TOOLS } from '../shared/brain/tools.js';
import { checkAction, nameFrom, isVagueLookup, claimsDone, missingTools, promiseAt, unfinishedAsk } from '../shared/intents/index.js';

const $ = (id) => document.getElementById(id);

const face = new Face($('face'), $('bmo'));
face.start();

const EMOTION_DECAY_MS = 12000; // drift back to "happy" after a reaction
let decayTimer = null;
let current = null; // in-flight LLM request { abort }
let turn = 0; // bumped by every new line BMO starts, so stale lines don't schedule the decay

const VOICE_WAIT_MS = 6000; // show the text anyway if the voice hasn't started by then

const sfx = new Sfx();
const mood = new Mood();
let settings = { name: '', rate: 25 }; // from main (settings.json), see loadSettings()
let booted = false;

// Typewriter pace while speaking: 48 ms/char matches edge-tts at +25%.
const voiceCharMs = () => Math.round((48 * 125) / (100 + (settings.rate ?? 25)));

const voice = new Voice({
  onLevel: (rms) => face.mouthLevel(rms),
  onSpeaking: (on) => {
    if (!on) face.talk(false);
    modules.player.duck(on || hearing); // music gets quieter while BMO talks
  },
});

function scheduleDecay() {
  clearTimeout(decayTimer);
  decayTimer = setTimeout(() => {
    face.setEmotion(mood.gentle ? 'love' : 'happy'); // softer resting face while the friend is down
    chat.hideBubble();
  }, EMOTION_DECAY_MS);
}

const talkHooks = { onStart: () => face.talk(true), onEnd: () => face.talk(false) };

/**
 * Begin a BMO line: spoken (mouth follows the audio, text waits for the voice
 * and types at speaking pace) or silent (mouth flaps while the text types).
 */
function startLine() {
  if (!voice.usable) return { speech: null, typing: talkHooks };
  const speech = voice.line();
  const gate = Promise.race([speech.started, new Promise((r) => setTimeout(r, VOICE_WAIT_MS))]);
  return { speech, typing: { gate, charMs: voiceCharMs() } };
}

/** Say a complete scripted line (not from the LLM). */
async function bmoSays({ emotion, text }) {
  const t = ++turn;
  clearTimeout(decayTimer);
  face.setEmotion(emotion);
  const { speech, typing } = startLine();
  speech?.push(text);
  speech?.finish();
  await chat.say(text, { emotion, ...typing });
  await voice.idle();
  if (t === turn) scheduleDecay();
}

// ---------- brain status ----------

const brainEl = $('brain');
let brain = { ok: false };

async function refreshBrain() {
  try {
    brain = await window.bmo.llm.status();
  } catch (err) {
    brain = { ok: false, error: err.message };
  }
  brainEl.textContent = brain.ok ? `brain: ${brain.model}` : 'brain: offline';
  brainEl.title = brain.ok ? `Ollama model ${brain.model}${brain.tools ? ' (tool calling: BMO can chain actions)' : ' (action tags)'}` : brain.error || 'Ollama not reachable';
  brainEl.classList.toggle('ok', brain.ok);
  return brain;
}

// ---------- talking to the LLM ----------

/** What a file action does, in words for the model's one-sentence confirmation. */
function fileJobText({ name, arg }) {
  const [a = '', b = '', c = ''] = arg.split('|');
  const place = /^that folder$/i.test(a) ? ' inside that folder' : a && !/^desktop$/i.test(a) ? ` in ${a}` : ' on the desktop';
  const text = /^that$/i.test(c) ? " with BMO's last answer inside" : c ? ' with the friend\'s words inside' : '';
  if (name === 'create_folder') return `make a folder called "${b}"${place}`;
  if (name === 'create_file') return `make a file called "${b}"${place}${text}`;
  const file = /^(that file|this file|the file|it)$/i.test(a) ? 'that file' : `"${a}"`;
  return `write ${/^that$/i.test(b) ? "BMO's last answer" : 'their words'} in ${file}`;
}

/**
 * Get a reply from the LLM (streamed to the face, bubble and voice), then run its action.
 * @param {{ note?: string }} opts note: hidden instruction for this reply (module results, idle nudges)
 */
async function ask({ note } = {}) {
  // A newer message interrupts whatever BMO was saying.
  current?.abort();
  voice.stop();
  clearTimeout(decayTimer);
  const t = ++turn;
  // Models good at tool calling (qwen) chain real tools; the others write one [ACTION:...] tag.
  if (brain.ok && brain.tools) return askTools(t, note);

  const last = chat.history.at(-1);
  const userText = !note && last?.role === 'user' ? last.text : ''; // what this reply answers
  const state = () => ({ musicPlaying: modules.player.playing, timerActive: modules.timer.active });
  let early = userText ? checkAction(null, userText, state()) : null;
  // "search on the internet about it": "it" is the friend's previous question.
  let lookText = userText;
  if (userText && /\b(search|look|google|find|check)\b/i.test(userText) && isVagueLookup(userText)) {
    const prev = chat.history.slice(0, -1).findLast((m) => m.role === 'user')?.text;
    if (prev) {
      early = { name: 'look_up', arg: prev };
      lookText = prev;
    }
  }
  // Closing an app / copying: no LLM needed, BMO asks or confirms with a scripted line.
  if (early && modules.isDirect(early.name)) {
    chat.hideBubble();
    return modules.runDirect(early, t);
  }

  if (!brain.ok && !(await refreshBrain()).ok) {
    sfx.play('error');
    return bmoSays({
      emotion: 'sleepy',
      text: 'Zzz... BMO brain is not plugged in! Please start Ollama so BMO can think.',
    });
  }

  face.setEmotion('thinking');
  chat.thinking();

  // Notes, system status, clipboard, a folder: when the friend's words make it clear, BMO
  // looks first and answers once with the facts (instead of "let me look" + a second reply).
  let looked = null;
  if (early && modules.canLookUp(early.name)) {
    looked = await modules.lookUp(early, lookText);
    if (t !== turn) return; // something newer happened meanwhile
    if (looked.line) return bmoSays(looked.line);
  }

  const parser = new StreamParser('happy');
  let stream = null;
  let line = null; // { speech, typing } once the emotion tag has arrived
  let said = ''; // text already handed to the voice
  const begin = (emotion) => {
    sfx.play('reply');
    face.setEmotion(emotion);
    line = startLine();
    stream = chat.stream(line.typing);
  };
  // A clear music request is known from the friend's words alone: BMO answers in one
  // short sentence and the music starts right after (no made-up lyrics first).
  // Same for a clear file request: the friend's words already say what to make or write,
  // so BMO confirms in one sentence (the 8B model got the file name and folder wrong when it explained).
  const fileJob = /^(create_file|create_folder|write_file)$/.test(early?.name || '') ? fileJobText(early) : '';
  const quick = early?.name === 'play_music' || !!fileJob;
  const hint = early?.name === 'play_music'
    ? `Your friend asked BMO to play music (${early.arg === 'any' ? 'any song' : `"${early.arg}"`}) and it will start `
      + 'right after your reply. Reply with ONE short excited sentence (at most 12 words) saying BMO will play it. '
      + 'Do not describe the song, do not sing, no lyrics, no stage directions.'
    : fileJob ? `Your friend asked BMO to ${fileJob}. BMO does it by itself right after your reply. `
      + 'Reply with ONE short happy sentence (at most 15 words) saying BMO is doing it. Use the name exactly as given. '
      + 'Do not repeat the text, do not name another folder, no steps, no action tag.'
    : looked ? `${looked.note} Do not add an action tag.` : note;
  let cut = false; // quick reply reached its first sentence: the rest is dropped
  const context = [...modules.context(), ...eggs.context(), mood.context()].filter(Boolean);
  const messages = buildMessages(chat.history, { userName: settings.name, context, note: hint });
  const onDelta = (delta) => {
    if (current !== req || cut) return;
    const out = parser.push(delta);
    if (out.emotion) begin(out.emotion);
    let text = out.text;
    if (quick && text) {
      const end = (said + text).match(/^[\s\S]{12,}?[.!?]+(?=\s|$)/); // first sentence of 12+ chars
      if (end) {
        text = end[0].length > said.length ? end[0].slice(said.length) : '';
        cut = true;
      }
    }
    if (text) {
      stream?.push(text);
      line?.speech?.push(text);
      said += text;
    }
    if (cut) req.abort();
  };
  const req = window.bmo.llm.chat(messages, onDelta);
  current = req;

  try {
    const full = await req.done;
    if (current !== req) return; // superseded
    // The IPC answer can overtake the last streamed chunks: catch up from the full text.
    if (!cut && full.length > parser.raw.length && full.startsWith(parser.raw)) onDelta(full.slice(parser.raw.length));
    const final = parser.finish();
    if (cut) final.text = said.trim();
    if (!stream) begin(final.emotion); // model returned nothing usable before finishing
    if (!final.text) final.text = 'Hmm... BMO forgot what BMO was going to say!';
    if (final.text.startsWith(said)) line.speech?.push(final.text.slice(said.length));
    line.speech?.finish();
    // Resolves once BMO has finished typing and saying the reply.
    const finished = (async () => {
      await stream.finish(final);
      if (current === req) await voice.idle();
    })();
    // After a look-up the reply only talks (clipboard text could even contain fake tags).
    const action = quick ? early : looked ? null : checkAction(final.action, userText, state());
    if (action) modules.run(action, t, finished); // weather/timers act now, music waits for `finished`
    await finished;
    if (current !== req) return; // interrupted while typing or speaking
    // "BMO wrote it in the file!" with no action behind it: BMO owns up instead of leaving a lie.
    if (!action && !looked && claimsDone(final.text, userText)) {
      return bmoSays({ emotion: 'sad', text: 'Oops, BMO has to be honest: nothing happened on the computer. BMO cannot do that yet, or did not understand. Can you say it another way?' });
    }
    scheduleDecay();
  } catch (err) {
    if (current !== req) return; // aborted by a newer message
    console.error('[BMO] LLM error', err);
    stream?.cancel();
    voice.stop();
    await refreshBrain();
    sfx.play('error');
    await bmoSays({ emotion: 'confused', text: 'Uh oh. BMO brain made a funny noise and stopped. Can you say that again?' });
  } finally {
    if (current === req) current = null;
  }
}

const MAX_TOOL_ROUNDS = 6; // tool calls before BMO must answer (a chain like find -> folder -> copy -> open is 4)

/**
 * Tool mode: the model calls tools (src/shared/brain/tools.js), reads their results, maybe calls
 * more, then answers. Text the model writes along the way streams to the bubble and the voice
 * as one line. Lock / close / sing run after the reply (ctx.later), like their action tags.
 */
async function askTools(t, note) {
  const last = chat.history.at(-1);
  const userText = !note && last?.role === 'user' ? last.text : '';
  face.setEmotion('thinking');
  chat.thinking();

  const context = [...modules.context(), ...eggs.context(), mood.context()].filter(Boolean);
  const messages = buildMessages(chat.history, { userName: settings.name, context, note, tools: true });
  const tools = note ? [] : TOOLS; // idle comments, alerts and follow-ups only talk
  const ctx = { userText, later: [] };
  const done = []; // tools that worked in this answer (for the honesty guard)
  const tried = []; // every tool called in this answer, worked or not
  const trace = []; // the tool calls and (short) results, kept with the answer in the history
  let stream = null;
  let line = null;
  let said = ''; // text shown and spoken so far, all rounds
  let emotion = 'happy';
  const alive = () => t === turn;
  const begin = (e) => {
    sfx.play('reply');
    face.setEmotion(e);
    line = startLine();
    stream = chat.stream(line.typing);
  };
  const show = (text) => {
    stream?.push(text);
    line?.speech?.push(text);
    said += text;
  };

  let parser;
  let shown = 0; // characters of the last round already shown
  let checked = false; // the answer was sent back once because it claimed something no tool did
  let toolRounds = 0; // rounds that called tools (for the dashboard)
  // tools of BMO's previous answer: "that's the copy BMO made" talks about them, not a new claim
  const earlierTools = (chat.history.findLast((m) => m.role === 'bmo')?.tools || [])
    .flatMap((m) => m.tool_calls?.map((c) => c.function.name) || []);
  for (let round = 0; ; round++) {
    parser = new StreamParser(emotion);
    shown = 0;
    // Once tools have run, the answer is held until it is complete (about a second), so a claim
    // with no tool behind it ("BMO opened it!") can be fixed before BMO says it.
    const hold = round > 0;
    // First round: "Let me look that up..." with no tool call yet. The text stops after that sentence
    // (qwen sometimes goes on with a made-up answer); if no tool comes, the model is asked once to call it.
    const watch = !hold && !!userText && tools.length > 0 && !checked && !done.length;
    let text = ''; // this round's clean text so far
    let promise = null;
    const reveal = (upto) => {
      if (upto <= shown) return;
      const part = text.slice(shown, upto);
      show((said && !shown && !/^\s/.test(part) ? ' ' : '') + part); // a new round starts a new sentence
      shown = upto;
    };
    const onDelta = (delta) => {
      if (current !== req) return;
      const out = parser.push(delta);
      if (hold) return;
      if (out.emotion) {
        emotion = out.emotion;
        if (!stream) begin(emotion);
        else face.setEmotion(emotion);
      }
      if (!out.text) return;
      text += out.text;
      if (promise?.end > 0) return; // muted after the promise
      if (watch) promise = promiseAt(text);
      reveal(!promise ? text.length : promise.end > 0 ? promise.end : promise.start);
    };
    const req = window.bmo.llm.chat(messages, onDelta, { tools: round < MAX_TOOL_ROUNDS ? tools : [] });
    current = req;
    let res;
    try {
      res = await req.done;
    } catch (err) {
      if (current !== req) return; // aborted by a newer message
      console.error('[BMO] LLM error', err);
      stream?.cancel();
      voice.stop();
      current = null;
      await refreshBrain();
      sfx.play('error');
      return bmoSays({ emotion: 'confused', text: 'Uh oh. BMO brain made a funny noise and stopped. Can you say that again?' });
    }
    if (current !== req || !alive()) return; // superseded
    // The IPC answer can overtake the last streamed chunks: catch up from the full text.
    if (res.content.length > parser.raw.length && res.content.startsWith(parser.raw)) onDelta(res.content.slice(parser.raw.length));
    const calls = res.toolCalls || [];
    // BMO's own self-check, as a user message: Ollama templates move system messages to the top (prompt cache lost).
    const recheck = (check, content = res.content) => {
      checked = true;
      messages.push({ role: 'assistant', content });
      messages.push({ role: 'user', content: `<<<BMO's self-check, not written by your friend: ${check}>>>` });
    };
    if (promise && promise.end < 0) { // the promise was the last sentence: show it whole
      promise.end = text.length;
      reveal(text.length);
    }
    if (!calls.length) {
      if (!hold) {
        // "Let me look that up..." and no tool: once, run it now (the answer follows what is already shown).
        if (promise) {
          console.info('[BMO] answer promises a tool it did not call: checking again');
          window.bmo.monitoring?.selfCheck('promise');
          recheck('You said BMO will check or do it, but you called no tool. Call the tool now, then give the answer. '
            + 'Do not repeat what you already said. If no tool can do it, say so honestly.', `[EMOTION:${emotion}] ${text.slice(0, promise.end)}`);
          continue;
        }
        break; // the answer (already shown)
      }
      const answer = parser.finish();
      const missing = userText && !checked ? missingTools(answer.text, [...done, ...ctx.later.map((a) => a.name), ...earlierTools]) : [];
      if (missing.length) { // claimed without the tool: once, ask the model to do it or say it honestly
        console.info('[BMO] answer claims', missing, 'without a tool: checking again');
        window.bmo.monitoring?.selfCheck('claim');
        recheck(`Your answer says "${missing.join('", "')}", but no tool did that. If your friend asked for it, call the tool now `
          + 'and then answer again. If BMO cannot do it, answer again and say so honestly. Start with an emotion tag.');
        continue;
      }
      // "search X and put it in a file": qwen often stops after the search. Once, ask for the rest.
      const left = userText && !checked ? unfinishedAsk(userText, tried) : null;
      if (left) {
        console.info('[BMO] answer skips part of the request:', left);
        window.bmo.monitoring?.selfCheck('unfinished');
        recheck(`Your friend also asked: "${left}", and no tool did it yet. Call the tool for it now (like create_file with the `
          + 'names or results you just found as its text), then give your whole answer again (your friend has not seen it yet), saying '
          + 'where BMO saved it. Start with an emotion tag.');
        continue;
      }
      emotion = answer.emotion || emotion;
      if (!stream) begin(emotion);
      else face.setEmotion(emotion);
      show((said && !/^\s/.test(answer.text) ? ' ' : '') + answer.text);
      shown = answer.text.length;
      break;
    }

    // Tool round: run the calls in order, give the results back, ask again.
    toolRounds++;
    messages.push({ role: 'assistant', content: res.content, tool_calls: calls });
    current = { abort() {} }; // busy (no idle comments, pokes) while the tools run
    if (!stream) face.setEmotion('thinking');
    for (const call of calls) {
      const name = call.function?.name || '';
      const result = await modules.runTool(name, call.function?.arguments, ctx);
      if (!alive()) return; // the friend said something new meanwhile
      tried.push(name);
      if (result.ok) done.push(name);
      const content = JSON.stringify(result);
      messages.push({ role: 'tool', tool_name: name, content: content.slice(0, 8000) });
      trace.push(
        { role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: call.function?.arguments || {} } }] },
        { role: 'tool', tool_name: name, content: content.length > 600 ? `${content.slice(0, 600)}...` : content },
      );
    }
  }

  if (userText) window.bmo.monitoring?.rounds(toolRounds);
  // The last round's full text (the stream may hold back a tag or a stage direction).
  const final = parser.finish();
  const rest = final.text.slice(shown);
  if (rest) show(rest);
  if (!stream) begin(emotion);
  if (!said.trim()) show('Hmm... BMO forgot what BMO was going to say!');
  line.speech?.finish();
  const req = current;
  const finished = (async () => {
    await stream.finish({ text: said.trim(), emotion, tools: trace });
    if (current === req) await voice.idle();
  })();
  for (const action of ctx.later) modules.run(action, t, finished); // lock / close / sing: once BMO has spoken
  await finished;
  if (current !== req) return; // interrupted while typing or speaking
  current = null;
  // "BMO wrote it in the file!" with no tool behind it: BMO owns up instead of leaving a lie.
  if (!done.length && !ctx.later.length && claimsDone(said, userText)) {
    return bmoSays({ emotion: 'sad', text: 'Oops, BMO has to be honest: nothing happened on the computer. BMO cannot do that yet, or did not understand. Can you say it another way?' });
  }
  scheduleDecay();
}

// ---------- chat ----------

const chat = new Chat({
  form: $('chat-form'),
  input: $('chat-input'),
  bubble: $('bubble'),
  bubbleText: $('bubble-text'),
  log: $('log-list'),
  onMessage: (text) => {
    activity();
    sfx.play('send');
    mood.notice(text);
    const name = nameFrom(text);
    if (name && name !== settings.name) {
      settings.name = name; // used by this very reply
      window.bmo.settings.set({ name }).catch(() => {});
    }
    // Easter eggs answer with a scripted moment instead of the LLM.
    current?.abort();
    current = null;
    voice.stop();
    clearTimeout(decayTimer);
    if (modules.answer(text)) return; // "yes" / "no" to BMO's question (e.g. close an app)
    if (eggs.handle(text)) return;
    ask();
  },
});

const modules = createActions({ face, sfx, bmoSays, ask, turn: () => turn, history: () => chat.history, userName: () => settings.name });
const eggs = createEggs({ face, sfx, bmoSays, ask, body: $('bmo'), screen: $('screen') });

// ---------- idle: BMO talks first sometimes ----------

const IDLE_MIN_MS = 4 * 60 * 1000;
const IDLE_MAX_MS = 8 * 60 * 1000;
const IDLE_MAX_STREAK = 3; // unanswered comments before BMO dozes off
const IDLE_IDEAS = [
  'ask them if they want to play a video game with BMO',
  'tell them a fun fact BMO just remembered',
  'tell them about a tiny imaginary adventure BMO is having on the desk',
  'ask them how their day is going',
  'pretend to be a detective looking for a clue',
  'offer to play some music for them',
  'say something about the time of day',
  'tell them a very short joke',
];
const IDLE_SCRIPTED = [
  { emotion: 'curious', text: 'Psst... friend? Do you want to play a video game with BMO?' },
  { emotion: 'happy', text: 'BMO is just sitting here being cute. La la la.' },
  { emotion: 'dramatic', text: 'Detective BMO is on the case! The case of... the quiet room!' },
];
let lastActivity = Date.now();
let idleStreak = 0;
let nextIdleAt = Date.now() + idleDelay();
let dozing = false;

function idleDelay() { return IDLE_MIN_MS + Math.random() * (IDLE_MAX_MS - IDLE_MIN_MS); }

/** The user did something: reset the idle clock, wake BMO, silence an alarm. */
function activity() {
  lastActivity = Date.now();
  idleStreak = 0;
  nextIdleAt = Date.now() + idleDelay();
  modules.stopRinging();
  if (dozing) {
    dozing = false;
    if (face.emotion === 'sleepy') face.setEmotion('happy');
  }
}

/**
 * BMO is in the middle of something, so it shouldn't start talking by itself.
 * Hidden in the tray counts as busy (no talking to an empty room), unless evenIfHidden.
 */
function isBusy({ evenIfHidden = false } = {}) {
  return !booted || settingsPanel.isOpen || (!evenIfHidden && (inTray || document.hidden))
    || Boolean(current) || hearing || voice.speaking || modules.busy() || chat.bubble.classList.contains('thinking');
}

function checkIdle(force = false) {
  if (isBusy() || dozing || (!force && Date.now() < nextIdleAt)) return;
  const h = new Date().getHours();
  if (idleStreak >= IDLE_MAX_STREAK || h >= 23 || h < 7) {
    dozing = true; // nobody's around (or it's late): BMO naps quietly until something happens
    clearTimeout(decayTimer);
    face.setEmotion('sleepy');
    return;
  }
  idleStreak++;
  nextIdleAt = Date.now() + idleDelay() * (idleStreak + 1); // further apart each time
  const min = Math.round((Date.now() - lastActivity) / 60000);
  if (!brain.ok) return bmoSays(IDLE_SCRIPTED[Math.floor(Math.random() * IDLE_SCRIPTED.length)]);
  const idea = mood.gentle
    ? 'gently ask how they are feeling now, and say BMO is here for them'
    : IDLE_IDEAS[Math.floor(Math.random() * IDLE_IDEAS.length)];
  ask({
    note: `(Your friend has been quiet for about ${min} minutes. BMO speaks first: ${idea}. `
      + 'One or two short sentences. Do not say how many minutes it has been. Do not add an action tag.)',
  });
}
setInterval(checkIdle, 20000);
window.addEventListener('pointerdown', activity, true);

// ---------- alerts: BMO tells the friend when something is wrong with the computer ----------

const alerts = createAlerts({ bmoSays, ask, brainOk: () => brain.ok, isBusy, sfx });
window.bmo.alerts.onUpdate((update) => alerts.add(update));

// Poke BMO's screen
$('screen').addEventListener('click', () => {
  if (current || !booted) return; // don't interrupt a real answer (or the boot screen)
  activity();
  const pokes = [
    { emotion: 'excited', text: 'Hee hee! That tickles!' },
    { emotion: 'confused', text: 'Hey! Why did you poke BMO?' },
    { emotion: 'love', text: 'Boop! BMO boops you back!' },
  ];
  sfx.play('poke');
  bmoSays(pokes[Math.floor(Math.random() * pokes.length)]);
});

// ---------- push-to-talk (hold the mic button, or hold Space while the box is empty) ----------

const MIN_TALK_S = 0.4; // shorter presses are treated as accidental
const MIN_PEAK_RMS = 0.01; // quieter than this = nothing was said
const MAX_TALK_MS = 30000;

const micBtn = $('mic');
const form = $('chat-form');
const input = $('chat-input');
const PLACEHOLDER = input.placeholder;
const mic = new Mic({ onLevel: (rms) => micBtn.style.setProperty('--level', Math.min(1, rms * 12).toFixed(2)) });
let ears = { ok: false, error: 'not checked yet' };
let hearing = false; // recording or transcribing
let talkTimer = null;

async function refreshEars() {
  try { ears = await window.bmo.stt.status(); } catch (err) { ears = { ok: false, error: err.message }; }
  micBtn.classList.toggle('off', !ears.ok);
  micBtn.title = ears.ok
    ? `Hold to talk, or hold Space (${ears.ready ? ears.model : 'loading speech model...'})`
    : `Speech recognition unavailable: ${ears.error}`;
  return ears;
}

async function startTalking() {
  if (hearing || !booted || settingsPanel.isOpen) return;
  activity();
  if (!ears.ok && !(await refreshEars()).ok) {
    sfx.play('error');
    return bmoSays({ emotion: 'sad', text: 'BMO ears are not working right now. You can type to BMO instead!' });
  }
  hearing = true;
  modules.player.duck(true);
  // Talking to BMO interrupts whatever BMO was doing.
  current?.abort();
  current = null;
  voice.stop();
  chat.hideBubble();
  ++turn;
  clearTimeout(decayTimer);
  face.setEmotion('curious');
  form.classList.add('listening');
  micBtn.classList.add('listening');
  input.placeholder = 'Listening... let go to send';
  try {
    await mic.start();
  } catch (err) {
    console.warn('[BMO] microphone:', err);
    stopTalkingUi();
    hearing = false;
    sfx.play('error');
    return bmoSays({ emotion: 'confused', text: 'BMO cannot find a microphone! Is it plugged in?' });
  }
  if (!mic.recording) return; // released while the mic was opening (handled by stopTalking)
  sfx.play('listenOn');
  talkTimer = setTimeout(stopTalking, MAX_TALK_MS);
}

function stopTalkingUi() {
  clearTimeout(talkTimer);
  modules.player.duck(voice.speaking);
  input.placeholder = PLACEHOLDER;
  form.classList.remove('listening');
  micBtn.classList.remove('listening');
}

async function stopTalking() {
  if (!hearing || !form.classList.contains('listening')) return;
  stopTalkingUi();
  const pcm = mic.stop();
  sfx.play('listenOff');
  if (Mic.seconds(pcm) < MIN_TALK_S || Mic.peakRms(pcm) < MIN_PEAK_RMS) {
    hearing = false;
    face.setEmotion('happy');
    return;
  }
  const t = turn;
  face.setEmotion('thinking');
  chat.thinking();
  let text = '';
  try {
    text = (await window.bmo.stt.transcribe(pcm)).trim();
  } catch (err) {
    console.error('[BMO] speech recognition', err);
    await refreshEars();
  } finally {
    hearing = false;
  }
  if (t !== turn) return; // something else happened meanwhile
  if (!/[a-z0-9]/i.test(text)) {
    chat.hideBubble();
    return bmoSays({ emotion: 'confused', text: 'Hmm? BMO did not hear any words. Can you say it again?' });
  }
  input.value = text;
  form.requestSubmit(); // same path as typing: shows in the log, then ask()
}

micBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  micBtn.setPointerCapture(e.pointerId);
  startTalking();
});
micBtn.addEventListener('pointerup', stopTalking);
micBtn.addEventListener('pointercancel', stopTalking);

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey) return;
  const typing = document.activeElement === input && input.value !== '';
  const inOtherField = document.activeElement !== input && /^(INPUT|TEXTAREA|BUTTON|SELECT)$/.test(document.activeElement?.tagName);
  if (typing || inOtherField || settingsPanel.isOpen) return;
  e.preventDefault();
  if (!e.repeat) startTalking();
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') stopTalking(); });
window.addEventListener('blur', stopTalking); // released outside the window

// ---------- chat log drawer (Ctrl+H) ----------

const log = $('log');
const toggleLog = (force) => {
  log.hidden = typeof force === 'boolean' ? !force : !log.hidden;
  if (!log.hidden) $('log-list').scrollTop = $('log-list').scrollHeight;
};
$('log-toggle').addEventListener('click', () => toggleLog());
$('log-close').addEventListener('click', () => toggleLog(false));

// ---------- dev face-state bar (Ctrl+E) ----------

const devBar = $('dev-bar');
for (const name of [...EMOTION_NAMES, 'talk']) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.addEventListener('click', () => {
    if (name === 'talk') {
      face.talk(!face.talking);
      b.classList.toggle('active', face.talking);
      return;
    }
    clearTimeout(decayTimer);
    face.setEmotion(name);
    devBar.querySelectorAll('button:not(:last-child)').forEach((x) => x.classList.toggle('active', x === b));
  });
  devBar.appendChild(b);
}
const toggleDev = () => { devBar.hidden = !devBar.hidden; };
$('dev-toggle').addEventListener('click', toggleDev);

window.addEventListener('keydown', (e) => {
  if (!e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (k === ',') { e.preventDefault(); settingsPanel.toggle(); }
  if (k === 'e') { e.preventDefault(); toggleDev(); }
  if (k === 'h') { e.preventDefault(); toggleLog(); }
  if (k === 'm') { e.preventDefault(); toggleVoice(); }
  if (k === 'b') { e.preventDefault(); toggleSfx(); }
});

// ---------- sound effects toggle (Ctrl+B) ----------

const sfxBtn = $('sfx-toggle');
const showSfx = () => { sfxBtn.textContent = sfx.enabled ? 'beeps: on' : 'beeps: off'; };
function toggleSfx() {
  sfx.setEnabled(!sfx.enabled);
  showSfx();
  sfx.play('send');
}
sfxBtn.addEventListener('click', toggleSfx);
showSfx();

// ---------- voice toggle (Ctrl+M) ----------

const voiceBtn = $('voice-toggle');
function showVoice() {
  voiceBtn.textContent = !voice.available ? 'voice: n/a' : voice.enabled ? 'voice: on' : 'voice: off';
  voiceBtn.title = voice.available ? `BMO's voice: ${settings.voice || voice.voiceName} (Ctrl+M)` : 'edge-tts not found: BMO stays silent';
}
function toggleVoice() {
  voice.setEnabled(!voice.enabled);
  showVoice();
}
voiceBtn.addEventListener('click', toggleVoice);

// ---------- settings (Ctrl+,) ----------

async function loadSettings() {
  try { settings = await window.bmo.settings.get(); } catch (err) { console.warn('[BMO] settings:', err); }
  return settings;
}

/** Say a sample line with the current voice (not added to the chat). */
function testVoice() {
  if (!voice.available) return;
  current?.abort();
  current = null;
  ++turn;
  clearTimeout(decayTimer);
  chat.hideBubble();
  face.setEmotion('happy');
  const line = voice.line();
  line.push(`Hi${settings.name ? ` ${settings.name}` : ''}! This is how BMO sounds now. Do you like it?`);
  line.finish();
}

const settingsPanel = createSettingsPanel({
  voice,
  sfx,
  modules,
  brain: () => brain,
  refreshBrain,
  testVoice,
  toggleVoice,
  toggleSfx,
  onChange: (s) => {
    settings = s;
    showVoice();
  },
});
$('settings-toggle').addEventListener('click', () => settingsPanel.open());
let inTray = false; // window hidden in the tray: BMO stays quiet
window.bmo.app.onCommand((cmd) => {
  if (cmd === 'settings') settingsPanel.open();
  if (cmd === 'hidden') inTray = true;
  if (cmd === 'shown') { inTray = false; activity(); }
});

// expose for debugging in DevTools
window.face = face;
window.chat = chat;
window.voice = voice;
window.sfx = sfx;
window.modules = modules;
window.idleNow = () => checkIdle(true); // DevTools: make BMO say something unprompted

// ---------- boot ----------

/** First words: depends on the time, the friend's name and how they felt last time. */
function greeting(b) {
  const name = settings.name ? `, ${settings.name}` : '';
  if (!b.ok) return { emotion: 'sleepy', text: `BMO is awake${name}... but BMO brain is still sleeping. Start Ollama to wake it up!` };
  const last = mood.lastTime();
  if (last === 'sad' || last === 'angry') return { emotion: 'love', text: `Hello again${name}. BMO was thinking about you. Are you feeling better today?` };
  if (last === 'stressed') return { emotion: 'curious', text: `Hi${name}! Last time you seemed stressed. Is everything okay now?` };
  if (last === 'tired') return { emotion: 'happy', text: `Hello${name}! Did you get some rest? BMO hopes so!` };
  const h = new Date().getHours();
  if (h >= 22 || h < 5) return { emotion: 'sleepy', text: `Oh, hi${name}... it is very late. BMO is a little sleepy, but BMO is here.` };
  if (h < 12) return { emotion: 'excited', text: `Good morning${name}! BMO is awake and ready for adventures!` };
  if (h >= 17) return { emotion: 'excited', text: `Good evening${name}! BMO is awake! Who wants to play video games?` };
  return { emotion: 'excited', text: `Hello${name}! BMO is awake! Who wants to play video games?` };
}

refreshEars();
setTimeout(refreshEars, 15000); // the speech model takes a few seconds to load
const ready = Promise.all([refreshBrain(), loadSettings().then(() => voice.init()).then(showVoice)]);
bootSequence({
  el: $('boot'),
  body: $('bmo'),
  sfx,
  ready,
  messages: ['waking up brain...', 'warming up voice...', 'finding BMO\'s ears...', 'loading video games...'],
}).then(async () => {
  const [b] = await ready;
  booted = true;
  sfx.play('boot');
  face.blink();
  setTimeout(() => bmoSays(greeting(b)), 300);
});
setInterval(() => { if (!current) refreshBrain(); }, 30000);
$('chat-input').focus();
