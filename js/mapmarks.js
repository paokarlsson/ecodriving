// Markörer i kartorna (UI-37): form per måltyp och vilka kurvor som får etikett.
// Rena funktioner utan DOM, så att de går att testa i node.

/** Form per måltyp, så att målen skiljs åt även utan färg. */
export const KIND_SHAPE = {
  stop: 'octagon', give_way: 'triangle', limit: 'limit', roundabout: 'circle',
  curve: 'diamond', traffic_signals: 'signal',
};

export const shapeFor = kind => KIND_SHAPE[kind] || 'circle';

/** Etikett vid en kurva i översikten: rekommenderad fart i stället för radie. */
export const curveLabel = v => `kurva ${Math.round(v * 3.6)} km/h`;

/**
 * De max viktigaste kurvorna (lägst fart först). Kurvor inom minGap m från en
 * redan vald hoppas över. Returnerar [{s, text}].
 */
export function pickCurveLabels(curves, max = 4, minGap = 150) {
  const ok = (curves || []).filter(c => Number.isFinite(c?.v) && c.v > 0 && Number.isFinite(c?.s))
    .sort((a, b) => a.v - b.v || a.s - b.s);
  const out = [];
  for (const c of ok) {
    if (out.length >= max) break;
    if (out.some(o => Math.abs(o.s - c.s) < minGap)) continue;
    out.push({ s: c.s, text: curveLabel(c.v) });
  }
  return out;
}
