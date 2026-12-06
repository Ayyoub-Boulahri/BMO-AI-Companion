// PC actions (runs in MAIN): open apps / folders / websites, web search, notes (write
// and read back), screenshots, volume, lock screen, list a folder, close an app (after
// the user confirms), system status, clipboard. Only these fixed actions exist:
// BMO never runs a command the model wrote. Apps come from the installed .desktop
// entries, folders from a fixed list, URLs are http(s) only.
const { app, shell, desktopCapturer, screen, clipboard } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const BMO_DIR = path.join(HOME, 'BMO'); // BMO's own folder: notes go here
const NOTES = path.join(BMO_DIR, 'notes.md');
const SEARCH_URL = process.env.BMO_SEARCH_URL || 'https://www.google.com/search?q=';

// Entries that end the session or change the system are never launched ("open windows"
// must not match "Reboot to Windows").
const DANGER_RE = /\b(reboot|shutdown|shut down|poweroff|power off|halt|log ?out|logoff|sign out|suspend|hibernate|restart|uninstall|remove|format)\b/i;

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

// ---------- websites ----------

const SITES = {
  youtube: 'https://www.youtube.com', gmail: 'https://mail.google.com', 'google maps': 'https://maps.google.com',
  maps: 'https://maps.google.com', google: 'https://www.google.com', github: 'https://github.com',
  wikipedia: 'https://www.wikipedia.org', netflix: 'https://www.netflix.com', reddit: 'https://www.reddit.com',
  twitter: 'https://x.com', x: 'https://x.com', instagram: 'https://www.instagram.com', facebook: 'https://www.facebook.com',
  linkedin: 'https://www.linkedin.com', amazon: 'https://www.amazon.com', 'whatsapp web': 'https://web.whatsapp.com',
  whatsapp: 'https://web.whatsapp.com', twitch: 'https://www.twitch.tv', 'google drive': 'https://drive.google.com',
  drive: 'https://drive.google.com', 'google calendar': 'https://calendar.google.com', calendar: 'https://calendar.google.com',
  claude: 'https://claude.ai', chatgpt: 'https://chatgpt.com', deezer: 'https://www.deezer.com', spotify: 'https://open.spotify.com',
};

/** "youtube" / "the youtube website" / "lemonde.fr" -> URL, else null */
function findSite(query) {
  const q = norm(query).replace(/\b(the|website|site|web site|page|in the browser|in my browser)\b/g, '').trim();
  if (SITES[q]) return SITES[q];
  const raw = String(query).trim().replace(/[.!?,]+$/, '');
  if (/^https?:\/\/[^\s]+$/i.test(raw)) return raw;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/[^\s]*)?$/i.test(raw)) return `https://${raw}`;
  return null;
}

// ---------- installed apps (.desktop entries) ----------

const APP_DIRS = [
  path.join(HOME, '.local/share/applications'),
  '/usr/local/share/applications',
  '/usr/share/applications',
  path.join(HOME, '.local/share/flatpak/exports/share/applications'),
  '/var/lib/flatpak/exports/share/applications',
  '/var/lib/snapd/desktop/applications',
];
let appCache = null;
let appCacheAt = 0;

function parseDesktop(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const main = text.split(/^\[/m).find((s) => s.startsWith('Desktop Entry]'));
  if (!main) return null;
  const field = (k) => main.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim() || '';
  if (field('Type') !== 'Application' || /true/i.test(field('NoDisplay')) || /true/i.test(field('Hidden'))) return null;
  const name = field('Name');
  if (!name || !field('Exec')) return null;
  if (DANGER_RE.test(name) || DANGER_RE.test(field('Exec')) || DANGER_RE.test(path.basename(file))) return null;
  return {
    id: path.basename(file, '.desktop'),
    file,
    name,
    generic: field('GenericName'),
    keywords: field('Keywords').split(';').filter(Boolean),
    wmClass: field('StartupWMClass'), // window class, when it differs from the id
    bin: path.basename(field('Exec').replace(/^env\s+(\S+=\S+\s+)*/, '').split(/\s+/)[0] || ''), // program name, e.g. gnome-calculator
  };
}

function listApps() {
  if (appCache && Date.now() - appCacheAt < 5 * 60 * 1000) return appCache;
  const seen = new Set();
  const apps = [];
  for (const dir of APP_DIRS) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.desktop')); } catch { continue; }
    for (const f of files) {
      if (seen.has(f)) continue; // user entries override system ones
      seen.add(f);
      const a = parseDesktop(path.join(dir, f));
      if (a) apps.push(a);
    }
  }
  appCache = apps;
  appCacheAt = Date.now();
  return apps;
}

