// music:find query  -> { source: 'local'|'deezer', title, artist, url } | null
// music:status      -> { dir, localCount }
// Audio reaches the page as bmo-media://local/<n> or bmo-media://deezer/<id> (see serveMedia).
const { net } = require('electron');
const { pathToFileURL } = require('url');
const music = require('./music');

function register({ ipcMain }) {
  ipcMain.handle('music:find', (_e, query) => music.find(String(query || '').slice(0, 120)));
  ipcMain.handle('music:status', () => music.status());
}

/** The bmo-media:// protocol. CORS headers let the page's WebAudio analyser read the samples (visualizer). */
async function serveMedia(request) {
  const target = music.resolve(request.url);
  if (!target) return new Response('not found', { status: 404 });
  const res = await net.fetch(target.file ? pathToFileURL(target.file).href : target.url, {
    headers: request.headers.get('range') ? { range: request.headers.get('range') } : {},
  });
  const headers = new Headers(res.headers);
  headers.set('access-control-allow-origin', '*');
  return new Response(res.body, { status: res.status, headers });
}

module.exports = { register, serveMedia };
