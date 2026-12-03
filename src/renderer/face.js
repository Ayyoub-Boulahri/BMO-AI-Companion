// BMO face animation engine.
//
// Eyes, mouth and brows are SVG paths that always share the same command
// structure, so any shape can be tweened into any other by interpolating
// the numbers. Extras (blush, tears, zzz...) are toggled with CSS classes.

const K = 0.5523; // cubic-bezier circle constant
const MORPH_MS = 200;
const TALK_MS = 150;
const MOUTH_QUIET = 0.02; // voice RMS below this: mouth closed
const MOUTH_LOUD = 0.09;  // above this: wide open

// ---------- shape builders (all return [[cmd, ...nums], ...]) ----------

// 4-anchor blob: top/right/bottom/left points; offsets are relative to (cx, cy).
function eyePath(cx, cy, { rx, top, side, bottom }) {
  const sT = side + (top - side) * K;
  const sB = side + (bottom - side) * K;
  return [
    ['M', cx, cy + top],
    ['C', cx + K * rx, cy + top, cx + rx, cy + sT, cx + rx, cy + side],
    ['C', cx + rx, cy + sB, cx + K * rx, cy + bottom, cx, cy + bottom],
    ['C', cx - K * rx, cy + bottom, cx - rx, cy + sB, cx - rx, cy + side],
    ['C', cx - rx, cy + sT, cx - K * rx, cy + top, cx, cy + top],
    ['Z'],
  ];
}

// Closed shape made of an upper and a lower cubic between two endpoints.
// t1/t2 = upper control y offsets, b1/b2 = lower control y offsets.
function mouthPath({ cx = 150, cy = 140, w, lift = 0, t1, t2 = t1, b1, b2 = b1, s = 0.6 }) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y = cy + lift;
  const ca = cx - (w / 2) * s, cb = cx + (w / 2) * s;
  return [
    ['M', x0, y],
    ['C', ca, cy + t1, cb, cy + t2, x1, y],
    ['C', cb, cy + b2, ca, cy + b1, x0, y],
    ['Z'],
  ];
}

// Brow: quadratic curve. side = -1 (left eye) or 1 (right eye).
function browPath(cx, cy, side, { inner = 0, outer = 0, arch = -3, w = 26 } = {}) {
  const outerX = cx + side * (w / 2);
  const innerX = cx - side * (w / 2);
  return [
    ['M', outerX, cy + outer],
    ['Q', cx, cy + (inner + outer) / 2 + arch, innerX, cy + inner],
  ];
}

const toD = (segs) => segs.map(([c, ...n]) => c + n.map((v) => v.toFixed(2)).join(' ')).join(' ');
const lerpSegs = (a, b, t) => a.map((seg, i) => seg.map((v, j) => (j === 0 ? v : v + (b[i][j] - v) * t)));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const rand = (min, max) => min + Math.random() * (max - min);

// ---------- face layout & presets ----------

const EYE_Y = 88, LX = 98, RX = 202, BROW_Y = 62;

const dot = (r, dy = 0) => ({ rx: r, top: -r + dy, side: dy, bottom: r + dy });
const EYES = {
  dot: dot(10),
  small: dot(7),
  sad: dot(9, 4),
  big: dot(14),
  huge: dot(17),
  arc: { rx: 14, top: -12, side: 5, bottom: -2 },        // ^ ^ happy arcs
  closed: { rx: 13, top: -1.5, side: 0, bottom: 1.5 },   // blink / line
  lid: { rx: 13, top: 0, side: 0, bottom: 8 },           // half-closed (sleepy)
  squint: { rx: 11, top: -3, side: 0, bottom: 4 },
};
const BLINKABLE = new Set(['dot', 'small', 'sad', 'big', 'huge', 'squint']);

const MOUTHS = {
  neutral: { w: 38, t1: 0, b1: 0 },
  smile: { w: 58, t1: 13, b1: 17 },
  grin: { w: 84, t1: -2, b1: 36, s: 0.8 },
  open: { w: 64, t1: -4, b1: 42, s: 0.7 },
  talkA: { w: 46, t1: -6, b1: 28, s: 0.8 },
  talkB: { w: 36, t1: -2, b1: 16, s: 0.8 },
  frown: { w: 48, lift: 9, t1: -11, b1: -7 },
  o: { w: 16, t1: -11, b1: 11, s: 1 },
  bigO: { w: 30, t1: -21, b1: 21, s: 1 },
  wavy: { w: 56, t1: -10, t2: 10, b1: -6, b2: 14 },
  thinking: { cx: 162, w: 26, lift: -2, t1: 2, b1: 4 },
};

