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

const { money, crypto, currenciesIn } = require('./money');
const { news } = require('./news');
const { wikipedia } = require('./wikipedia');
const { readPage } = require('./pages');
const { searchWeb, warmUp, close } = require('./search');

const RECENT_RE = /\b(last night|yesterday|today|tonight|this morning|this week|this weekend|right now|latest|recent|recently|just now|currently)\b/i;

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
  // failed: a source broke (offline, blocked) and none answered; else simply nothing was found
  return { ok: false, error: lastErr ? lastErr.message : 'nothing found', query: q, ...(lastErr ? { failed: true } : {}) };
}

module.exports = { lookUp, currenciesIn, cleanQuery, readPage, warmUp, close };
