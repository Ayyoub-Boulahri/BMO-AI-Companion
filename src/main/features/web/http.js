// Fetching for the web answers: a 5-minute cache, a timeout, and HTML entities to plain text.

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

const unescape = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&nbsp;/g, ' ')
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

module.exports = { get, unescape, cache, UA, BROWSER_UA, CACHE_MS };
