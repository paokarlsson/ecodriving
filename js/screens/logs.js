// Skärmen Körloggar (Inställningar → Övrigt → Körloggar). Inga sidoeffekter vid import (UI-33).
import { sentLabel } from '../upload.js';
import { emptyState, listRow } from '../ui/components.js';
import { tripMeta, tripWhen } from '../summary.js';

let ctx = null;

/** Metaraden för en körning i listan, som ren text (listRow lägger in den som text). UI-36: datum, sträcka, signaler. */
export function logMeta(e, { when, sent }) {
  const m = e.kind === 'calibration' ? when : tripMeta(e, when);
  return m + (sent ? ` · skickad ${sent}` : '');
}

/** ctx: { $, store, logStore, openTrip } från app.js. */
export function init(c) { ctx = c; }

export function enter() {
  const { $, store, logStore, openTrip } = ctx;
  $('logs-text-card').hidden = true;
  const ul = $('logs-list');
  ul.innerHTML = '';
  const list = logStore.list();
  if (!list.length) { emptyState(ul, 'Inga körningar ännu. Varje körning sparas här.'); return; }
  // UI-36: en rad per körning; ett tryck öppnar sammanfattningen (skicka, JSON, radera)
  for (const e of list) {
    const meta = logMeta(e, { when: tripWhen(e.startedAt), sent: sentLabel(store.shared, e.id) });
    ul.appendChild(listRow({ title: e.title, meta, onClick: () => openTrip(e.id) }));
  }
}

/** Ritar om listan om skärmen är öppen (efter att en logg skickats). */
export function refresh() { if (ctx && !ctx.$('logs').hidden) enter(); }
