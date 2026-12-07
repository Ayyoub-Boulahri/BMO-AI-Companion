// Easter eggs: "BMO chop!", "Who is Football?" and detective mode.
// They are checked before the LLM: a match plays a scripted moment instead.

// Whisper may spell BMO as "Beemo" or "B.M.O."
const BMO = String.raw`(?:bmo|beemo|bimo|b\.?\s?m\.?\s?o\.?)`;
const CHOP_RE = new RegExp(String.raw`\b${BMO}[\s,!.-]*chop\b|\bkarate chop\b|\bdo (?:a|the|your) chop\b`, 'i');
const FOOTBALL_RE = /\bwho(?:'s| is| was)\s+football\b|\btell me about football\b|\bwhere(?:'s| is)\s+football\b/i;
const DETECTIVE_ON_RE = /\b(detective mode|be (?:a |my )?detective|play (?:the )?detective|detective bmo)\b/i;
const DETECTIVE_OFF_RE = /\b(?:stop|exit|end|quit|leave|turn off|no more)\b.*\bdetective\b|\bcase closed\b/i;

const DETECTIVE_MAX_MS = 10 * 60 * 1000;
const DETECTIVE_MAX_TURNS = 12; // friend messages before BMO takes the hat off

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CHOP_LINES = [
  { emotion: 'proud', text: 'BMO CHOP! Hi-yah! Nobody can stop the mighty BMO!' },
  { emotion: 'proud', text: 'Hi-yah! BMO chop! That was a perfect ten out of ten chop!' },
  { emotion: 'excited', text: 'BMO CHOP! BMO is a karate master! Bow to BMO, little desk.' },
];
const FOOTBALL_LINES = [
  { emotion: 'love', text: 'Football is BMO\'s best friend who lives in the mirror! She looks just like BMO and always waves back. Hi, Football!' },
  { emotion: 'love', text: 'Football is BMO\'s reflection friend! BMO talks to Football in the bathroom mirror every day. She is very polite.' },
  { emotion: 'dramatic', text: 'Football? She lives in the mirror world! One time BMO and Football switched places. It was very confusing for everybody!' },
];

/**
 * @param {{ face, sfx, bmoSays, ask, body: HTMLElement, screen: HTMLElement }} deps
 */
export function createEggs({ face, sfx, bmoSays, ask, body, screen }) {
  let detective = null; // { since, turns } while detective mode is on

  function stopDetective() {
    detective = null;
    face.setCostume(null);
  }

  async function chop() {
    face.setEmotion('fierce');
    sfx.play('chop');
    body.classList.remove('chopping');
    void body.offsetWidth; // restart the animation
    body.classList.add('chopping');
    await wait(380); // the hand comes down
    const fx = screen.querySelector('#chop');
    fx.hidden = false;
    await wait(700);
    fx.hidden = true;
    body.classList.remove('chopping');
    return bmoSays(pick(CHOP_LINES));
  }

  async function football() {
    sfx.play('mirror');
    face.setEmotion('curious');
    screen.classList.add('mirror');
    await wait(600);
    await bmoSays(pick(FOOTBALL_LINES));
    screen.classList.remove('mirror');
  }

  function startDetective() {
    detective = { since: Date.now(), turns: 0 };
    face.setCostume('detective');
    sfx.play('mystery');
    return bmoSays({ emotion: 'dramatic', text: 'Detective BMO is on the case! Every mystery has a clue. Tell BMO, what is the mystery?' });
  }

  return {
    /**
     * Handle a friend's message if it's an easter egg.
     * @returns {boolean} true when the egg answered it (no LLM call needed)
     */
    handle(text) {
      if (detective) {
        detective.turns++;
        if (DETECTIVE_OFF_RE.test(text)) {
          stopDetective();
          bmoSays({ emotion: 'proud', text: 'Case closed! Detective BMO takes off the hat. That was a good mystery, friend.' });
          return true;
        }
      }
      if (CHOP_RE.test(text)) { chop(); return true; }
      if (FOOTBALL_RE.test(text)) { football(); return true; }
      if (DETECTIVE_ON_RE.test(text) && !DETECTIVE_OFF_RE.test(text)) {
        if (!detective) { startDetective(); return true; }
      }
      // Detective mode wears off after a while; the reply goes to the LLM as usual.
      if (detective && (Date.now() - detective.since > DETECTIVE_MAX_MS || detective.turns > DETECTIVE_MAX_TURNS)) {
        stopDetective();
      }
      return false;
    },

    /** Extra facts for the system prompt while a mode is on. */
    context() {
      if (!detective) return [];
      return ['BMO is playing DETECTIVE MODE and wears a detective hat: BMO talks like a dramatic old movie detective '
        + '("Detective BMO"), treats what your friend says as clues and mysteries, and gets suspicious in a funny way. '
        + 'Real questions still get correct answers.'];
    },

    get detective() { return !!detective; },
    stopDetective,
  };
}
