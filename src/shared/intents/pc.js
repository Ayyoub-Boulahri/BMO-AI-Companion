// Intent from the friend's own words (computer actions: open, search, notes, screenshot, volume, clipboard...). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

// Computer actions from the friend's own words, when the model forgot the tag.
export const OPEN_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:open|launch)\s+(?:up\s+)?(?:the\s+|my\s+)?(.{2,40}?)\s*(?:app|application|for me|please|now)?\s*[.!?]*$/i;
// "google X", "search X on google": opens the browser. Other searches ("search the internet for X"): BMO answers (look_up).
export const SEARCH_RE = /\b(?:google|search (?:on |in )?google for|open a (?:google )?search for|search in (?:the|my) browser for)\s+(.{2,120}?)\s*(?:for me|please)?\s*[.!?]*$|\bsearch (?:for )?(.{2,120}?) (?:on google|in (?:the|my) browser)\s*[.!?]*$/i;
export const NOTE_RE = /\b(?:take a note|make a note|add a note|note down|write down|jot down|note that|write that down)\b\s*(?:that|this)?[:,]?\s*(.{2,300}?)\s*[.!]*$/i;
export const SCREENSHOT_RE = /\b(take|grab|make|snap|capture)\b.*\b(screenshot|screen ?shot|picture of (my|the) screen)\b|^\s*screenshot\b/i;
// "screenshot of chrome", "screenshot of the current tab i opened on chrome", "screenshot of my terminal window"
export const SHOT_TARGET_RE = /\b(?:screenshot|screen ?shot|picture|capture)\s+(?:of|from)\s+(?:the |my |this )?(.{2,60}?)\s*[.!?]*$/i;

/** What to capture from the friend's words: '' (whole screen) or an app / window name. */
export function shotTarget(text) {
  let m = text.match(SHOT_TARGET_RE)?.[1] || '';
  const onApp = m.match(/\b(?:on|in|from)\s+(?:the |my )?([\w .-]{2,30}?)\s*(?:window|app|browser)?$/i); // "...tab I opened on chrome"
  if (onApp) m = onApp[1];
  m = m.replace(/\b(window|app|application|tab|browser|please|for me|now)\b/gi, '').replace(/\s+/g, ' ').trim();
  return /^(|screen|whole screen|full screen|entire screen|desktop|everything|my screen|computer|pc)$/i.test(m) ? '' : m;
}
export const LOCK_RE = /\block (?:my |the )?(?:screen|computer|pc|laptop|session)\b/i;
export const VOLUME_RE = /\b(?:turn|set|put)\b.*\b(?:volume|sound)\b|\bvolume\b.*\b(?:up|down|\d{1,3})\b|\b(?:louder|quieter|unmute|mute)\b/i;
export const FILES_RE = /\bwhat(?:'?s| is| are)(?: the(?: newest| latest| new)? files)? in (?:my |the )(downloads?|documents?|desktop|pictures?|music|videos?|[\w.-][\w .-]{0,40}? folder|that folder)\b|\b(?:list|check) (?:the files in )?my (downloads?|documents?|desktop)\b/i;
export const READ_NOTES_RE = /\b(?:what(?:'?s| is| are| did i (?:write|note))|read|show|tell me|list|check)\b.*\b(?:my |the |bmo'?s |your )?(?:notes?|notebook)\b|\bwhat did (?:i|you) (?:write|note) down\b/i;
export const CLOSE_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:close|quit|exit|kill)\s+(?:the\s+|my\s+|all\s+(?:the\s+|my\s+)?)?(.{2,30}?)\s*(?:app|application|windows?|for me|please|now)?\s*[.!?]*$/i;
// bare "cpu" / "gpu" are often questions about them ("what is a GPU kernel?"): only "my/the/how's the gpu" counts
export const STATUS_RE = /\b(?:battery|charging|plugged in|memory usage|disk space|free space|system status|uptime)\b|\b(?:my|the|how(?:'?s| is| hot is| busy is))\s+(?:cpu|processor|gpu|ram|storage|disk)\b|\b(?:cpu|gpu|ram) (?:usage|load|temperature|temp)\b|\bhow(?:'?s| is) (?:my |the )?(?:computer|pc|laptop|system)\b|\b(?:computer|pc|laptop) (?:status|health|temperature)\b|\bis (?:my |the )?(?:computer|pc|laptop) (?:hot|slow|ok|okay|fine)\b/i;
export const CLIP_READ_RE = /\b(?:what(?:'?s| is| did i)|read|look at|check|see)\b.*\b(?:clipboard|copied)\b|\bwhat i (?:just )?copied\b|\b(?:summarize|summarise|translate|explain|fix|correct|rewrite)\b.*\b(?:clipboard|(?:what|the text) i (?:just )?copied|copied text)\b/i;
export const CLIP_COPY_RE = /\bcopy (?:that|this|it|your (?:answer|reply)|what you (?:said|wrote))\b|\bcopy\s+"?(.{1,300}?)"?\s+(?:to|in|into|on) (?:my |the )?clipboard\b|\bput\s+"?(.{1,300}?)"?\s+(?:in|into|on) (?:my |the )?clipboard\b/i;

export function volumeArg(text) {
  const n = text.match(/\b(\d{1,3})\s*(?:%|percent)?/);
  if (n && /\b(volume|sound)\b/i.test(text)) return n[1];
  if (/\bunmute\b/i.test(text)) return 'unmute';
  if (/\bmute\b/i.test(text)) return 'mute';
  if (/\b(up|louder|higher|increase|raise)\b/i.test(text)) return 'up';
  if (/\b(down|quieter|softer|lower|decrease)\b/i.test(text)) return 'down';
  return '';
}
