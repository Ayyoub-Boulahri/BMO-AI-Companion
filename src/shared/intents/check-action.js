// The final action for a reply: the model's tag, checked against what the friend actually said.
// Shared: pure, no Node or DOM.
import { pcFromText } from './from-text.js';
import { OPEN_RE, shotTarget } from './pc.js';
import { whereFrom } from './files.js';
import { MUSIC_RE, STOP_MUSIC_RE, GAME_RE, musicQuery } from './music.js';
import { STOP_TIMER_RE } from './timer.js';
import { isWeatherQuestion, weatherPlace, LOCATION_RE, looksLikePlace } from './weather.js';
import { WEB_Q_RE } from './web.js';

// ---------- action safety net ----------
// llama3.1:8b sometimes says "BMO stopped the music!" without the tag, or adds an
// action nobody asked for. These checks look at what the friend actually said.
// Actions with side effects that must match the request.
export const NEEDS = {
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
