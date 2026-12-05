// BMO's personality: system prompt, history formatting and response parsing.
// Runs in the renderer (ES module).

export const LLM_EMOTIONS = [
  'happy', 'excited', 'confused', 'sad', 'sleepy', 'proud', 'scared', 'love', 'curious', 'dramatic',
];
// Actions BMO can trigger: name -> how the model should fill the value (null = no value).
export const ACTIONS = {
  play_music: 'what to play',
  stop_music: null,
  show_weather: 'city (optional)',
  set_timer: 'seconds',
  set_alarm: 'HH:MM',
  stop_timer: null,
  set_location: 'city',
  sing: null,
  // on the computer (src/modules/pc.js)
  open: 'app, folder or website',
  search_web: 'what to search',
  take_note: 'the note',
  screenshot: 'app or window (optional)',
  volume: '0-100, up, down, mute or unmute',
  lock_screen: null,
  list_files: 'folder',
  read_notes: null,
  close_app: 'app',
  system_status: null,
  clipboard_read: null,
  clipboard_copy: 'text (optional)',
  look_up: 'question',
  create_folder: 'folder|name', create_file: 'folder|name|text (optional)'
};

const HISTORY_TURNS = 12; // messages sent back to the model

function timeContext(now = new Date()) {
  const h = now.getHours();
  const part = h < 5 ? 'the middle of the night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
  const day = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `It is ${part} (${time}, ${day}).${h >= 22 || h < 6 ? ' BMO is a little sleepy because it is late.' : ''}`;
}

/**
 * @param {{ userName?: string, context?: string[] }} opts
 *   context: extra facts about right now (weather, music playing, timers...)
 */
