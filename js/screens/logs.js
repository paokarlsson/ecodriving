// Skärmen Körloggar (Inställningar → Övrigt → Körloggar). Inga sidoeffekter vid import (UI-33).
import { sentLabel } from '../upload.js';
import { emptyState, listRow } from '../ui/components.js';
import { tripMeta, tripWhen } from '../summary.js';
import { fuelCurve, fuelTrips, fuelCurveLabel } from '../fuelcurve.js';
import { drawFuelCurve } from '../fuelcurvegraph.js';

let ctx = null;
let curvePts = [];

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
  renderFuelCurve(list);
  if (!list.length) { emptyState(ul, 'Inga körningar ännu. Varje körning sparas här.'); return; }
  // UI-36: en rad per körning; ett tryck öppnar sammanfattningen (skicka, JSON, radera)
  for (const e of list) {
    const meta = logMeta(e, { when: tripWhen(e.startedAt), sent: sentLabel(store.shared, e.id) });
    ul.appendChild(listRow({ title: e.title, meta, onClick: () => openTrip(e.id) }));
  }
}

/** B-04: grafen fart mot förbrukning ur alla sparade körningar (utan rullprov). Dold utan körningar. */
function renderFuelCurve(list) {
  const { $, logStore } = ctx;
  const card = $('logs-fuel-card'), canvas = $('logs-fuel-canvas'), note = $('logs-fuel-note');
  card.hidden = !list.length;
  if (!list.length) { curvePts = []; return; }
  const logs = list.filter(e => e.kind !== 'calibration').map(e => logStore.load(e.id)).filter(Boolean);
  curvePts = fuelCurve(logs);
  if (curvePts.length >= 2) {
    canvas.hidden = false;
    canvas.setAttribute('aria-label', fuelCurveLabel(curvePts));
    const n = fuelTrips(logs);
    note.textContent = `Ur ${n} ${n === 1 ? 'körning' : 'körningar'} med OBD-dosa. Kurvan blir säkrare ju mer du kör.`;
    drawFuelCurve(canvas, curvePts);
  } else {
    canvas.hidden = true;
    canvas.setAttribute('aria-label', '');
    note.textContent = 'Grafen visas när du har kört med OBD-dosa i några olika farter.';
  }
}

/** Ritar om grafen (t.ex. när skärmen vrids) om skärmen är öppen. */
export function redraw() {
  if (!ctx || ctx.$('logs').hidden || curvePts.length < 2) return;
  drawFuelCurve(ctx.$('logs-fuel-canvas'), curvePts);
}

/** Ritar om listan om skärmen är öppen (efter att en logg skickats). */
export function refresh() { if (ctx && !ctx.$('logs').hidden) enter(); }
