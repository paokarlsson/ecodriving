// Sammanfattning efter körningen (UI-28, UI-49). Inga sidoeffekter vid import (UI-33).
// Rena hjälpfunktioner finns i ../summary.js.
import { fmtDist } from '../format.js';
import { drawOverview } from '../mapview.js';
import { signalRows, learnText, compareText, findPrevious, backTarget } from '../summary.js';

let ctx = null;
let sumMap = null; // {route, marks}: minikartan, ritas om vid resize
let sumBack = null; // UI-49: målet för "Kör tillbaka" (startpunkten), eller null
let summaryLogId = null; // loggen som delningskortet skickar

/**
 * Sammanfattning efter körningen med återkoppling (UI-28): rutorna, en minikarta
 * med släpp-punkterna, vad appen lärde sig, jämförelse med förra körningen till
 * samma mål och en rad per signal (js/summary.js). Resten finns i den exporterade loggen.
 */
export function show(st, arrived = false, logId = null) {
  const { $, esc, store, logStore, driveSession, obdSummary, resetTo } = ctx;
  const plan = ctx.getPlan();
  const secs = st.endT != null && st.startT != null ? st.endT - st.startT : null;
  const mins = secs != null ? Math.max(0, Math.round(secs / 60)) : null;
  const free = !!plan?.free;
  $('sum-title').textContent = free ? 'Körning utan rutt' : plan?.sim ? (arrived ? 'Simulering: framme' : 'Simulering avslutad') : arrived ? 'Framme' : 'Körning avslutad';
  const rows = [
    [fmtDist(st.distance) || '0 m', 'körd sträcka'],
    [mins != null ? `${mins} min` : '–', 'tid'],
  ];
  if (st.signals) rows.push([`${st.followed} av ${st.signals}`, 'släpp-signaler följda']);
  else rows.push(['0', 'släpp-signaler']);
  // Sena signaler räknas som i listan (följd efter en sen signal), så att rutan och listan stämmer
  const sigs = signalRows(driveSession.signalLog);
  const lateN = driveSession.signalLog ? sigs.filter(r => r.outcome === 'late').length : st.late;
  if (lateN > 0) rows.push([String(lateN), lateN === 1 ? 'sen signal' : 'sena signaler']);
  if (st.brakeWarnings > 0) rows.push([String(st.brakeWarnings), 'bromsvarningar']);
  if (driveSession.obdUsed) {
    const o = obdSummary();
    if (o.fuelSavedL != null && o.fuelSavedL > 0) rows.push([`${Math.round(o.fuelSavedL * 1000)} ml`, 'bränsle sparat genom att rulla (uppskattat)']);
    else if (o.fuelL != null) rows.push([`${o.fuelL.toFixed(2).replace('.', ',')} l`, 'bränsle']);
  }
  $('sum-stats').innerHTML = rows.map(([b, t]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
  summaryLogId = logId;
  $('sum-share').hidden = !logId || !store.askShare;
  $('sum-share-btns').hidden = false;
  $('sum-share-done').hidden = true;
  // Återkopplingen per signal
  $('sum-signals').hidden = !sigs.length;
  $('sum-signal-list').innerHTML = sigs.map(r =>
    `<li class="sig-row ${r.outcome}"><span class="sig-dot" aria-hidden="true"></span>` +
    `<span class="sig-what">${esc(r.what)}</span><span class="sig-rt">${esc(r.reaction)}</span>` +
    `<span class="sig-out">${esc(r.text)}</span></li>`).join('');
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

/** Ritar om minikartan (vid resize) om sammanfattningen och kartan syns. */
export function redrawMap() {
  if (!ctx || !sumMap) return;
  const { $ } = ctx;
  if (!$('summary').hidden && !$('sum-map').hidden) drawOverview($('sum-map'), sumMap.route, [], null, sumMap.marks);
}

export function init(c) {
  ctx = c;
  const { $, store, toast, logStore, sendToDeveloper, resetTo, planRoute } = c;
  $('sum-done').addEventListener('click', () => resetTo('home'));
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
