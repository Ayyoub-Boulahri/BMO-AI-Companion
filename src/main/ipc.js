// The IPC bridge: everything the window (src/preload) may ask the main process.
// Each feature registers its own channels in features/<name>/ipc.js.
const { ipcMain } = require('electron');
const settings = require('./settings');
const window = require('./window');
const telemetry = require('./features/monitoring/telemetry');

// ---------- helpers for the feature handlers ----------
const str = (v, max = 200) => String(v ?? '').slice(0, max);

/** safe(name, fn): never throws, and counts each run for the monitoring (name only, no arguments). */
function safe(name, fn) {
  return async (...args) => {
    try {
      const result = await fn(...args);
      telemetry.action(name, result?.ok === false ? 'error' : 'ok');
      return result;
    } catch (err) {
      telemetry.action(name, 'error');
      telemetry.log.warn('pc', 'action failed', { action: name, error: err.message });
      return { ok: false, error: err.message };
    }
  };
}

function register() {
  // settings:get        -> settings + { voices, modelForced }
  // settings:set patch  -> settings (invalid keys/values are ignored)
  // app:show            -> brings the window back (alarm ringing while BMO is in the tray)
  const settingsView = () => ({ ...settings.get(), voices: settings.VOICES, modelForced: process.env.BMO_MODEL || '' });
  ipcMain.handle('settings:get', settingsView);
  ipcMain.handle('settings:set', (_e, patch) => {
    settings.set(patch);
    return settingsView();
  });
  ipcMain.on('app:show', window.showWindow);

  const ctx = { ipcMain, str, safe, window };
  for (const feature of ['brain', 'voice', 'weather', 'music', 'pc', 'web', 'monitoring']) {
    require(`./features/${feature}/ipc`).register(ctx);
  }
}

module.exports = { register, str, safe };
