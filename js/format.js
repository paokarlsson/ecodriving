// Bromsfri körning – formatering av texter i gränssnittet (ren, testbar).

/** Avstånd som "40 m", "150 m", "1,2 km", "12 km"; tom text för saknat värde. */
export function fmtDist(m) {
  if (m == null || !Number.isFinite(m)) return '';
  if (m >= 1000) return (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace('.', ',') + ' km';
  if (m >= 100) return Math.round(m / 10) * 10 + ' m';
  return Math.max(0, Math.round(m / 5) * 5) + ' m';
}

/** Raden under en sökträff: "Gata · 1,2 km". Inget avstånd under 50 m. */
export function searchMeta(kind, distance) {
  const d = distance != null && Number.isFinite(distance) && distance >= 50 ? fmtDist(distance) : null;
  return [kind, d].filter(Boolean).join(' · ');
}

/** Texten i träfflistan när sökningen misslyckas. */
export function searchErrorText(err) {
  if (err?.code === 'key' || err?.code === 'quota') return err.message;
  return 'Ingen kontakt med söktjänsten';
}
