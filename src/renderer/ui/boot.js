// Boot-up animation on BMO's screen: CRT switch-on, pixel "BMO" logo and a loading
// bar that fills while the brain, voice and settings are checked. Click to skip.

const SEGMENTS = 8;
const STEP_MS = 140; // one bar segment
const MAX_WAIT_MS = 6000; // finish the bar even if a check is still running

// 3x5 / 5x5 pixel glyphs: B, M, O with one-pixel gaps (13 x 5 grid).
const LOGO = [
  'XX..X...X.XXX',
  'X.X.XX.XX.X.X',
  'XX..X.X.X.X.X',
  'X.X.X...X.X.X',
  'XX..X...X.XXX',
];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{ el: HTMLElement, body: HTMLElement, sfx, ready: Promise<any>, messages?: string[] }} opts
 *   ready: resolves when the checks are done; messages: shown under the bar as it fills
 * @returns {Promise<void>} resolves once the face is visible
 */
export async function bootSequence({ el, body, sfx, ready, messages = [] }) {
  const logo = el.querySelector('#boot-logo');
  const bar = el.querySelector('#boot-bar');
  const msg = el.querySelector('#boot-msg');
  logo.innerHTML = LOGO.flatMap((row, y) => [...row].map((c, x) => (c === 'X' ? `<rect x="${x}" y="${y}" width="1.02" height="1.02"/>` : ''))).join('');
  bar.innerHTML = '<i></i>'.repeat(SEGMENTS);

  let skip = false;
  const onSkip = () => { skip = true; };
  el.addEventListener('click', onSkip);
  const fast = skip || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pause = (ms) => (skip || fast ? Promise.resolve() : wait(ms));

  let done = false;
  ready.finally(() => { done = true; });
  const deadline = Date.now() + MAX_WAIT_MS;

  await pause(200);
  el.classList.add('on'); // CRT line opens up
  sfx.play('power');
  await pause(450);
  el.classList.add('logo');
  body.classList.add('powered'); // the blue light turns on

  const segs = bar.querySelectorAll('i');
  for (let i = 0; i < SEGMENTS; i++) {
    // Keep the last segments for when the checks are done.
    while (i >= SEGMENTS - 2 && !done && !skip && Date.now() < deadline) await wait(50);
    if (messages.length) msg.textContent = messages[Math.min(messages.length - 1, Math.floor((i / SEGMENTS) * messages.length))];
    segs[i].classList.add('full');
    if (!skip) sfx.play('blip');
    await pause(STEP_MS);
  }
  msg.textContent = 'ready!';
  await pause(250);

  el.removeEventListener('click', onSkip);
  el.classList.add('done');
  await wait(fast ? 0 : 350);
  el.remove();
}
