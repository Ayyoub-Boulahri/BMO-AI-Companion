// Reading the model's replies: emotion and action tags, text clean-up, streaming.
// Shared: pure functions, no Node or DOM.
import { LLM_EMOTIONS, ACTIONS } from './actions.js';

// [EMOTION:x], [ACTION:x] or [ACTION:x:value] (the value may contain ':' as in 07:30).
const TAG_RE = /\[\s*(EMOTION|ACTION)\s*[:=]\s*([a-z_]+)\s*(?:[:=]\s*([^\]]{0,300}?))?\s*\]/gi;
const LOOSE_HEAD_RE = /^\s*\[\s*([a-z]+)\s*\]/i; // e.g. "[happy] ..."

/** Parse a full response into { emotion, text, action: { name, arg } | null }. */
export function parseResponse(raw, fallback = 'happy') {
  let emotion = null;
  let action = null;
  let text = raw.replace(TAG_RE, (_m, kind, value, arg) => {
    value = value.toLowerCase();
    if (kind.toUpperCase() === 'EMOTION' && !emotion && LLM_EMOTIONS.includes(value)) emotion = value;
    if (kind.toUpperCase() === 'ACTION' && !action && value in ACTIONS) {
      action = { name: value, arg: (arg || '').trim().replace(/^["']|["']$/g, '') };
    }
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
    .replace(/^\s*assistant\b[:\s]*/i, '') // leaked chat-template role name
    .replace(/\*\*([^*\n]+)\*\*/g, '$1') // **bold** (markdown) -> plain
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '') // # headings
    .replace(/^[ \t]*[*•][ \t]+/gm, '- ') // * bullets
    .replace(/`|<<<|>>>/g, '') // code marks, and the markers around data BMO read
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '') // emojis (qwen adds them; the screen and the voice can't)
    .replace(/\bWeb search results for "[^"\n]{0,200}":?\s*/g, '') // the header of what BMO looked up
    .replace(/\*[^*\n]{1,40}\*/g, '') // *stage directions*
    .replace(/\[BMO\b[^\]]{0,200}\]/g, '') // [BMO writes "hello" in the file] (pretend actions)
    .replace(/\[[A-Z][A-Za-z ]{0,40}(?::[^\]]{0,80})?\]/g, '') // [Singing], [BGM: ...] (real tags are already removed); code like list[::-1] stays
    .replace(/\((?:BMO\b|[a-z]+s\b)[^)]{0,160}\)/g, '') // (BMO starts playing an imaginary guitar), (giggles); "(like Python)" stays
    .replace(/^[ \t]*(?:\d+[.)]|-)[ \t]*$/gm, '') // empty list items ("1." with nothing after it)
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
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
      const head = this.raw.trimStart().replace(/^assistant\b\s*/i, ''); // leaked role name
      if ('assistant'.startsWith(head.toLowerCase())) return { text: '' }; // might still be "assist..."

      const decided = head.includes(']') || head.length > 24 || (head.length > 0 && head[0] !== '[');
      if (!decided) return { text: '' };
      this.emotion = parseResponse(this.raw, this.fallback).emotion;
      out.emotion = this.emotion;
    }
    // Hold back anything after an unclosed '[' (tag in progress), '(' or odd '*' (stage direction).
    let safe = this.raw;
    const open = safe.lastIndexOf('[');
    if (open > safe.lastIndexOf(']')) safe = safe.slice(0, open);
    const paren = safe.lastIndexOf('(');
    if (paren > safe.lastIndexOf(')')) safe = safe.slice(0, paren);
    if ((safe.replace(/^[ \t]*\*[ \t]/gm, '').match(/\*/g) || []).length % 2 === 1) safe = safe.slice(0, safe.lastIndexOf('*')); // (bullets don't count)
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
