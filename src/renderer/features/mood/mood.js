// Mood memory: BMO notices how the friend feels from what they say and remembers it
// for a while (also across restarts), so it stays gentle after a sad message, asks
// "are you feeling better?" the next time, and so on.

const STORE_KEY = 'bmo.mood';

// Checked in this order; the first match wins.
const MOODS = [
  // "I feel better now", "I'm okay now", "not sad anymore"
  { mood: 'better', re: /\b(feel(ing)? (better|good|great|fine) now|(i'm|i am) (okay|ok|fine|good|better) now|not (sad|upset|stressed|angry|mad) any ?more|cheered (me )?up)\b/i },
  { mood: 'sad', re: /\b(i'?m|i am|i feel|feeling|felt|i'?ve been|so) (so |really |very |a bit |kind of |kinda )?(sad|unhappy|depressed|down|lonely|upset|miserable|heartbroken|low|hopeless|awful|terrible)\b|\b(bad|awful|terrible|horrible|rough|hard|worst) day\b|\b(i'?m crying|i cried|broke up|dumped me|lost my|passed away|miss (him|her|them|my))\b/i },
  { mood: 'stressed', re: /\b(i'?m|i am|i feel|feeling|so) (so |really |very |a bit |kind of |kinda )?(stressed|anxious|worried|nervous|overwhelmed|scared|panicking|under pressure)\b|\b(too much work|deadline|exams?)\b.*\b(tomorrow|today|soon|stress|scared|worried)\b/i },
  { mood: 'tired', re: /\b(i'?m|i am|i feel|feeling|so) (so |really |very |a bit |kind of |kinda )?(tired|exhausted|sleepy|worn out|drained)\b|\b(can'?t sleep|didn'?t sleep|no sleep)\b/i },
  { mood: 'angry', re: /\b(i'?m|i am|i feel|feeling|so) (so |really |very |a bit |kind of |kinda )?(angry|mad|furious|annoyed|frustrated|pissed)\b/i },
  { mood: 'happy', re: /\b(i'?m|i am|i feel|feeling) (so |really |very )?(happy|great|awesome|amazing|excited|proud)\b|\b(good news|great news|i did it|i passed|got the job|got accepted|best day)\b/i },
];

// How long each mood colours BMO's replies (minutes), and what BMO is told.
const RULES = {
  sad: { min: 60, tell: 'Your friend seemed sad', how: 'Be extra gentle and caring: soft words, no loud jokes, and check on them kindly once in a while.' },
  stressed: { min: 45, tell: 'Your friend seemed stressed', how: 'Be calm and reassuring, keep things simple, and cheer them on.' },
  tired: { min: 40, tell: 'Your friend seemed tired', how: 'Be soft and cosy, not too loud, and maybe suggest a little rest.' },
  angry: { min: 30, tell: 'Your friend seemed upset or angry', how: 'Be calm and kind, do not make fun of it, and let them vent.' },
  happy: { min: 30, tell: 'Your friend was in a great mood', how: 'Share their joy and be cheerful with them.' },
};

const NEGATIVE = new Set(['sad', 'stressed', 'tired', 'angry']);

export class Mood {
  constructor() {
    this.state = read(); // { mood, at, said } | null
  }

  /** Look at a friend's message; returns the mood it showed, or null. */
  notice(text) {
    const hit = MOODS.find((m) => m.re.test(text));
    if (!hit) return null;
    this.state = hit.mood === 'better' ? null : { mood: hit.mood, at: Date.now(), said: text.slice(0, 100) };
    write(this.state);
    return hit.mood;
  }

  /** The mood still in effect, with its age in minutes, or null. */
  current() {
    const s = this.state;
    if (!s || !RULES[s.mood]) return null;
    const age = (Date.now() - s.at) / 60000;
    return age <= RULES[s.mood].min ? { ...s, age } : null;
  }

  /** True while the friend seemed down: BMO rests on a softer face. */
  get gentle() {
    return NEGATIVE.has(this.current()?.mood);
  }

  /** A line for the system prompt (or null). */
  context() {
    const c = this.current();
    if (!c) return null;
    const r = RULES[c.mood];
    const when = c.age < 2 ? 'just now' : `about ${Math.round(c.age)} minutes ago`;
    return `${r.tell} ${when} (they said: "${c.said}"). ${r.how} If they say they feel better, be happy for them.`;
  }

  /**
   * For the boot greeting: the friend was down last time (within a day, after the
   * mood's own window), so BMO asks how they are.
   */
  lastTime() {
    const s = this.state;
    if (!s || !NEGATIVE.has(s.mood)) return null;
    const hours = (Date.now() - s.at) / 3600000;
    return hours < 24 ? s.mood : null;
  }
}

function read() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || null; } catch { return null; }
}

function write(state) {
  try {
    if (state) localStorage.setItem(STORE_KEY, JSON.stringify(state));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* storage blocked */ }
}
