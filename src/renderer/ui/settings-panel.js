// Settings panel (Ctrl+, or the "settings" link): name, home city, model, voice, speed,
// toggles. Changes apply and save right away (main keeps them in settings.json).

const $ = (id) => document.getElementById(id);

/**
 * @param {{ voice, sfx, modules, brain: () => object, refreshBrain: () => Promise<object>,
 *           onChange: (settings) => void, testVoice: () => void, toggleVoice: () => void, toggleSfx: () => void }} deps
 */
export function createSettingsPanel(deps) {
  const panel = $('settings');
  const el = {
    name: $('set-name'), city: $('set-city'), citySave: $('set-city-save'), cityStatus: $('set-city-status'),
    model: $('set-model'), modelNote: $('set-model-note'), voice: $('set-voice'), test: $('set-voice-test'),
    rate: $('set-rate'), rateOut: $('set-rate-out'), voiceOn: $('set-voice-on'), sfxOn: $('set-sfx-on'), tray: $('set-tray'), alerts: $('set-alerts'),
  };
  let current = null; // last settings from main
  let lastFocus = null;

  async function save(patch) {
    current = await window.bmo.settings.set(patch);
    deps.onChange(current);
    return current;
  }

  function note(node, text, kind = '') {
    node.textContent = text;
    node.className = `set-note ${kind}`;
  }

  async function fill() {
    current = await window.bmo.settings.get();
    el.name.value = current.name;
    el.city.value = deps.modules.homeCity || '';
    note(el.cityStatus, deps.modules.homeCity ? '' : 'BMO does not know your city yet.');

    const brain = await deps.refreshBrain();
    const models = brain.models || [];
    el.model.innerHTML = '';
    el.model.append(new Option(`Automatic${brain.ok && !current.model ? ` (${brain.model})` : ''}`, ''));
    for (const m of models) el.model.append(new Option(m, m));
    el.model.value = models.includes(current.model) ? current.model : '';
    el.model.disabled = !!current.modelForced || !models.length;
    if (current.modelForced) note(el.modelNote, `Set by BMO_MODEL=${current.modelForced}.`);
    else if (!brain.ok && !models.length) note(el.modelNote, 'Ollama is not reachable.', 'bad');
    else if (current.model && !models.includes(current.model)) note(el.modelNote, `${current.model} is not installed anymore, using ${brain.model}.`, 'bad');
    else note(el.modelNote, '');

    el.voice.innerHTML = '';
    const voices = current.voices.some((v) => v.id === current.voice)
      ? current.voices
      : [{ id: current.voice, label: current.voice }, ...current.voices];
    for (const v of voices) el.voice.append(new Option(v.label, v.id));
    el.voice.value = current.voice;
    el.voice.disabled = el.test.disabled = !deps.voice.available;

    el.rate.value = current.rate;
    showRate();
    el.voiceOn.checked = deps.voice.enabled;
    el.voiceOn.disabled = !deps.voice.available;
    el.sfxOn.checked = deps.sfx.enabled;
    el.tray.checked = current.closeToTray;
    el.alerts.checked = current.alerts !== false;
  }

  const showRate = () => {
    const r = Number(el.rate.value);
    el.rateOut.textContent = r === 0 ? 'normal' : `${r > 0 ? '+' : ''}${r}%`;
  };

  async function saveCity() {
    const city = el.city.value.trim();
    if (!city || city === deps.modules.homeCity) return;
    el.citySave.disabled = true;
    note(el.cityStatus, 'Looking for it...');
    try {
      const w = await deps.modules.setHome(city);
      el.city.value = deps.modules.homeCity;
      note(el.cityStatus, `Found it: ${w.place}${w.country ? `, ${w.country}` : ''} (${w.temp}°C, ${w.desc}).`, 'good');
    } catch (err) {
      note(el.cityStatus, /not found/.test(err.message) ? `BMO cannot find "${city}" on the map.` : 'The weather service is not answering.', 'bad');
    } finally {
      el.citySave.disabled = false;
    }
  }

  el.name.addEventListener('change', () => save({ name: el.name.value.trim() }));
  el.citySave.addEventListener('click', saveCity);
  el.city.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveCity(); } });
  el.model.addEventListener('change', async () => {
    await save({ model: el.model.value });
    await fill(); // shows the model actually in use
  });
  el.voice.addEventListener('change', async () => { await save({ voice: el.voice.value }); deps.testVoice(); });
  el.rate.addEventListener('input', showRate);
  el.rate.addEventListener('change', async () => { await save({ rate: Number(el.rate.value) }); deps.testVoice(); });
  el.test.addEventListener('click', () => deps.testVoice());
  el.voiceOn.addEventListener('change', () => { if (el.voiceOn.checked !== deps.voice.enabled) deps.toggleVoice(); });
  el.sfxOn.addEventListener('change', () => { if (el.sfxOn.checked !== deps.sfx.enabled) deps.toggleSfx(); });
  el.tray.addEventListener('change', () => save({ closeToTray: el.tray.checked }));
  el.alerts.addEventListener('change', () => save({ alerts: el.alerts.checked }));
  $('settings-form').addEventListener('submit', (e) => e.preventDefault());

  function open() {
    if (!panel.hidden) return;
    lastFocus = document.activeElement;
    panel.hidden = false;
    fill().catch((err) => console.warn('[BMO] settings:', err));
    el.name.focus();
  }

  function close() {
    if (panel.hidden) return;
    if (document.activeElement === el.name) save({ name: el.name.value.trim() }); // not blurred yet
    panel.hidden = true;
    (lastFocus?.isConnected ? lastFocus : $('chat-input')).focus();
  }

  $('settings-close').addEventListener('click', close);
  panel.addEventListener('pointerdown', (e) => { if (e.target === panel) close(); }); // click outside the card
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });

  return {
    open,
    close,
    toggle: () => (panel.hidden ? open() : close()),
    get isOpen() { return !panel.hidden; },
  };
}
