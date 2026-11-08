// BMO's voice: sentence-by-sentence TTS playback with a loudness meter for the mouth.
// Each sentence is sent to TTS as soon as it is complete, so BMO starts talking
// while the LLM is still writing; clips play back in order.

const RETRY_MS = 60000; // after a TTS failure, fall back to silent mode for a while
const STORE_KEY = 'bmo.voice.enabled';
// A sentence ends with . ! ? or … (plus closing quotes/brackets) followed by whitespace.
const SENTENCE_RE = /^([\s\S]*?[.!?…]+["'”’)\]]*)\s+/;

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
    let resolveStarted;
    const started = new Promise((r) => (resolveStarted = r));
    this.startedCb = resolveStarted;

    const enqueue = (s) => {
      s = s.trim();
      if (gen !== this.gen || !/[a-z0-9]/i.test(s)) return;
      const clip = window.bmo.tts.speak(s).catch((err) => {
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
        while ((m = buf.match(SENTENCE_RE))) {
          enqueue(m[1]);
          buf = buf.slice(m[0].length);
        }
      },
      finish: () => {
        enqueue(buf);
        buf = '';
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
      const bytes = await this.queue.shift();
      if (gen !== this.gen) return;
      if (bytes) await this.#play(bytes, gen);
    }
    if (gen === this.gen) {
      this.playing = false;
      this.#drained();
    }
  }

  async #play(bytes, gen) {
    try {
      this.ctx ||= new AudioContext();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const audio = await this.ctx.decodeAudioData(data);
      if (gen !== this.gen) return;

      if (!this.analyser) {
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.connect(this.ctx.destination);
        this.samples = new Float32Array(this.analyser.fftSize);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = audio;
      src.connect(this.analyser);
      this.source = src;
      const ended = new Promise((r) => (src.onended = r));
      src.start();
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
