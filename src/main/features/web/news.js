// News headlines: Google News RSS, or Bing News RSS when Google says "too many requests".
const { get, unescape } = require('./http');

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

module.exports = { news };
