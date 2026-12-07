// BMO's notebook: ~/BMO/notes.md (lines are only ever added).
const fs = require('fs');
const { BMO_DIR, NOTES } = require('./common');

/** Append a line to ~/BMO/notes.md (BMO's own folder; nothing is ever overwritten). */
function note(text) {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!text) return { ok: false, error: 'empty note' };
  fs.mkdirSync(BMO_DIR, { recursive: true });
  if (!fs.existsSync(NOTES)) fs.writeFileSync(NOTES, '# BMO notes\n\n');
  const d = new Date();
  const stamp = `${d.toISOString().slice(0, 10)} ${d.toTimeString().slice(0, 5)}`;
  fs.appendFileSync(NOTES, `- ${stamp} — ${text}\n`);
  return { ok: true, kind: 'note', label: text, path: NOTES };
}

// ---------- notes back ----------

/** The newest notes from ~/BMO/notes.md -> { ok, count, notes: [{ when, text }] } */
function readNotes(max = 8) {
  let text = '';
  try { text = fs.readFileSync(NOTES, 'utf8'); } catch { return { ok: true, kind: 'notes', count: 0, notes: [], label: 'empty' }; }
  const notes = text.split('\n')
    .map((l) => l.match(/^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) — (.*)$/))
    .filter(Boolean)
    .map((m) => ({ when: m[1], text: m[2] }));
  return { ok: true, kind: 'notes', count: notes.length, notes: notes.slice(-max), label: `${notes.length} note${notes.length === 1 ? '' : 's'}`, path: NOTES };
}

module.exports = { note, readNotes };
