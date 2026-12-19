// Sammanfattning efter körningen (UI-28, UI-49). Inga sidoeffekter vid import (UI-33).
// Rena hjälpfunktioner finns i ../summary.js.
import { drawOverview } from '../mapview.js';
import { signalRows, learnText, compareText, findPrevious, backTarget, statRows, tripWhen } from '../summary.js';
import { sentLabel } from '../upload.js';
import { confirmButton } from '../ui/components.js';
import { spokenRows, spokenFromEvents } from '../speechlog.js';

let ctx = null;
let sumMap = null; // {route, marks}: minikartan, ritas om vid resize
let sumBack = null; // UI-49: målet för "Kör tillbaka" (startpunkten), eller null
let summaryLogId = null; // loggen som delningskortet skickar
let historyId = null; // UI-36: körningen som öppnats från Mina körningar, annars null

/**
 * Sammanfattning efter körningen med återkoppling (UI-28): rutorna, en minikarta
 * med släpp-punkterna, vad appen lärde sig, jämförelse med förra körningen till
 * samma mål och en rad per signal (js/summary.js). Resten finns i den exporterade loggen.
 */
export function show(st, arrived = false, logId = null) {
  const { $, esc, store, logStore, driveSession, obdSummary, resetTo } = ctx;
  const plan = ctx.getPlan();
  const free = !!plan?.free;
  $('sum-title').textContent = free ? 'Körning utan rutt' : plan?.sim ? (arrived ? 'Simulering: framme' : 'Simulering avslutad') : arrived ? 'Framme' : 'Körning avslutad';
  // Sena signaler räknas som i listan (följd efter en sen signal), så att rutan och listan stämmer
  const sigs = signalRows(driveSession.signalLog);
  const lateN = driveSession.signalLog ? sigs.filter(r => r.outcome === 'late').length : st.late;
  const rows = statRows(st, lateN);
  if (driveSession.obdUsed) {
    const o = obdSummary();
    if (o.fuelSavedL != null && o.fuelSavedL > 0) rows.push([`${Math.round(o.fuelSavedL * 1000)} ml`, 'bränsle sparat genom att rulla (uppskattat)']);
    else if (o.fuelL != null) rows.push([`${o.fuelL.toFixed(2).replace('.', ',')} l`, 'bränsle']);
  }
  $('sum-stats').innerHTML = rows.map(([b, t]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
  summaryLogId = logId;
  historyId = null;
  $('sum-dev').hidden = true;
  $('sum-delete').hidden = true;
  $('sum-share-never').hidden = false;
  $('sum-share-q').textContent = 'Vill du skicka körningen till utvecklaren?';
  $('sum-share').hidden = !logId || !store.askShare;
  $('sum-share-btns').hidden = false;
  $('sum-share-done').hidden = true;
  // Återkopplingen per signal
  $('sum-signals').hidden = !sigs.length;
  $('sum-signal-list').innerHTML = sigs.map(r =>
    `<li class="sig-row ${r.outcome}"><span class="sig-dot" aria-hidden="true"></span>` +
    `<span class="sig-what">${esc(r.what)}</span><span class="sig-rt">${esc(r.reaction)}</span>` +
    `<span class="sig-out">${esc(r.text)}</span></li>`).join('');
  renderSaid(driveSession.spoken);
  const lt = learnText(driveSession.coastUsed ?? 0, !!plan?.sim);
  $('sum-learn').hidden = !lt;
  $('sum-learn').textContent = lt || '';
  // Jämförelse med förra körningen till samma mål (inte fri körning, simulering
  // eller "Tillbaka till start", vars namn är detsamma för alla startpunkter)
  const destName = plan?.free || plan?.dest?.back ? null : driveSession.log?.meta?.dest?.name;
  const prev = findPrevious(logStore.list(), destName, logId);
  const ct = compareText(st, prev ? logStore.load(prev.id)?.stats ?? null : null);
  $('sum-compare').hidden = !ct;
  $('sum-compare').textContent = ct || '';
  const showMap = !!plan?.route && !free && sigs.length > 0;
  $('sum-map').hidden = !showMap;
  $('sum-map-key').hidden = !showMap;
  // UI-49: "Kör tillbaka" när körningen hade en rutt och startpunkten är känd
  const lo = driveSession.lastObs;
  sumBack = backTarget(plan, lo ? { lat: lo.lat, lon: lo.lon } : null);
  $('sum-back').hidden = !sumBack;
  resetTo('home');
  ctx.show('summary');
  // Kartan ritas när canvasen syns och har fått sin storlek
  if (showMap) {
    const m = sumMap = { route: plan.route, marks: sigs.map(r => ({ s: r.s, outcome: r.outcome })) };
    requestAnimationFrame(() => drawOverview($('sum-map'), m.route, [], null, m.marks));
  } else sumMap = null;
}

/** B-03: listan "Det här sades" med tid efter start. */
function renderSaid(list) {
  const { $, esc } = ctx;
  const rows = spokenRows(list);
  $('sum-said').hidden = !rows.length;
  $('sum-said-list').innerHTML = rows.map(r => `<li><span class="said-at">${esc(r.at)}</span><span>${esc(r.text)}</span></li>`).join('');
}

/**
 * UI-36: sammanfattningen för en sparad körning (från Mina körningar): rutorna,
 * datumet, Skicka till utvecklaren, För utvecklare (JSON) och Radera körningen.
 * Visas ovanpå hemmet/listan, så Tillbaka och Klar går dit.
 */
export function showLog(id) {
  const { $, esc, store, logStore } = ctx;
  const e = logStore.list().find(x => x.id === id);
  const log = e && logStore.load(id);
  if (!e || !log) { ctx.toast('Körningen gick inte att läsa.', true); return; }
  historyId = summaryLogId = id;
  sumMap = null; sumBack = null;
  $('sum-title').textContent = e.title;
  $('sum-stats').innerHTML = statRows(log.stats || { distance: e.distanceM }).map(([b, t]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
  for (const k of ['sum-map', 'sum-map-key', 'sum-learn', 'sum-signals', 'sum-back']) $(k).hidden = true;
  $('sum-compare').hidden = false;
  $('sum-compare').textContent = tripWhen(e.startedAt);
  renderSaid(spokenFromEvents(log.events));
  const sent = sentLabel(store.shared, id);
  $('sum-share').hidden = false;
  $('sum-share-never').hidden = true;
  $('sum-share-q').textContent = 'Skicka till utvecklaren';
  $('sum-share-btns').hidden = !!sent;
  $('sum-share-done').hidden = !sent;
  if (sent) $('sum-share-done').textContent = `Skickad ${sent}.`;
  $('sum-dev').hidden = false;
  $('sum-dev').open = false;
  $('sum-json').value = '';
  $('sum-delete').hidden = false;
  ctx.show('summary');
}

/** Ritar om minikartan (vid resize) om sammanfattningen och kartan syns. */
export function redrawMap() {
  if (!ctx || !sumMap) return;
  const { $ } = ctx;
  if (!$('summary').hidden && !$('sum-map').hidden) drawOverview($('sum-map'), sumMap.route, [], null, sumMap.marks);
}

export function init(c) {
  ctx = c;
  const { $, store, toast, logStore, sendToDeveloper, resetTo, planRoute, copyLog, downloadLog } = c;
  $('sum-done').addEventListener('click', () => { if (historyId) c.back(); else resetTo('home'); });

  // UI-36: För utvecklare (JSON) och Radera körningen, bara för sparade körningar
  const current = () => {
    const log = summaryLogId && logStore.load(summaryLogId);
    if (!log) toast('Loggen gick inte att läsa.', true);
    return log;
  };
  $('sum-dev').addEventListener('toggle', () => {
    if (!$('sum-dev').open || $('sum-json').value) return;
    const log = summaryLogId && logStore.load(summaryLogId);
    $('sum-json').value = log ? JSON.stringify(log.toJSON(), null, 1) : '';
  });
  $('sum-copy').addEventListener('click', () => { const log = current(); if (log) copyLog(log); });
  $('sum-file').addEventListener('click', () => { const log = current(); if (log) downloadLog(log); });
  confirmButton($('sum-delete'), {
    confirmText: 'Tryck igen för att radera',
    onConfirm: () => {
      if (!historyId) return;
      logStore.remove(historyId);
      historyId = summaryLogId = null;
      c.back();
      toast('Körningen är raderad.');
    },
  });
  // UI-49: planera rutten från nuvarande position till startpunkten och öppna översikten
  $('sum-back').addEventListener('click', () => {
    const d = sumBack;
    if (!d) return;
    sumBack = null;
    resetTo('home');
    planRoute(d);
  });

  // Frivillig delning av körningen som just slutade. Kortet förklarar vad som
  // skickas, så knappen räcker som svar och ingen extra fråga visas.
  for (const [id, gps] of [['sum-send-gps', true], ['sum-send-nogps', false]]) {
    $(id).addEventListener('click', async () => {
      const log = summaryLogId && logStore.load(summaryLogId);
      if (!log) { toast('Loggen gick inte att läsa.', true); return; }
      const ok = await sendToDeveloper(log, gps, $(id), { ask: false });
      if (!ok) return;
      $('sum-share-btns').hidden = true;
      $('sum-share-done').textContent = `Skickad ${gps ? 'med' : 'utan'} GPS. Tack!`;
      $('sum-share-done').hidden = false;
    });
  }
  $('sum-share-never').addEventListener('click', () => {
    store.askShare = false;
    $('sum-share').hidden = true;
    toast('Appen frågar inte längre. Det går att ändra under Inställningar → Integritet och körningar.', false, 6000);
  });
}