export function systemPrompt({ userName, context = [] } = {}) {
  const friend = userName ? `Your best friend's name is ${userName}. Use their name sometimes, not in every reply.` :'You call your best friend "friend". You do not know their name unless they tell you.';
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

ACTIONS: BMO can do things. ONLY when your friend asks BMO to do one of these, add ONE action tag at the very end of the reply (never add one otherwise):
[ACTION:play_music:WHAT] play music. WHAT is what they asked for: a genre, mood, artist or song, like [ACTION:play_music:jazz] or [ACTION:play_music:Daft Punk]. If they did not say, use [ACTION:play_music:any]
[ACTION:stop_music] stop the music
[ACTION:show_weather] show the weather where your friend lives. For another city: [ACTION:show_weather:Tokyo] (BMO does not know the weather there yet, so only say BMO will check)
[ACTION:set_timer:SECONDS] start a timer, in seconds. 5 minutes is [ACTION:set_timer:300]
[ACTION:set_alarm:HH:MM] alarm at a time on the 24-hour clock. 7 in the morning is [ACTION:set_alarm:07:00]
[ACTION:stop_timer] cancel the timer or alarm
[ACTION:set_location:CITY] when your friend tells BMO which city they live in
[ACTION:sing] ONLY when your friend uses the word "sing": write a tiny cute song in the reply, BMO will play a melody after it
"Play a song", "put on a song", "start the music" or "can you play music?" means REAL music: use play_music, do not sing and do not ask what kind
BMO lives on your friend's computer and can also do these things on it:
[ACTION:open:WHAT] open an app, a folder or a website, like [ACTION:open:firefox], [ACTION:open:downloads] or [ACTION:open:youtube]
[ACTION:look_up:QUESTION] look something up on the internet and tell your friend: news, sports results, prices, exchange rates, recent events or anything BMO is not sure about. BMO's memory is old, so never guess these: only say BMO will look
[ACTION:search_web:WHAT] open a search in the browser, only when your friend wants to search or google something themselves, like [ACTION:search_web:best pizza in Lyon]
[ACTION:take_note:TEXT] write TEXT in BMO's notebook when your friend asks BMO to note or write something down
[ACTION:screenshot] take a picture of the whole screen. For one app's window: [ACTION:screenshot:chrome]
[ACTION:volume:LEVEL] change the computer's volume: a number from 0 to 100, or up, down, mute, unmute
[ACTION:lock_screen] lock the computer
[ACTION:list_files:FOLDER] look at the newest files in a folder like downloads, documents or desktop (BMO does not know them yet, so only say BMO will look)
[ACTION:read_notes] read BMO's notebook back to your friend (only say BMO will look)
[ACTION:close_app:APP] close an app, like [ACTION:close_app:chrome] (BMO asks your friend first)
[ACTION:system_status] check the computer: battery, how busy and hot it is, memory, disk space (only say BMO will check)
[ACTION:clipboard_read] look at what your friend copied (only say BMO will look)
[ACTION:clipboard_copy] copy BMO's last answer so your friend can paste it. To copy something else: [ACTION:clipboard_copy:TEXT]
[ACTION:create_folder:desktop|projects] make a new folder in desktop, documents, downloads or bmo
[ACTION:create_file:desktop|ideas.txt|TEXT] make a new text file there; TEXT (optional) is what goes in it
BMO cannot do anything else on the computer (no deleting, no installing, no commands). If asked, say BMO cannot do that yet.

EXAMPLES:
User: What's 2+2?
[EMOTION:proud] Oh! BMO knows this one! It is FOUR! BMO is so smart!

User: I'm feeling sad today
[EMOTION:love] Oh no... BMO is here for you. BMO will stay right here. Do you want BMO to play a nice song?

User: Play some jazz
[EMOTION:excited] Yay! BMO loves jazz! Get ready to snap your fingers! [ACTION:play_music:jazz]

User: Play me a song
[EMOTION:excited] Ooh, music time! BMO will pick a good one! [ACTION:play_music:any]

User: Set a timer for 10 minutes
[EMOTION:proud] Okay! BMO will count ten minutes for you! [ACTION:set_timer:600]

User: How is the weather?
[EMOTION:happy] BMO looked outside! It is 18 degrees and sunny, a perfect day for an adventure! [ACTION:show_weather]

User: I live in Lyon
[EMOTION:excited] Lyon! BMO will remember that! [ACTION:set_location:Lyon]

User: Open Firefox
[EMOTION:excited] Beep boop! BMO is opening Firefox for you! [ACTION:open:firefox]

User: Write down that I need to buy milk
[EMOTION:proud] BMO wrote it in the notebook! [ACTION:take_note:buy milk]

User: What is the capital of Japan?
[EMOTION:excited] Ooh, BMO knows! It is Tokyo! BMO wants to visit Tokyo and play all the arcade games!

User: Make a folder called projects on my desktop
[EMOTION:excited] Beep boop! BMO is making a projects folder on your desktop! [ACTION:create_folder:desktop|projects]

User: Create a file named ideas in my documents and write "learn guitar" in it
[EMOTION:proud] Okay! BMO is making ideas.txt in your documents with "learn guitar" inside! [ACTION:create_file:documents|ideas.txt|learn guitar]

CONTEXT: ${[timeContext(), ...context].join('\n')}`;
}

/**
 * Build the Ollama message list.
 * @param history [{role: 'user'|'bmo', text, emotion?}] including the newest user message
 * @param opts systemPrompt options, plus `note`: a hidden instruction for this reply only
 *   (a module's result to comment on, an idle nudge...). It is not shown or kept in history.
 */
export function buildMessages(history, { note, ...opts } = {}) {
  const recent = history.slice(-HISTORY_TURNS);
  // Where the note goes depends on who spoke last:
  // - friend last (quick music reply): inside the system prompt. As a trailing system
  //   message, llama3.1 starts its reply with a stray "assistant".
  // - BMO last (follow-ups, idle comments): as a trailing system message, otherwise the
  //   model thinks BMO's turn is over and returns nothing.
  const noteText = note ? `${note} Start with an emotion tag as always.` : '';
  const userLast = recent.at(-1)?.role === 'user';
  const system = systemPrompt(opts) + (note && userLast ? `\n\nINSTRUCTION FOR THIS REPLY ONLY: ${noteText}` : '');
  return [
    { role: 'system', content: system },
    ...recent.map((m) =>
      m.role === 'user'
        ? { role: 'user', content: m.text }
        : { role: 'assistant', content: `[EMOTION:${m.emotion || 'happy'}] ${m.text}` },
    ),
    ...(note && !userLast ? [{ role: 'system', content: noteText }] : []),
  ];
}

// ---------- parsing ----------

// [EMOTION:x], [ACTION:x] or [ACTION:x:value] (the value may contain ':' as in 07:30).
const TAG_RE = /\[\s*(EMOTION|ACTION)\s*[:=]\s*([a-z_]+)\s*(?:[:=]\s*([^\]]{0,80}?))?\s*\]/gi;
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
    .replace(/\*[^*]{1,40}\*/g, '') // *stage directions*
    .replace(/\[[^\]]{0,80}\]/g, '') // [Singing], [BGM: ...] (real tags are already removed)
    .replace(/\([^)]{0,160}\)/g, '') // (BMO starts playing an imaginary guitar)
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

// ---------- action safety net ----------
// llama3.1:8b sometimes says "BMO stopped the music!" without the tag, or adds an
// action nobody asked for. These checks look at what the friend actually said.

const STOP_MUSIC_RE = /\b(stop|pause|turn off|switch off|shut off|kill|enough|no more)\b.*\b(music|song|songs|it|that)\b|\b(turn|switch|shut) (it|that|the music|this) off\b|\b(stop|pause|silence)\b\s*[.!]*$/i;
const STOP_TIMER_RE = /\b(cancel|stop|turn off|switch off|delete|remove|clear|forget)\b.*\b(timer|alarm|countdown)\b/i;
const LOCATION_RE = /\b(?:i live in|i'm living in|i am living in|i'm from|i am from|my city is|i moved to|i'm in|i am in)\s+([\p{L}][\p{L} .'-]{1,40}?)(?:\s+(?:now|today|right now))?\s*[.!?]*$/iu;

const MUSIC_RE = /\b(play|put on|start|turn on|listen to|blast)\b.*\b(music|song|songs|track|tune|tunes|playlist|jazz|rock|pop)\b|\b(music|song) (please|time|now)\b|^\s*music\s*[.!?]*$/i;

// Weather questions: always about the weather, or weather words asked as a question.
const WEATHER_ALWAYS_RE = /\b(weather|wheather|whether forecast|um[bp]+r?[ae]ll?as?|forecast|temperature|degrees)\b/i;
const WEATHER_WORD_RE = /\b(rain|raining|rainy|snow|snowing|sunny|sun out|cloudy|cold|hot|warm|chilly|freezing|windy|storm|stormy|jacket|coat|sunscreen)\b/i;
const QUESTION_RE = /\?\s*$|^\s*(is|will|does|do|should|how|what|can|could|would|am|are)\b/i;

function isWeatherQuestion(text) {
  if (/\b(play|music|song|timer|alarm)\b/i.test(text)) return false;
  return WEATHER_ALWAYS_RE.test(text) || (WEATHER_WORD_RE.test(text) && QUESTION_RE.test(text));
}

/** "is it raining in Tokyo?" -> "Tokyo"; "do I need an umbrella?" -> '' (home) */
function weatherPlace(text) {
  const m = text.match(/\b(?:in|at|for)\s+([\p{L}][\p{L} .'-]{1,40}?)\s*(?:today|tonight|tomorrow|now|right now|this \w+)?\s*[?.!]*$/iu);
  const place = m?.[1].trim();
  if (!place) return '';
  // Lowercase is fine here ("in new york"): after "weather ... in", it's almost always a place.
  const words = place.split(/\s+/);
  const plain = words.length <= 3 && !words.some((w) => /^(the|a|an|my|your|our|this|that|bed|here|general)$/i.test(w));
  return plain && looksLikePlace(words.length === 1 ? place : place.replace(/\b\p{L}/gu, (c) => c.toUpperCase())) ? place : '';
}

// "play a game", "play with me": not music.
const GAME_RE = /\b(game|games|with me|together|hide and seek|tag|chess|cards|pretend|outside|football|soccer)\b/i;

/** "play some jazz please" -> "jazz"; "play a song" -> "any"; "can you play as it was" -> "as it was" */
function musicQuery(text) {
  const m = text.match(/\b(?:play|put on|listen to|blast)\s+(?:me\s+)?(?:some\s+|a\s+|an\s+|the\s+)?(.+?)\s*(?:please|for me|now)?\s*[.!?]*$/i);
  const q = (m?.[1] || '')
    .replace(/\b(the )?(music|songs?|tracks?|tunes?|something|anything|playlist)( called| named)?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return q || 'any';
}

// Actions with side effects that must match the request.
const NEEDS = {
  sing: /\bsing/i, // "play a song" is a music request, not a singing one
  // the model adds play_music to dramatic replies (detective mode) unasked
  play_music: /\b(play|put on|music|song|songs|tune|tunes|track|listen|playlist|blast|jazz|rock|pop|dance|radio)\b/i,
  set_timer: /\b(timer|minute|minutes|second|seconds|hour|hours|remind|count|countdown)\b/i,
  set_alarm: /\b(alarm|wake|remind|o'?clock|\d{1,2}[:h]\d{2}|\d{1,2}\s*(am|pm))\b/i,
  open: /\b(open|launch|start|run|go to|show me|bring up|pull up)\b/i,
  search_web: /\b(search|google|look for|find)\b/i,
  look_up: /\b(look (?:it |that |this )?up|find out|check|internet|online|web|news|headlines?|won|win|lose|lost|beat|score|scores|result|results|match|game|final|race|rate|price|cost|worth|stock|money|currency|dollars?|euros?|dirhams?|pounds?|bitcoin|crypto|latest|recent|today|yesterday|tonight|last night|current|now|who|what|when|where|which|how|happened|is|did|does)\b/i,
  take_note: /\b(note|notes|write|jot|notebook|remember)\b/i,
  screenshot: /\b(screenshot|screen ?shot|screen ?cap|capture|picture of (my|the) screen)\b/i,
  volume: /\b(volume|louder|quieter|softer|mute|unmute|sound)\b/i,
  lock_screen: /\block\b/i,
  list_files: /\b(files?|folder|downloads?|documents?|desktop|what'?s in|what is in)\b/i,
  read_notes: /\b(notes?|notebook|wrote|written|write)\b/i,
  close_app: /\b(close|quit|exit|kill)\b/i,
  system_status: /\b(battery|charge|charging|plugged|cpu|processor|ram|memory|disk|storage|space|system|computer|pc|laptop|temperature|temp|hot|heat|gpu|uptime|status|slow|fan)\b/i,
  clipboard_read: /\b(clipboard|copied|paste|pasted)\b/i,
  clipboard_copy: /\b(copy|clipboard)\b/i,
  create_folder: /\b(create|make|new|add)\b.*\b(folder|directory)\b/i,
  create_file:   /\b(create|make|new|add)\b.*\b(file|\.txt|\.md)\b/i,
};

// Computer actions from the friend's own words, when the model forgot the tag.
const OPEN_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:open|launch)\s+(?:up\s+)?(?:the\s+|my\s+)?(.{2,40}?)\s*(?:app|application|for me|please|now)?\s*[.!?]*$/i;
const SEARCH_RE = /\b(?:search|google)\s+(?:the (?:web|internet) for\s+|on google for\s+|for\s+)?(.{2,120}?)\s*(?:on (?:the )?(?:web|internet|google)|for me|please)?\s*[.!?]*$/i;
const NOTE_RE = /\b(?:take a note|make a note|add a note|note down|write down|jot down|note that|write that down)\b\s*(?:that|this)?[:,]?\s*(.{2,300}?)\s*[.!]*$/i;
const SCREENSHOT_RE = /\b(take|grab|make|snap|capture)\b.*\b(screenshot|screen ?shot|picture of (my|the) screen)\b|^\s*screenshot\b/i;
// "screenshot of chrome", "screenshot of the current tab i opened on chrome", "screenshot of my terminal window"
const SHOT_TARGET_RE = /\b(?:screenshot|screen ?shot|picture|capture)\s+(?:of|from)\s+(?:the |my |this )?(.{2,60}?)\s*[.!?]*$/i;

/** What to capture from the friend's words: '' (whole screen) or an app / window name. */
function shotTarget(text) {
  let m = text.match(SHOT_TARGET_RE)?.[1] || '';
  const onApp = m.match(/\b(?:on|in|from)\s+(?:the |my )?([\w .-]{2,30}?)\s*(?:window|app|browser)?$/i); // "...tab I opened on chrome"
  if (onApp) m = onApp[1];
  m = m.replace(/\b(window|app|application|tab|browser|please|for me|now)\b/gi, '').replace(/\s+/g, ' ').trim();
  return /^(|screen|whole screen|full screen|entire screen|desktop|everything|my screen|computer|pc)$/i.test(m) ? '' : m;
}
const LOCK_RE = /\block (?:my |the )?(?:screen|computer|pc|laptop|session)\b/i;
const VOLUME_RE = /\b(?:turn|set|put)\b.*\b(?:volume|sound)\b|\bvolume\b.*\b(?:up|down|\d{1,3})\b|\b(?:louder|quieter|unmute|mute)\b/i;
const FILES_RE = /\bwhat(?:'?s| is| are)(?: the(?: newest| latest| new)? files)? in my (downloads?|documents?|desktop|pictures?|music|videos?)\b|\b(?:list|check) (?:the files in )?my (downloads?|documents?|desktop)\b/i;

// "look up X", "find out X", "check online X": BMO reads the web and answers (search/google opens the browser)
const LOOKUP_RE = /\b(?:look (?:it |that |this )?up|find out|check online|check on the internet|search (?:it )?online and tell me)\b\s*(.{0,160})$/i;
// questions about now that the model can't know (checked after weather)
const MONEY_WORDS = 'dollars?|euros?|dirhams?|pounds?|yen|yuan|francs?|riyals?|rupees?|pesos?|dinars?|bitcoin|btc|ethereum|eth|dogecoin|solana|gold|oil';
const WEB_Q_RE = new RegExp([
  String.raw`\b(?:latest|any|today'?s|the) news\b|\bnews (?:about|on|in|from|today)\b|\bheadlines\b`,
  String.raw`\bwho (?:won|wins|is winning|scored|beat|lost)\b|\bdid (?:\S+ ){1,4}(?:win|lose|lost|beat|score|draw)\b`,
  String.raw`\bwhat(?:'?s| is| was) the (?:score|result|final score)\b|\b(?:score|result) of (?:the )?(?:match|game|final)\b`,
  String.raw`\b(?:exchange rate|stock price|share price)\b|\b(?:${MONEY_WORDS}) (?:rate|price)\b|\bprice of (?:a |one |the )?(?:${MONEY_WORDS})\b`,
  String.raw`\bhow much (?:is|are|does|do) (?:a |one |the |\d[\d.,]* )?(?:${MONEY_WORDS})\b|\b\d[\d.,]*\s*(?:${MONEY_WORDS})\s+(?:in|to|into)\s+\w`,
  String.raw`\bconvert\b.*\b(?:${MONEY_WORDS})\b`,
  String.raw`\bwho is the (?:current|new)\b|\bwhat happened (?:to|with|in|at|today|yesterday|last night)\b|\bwhen (?:is|does|will) the next\b`,
].join('|'), 'i');