const BROWS = {
  sadL: { inner: -9, outer: 2 }, sadR: { inner: -9, outer: 2 },
  up: { inner: -6, outer: -6, arch: -5 },
  high: { inner: -12, outer: -10, arch: -6 },
  worry: { inner: -8, outer: -1, arch: -2 },
  flat: { inner: 2, outer: 0, arch: -1 },
  angry: { inner: 7, outer: -5, arch: -1 },
};

// eyes: [left, right], brows: [left, right] (null = hidden), gaze: [dx, dy]
export const EMOTIONS = {
  neutral: { eyes: ['dot', 'dot'], mouth: 'neutral' },
  happy: { eyes: ['dot', 'dot'], mouth: 'smile', extras: ['blush'] },
  excited: { eyes: ['big', 'big'], mouth: 'open', extras: ['blush', 'sparkles'], body: 'bounce' },
  confused: { eyes: ['dot', 'squint'], mouth: 'wavy', brows: ['flat', 'up'], extras: ['question'], gaze: [-6, -4] },
  sad: { eyes: ['sad', 'sad'], mouth: 'frown', brows: ['sadL', 'sadR'], extras: ['tear'], gaze: [0, 5] },
  sleepy: { eyes: ['lid', 'lid'], mouth: 'o', extras: ['zzz'], body: 'sway' },
  proud: { eyes: ['arc', 'arc'], mouth: 'grin', extras: ['blush', 'shine'], body: 'puff' },
  scared: { eyes: ['small', 'small'], mouth: 'wavy', brows: ['worry', 'worry'], extras: ['sweat'], body: 'shake' },
  love: { eyes: ['arc', 'arc'], mouth: 'smile', extras: ['blush', 'hearts'], body: 'bounce-soft' },
  curious: { eyes: ['dot', 'big'], mouth: 'o', brows: [null, 'up'], gaze: [8, -6] },
  dramatic: { eyes: ['huge', 'huge'], mouth: 'bigO', brows: ['high', 'high'], extras: ['exclaim'], body: 'shake' },
  // not an LLM emotion: shown while waiting for the model's first token
  thinking: { eyes: ['dot', 'dot'], mouth: 'thinking', brows: [null, 'up'], gaze: [10, -9] },
  // not an LLM emotion: BMO chop!
  fierce: { eyes: ['squint', 'squint'], mouth: 'grin', brows: ['angry', 'angry'], extras: ['exclaim'] },
};
export const EMOTION_NAMES = Object.keys(EMOTIONS);

const ALL_EXTRAS = ['blush', 'sparkles', 'question', 'tear', 'zzz', 'shine', 'sweat', 'hearts', 'exclaim'];
const ALL_BODY = ['bounce', 'bounce-soft', 'sway', 'puff', 'shake'];

// ---------- engine ----------

export class Face {
  /**
   * @param {SVGSVGElement} svg  the face <svg> (see index.html for required ids)
   * @param {HTMLElement} body   element that receives body-animation classes
   */
  constructor(svg, body) {
    this.svg = svg;
    this.body = body;
    this.el = {
      eyeL: svg.querySelector('#eye-l'),
      eyeR: svg.querySelector('#eye-r'),
      browL: svg.querySelector('#brow-l'),
      browR: svg.querySelector('#brow-r'),
      mouth: svg.querySelector('#mouth'),
      gaze: svg.querySelector('#gaze'),
      blink: svg.querySelector('#blink'),
    };
    this.emotion = 'neutral';
    this.talking = false;
    this.cur = this.#targetFor('neutral');
    this.#render(this.cur);
    this.#tween = null;
    this.timers = [];
  }

  #tween;

