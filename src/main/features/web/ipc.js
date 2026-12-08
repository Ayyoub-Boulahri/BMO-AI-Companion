// web:lookUp question home -> { ok, kind:'web', source, label, facts, url } (see index.js)
// web:open url             -> opens a source page in the browser (http(s) only)
const { shell } = require('electron');
const web = require('./index');
const telemetry = require('../monitoring/telemetry');

function register({ ipcMain, str, safe }) {
  ipcMain.handle('web:lookUp', safe('lookUp', async (_e, question, home) => {
    const res = await web.lookUp(str(question, 200), { home: str(home, 60) });
    if (res.ok || res.failed || res.error === 'nothing found') telemetry.webLookup(res.ok ? 'ok' : res.failed ? 'error' : 'empty');
    return res;
  }));
  ipcMain.handle('web:open', safe('openLink', (_e, url) => {
    const u = new URL(str(url, 2000));
    if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'not a web link' };
    shell.openExternal(u.href);
    return { ok: true };
  }));
}

module.exports = { register };