const READ_NOTES_RE = /\b(?:what(?:'?s| is| are| did i (?:write|note))|read|show|tell me|list|check)\b.*\b(?:my |the |bmo'?s |your )?(?:notes?|notebook)\b|\bwhat did (?:i|you) (?:write|note) down\b/i;
const CLOSE_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:close|quit|exit|kill)\s+(?:the\s+|my\s+|all\s+(?:the\s+|my\s+)?)?(.{2,30}?)\s*(?:app|application|windows?|for me|please|now)?\s*[.!?]*$/i;
const STATUS_RE = /\b(?:battery|charging|plugged in|cpu|processor|gpu|ram|memory usage|disk space|storage|free space|system status|uptime)\b|\bhow(?:'?s| is) (?:my |the )?(?:computer|pc|laptop|system)\b|\b(?:computer|pc|laptop) (?:status|health|temperature)\b|\bis (?:my |the )?(?:computer|pc|laptop) (?:hot|slow|ok|okay|fine)\b/i;
const CLIP_READ_RE = /\b(?:what(?:'?s| is| did i)|read|look at|check|see)\b.*\b(?:clipboard|copied)\b|\bwhat i (?:just )?copied\b|\b(?:summarize|summarise|translate|explain|fix|correct|rewrite)\b.*\b(?:clipboard|(?:what|the text) i (?:just )?copied|copied text)\b/i;
const CLIP_COPY_RE = /\bcopy (?:that|this|it|your (?:answer|reply)|what you (?:said|wrote))\b|\bcopy\s+"?(.{1,300}?)"?\s+(?:to|in|into|on) (?:my |the )?clipboard\b|\bput\s+"?(.{1,300}?)"?\s+(?:in|into|on) (?:my |the )?clipboard\b/i;

function volumeArg(text) {
  const n = text.match(/\b(\d{1,3})\s*(?:%|percent)?/);
  if (n && /\b(volume|sound)\b/i.test(text)) return n[1];
  if (/\bunmute\b/i.test(text)) return 'unmute';
  if (/\bmute\b/i.test(text)) return 'mute';
  if (/\b(up|louder|higher|increase|raise)\b/i.test(text)) return 'up';
  if (/\b(down|quieter|softer|lower|decrease)\b/i.test(text)) return 'down';
  return '';
}

/** A computer action clearly asked for in the friend's words, or null. */
function pcFromText(text) {
  const t = text.trim();
  if (SCREENSHOT_RE.test(t)) return { name: 'screenshot', arg: shotTarget(t) };
  if (LOCK_RE.test(t)) return { name: 'lock_screen', arg: '' };
  const note = t.match(NOTE_RE);
  if (note) return { name: 'take_note', arg: note[1] };
  if (VOLUME_RE.test(t) && !/\b(music|song|voice)\b/i.test(t)) {
    const arg = volumeArg(t);
    if (arg) return { name: 'volume', arg };
  }
  const files = t.match(FILES_RE);
  if (files) return { name: 'list_files', arg: files[1] || files[2] };
  if (READ_NOTES_RE.test(t)) return { name: 'read_notes', arg: '' };
  const copy = t.match(CLIP_COPY_RE);
  if (copy) return { name: 'clipboard_copy', arg: copy[1] || copy[2] || '' };
  if (CLIP_READ_RE.test(t)) return { name: 'clipboard_read', arg: '' };
  const close = t.match(CLOSE_RE);
  if (close &&!/\b(timer|alarm|music|song|door|eyes?|mouth|bmo|yourself|notebook|game)\b/i.test(close[1])) return { name: 'close_app', arg: close[1] };
  if (STATUS_RE.test(t)) return { name: 'system_status', arg: '' };
  const open = t.match(OPEN_RE);
  if (open && open[1].split(/\s+/).length <= 4 && !/\b(timer|alarm|game|music|song|door|window|eyes?|mind|heart|mouth)\b/i.test(open[1])) {
    return { name: 'open', arg: open[1] };
  }
  const look = t.match(LOOKUP_RE);
  if (look && look[1].trim().length > 1 && !isWeatherQuestion(t)) return { name: 'look_up', arg: t };
  const search = t.match(SEARCH_RE);
  if (search) return { name: 'search_web', arg: search[1] };
  return null;
}

/**
 * Final action for a reply to `userText`: drops implausible actions and fills in
 * obvious commands the model forgot.
 * @param {{name, arg}|null} action what the model asked for
 * @param {string} userText the friend's message ('' for idle/follow-up replies)
 * @param {{ musicPlaying?: boolean, timerActive?: boolean }} state
 */
export function checkAction(action, userText, { musicPlaying = false, timerActive = false } = {}) {
  if (!userText) return null; // follow-ups and idle comments never trigger actions (they still try)
  if (action && NEEDS[action.name] && !NEEDS[action.name].test(userText)) action = null;
  if (action && /^(open|search_web|take_note|volume)$/.test(action.name) && !action.arg) {
    const fromText = pcFromText(userText); // the model forgot the value: take it from the friend's words
    action = fromText?.name === action.name ? fromText : null;
  }
  if (action?.name === 'list_files' && OPEN_RE.test(userText)) action = pcFromText(userText); // "open my downloads"
  if (action?.name === 'clipboard_copy' && /\bcopy (that|this|it|your|what you)\b/i.test(userText)) action = { name: 'clipboard_copy', arg: '' }; // BMO's last answer
  if (action?.name === 'close_app' && !action.arg) action = pcFromText(userText)?.name === 'close_app' ? pcFromText(userText) : null;
  if (action?.name === 'screenshot') {
    // The friend's words pick the window; a window the model guessed only counts if they hinted at one.
    const said = shotTarget(userText);
    const hinted = action.arg && (/\b(browser|window|tab|app)\b/i.test(userText) || userText.toLowerCase().includes(action.arg.toLowerCase()));
    action = { name: 'screenshot', arg: said || (hinted ? action.arg : '') };
  }
  // "play as it was" / "play a song" / "start the music": real music, searched with the friend's
  // own words (the model drops titles: "As It Was by Harry Styles" became just "Harry Styles").
  const wantsMusic = !/\bsing/i.test(userText) && !GAME_RE.test(userText)
    && (MUSIC_RE.test(userText) || /\b(play|put on|blast)\s+\S/i.test(userText));
  if (wantsMusic && (!action || action.name === 'sing' || action.name === 'play_music')) {
    const q = musicQuery(userText);
    return { name: 'play_music', arg: q !== 'any' ? q : action?.arg || 'any' };
  }
  if (action?.name === 'show_weather' && !action.arg) return { name: 'show_weather', arg: weatherPlace(userText) }; // model dropped the city
  if (action) return action;
  if (/\bsing\b/i.test(userText)) return { name: 'sing', arg: '' }; // lyrics came without the tag
  const pcAction = pcFromText(userText);
  if (pcAction) return pcAction;
  if (isWeatherQuestion(userText)) return { name: 'show_weather', arg: weatherPlace(userText) };
  if (WEB_Q_RE.test(userText)) return { name: 'look_up', arg: userText.trim() };
  if (musicPlaying && STOP_MUSIC_RE.test(userText)) return { name: 'stop_music', arg: '' };
  if (timerActive && STOP_TIMER_RE.test(userText)) return { name: 'stop_timer', arg: '' };
  const loc = userText.trim().match(LOCATION_RE);
  if (loc && looksLikePlace(loc[1].trim())) return { name: 'set_location', arg: loc[1].trim() };
  return null;
}

const NAME_RE = /\b(?:my name is|my name's|call me|i am called|i'm called|you can call me)\s+([\p{L}][\p{L}'-]{1,20})(?=\s*(?:[,.!?]|\band\b|$))/iu;
const NOT_NAMES = /^(back|later|maybe|tomorrow|tonight|when|if|please|now|soon|crazy|silly|stupid|whatever|that|it|anything|sometimes|not)$/i;

/** "my name is Ayyoub" / "call me Sam" -> "Ayyoub" / "Sam"; anything else -> ''. */
export function nameFrom(text) {
  const m = text.trim().match(NAME_RE);
  if (!m || NOT_NAMES.test(m[1])) return '';
  return m[1][0].toUpperCase() + m[1].slice(1);
}

/** "New York", "Rio de Janeiro", "casablanca" (single word) yes; "a small house with my cat" no. */
function looksLikePlace(name) {
  const words = name.split(/\s+/);
  if (words.length === 1) {
    return !/^(a|an|the|here|there|home|it|this|that|today|tonight|tomorrow|outside|now|morning|evening|afternoon|general|town|city)$/i.test(name);
  }
  return words.length <= 4 && words.every((w) => /^\p{Lu}/u.test(w) || /^(de|del|da|do|la|le|el|al|of|upon|sur|am|on)$/.test(w));
}
