// Installed apps, from their .desktop entries (never ones that reboot, log out or uninstall).
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { HOME, run, norm } = require('./common');

// Entries that end the session or change the system are never launched ("open windows"
// must not match "Reboot to Windows").
const DANGER_RE = /\b(reboot|shutdown|shut down|poweroff|power off|halt|log ?out|logoff|sign out|suspend|hibernate|restart|uninstall|remove|format)\b/i;

// ---------- installed apps (.desktop entries) ----------

const APP_DIRS = [
  path.join(HOME, '.local/share/applications'),
  '/usr/local/share/applications',
  '/usr/share/applications',
  path.join(HOME, '.local/share/flatpak/exports/share/applications'),
  '/var/lib/flatpak/exports/share/applications',
  '/var/lib/snapd/desktop/applications',
];
let appCache = null;
let appCacheAt = 0;

function parseDesktop(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const main = text.split(/^\[/m).find((s) => s.startsWith('Desktop Entry]'));
  if (!main) return null;
  const field = (k) => main.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim() || '';
  if (field('Type') !== 'Application' || /true/i.test(field('NoDisplay')) || /true/i.test(field('Hidden'))) return null;
  const name = field('Name');
  if (!name || !field('Exec')) return null;
  if (DANGER_RE.test(name) || DANGER_RE.test(field('Exec')) || DANGER_RE.test(path.basename(file))) return null;
  return {
    id: path.basename(file, '.desktop'),
    file,
    name,
    generic: field('GenericName'),
    keywords: field('Keywords').split(';').filter(Boolean),
    wmClass: field('StartupWMClass'), // window class, when it differs from the id
    bin: path.basename(field('Exec').replace(/^env\s+(\S+=\S+\s+)*/, '').split(/\s+/)[0] || ''), // program name, e.g. gnome-calculator
  };
}

function listApps() {
  if (appCache && Date.now() - appCacheAt < 5 * 60 * 1000) return appCache;
  const seen = new Set();
  const apps = [];
  for (const dir of APP_DIRS) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.desktop')); } catch { continue; }
    for (const f of files) {
      if (seen.has(f)) continue; // user entries override system ones
      seen.add(f);
      const a = parseDesktop(path.join(dir, f));
      if (a) apps.push(a);
    }
  }
  appCache = apps;
  appCacheAt = Date.now();
  return apps;
}

/** Best app for "firefox" / "the terminal" / "vs code", or null. */
async function findApp(query) {
  let q = norm(query).replace(/\b(the|app|application|program|my)\b/g, '').replace(/\s+/g, ' ').trim();
  if (!q) return null;
  const apps = listApps();
  if (/^(browser|web browser|internet)$/.test(q)) {
    const id = await run('xdg-settings', ['get', 'default-web-browser']).catch(() => '');
    const hit = apps.find((a) => `${a.id}.desktop` === id);
    if (hit) return hit;
  }
  if (/^(vs ?code|visual studio code)$/.test(q)) q = 'visual studio code';
  if (/^(file manager|file explorer|explorer|nemo)$/.test(q)) q = 'files';
  if (/^(settings|system settings|control panel|preferences)$/.test(q)) q = 'system settings';
  const score = (a) => {
    const n = norm(a.name);
    const words = n.split(' ');
    if (n === q || norm(a.id) === q || a.id.toLowerCase().endsWith(`.${q.replace(/ /g, '')}`)) return 100;
    if (n.startsWith(`${q} `) || words.includes(q)) return 80 - n.length / 100;
    if (norm(a.generic) === q) return 60;
    if (q.length >= 4 && n.includes(q)) return 50;
    if (q.length >= 4 && norm(a.id).includes(q.replace(/ /g, ''))) return 45;
    if (a.keywords.some((k) => norm(k) === q)) return 30;
    if (q.length >= 4 && norm(a.generic).includes(q)) return 20;
    return 0;
  };
  let best = null;
  let bestScore = 0;
  for (const a of apps) {
    const s = score(a);
    if (s > bestScore) { best = a; bestScore = s; }
  }
  return best;
}

async function launch(a) {
  try {
    await run('gtk-launch', [a.id]);
  } catch {
    // gtk-launch only knows entries on the XDG data path; gio takes the file itself
    const child = spawn('gio', ['launch', a.file], { detached: true, stdio: 'ignore' });
    child.unref();
  }
}

/** Window classes an app's windows may have: its .desktop id, the id's last part, StartupWMClass, the program name. */
function windowKeys(a) {
  if (!a) return [];
  return [a.id, a.id.split('.').pop(), a.wmClass, a.bin].filter((k) => k && k.length > 1).map((k) => k.toLowerCase());
}

module.exports = { findApp, launch, listApps, windowKeys };
