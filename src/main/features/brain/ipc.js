// llm:status              -> { ok, model, models, error }
// llm:chat {id, messages, tools?} -> full text (with tools: { content, toolCalls }); streams 'llm:delta' {id, delta}
// llm:abort id            -> cancels a running chat
const ollama = require('./ollama');
const settings = require('../../settings');

function register({ ipcMain }) {
  const running = new Map();
  ipcMain.handle('llm:status', () => ollama.status());
  ipcMain.handle('llm:chat', async (event, { id, messages, tools }) => {
    const ctrl = new AbortController();
    running.set(id, ctrl);
    try {
      return await ollama.chat({
        messages,
        tools,
        signal: ctrl.signal,
        onDelta: (delta) => {
          if (!event.sender.isDestroyed()) event.sender.send('llm:delta', { id, delta });
        },
      });
    } catch (err) {
      if (ctrl.signal.aborted) return tools ? { content: '', toolCalls: [], aborted: true } : ''; // interrupted by a newer message: not an error
      throw err;
    } finally {
      running.delete(id);
    }
  });
  ipcMain.on('llm:abort', (_e, id) => running.get(id)?.abort());
  // A new model in the settings: pick again at the next reply.
  settings.onChange((changed) => {
    if (changed.includes('model')) ollama.reset();
  });
}

module.exports = { register };
