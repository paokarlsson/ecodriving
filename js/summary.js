// Återkopplingen i sammanfattningen efter en körning (UI-28): en rad per
// släpp-signal, inlärningen och jämförelsen med förra körningen till samma mål.
// Rena funktioner utan DOM, så att de kan testas.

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
