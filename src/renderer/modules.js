// BMO's modules (Phase 4): music, weather, timer/alarm, singing.
// app.js routes the LLM's [ACTION:name:arg] tags here and adds context() to the prompt.
import { Player } from './player.js';
import { Timer, clock, parseSeconds } from './timer.js';

const CITY_KEY = 'bmo.city';
const WEATHER_REFRESH_MS = 15 * 60 * 1000;
const CARD_MS = 15000; // how long the weather card stays on screen
const RING_MAX_MS = 60000;
const BARS = 8;

const $ = (id) => document.getElementById(id);

/**
 * @param {{ face, sfx, bmoSays: (line: {emotion, text}) => Promise<void>,
 *           ask: (opts: {note: string}) => Promise<void>, turn: () => number }} deps
 */
export function createModules({ face, sfx, bmoSays, ask, turn }) {
  const screen = $('screen');
  let homeCity = readCity();
  let weatherNow = null; // latest weather at home, for the prompt
  let cardTimer = null;
  let ringing = null; // { stop() } while an alarm rings

  // ---------- music ----------

  const barsEl = $('bars');
  for (let i = 0; i < BARS; i++) barsEl.appendChild(document.createElement('i'));
  const levels = new Float32Array(BARS);
  let barsRaf = 0;

  const player = new Player({
    onChange: (track) => {
      $('player').hidden = !track;
      screen.classList.toggle('dancing', !!track);
      screen.classList.toggle('has-player', !!track);
      cancelAnimationFrame(barsRaf);
      if (!track) return;
      $('track-name').textContent = `${track.title}${track.artist ? ` · ${track.artist}` : ''}${track.source === 'deezer' ? ' (preview)' : ''}`;
      const draw = () => {
        player.bars(levels);
        barsEl.childNodes.forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.08, levels[i]).toFixed(3)})`; });
        barsRaf = requestAnimationFrame(draw);
      };
      draw();
    },
  });
  $('music-stop').addEventListener('click', (e) => { e.stopPropagation(); player.stop(); });

  async function playMusic(query, t, finished) {
    let track = null;
    let failed = false;
    try {
      track = await window.bmo.music.find(query || 'any');
    } catch (err) {
      console.warn('[BMO] music search failed:', err.message);
      failed = true;
    }
    await finished; // let BMO finish talking first
    if (t !== turn()) return;
    if (!track) {
      sfx.play('error');
      return bmoSays(failed
        ? { emotion: 'sad', text: 'Oh no, BMO cannot reach the music place right now. Is the internet sleeping?' }
        : { emotion: 'confused', text: `BMO looked everywhere but could not find ${query}. Can you try another song?` });
    }
    if (!(await player.play(track))) {
      sfx.play('error');
      return bmoSays({ emotion: 'confused', text: 'Hmm, BMO speakers made a funny noise. That song will not play.' });
    }
    face.setEmotion('happy');
  }

  // ---------- weather ----------

  const wxLine = (w) => `${w.temp}°C (feels like ${w.feels}°C), ${w.desc}, wind ${w.wind} km/h, `
    + `today between ${w.low}°C and ${w.high}°C${w.rainChance != null ? `, ${w.rainChance}% chance of rain` : ''}`;

  async function refreshWeather() {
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

  async function showWeather(place, t, finished) {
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

  // ---------- timer / alarm ----------

  const chip = $('timer-chip');
  const countdown = $('countdown');
  let lastShown = null;

  const timer = new Timer({
    onTick: (left, tm) => {
      chip.hidden = false;
      chip.textContent = tm.kind === 'alarm' ? `alarm ${tm.label}` : clock(left);
      const s = Math.ceil(left / 1000);
      if (s <= 5 && s > 0) {
        if (lastShown !== s) {
          lastShown = s;
          countdown.hidden = false;
          countdown.textContent = String(s);
          countdown.classList.remove('pop');
          void countdown.offsetWidth; // restart the animation
          countdown.classList.add('pop');
          sfx.play(s === 1 ? 'tickLast' : 'tick');
          if (s === 5) face.setEmotion('excited');
        }
      } else {
        countdown.hidden = true;
        lastShown = null;
      }
    },
    onRing: (tm) => {
      chip.hidden = true;
      countdown.hidden = true;
      lastShown = null;
      ring(tm.kind === 'alarm'
        ? { emotion: 'excited', text: `Ding ding ding! It is ${tm.label}! Wake up, wake up, friend!` }
        : { emotion: 'excited', text: `Ding ding ding! Time is up! BMO counted ${tm.label} for you!` });
    },
    onClear: () => {
      chip.hidden = true;
      countdown.hidden = true;
      lastShown = null;
    },
  });

  function ring(line) {
    stopRinging();
    window.bmo.app?.show(); // BMO may be hiding in the tray
    player.stop();
    face.setEmotion('dramatic');
    const started = Date.now();
    let loop = null;
    const jingle = () => { if (Date.now() - started > RING_MAX_MS) return stopRinging(); sfx.play('alarm'); };
    ringing = { stop: () => clearInterval(loop) };
    jingle();
    loop = setInterval(jingle, 3000);
    // Dismiss on any click or key press (after a moment, so the current one doesn't count).
    setTimeout(() => {
      if (!ringing) return;
      const dismiss = () => stopRinging();
      window.addEventListener('pointerdown', dismiss, { once: true, capture: true });
      window.addEventListener('keydown', dismiss, { once: true, capture: true });
      const prev = ringing.stop;
      ringing.stop = () => {
        prev();
        window.removeEventListener('pointerdown', dismiss, { capture: true });
        window.removeEventListener('keydown', dismiss, { capture: true });
      };
    }, 500);
    setTimeout(() => bmoSays(line), 1300);
  }

  function stopRinging() {
    ringing?.stop();
    ringing = null;
  }

  async function setTimer(arg, t, finished) {
    const secs = parseSeconds(arg);
    if (!secs || secs > 24 * 3600) {
      await finished;
      if (t !== turn()) return;
      return bmoSays({ emotion: 'confused', text: 'BMO did not understand how long the timer should be. Can you say it again?' });
    }
    timer.startTimer(secs);
  }

  async function setAlarm(arg, t, finished) {
    if (timer.startAlarm(arg)) return;
    await finished;
    if (t !== turn()) return;
    bmoSays({ emotion: 'confused', text: 'BMO did not understand what time the alarm should ring.' });
  }

  // ---------- sing ----------

  async function sing(t, finished) {
    await finished;
    if (t !== turn()) return;
    player.stop();
    face.setEmotion('love');
    screen.classList.add('dancing');
    const ms = sfx.play('song') || 4500;
    setTimeout(() => { if (!player.playing) screen.classList.remove('dancing'); }, ms);
  }

  // ---------- public ----------

  refreshWeather();
  setInterval(refreshWeather, WEATHER_REFRESH_MS);
  if (!homeCity) {
    window.bmo.weather.defaultCity().then((c) => { if (c && !homeCity) { homeCity = c; refreshWeather(); } });
  }

  return {
    player,
    timer,

    /**
     * Run an action from BMO's reply.
     * @param {{name: string, arg: string}} action
     * @param {number} t the turn the reply belongs to (stale results are dropped)
     * @param {Promise<void>} finished resolves when BMO has finished saying the reply
     */
    run({ name, arg }, t, finished) {
      console.info('[BMO] action', name, arg);
      switch (name) {
        case 'play_music': return playMusic(arg, t, finished);
        case 'stop_music': return player.stop();
        case 'show_weather': return showWeather(arg, t, finished);
        case 'set_location': return arg && setLocation(arg, t, finished);
        case 'set_timer': return setTimer(arg, t, finished);
        case 'set_alarm': return setAlarm(arg, t, finished);
        case 'stop_timer': stopRinging(); return timer.clear();
        case 'sing': return sing(t, finished);
        default: return undefined;
      }
    },

    /** Facts about right now, for the system prompt. */
    context() {
      const c = [];
      if (weatherNow) {
        c.push(`Weather now where your friend lives (${weatherNow.place}): ${wxLine(weatherNow)}. `
          + 'When they ask about the weather there, answer with these facts and add [ACTION:show_weather].');
      } else if (homeCity) {
        c.push(`Your friend lives in ${homeCity}. BMO does not know the weather there right now.`);
      } else {
        c.push('BMO does not know which city your friend lives in. If they ask about the weather, ask them which city they live in.');
      }
      const tr = player.track;
      c.push(tr ? `Music playing now: "${tr.title}"${tr.artist ? ` by ${tr.artist}` : ''}.` : 'No music is playing.');
      if (timer.active) c.push(timer.describe());
      return c;
    },

    /** True while something is going on that an idle comment should not interrupt. */
    busy: () => player.playing || !!ringing || (timer.active && timer.msLeft < 10000),

    stopRinging,

    /** Home city from the settings panel. -> weather there; throws if the city is not found. */
    setHome: async (city) => {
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

