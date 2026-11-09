// Push-to-talk recorder: mono 16 kHz float32 PCM (what Whisper expects).
// The microphone is only open between start() and stop().

const RATE = 16000;

export class Mic {
  /** @param {{ onLevel?: (rms: number) => void }} hooks */
  constructor({ onLevel } = {}) {
    this.onLevel = onLevel;
    this.recording = false;
  }

  /** Opens the mic and starts recording. Throws if there is no mic or no permission. */
  async start() {
    if (this.recording) return;
    this.recording = true;
    this.chunks = [];
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      // Chromium resamples the mic to the context's rate.
      this.ctx = new AudioContext({ sampleRate: RATE });
      await this.ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
      if (!this.recording) return this.#close(); // released before the mic was ready
      this.src = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'bmo-recorder');
      this.node.port.onmessage = ({ data }) => {
        this.chunks.push(data);
        let sum = 0;
        for (const v of data) sum += v * v;
        this.onLevel?.(Math.sqrt(sum / data.length));
      };
      this.src.connect(this.node);
    } catch (err) {
      this.recording = false;
      this.#close();
      throw err;
    }
  }

  /** Stops recording. @returns {Float32Array} the samples (16 kHz mono) */
  stop() {
    this.recording = false;
    this.#close();
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const pcm = new Float32Array(total);
    let at = 0;
    for (const c of this.chunks) { pcm.set(c, at); at += c.length; }
    this.chunks = [];
    this.onLevel?.(0);
    return pcm;
  }

  static seconds(pcm) { return pcm.length / RATE; }

  /** Loudest short window, to tell "said something" from silence. */
  static peakRms(pcm) {
    let peak = 0;
    for (let i = 0; i < pcm.length; i += 1600) {
      let sum = 0;
      const end = Math.min(pcm.length, i + 1600);
      for (let j = i; j < end; j++) sum += pcm[j] * pcm[j];
      peak = Math.max(peak, Math.sqrt(sum / (end - i)));
    }
    return peak;
  }

  #close() {
    this.src?.disconnect();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop()); // turns the OS mic indicator off
    this.ctx?.close().catch(() => {});
    this.src = this.node = this.stream = this.ctx = null;
  }
}
