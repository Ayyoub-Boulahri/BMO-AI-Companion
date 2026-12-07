// Intent from the friend's own words ("my name is X"). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

export const NAME_RE = /\b(?:my name is|my name's|call me|i am called|i'm called|you can call me)\s+([\p{L}][\p{L}'-]{1,20})(?=\s*(?:[,.!?]|\band\b|$))/iu;
export const NOT_NAMES = /^(back|later|maybe|tomorrow|tonight|when|if|please|now|soon|crazy|silly|stupid|whatever|that|it|anything|sometimes|not)$/i;

/** "my name is Ayyoub" / "call me Sam" -> "Ayyoub" / "Sam"; anything else -> ''. */
export function nameFrom(text) {
  const m = text.trim().match(NAME_RE);
  if (!m || NOT_NAMES.test(m[1])) return '';
  return m[1][0].toUpperCase() + m[1].slice(1);
}
