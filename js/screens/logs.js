// Skärmen Körloggar (Inställningar → Övrigt → Körloggar). Inga sidoeffekter vid import (UI-33).
import { fmtDist } from '../format.js';
import { sentLabel } from '../upload.js';
import { emptyState, confirmButton } from '../ui/components.js';

let ctx = null;

/** Metaraden för en logg i listan, som ren text (escapas av anroparen). */
export function logMeta(e, { when, sent }) {
  const dist = e.kind === 'calibration' ? '' : (e.distanceM ? ` · ${fmtDist(e.distanceM)}` : '');
  return `${when}${dist} · ${e.samples} mätpunkter · ${e.events} händelser`
    + (e.raw ? ` · rådata: ${e.raw.gps} GPS, ${e.raw.motion} sensorvärden${e.raw.api ? `, ${e.raw.api} API-svar` : ''}` : '')
    + (sent ? ` · skickad ${sent}` : '');
}

/** ctx: { $, esc, toast, store, logStore, copyLog, downloadLog, shareLog, sendToDeveloper } från app.js. */
export function init(c) { ctx = c; }

export function enter() {
  const { $, esc, toast, store, logStore, copyLog, downloadLog, shareLog, sendToDeveloper } = ctx;
  $('logs-text-card').hidden = true;
  const ul = $('logs-list');
  ul.innerHTML = '';
  const list = logStore.list();
  if (!list.length) { emptyState(ul, 'Ingen data ännu. Varje körning sparas här.'); return; }
  for (const e of list) {
    const li = document.createElement('li');
    const when = new Date(e.startedAt).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
    const sent = sentLabel(store.shared, e.id);
    li.innerHTML = `<span class="log-title">${esc(e.title)}</span>
      <span class="log-meta">${esc(logMeta(e, { when, sent }))}</span>
      <span class="log-btns">
        <button class="btn small primary" data-a="copy">Kopiera för analys</button>
        <button class="btn small" data-a="file">Spara fil</button>
        ${navigator.canShare ? '<button class="btn small" data-a="share">Dela</button>' : ''}
        <button class="btn small ghost danger" data-a="del">Radera</button>
      </span>
      <span class="log-btns">
        <button class="btn small" data-a="send-gps">Skicka med GPS</button>
        <button class="btn small" data-a="send-nogps">Skicka utan GPS</button>
      </span>`;
    li.querySelectorAll('button[data-a]:not([data-a="del"])').forEach(b => b.addEventListener('click', async () => {
      const log = logStore.load(e.id);
      if (!log) { toast('Loggen gick inte att läsa.', true); return; }
      const a = b.dataset.a;
      if (a === 'copy') copyLog(log);
      if (a === 'file') downloadLog(log);
      if (a === 'share') shareLog(log);
      if (a === 'send-gps' || a === 'send-nogps') sendToDeveloper(log, a === 'send-gps', b);
    }));
    confirmButton(li.querySelector('[data-a="del"]'), {
      confirmText: 'Tryck igen för att radera',
      onConfirm: () => { logStore.remove(e.id); enter(); },
    });
    ul.appendChild(li);
  }
}

/** Ritar om listan om skärmen är öppen (efter att en logg skickats). */
export function refresh() { if (ctx && !ctx.$('logs').hidden) enter(); }