  #targetFor(name, mouthOverride) {
    const e = EMOTIONS[name];
    const [bl, br] = e.brows || [null, null];
    return {
      eyeL: eyePath(LX, EYE_Y, EYES[e.eyes[0]]),
      eyeR: eyePath(RX, EYE_Y, EYES[e.eyes[1]]),
      browL: browPath(LX, BROW_Y, -1, BROWS[bl] || BROWS.flat),
      browR: browPath(RX, BROW_Y, 1, BROWS[br] || BROWS.flat),
      mouth: mouthPath(MOUTHS[mouthOverride || e.mouth]),
    };
  }

  #render(shapes) {
    for (const k of Object.keys(shapes)) this.el[k].setAttribute('d', toD(shapes[k]));
  }

  #morph(target, ms = MORPH_MS) {
    cancelAnimationFrame(this.#tween);
    const from = this.cur;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      const k = ease(t);
      const next = {};
      for (const key of Object.keys(target)) next[key] = lerpSegs(from[key], target[key], k);
      this.cur = next;
      this.#render(next);
      if (t < 1) this.#tween = requestAnimationFrame(step);
    };
    this.#tween = requestAnimationFrame(step);
  }

  /** Switch to an emotion (unknown names fall back to neutral). */
  setEmotion(name) {
    if (!EMOTIONS[name]) name = 'neutral';
    this.emotion = name;
    const e = EMOTIONS[name];

    this.mouthShape = null;
    this.#morph(this.#targetFor(name, this.talking ? 'talkA' : null));

    const [bl, br] = e.brows || [null, null];
    this.el.browL.classList.toggle('on', !!bl);
    this.el.browR.classList.toggle('on', !!br);

    const extras = new Set(e.extras || []);
    for (const x of ALL_EXTRAS) {
      this.svg.querySelector(`#x-${x}`)?.classList.toggle('on', extras.has(x));
    }

    for (const b of ALL_BODY) this.body.classList.remove(`body-${b}`);
    if (e.body) this.body.classList.add(`body-${e.body}`);
    this.body.dataset.emotion = name;

    this.setGaze(...(e.gaze || [0, 0]));
  }

  /**
   * Put on a costume that stays across emotion changes (<g id="costume-NAME">), or null to take it off.
   */
  setCostume(name) {
    this.costume = name || null;
    this.svg.querySelectorAll('.costume').forEach((g) => g.classList.toggle('on', g.id === `costume-${name}`));
  }

  setGaze(dx, dy) {
    this.el.gaze.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  /**
   * Drive the mouth from voice loudness (RMS of the audio, ~0..0.3).
   * Marks BMO as talking; call talk(false) when the voice stops.
   */
  mouthLevel(rms) {
    clearInterval(this.talkTimer);
    this.talking = true;
    const shape = rms < MOUTH_QUIET ? EMOTIONS[this.emotion].mouth : rms < MOUTH_LOUD ? 'talkB' : 'talkA';
    if (shape === this.mouthShape) return;
    this.mouthShape = shape;
    this.#morph(this.#targetFor(this.emotion, shape), 70);
  }

  /** Start/stop the talking mouth (toggles open/closed every ~150ms). */
  talk(on) {
    this.mouthShape = null;
    if (on === this.talking) return;
    this.talking = on;
    clearInterval(this.talkTimer);
    if (!on) {
      this.#morph(this.#targetFor(this.emotion), 120);
      return;
    }
    let open = false;
    const tick = () => {
      open = !open;
      const shape = open ? (Math.random() < 0.6 ? 'talkA' : 'talkB') : EMOTIONS[this.emotion].mouth;
      this.#morph(this.#targetFor(this.emotion, shape), 90);
    };
    tick();
    this.talkTimer = setInterval(tick, TALK_MS);
  }

  blink() {
    const eyes = EMOTIONS[this.emotion].eyes;
    if (!eyes.every((e) => BLINKABLE.has(e))) return;
    this.el.blink.classList.add('closed');
    setTimeout(() => this.el.blink.classList.remove('closed'), 120);
  }

  // ---- idle behaviour: random blinks + looking around ----

  start() {
    this.setEmotion(this.emotion);
    this.#scheduleBlink();
    this.#scheduleLook();
  }

  stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.talk(false);
  }

  #later(fn, ms) {
    const id = setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id);
      fn();
    }, ms);
    this.timers.push(id);
  }

  #scheduleBlink() {
    this.#later(() => {
      this.blink();
      if (Math.random() < 0.2) this.#later(() => this.blink(), 250); // double blink
      this.#scheduleBlink();
    }, rand(3000, 6000));
  }

  #scheduleLook() {
    this.#later(() => {
      if (!this.talking && !EMOTIONS[this.emotion].gaze) {
        const dx = Math.random() < 0.5 ? -12 : 12;
        this.setGaze(dx, rand(-4, 4));
        this.#later(() => {
          const g = EMOTIONS[this.emotion].gaze || [0, 0];
          this.setGaze(...g);
        }, rand(1200, 2200));
      }
      this.#scheduleLook();
    }, rand(10000, 20000));
  }
}
