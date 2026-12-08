// Fixed actions only (see index.js); each resolves { ok, kind, label, ... } or { ok: false, error }.
// pc:open what | pc:search query | pc:note text | pc:screenshot window? | pc:volume arg | pc:lock | pc:files folder
// pc:notes | pc:status | pc:clipboardRead | pc:clipboardWrite text
// pc:close name really  (really=false only counts the windows, for BMO's "close it?" question)
// pc:create 'file'|'folder' where name text -> a new file/folder in any folder of home (never overwrites)
// pc:copy file folder -> a copy of the file in that folder (never overwrites)
// pc:find query | pc:read name | pc:write name text (adds at the end) | pc:openFile name
// pc:reveal file -> shows a file in the file manager (inside the home folder only)
const path = require('path');
const { shell } = require('electron');
const pc = require('./index');

function register({ ipcMain, str, safe, window }) {
  ipcMain.handle('pc:open', safe('open', (_e, what) => pc.open(str(what, 500))));
  ipcMain.handle('pc:search', safe('search', (_e, q) => pc.search(str(q))));
  ipcMain.handle('pc:note', safe('note', (_e, text) => pc.note(str(text, 500))));
  ipcMain.handle('pc:screenshot', safe('screenshot', (_e, target) => pc.screenshot(window.getWin()?.getBounds(), str(target, 80))));
  ipcMain.handle('pc:volume', safe('volume', (_e, arg) => pc.volume(str(arg, 30))));
  ipcMain.handle('pc:lock', safe('lock', () => pc.lock()));
  ipcMain.handle('pc:files', safe('files', (_e, folder) => pc.files(str(folder, 500))));
  ipcMain.handle('pc:notes', safe('notes', () => pc.readNotes()));
  ipcMain.handle('pc:status', safe('status', () => pc.status()));
  ipcMain.handle('pc:clipboardRead', safe('clipboardRead', () => pc.clipboardRead()));
  ipcMain.handle('pc:clipboardWrite', safe('clipboardWrite', (_e, text) => pc.clipboardWrite(str(text, 5000))));
  const ownXid = () => { try { const win = window.getWin(); return win ? win.getNativeWindowHandle().readUInt32LE(0) : 0; } catch { return 0; } };
  ipcMain.handle('pc:close', safe('close', (_e, name, really) => pc.closeApp(str(name, 60), { really: really === true, ownXid: ownXid() })));
  ipcMain.handle('pc:create', safe('create', (_e, type, where, name, text) => {
    if (type === 'file') return pc.createFile(str(where, 500), str(name, 80), str(text, 5000));
    if (type === 'folder') return pc.createFolder(str(where, 500), str(name, 80));
    return { ok: false, error: 'unknown type' };
  }));
  ipcMain.handle('pc:copy', safe('copy', (_e, name, where) => pc.copyFile(str(name, 500), str(where, 500))));
  ipcMain.handle('pc:find', safe('find', (_e, query) => pc.find(str(query, 80))));
  ipcMain.handle('pc:read', safe('read', (_e, name) => pc.readText(str(name, 500))));
  ipcMain.handle('pc:write', safe('write', (_e, name, text) => pc.writeFile(str(name, 500), str(text, 5000))));
  ipcMain.handle('pc:openFile', safe('openFile', (_e, name) => pc.openFile(str(name, 500))));
  ipcMain.handle('pc:reveal', safe('reveal', (_e, file) => {
    // shows a file BMO made, found or used in the file manager: only inside the home folder, never hidden folders
    const f = path.resolve(str(file, 500));
    if (!pc.inHome(f)) return { ok: false, error: 'not allowed' };
    shell.showItemInFolder(f);
    return { ok: true };
  }));
}

module.exports = { register };
