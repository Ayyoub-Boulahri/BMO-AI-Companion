// The useful text of a web page (headings, paragraphs, lists, table rows) that matches the question.
const { unescape, BROWSER_UA } = require('./http');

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

module.exports = { readPage, words, NO_READ_RE, hostOf };
