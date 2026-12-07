// Currency rates (open.er-api.com) and crypto prices (CoinGecko): free, no key.
const { get } = require('./http');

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

module.exports = { money, crypto, currenciesIn };
