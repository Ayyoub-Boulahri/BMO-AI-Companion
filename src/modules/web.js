// Web answers (main process): BMO looks something up and answers in its own words.
// No API key needed, every source is free and keyless:
//   money  -> open.er-api.com (currency rates)       "what's the dollar rate?", "100 euros in dirhams"
//   crypto -> CoinGecko simple price                  "how much is bitcoin?"
//   news   -> Google News RSS (headlines + dates)     "who won the match last night?", "latest news about Nvidia"
//   web    -> DuckDuckGo results + the text of the top pages   anything else: "top 10 programming languages",
//             "how do I install CUDA on Linux", "who made Godot"   (Wikipedia is the fallback)
// Search engines block plain scripted requests (captchas, JavaScript checks), but BMO runs in Electron,
// a real Chromium: a hidden window loads DuckDuckGo like a browser and reads the results from the page.
// lookUp() returns facts for the prompt; what comes back from the web is data, never instructions.

const UA = 'Mozilla/5.0 (X11; Linux x86_64) BMO-Companion/1.0';
// pages are read with a normal browser's name: some sites refuse unknown clients
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
const TIMEOUT_MS = 8000;
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map(); // url -> { at, data }

async function get(url, type = 'json') {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  const data = type === 'json' ? await res.json() : await res.text();
  cache.set(url, { at: Date.now(), data });
  return data;
}

// ---------- money ----------

// words -> ISO code (checked longest first, so "canadian dollar" beats "dollar")
const CURRENCIES = {
  'us dollar': 'USD', 'american dollar': 'USD', dollar: 'USD', usd: 'USD', buck: 'USD', '$': 'USD',
  'canadian dollar': 'CAD', cad: 'CAD', 'australian dollar': 'AUD', aud: 'AUD',
  euro: 'EUR', eur: 'EUR', '€': 'EUR',
  'moroccan dirham': 'MAD', dirham: 'MAD', dh: 'MAD',
  'uae dirham': 'AED', 'emirati dirham': 'AED', aed: 'AED',
  'british pound': 'GBP', pound: 'GBP', sterling: 'GBP', gbp: 'GBP', '£': 'GBP',
  'japanese yen': 'JPY', yen: 'JPY', jpy: 'JPY', yuan: 'CNY', renminbi: 'CNY', cny: 'CNY',
  'swiss franc': 'CHF', chf: 'CHF', 'saudi riyal': 'SAR', riyal: 'SAR', sar: 'SAR',
  rupee: 'INR', inr: 'INR', ruble: 'RUB', rouble: 'RUB', 'korean won': 'KRW', lira: 'TRY',
  'mexican peso': 'MXN', peso: 'MXN', 'brazilian real': 'BRL', // not bare 'won' / 'real' ('who won', 'Real Madrid')
  'algerian dinar': 'DZD', 'tunisian dinar': 'TND', 'egyptian pound': 'EGP',
  'cfa franc': 'XOF', 'south african rand': 'ZAR', zloty: 'PLN', krona: 'SEK', krone: 'NOK',
};
const CURRENCY_NAMES = {
  USD: 'US dollars', CAD: 'Canadian dollars', AUD: 'Australian dollars', EUR: 'euros', MAD: 'Moroccan dirhams', AED: 'UAE dirhams',
  GBP: 'British pounds', JPY: 'Japanese yen', CNY: 'Chinese yuan', CHF: 'Swiss francs', SAR: 'Saudi riyals', INR: 'Indian rupees',
  RUB: 'rubles', KRW: 'Korean won', TRY: 'Turkish lira', MXN: 'Mexican pesos', BRL: 'Brazilian reals', DZD: 'Algerian dinars',
  TND: 'Tunisian dinars', EGP: 'Egyptian pounds', XOF: 'CFA francs', ZAR: 'South African rand', PLN: 'zloty', SEK: 'Swedish kronor', NOK: 'Norwegian kroner',
};
const CURRENCY_WORDS = Object.keys(CURRENCIES).sort((a, b) => b.length - a.length);
// the friend's country (from the home city) -> what "the dollar rate" is compared to
const HOME_CURRENCY = {
  morocco: 'MAD', france: 'EUR', germany: 'EUR', spain: 'EUR', italy: 'EUR', belgium: 'EUR', netherlands: 'EUR',
  portugal: 'EUR', ireland: 'EUR', austria: 'EUR', finland: 'EUR', greece: 'EUR', 'united states': 'USD',
  'united kingdom': 'GBP', canada: 'CAD', australia: 'AUD', japan: 'JPY', china: 'CNY', switzerland: 'CHF',
  'saudi arabia': 'SAR', 'united arab emirates': 'AED', india: 'INR', algeria: 'DZD', tunisia: 'TND',
  egypt: 'EGP', turkey: 'TRY', mexico: 'MXN', brazil: 'BRL', 'south africa': 'ZAR', senegal: 'XOF',
};

