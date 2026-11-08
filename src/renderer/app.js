// Main controller: wires the face, chat and the LLM brain.
import { Face, EMOTION_NAMES } from './face.js';
import { Chat } from './chat.js';
import { Voice } from './voice.js';
import { buildMessages, StreamParser } from '../llm/personality.js';

const $ = (id) => document.getElementById(id);

const face = new Face($('face'), $('bmo'));
face.start();

const EMOTION_DECAY_MS = 12000; // drift back to "happy" after a reaction
let decayTimer = null;
let current = null; // in-flight LLM request { abort }
let turn = 0; // bumped by every new line BMO starts, so stale lines don't schedule the decay

const VOICE_CHAR_MS = 55; // typewriter pace while speaking, ~ edge-tts speed at +10%
const VOICE_WAIT_MS = 6000; // show the text anyway if the voice hasn't started by then

const voice = new Voice({
  onLevel: (rms) => face.mouthLevel(rms),
  onSpeaking: (on) => { if (!on) face.talk(false); },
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

async function ask() {
  // A newer message interrupts whatever BMO was saying.
  current?.abort();
  voice.stop();
  clearTimeout(decayTimer);
  ++turn;

  if (!brain.ok && !(await refreshBrain()).ok) {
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
    face.setEmotion(emotion);
    line = startLine();
    stream = chat.stream(line.typing);
  };
  const req = window.bmo.llm.chat(buildMessages(chat.history), (delta) => {
    if (current !== req) return;
    const out = parser.push(delta);
    if (out.emotion) begin(out.emotion);
    if (out.text) {
      stream?.push(out.text);
      line?.speech?.push(out.text);
      said += out.text;
    }
  });
  current = req;

  try {
    await req.done;
    if (current !== req) return; // superseded
    const final = parser.finish();
    if (!stream) begin(final.emotion); // model returned nothing usable before finishing
    if (!final.text) final.text = 'Hmm... BMO forgot what BMO was going to say!';
    if (final.text.startsWith(said)) line.speech?.push(final.text.slice(said.length));
    line.speech?.finish();
    await stream.finish(final);
    if (current !== req) return; // interrupted while still typing
    await voice.idle();
    if (current !== req) return; // interrupted while still speaking
    if (final.action) console.info('[BMO] action requested:', final.action); // routed in Phase 4
    scheduleDecay();
  } catch (err) {
    if (current !== req) return; // aborted by a newer message
    console.error('[BMO] LLM error', err);
    stream?.cancel();
    voice.stop();
    await refreshBrain();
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
  onMessage: () => ask(),
});

// Poke BMO's screen
$('screen').addEventListener('click', () => {
  if (current) return; // don't interrupt a real answer
  const pokes = [
    { emotion: 'excited', text: 'Hee hee! That tickles!' },
    { emotion: 'confused', text: 'Hey! Why did you poke BMO?' },
    { emotion: 'love', text: 'Boop! BMO boops you back!' },
  ];
  bmoSays(pokes[Math.floor(Math.random() * pokes.length)]);
});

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
});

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
window.voice = voice;

// ---------- boot ----------
Promise.all([refreshBrain(), voice.init().then(showVoice)]).then(([b]) => {
  setTimeout(() => bmoSays(b.ok
    ? { emotion: 'excited', text: 'Hello! BMO is awake! Who wants to play video games?' }
    : { emotion: 'sleepy', text: 'BMO is awake... but BMO brain is still sleeping. Start Ollama to wake it up!' }), 400);
});
setInterval(() => { if (!current) refreshBrain(); }, 30000);
$('chat-input').focus();