/** Best app for "firefox" / "the terminal" / "vs code", or null. */
async function findApp(query) {
  let q = norm(query).replace(/\b(the|app|application|program|my)\b/g, '').replace(/\s+/g, ' ').trim();
  if (!q) return null;
  const apps = listApps();
  if (/^(browser|web browser|internet)$/.test(q)) {
    const id = await run('xdg-settings', ['get', 'default-web-browser']).catch(() => '');
    const hit = apps.find((a) => `${a.id}.desktop` === id);
    if (hit) return hit;
  }
  if (/^(vs ?code|visual studio code)$/.test(q)) q = 'visual studio code';
  if (/^(file manager|file explorer|explorer|nemo)$/.test(q)) q = 'files';
  if (/^(settings|system settings|control panel|preferences)$/.test(q)) q = 'system settings';
  const score = (a) => {
    const n = norm(a.name);
    const words = n.split(' ');
    if (n === q || norm(a.id) === q || a.id.toLowerCase().endsWith(`.${q.replace(/ /g, '')}`)) return 100;
    if (n.startsWith(`${q} `) || words.includes(q)) return 80 - n.length / 100;
    if (norm(a.generic) === q) return 60;
    if (q.length >= 4 && n.includes(q)) return 50;
    if (q.length >= 4 && norm(a.id).includes(q.replace(/ /g, ''))) return 45;
    if (a.keywords.some((k) => norm(k) === q)) return 30;
    if (q.length >= 4 && norm(a.generic).includes(q)) return 20;
    return 0;
  };
  let best = null;
  let bestScore = 0;
  for (const a of apps) {
    const s = score(a);
    if (s > bestScore) { best = a; bestScore = s; }
  }
  return best;
}

