// Intent from the friend's own words (files and folders). Shared: pure, no Node or DOM.
// llama3.1:8b often forgets an action tag or adds one nobody asked for: see check-action.js.

// files: "write hello in ayyoub.txt", "what's in notes.md", "where is my cv"
export const FILE_NAME = String.raw`[\w .()-]{1,60}\.(?:txt|md)`;
export const WRITE_RE = new RegExp(String.raw`\b(?:write|add|put|append|type)\s+(.{1,300}?)\s+(?:in|into|to|on|inside|at the end of)\s+(?:the |my |that |this )?(?:file\s+(?:called |named )?)?["']?(${FILE_NAME}|that file|this file|the file|it)["']?(?:\s+file)?(?:\s+(?:on|in) (?:my |the )?\w+)?(?:\s+(?:too|as well|also|please|now))*\s*[.!?]*$`, 'i');
// "in that file, write hello" / "inside it add milk" (the file first)
export const WRITE_IN_RE = /\b(?:in|inside|into|to)\s+(?:that|this|the|my)?\s*(?:file|it)\s*,?\s*(?:please\s+|can you\s+|now\s+)*(?:write|add|put|type|append)\s+["']?(.{1,300}?)["']?\s*(?:please)?[.!?]*$/i;
export const READ_FILE_RE = /\b(?:read|show me|what(?:'?s| is) (?:in|inside)|what does|summari[sz]e|check|look at)\s+(?:me\s+)?(?:the |my |that |this )?(?:file\s+(?:called |named )?)?["']?([\w .()-]{1,60}\.(?:txt|md|csv|json|log|py|js|ts|html|css|c|cpp|h|java|sh|ya?ml|xml|tex|ini|toml|sql)|that file|this file|the file)\b/i;
export const FIND_RE = /\bwhere (?:is|are|did i (?:put|save)) (?:my |the )(.{2,40}?)(?:\s+(?:file|files|document))?\s*[?.!]*$|\b(?:find|locate|look for|search for) (?:my |the )?(.{1,40}? (?:folder|directory))\s*[?.!]*$|\b(?:find|locate|look for|search for) (?:my |the file |a file (?:called|named) |the document )(.{2,40}?)(?:\s+(?:file|document|on (?:my |the )?(?:computer|pc|laptop)))*\s*[?.!]*$|\bfind (?:the )?([\w .()-]{1,60}\.[a-z0-9]{2,5})\b/i;
// "create a new folder in my desktop and call it AU", "inside that folder, create a file called au.txt (and write hi in it)"
export const CREATE_RE = /\b(?:create|make)\s+(?:me\s+)?(?:a\s+|the\s+|an?other\s+)?(?:new\s+)?(file|folder|directory)\b(.*)$/i;
export const CREATE_NAME_RE = /\b(?:called|named|(?:and\s+)?(?:call|name) it|calling it|naming it)\s+["']?(.+?)["']?(?=\s+(?:on|in|inside|into|and|please)\b|\s*[.!?]*$)/i;
// "write that inside a new file and call it X", "save this in a file called X": BMO's last answer (or the words) in a new file
export const SAVE_NEW_RE = /\b(?:write|save|put|copy|paste|store|add)\s+(.{1,300}?)\s+(?:in|into|inside|to|as|on)\s+(?:a\s+new\s+|a\s+|new\s+)(?:text\s+|txt\s+|markdown\s+)?(file|note)\b(.*)$/i;
// Words that mean "what BMO just said" as a file's text
export const THAT_TEXT_RE = /^(?:that|this|it|them|that answer|this answer|the answer|your answer|what you (?:just )?said|that info(?:rmation)?|the info(?:rmation)?|the results?|that results?|those results|the news|that news|all (?:of )?(?:that|this|it))$/i;
export const CREATE_TEXT_RE = /\band\s+(?:write|put|add)\s+["']?(.{1,300}?)["']?\s+in(?:side)?(?:\s+it)?\s*(?:please)?[.!?]*$/i;

/** The folder the friend names: 'that folder' (the last one), 'desktop', 'AU', 'Desktop/AU', or '' (not said). */
export function whereFrom(text) {
  // "inside it, create..." only at the start ("...and write hi in it" is about the new file)
  if (/\b(?:in|inside|into|on|to)\s+(?:that|this|the same|the new|the last)\s+(?:folder|directory|one)\b|^\s*(?:(?:ok|okay|now|and|then),?\s+)*(?:in|inside|into)\s+it\b/i.test(text)) return 'that folder';
  const m = text.match(/\b(?:in|inside|into|on|to)\s+(?:my\s+|the\s+)?([\w~][\w.-]*(?:\/[\w.-]+)+|desktop|documents?|downloads?|bmo(?:'s)? folder|[\w][\w .-]{0,40}?\s+(?:folder|directory))(?=[\s.,!?]|$)/i);
  if (!m) return '';
  return m[1].replace(/\s+(?:folder|directory)$/i, '').replace(/^(the|my)\s+/i, '').trim();
}
export const NOT_FILES_RE = /\b(phone|keys?|wallet|glasses|car|bag|mom|dad|mother|father|friends?|cat|dog|remote|charger|money|shoes?|jacket|way|place|home)\b/i;
