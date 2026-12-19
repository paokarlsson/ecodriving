// B-03: repliker som läses upp, för körvyn, sammanfattningen och körloggen.
// Ren modul utan DOM.

/** Högst så många repliker sparas per körning. */
export const SPOKEN_MAX = 300;

/** Lägger till en replik. t = sekunder sedan körstart. Tom text ignoreras. Samma text inom 2 s räknas som en. */
export function addSpoken(list, text, t, max = SPOKEN_MAX) {
  const s = String(text ?? '').trim();
  if (!list || !s) return list;
  const at = Math.max(0, Number(t) || 0);
  const last = list[list.length - 1];
  if (last && last.text === s && at - last.t < 2) return list;
  list.push({ t: at, text: s });
  if (list.length > max) list.splice(0, list.length - max);
  return list;
}

/** Sekunder sedan körstart: observationstid minus första observationens tid (0 före första positionen). */
export function spokenAt(t0, obsT) {
  return t0 == null || obsT == null ? 0 : Math.max(0, obsT - t0);
}

/** Repliker före första positionen loggas som 'say' vid den positionens tid t, så att loggens t0 blir första positionen. */
export function flushPendingSpoken(log, pending, t) {
  if (!pending?.length) return;
  for (const text of pending.splice(0)) log?.event(t, 'say', { text });
}

/** Logghändelser -> repliker: events med type 'say' ({t, text}). */
export function spokenFromEvents(events) {
  return (events || []).filter(e => e?.type === 'say' && e.text).map(e => ({ t: e.t ?? 0, text: String(e.text) }));
}

/** "m:ss" efter start (över en timme "h:mm:ss"). */
export function fmtSpokenAt(t) {
  const s = Math.max(0, Math.round(t || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Rader för listan: [{at, text}] i tidsordning. */
export function spokenRows(list) {
  return [...(list || [])].sort((a, b) => a.t - b.t).map(x => ({ at: fmtSpokenAt(x.t), text: x.text }));
}
