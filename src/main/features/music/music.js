// Music (runs in MAIN): finds a song in the local music folder, else a Deezer 30s preview.
// Audio reaches the renderer through the bmo-media:// protocol (see features/music/ipc.js), so the
// renderer never needs file paths or cross-origin URLs.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = process.env.BMO_MUSIC_DIR || path.join(os.homedir(), 'Music');
const EXTS = new Set(['.mp3', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.wav', '.webm']);
const MAX_FILES = 5000;
const MAX_DEPTH = 6;
const RESCAN_MS = 5 * 60 * 1000;
const DEEZER = 'https://api.deezer.com';

// Words that describe the request rather than the music.
const FILLER = new Set(('a an the some any song songs music track tracks play me please something stuff '
  + 'kind of by from for to tune tunes bit little nice good').split(' '));

let index = { at: 0, files: [] }; // files: [{ file, rel, words }]
const deezerPreviews = new Map(); // deezer track id -> preview url

function scan() {
  if (Date.now() - index.at < RESCAN_MS) return index.files;
  const files = [];
  const walk = (dir, depth) => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (EXTS.has(path.extname(e.name).toLowerCase())) {
        const rel = path.relative(DIR, full);
        files.push({ file: full, rel, words: rel.toLowerCase() });
        if (files.length >= MAX_FILES) return;
      }
    }
  };
  walk(DIR, 0);
  index = { at: Date.now(), files };
  return files;
}

function tokens(query) {
  return (query || '').toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((w) => w && !FILLER.has(w));
}

function localTrack(i) {
  const { file, rel } = index.files[i];
  const base = path.basename(file, path.extname(file)).replace(/^\d+[\s.\-_]+/, ''); // "01 - Song" -> "Song"
  const [a, t] = base.includes(' - ') ? base.split(' - ', 2) : [path.dirname(rel) !== '.' ? path.basename(path.dirname(rel)) : '', base];
  return { source: 'local', title: (t || base).trim(), artist: (a || '').trim(), url: `bmo-media://local/${i}` };
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** Best local match: every query word must appear in the path. */
function findLocal(words) {
  const files = scan();
  if (!files.length) return null;
  if (!words.length) return localTrack(Math.floor(Math.random() * files.length));
  const hits = [];
  files.forEach((f, i) => { if (words.every((w) => f.words.includes(w))) hits.push(i); });
  return hits.length ? localTrack(pick(hits)) : null;
}

// Genre / mood words: these are searched as playlists, not as song titles.
const STYLES = new Set(('jazz rock pop classical classic lofi lo-fi hip hop rap metal chill chillout relaxing relax calm '
  + 'happy sad dance electronic electro country blues reggae kpop k-pop jpop anime piano edm house techno funk soul '
  + 'rnb disco ambient sleep sleepy study focus workout party christmas 8-bit 8bit chiptune video game games gaming '
  + 'latin folk indie punk oldies 70s 80s 90s 2000s acoustic guitar instrumental romantic love summer energetic '
  + 'upbeat cheerful mellow lullaby kids cartoon arabic french spanish').split(' '));

async function deezer(pathAndQuery) {
  const res = await fetch(`${DEEZER}${pathAndQuery}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Deezer HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Deezer: ${body.error.message || 'error'}`);
  return body.data || body.tracks?.data || [];
}

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const playable = (list) => list.filter((t) => t.preview && t.readable !== false);

async function deezerCandidates(words) {
  const q = words.join(' ');
  const enc = encodeURIComponent(q);
  if (!q) return { list: playable(await deezer('/chart/0/tracks?limit=50')) };

  // 1. Only genre/mood words ("jazz", "happy", "lofi study"): tracks from the top matching
  //    playlist. ("daft punk" is not: "daft" isn't a style word.)
  if (words.every((w) => STYLES.has(w))) {
    const lists = (await deezer(`/search/playlist?q=${enc}&limit=5`)).filter((p) => p.nb_tracks >= 10);
    for (const pl of lists.slice(0, 2)) {
      const tracks = playable(await deezer(`/playlist/${pl.id}/tracks?limit=100`));
      if (tracks.length) return { list: tracks };
    }
  }
  // 2. A well-known artist, by exact name ("Daft Punk"): one of their top songs.
  const artists = await deezer(`/search/artist?q=${enc}&limit=5`);
  const artist = artists.filter((x) => norm(x.name) === norm(q)).sort((x, y) => y.nb_fan - x.nb_fan)[0];
  if (artist && artist.nb_fan >= 50000) {
    const top = playable(await deezer(`/artist/${artist.id}/top?limit=20`));
    if (top.length) return { list: top };
  }
  // 3. Anything else ("bohemian rhapsody", "get lucky daft punk"): the most popular of the
  //    top results, which is the original rather than a cover.
  const tracks = playable(await deezer(`/search?q=${enc}&limit=10`));
  const best = tracks.sort((x, y) => (y.rank || 0) - (x.rank || 0))[0];
  return { list: best ? [best] : [] };
}

async function findDeezer(_query, words) {
  const { list } = await deezerCandidates(words);
  if (!list.length) return null;
  const t = pick(list);
  deezerPreviews.set(String(t.id), t.preview);
  return {
    source: 'deezer',
    title: t.title_short || t.title,
    artist: t.artist?.name || '',
    url: `bmo-media://deezer/${t.id}`,
  };
}

/** -> track { source, title, artist, url } or null when nothing matches. */
async function find(query) {
  const words = tokens(query);
  const local = findLocal(words);
  if (local) return local;
  return findDeezer(query, words);
}

/** Resolve a bmo-media:// URL to what to fetch: a file path or an https URL. */
function resolve(url) {
  const u = new URL(url);
  const id = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (u.host === 'local') {
    const f = index.files[Number(id)];
    return f ? { file: f.file } : null;
  }
  if (u.host === 'deezer') {
    const p = deezerPreviews.get(id);
    return p ? { url: p } : null;
  }
  return null;
}

function status() {
  return { dir: DIR, localCount: scan().length };
}

module.exports = { find, resolve, status };
