// Music player: plays a track (bmo-media:// URL) and exposes frequency bars for the visualizer.

const VOLUME = 0.6;
const DUCKED = 0.15; // while BMO talks or listens

export class Player {
  /** @param {{ onChange?: (track: object|null) => void }} hooks */
  constructor({ onChange } = {}) {
    this.onChange = onChange;
    this.track = null;
    this.ducked = false;
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous'; // lets the analyser read the samples
    this.audio.addEventListener('ended', () => this.stop());
    this.audio.addEventListener('error', () => {
      if (this.track) console.warn('[BMO] could not play', this.track.url, this.audio.error?.message);
      this.stop();
    });
  }

  get playing() { return !!this.track; }

  /** Starts a track; resolves true once audio is actually playing. */
  async play(track) {
    this.#ensureGraph();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.track = track;
    this.audio.src = track.url;
    this.#setGain(true);
    try {
      await this.audio.play();
    } catch (err) {
      console.warn('[BMO] music play failed:', err.message);
      this.stop();
      return false;
    }
    if (this.track !== track) return false;
    this.onChange?.(track);
    return true;
  }

  stop() {
    const was = this.track;
    this.track = null;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    if (was) this.onChange?.(null);
  }

  /** Lower the music while BMO speaks / listens. */
  duck(on) {
    this.ducked = on;
    if (this.gain) this.#setGain();
  }

  /** Fills `out` (length n) with 0..1 band levels. */
  bars(out) {
    if (!this.analyser || !this.track) return out.fill(0);
    this.analyser.getByteFrequencyData(this.freq);
    // Log-ish bands over the useful part of the spectrum.
    const n = out.length;
    const max = this.freq.length * 0.7;
    for (let i = 0; i < n; i++) {
      const a = Math.floor(max * (i / n) ** 1.8);
      const b = Math.max(a + 1, Math.floor(max * ((i + 1) / n) ** 1.8));
      let sum = 0;
      for (let j = a; j < b; j++) sum += this.freq[j];
      out[i] = sum / (b - a) / 255;
    }
    return out;
  }

  #ensureGraph() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaElementSource(this.audio);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.75;
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.gain = this.ctx.createGain();
    src.connect(this.analyser).connect(this.gain).connect(this.ctx.destination);
  }

  #setGain(instant = false) {
    const v = this.ducked ? DUCKED : VOLUME;
    const g = this.gain.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    if (instant) g.setValueAtTime(v, this.ctx.currentTime);
    else g.setTargetAtTime(v, this.ctx.currentTime, 0.15);
  }
}
