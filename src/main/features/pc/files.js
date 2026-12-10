// Files and folders: create (never overwriting), find, read, add text, open, list a folder.
// Reading and finding: anywhere in the home folder except hidden folders (.ssh, .config...).
// Writing: only .txt/.md files, and only by adding text at the end: BMO never erases what is in a file.
const { shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { HOME, norm, findFolder, inHome, placeOf } = require('./common');

// Creating files and folders: in any folder of the home folder (not hidden ones like .ssh or
// .config, not the home folder itself), only these file types, never overwriting anything.
const CREATE_IN = ['desktop', 'documents', 'downloads', 'bmo']; // the usual places (prompt + defaults)
const FILE_TYPES = ['.txt', '.md'];

/**
 * The folder the friend means: '' -> Desktop; "desktop", "my downloads"...; a full path BMO gave
 * (the last folder); "Desktop/AU" (from home); else a folder found by its name ("the AU folder").
 * -> { dir, label } or null
 */
function resolveDir(where) {
  where = String(where || '').trim().replace(/^["']|["']$/g, '').replace(/\s+(folder|directory)$/i, '');
  const known = findFolder(where || 'desktop');
  if (known) return known[1] === HOME ? null : { dir: known[1], label: known[0] }; // (no XDG dirs: "documents" = home)
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  if (path.isAbsolute(where)) return isDir(where) && inHome(where) ? { dir: where, label: placeOf(path.join(where, 'x')) } : null;
  if (where.includes('/')) {
    const dir = walkDown(where.replace(/^~\//, '').split('/').filter(Boolean), isDir);
    if (dir && inHome(dir)) return { dir, label: path.relative(HOME, dir) };
  }
  const hit = findFiles(where, { max: 1, dirs: true })[0];
  return hit ? { dir: hit.path, label: path.relative(HOME, hit.path) } : null;
}

/**
 * "desktop/Calit Test", "Desktop/AU/images", "documents/school": the first part may be a known
 * folder name (desktop, documents...); every part matches with any upper/lower case. -> the folder, or null.
 */
function walkDown(parts, isDir) {
  if (!parts.length) return null;
  const known = findFolder(parts[0]);
  let dir = known && known[1] !== HOME ? known[1] : HOME;
  for (const part of known && known[1] !== HOME ? parts.slice(1) : parts) {
    if (part === '.' || part === '..') return null;
    let next = path.join(dir, part);
    if (!isDir(next)) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { return null; }
      const same = names.find((n) => n.toLowerCase() === part.toLowerCase() && isDir(path.join(dir, n)));
      if (!same) return null;
      next = path.join(dir, same);
    }
    dir = next;
  }
  return dir;
}

/** A new folder, e.g. createFolder('desktop', 'projects'). Refuses a name that already exists. */
// For the AI (tool calling): how to try again.
const NOT_FOUND_HINT = 'Use the full path a tool returned (like the path from create_folder), or a known folder (desktop, documents, downloads).';

function createFolder(where, name) {
  const target = resolveDir(where)
  if (!target) return { ok: false, error: 'folder not found', where, hint: NOT_FOUND_HINT }
  const dir = target.dir
  name = String(name || '').replace(/[\/\\~:*?"<>|]/g, '').replace(/^\.+/, '').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'empty folder name' }
  const full = path.resolve(dir, name)
  if (!full.startsWith(dir + path.sep) || !inHome(full)) return { ok: false, error: 'not allowed' }
  if (fs.existsSync(full)) return { ok: false, error: 'already exists' }
  fs.mkdirSync(full)
  return { ok: true, kind: 'newfolder', label: `${name} in ${target.label}`, path: full }
}

/** A new text file with optional content; a taken name becomes "name (2).txt". */
function createFile(where, name, text) {
  const target = resolveDir(where)
  if (!target) return { ok: false, error: 'folder not found', where, hint: NOT_FOUND_HINT }
  const dir = target.dir
  name = String(name || '').replace(/[\/\\~:*?"<>|]/g, '').replace(/^\.+/, '').replace(/\s+(\.[a-z0-9]{1,5})$/i, '$1').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'empty file name' }
  if (!path.extname(name)) name += '.txt'
  if (!FILE_TYPES.includes(path.extname(name).toLowerCase())) return { ok: false, error: 'file type not allowed' }
  name = freeName(dir, name)
  const full = path.resolve(dir, name)
  if (!full.startsWith(dir + path.sep) || !inHome(full)) return { ok: false, error: 'not allowed' }
  fs.writeFileSync(full, text || '', { flag: 'wx' })
  return { ok: true, kind: 'file', label: `${name} in ${target.label}`, path: full }
}

/** "ideas.txt", or "ideas (2).txt", "ideas (3).txt"... if taken. */
function freeName(dir, name) {
  const { name: base, ext } = path.parse(name);  
  let candidate = name;                          
  let n = 2;
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${base} (${n})${ext}`;          
    n++;
  }
  return candidate;
}

const READ_TYPES = new Set(['.txt', '.md', '.csv', '.json', '.log', '.py', '.js', '.ts', '.html', '.css', '.c', '.cpp',
  '.h', '.java', '.sh', '.yml', '.yaml', '.xml', '.ini', '.toml', '.sql', '.tex', '.srt']);
// what "open" may hand to its default app (no scripts, launchers or programs)
const OPEN_RE = /\.(txt|md|pdf|docx?|odt|rtf|xlsx?|ods|pptx?|odp|csv|json|png|jpe?g|gif|webp|svg|bmp|mp4|mkv|webm|avi|mov|mp3|wav|ogg|flac|m4a|zip|html?|py|js|ts|c|cpp|h|java|tex|ipynb)$/i;
const SKIP_DIRS = new Set(['node_modules', '__pycache__', 'venv', 'env', 'site-packages', 'dist', 'build', 'target', 'snap', 'miniconda3', 'anaconda3']);
const FILLER_WORDS = /\b(my|the|a|an|file|files|document|called|named|in|on|from|folder|please)\b/g;

/**
 * Files in the home folder whose name has every word of the query ("cv" -> CV_Ayyoub.pdf),
 * shallow folders first, then newest. Stops after ~2.5 s or 80 000 entries.
 */
function findFiles(query, { max = 8, limitMs = 2500, dirs = false, files = !dirs } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const ext = (q.match(/\.[a-z0-9]{1,5}$/) || [''])[0];
  const want = norm(ext ? q.slice(0, -ext.length) : q).replace(FILLER_WORDS, ' ').split(' ').filter(Boolean);
  if (!want.length) return [];
  const start = Date.now();
  const found = [];
  const queue = [[HOME, 0]];
  let seen = 0;
  while (queue.length && Date.now() - start < limitMs && seen < 80000) {
    const [dir, depth] = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      seen++;
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const full = path.join(dir, e.name);
      const isDir = e.isDirectory();
      if (isDir && depth < 6) queue.push([full, depth + 1]);
      if (isDir ? !dirs : !(files && e.isFile())) continue;
      const name = e.name.toLowerCase();
      if (ext && !name.endsWith(ext)) continue;
      const plain = norm(name);
      if (!want.every((w) => plain.includes(w))) continue;
      let mtime = 0;
      try { mtime = fs.statSync(full).mtimeMs; } catch { /* gone */ }
      found.push({ path: full, name: e.name, dir: isDir, exact: name === q || name === `${q}.txt`, depth, mtime });
    }
  }
  found.sort((a, b) => b.exact - a.exact || a.depth - b.depth || b.mtime - a.mtime);
  return found.slice(0, max);
}

/** "find my cv" / "where is my stage folder" -> { ok, kind:'find', files: [{ name, where, path, dir }] } (files and folders) */
function find(query) {
  const onlyDirs = /\b(folder|folders|directory|directories)\b/i.test(query);
  const list = findFiles(query.replace(/\b(folder|folders|directory|directories)\b/gi, ' '), { dirs: true, files: !onlyDirs });
  if (!list.length) return { ok: false, error: 'not found' };
  return {
    ok: true, kind: 'find', label: list[0].name, path: list[0].path, dir: list[0].dir,
    files: list.map((f) => ({ name: f.name, where: placeOf(f.path), path: f.path, dir: f.dir, when: new Date(f.mtime).toISOString().slice(0, 10) })),
  };
}

/** A file named by the friend: a full path BMO gave, else a name looked up in the home folder. */
function resolveFile(name) {
  name = String(name || '').trim().replace(/^["']|["']$/g, '');
  if (!name) return null;
  if (path.isAbsolute(name)) return fs.existsSync(name) && inHome(name) ? name : null;
  const hit = findFiles(name, { max: 1 })[0];
  return hit ? hit.path : null;
}

/** Read a text file (first 6000 characters) -> { ok, kind:'file', label, path, text, cut } */
function readText(name) {
  const full = resolveFile(name);
  if (!full) return { ok: false, error: 'not found' };
  if (!READ_TYPES.has(path.extname(full).toLowerCase())) return { ok: false, error: 'not a text file', label: path.basename(full) };
  const size = fs.statSync(full).size;
  const fd = fs.openSync(full, 'r');
  const buf = Buffer.alloc(Math.min(size, 6000));
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);
  return { ok: true, kind: 'file', label: `${path.basename(full)} in ${placeOf(full)}`, name: path.basename(full), path: full, text: buf.toString('utf8'), cut: size > 6000, size };
}

/** Folder of the CREATE_IN list that holds this path (directly or in a subfolder), or null. */
function writableRoot(full) {
  return inHome(full) && path.dirname(full) !== HOME ? path.dirname(full) : null;
}

/**
 * Add text at the end of a .txt/.md file (never erases). If no such file exists yet, it is
 * created on the Desktop. -> { ok, kind:'file', label, path, created }
 */
function writeFile(name, text) {
  text = String(text || '').replace(/\r/g, '').trim().slice(0, 5000);
  if (!text) return { ok: false, error: 'nothing to write' };
  let full = resolveFile(name);
  if (full && !writableRoot(full)) return { ok: false, error: 'BMO cannot write there' };
  if (!full) {
    if (path.isAbsolute(String(name))) return { ok: false, error: 'not found' };
    const made = createFile('desktop', name, text);
    return made.ok ? { ...made, created: true } : made;
  }
  if (!FILE_TYPES.includes(path.extname(full).toLowerCase())) return { ok: false, error: 'file type not allowed' };
  const old = fs.readFileSync(full, 'utf8');
  fs.appendFileSync(full, `${old && !old.endsWith('\n') ? '\n' : ''}${text}\n`);
  return { ok: true, kind: 'file', label: `${path.basename(full)} in ${placeOf(full)}`, path: full, created: false };
}

const COPY_MAX_BYTES = 2 * 1024 ** 3; // copies stay small enough not to fill the disk

/**
 * Copy a file into a folder (a copy only: the original stays, nothing is overwritten,
 * a taken name becomes "cv (2).pdf"). Both stay inside the home folder, never hidden folders.
 * -> { ok, kind:'file', label, path, from }
 */
function copyFile(name, where) {
  const from = resolveFile(name);
  if (!from) return { ok: false, error: 'file not found' };
  const stat = fs.statSync(from);
  if (!stat.isFile()) return { ok: false, error: 'BMO can only copy files, not folders' };
  if (stat.size > COPY_MAX_BYTES) return { ok: false, error: 'file too big to copy (over 2 GB)' };
  const target = resolveDir(where);
  if (!target) return { ok: false, error: 'folder not found', where, hint: NOT_FOUND_HINT };
  const full = path.resolve(target.dir, freeName(target.dir, path.basename(from)));
  if (!full.startsWith(target.dir + path.sep) || !inHome(full)) return { ok: false, error: 'not allowed' };
  fs.copyFileSync(from, full, fs.constants.COPYFILE_EXCL);
  return { ok: true, kind: 'file', label: `${path.basename(full)} in ${target.label}`, path: full, from };
}

/** Open a file with its default app (documents, pictures, music...; never programs or scripts). */
async function openFile(name) {
  const full = resolveFile(name);
  if (!full) return { ok: false, error: 'not found' };
  if (!OPEN_RE.test(full)) return { ok: false, error: 'BMO only opens documents, pictures, music and videos' };
  const err = await shell.openPath(full);
  return err ? { ok: false, error: err } : { ok: true, kind: 'file', label: path.basename(full), path: full };
}

/** The most recent files of a known folder (names only). */
function files(query) {
  let folder = findFolder(query || 'downloads');
  if (!folder) { // "what's in my AU folder", or a path BMO gave
    const dir = resolveDir(query);
    folder = dir && [path.basename(dir.dir), dir.dir];
  }
  if (!folder) return { ok: false, error: 'unknown folder' };
  let entries = [];
  try {
    entries = fs.readdirSync(folder[1], { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.'))
      .map((e) => {
        let mtime = 0;
        try { mtime = fs.statSync(path.join(folder[1], e.name)).mtimeMs; } catch { /* gone */ }
        return { name: e.name, dir: e.isDirectory(), mtime };
      });
  } catch (err) {
    return { ok: false, error: err.code === 'ENOENT' ? 'folder does not exist' : err.message };
  }
  entries.sort((a, b) => b.mtime - a.mtime);
  return {
    ok: true,
    kind: 'files',
    label: path.basename(folder[1]),
    path: folder[1],
    folder: folder[0],
    count: entries.length,
    recent: entries.slice(0, 8).map((e) => (e.dir ? `${e.name}/` : e.name)),
  };
}

module.exports = { createFile, createFolder, copyFile, find, findFiles, readText, writeFile, openFile, files, resolveDir, CREATE_IN };
