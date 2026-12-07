// Intent from the friend's own words (weather and home city). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

export const LOCATION_RE = /\b(?:i live in|i'm living in|i am living in|i'm from|i am from|my city is|i moved to|i'm in|i am in)\s+([\p{L}][\p{L} .'-]{1,40}?)(?:\s+(?:now|today|right now))?\s*[.!?]*$/iu;
// Weather questions: always about the weather, or weather words asked as a question.
export const WEATHER_ALWAYS_RE = /\b(weather|wheather|whether forecast|um[bp]+r?[ae]ll?as?|forecast|temperature|degrees)\b/i;
export const WEATHER_WORD_RE = /\b(rain|raining|rainy|snow|snowing|sunny|sun out|cloudy|cold|hot|warm|chilly|freezing|windy|storm|stormy|jacket|coat|sunscreen)\b/i;
export const QUESTION_RE = /\?\s*$|^\s*(is|will|does|do|should|how|what|can|could|would|am|are)\b/i;

export function isWeatherQuestion(text) {
  if (/\b(play|music|song|timer|alarm)\b/i.test(text)) return false;
  return WEATHER_ALWAYS_RE.test(text) || (WEATHER_WORD_RE.test(text) && QUESTION_RE.test(text));
}

/** "is it raining in Tokyo?" -> "Tokyo"; "do I need an umbrella?" -> '' (home) */
export function weatherPlace(text) {
  const m = text.match(/\b(?:in|at|for)\s+([\p{L}][\p{L} .'-]{1,40}?)\s*(?:today|tonight|tomorrow|now|right now|this \w+)?\s*[?.!]*$/iu);
  const place = m?.[1].trim();
  if (!place) return '';
  // Lowercase is fine here ("in new york"): after "weather ... in", it's almost always a place.
  const words = place.split(/\s+/);
  const plain = words.length <= 3 && !words.some((w) => /^(the|a|an|my|your|our|this|that|bed|here|general)$/i.test(w));
  return plain && looksLikePlace(words.length === 1 ? place : place.replace(/\b\p{L}/gu, (c) => c.toUpperCase())) ? place : '';
}
/** "New York", "Rio de Janeiro", "casablanca" (single word) yes; "a small house with my cat" no. */
export function looksLikePlace(name) {
  const words = name.split(/\s+/);
  if (words.length === 1) {
    return !/^(a|an|the|here|there|home|it|this|that|today|tonight|tomorrow|outside|now|morning|evening|afternoon|general|town|city)$/i.test(name);
  }
  return words.length <= 4 && words.every((w) => /^\p{Lu}/u.test(w) || /^(de|del|da|do|la|le|el|al|of|upon|sur|am|on)$/.test(w));
}
