// 8-bit sound effects, synthesized with square/triangle oscillators (no audio files).

const STORE_KEY = 'bmo.sfx.enabled';
const VOLUME = 0.05;

// note name -> frequency, e.g. 'C5', 'G#4'
const NOTES = { C: -9, 'C#': -8, D: -7, 'D#': -6, E: -5, F: -4, 'F#': -3, G: -2, 'G#': -1, A: 0, 'A#': 1, B: 2 };
const hz = (n) => {
  const [, name, oct] = n.match(/^([A-G]#?)(\d)$/);
  return 440 * 2 ** ((NOTES[name] + (oct - 4) * 12) / 12);
};

// Each sound: [note or Hz, duration s, wave?, slide-to Hz?] played one after another.
const SOUNDS = {
  boot: [['C5', 0.08], ['E5', 0.08], ['G5', 0.08], ['C6', 0.18]],
  poke: [[500, 0.06, 'square', 1100]],
  send: [['A5', 0.04], ['E6', 0.06]],
  reply: [['G5', 0.05, 'triangle'], ['C6', 0.08, 'triangle']],
  listenOn: [['C5', 0.05], ['G5', 0.08]],
  listenOff: [['G5', 0.05], ['C5', 0.08]],
  error: [['E4', 0.1], ['C4', 0.1], [110, 0.22, 'square', 70]],
};

export class Sfx {
  constructor() {
    this.enabled = readEnabled();
    this.ctx = null;
  }

  setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem(STORE_KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
  }

  /** @param {keyof SOUNDS} name */
  play(name) {
    const seq = SOUNDS[name];
    if (!this.enabled || !seq) return;
    try {
      this.ctx ||= new AudioContext();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      let t = this.ctx.currentTime + 0.01;
      for (const [note, dur, wave = 'square', slide] of seq) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(typeof note === 'number' ? note : hz(note), t);
        if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
        // short attack/release so notes don't click
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(VOLUME, t + 0.005);
        gain.gain.setValueAtTime(VOLUME, t + dur - 0.01);
        gain.gain.linearRampToValueAtTime(0, t + dur);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.01);
        t += dur;
      }
    } catch (err) {
      console.warn('[BMO] sound effect failed:', err.message);
    }
  }
}

function readEnabled() {
  try { return localStorage.getItem(STORE_KEY) !== '0'; } catch { return true; }
}