async function launch(a) {
  try {
    await run('gtk-launch', [a.id]);
  } catch {
    // gtk-launch only knows entries on the XDG data path; gio takes the file itself
    const child = spawn('gio', ['launch', a.file], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}

// ---------- actions ----------

/** Open a folder, an app or a website. -> { ok, kind, label } | { ok: false, error } */
async function open(query) {
  query = String(query || '').trim();
  if (!query) return { ok: false, error: 'nothing to open' };
  const folder = findFolder(query);
  if (folder) {
    if (folder[1] === BMO_DIR) fs.mkdirSync(BMO_DIR, { recursive: true });
    const err = await shell.openPath(folder[1]);
    return err ? { ok: false, error: err } : { ok: true, kind: 'folder', label: path.basename(folder[1]) || folder[1], path: folder[1], isDir: true };
  }
  if (/\b(folder|directory)$/i.test(query) || (path.isAbsolute(query) && fs.existsSync(query) && fs.statSync(query).isDirectory())) {
    const dir = resolveDir(query); // "open the AU folder", or the last folder's path
    if (dir) {
      const err = await shell.openPath(dir.dir);
      return err ? { ok: false, error: err } : { ok: true, kind: 'folder', label: path.basename(dir.dir), path: dir.dir, isDir: true };
    }
  }
  if (/\.[a-z0-9]{1,5}$/i.test(query) || path.isAbsolute(query)) { // "open ideas.txt" / a path BMO gave
    const res = await openFile(query);
    if (res.ok || path.isAbsolute(query)) return res;
  }
  const exact = SITES[norm(query)];
  const a = exact ? null : await findApp(query);
  if (a) {
    await launch(a);
    return { ok: true, kind: 'app', label: a.name };
  }
  const url = exact || findSite(query);
  if (url) {
    await shell.openExternal(url);
    return { ok: true, kind: 'url', label: new URL(url).hostname.replace(/^www\./, '') };
  }
  const dir = resolveDir(query); // "open my stage folder", "open Desktop/AU"
  if (dir) {
    const err = await shell.openPath(dir.dir);
    return err ? { ok: false, error: err } : { ok: true, kind: 'folder', label: path.basename(dir.dir), path: dir.dir, isDir: true };
  }
  return { ok: false, error: 'not found' };
}

async function search(query) {
  query = String(query || '').trim();
  if (!query) return { ok: false, error: 'nothing to search' };
  await shell.openExternal(SEARCH_URL + encodeURIComponent(query));
  return { ok: true, kind: 'search', label: query };
}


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
    const rel = path.join(HOME, where.replace(/^~\//, ''));
    if (isDir(rel) && inHome(rel)) return { dir: rel, label: path.relative(HOME, rel) };
  }
  const hit = findFiles(where, { max: 1, dirs: true })[0];
  return hit ? { dir: hit.path, label: path.relative(HOME, hit.path) } : null;
}

/** A new folder, e.g. createFolder('desktop', 'projects'). Refuses a name that already exists. */
function createFolder(where, name) {
  const target = resolveDir(where)
  if (!target) return { ok: false, error: 'folder not found', where }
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
  if (!target) return { ok: false, error: 'folder not found', where }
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

// ---------- files: find, read, write, open ----------
// Reading, finding and writing: anywhere in the home folder except hidden folders (.ssh, .config...).
// Writing: only .txt/.md files, and only by adding text at the end: BMO never erases what is in a file.

const READ_TYPES = new Set(['.txt', '.md', '.csv', '.json', '.log', '.py', '.js', '.ts', '.html', '.css', '.c', '.cpp',
  '.h', '.java', '.sh', '.yml', '.yaml', '.xml', '.ini', '.toml', '.sql', '.tex', '.srt']);
// what "open" may hand to its default app (no scripts, launchers or programs)
const OPEN_RE = /\.(txt|md|pdf|docx?|odt|rtf|xlsx?|ods|pptx?|odp|csv|json|png|jpe?g|gif|webp|svg|bmp|mp4|mkv|webm|avi|mov|mp3|wav|ogg|flac|m4a|zip|html?|py|js|ts|c|cpp|h|java|tex|ipynb)$/i;
const SKIP_DIRS = new Set(['node_modules', '__pycache__', 'venv', 'env', 'site-packages', 'dist', 'build', 'target', 'snap', 'miniconda3', 'anaconda3']);
const FILLER_WORDS = /\b(my|the|a|an|file|files|document|called|named|in|on|from|folder|please)\b/g;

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

/** Open a file with its default app (documents, pictures, music...; never programs or scripts). */
async function openFile(name) {
  const full = resolveFile(name);
  if (!full) return { ok: false, error: 'not found' };
  if (!OPEN_RE.test(full)) return { ok: false, error: 'BMO only opens documents, pictures, music and videos' };
  const err = await shell.openPath(full);
  return err ? { ok: false, error: err } : { ok: true, kind: 'file', label: path.basename(full), path: full };
}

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

/** Window classes an app's windows may have: its .desktop id, the id's last part, StartupWMClass, the program name. */
function windowKeys(a) {
  if (!a) return [];
  return [a.id, a.id.split('.').pop(), a.wmClass, a.bin].filter((k) => k && k.length > 1).map((k) => k.toLowerCase());
}

// "screenshot of my screen" = the whole screen, not a window called "screen".
const WHOLE_SCREEN_RE = /^(|screen|whole screen|full screen|entire screen|desktop|everything|all|my screen|the screen|computer|pc)$/;

/** Open windows, topmost first: [{ xid, cls: ['org.gnome.Terminal', 'Gnome-terminal'], title, hidden }] (X11 only). */
async function listWindows() {
  const stack = await run('xprop', ['-root', '_NET_CLIENT_LIST_STACKING']);
  const ids = (stack.match(/0x[0-9a-f]+/gi) || []).reverse();
  const wins = await Promise.all(ids.map(async (id) => {
    const out = await run('xprop', ['-id', id, 'WM_CLASS', '_NET_WM_NAME', '_NET_WM_STATE']).catch(() => '');
    const cls = [...(out.match(/WM_CLASS[^=]*=(.*)/)?.[1] || '').matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    const title = out.match(/_NET_WM_NAME[^=]*= "(.*)"/)?.[1] || '';
    return { xid: parseInt(id, 16), cls, title, hidden: /_NET_WM_STATE_HIDDEN/.test(out) };
  }));
  return wins.filter((w) => w.cls.length);
}

/**
 * The window for "chrome" / "the terminal" / "swisstransfer": the app's topmost window
 * (matched by window class), else a window whose title contains the words.
 * @returns {{ source, label } | { error }}
 */
async function findWindow(target) {
  const q = norm(target).replace(/\b(the|my|current|this|window|tab|app|application|of|on|in|open|opened)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return { error: 'no window named' };
  const a = await findApp(q);
  const grab = () => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 3840, height: 2160 } });
  let sources = await grab();
  const notBmo = (title) => title !== 'BMO';
  const byTitle = (title) => notBmo(title) && norm(title).includes(q);
  try {
    // X11: match the window class to the app's .desktop id / StartupWMClass ("google-chrome", "org.gnome.Terminal").
    const wins = await listWindows();
    const keys = windowKeys(a);
    const byApp = wins.find((w) => notBmo(w.title) && w.cls.some((c) => keys.includes(c.toLowerCase())));
    const win = byApp || wins.find((w) => byTitle(w.title));
    if (win) {
      const label = byApp ? a.name : win.title.slice(0, 40);
      // A minimized window can't be captured: bring it up first.
      if (win.hidden && await run('wmctrl', ['-i', '-a', `0x${win.xid.toString(16)}`]).then(() => true, () => false)) {
        await new Promise((r) => setTimeout(r, 600));
        sources = await grab();
      }
      const source = sources.find((s) => s.id.startsWith(`window:${win.xid}:`));
      if (source) return { source, label };
      return { error: `the ${label} window is minimized`, minimized: true };
    }
  } catch { /* not X11: titles only */ }
  const name = a ? norm(a.name) : null;
  const source = sources.find((s) => notBmo(s.name) && name && norm(s.name).endsWith(name))
    || sources.find((s) => byTitle(s.name));
  if (!source) return { error: `no ${a ? a.name : target} window is open` };
  return { source, label: name && norm(source.name).endsWith(name) ? a.name : source.name.slice(0, 40) };
}

/**
 * Screenshot -> ~/Pictures/BMO Screenshots/.
 * @param bounds BMO's window bounds (which screen to capture)
 * @param target '' for the whole screen, or an app / window title ("chrome") for one window
 */
async function screenshot(bounds, target = '') {
  let image;
  let what = 'screen';
  if (WHOLE_SCREEN_RE.test(norm(target))) {
    const display = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
    const { width, height } = display.size;
    const f = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: width * f, height: height * f } });
    const src = sources.find((s) => s.display_id === String(display.id)) || sources[0];
    image = src?.thumbnail;
  } else {
    const found = await findWindow(target);
    if (found.error) return { ok: false, error: found.error, notFound: !found.minimized, minimized: !!found.minimized };
    image = found.source.thumbnail;
    what = found.label;
  }
  if (!image || image.isEmpty()) return { ok: false, error: `could not capture the ${what} (is it minimized?)` };
  let pictures;
  try { pictures = app.getPath('pictures'); } catch { pictures = HOME; }
  const dir = path.join(pictures, 'BMO Screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const slug = what === 'screen' ? 'screenshot' : norm(what).replace(/ /g, '-').slice(0, 30) || 'window';
  const name = `${slug}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, image.toPNG());
  return { ok: true, kind: 'screenshot', label: what === 'screen' ? name : `${what} window`, path: file };
}

/** "50" / "up" / "down" / "mute" / "unmute" -> { ok, level, muted } */
async function volume(arg) {
  const a = norm(arg);
  const sink = '@DEFAULT_SINK@';
  const n = parseInt(a, 10);
  // Order matters: "unmute" contains "mute", "quieter" contains "quiet".
  if (Number.isFinite(n) && n >= 0 && n <= 150) await run('pactl', ['set-sink-volume', sink, `${n}%`]);
  else if (/unmute/.test(a)) await run('pactl', ['set-sink-mute', sink, '0']);
  else if (/\b(up|louder|more|raise|increase|higher)\b/.test(a)) await run('pactl', ['set-sink-volume', sink, '+10%']);
  else if (/\b(down|lower|quieter|less|decrease|softer)\b/.test(a)) await run('pactl', ['set-sink-volume', sink, '-10%']);
  else if (/\b(mute|silence|off)\b/.test(a)) await run('pactl', ['set-sink-mute', sink, '1']);
  else return { ok: false, error: 'unknown volume' };
  if (!/\b(mute|silence|off)\b/.test(a) || /unmute/.test(a)) await run('pactl', ['set-sink-mute', sink, '0']); // a volume change unmutes
  const level = parseInt((await run('pactl', ['get-sink-volume', sink])).match(/(\d+)%/)?.[1] || '0', 10);
  // Never leave it painfully loud.
  if (level > 150) await run('pactl', ['set-sink-volume', sink, '150%']);
  const muted = /yes/.test(await run('pactl', ['get-sink-mute', sink]));
  return { ok: true, kind: 'volume', level: Math.min(level, 150), muted, label: muted ? 'muted' : `${Math.min(level, 150)}%` };
}

async function lock() {
  const tries = [['cinnamon-screensaver-command', ['-l']], ['loginctl', ['lock-session']], ['xdg-screensaver', ['lock']]];
  for (const [cmd, args] of tries) {
    try { await run(cmd, args); return { ok: true, kind: 'lock', label: 'screen locked' }; } catch { /* next */ }
  }
  return { ok: false, error: 'could not lock the screen' };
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

// ---------- close an app ----------

const NEVER_CLOSE = /^(nemo-desktop|desktop_window|cinnamon|plank|xfdesktop)$/i;

/**
 * Windows of an app (by window class, like screenshots). With `really`, asks each to close
 * (wmctrl -c = the normal close button, so apps still warn about unsaved work).
 * @param ownXid BMO's own window, never closed
 * -> { ok, kind: 'close', label, count } | { ok: false, error, notFound? }
 */
async function closeApp(name, { really = false, ownXid = 0 } = {}) {
  const q = norm(name).replace(/\b(the|my|app|application|window|windows|all|program|please)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q || /^(bmo|yourself|you)$/.test(q)) return { ok: false, error: 'BMO cannot close itself', self: true };
  const a = await findApp(q);
  let wins;
  try { wins = await listWindows(); } catch { return { ok: false, error: 'closing windows needs X11 (xprop)' }; }
  const keys = windowKeys(a);
  const mine = wins.filter((w) => w.xid !== ownXid && w.title !== 'BMO' && !w.cls.some((c) => NEVER_CLOSE.test(c))
    && w.cls.some((c) => keys.includes(c.toLowerCase())));
  if (!mine.length) return { ok: false, error: `no ${a ? a.name : name} window is open`, notFound: true };
  const label = a.name;
  if (!really) return { ok: true, kind: 'close', label, count: mine.length, titles: mine.map((w) => w.title).slice(0, 3) };
  for (const w of mine) await run('wmctrl', ['-i', '-c', `0x${w.xid.toString(16)}`]).catch(() => { });
  return { ok: true, kind: 'close', label, count: mine.length };
}

// ---------- system status ----------

const readFile = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

/** Battery, CPU, memory, disk, GPU and uptime, as numbers plus a one-line summary for BMO. */
async function status() {
  const out = { ok: true, kind: 'status' };
  // battery
  try {
    for (const d of fs.readdirSync('/sys/class/power_supply')) {
      const dir = path.join('/sys/class/power_supply', d);
      if (readFile(path.join(dir, 'type')) === 'Battery') {
        out.battery = { percent: Number(readFile(path.join(dir, 'capacity'))), state: readFile(path.join(dir, 'status')).toLowerCase() };
        break;
      }
    }
    const ac = fs.readdirSync('/sys/class/power_supply').find((d) => readFile(`/sys/class/power_supply/${d}/type`) === 'Mains');
    if (out.battery && ac) out.battery.pluggedIn = readFile(`/sys/class/power_supply/${ac}/online`) === '1';
  } catch { /* no power supply info */ }
  // CPU load + temperature
  const cores = os.cpus().length || 1;
  out.cpu = { load: Math.round((os.loadavg()[0] / cores) * 100), cores };
  try {
    const zones = fs.readdirSync('/sys/class/thermal').filter((z) => z.startsWith('thermal_zone'));
    const pkg = zones.find((z) => readFile(`/sys/class/thermal/${z}/type`) === 'x86_pkg_temp')
      || zones.find((z) => /cpu|acpitz/i.test(readFile(`/sys/class/thermal/${z}/type`)));
    if (pkg) out.cpu.temp = Math.round(Number(readFile(`/sys/class/thermal/${pkg}/temp`)) / 1000);
  } catch { /* no thermal info */ }
  // memory (MemAvailable counts reclaimable cache as free, like `free`)
  const total = os.totalmem();
  const avail = Number(readFile('/proc/meminfo').match(/MemAvailable:\s+(\d+)/)?.[1] || 0) * 1024 || os.freemem();
  out.memory = { usedGb: +((total - avail) / 2 ** 30).toFixed(1), totalGb: +(total / 2 ** 30).toFixed(1) };
  // disk
  try {
    const s = fs.statfsSync(HOME);
    out.disk = { freeGb: Math.round((s.bavail * s.bsize) / 2 ** 30), totalGb: Math.round((s.blocks * s.bsize) / 2 ** 30) };
  } catch { /* old Node */ }
  // NVIDIA GPU
  const gpu = await run('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], 3000).catch(() => '');
  const g = gpu.split('\n')[0]?.split(',').map((x) => Number(x.trim()));
  if (g?.length === 4 && g.every(Number.isFinite)) out.gpu = { temp: Math.round(g[0]), load: g[1], memUsedGb: +(g[2] / 1024).toFixed(1), memTotalGb: +(g[3] / 1024).toFixed(1) };
  out.uptimeH = +(os.uptime() / 3600).toFixed(1);

  const parts = [];
  if (out.battery) parts.push(`battery ${out.battery.percent}% (${out.battery.state}${out.battery.pluggedIn ? ', plugged in' : ', not plugged in'})`);
  parts.push(`CPU ${out.cpu.load}% busy${out.cpu.temp ? ` at ${out.cpu.temp}°C` : ''}`);
  parts.push(`memory ${out.memory.usedGb} of ${out.memory.totalGb} GB used`);
  if (out.disk) parts.push(`disk ${out.disk.freeGb} GB free of ${out.disk.totalGb} GB`);
  if (out.gpu) parts.push(`GPU ${out.gpu.load}% busy at ${out.gpu.temp}°C`);
  parts.push(`on for ${out.uptimeH < 1 ? `${Math.round(out.uptimeH * 60)} minutes` : `${out.uptimeH} hours`}`);
  out.summary = parts.join(', ');
  out.label = out.battery ? `battery ${out.battery.percent}%` : `CPU ${out.cpu.load}%`;
  return out;
}

// ---------- clipboard ----------

// Electron 45's clipboard API is async (W3C style): readText()/writeText()/has() return Promises.

/** -> { ok, kind: 'clipboard', text, image, label } */
async function clipboardRead() {
  const text = String(await clipboard.readText() || '').trim();
  const image = !text && (await clipboard.has('image/png').catch(() => false));
  return { ok: true, kind: 'clipboard', text: text.slice(0, 1500), cut: text.length > 1500, image, label: text ? `${text.length} characters` : image ? 'a picture' : 'empty' };
}

async function clipboardWrite(text) {
  text = String(text || '').slice(0, 5000);
  if (!text.trim()) return { ok: false, error: 'nothing to copy' };
  await clipboard.writeText(text);
  return { ok: true, kind: 'clipboard', label: text.length > 40 ? `${text.slice(0, 40)}...` : text };
}

module.exports = {
  open, search, note, screenshot, volume, lock, files, readNotes, closeApp, status, clipboardRead, clipboardWrite,
  createFile, createFolder, find, readText, writeFile, openFile, inHome, resolveDir, findApp, findFolder, findSite, BMO_DIR, CREATE_IN,
};
