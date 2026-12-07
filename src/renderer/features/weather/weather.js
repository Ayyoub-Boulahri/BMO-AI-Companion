// Weather: show_weather / set_location, the weather card, and the home weather for the prompt.
const CITY_KEY = 'bmo.city';
const WEATHER_REFRESH_MS = 15 * 60 * 1000;
const CARD_MS = 15000; // how long the weather card stays on screen
const $ = (id) => document.getElementById(id);

/** @param {{ sfx, bmoSays, ask, turn: () => number }} ctx */
export function createWeather({ sfx, bmoSays, ask, turn }) {
  let homeCity = readCity();
  let weatherNow = null; // latest weather at home, for the prompt
  let cardTimer = null;

  const wxLine = (w) => `${w.temp}°C (feels like ${w.feels}°C), ${w.desc}, wind ${w.wind} km/h, `
    + `today between ${w.low}°C and ${w.high}°C${w.rainChance != null ? `, ${w.rainChance}% chance of rain` : ''}`;

  async function refresh() {
    if (!homeCity) return;
    try { weatherNow = await window.bmo.weather.get(homeCity); } catch (err) { console.warn('[BMO] weather:', err.message); }
  }

  function showCard(w) {
    $('wx-icon').innerHTML = weatherIcon(w.icon, w.isDay);
    $('wx-temp').textContent = `${w.temp}°C`;
    $('wx-place').textContent = w.place;
    $('wx-desc').textContent = w.desc;
    const card = $('weather-card');
    card.hidden = false;
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => { card.hidden = true; }, CARD_MS);
  }

  async function show(place, t, finished) {
    const home = !place || sameCity(place, homeCity) || /^(here|home|my city)$/i.test(place);
    if (home && !homeCity) {
      await finished;
      if (t !== turn()) return;
      return bmoSays({ emotion: 'curious', text: 'BMO does not know where you live yet! Which city do you live in?' });
    }
    let w;
    try {
      w = await window.bmo.weather.get(home ? homeCity : place);
    } catch (err) {
      await finished;
      if (t !== turn()) return;
      sfx.play('error');
      return bmoSays(/not found/.test(err.message)
        ? { emotion: 'confused', text: `BMO cannot find ${place} on the map. Is that a real place or a secret land?` }
        : { emotion: 'sad', text: 'BMO cannot see the sky right now. The weather place is not answering.' });
    }
    if (t !== turn()) return;
    showCard(w);
    if (home) { weatherNow = w; return; } // the reply already used the home weather from the prompt
    // Another city: BMO only learns the weather now, so it comments in a second reply.
    await finished;
    if (t !== turn()) return;
    return ask({
      note: `BMO has just checked the weather in ${w.place}${w.country ? `, ${w.country}` : ''} and now knows it: ${wxLine(w)}. `
        + `Now tell your friend what BMO found out about ${w.place}, using these facts, in 1 or 2 sentences, `
        + 'with BMO\'s feelings about it. Do not say BMO does not know. Do not add an action tag.',
    });
  }

  /** Look the city up and make it home. -> weather there (throws if not found). */
  async function setHome(city) {
    const w = await window.bmo.weather.get(city);
    homeCity = w.country ? `${w.place}, ${w.country}` : w.place;
    try { localStorage.setItem(CITY_KEY, homeCity); } catch { /* storage blocked */ }
    weatherNow = w;
    return w;
  }

  async function setLocation(city, t, finished) {
    let w;
    try {
      w = await setHome(city);
    } catch (err) {
      await finished;
      if (t !== turn()) return;
      return bmoSays({ emotion: 'confused', text: `Hmm, BMO cannot find ${city} on the map. Can you say it another way?` });
    }
    if (t === turn()) showCard(w);
  }

  function context() {
    if (weatherNow) {
      return `Weather now where your friend lives (${weatherNow.place}): ${wxLine(weatherNow)}. `
        + 'When they ask about the weather there, answer with these facts and add [ACTION:show_weather].';
    }
    if (homeCity) return `Your friend lives in ${homeCity}. BMO does not know the weather there right now.`;
    return 'BMO does not know which city your friend lives in. If they ask about the weather, ask them which city they live in.';
  }

  // Tool calling (see actions.js runTool): the facts go back to the model, which answers once.
  const tools = {
    async show_weather({ city }) {
      const place = String(city || '').trim();
      const home = !place || sameCity(place, homeCity) || /^(here|home|my city)$/i.test(place);
      if (home && !homeCity) return { ok: false, error: 'BMO does not know which city the friend lives in: ask them' };
      let w;
      try {
        w = await window.bmo.weather.get(home ? homeCity : place);
      } catch (err) {
        return { ok: false, error: /not found/.test(err.message) ? `there is no place called ${place} on the map` : 'the weather service is not answering' };
      }
      showCard(w);
      if (home) weatherNow = w;
      return { ok: true, place: w.country ? `${w.place}, ${w.country}` : w.place, weather: wxLine(w) };
    },
    async set_location({ city }) {
      try {
        const w = await setHome(String(city || ''));
        showCard(w);
        return { ok: true, home: homeCity, weather: wxLine(w) };
      } catch {
        return { ok: false, error: `there is no place called ${city} on the map` };
      }
    },
  };

  refresh();
  setInterval(refresh, WEATHER_REFRESH_MS);
  if (!homeCity) {
    window.bmo.weather.defaultCity().then((c) => { if (c && !homeCity) { homeCity = c; refresh(); } });
  }

  return {
    show,
    setLocation,
    context,
    tools,
    /** Home city from the settings panel. -> weather there; throws if the city is not found. */
    async setHome(city) {
      const w = await setHome(city);
      showCard(w);
      return w;
    },
    get homeCity() { return homeCity; },
  };
}

