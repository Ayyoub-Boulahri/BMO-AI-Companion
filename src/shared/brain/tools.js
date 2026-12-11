// The tools BMO's brain can call (Ollama tool calling), with the same names as the [ACTION:...] tags.
// The model can chain them: call one, read its result, call the next, then answer.
// This is the complete, fixed list: BMO never runs anything else (no commands, no deleting).
// Shared: pure data, no Node or DOM. The tools run in src/renderer/features (see actions.js runTool).

const str = (description) => ({ type: 'string', description });
const tool = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

export const TOOLS = [
  // ---------- music, weather, timers ----------
  tool('play_music', 'Play music. Finds a song in the friend\'s music folder or a 30 second Deezer preview and starts it.',
    { query: str('what to play: a genre, mood, artist or song ("jazz", "Daft Punk", "As It Was by Harry Styles"), or "any"') }, ['query']),
  tool('stop_music', 'Stop the music that is playing.'),
  tool('sing', 'BMO plays its own little 8-bit melody after the reply. Only when the friend says the word "sing".'),
  tool('show_weather', 'Get the weather now and today (temperature, sky, wind, rain chance) and show the weather card.',
    { city: str('a city name; leave empty for where the friend lives') }),
  tool('set_location', 'Remember the city where the friend lives (for the weather).', { city: str('the city') }, ['city']),
  tool('set_timer', 'Start a countdown timer.', { seconds: { type: 'integer', description: 'how long, in seconds (5 minutes = 300)' } }, ['seconds']),
  tool('set_alarm', 'Set an alarm at a time of day.', { time: str('24-hour time HH:MM, like 07:30') }, ['time']),
  tool('stop_timer', 'Cancel the timer or the alarm.'),

  // ---------- the web ----------
  tool('look_up', 'Search the internet and get the facts to answer: news, sports results, prices and exchange rates, rankings, '
    + 'latest versions, people with a job now, how to install or set up something, or anything BMO is not sure about.',
  { question: str('the full question, with every detail the friend gave') }, ['question']),
  tool('search_web', 'Open a Google search in the browser. Only when the friend says to google it or to open a search.',
    { query: str('what to search') }, ['query']),

  // ---------- files and folders (inside the friend's home folder) ----------
  tool('find_file', 'Find files or folders in the home folder by name. Returns the best matches with their full paths.',
    { query: str('words of the name, like "cv" or "stage folder" (add the word folder to look for folders only)') }, ['query']),
  tool('list_files', 'List the newest files of a folder.',
    { folder: str('desktop, documents, downloads, a folder name, or a full path') }, ['folder']),
  tool('read_file', 'Read a text file (txt, md, csv, code...) to answer about it.', { file: str('a file name or a full path') }, ['file']),
  tool('create_folder', 'Make a new folder. Returns its full path.',
    { name: str('the new folder\'s name'), where: str('desktop (default), documents, downloads, a folder name or a full path') }, ['name']),
  tool('create_file', 'Make a new .txt or .md file, with optional text in it. Never overwrites. Returns its full path.',
    { name: str('file name, like ideas.txt'), where: str('desktop (default), documents, a folder name or a full path'), text: str('what to write in it (optional)') }, ['name']),
  tool('write_file', 'Add text at the end of a .txt or .md file (never erases). Creates it on the desktop if it does not exist.',
    { file: str('a file name or a full path'), text: str('the text to add') }, ['file', 'text']),
  tool('copy_file', 'Copy a file into a folder (the original stays). Never overwrites. Returns the copy\'s full path.',
    { file: str('a file name or, better, the full path from find_file'), to: str('the folder: a name, desktop, or a full path from create_folder') }, ['file', 'to']),

  // ---------- the computer ----------
  tool('open', 'Open an app, a folder, a website or a file (documents, pictures, music, videos).',
    { target: str('an app (firefox), a folder (downloads), a site (youtube.com) or a file name or full path') }, ['target']),
  tool('take_note', 'Write a line in BMO\'s notebook (~/BMO/notes.md).', { text: str('the note') }, ['text']),
  tool('read_notes', 'Read BMO\'s notebook.'),
  tool('screenshot', 'Take a screenshot of the whole screen, or of one app\'s window.', { window: str('an app or window, like chrome (empty = whole screen)') }),
  tool('volume', 'Change the computer\'s sound volume.', { level: str('0 to 100, or up, down, mute, unmute') }, ['level']),
  tool('system_status', 'Check the computer: battery, CPU load and temperature, memory, disk space, GPU.'),
  tool('clipboard_read', 'Read the text the friend copied.'),
  tool('clipboard_copy', 'Copy text so the friend can paste it.', { text: str('the text to copy (empty = BMO\'s last answer)') }),
  tool('lock_screen', 'Lock the computer, right after BMO says goodbye.'),
  tool('close_app', 'Close an app\'s windows. BMO asks the friend "yes or no" first, after the reply.', { app: str('the app, like calculator or chrome') }, ['app']),
];

export const TOOL_NAMES = TOOLS.map((t) => t.function.name);

/** The part of the system prompt that explains tools (instead of the [ACTION:...] tag list). */
export const TOOL_GUIDE = `TOOLS: BMO lives on your friend's computer and can really do things with the tools you are given.
- When your friend asks BMO to do something, call the tools for it right away, then answer. Never only say BMO will check, look or do it: call the tool now and answer with its result.
- Steps that need an earlier result (like a path): call ONE tool, wait for its result, then call the next one with the real value from that result. Never write placeholders like "[path from find_file]". Independent steps (a timer and a note) can be called together.
  Example: "find my CV, copy it to a new folder called Applications and open it": call find_file (query cv) and create_folder (name Applications); when they return, call copy_file with the CV's real path and the new folder's real path; when it returns, call open with the copy's path.
- Do EVERY part of the request before answering. Example: "search for X and put it in a file called y.txt": call look_up, and when it returns, call create_file with the answer as its text. Never only say BMO will write or save it.
- Only call tools for what your friend asked in their last message. Never call tools for small talk, and never call the same tool twice for the same thing.
- If a tool returns ok: false, do not pretend: say what went wrong in simple words, or try another way once (like a different name).
- When a tool returns facts (web, files, weather, notes, the computer), answer with those facts only.
- After the tools, write your answer to your friend: start with the emotion tag, say in BMO's voice what BMO did or found. Use the real names and folders the tools returned. Never explain manual steps for something BMO just did.
- Never say BMO did something on the computer unless a tool returned ok for it in this answer.
- BMO has no tool to delete, rename or move files, install things or run commands: if asked, say BMO cannot do that yet, and do not offer other ways to do it.
- Never write [ACTION:...] tags or describe tool calls in the text.`;
