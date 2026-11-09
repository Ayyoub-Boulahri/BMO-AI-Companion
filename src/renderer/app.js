// Main controller: wires the face, chat and the LLM brain.
import { Face, EMOTION_NAMES } from './face.js';
import { Chat } from './chat.js';
import { Voice } from './voice.js';
import { Mic } from './mic.js';
import { Sfx } from './sfx.js';
import { createModules } from './modules.js';
import { buildMessages, StreamParser, checkAction } from '../llm/personality.js';

const $ = (id) => document.getElementById(id);

const face = new Face($('face'), $('bmo'));
face.start();

const EMOTION_DECAY_MS = 12000; // drift back to "happy" after a reaction
let decayTimer = null;
let current = null; // in-flight LLM request { abort }
let turn = 0; // bumped by every new line BMO starts, so stale lines don't schedule the decay

const VOICE_CHAR_MS = 48; // typewriter pace while speaking, ~ edge-tts speed at +25%
const VOICE_WAIT_MS = 6000; // show the text anyway if the voice hasn't started by then

const sfx = new Sfx();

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
    face.setEmotion('happy');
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
  return { speech, typing: { gate, charMs: VOICE_CHAR_MS } };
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
  brainEl.title = brain.ok ? `Ollama model ${brain.model}` : brain.error || 'Ollama not reachable';
  brainEl.classList.toggle('ok', brain.ok);
  return brain;
}

// ---------- talking to the LLM ----------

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

  if (!brain.ok && !(await refreshBrain()).ok) {
    sfx.play('error');
    return bmoSays({
      emotion: 'sleepy',
      text: 'Zzz... BMO brain is not plugged in! Please start Ollama so BMO can think.',
    });
  }

  face.setEmotion('thinking');
  chat.thinking();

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
  const last = chat.history.at(-1);
  const userText = !note && last?.role === 'user' ? last.text : ''; // what this reply answers
  const state = () => ({ musicPlaying: modules.player.playing, timerActive: modules.timer.active });
  // A clear music request is known from the friend's words alone: BMO answers in one
  // short sentence and the music starts right after (no made-up lyrics first).
  const early = userText ? checkAction(null, userText, state()) : null;
  const quick = early?.name === 'play_music';
  const hint = quick
    ? `Your friend asked BMO to play music (${early.arg === 'any' ? 'any song' : `"${early.arg}"`}) and it will start `
      + 'right after your reply. Reply with ONE short excited sentence (at most 12 words) saying BMO will play it. '
      + 'Do not describe the song, do not sing, no lyrics, no stage directions.'
    : note;
  let cut = false; // quick reply reached its first sentence: the rest is dropped
  const messages = buildMessages(chat.history, { context: modules.context(), note: hint });
  const req = window.bmo.llm.chat(messages, (delta) => {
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
  });
  current = req;

  try {
    await req.done;
    if (current !== req) return; // superseded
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
    const action = quick ? early : checkAction(final.action, userText, state());
    if (action) modules.run(action, t, finished); // weather/timers act now, music waits for `finished`
    await finished;
    if (current !== req) return; // interrupted while typing or speaking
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

// ---------- chat ----------

const chat = new Chat({
  form: $('chat-form'),
  input: $('chat-input'),
  bubble: $('bubble'),
  bubbleText: $('bubble-text'),
  log: $('log-list'),
  onMessage: () => {
    activity();
    sfx.play('send');
    ask();
  },
});

const modules = createModules({ face, sfx, bmoSays, ask, turn: () => turn });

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

function checkIdle(force = false) {
  const busy = current || hearing || voice.speaking || modules.busy() || chat.bubble.classList.contains('thinking');
  if (busy || dozing || (!force && Date.now() < nextIdleAt)) return;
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
  const idea = IDLE_IDEAS[Math.floor(Math.random() * IDLE_IDEAS.length)];
  ask({
    note: `(Your friend has been quiet for about ${min} minutes. BMO speaks first: ${idea}. `
      + 'One or two short sentences. Do not say how many minutes it has been. Do not add an action tag.)',
  });
}
setInterval(checkIdle, 20000);
window.addEventListener('pointerdown', activity, true);

// Poke BMO's screen
$('screen').addEventListener('click', () => {
  if (current) return; // don't interrupt a real answer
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
  if (hearing) return;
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
  const inOtherField = document.activeElement !== input && /^(INPUT|TEXTAREA|BUTTON)$/.test(document.activeElement?.tagName);
  if (typing || inOtherField) return;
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
  voiceBtn.title = voice.available ? `BMO's voice: ${voice.voiceName} (Ctrl+M)` : 'edge-tts not found: BMO stays silent';
}
function toggleVoice() {
  voice.setEnabled(!voice.enabled);
  showVoice();
}
voiceBtn.addEventListener('click', toggleVoice);

// expose for debugging in DevTools
window.face = face;
window.chat = chat;
window.voice = voice;
window.sfx = sfx;
window.modules = modules;
window.idleNow = () => checkIdle(true); // DevTools: make BMO say something unprompted

// ---------- boot ----------
refreshEars();
setTimeout(refreshEars, 15000); // the speech model takes a few seconds to load
Promise.all([refreshBrain(), voice.init().then(showVoice)]).then(([b]) => {
  sfx.play('boot');
  setTimeout(() => bmoSays(b.ok
    ? { emotion: 'excited', text: 'Hello! BMO is awake! Who wants to play video games?' }
    : { emotion: 'sleepy', text: 'BMO is awake... but BMO brain is still sleeping. Start Ollama to wake it up!' }), 400);
});
setInterval(() => { if (!current) refreshBrain(); }, 30000);
$('chat-input').focus();
