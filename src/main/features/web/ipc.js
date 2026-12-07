// web:lookUp question home -> { ok, kind:'web', source, label, facts, url } (see index.js)
// web:open url             -> opens a source page in the browser (http(s) only)
const { shell } = require('electron');
const web = require('./index');

function register({ ipcMain, str, safe }) {
  ipcMain.handle('web:lookUp', safe('lookUp', (_e, question, home) => web.lookUp(str(question, 200), { home: str(home, 60) })));
  ipcMain.handle('web:open', safe('openLink', (_e, url) => {
    const u = new URL(str(url, 2000));
    if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'not a web link' };
    shell.openExternal(u.href);
    return { ok: true };
  }));
}

module.exports = { register };
