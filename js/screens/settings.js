// Skärmen Inställningar (huvudlistan). Inga sidoeffekter vid import (UI-33).
// Undersidorna fordon, ljud, körstil och avancerat ligger i prefs.js; OBD-kortet ligger än så länge i app.js.
import { vehicleSummary, soundSummary, styleSummary, obdStatusSummary } from '../settingsummary.js';
import { readShared, deleteShared } from '../upload.js';
import { keysToWipe, WIPE_QUESTION } from '../wipe.js';
import { deleteRawDb } from '../rawstore.js';
import { bleSupported } from '../obd.js';

let ctx = null;

/** Raden Integritet och körningar. */
export function privacySummary({ askShare, anonId }) {
  return `Fråga efter körningen: ${askShare ? 'på' : 'av'} · ID ${anonId || '–'}`;
}

/** Länk till appen, utan frågor och fragment. */
export function shareLink(href) {
  const url = new URL(href);
  url.hash = '';
  url.search = '';
  return url.toString();
}

/** OBD-radens status på huvudsidan (anropas även när dosans läge ändras). Gör ingenting före init. */
export function renderObdRow() {
  if (!ctx) return;
  const { $, store, obdLink } = ctx;
  const el = $('set-obd-text');
  if (el) el.textContent = obdStatusSummary({ saved: store.obd, state: obdLink.state, name: obdLink.device?.name, ble: bleSupported() });
}

// Huvudsidan är en kort lista; varje rad öppnar en egen skärm (UI-29).
export function enter() {
  const { $, store, renderInstall, renderThemeSettings, profile, describeView, VEHICLE_NAMES } = ctx;
  renderInstall();
  $('set-share-link').hidden = true;
  renderThemeSettings();
  const p = profile(), s = store.settings;
  $('set-vehicle-text').textContent = vehicleSummary(p.vehicle, VEHICLE_NAMES);
  $('set-view-text').textContent = describeView(p.view);
  $('set-sound-text').textContent = soundSummary(s);
  $('set-style-text').textContent = styleSummary(s);
  renderObdRow();
  $('set-priv-text').textContent = privacySummary(store);
}

/**
 * ctx: { $, store, toast, show, obdLink, renderInstall, renderThemeSettings,
 * profile, describeView, VEHICLE_NAMES } från app.js. Binder skärmens lyssnare.
 */
export function init(c) {
  ctx = c;
  const { $, store, toast, show } = c;
  for (const [id, to] of [
    ['set-go-vehicle', 'settings-vehicle'], ['set-go-sound', 'settings-sound'], ['set-go-style', 'settings-style'],
    ['set-go-obd', 'settings-obd'], ['set-go-adv', 'settings-adv'], ['set-view', 'customize'],
    ['set-privacy', 'privacy'], ['set-logs', 'logs'], ['set-safety', 'welcome'],
  ]) $(id).addEventListener('click', () => show(to));

  $('set-app-share').addEventListener('click', async () => {
    const link = shareLink(location.href);
    const field = $('set-share-link');
    field.value = link;
    field.hidden = false;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Bromsfri körning', text: 'Appen som säger när du ska släppa gasen:', url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      toast('Länken är kopierad.');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      field.focus();
      field.select();
      toast('Markera länken och kopiera den.');
    }
  });

  $('set-reset').addEventListener('click', async () => {
    const s = readShared(store.shared);
    let keepShared = s.ids.length > 0;
    if (keepShared && confirm('Du har skickat körloggar till utvecklaren. Vill du ta bort dem från servern först? (Avbryt = behåll dem på servern; nycklarna för att ta bort dem senare sparas kvar i telefonen.)')) {
      try { await deleteShared(store.shared); store.shared = null; keepShared = false; }
      catch (e) { toast(e.message || 'Det gick inte att ta bort från servern. Inget är raderat.', true, 6000); return; }
    }
    if (!confirm(WIPE_QUESTION + (keepShared ? ' Nycklarna för det du har delat sparas, så att du kan ta bort det under Inställningar → Integritet och körningar.' : ''))) return;
    try { keysToWipe(Object.keys(localStorage), { keepShared }).forEach(k => localStorage.removeItem(k)); } catch { /* blockerad lagring */ }
    await deleteRawDb();
    location.reload();
  });
}
