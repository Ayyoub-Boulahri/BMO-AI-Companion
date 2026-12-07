// The clipboard: read what the friend copied, copy BMO's answer.
const { clipboard } = require('electron');

// ---------- clipboard ----------

// Electron 45's clipboard API is async (W3C style): readText()/writeText()/has() return Promises.

/** -> { ok, kind: 'clipboard', text, image, label } */
async function clipboardRead() {
  const text = String(await clipboard.readText() || '').trim();
  const image = !text && (await clipboard.has('image/png').catch(() => false));
  return { ok: true, kind: 'clipboard', text: text.slice(0, 1500), cut: text.length > 1500, image, label: text ? `${text.length} characters` : image ? 'a picture' : 'empty' };
}

async function clipboardWrite(text) {
  text = String(text || '').slice(0, 5000);
  if (!text.trim()) return { ok: false, error: 'nothing to copy' };
  await clipboard.writeText(text);
  return { ok: true, kind: 'clipboard', label: text.length > 40 ? `${text.slice(0, 40)}...` : text };
}

module.exports = { clipboardRead, clipboardWrite };