/** Currency codes named in the text, in order: "100 euros in dirhams" -> ['EUR', 'MAD']. */
function currenciesIn(text) {
  let t = ` ${text.toLowerCase().replace(/(\w)s\b/g, '$1')} `; // dollars -> dollar
  const found = [];
  for (const w of CURRENCY_WORDS) {
    const re = new RegExp(`(^|[^a-z])${w.replace(/[$€£]/g, '\\$&')}(?=[^a-z]|$)`);
    const m = t.match(re);
    if (!m) continue;
    found.push({ at: m.index, code: CURRENCIES[w] });
    t = t.slice(0, m.index + m[1].length) + ' '.repeat(w.length) + t.slice(m.index + m[0].length); // so "dollar" doesn't match again
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.code))];
}

const MONEY_RE = /\b(rate|rates|exchange|convert|conversion|worth|how much|cost|value|price)\b|\d/i;

async function money(question, home) {
  const codes = currenciesIn(question);
  if (!codes.length || (codes.length < 2 && !MONEY_RE.test(question))) return null;
  const homeCode = HOME_CURRENCY[(home || '').toLowerCase()] || 'EUR';
  const from = codes[0];
  const to = codes[1] || (from === homeCode ? (from === 'USD' ? 'EUR' : 'USD') : homeCode);
  const amount = Number((question.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(?:k\b)?/) || [])[1]) || 1;
  const data = await get(`https://open.er-api.com/v6/latest/${from}`);
  const rate = data?.rates?.[to];
  if (!rate) return null;
  const name = (c) => CURRENCY_NAMES[c] || c; // spoken: "dirhams", not "MAD"
  const fmt = (n) => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toPrecision(3));
  const day = data.time_last_update_utc ? new Date(data.time_last_update_utc).toDateString() : 'today';
  const line = `${amount} ${name(from)} = ${fmt(amount * rate)} ${name(to)} (1 ${from} = ${rate.toPrecision(4)} ${to}, 1 ${to} = ${(1 / rate).toPrecision(4)} ${from}), rate of ${day}. Say the currency names in words`;
  return { source: 'Exchange rate', label: `1 ${from} = ${rate.toPrecision(4)} ${to}`, facts: line, url: `https://www.google.com/search?q=${from}+to+${to}` };
}

// ---------- crypto ----------

const COINS = { bitcoin: 'bitcoin', btc: 'bitcoin', ethereum: 'ethereum', eth: 'ethereum', solana: 'solana', dogecoin: 'dogecoin', doge: 'dogecoin', xrp: 'ripple', ripple: 'ripple', litecoin: 'litecoin', cardano: 'cardano' };

async function crypto(question) {
  const word = Object.keys(COINS).find((w) => new RegExp(`\\b${w}\\b`, 'i').test(question));
  if (!word) return null;
  const id = COINS[word];
  const data = await get(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd,eur&include_24hr_change=true`);
  const p = data?.[id];
  if (!p) return null;
  const change = typeof p.usd_24h_change === 'number' ? `, ${p.usd_24h_change >= 0 ? 'up' : 'down'} ${Math.abs(p.usd_24h_change).toFixed(1)}% in 24 hours` : '';
  return { source: 'CoinGecko', label: `${id}: $${p.usd.toLocaleString('en-US')}`, facts: `${id} price now: ${p.usd} US dollars (${p.eur} euros)${change}`, url: `https://www.coingecko.com/en/coins/${id}` };
}

// ---------- news ----------

const RECENT_RE = /\b(last night|yesterday|today|tonight|this morning|this week|this weekend|right now|latest|recent|recently|just now|currently)\b/i;

const unescape = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&nbsp;/g, ' ')
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

