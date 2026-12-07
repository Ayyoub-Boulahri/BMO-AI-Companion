// Open windows (X11): find an app's window (for screenshots), close an app's windows (after the friend says yes).
const { desktopCapturer } = require('electron');
const { run, norm } = require('./common');
const { findApp, windowKeys } = require('./apps');

// "screenshot of my screen" = the whole screen, not a window called "screen".
const WHOLE_SCREEN_RE = /^(|screen|whole screen|full screen|entire screen|desktop|everything|all|my screen|the screen|computer|pc)$/;

/** Open windows, topmost first: [{ xid, cls: ['org.gnome.Terminal', 'Gnome-terminal'], title, hidden }] (X11 only). */
async function listWindows() {
  const stack = await run('xprop', ['-root', '_NET_CLIENT_LIST_STACKING']);
  const ids = (stack.match(/0x[0-9a-f]+/gi) || []).reverse();
  const wins = await Promise.all(ids.map(async (id) => {
    const out = await run('xprop', ['-id', id, 'WM_CLASS', '_NET_WM_NAME', '_NET_WM_STATE']).catch(() => '');
    const cls = [...(out.match(/WM_CLASS[^=]*=(.*)/)?.[1] || '').matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    const title = out.match(/_NET_WM_NAME[^=]*= "(.*)"/)?.[1] || '';
    return { xid: parseInt(id, 16), cls, title, hidden: /_NET_WM_STATE_HIDDEN/.test(out) };
  }));
  return wins.filter((w) => w.cls.length);
}

/**
 * The window for "chrome" / "the terminal" / "swisstransfer": the app's topmost window
 * (matched by window class), else a window whose title contains the words.
 * @returns {{ source, label } | { error }}
 */
async function findWindow(target) {
  const q = norm(target).replace(/\b(the|my|current|this|window|tab|app|application|of|on|in|open|opened)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return { error: 'no window named' };
  const a = await findApp(q);
  const grab = () => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 3840, height: 2160 } });
  let sources = await grab();
  const notBmo = (title) => title !== 'BMO';
  const byTitle = (title) => notBmo(title) && norm(title).includes(q);
  try {
    // X11: match the window class to the app's .desktop id / StartupWMClass ("google-chrome", "org.gnome.Terminal").
    const wins = await listWindows();
    const keys = windowKeys(a);
    const byApp = wins.find((w) => notBmo(w.title) && w.cls.some((c) => keys.includes(c.toLowerCase())));
    const win = byApp || wins.find((w) => byTitle(w.title));
    if (win) {
      const label = byApp ? a.name : win.title.slice(0, 40);
      // A minimized window can't be captured: bring it up first.
      if (win.hidden && await run('wmctrl', ['-i', '-a', `0x${win.xid.toString(16)}`]).then(() => true, () => false)) {
        await new Promise((r) => setTimeout(r, 600));
        sources = await grab();
      }
      const source = sources.find((s) => s.id.startsWith(`window:${win.xid}:`));
      if (source) return { source, label };
      return { error: `the ${label} window is minimized`, minimized: true };
    }
  } catch { /* not X11: titles only */ }
  const name = a ? norm(a.name) : null;
  const source = sources.find((s) => notBmo(s.name) && name && norm(s.name).endsWith(name))
    || sources.find((s) => byTitle(s.name));
  if (!source) return { error: `no ${a ? a.name : target} window is open` };
  return { source, label: name && norm(source.name).endsWith(name) ? a.name : source.name.slice(0, 40) };
}

// ---------- close an app ----------

const NEVER_CLOSE = /^(nemo-desktop|desktop_window|cinnamon|plank|xfdesktop)$/i;

/**
 * Windows of an app (by window class, like screenshots). With `really`, asks each to close
 * (wmctrl -c = the normal close button, so apps still warn about unsaved work).
 * @param ownXid BMO's own window, never closed
 * -> { ok, kind: 'close', label, count } | { ok: false, error, notFound? }
 */
async function closeApp(name, { really = false, ownXid = 0 } = {}) {
  const q = norm(name).replace(/\b(the|my|app|application|window|windows|all|program|please)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q || /^(bmo|yourself|you)$/.test(q)) return { ok: false, error: 'BMO cannot close itself', self: true };
  const a = await findApp(q);
  let wins;
  try { wins = await listWindows(); } catch { return { ok: false, error: 'closing windows needs X11 (xprop)' }; }
  const keys = windowKeys(a);
  const mine = wins.filter((w) => w.xid !== ownXid && w.title !== 'BMO' && !w.cls.some((c) => NEVER_CLOSE.test(c))
    && w.cls.some((c) => keys.includes(c.toLowerCase())));
  if (!mine.length) return { ok: false, error: `no ${a ? a.name : name} window is open`, notFound: true };
  const label = a.name;
  if (!really) return { ok: true, kind: 'close', label, count: mine.length, titles: mine.map((w) => w.title).slice(0, 3) };
  for (const w of mine) await run('wmctrl', ['-i', '-c', `0x${w.xid.toString(16)}`]).catch(() => { });
  return { ok: true, kind: 'close', label, count: mine.length };
}

module.exports = { listWindows, findWindow, closeApp, WHOLE_SCREEN_RE };
