// Intent from the friend's own words (timers and alarms). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

export const STOP_TIMER_RE = /\b(cancel|stop|turn off|switch off|delete|remove|clear|forget)\b.*\b(timer|alarm|countdown)\b/i;
