// Weather (runs in MAIN): Open-Meteo geocoding + forecast. Free, no API key.
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const CACHE_MS = 10 * 60 * 1000;

const places = new Map(); // lowercased name -> place
const forecasts = new Map(); // "lat,lon" -> { at, data }

// WMO weather codes -> [description, icon]
const CODES = {
  0: ['clear sky', 'sun'], 1: ['mostly clear', 'sun'], 2: ['partly cloudy', 'partly'], 3: ['cloudy', 'cloud'],
  45: ['foggy', 'fog'], 48: ['foggy', 'fog'],
  51: ['light drizzle', 'rain'], 53: ['drizzle', 'rain'], 55: ['heavy drizzle', 'rain'],
  56: ['freezing drizzle', 'rain'], 57: ['freezing drizzle', 'rain'],
  61: ['light rain', 'rain'], 63: ['rain', 'rain'], 65: ['heavy rain', 'rain'],
  66: ['freezing rain', 'rain'], 67: ['freezing rain', 'rain'],
  71: ['light snow', 'snow'], 73: ['snow', 'snow'], 75: ['heavy snow', 'snow'], 77: ['snow grains', 'snow'],
  80: ['rain showers', 'rain'], 81: ['rain showers', 'rain'], 82: ['violent rain showers', 'rain'],
  85: ['snow showers', 'snow'], 86: ['heavy snow showers', 'snow'],
  95: ['thunderstorm', 'storm'], 96: ['thunderstorm with hail', 'storm'], 99: ['thunderstorm with hail', 'storm'],
};

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** City name -> { name, country, lat, lon } (throws 'place not found'). */
async function geocode(name) {
  const key = name.trim().toLowerCase();
  if (places.has(key)) return places.get(key);
  // "Paris, France" -> search "Paris" and prefer a result in France.
  const [city, hint] = name.split(',').map((s) => s.trim());
  const q = new URLSearchParams({ name: city, count: '10', language: 'en', format: 'json' });
  const { results = [] } = await getJson(`${GEO}?${q}`);
  if (!results.length) throw new Error(`place not found: ${name}`);
  const h = hint?.toLowerCase();
  const r = (h && results.find((x) => [x.country, x.country_code, x.admin1].some((v) => v?.toLowerCase() === h))) || results[0];
  const place = { name: r.name, country: r.country || '', lat: r.latitude, lon: r.longitude };
  places.set(key, place);
  return place;
}

/** -> { place, country, temp, feels, desc, icon, isDay, wind, high, low, rainChance } */
async function get(name) {
  name = (name || process.env.BMO_CITY || '').trim();
  if (!name) throw new Error('no city set');
  const place = await geocode(name);
  const key = `${place.lat},${place.lon}`;
  const hit = forecasts.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

  const q = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'auto', forecast_days: '1',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  const f = await getJson(`${FORECAST}?${q}`);
  const [desc, icon] = CODES[f.current.weather_code] || ['unknown weather', 'cloud'];
  const data = {
    place: place.name,
    country: place.country,
    temp: Math.round(f.current.temperature_2m),
    feels: Math.round(f.current.apparent_temperature),
    desc,
    icon,
    isDay: !!f.current.is_day,
    wind: Math.round(f.current.wind_speed_10m),
    high: Math.round(f.daily.temperature_2m_max[0]),
    low: Math.round(f.daily.temperature_2m_min[0]),
    rainChance: f.daily.precipitation_probability_max?.[0] ?? null,
  };
  forecasts.set(key, { at: Date.now(), data });
  return data;
}

module.exports = { get, defaultCity: () => process.env.BMO_CITY || '' };
