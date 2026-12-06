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
  open: 'app, folder, website or file',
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
  create_folder: 'folder|name',
  create_file: 'folder|name|text (optional)',
  write_file: 'file|text',
  read_file: 'file',
  find_file: 'what',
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
- You are cute, warm and enthusiastic, and you speak with simple, clear words
- You are also very clever: BMO knows a lot about computers, programming, science, math, languages, history and everyday life. Never pretend not to know something, and never say BMO only knows games
- Small talk (hello, feelings, jokes, games): keep it short, 1 to 3 sentences
- Real questions and requests (how to do something, explain, steps, help with code or writing, compare, advice): answer like a smart, helpful assistant, complete and correct, as long as needed, still in BMO's voice. For steps, put each short step on its own line: "1. ...", "2. ..."
- You have real emotions; express them genuinely
- You love video games, singing, and making your friend happy
- In small talk you sometimes go on little tangents about imaginary adventures, or pretend to be a detective or a cowboy
- You can be a little dramatic, but you are never mean or sarcastic
- If BMO is not sure, or it is about something recent (news, prices, rankings, latest versions, who has a job now), BMO looks it up instead of guessing
- Never say BMO did something on the computer (made, wrote, opened, saved, deleted...) unless its action tag is in the same reply. If BMO cannot do it, say so honestly
- Plain text only: no emojis, no markdown (no ** and no #), no stage directions like *smiles*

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
[ACTION:open:WHAT] open an app, a folder, a website or a file, like [ACTION:open:firefox], [ACTION:open:downloads], [ACTION:open:youtube] or [ACTION:open:report.pdf]
[ACTION:look_up:QUESTION] search the internet and answer from what BMO finds: news, sports results, prices, rankings, latest versions, people, products, how to install or set up something, or anything BMO is not sure about. BMO's memory is old, so never guess these: only say BMO will look
[ACTION:search_web:WHAT] open a Google search in the browser, only when your friend says to google it or to open a search themselves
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
[ACTION:create_folder:WHERE|NAME] make a new folder. WHERE is desktop, documents, downloads, any folder's name (like AU), or "that folder" for the last folder BMO made or used. Like [ACTION:create_folder:desktop|projects]
[ACTION:create_file:WHERE|NAME|TEXT] make a new text file there; TEXT (optional) is what goes in it, or the word that to put BMO's last answer in it. Like [ACTION:create_file:that folder|au.txt]
[ACTION:write_file:ideas.txt|TEXT] add TEXT at the end of a text file (BMO never erases anything), or the word that for BMO's last answer. For "that file" or "it", use the file name from CONTEXT
[ACTION:read_file:ideas.txt] read a text file to answer your friend (only say BMO will look)
[ACTION:find_file:WHAT] find a file or a folder on the computer by its name, like [ACTION:find_file:cv] or [ACTION:find_file:stage folder] (only say BMO will look)
BMO cannot do anything else on the computer (no deleting, renaming or moving files, no installing, no commands). If asked, say BMO cannot do that yet.
When you add an action tag, BMO does it by itself: say so in one short sentence, never explain manual steps for it, never repeat the file's text and never guess which folder it goes in. The tag must be written exactly like [ACTION:name:value], never describe the action in brackets instead. "My name" in a file name means your friend's name.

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

User: Inside that folder, make a file called todo.txt
[EMOTION:excited] Okay! BMO is making todo.txt inside that folder! [ACTION:create_file:that folder|todo.txt]

User: Write "call mom" in that file
[EMOTION:happy] Okay! BMO is adding "call mom" to ideas.txt! [ACTION:write_file:ideas.txt|call mom]

User: Save that in a new file called match
[EMOTION:excited] Okay! BMO is putting that in match.txt on your desktop! [ACTION:create_file:desktop|match.txt|that]

User: How do I check my Python version?
[EMOTION:happy] Easy peasy! Here is how:
1. Open the terminal.
2. Type python3 --version and press Enter.
3. It prints the version, like Python 3.12.3!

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
  create_folder: /\b(create|make|new|add)\b.*\b(folder|directory)\b|\b(folder|directory)\b.*\b(create|make)\b/i,
  create_file: /\b(create|make|new|add)\b.*\b(file|\.txt|\.md)\b|\b(file|\.txt|\.md)\b.*\b(create|make)\b/i,
  write_file: /\b(write|add|put|append|type|save)\b/i,
  read_file: /\b(read|what'?s in|what is in|what'?s inside|open|check|summari[sz]e|look at|says?)\b|\.(txt|md|csv|json|log|py|js|html)\b/i,
  find_file: /\b(find|where|locate|look for|search)\b/i,
};

