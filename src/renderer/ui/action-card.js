// The small card top-left of the screen: what BMO just did on the computer or the web.
// Notes, files and screenshots show their folder when clicked, web answers open their source.
const CARD_MS = 6000;
const $ = (id) => document.getElementById(id);

/** -> card({ kind, title, label, file?, link?, bad? }) */
export function createActionCard() {
  let hideTimer = null;
  return function card({ kind, title, label, file, link, bad = false }) {
    const el = $('pc-card');
    $('pc-icon').innerHTML = ICONS[kind] || ICONS.app;
    $('pc-title').textContent = title;
    $('pc-label').textContent = label || '';
    el.title = file ? 'Show in folder' : link ? 'Open the source' : label || '';
    el.classList.toggle('clickable', !!(file || link));
    el.classList.toggle('bad', bad);
    el.onclick = file ? (e) => { e.stopPropagation(); window.bmo.pc.reveal(file); }
      : link ? (e) => { e.stopPropagation(); window.bmo.web.open(link); } : null;
    el.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { el.hidden = true; }, CARD_MS);
  };
}

/** 24x24 line icons for the card. */
const ICONS = {
  app: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18M6 6h.01M8.5 6h.01"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  url: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>',
  screenshot: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  battery: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10.5v3M6 10v4M9 10v4M12 10v4"/>',
  status: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M6 12l3-3 3 2 4-4"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/><circle cx="17" cy="17" r="3.2" fill="var(--screen, #b8f0c8)"/><path d="M19.3 19.3L22 22"/>',
  close: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>',
  file: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/>',
  find: '<path d="M6 3h9l4 4v6"/><path d="M6 3v18h6"/><circle cx="16.5" cy="16.5" r="3.5"/><path d="M19 19l2.5 2.5"/>',
  newfolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/>',
};
