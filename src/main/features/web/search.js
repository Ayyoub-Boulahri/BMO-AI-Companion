// Web search: DuckDuckGo in a hidden Electron window (search engines block scripted requests,
// but this is a real Chromium), then the text of the top pages.
const { cache, CACHE_MS } = require('./http');
const { readPage, NO_READ_RE, hostOf } = require('./pages');

// ---------- web search ----------

let searchWin = null;
let searchQueue = Promise.resolve(); // one search at a time in the hidden window
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function searchWindow() {
  if (searchWin && !searchWin.isDestroyed()) return searchWin;
  const { BrowserWindow } = require('electron');
  searchWin = new BrowserWindow({
    show: false, width: 1100, height: 900,
    webPreferences: { partition: 'persist:bmo-search', offscreen: true, images: false, sandbox: true },
  });
  const wc = searchWin.webContents;
  wc.setUserAgent(wc.getUserAgent().replace(/\s(Electron|bmo-companion)\/\S+/gi, '')); // look like plain Chrome
  wc.setAudioMuted(true);
  wc.setFrameRate(1);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  return searchWin;
}

// Reads the result list once the page shows the results for this query (not the previous one).
const resultsJs = (query) => `(() => {
  if (new URLSearchParams(location.search).get('q') !== ${JSON.stringify(query)}) return null;
  return [...document.querySelectorAll('article[data-testid=result]')].slice(0, 8).map((a) => ({
    title: a.querySelector('h2')?.innerText || '',
    url: a.querySelector('a[data-testid=result-title-a]')?.href || '',
    snippet: (a.querySelector('[data-result=snippet]')?.innerText || '').replace(/\\s+/g, ' '),
  }));
})()`;

/** DuckDuckGo results for a query: [{ title, url, snippet }] (cached 5 min). */
async function ddg(query) {
  const key = `ddg:${query}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const run = async () => {
    const wc = searchWindow().webContents;
    wc.loadURL(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&kl=us-en`).catch(() => {}); // results arrive by JavaScript after the load
    const until = Date.now() + 10000;
    while (Date.now() < until) {
      await sleep(250);
      const r = await wc.executeJavaScript(resultsJs(query)).catch(() => null);
      if (r?.length) return r.filter((x) => x.title && /^https?:/.test(x.url));
    }
    throw new Error('DuckDuckGo did not answer');
  };
  const p = searchQueue.then(run, run);
  searchQueue = p.catch(() => {});
  const data = await p;
  cache.set(key, { at: Date.now(), data });
  return data;
}

/** DuckDuckGo results + the text of the top 3 readable pages. */
async function searchWeb(q) {
  const results = await ddg(q);
  if (!results.length) return null;
  const pages = results.filter((r) => !NO_READ_RE.test(r.url)).slice(0, 3);
  const texts = await Promise.all(pages.map((r) => readPage(r.url, q).catch(() => '')));
  const list = results.slice(0, 6).map((r, i) => `${i + 1}. ${r.title} (${hostOf(r.url)}): ${r.snippet.slice(0, 300)}`).join('\n');
  const read = pages.map((r, i) => (texts[i] ? `From ${hostOf(r.url)} ("${r.title}"):\n${texts[i]}` : '')).filter(Boolean).join('\n\n');
  return {
    source: 'Web search',
    label: results[0].title,
    facts: `Web search results for "${q}":\n${list}${read ? `\n\nText from the top pages:\n${read}` : ''}`,
    url: `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  };
}

/** Loads DuckDuckGo once in the background so the first real search is faster. */
function warmUp() {
  try { searchWindow().webContents.loadURL('https://duckduckgo.com/').catch(() => {}); } catch { /* not ready */ }
}

/** Called when BMO's window closes: the hidden window must not keep the app alive. */
function close() {
  if (searchWin && !searchWin.isDestroyed()) searchWin.destroy();
  searchWin = null;
}

module.exports = { searchWeb, warmUp, close };
