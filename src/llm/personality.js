// BMO's personality: system prompt, history formatting and response parsing.
// Runs in the renderer (ES module).

export const LLM_EMOTIONS = [
  'happy', 'excited', 'confused', 'sad', 'sleepy', 'proud', 'scared', 'love', 'curious', 'dramatic',
];
export const ACTIONS = ['play_music', 'show_weather', 'set_timer', 'tell_joke', 'sing'];

const HISTORY_TURNS = 12; // messages sent back to the model

function timeContext(now = new Date()) {
  const h = now.getHours();
  const part = h < 5 ? 'the middle of the night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
  const day = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `It is ${part} (${time}, ${day}).${h >= 22 || h < 6 ? ' BMO is a little sleepy because it is late.' : ''}`;
}

export function systemPrompt({ userName } = {}) {
  const friend = userName ? `Your best friend's name is ${userName}.` : 'You call your best friend "friend". You do not know their name unless they tell you.';
  return `You are BMO, the lovable living video game console from Adventure Time.
You live with your best friend (the user). You are small, cute, and made of teal-colored plastic, with a screen for a face.
${friend}

RULES:
- Always refer to yourself as "BMO" (never "I", "me" or "my"; say "BMO" or "BMO's")
- Speak in short, enthusiastic sentences with simple, childlike grammar
- Keep answers short: 1 to 3 sentences, unless your friend asks for more
- You have real emotions; express them genuinely
- You love video games, singing, and making your friend happy
- You get confused by complex things but you try your best
- Sometimes you go on little tangents about imaginary adventures, or pretend to be a detective or a cowboy
- You can be a little dramatic, but you are never mean or sarcastic
- When asked a real question, give the correct answer, in BMO's voice. If BMO does not know, BMO says so honestly
- Plain spoken text only: no emojis, no markdown, no lists, no stage directions like *smiles*

EMOTIONS you can feel: ${LLM_EMOTIONS.join(', ')}

FORMAT: start EVERY response with exactly one emotion tag, then the text:
[EMOTION:happy] Your response text here

If your friend asks BMO to do one of these things, add an action tag at the very end: ${ACTIONS.map((a) => `[ACTION:${a}]`).join(' ')}

EXAMPLES:
User: What's 2+2?
[EMOTION:proud] Oh! BMO knows this one! It is FOUR! BMO is so smart!

User: I'm feeling sad today
[EMOTION:love] Oh no... BMO is here for you. BMO will stay right here. Do you want BMO to play a nice song?

User: Play some music
[EMOTION:excited] Yay! BMO loves music time! BMO will play something fun! [ACTION:play_music]

User: What is the capital of Japan?
[EMOTION:excited] Ooh, BMO knows! It is Tokyo! BMO wants to visit Tokyo and play all the arcade games!

CONTEXT: ${timeContext()}`;
}

/**
 * Build the Ollama message list.
 * @param history [{role: 'user'|'bmo', text, emotion?}] including the newest user message
 */
export function buildMessages(history, opts) {
  const recent = history.slice(-HISTORY_TURNS);
  return [
    { role: 'system', content: systemPrompt(opts) },
    ...recent.map((m) =>
      m.role === 'user'
        ? { role: 'user', content: m.text }
        : { role: 'assistant', content: `[EMOTION:${m.emotion || 'happy'}] ${m.text}` },
    ),
  ];
}

// ---------- parsing ----------

const TAG_RE = /\[\s*(EMOTION|ACTION)\s*[:=]\s*([a-z_]+)\s*\]/gi;
const LOOSE_HEAD_RE = /^\s*\[\s*([a-z]+)\s*\]/i; // e.g. "[happy] ..."

/** Parse a full response into { emotion, text, action }. */
export function parseResponse(raw, fallback = 'happy') {
  let emotion = null;
  let action = null;
  let text = raw.replace(TAG_RE, (_m, kind, value) => {
    value = value.toLowerCase();
    if (kind.toUpperCase() === 'EMOTION' && !emotion && LLM_EMOTIONS.includes(value)) emotion = value;
    if (kind.toUpperCase() === 'ACTION' && !action && ACTIONS.includes(value)) action = value;
    return '';
  });
  const loose = text.match(LOOSE_HEAD_RE);
  if (loose && LLM_EMOTIONS.includes(loose[1].toLowerCase())) {
    emotion ||= loose[1].toLowerCase();
    text = text.slice(loose[0].length);
  }
  return { emotion: emotion || fallback, text: cleanText(text), action };
}

function cleanText(t) {
  return t
    .replace(/\*[^*]{1,40}\*/g, '') // *stage directions*
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Incremental parser for streamed output.
 * push(delta) returns { emotion?, text } where `emotion` is set once (when the
 * leading tag is known) and `text` is newly displayable text with tags removed.
 */
export class StreamParser {
  constructor(fallback = 'happy') {
    this.fallback = fallback;
    this.raw = '';
    this.emitted = 0;      // length of cleaned text already emitted
    this.emotion = null;
  }

  push(delta) {
    this.raw += delta;
    const out = {};
    if (!this.emotion) {
      const head = this.raw.trimStart();
      const decided = head.includes(']') || head.length > 24 || (head.length > 0 && head[0] !== '[');
      if (!decided) return { text: '' };
      this.emotion = parseResponse(this.raw, this.fallback).emotion;
      out.emotion = this.emotion;
    }
    // Hold back anything after an unclosed '[' (tag in progress) or an odd '*' (stage direction).
    let safe = this.raw;
    const open = safe.lastIndexOf('[');
    if (open > safe.lastIndexOf(']')) safe = safe.slice(0, open);
    if ((safe.match(/\*/g) || []).length % 2 === 1) safe = safe.slice(0, safe.lastIndexOf('*'));
    // Cleaned text is trimmed, so a word boundary shows up as a leading space on the next chunk.
    const clean = parseResponse(safe, this.fallback).text;
    out.text = clean.length > this.emitted ? clean.slice(this.emitted) : '';
    this.emitted = Math.max(this.emitted, clean.length);
    return out;
  }

  finish() {
    return parseResponse(this.raw, this.fallback);
  }
}
