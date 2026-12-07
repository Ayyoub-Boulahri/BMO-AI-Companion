// Facts from Wikipedia: search + the page summary.
const { get } = require('./http');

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

module.exports = { wikipedia };
