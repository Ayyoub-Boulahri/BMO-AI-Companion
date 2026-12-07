// Intent from the friend's own words (a reply that claims BMO did something it did not). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

// Words of a computer request, and a reply that claims it was done.
export const PC_ASK_RE = /\b(file|folder|write|save|open|delete|remove|rename|move|install|download|upload|send|email|run|command|terminal|edit|copy|create|make)\b/i;
export const CLAIM_RE = /\bBMO(?:'s)? (?:has |have |just |already |successfully |now |is |will )*(?:wrote|writes|written|added|adds|created|creates|made|makes|saved|saves|opened|opens|deleted|removed|renamed|moved|installed|sent|copied|changed|edited|updated|downloaded|uploaded|writing|adding|creating|making|saving|opening|deleting|removing|renaming|moving|installing|sending|copying|editing)\b/i;

/** The reply says BMO did something on the computer, for a computer request (to catch "BMO wrote it!" with no action). */
export function claimsDone(replyText, userText) {
  return PC_ASK_RE.test(userText || '') && CLAIM_RE.test(replyText || '');
}
