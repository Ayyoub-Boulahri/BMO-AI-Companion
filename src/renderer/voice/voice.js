// BMO's voice: TTS playback with a loudness meter for the mouth.
// To start fast without pausing between phrases, the opening sentence(s) go to TTS as
// soon as they are complete (BMO starts talking while the LLM is still writing), then
// the rest follows in chunks of ~200-320 characters cut at sentence or line ends. edge-tts
// takes about as long as the speech itself (a 700-character answer: ~22 s in one call), so
// the chunks are synthesized in parallel and played in order. Clips are decoded as soon as
// they arrive, trimmed of edge-tts's leading/trailing silence and scheduled back to back.

const RETRY_MS = 60000; // after a TTS failure, fall back to silent mode for a while
const STORE_KEY = 'bmo.voice.enabled';
// A sentence ends with . ! ? or … (plus closing quotes/brackets) followed by whitespace.
const SENTENCE_RE = /^([\s\S]*?[.!?…]+["'”’)\]]*)\s+/;
// The first clip is at least this long, so the rest has time to be synthesized
// (~1.5-2.5s per edge-tts call) before the first clip ends.
const HEAD_MIN_CHARS = 30;
const CHUNK_MIN = 200; // the rest is cut into clips of CHUNK_MIN..CHUNK_MAX characters
const CHUNK_MAX = 320;

/**
 * Where to cut a clip from the start of `text`: after the last sentence or line end between
 * `min` and `max` characters (or the last space before `max`). -1 when there isn't enough text
 * yet; with `all` (the reply is complete), any remainder up to `max` is one clip.
 */
function cutAt(text, min, max, all = false) {
  if (text.length <= (all ? max : min)) return all && text.trim() ? text.length : -1;
  let cut = -1;
  for (const m of text.slice(0, max + 1).matchAll(/[.!?…]+["'”’)\]]*\s|\n/g)) {
    const end = m.index + m[0].length;
    if (end >= min) { cut = end; break; }
    cut = end;
  }
  if (cut >= min || (cut > 0 && text.length <= max)) return cut;
  if (text.length <= max) return all ? text.length : -1;
  const space = text.lastIndexOf(' ', max);
  return space > min / 2 ? space + 1 : max;
}
const SILENCE = 0.01; // amplitude under which edge-tts padding counts as silence
const EDGE_PAD_S = 0.03; // keep a little air around the trimmed speech

export class Voice {
  /**
   * @param {{ onLevel?: (rms: number) => void, onSpeaking?: (on: boolean) => void }} hooks
   */
  constructor({ onLevel, onSpeaking } = {}) {
    this.onLevel = onLevel;
    this.onSpeaking = onSpeaking;
    this.enabled = readEnabled();
    this.available = false;
    this.failedAt = 0;
    this.gen = 0; // bumped by stop(); stale async work checks it and bails
    this.queue = []; // Promise<Uint8Array|null> per sentence
    this.playing = false;
    this.speaking = false;
    this.waiters = [];
    this.source = null;
    this.ctx = null;
  }

  /** True when the next line should be spoken aloud. */
  get usable() {
    return this.enabled && this.available && Date.now() - this.failedAt > RETRY_MS;
  }

  async init() {
    try {
      const s = await window.bmo.tts.status();
      this.available = s.ok;
      this.voiceName = s.voice;
      if (!s.ok) console.warn('[BMO] voice unavailable:', s.error);
    } catch (err) {
      this.available = false;
      console.warn('[BMO] voice unavailable:', err.message);
    }
    return this.available;
  }

  setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem(STORE_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
    if (!on) this.stop();
  }

  /**
   * Start a new spoken line (stops anything currently being said).
   * @returns {{ push(text: string): void, finish(): void, started: Promise<boolean> }}
   *   `started` resolves true when audio begins, false if nothing could be played.
   */
  line() {
    this.stop();
    const gen = this.gen;
    let buf = '';
    let head = ''; // opening sentences collected for the first clip
    let headSent = false;
    let resolveStarted;
    const started = new Promise((r) => (resolveStarted = r));
    this.startedCb = resolveStarted;

    const enqueue = (s) => {
      s = s.trim();
      if (gen !== this.gen || !/[a-z0-9]/i.test(s)) return;
      const clip = window.bmo.tts.speak(s)
        .then((bytes) => this.#decode(bytes))
        .catch((err) => {
          console.warn('[BMO] TTS failed:', err.message);
          this.failedAt = Date.now();
          return null;
        });
      this.queue.push(clip);
      this.#pump(gen);
    };

    return {
      push: (text) => {
        buf += text;
        let m;
        while (!headSent && (m = buf.match(SENTENCE_RE))) {
          head += m[0];
          buf = buf.slice(m[0].length);
          if (head.trim().length >= HEAD_MIN_CHARS) {
            enqueue(head);
            headSent = true;
          }
        }
        // a long reply: send the next chunks while the LLM is still writing
        for (let cut; headSent && (cut = cutAt(buf, CHUNK_MIN, CHUNK_MAX)) > 0;) {
          enqueue(buf.slice(0, cut));
          buf = buf.slice(cut);
        }
      },
      finish: () => {
        if (!headSent) buf = head + buf; // short reply: say it all in one clip
        headSent = true;
        for (let cut; (cut = cutAt(buf, CHUNK_MIN, CHUNK_MAX, true)) > 0;) {
          enqueue(buf.slice(0, cut));
          buf = buf.slice(cut);
        }
        buf = head = '';
        if (gen === this.gen && !this.queue.length && !this.playing) this.#drained();
      },
      started,
    };
  }

  /** Resolves once everything queued has been said (or stop() was called). */
  idle() {
    if (!this.playing && !this.queue.length) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  stop() {
    this.gen++;
    this.queue = [];
    this.playing = false;
    try { this.source?.stop(); } catch { /* already stopped */ }
    this.source = null;
    this.#drained();
  }

  // ---- internals ----

  async #pump(gen) {
    if (this.playing) return;
    this.playing = true;
    while (gen === this.gen && this.queue.length) {
      const audio = await this.queue.shift();
      if (gen !== this.gen) return;
      if (audio) await this.#play(audio, gen);
    }
    if (gen === this.gen) {
      this.playing = false;
      this.#drained();
    }
  }

  /** MP3 bytes -> { buffer, start, duration } with the silent padding cut off. */
  async #decode(bytes) {
    this.ctx ||= new AudioContext();
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const buffer = await this.ctx.decodeAudioData(data);
    const ch = buffer.getChannelData(0);
    let a = 0;
    let b = ch.length - 1;
    while (a < b && Math.abs(ch[a]) < SILENCE) a++;
    while (b > a && Math.abs(ch[b]) < SILENCE) b--;
    const rate = buffer.sampleRate;
    const start = Math.max(0, a / rate - EDGE_PAD_S);
    const end = Math.min(buffer.duration, b / rate + EDGE_PAD_S);
    return { buffer, start, duration: Math.max(0, end - start) };
  }

  async #play({ buffer, start, duration }, gen) {
    try {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (gen !== this.gen) return;

      if (!this.analyser) {
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.connect(this.ctx.destination);
        this.samples = new Float32Array(this.analyser.fftSize);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.analyser);
      this.source = src;
      const ended = new Promise((r) => (src.onended = r));
      src.start(0, start, duration);
      this.#setSpeaking(true);
      this.startedCb?.(true);
      this.startedCb = null;
      this.#meter(src);
      await ended;
      if (this.source === src) this.source = null;
      this.onLevel?.(0);
    } catch (err) {
      console.warn('[BMO] could not play voice clip:', err.message);
    }
  }

  #meter(src) {
    const step = () => {
      if (this.source !== src) return;
      this.analyser.getFloatTimeDomainData(this.samples);
      let sum = 0;
      for (const v of this.samples) sum += v * v;
      this.onLevel?.(Math.sqrt(sum / this.samples.length));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  #setSpeaking(on) {
    if (on === this.speaking) return;
    this.speaking = on;
    this.onSpeaking?.(on);
  }

  #drained() {
    this.#setSpeaking(false);
    this.startedCb?.(false);
    this.startedCb = null;
    const w = this.waiters;
    this.waiters = [];
    w.forEach((r) => r());
  }
}

function readEnabled() {
  try { return localStorage.getItem(STORE_KEY) !== '0'; } catch { return true; }
}
