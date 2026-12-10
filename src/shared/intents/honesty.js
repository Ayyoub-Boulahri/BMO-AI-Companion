// Intent from the friend's own words (a reply that claims BMO did something it did not). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

// Words of a computer request, and a reply that claims it was done.
export const PC_ASK_RE = /\b(file|folder|write|save|open|delete|remove|rename|move|install|download|upload|send|email|run|command|terminal|edit|copy|create|make)\b/i;
export const CLAIM_RE = /\bBMO(?:'s)? (?:has |have |just |already |successfully |now |is |will )*(?:wrote|writes|written|added|adds|created|creates|made|makes|saved|saves|opened|opens|deleted|removed|renamed|moved|installed|sent|copied|changed|edited|updated|downloaded|uploaded|writing|adding|creating|making|saving|opening|deleting|removing|renaming|moving|installing|sending|copying|editing)\b/i;

/** The reply says BMO did something on the computer, for a computer request (to catch "BMO wrote it!" with no action). */
export function claimsDone(replyText, userText) {
  if (!PC_ASK_RE.test(userText || '')) return false;
  // per sentence, and not when it is denied before the claim ("it's not something BMO made")
  return (replyText || '').split(/(?<=[.!?\n])/).some((sentence) => {
    const m = sentence.match(CLAIM_RE);
    return m && !NEGATION_RE.test(sentence.slice(0, m.index));
  });
}
const NEGATION_RE = /\b(not|never|cannot|can't|won't|didn't|doesn't|isn't)\b|n't\b/i;

// "Let me look that up..." / "BMO will check!" with no tool called (tool mode: the tool should run now).
const PROMISE_RE = /\b(let me|let BMO|BMO will|BMO'll|BMO is going to|I'll|I will|I'm going to)\s+(quickly\s+|go\s+)?(check|look|find|search|fetch|open)\b/i;
/** Tool-mode answer that only promises to check or do something, like "Let me look that up..." */
export function promisesTool(replyText) {
  return PROMISE_RE.test(replyText || '');
}
/**
 * Where a streamed answer promises a tool: null (no promise), else { start, end } where end is
 * just after the promise's sentence (its "..." included), or -1 while that sentence is still being written.
 */
export function promiseAt(text) {
  const m = PROMISE_RE.exec(text || '');
  if (!m) return null;
  const from = m.index + m[0].length;
  const after = text.slice(from).match(/[.!?…]+(?=\s)|\n/); // followed by a space: the "..." is complete
  return { start: m.index, end: after ? from + after.index + after[0].length : -1 };
}

// ---------- tool mode: what the answer claims vs the tools that really worked ----------
// [claim in BMO's answer, tools that could have done it]. Lock / close / sing run after the
// reply, so they count when they were scheduled.
const FUTURE = String.raw`\b(will|'ll|going to|about to)\s+(now\s+|also\s+|then\s+|quickly\s+|go\s+(and\s+)?)?`;
const TOOL_CLAIMS = [
  // promises after the tools ran ("BMO will now create a file called eminem.txt"): the tool should have run
  [new RegExp(`${FUTURE}(create|make|write|save|put|add|store)\\b[^.!?\\n]*\\b(file|folder|note)`, 'i'), ['create_file', 'create_folder', 'write_file', 'take_note', 'copy_file']],
  [/\b(opened|is opening|opening it|opens it)\b/i, ['open']],
  [/\bcop(ied|ying|ies)\b/i, ['copy_file', 'clipboard_copy']],
  [/\b(created|made|making|creating|makes)\b[^.!?\n]*\b(file|folder)\b/i, ['create_file', 'create_folder', 'write_file', 'copy_file']],
  [/\b(wrote|written|added|adding|writing|appended|saved|put)\b[^.!?\n]*\b(in|into|to|inside)\b/i, ['write_file', 'create_file', 'take_note', 'copy_file']],
  [/\b(set|started|starting)\b[^.!?\n]*\b(timer|alarm|countdown)\b/i, ['set_timer', 'set_alarm']],
  [/\b(took|taken|taking|wrote|jotted)\b[^.!?\n]*\b(note|screenshot|picture)\b/i, ['take_note', 'screenshot']],
  [/\b(playing|put on|started the music)\b/i, ['play_music']],
  [/\b(stopped the music|music is off)\b/i, ['stop_music']],
  [/\b(locked|locking)\b/i, ['lock_screen']],
  [/\b(closed|closing)\b/i, ['close_app']],
  [/\b(turned|set) (the )?volume\b|\bvolume (is )?(up|down|now)\b|\bmuted\b/i, ['volume']],
];

// The friend asked to put something in a file ("...and put the names inside a file called eminem.txt").
const FILE_ASK_RE = /\b(put|save|write|store|add|paste|copy|list)\b[^.!?]*\b(in|into|inside|to|on)\b[^.!?]*\b(file|\w+\.(txt|md))\b|\b(create|make)\b[^.!?]*\b(file|\w+\.(txt|md))\b/i;
const FILE_TOOLS = ['create_file', 'write_file', 'take_note', 'copy_file'];
const HOW_TO_RE = /\bhow (do|to|can|would|should)\b|\b(in|with|using) (python|java|c|c\+\+|c#|js|javascript|node|bash|linux|windows|excel)\b/i; // a question about files
/** Tool mode: a part of the request no tool did yet, like 'put it in a file' (null = all done). */
export function unfinishedAsk(userText, doneTools) {
  const m = (userText || '').match(FILE_ASK_RE);
  if (!m || HOW_TO_RE.test(userText) || doneTools.some((t) => FILE_TOOLS.includes(t))) return null;
  return m[0].trim();
}

/** Tool-mode answer -> the claims with no worked tool behind them, like ['opened'] (empty = honest). */
export function missingTools(replyText, doneTools) {
  const done = new Set(doneTools);
  return TOOL_CLAIMS
    .filter(([re, tools]) => re.test(replyText || '') && !tools.some((t) => done.has(t)))
    .map(([re]) => (replyText.match(re) || [''])[0].trim());
}
