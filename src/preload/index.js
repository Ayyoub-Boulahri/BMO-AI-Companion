// Bridge between the sandboxed renderer and Node/Electron.
const { contextBridge, ipcRenderer } = require('electron');

let nextId = 1;

contextBridge.exposeInMainWorld('bmo', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },

  llm: {
    /** -> Promise<{ ok, model?, models?, error? }> */
    status: () => ipcRenderer.invoke('llm:status'),

    /**
     * Streaming chat with the local LLM.
     * @param messages [{role, content}]
     * @param onDelta  called with each text chunk
     * @param opts     { tools }: Ollama tool definitions; then done resolves { content, toolCalls }
     * @returns {{ done: Promise<string | {content, toolCalls}>, abort: () => void }}
     */
    chat(messages, onDelta, { tools } = {}) {
      const id = `${Date.now()}-${nextId++}`;
      const listener = (_e, msg) => {
        if (msg.id === id) onDelta?.(msg.delta);
      };
      ipcRenderer.on('llm:delta', listener);
      const done = ipcRenderer
        .invoke('llm:chat', { id, messages, tools })
        .finally(() => ipcRenderer.removeListener('llm:delta', listener));
      return { done, abort: () => ipcRenderer.send('llm:abort', id) };
    },
  },

  tts: {
    /** -> Promise<{ ok, voice?, error? }> */
    status: () => ipcRenderer.invoke('tts:status'),
    /** -> Promise<Uint8Array> MP3 bytes */
    speak: (text) => ipcRenderer.invoke('tts:speak', text),
  },

  stt: {
    /** -> Promise<{ ok, ready, model?, error? }> */
    status: () => ipcRenderer.invoke('stt:status'),
    /** @param pcm Float32Array, mono 16 kHz -> Promise<string> */
    transcribe: (pcm) => ipcRenderer.invoke('stt:transcribe', new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)),
  },

  weather: {
    /** @param place city name, or '' for BMO_CITY -> Promise<weather> */
    get: (place) => ipcRenderer.invoke('weather:get', place),
    defaultCity: () => ipcRenderer.invoke('weather:defaultCity'),
  },

  music: {
    /** -> Promise<{ source, title, artist, url } | null> */
    find: (query) => ipcRenderer.invoke('music:find', query),
    status: () => ipcRenderer.invoke('music:status'),
  },

  pc: {
    /** Each -> Promise<{ ok, kind, label, ... } | { ok: false, error }> */
    open: (what) => ipcRenderer.invoke('pc:open', what),
    search: (query) => ipcRenderer.invoke('pc:search', query),
    note: (text) => ipcRenderer.invoke('pc:note', text),
    /** @param target '' = whole screen, or an app / window title ("chrome") */
    screenshot: (target) => ipcRenderer.invoke('pc:screenshot', target || ''),
    volume: (arg) => ipcRenderer.invoke('pc:volume', arg),
    lock: () => ipcRenderer.invoke('pc:lock'),
    files: (folder) => ipcRenderer.invoke('pc:files', folder),
    reveal: (file) => ipcRenderer.invoke('pc:reveal', file),
    notes: () => ipcRenderer.invoke('pc:notes'),
    status: () => ipcRenderer.invoke('pc:status'),
    clipboardRead: () => ipcRenderer.invoke('pc:clipboardRead'),
    clipboardWrite: (text) => ipcRenderer.invoke('pc:clipboardWrite', text),
    /** really=false: just count the app's windows (for the confirmation); true: close them */
    close: (name, really) => ipcRenderer.invoke('pc:close', name, really),
    create: (type, where, name, text) => ipcRenderer.invoke('pc:create', type, where, name, text),
    /** a copy of a file (name or full path) in a folder (name, "desktop" or full path); never overwrites */
    copy: (name, where) => ipcRenderer.invoke('pc:copy', name, where),
    find: (query) => ipcRenderer.invoke('pc:find', query),
    /** name: a file name ("ayyoub.txt") or a full path BMO got from find/create */
    read: (name) => ipcRenderer.invoke('pc:read', name),
    write: (name, text) => ipcRenderer.invoke('pc:write', name, text),
    openFile: (name) => ipcRenderer.invoke('pc:openFile', name),
  },

  web: {
    /** @param home the friend's country, for "the dollar rate" -> Promise<{ ok, source, label, facts, url } | { ok: false, error }> */
    lookUp: (question, home) => ipcRenderer.invoke('web:lookUp', question, home || ''),
    open: (url) => ipcRenderer.invoke('web:open', url),
  },

  settings: {
    /** -> Promise<{ name, model, voice, rate, closeToTray, alerts, voices: [{id, label}], modelForced }> */
    get: () => ipcRenderer.invoke('settings:get'),
    /** @param patch some of { name, model, voice, rate, closeToTray, alerts } -> Promise<settings> */
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
  },

  alerts: {
    /** Alerts (Alertmanager, or BMO's own checks): fn({ firing: [alert], resolved: [alert] }), see src/main/features/monitoring/. */
    onUpdate: (fn) => ipcRenderer.on('alerts:update', (_e, update) => fn(update)),
  },

  monitoring: {
    /** One tool call by the AI. outcome: 'ok' | 'failed' | 'error' | 'refused' (only the name, never the arguments). */
    tool: (name, outcome) => ipcRenderer.send('monitoring:tool', String(name), outcome),
    /** An answer sent back to the AI once. kind: 'claim' | 'promise'. */
    selfCheck: (kind) => ipcRenderer.send('monitoring:selfCheck', kind),
    /** Tool rounds one answer needed. */
    rounds: (n) => ipcRenderer.send('monitoring:rounds', n),
  },

  app: {
    /** Bring the window back (e.g. an alarm rings while BMO hides in the tray). */
    show: () => ipcRenderer.send('app:show'),
    /** Commands from main: 'settings' (tray menu), 'hidden' / 'shown' (window hidden in the tray or back). */
    onCommand: (fn) => ipcRenderer.on('app:command', (_e, cmd) => fn(cmd)),
  },
});
