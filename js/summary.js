// Återkopplingen i sammanfattningen efter en körning (UI-28): en rad per
// släpp-signal, inlärningen och jämförelsen med förra körningen till samma mål.
// Rena funktioner utan DOM, så att de kan testas.

import { haversine } from './geo.js';
import { fmtDist } from './format.js';

/** Utfall per signal: 'followed' | 'late' | 'missed' | 'open' */
export function signalOutcome(sig) {
  if (sig.followed === true) return sig.late ? 'late' : 'followed';
  if (sig.followed === false) return 'missed';
  return 'open'; // körningen slutade innan fönstret gick ut
}

export const OUTCOME_TEXT = { followed: 'Följd', late: 'Följd, sen signal', missed: 'Gasen släpptes inte', open: 'Ej avgjord' };

const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

/** sigs: [{id, label, kind, targetKmh, s, late, brakeNeeded, followed, afterS}] -> rader för listan */
export function signalRows(sigs) {
  return (sigs || []).map((g, i) => {
    const o = signalOutcome(g);
    const rt = g.afterS != null && o !== 'missed' ? `${g.afterS.toFixed(1).replace('.', ',')} s` : '';
    return {
      n: i + 1,
      what: Math.round(g.targetKmh) > 0 ? `${cap(g.label || 'Mål')} ${Math.round(g.targetKmh)} km/h` : cap(g.label || 'Målet'),
      outcome: o,
      text: OUTCOME_TEXT[o] + (g.brakeNeeded ? ' · broms kan ha behövts' : ''),
      reaction: rt,
      s: g.s,
    };
  });
}

/** Inlärningsraden. used = antal rullningar som användes, sim = simulering (ingen inlärning). */
export function learnText(used, sim) {
  if (sim) return null;
  if (!used) return 'Ingen rullning kunde användas för inlärning den här gången.';
  return `Appen lärde sig av ${used} ${used === 1 ? 'rullning' : 'rullningar'} hur bilen rullar.`;
}

/** Jämförelse med förra körningen till samma mål. cur/prev = {followed, signals} | null */
export function compareText(cur, prev) {
  if (!prev || !prev.signals || !cur?.signals) return null;
  const a = Math.round(100 * (cur.followed || 0) / cur.signals), b = Math.round(100 * (prev.followed || 0) / prev.signals);
  const d = a - b;
  return d === 0 ? `Lika som förra gången hit (${a} % följda).`
    : `${a} % följda, ${d > 0 ? 'upp' : 'ned'} från ${b} % förra gången hit.`;
}

/** Förra körningen till samma mål i logStore.list() (nyast först), utom den aktuella. */
export function findPrevious(list, destName, currentId) {
  if (!destName) return null;
  return (list || []).find(e => e.id !== currentId && e.kind === 'drive' && e.title === destName) || null;
}

// UI-49: knappen "Kör tillbaka" planerar en rutt till körningens startpunkt.
export const BACK_NAME = 'Tillbaka till start';
export const BACK_MIN_M = 200; // närmare än så: ingen poäng att köra tillbaka

const isPos = p => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon);

/**
 * Startpunkten att köra tillbaka till, eller null. plan = körningens plan
 * (startpunkten i plan.origin, som ligger kvar när rutten planeras om; äldre
 * planer utan origin faller tillbaka på plan.apiRoute.from), here = {lat, lon} | null (senaste GPS).
 * Ingen knapp vid fri körning, simulering, förhandsvisning, okänd start eller
 * när man redan är närmare startpunkten än BACK_MIN_M.
 */
export function backTarget(plan, here = null) {
  if (!plan || plan.free || plan.sim || plan.preview) return null;
  const f = isPos(plan.origin) ? plan.origin : plan.apiRoute?.from;
  if (!isPos(f)) return null;
  if (isPos(here) && haversine(here.lat, here.lon, f.lat, f.lon) < BACK_MIN_M) return null;
  return { name: BACK_NAME, lat: f.lat, lon: f.lon, back: true };
}

// ---------- Mina körningar (UI-36) ----------

/** Raderna i Mina körningar: bara riktiga körningar (drive/free), nyast först, högst n. */
export function tripsForHome(list, n = 3) {
  return (Array.isArray(list) ? list : []).filter(e => e && (e.kind === 'drive' || e.kind === 'free')).slice(0, n);
}

/** Ska Hem visa raden "Alla körningar"? Bara under listan med riktiga körningar
 *  (UI-36: sparade rullprov/inspelningar ensamma ger ingen lös rad utan rubrik). */
export function showAllTripsRow(all, list) {
  const n = Array.isArray(all) ? all.length : 0;
  return list.length > 0 && n > list.length;
}

/** "19 dec. 14:05 · 9,3 km · 80 % av signalerna följda". when = färdigformaterat datum. */
export function tripMeta(e, when) {
  const parts = [when];
  const d = fmtDist(e.distanceM);
  if (d && e.distanceM > 0) parts.push(d);
  if (e.signals > 0 && e.followed != null) parts.push(`${Math.round(100 * e.followed / e.signals)} % av signalerna följda`);
  return parts.join(' · ');
}

/** Rutorna i sammanfattningen ur stats, som [värde, text] (delas av show och showLog). */
export function statRows(st, lateN = st?.late ?? 0) {
  const secs = st?.endT != null && st?.startT != null ? st.endT - st.startT : null;
  const rows = [
    [fmtDist(st?.distance) || '0 m', 'körd sträcka'],
    [secs != null ? `${Math.max(0, Math.round(secs / 60))} min` : '–', 'tid'],
  ];
  if (st?.signals) rows.push([`${st.followed} av ${st.signals}`, 'släpp-signaler följda']);
  else rows.push(['0', 'släpp-signaler']);
  if (lateN > 0) rows.push([String(lateN), lateN === 1 ? 'sen signal' : 'sena signaler']);
  if (st?.brakeWarnings > 0) rows.push([String(st.brakeWarnings), 'bromsvarningar']);
  return rows;
}

/** Datum och tid för listorna (sv-SE), t.ex. "19 dec. 14:05". */
export function tripWhen(ms) {
  return new Date(ms).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
