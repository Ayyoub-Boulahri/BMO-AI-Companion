// Intent from the friend's own words (one computer action, when the request is clear). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.
import { SCREENSHOT_RE, shotTarget, LOCK_RE, NOTE_RE, VOLUME_RE, volumeArg, FILES_RE, READ_NOTES_RE, CLIP_COPY_RE, CLIP_READ_RE, CLOSE_RE, STATUS_RE, OPEN_RE, SEARCH_RE } from './pc.js';
import { READ_FILE_RE, CREATE_RE, CREATE_NAME_RE, CREATE_TEXT_RE, SAVE_NEW_RE, THAT_TEXT_RE, WRITE_RE, WRITE_IN_RE, FIND_RE, NOT_FILES_RE, whereFrom } from './files.js';
import { LOOKUP_RE } from './web.js';
import { isWeatherQuestion } from './weather.js';

/** A computer action clearly asked for in the friend's words, or null. */
export function pcFromText(text) {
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
