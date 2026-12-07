// Intent from the friend's own words (music). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

export const STOP_MUSIC_RE = /\b(stop|pause|turn off|switch off|shut off|kill|enough|no more)\b.*\b(music|song|songs|it|that)\b|\b(turn|switch|shut) (it|that|the music|this) off\b|\b(stop|pause|silence)\b\s*[.!]*$/i;
export const MUSIC_RE = /\b(play|put on|start|turn on|listen to|blast)\b.*\b(music|song|songs|track|tune|tunes|playlist|jazz|rock|pop)\b|\b(music|song) (please|time|now)\b|^\s*music\s*[.!?]*$/i;
// "play a game", "play with me": not music.
export const GAME_RE = /\b(game|games|with me|together|hide and seek|tag|chess|cards|pretend|outside|football|soccer)\b/i;

/** "play some jazz please" -> "jazz"; "play a song" -> "any"; "can you play as it was" -> "as it was" */
export function musicQuery(text) {
  const m = text.match(/\b(?:play|put on|listen to|blast)\s+(?:me\s+)?(?:some\s+|a\s+|an\s+|the\s+)?(.+?)\s*(?:please|for me|now)?\s*[.!?]*$/i);
  const q = (m?.[1] || '')
    .replace(/\b(the )?(music|songs?|tracks?|tunes?|something|anything|playlist)( called| named)?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return q || 'any';
}