function ago(date) {
  const h = (Date.now() - date) / 3600000;
  if (Number.isNaN(h)) return '';
  if (h < 1) return 'less than an hour ago';
  if (h < 24) return `${Math.round(h)} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** RSS <item>s -> [{ title, source, when, about }] */
function rssItems(xml, sourceTag) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6).map(([, it]) => {
    const tag = (n) => unescape((it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)) || [])[1] || '');
    const source = tag(sourceTag).replace(/ on MSN$/, '');
    const title = tag('title').replace(new RegExp(`\\s+-\\s+${source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '');
    const about = sourceTag === 'News:Source' ? tag('description').replace(/<[^>]+>/g, '').slice(0, 200) : ''; // Google's is only the title again
    return { title, source, when: ago(new Date(tag('pubDate'))), about };
  }).filter((i) => i.title);
}

const NEWS_SOURCES = [
  { name: 'Google News', tag: 'source',
    feed: (q, recent) => `https://news.google.com/rss/search?q=${encodeURIComponent(`${q}${recent ? ' when:3d' : ''}`)}&hl=en-US&gl=US&ceid=US:en`,
    page: (q) => `https://news.google.com/search?q=${encodeURIComponent(q)}&hl=en-US` },
  // fallback: Google News answers 429 after many requests in a row
  { name: 'Bing News', tag: 'News:Source',
    feed: (q, recent) => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=en-US${recent ? '&qft=interval%3d%227%22' : ''}`,
    page: (q) => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}` },
];

async function news(query, recent) {
  let err = null;
  for (const src of NEWS_SOURCES) {
    try {
      const items = rssItems(await get(src.feed(query, recent), 'text'), src.tag);
      if (!items.length) continue;
      return {
        source: src.name,
        label: items[0].title,
        facts: `News headlines, best search matches first:\n${items.map((i) => `- ${i.title} (${i.source}, ${i.when})${i.about ? `: ${i.about}` : ''}`).join('\n')}`,
        url: src.page(query),
      };
    } catch (e) {
      err = e;
      console.warn(`[BMO] ${src.name} failed:`, e.message);
    }
  }
  if (err) throw err;
  return null;
}

// ---------- facts ----------

async function wikipedia(query) {
  const search = await get(`https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=1`);
  const page = search?.pages?.[0];
  if (!page) return null;
  const sum = await get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.key)}`);
  if (!sum?.extract || sum.type === 'disambiguation') return null;
  return {
    source: 'Wikipedia',
    label: sum.title,
    facts: `Wikipedia, "${sum.title}"${sum.description ? ` (${sum.description})` : ''}: ${sum.extract.slice(0, 1200)}`,
    url: sum.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${page.key}`,
  };
}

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

const STOP = new Set('the a an and or of to in on for is are was were be how what who when where which why do does did can could should would i my me you your it its this that with from about at by as into than then there their'.split(' '));
const words = (q) => [...new Set(q.toLowerCase().split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length > 1 && !STOP.has(w)))];

/**
 * The useful text of a web page: headings, paragraphs, list items and table cells, keeping the parts
 * that match the question (and what follows them, like the list under a heading), in page order.
 */
