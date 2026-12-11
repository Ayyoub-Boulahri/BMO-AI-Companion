// Electron main process entry: app lifecycle. The window/tray live in window.js,
// the IPC bridge in ipc.js (each feature registers its own channels in features/<name>/ipc.js).
const { app, session, protocol } = require('electron');
const settings = require('./settings');
const window = require('./window');
const ipc = require('./ipc');
const stt = require('./features/voice/stt');
const web = require('./features/web');
const { serveMedia } = require('./features/music/ipc');
const telemetry = require('./features/monitoring/telemetry');
const alerts = require('./features/monitoring/alerts');
const localAlerts = require('./features/monitoring/local-alerts');
const health = require('./features/monitoring/health');

// Music reaches the page as bmo-media://local/<n> or bmo-media://deezer/<id> (see features/music/ipc.js).
protocol.registerSchemesAsPrivileged([
  { scheme: 'bmo-media', privileges: { standard: true, secure: true, stream: true, corsEnabled: true, supportFetchAPI: true } },
]);

ipc.register();
window.onWindowClosed(web.close); // the hidden search window must not keep BMO running

// One BMO at a time: launching it again shows the running one (handy when it hides in the tray).
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', window.showWindow);

app.whenReady().then(() => {
  if (!primary) return;
  telemetry.init(); // only with OTEL_EXPORTER_OTLP_ENDPOINT (bmo.sh start --monitoring)
  telemetry.observeComputer(health.read); // battery, CPU/GPU heat, GPU memory, Ollama: for the alerts
  telemetry.log.info('app', 'started', { version: app.getVersion() });
  settings.init(app.getPath('userData'));
  protocol.handle('bmo-media', serveMedia);
  // The microphone is the only permission BMO needs (push-to-talk).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(permission === 'media' && (details.mediaTypes || []).every((t) => t === 'audio'));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  stt.start(); // load the speech model in the background
  const win = window.createWindow();
  window.createTray();
  // Alerts: from Alertmanager with the monitoring stack (BMO_ALERTMANAGER_URL), else BMO's own
  // checks (local-alerts.js). Critical ones bring BMO out of the tray. Off in the settings: say nothing.
  const told = new Set(); // ids BMO announced: only those get a "fixed" line
  const onAlerts = ({ firing, resolved }) => {
    if (!settings.get().alerts) firing = [];
    resolved = resolved.filter((a) => told.delete(a.id));
    for (const a of firing) told.add(a.id);
    if (!firing.length && !resolved.length) return;
    if (firing.some((a) => a.severity === 'critical')) window.showWindow();
    window.send('alerts:update', { firing, resolved });
  };
  win.webContents.once('did-finish-load', () => {
    if (alerts.enabled) {
      alerts.start(onAlerts);
      health.start(); // still sampled, for the dashboard's gauges
    } else {
      localAlerts.start(onAlerts);
    }
  });
  setTimeout(web.warmUp, 8000); // open DuckDuckGo in the hidden search window, so the first search is quicker
  app.on('activate', window.showWindow);
});

app.on('before-quit', window.setQuitting);
app.on('will-quit', (event) => {
  stt.stop();
  alerts.stop();
  health.stop();
  // With monitoring on, send the last metrics and logs before exiting.
  const flushing = telemetry.shutdown();
  if (flushing) {
    event.preventDefault();
    flushing.finally(() => app.exit(0));
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
