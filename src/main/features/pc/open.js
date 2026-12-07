// "open X": a folder, a file, an app or a website, in that order. "google X": a search in the browser.
const { shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { BMO_DIR, norm, findFolder } = require('./common');
const { findApp, launch } = require('./apps');
const { resolveDir, openFile } = require('./files');

const SEARCH_URL = process.env.BMO_SEARCH_URL || 'https://www.google.com/search?q=';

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

module.exports = { open, search, findSite };
