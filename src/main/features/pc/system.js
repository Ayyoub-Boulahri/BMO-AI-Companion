// The computer itself: volume (pactl), lock the screen, status (battery, CPU, memory, disk, GPU).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { HOME, run, norm } = require('./common');

/** "50" / "up" / "down" / "mute" / "unmute" -> { ok, level, muted } */
async function volume(arg) {
  const a = norm(arg);
  const sink = '@DEFAULT_SINK@';
  const n = parseInt(a, 10);
  // Order matters: "unmute" contains "mute", "quieter" contains "quiet".
  if (Number.isFinite(n) && n >= 0 && n <= 150) await run('pactl', ['set-sink-volume', sink, `${n}%`]);
  else if (/unmute/.test(a)) await run('pactl', ['set-sink-mute', sink, '0']);
  else if (/\b(up|louder|more|raise|increase|higher)\b/.test(a)) await run('pactl', ['set-sink-volume', sink, '+10%']);
  else if (/\b(down|lower|quieter|less|decrease|softer)\b/.test(a)) await run('pactl', ['set-sink-volume', sink, '-10%']);
  else if (/\b(mute|silence|off)\b/.test(a)) await run('pactl', ['set-sink-mute', sink, '1']);
  else return { ok: false, error: 'unknown volume' };
  if (!/\b(mute|silence|off)\b/.test(a) || /unmute/.test(a)) await run('pactl', ['set-sink-mute', sink, '0']); // a volume change unmutes
  const level = parseInt((await run('pactl', ['get-sink-volume', sink])).match(/(\d+)%/)?.[1] || '0', 10);
  // Never leave it painfully loud.
  if (level > 150) await run('pactl', ['set-sink-volume', sink, '150%']);
  const muted = /yes/.test(await run('pactl', ['get-sink-mute', sink]));
  return { ok: true, kind: 'volume', level: Math.min(level, 150), muted, label: muted ? 'muted' : `${Math.min(level, 150)}%` };
}

async function lock() {
  const tries = [['cinnamon-screensaver-command', ['-l']], ['loginctl', ['lock-session']], ['xdg-screensaver', ['lock']]];
  for (const [cmd, args] of tries) {
    try { await run(cmd, args); return { ok: true, kind: 'lock', label: 'screen locked' }; } catch { /* next */ }
  }
  return { ok: false, error: 'could not lock the screen' };
}

// ---------- system status ----------

const readFile = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

/** Battery, CPU, memory, disk, GPU and uptime, as numbers plus a one-line summary for BMO. */
async function status() {
  const out = { ok: true, kind: 'status' };
  // battery
  try {
    for (const d of fs.readdirSync('/sys/class/power_supply')) {
      const dir = path.join('/sys/class/power_supply', d);
      if (readFile(path.join(dir, 'type')) === 'Battery') {
        out.battery = { percent: Number(readFile(path.join(dir, 'capacity'))), state: readFile(path.join(dir, 'status')).toLowerCase() };
        break;
      }
    }
    const ac = fs.readdirSync('/sys/class/power_supply').find((d) => readFile(`/sys/class/power_supply/${d}/type`) === 'Mains');
    if (out.battery && ac) out.battery.pluggedIn = readFile(`/sys/class/power_supply/${ac}/online`) === '1';
  } catch { /* no power supply info */ }
  // CPU load + temperature
  const cores = os.cpus().length || 1;
  out.cpu = { load: Math.round((os.loadavg()[0] / cores) * 100), cores };
  try {
    const zones = fs.readdirSync('/sys/class/thermal').filter((z) => z.startsWith('thermal_zone'));
    const pkg = zones.find((z) => readFile(`/sys/class/thermal/${z}/type`) === 'x86_pkg_temp')
      || zones.find((z) => /cpu|acpitz/i.test(readFile(`/sys/class/thermal/${z}/type`)));
    if (pkg) out.cpu.temp = Math.round(Number(readFile(`/sys/class/thermal/${pkg}/temp`)) / 1000);
  } catch { /* no thermal info */ }
  // memory (MemAvailable counts reclaimable cache as free, like `free`)
  const total = os.totalmem();
  const avail = Number(readFile('/proc/meminfo').match(/MemAvailable:\s+(\d+)/)?.[1] || 0) * 1024 || os.freemem();
  out.memory = { usedGb: +((total - avail) / 2 ** 30).toFixed(1), totalGb: +(total / 2 ** 30).toFixed(1) };
  // disk
  try {
    const s = fs.statfsSync(HOME);
    const free = (s.bavail * s.bsize) / 2 ** 30;
    out.disk = { freeGb: free < 10 ? +free.toFixed(1) : Math.round(free), totalGb: Math.round((s.blocks * s.bsize) / 2 ** 30) }; // 2.4 GB matters when it's nearly full
  } catch { /* old Node */ }
  // NVIDIA GPU
  const gpu = await run('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], 3000).catch(() => '');
  const g = gpu.split('\n')[0]?.split(',').map((x) => Number(x.trim()));
  if (g?.length === 4 && g.every(Number.isFinite)) out.gpu = { temp: Math.round(g[0]), load: g[1], memUsedGb: +(g[2] / 1024).toFixed(1), memTotalGb: +(g[3] / 1024).toFixed(1) };
  out.uptimeH = +(os.uptime() / 3600).toFixed(1);

  const parts = [];
  if (out.battery) parts.push(`battery ${out.battery.percent}% (${out.battery.state}${out.battery.pluggedIn ? ', plugged in' : ', not plugged in'})`);
  parts.push(`CPU ${out.cpu.load}% busy${out.cpu.temp ? ` at ${out.cpu.temp}°C` : ''}`);
  parts.push(`memory ${out.memory.usedGb} of ${out.memory.totalGb} GB used`);
  if (out.disk) parts.push(`disk ${out.disk.freeGb} GB free of ${out.disk.totalGb} GB`);
  if (out.gpu) parts.push(`GPU ${out.gpu.load}% busy at ${out.gpu.temp}°C`);
  parts.push(`on for ${out.uptimeH < 1 ? `${Math.round(out.uptimeH * 60)} minutes` : `${out.uptimeH} hours`}`);
  out.summary = parts.join(', ');
  out.label = out.battery ? `battery ${out.battery.percent}%` : `CPU ${out.cpu.load}%`;
  return out;
}

module.exports = { volume, lock, status };
