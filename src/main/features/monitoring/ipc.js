// monitoring:tool name outcome   one tool call by the AI (renderer, tool calling mode), for the
//                                 dashboard and the "BMO's actions keep failing" alert
// monitoring:selfCheck kind       an answer sent back to the AI once ('claim' | 'promise' | 'unfinished')
// monitoring:rounds n             tool rounds one answer needed
// Fire-and-forget (ipcMain.on): only names, outcomes and numbers, never arguments.
const telemetry = require('./telemetry');

const OUTCOMES = new Set(['ok', 'failed', 'error', 'refused']);

function register({ ipcMain }) {
  ipcMain.on('monitoring:tool', (_e, name, outcome) => {
    if (OUTCOMES.has(outcome)) telemetry.tool(/^[a-z_]{1,30}$/.test(name) ? name : 'unknown', outcome); // the window sends 'unknown' for names not on the list
  });
  ipcMain.on('monitoring:selfCheck', (_e, kind) => {
    if (['claim', 'promise', 'unfinished'].includes(kind)) telemetry.selfCheck(kind);
  });
  ipcMain.on('monitoring:rounds', (_e, n) => {
    if (Number.isInteger(n) && n >= 0 && n <= 10) telemetry.toolRounds(n);
  });
}

module.exports = { register };
