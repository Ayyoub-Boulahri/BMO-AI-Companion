// Screenshots of the whole screen or one window -> ~/Pictures/BMO Screenshots/.
const { app, desktopCapturer, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { HOME, norm } = require('./common');
const { findWindow, WHOLE_SCREEN_RE } = require('./windows');

/**
 * Screenshot -> ~/Pictures/BMO Screenshots/.
 * @param bounds BMO's window bounds (which screen to capture)
 * @param target '' for the whole screen, or an app / window title ("chrome") for one window
 */
async function screenshot(bounds, target = '') {
  let image;
  let what = 'screen';
  if (WHOLE_SCREEN_RE.test(norm(target))) {
    const display = bounds ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
    const { width, height } = display.size;
    const f = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: width * f, height: height * f } });
    const src = sources.find((s) => s.display_id === String(display.id)) || sources[0];
    image = src?.thumbnail;
  } else {
    const found = await findWindow(target);
    if (found.error) return { ok: false, error: found.error, notFound: !found.minimized, minimized: !!found.minimized };
    image = found.source.thumbnail;
    what = found.label;
  }
  if (!image || image.isEmpty()) return { ok: false, error: `could not capture the ${what} (is it minimized?)` };
  let pictures;
  try { pictures = app.getPath('pictures'); } catch { pictures = HOME; }
  const dir = path.join(pictures, 'BMO Screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const slug = what === 'screen' ? 'screenshot' : norm(what).replace(/ /g, '-').slice(0, 30) || 'window';
  const name = `${slug}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, image.toPNG());
  return { ok: true, kind: 'screenshot', label: what === 'screen' ? name : `${what} window`, path: file };
}

module.exports = { screenshot };
