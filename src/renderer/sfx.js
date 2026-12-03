// 8-bit sound effects, synthesized with square/triangle oscillators (no audio files).

const STORE_KEY = 'bmo.sfx.enabled';
const VOLUME = 0.05;

// note name -> frequency, e.g. 'C5', 'G#4'
const NOTES = { C: -9, 'C#': -8, D: -7, 'D#': -6, E: -5, F: -4, 'F#': -3, G: -2, 'G#': -1, A: 0, 'A#': 1, B: 2 };
const hz = (n) => {
  const [, name, oct] = n.match(/^([A-G]#?)(\d)$/);
  return 440 * 2 ** ((NOTES[name] + (oct - 4) * 12) / 12);
};

// Each sound: [note or Hz (0 = rest), duration s, wave?, slide-to Hz?] played one after another.
const SOUNDS = {
  boot: [['C5', 0.08], ['E5', 0.08], ['G5', 0.08], ['C6', 0.18]],
  power: [[70, 0.3, 'square', 520]], // screen switching on
  blip: [['C6', 0.025]], // boot loading bar
  chop: [[1500, 0.08, 'square', 220], [0, 0.03], [130, 0.16, 'square', 40]], // whoosh... thud
  mirror: [['C6', 0.06, 'triangle'], ['E6', 0.06, 'triangle'], ['G6', 0.06, 'triangle'], ['C7', 0.16, 'triangle']],
  shutter: [[2200, 0.03, 'square', 900], [0, 0.04], [1600, 0.05, 'square', 500]],
  mystery: [['E4', 0.18, 'triangle'], ['G4', 0.18, 'triangle'], ['A#4', 0.18, 'triangle'], ['A4', 0.45, 'triangle']],
  poke: [[500, 0.06, 'square', 1100]],
  send: [['A5', 0.04], ['E6', 0.06]],
  reply: [['G5', 0.05, 'triangle'], ['C6', 0.08, 'triangle']],
  listenOn: [['C5', 0.05], ['G5', 0.08]],
  listenOff: [['G5', 0.05], ['C5', 0.08]],
  error: [['E4', 0.1], ['C4', 0.1], [110, 0.22, 'square', 70]],
  tick: [['A5', 0.05]],
  tickLast: [['A6', 0.12]],
  alarm: [['E6', 0.1], ['C6', 0.1], ['E6', 0.1], ['C6', 0.1], [0, 0.15], ['E6', 0.1], ['C6', 0.1], ['E6', 0.1], ['C6', 0.1]],
  // BMO's little song (for [ACTION:sing])
  song: [
    ['C5', 0.18], ['E5', 0.18], ['G5', 0.18], ['E5', 0.18], ['F5', 0.18], ['A5', 0.18], ['G5', 0.36],
    ['E5', 0.18], ['G5', 0.18], ['C6', 0.36], ['B5', 0.18], ['A5', 0.18], ['G5', 0.36],
    ['F5', 0.18], ['E5', 0.18], ['D5', 0.18], ['G5', 0.18], ['E5', 0.18], ['D5', 0.18], ['C5', 0.54],
    [0, 0.1], ['G5', 0.09], ['C6', 0.3],
  ],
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

  /**
   * @param {keyof SOUNDS} name
   * @returns {number} the sound's length in ms (0 if not played)
   */
  play(name) {
    const seq = SOUNDS[name];
    if (!this.enabled || !seq) return 0;
    try {
      this.ctx ||= new AudioContext();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      let t = this.ctx.currentTime + 0.01;
      for (const [note, dur, wave = 'square', slide] of seq) {
        if (!note) { t += dur; continue; } // rest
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
      return 0;
    }
    return seq.reduce((ms, [, d]) => ms + d * 1000, 0);
  }
}

function readEnabled() {
  try { return localStorage.getItem(STORE_KEY) !== '0'; } catch { return true; }
}
