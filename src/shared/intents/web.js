// Intent from the friend's own words (questions BMO looks up on the web). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

// "look up X", "find out X", "check online X": BMO reads the web and answers (search/google opens the browser)
export const LOOKUP_RE = /\b(?:look (?:it |that |this )?up|find out|check online|check on the internet|search (?:it )?online and tell me|search (?:on |in )?(?:the )?(?:internet|web|online)(?: for| about)?|search (?:about|for)|find (?:me )?(?:info|information|details) (?:on|about)|look for (?:info|information) (?:on|about))\b\s*(.{0,160})$/i;
// questions about now that the model can't know (checked after weather)
export const MONEY_WORDS = 'dollars?|euros?|dirhams?|pounds?|yen|yuan|francs?|riyals?|rupees?|pesos?|dinars?|bitcoin|btc|ethereum|eth|dogecoin|solana|gold|oil';
export const WEB_Q_RE = new RegExp([
  String.raw`\b(?:latest|any|today'?s|the) news\b|\bnews (?:about|on|in|from|today)\b|\bheadlines\b`,
  String.raw`\bwho (?:won|wins|is winning|scored|beat|lost)\b|\bdid (?:\S+ ){1,4}(?:win|lose|lost|beat|score|draw)\b`,
  String.raw`\bwhat(?:'?s| is| was) the (?:score|result|final score)\b|\b(?:score|result) of (?:the )?(?:match|game|final)\b`,
  String.raw`\b(?:exchange rate|stock price|share price)\b|\b(?:${MONEY_WORDS}) (?:rate|price)\b|\bprice of (?:a |one |the )?(?:${MONEY_WORDS})\b`,
  String.raw`\bhow much (?:is|are|does|do) (?:a |one |the |\d[\d.,]* )?(?:${MONEY_WORDS})\b|\b\d[\d.,]*\s*(?:${MONEY_WORDS})\s+(?:in|to|into)\s+\w`,
  String.raw`\bconvert\b.*\b(?:${MONEY_WORDS})\b`,
  String.raw`\bwho is the (?:current|new)\b|\bwhat happened (?:to|with|in|at|today|yesterday|last night)\b|\bwhen (?:is|does|will) the next\b`,
  // rankings and "now" facts the model's old memory gets wrong
  String.raw`\b(?:top|best) \d+\b|\bmost (?:popular|used|common|downloaded|expensive|powerful|famous)\b|\brank(?:ing|ings|ed)\b|\b(?:latest|newest) (?:version|release|update|model)\b|\bcurrent (?:version|president|ceo|champion|price|leader|prime minister|king|world record)\b|\bin 20[2-3]\d\b|\bthis year\b|\bnowadays\b|\bthese days\b`,
].join('|'), 'i');
// "search on the internet about it", "look it up", "google that": nothing to search but "it".
export const VAGUE_WORDS = /\b(you|can|could|would|please|search|look|it|that|this|them|up|on|in|the|internet|web|online|about|for|find|out|info|information|more|bmo|and|tell|me|go|ahead|try|check|then|so|ok|okay|just|do|google)\b/gi;

/** True when a look-up request only points back at the last question ("search about it"). */
export function isVagueLookup(text) {
  return /\b(it|that|this|them)\b/i.test(text) && !text.replace(VAGUE_WORDS, ' ').replace(/[^\p{L}\p{N}]+/gu, '').length;
}