function readCity() {
  try { return localStorage.getItem(CITY_KEY) || ''; } catch { return ''; }
}

function sameCity(a, b) {
  const n = (s) => (s || '').toLowerCase().split(',')[0].trim();
  return !!a && !!b && n(a) === n(b);
}

/** Small SVG weather icons (32x32). */
function weatherIcon(kind, isDay) {
  const sun = '<circle class="sun" cx="16" cy="16" r="6"/>'
    + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line class="ray" x1="16" y1="5" x2="16" y2="8" transform="rotate(${a} 16 16)"/>`).join('');
  const moon = '<path class="moon" d="M19 6a10 10 0 1 0 7 15a8 8 0 0 1 -7 -15z"/>';
  const sky = isDay ? sun : moon;
  const cloud = (y = 0) => `<path class="cloud" transform="translate(0 ${y})" d="M9 24h15a5 5 0 0 0 0 -10a7 7 0 0 0 -13 -1a5.5 5.5 0 0 0 -2 11z"/>`;
  switch (kind) {
    case 'sun': return sky;
    case 'partly': return `<g transform="translate(-5 -5) scale(.8)">${sky}</g>${cloud(3)}`;
    case 'cloud': return cloud(0);
    case 'rain': return `${cloud(-4)}<line class="drop" x1="11" y1="24" x2="9" y2="29"/><line class="drop" x1="17" y1="24" x2="15" y2="29"/><line class="drop" x1="23" y1="24" x2="21" y2="29"/>`;
    case 'snow': return `${cloud(-4)}<circle class="flake" cx="10" cy="26" r="2"/><circle class="flake" cx="17" cy="28" r="2"/><circle class="flake" cx="24" cy="26" r="2"/>`;
    case 'storm': return `${cloud(-4)}<path class="bolt" d="M17 19l-5 7h4l-2 5l7 -8h-4l2 -4z"/>`;
    case 'fog': return `${cloud(-6)}<line class="fog" x1="6" y1="24" x2="26" y2="24"/><line class="fog" x1="9" y1="28" x2="23" y2="28"/>`;
    default: return cloud(0);
  }
}