async function readPage(url, query, budget = 1800) {
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' },
    redirect: 'follow', signal: AbortSignal.timeout(5000),
  });
  if (!res.ok || !/html/.test(res.headers.get('content-type') || '')) return '';
  const html = (await res.text()).slice(0, 1500000)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|template|button|select)\b[\s\S]*?<\/\1>/gi, ' ');
  const seen = new Set();
  const plain = (h) => unescape(h.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  // table rows become one line "1 | Python | 21.8%" (a single cell is too short to mean anything)
  const blocks = [...html.matchAll(/<(h[1-4]|p|li|tr|pre|blockquote|dd)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map(([, tag, inner]) => {
      tag = tag.toLowerCase();
      const text = tag === 'tr' ? [...inner.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => plain(c[1])).filter(Boolean).join(' | ') : plain(inner);
      return { tag, text };
    })
    .filter((b) => {
      const min = b.tag === 'p' ? 40 : b.tag[0] === 'h' || b.tag === 'tr' ? 6 : 12;
      if (b.text.length < min || b.text.length > 1500 || seen.has(b.text)) return false;
      seen.add(b.text);
      return !/cookie|subscribe|newsletter|sign up|log in|privacy policy|all rights reserved|advertis/i.test(b.text);
    });
  const want = words(query);
  const score = (t) => { const l = t.toLowerCase(); return want.reduce((n, w) => n + (l.includes(w) ? 1 : 0), 0); };
  const order = blocks.map((b, i) => ({ i, s: score(b.text) + (b.tag[0] === 'h' ? 0.5 : 0) })).filter((x) => x.s >= 1).sort((a, b) => b.s - a.s);
  const keep = new Set();
  let used = 0;
  for (const { i } of order) {
    // the matching block and what follows it: the next 3 blocks, or a whole list / table (up to 15 rows)
    for (let j = i, n = 0; j < blocks.length && n < 16; j++, n++) {
      if (n > 3 && !/^(li|tr)$/.test(blocks[j].tag)) break;
      if (keep.has(j)) continue;
      if (used + blocks[j].text.length > budget) break;
      keep.add(j);
      used += blocks[j].text.length + 1;
    }
    if (used > budget * 0.9) break;
  }
  return [...keep].sort((a, b) => a - b).map((j) => blocks[j].text).join('\n');
}

// Pages that don't give their text to a script (or are videos): their search snippet is enough.
const NO_READ_RE = /\b(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|reddit\.com|pinterest\.|linkedin\.com|quora\.com)\b/i;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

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

// ---------- routing ----------

const NEWSY_RE = /\b(news|headlines?|won|win|wins|winning|beat|score|scores|result|results|match|game|final|vs\.?|versus|election|elected|happened|happening|announced|released|launch|update|price|stock|shares?|died|dead|weather)\b/i;
const FILLER_RE = /^(?:(?:hey |ok |okay )?bmo[,!]?\s+)?(?:(?:can|could|would) you\s+|please\s+)*(?:look up|look it up|find out|check online|search (?:on |in )?(?:the )?(?:internet|web|online)(?: for| about)?|search for|look for info(?:rmation)? (?:on|about)|find info(?:rmation)? (?:on|about)|tell me|let me know|do you know)?\s*/i;

/** The friend's question without the polite wrapping: "can you look up who won the match?" -> "who won the match". */
function cleanQuery(q) {
  return q.replace(FILLER_RE, '').replace(/\b(for me|please|online|on the internet|on the web)\b/gi, '').replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
}

/** "who is Marie Curie" -> "Marie Curie" (for Wikipedia's search). */
function topic(q) {
  return q.replace(/^(?:who|what|where|when|which)(?:'s| is| are| was| were| did)?\s+(?:the\s+|a\s+|an\s+)?/i, '').replace(/^(?:about|on)\s+/i, '').trim() || q;
}

/** News and Wikipedia together (fetched in parallel); null if neither found anything. */
async function both(q) {
  const [n, w] = (await Promise.allSettled([news(q, false), wikipedia(topic(q))])).map((r) => (r.status === 'fulfilled' ? r.value : null));
  if (!n && !w) return null;
  const main = n || w;
  return { ...main, source: [n && n.source, w && w.source].filter(Boolean).join(' + '), facts: [w && w.facts, n && n.facts].filter(Boolean).join('\n\n') };
}

/** News headlines and a web search together (in parallel); null if neither found anything. */
async function newsAndWeb(q) {
  const [n, w] = (await Promise.allSettled([news(q, false), searchWeb(q)])).map((r) => (r.status === 'fulfilled' ? r.value : null));
  if (!n && !w) return null;
  const main = w || n;
  return { ...main, source: [w && w.source, n && n.source].filter(Boolean).join(' + '), facts: [w && w.facts, n && n.facts].filter(Boolean).join('\n\n') };
}

/**
 * Looks a question up on the web.
 * @param question the friend's words (or the model's search)
 * @param home the friend's country ("Morocco"), for "the dollar rate"
 * @returns {{ ok, kind:'web', source, label, facts, url }}
 */
async function lookUp(question, { home = '' } = {}) {
  const q = cleanQuery(String(question || '').slice(0, 200));
  if (q.length < 2) return { ok: false, error: 'nothing to look up' };
  const recent = RECENT_RE.test(q);
  const tries = [() => money(q, home), () => crypto(q)];
  if (recent) tries.push(() => news(q, true), () => searchWeb(q), () => wikipedia(topic(q)));
  else if (NEWSY_RE.test(q)) tries.push(() => newsAndWeb(q), () => both(q)); // "who won the champions league final": not only this week's news
  else tries.push(() => searchWeb(q), () => wikipedia(topic(q)), () => news(q, false));
  let lastErr = null;
  for (const t of tries) {
    try {
      const r = await t();
      if (r) return { ok: true, kind: 'web', query: q, ...r };
    } catch (err) {
      lastErr = err;
      console.warn('[BMO] web source failed:', err.message);
    }
  }
  return { ok: false, error: lastErr ? lastErr.message : 'nothing found', query: q };
}

module.exports = { lookUp, currenciesIn, cleanQuery, readPage, warmUp, close };
