// Shared by the PC actions: the home folder, BMO's folder, the usual folders, running a fixed command.
// Nothing outside the home folder (and no hidden folder like .ssh or .config) is ever touched.
const { app } = require('electron');
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const BMO_DIR = path.join(HOME, 'BMO'); // BMO's own folder: notes go here
const NOTES = path.join(BMO_DIR, 'notes.md');

const run = (cmd, args, timeout = 5000) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout }, (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim())));
});

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();

// ---------- folders ----------

function folders() {
  const get = (k) => { try { return app.getPath(k); } catch { return null; } };
  return {
    home: HOME,
    desktop: get('desktop'),
    documents: get('documents'),
    downloads: get('downloads'),
    music: get('music'),
    pictures: get('pictures'),
    photos: get('pictures'),
    videos: get('videos'),
    notes: BMO_DIR,
    bmo: BMO_DIR,
  };
}

/** "my downloads folder" -> ['downloads', '/home/x/Downloads'] or null */
function findFolder(query) {
  const q = norm(query).replace(/\b(my|the|folder|directory|dir)\b/g, '').trim().replace(/s$/, '');
  for (const [name, dir] of Object.entries(folders())) {
    if (dir && (q === name || q === name.replace(/s$/, ''))) return [name, dir];
  }
  return null;
}

/** Inside the home folder, with no hidden folder on the way (.ssh, .config, .local...). */
function inHome(p) {
  const rel = path.relative(HOME, p);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.split(path.sep).some((part) => part.startsWith('.'));
}

/** Where a file is, in words: 'desktop', 'documents', or its folder relative to home ('Desktop/ayyoub/cvs'). */
const placeOf = (p) => {
  const dir = path.dirname(p);
  const known = Object.entries(folders()).find(([k, d]) => d === dir && k !== 'home' && k !== 'photos' && k !== 'notes');
  return known ? known[0] : path.relative(HOME, dir) || 'home';
};

module.exports = { HOME, BMO_DIR, NOTES, run, norm, folders, findFolder, inHome, placeOf };