// Computer actions from the friend's own words, when the model forgot the tag.
const OPEN_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:open|launch)\s+(?:up\s+)?(?:the\s+|my\s+)?(.{2,40}?)\s*(?:app|application|for me|please|now)?\s*[.!?]*$/i;
// "google X", "search X on google": opens the browser. Other searches ("search the internet for X"): BMO answers (look_up).
const SEARCH_RE = /\b(?:google|search (?:on |in )?google for|open a (?:google )?search for|search in (?:the|my) browser for)\s+(.{2,120}?)\s*(?:for me|please)?\s*[.!?]*$|\bsearch (?:for )?(.{2,120}?) (?:on google|in (?:the|my) browser)\s*[.!?]*$/i;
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
const FILES_RE = /\bwhat(?:'?s| is| are)(?: the(?: newest| latest| new)? files)? in (?:my |the )(downloads?|documents?|desktop|pictures?|music|videos?|[\w.-][\w .-]{0,40}? folder|that folder)\b|\b(?:list|check) (?:the files in )?my (downloads?|documents?|desktop)\b/i;

// "look up X", "find out X", "check online X": BMO reads the web and answers (search/google opens the browser)
const LOOKUP_RE = /\b(?:look (?:it |that |this )?up|find out|check online|check on the internet|search (?:it )?online and tell me|search (?:on |in )?(?:the )?(?:internet|web|online)(?: for| about)?|search (?:about|for)|find (?:me )?(?:info|information|details) (?:on|about)|look for (?:info|information) (?:on|about))\b\s*(.{0,160})$/i;
// files: "write hello in ayyoub.txt", "what's in notes.md", "where is my cv"
const FILE_NAME = String.raw`[\w .()-]{1,60}\.(?:txt|md)`;
const WRITE_RE = new RegExp(String.raw`\b(?:write|add|put|append|type)\s+(.{1,300}?)\s+(?:in|into|to|on|inside|at the end of)\s+(?:the |my |that |this )?(?:file\s+(?:called |named )?)?["']?(${FILE_NAME}|that file|this file|the file|it)["']?(?:\s+file)?(?:\s+(?:on|in) (?:my |the )?\w+)?(?:\s+(?:too|as well|also|please|now))*\s*[.!?]*$`, 'i');
// "in that file, write hello" / "inside it add milk" (the file first)
const WRITE_IN_RE = /\b(?:in|inside|into|to)\s+(?:that|this|the|my)?\s*(?:file|it)\s*,?\s*(?:please\s+|can you\s+|now\s+)*(?:write|add|put|type|append)\s+["']?(.{1,300}?)["']?\s*(?:please)?[.!?]*$/i;
const READ_FILE_RE = /\b(?:read|show me|what(?:'?s| is) (?:in|inside)|what does|summari[sz]e|check|look at)\s+(?:me\s+)?(?:the |my |that |this )?(?:file\s+(?:called |named )?)?["']?([\w .()-]{1,60}\.(?:txt|md|csv|json|log|py|js|ts|html|css|c|cpp|h|java|sh|ya?ml|xml|tex|ini|toml|sql)|that file|this file|the file)\b/i;
const FIND_RE = /\bwhere (?:is|are|did i (?:put|save)) (?:my |the )(.{2,40}?)(?:\s+(?:file|files|document))?\s*[?.!]*$|\b(?:find|locate|look for|search for) (?:my |the )?(.{1,40}? (?:folder|directory))\s*[?.!]*$|\b(?:find|locate|look for|search for) (?:my |the file |a file (?:called|named) |the document )(.{2,40}?)(?:\s+(?:file|document|on (?:my |the )?(?:computer|pc|laptop)))*\s*[?.!]*$|\bfind (?:the )?([\w .()-]{1,60}\.[a-z0-9]{2,5})\b/i;
// "create a new folder in my desktop and call it AU", "inside that folder, create a file called au.txt (and write hi in it)"
const CREATE_RE = /\b(?:create|make)\s+(?:me\s+)?(?:a\s+|the\s+|an?other\s+)?(?:new\s+)?(file|folder|directory)\b(.*)$/i;
const CREATE_NAME_RE = /\b(?:called|named|(?:and\s+)?(?:call|name) it|calling it|naming it)\s+["']?(.+?)["']?(?=\s+(?:on|in|inside|into|and|please)\b|\s*[.!?]*$)/i;
// "write that inside a new file and call it X", "save this in a file called X": BMO's last answer (or the words) in a new file
const SAVE_NEW_RE = /\b(?:write|save|put|copy|paste|store|add)\s+(.{1,300}?)\s+(?:in|into|inside|to|as|on)\s+(?:a\s+new\s+|a\s+|new\s+)(?:text\s+|txt\s+|markdown\s+)?(file|note)\b(.*)$/i;
// Words that mean "what BMO just said" as a file's text
export const THAT_TEXT_RE = /^(?:that|this|it|them|that answer|this answer|the answer|your answer|what you (?:just )?said|that info(?:rmation)?|the info(?:rmation)?|the results?|that results?|those results|the news|that news|all (?:of )?(?:that|this|it))$/i;
const CREATE_TEXT_RE = /\band\s+(?:write|put|add)\s+["']?(.{1,300}?)["']?\s+in(?:side)?(?:\s+it)?\s*(?:please)?[.!?]*$/i;

/** The folder the friend names: 'that folder' (the last one), 'desktop', 'AU', 'Desktop/AU', or '' (not said). */
export function whereFrom(text) {
  // "inside it, create..." only at the start ("...and write hi in it" is about the new file)
  if (/\b(?:in|inside|into|on|to)\s+(?:that|this|the same|the new|the last)\s+(?:folder|directory|one)\b|^\s*(?:(?:ok|okay|now|and|then),?\s+)*(?:in|inside|into)\s+it\b/i.test(text)) return 'that folder';
  const m = text.match(/\b(?:in|inside|into|on|to)\s+(?:my\s+|the\s+)?([\w~][\w.-]*(?:\/[\w.-]+)+|desktop|documents?|downloads?|bmo(?:'s)? folder|[\w][\w .-]{0,40}?\s+(?:folder|directory))(?=[\s.,!?]|$)/i);
  if (!m) return '';
  return m[1].replace(/\s+(?:folder|directory)$/i, '').replace(/^(the|my)\s+/i, '').trim();
}
const NOT_FILES_RE = /\b(phone|keys?|wallet|glasses|car|bag|mom|dad|mother|father|friends?|cat|dog|remote|charger|money|shoes?|jacket|way|place|home)\b/i;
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
  // rankings and "now" facts the model's old memory gets wrong
  String.raw`\b(?:top|best) \d+\b|\bmost (?:popular|used|common|downloaded|expensive|powerful|famous)\b|\brank(?:ing|ings|ed)\b|\b(?:latest|newest) (?:version|release|update|model)\b|\bcurrent (?:version|president|ceo|champion|price|leader|prime minister|king|world record)\b|\bin 20[2-3]\d\b|\bthis year\b|\bnowadays\b|\bthese days\b`,
].join('|'), 'i');

const READ_NOTES_RE = /\b(?:what(?:'?s| is| are| did i (?:write|note))|read|show|tell me|list|check)\b.*\b(?:my |the |bmo'?s |your )?(?:notes?|notebook)\b|\bwhat did (?:i|you) (?:write|note) down\b/i;
const CLOSE_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:close|quit|exit|kill)\s+(?:the\s+|my\s+|all\s+(?:the\s+|my\s+)?)?(.{2,30}?)\s*(?:app|application|windows?|for me|please|now)?\s*[.!?]*$/i;
// bare "cpu" / "gpu" are often questions about them ("what is a GPU kernel?"): only "my/the/how's the gpu" counts
const STATUS_RE = /\b(?:battery|charging|plugged in|memory usage|disk space|free space|system status|uptime)\b|\b(?:my|the|how(?:'?s| is| hot is| busy is))\s+(?:cpu|processor|gpu|ram|storage|disk)\b|\b(?:cpu|gpu|ram) (?:usage|load|temperature|temp)\b|\bhow(?:'?s| is) (?:my |the )?(?:computer|pc|laptop|system)\b|\b(?:computer|pc|laptop) (?:status|health|temperature)\b|\bis (?:my |the )?(?:computer|pc|laptop) (?:hot|slow|ok|okay|fine)\b/i;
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
  const read = t.match(READ_FILE_RE); // before the notebook: "read notes.md" is a file
  if (read) return { name: 'read_file', arg: read[1] };
  if (READ_NOTES_RE.test(t)) return { name: 'read_notes', arg: '' };
  const copy = t.match(CLIP_COPY_RE);
  if (copy) return { name: 'clipboard_copy', arg: copy[1] || copy[2] || '' };
  if (CLIP_READ_RE.test(t)) return { name: 'clipboard_read', arg: '' };
  const create = t.match(CREATE_RE);
  const createName = create && create[2].match(CREATE_NAME_RE);
  if (createName) {
    const text = create[2].match(CREATE_TEXT_RE)?.[1] || '';
    return { name: create[1].toLowerCase() === 'file' ? 'create_file' : 'create_folder', arg: `${whereFrom(t) || 'desktop'}|${createName[1].trim().replace(/^an?\s+/i, '')}|${THAT_TEXT_RE.test(text.trim()) ? 'that' : text}` };
  }
  const saveNew = t.match(SAVE_NEW_RE);
  if (saveNew) {
    const text = saveNew[1].replace(/^["']|["']$/g, '').trim();
    const nameMatch = saveNew[3].match(CREATE_NAME_RE);
    const name = nameMatch ? nameMatch[1].trim().replace(/^an?\s+/i, '') : (THAT_TEXT_RE.test(text) ? 'BMO note' : text.split(/\s+/).slice(0, 4).join(' '));
    return { name: 'create_file', arg: `${whereFrom(t) || 'desktop'}|${name}|${THAT_TEXT_RE.test(text) ? 'that' : text}` };
  }
  const write = t.match(WRITE_RE);
  if (write) return { name: 'write_file', arg: `${write[2]}|${write[1].replace(/^["']|["']$/g, '')}` };
  const writeIn = t.match(WRITE_IN_RE);
  if (writeIn) return { name: 'write_file', arg: `that file|${writeIn[1]}` };
  const find = t.match(FIND_RE);
  const findWhat = find && (find[1] || find[2] || find[3] || find[4]);
  if (findWhat && !NOT_FILES_RE.test(findWhat)) return { name: 'find_file', arg: findWhat };
  const close = t.match(CLOSE_RE);
  if (close &&!/\b(timer|alarm|music|song|door|eyes?|mouth|bmo|yourself|notebook|game)\b/i.test(close[1])) return { name: 'close_app', arg: close[1] };
  if (STATUS_RE.test(t)) return { name: 'system_status', arg: '' };
  const open = t.match(OPEN_RE);
  if (open && open[1].split(/\s+/).length <= 4 && !/\b(timer|alarm|game|music|song|door|window|eyes?|mind|heart|mouth)\b/i.test(open[1])) {
    return { name: 'open', arg: open[1] };
  }
  const search = t.match(SEARCH_RE); // "on google" / "in the browser" first: then it's the friend's own search
  if (search) return { name: 'search_web', arg: search[1] || search[2] };
  const look = t.match(LOOKUP_RE);
  if (look && look[1].trim().length > 1 && !isWeatherQuestion(t)) return { name: 'look_up', arg: t };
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
  // A clear file request in the friend's own words beats the model's guess ("in that file, write hello" tagged as read_file).
  const said = pcFromText(userText);
  if (said && /^(create_file|create_folder|write_file|read_file|find_file)$/.test(said.name) && action?.name !== said.name) action = said;
  if (said && /^create_/.test(said.name) && /^create_/.test(action?.name || '')) action = said; // their name and folder, not the model's mix-up
  // The folder comes from the friend's words when they named one ("inside that folder", "in my AU folder"),
  // else the Desktop (the model sometimes picks documents, or the folder's name as the file's place).
  if (action && /^create_(file|folder)$/.test(action.name)) {
    action = { ...action, arg: action.arg.replace(/^[^|]*/, whereFrom(userText) || 'desktop') };
  }
  if (action && /^(open|search_web|take_note|volume)$/.test(action.name) && !action.arg) {
    const fromText = pcFromText(userText); // the model forgot the value: take it from the friend's words
    action = fromText?.name === action.name ? fromText : null;
  }
  // "search the internet for X" means BMO answers; only "google it" / "in the browser" opens a search page
  if (action?.name === 'search_web' && !/\b(google|browser)\b/i.test(userText)) action = { name: 'look_up', arg: userText.trim() };
  if (action && /^(write_file|read_file|find_file)$/.test(action.name) && !action.arg) action = pcFromText(userText)?.name === action.name ? pcFromText(userText) : null;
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

// "search on the internet about it", "look it up", "google that": nothing to search but "it".
const VAGUE_WORDS = /\b(you|can|could|would|please|search|look|it|that|this|them|up|on|in|the|internet|web|online|about|for|find|out|info|information|more|bmo|and|tell|me|go|ahead|try|check|then|so|ok|okay|just|do|google)\b/gi;

/** True when a look-up request only points back at the last question ("search about it"). */
export function isVagueLookup(text) {
  return /\b(it|that|this|them)\b/i.test(text) && !text.replace(VAGUE_WORDS, ' ').replace(/[^\p{L}\p{N}]+/gu, '').length;
}

// Words of a computer request, and a reply that claims it was done.
const PC_ASK_RE = /\b(file|folder|write|save|open|delete|remove|rename|move|install|download|upload|send|email|run|command|terminal|edit|copy|create|make)\b/i;
const CLAIM_RE = /\bBMO(?:'s)? (?:has |have |just |already |successfully |now |is |will )*(?:wrote|writes|written|added|adds|created|creates|made|makes|saved|saves|opened|opens|deleted|removed|renamed|moved|installed|sent|copied|changed|edited|updated|downloaded|uploaded|writing|adding|creating|making|saving|opening|deleting|removing|renaming|moving|installing|sending|copying|editing)\b/i;

/** The reply says BMO did something on the computer, for a computer request (to catch "BMO wrote it!" with no action). */
export function claimsDone(replyText, userText) {
  return PC_ASK_RE.test(userText || '') && CLAIM_RE.test(replyText || '');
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
