// Bakgrunden i ruttöversikten (UI-37): vägarna ur OSM-elementen som appen redan
// hämtat för gränser och trafikljus, gatunamn och vyn för zoom och panorering.
// Ingen DOM, så att modulen kan testas i node.

const MAJOR = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/;

/** Vägar ur OSM-elementen i ruttens xy-plan: [{pts: [[x, y], …], major, name}]. */
export function roadLayer(elements, route) {
  const out = [];
  for (const e of elements || []) {
    if (e?.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
    const pts = e.geometry.filter(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon))
      .map(p => route.proj.toXY(p.lat, p.lon));
    if (pts.length < 2) continue;
    out.push({ pts, major: MAJOR.test(e.tags?.highway || ''), name: e.tags?.name || e.tags?.ref || '' });
  }
  return out;
}

/**
 * Gatunamn att skriva ut: ett per namn, de större först och sedan de längsta,
 * högst n. Varje namn sitter mitt på sin längsta delsträcka. [{name, x, y, angle, len}]
 */
export function streetLabels(roads, n = 6) {
  const by = new Map();
  for (const r of roads || []) {
    if (!r.name) continue;
    let best = null, len = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, ay] = r.pts[i - 1], [bx, by2] = r.pts[i];
      const d = Math.hypot(bx - ax, by2 - ay);
      len += d;
      if (!best || d > best.d) best = { d, ax, ay, bx, by: by2 };
    }
    if (!best) continue;
    let angle = Math.atan2(best.by - best.ay, best.bx - best.ax);
    if (angle > Math.PI / 2) angle -= Math.PI;
    else if (angle < -Math.PI / 2) angle += Math.PI;
    const cur = by.get(r.name) || { name: r.name, major: false, len: 0, seg: 0 };
    cur.major = cur.major || r.major;
    cur.len += len;
    if (best.d > cur.seg) Object.assign(cur, { seg: best.d, x: (best.ax + best.bx) / 2, y: (best.ay + best.by) / 2, angle });
    by.set(r.name, cur);
  }
  return [...by.values()]
    .sort((a, b) => (b.major - a.major) || (b.len - a.len))
    .slice(0, n)
    .map(({ name, x, y, angle, len }) => ({ name, x, y, angle, len }));
}

/** Vyn: skärm = k * bas + t. */
export const VIEW0 = Object.freeze({ k: 1, tx: 0, ty: 0 });

/** Zooma med faktorn f runt skärmpunkten (cx, cy); k hålls i [1, maxK]. */
export function zoomAt(v, f, cx, cy, w, h, maxK = 8) {
  const k = Math.min(maxK, Math.max(1, v.k * f));
  return clampView({ k, tx: cx - (cx - v.tx) * k / v.k, ty: cy - (cy - v.ty) * k / v.k }, w, h);
}

export function panBy(v, dx, dy, w, h) {
  return clampView({ ...v, tx: v.tx + dx, ty: v.ty + dy }, w, h);
}

/** Innehållet (0..k*w) får inte lämna mer än en tredjedel av ytan tom. */
export function clampView(v, w, h) {
  const m = 1 / 3;
  return {
    k: v.k,
    tx: Math.min(w * m, Math.max(w - v.k * w - w * m, v.tx)),
    ty: Math.min(h * m, Math.max(h - v.k * h - h * m, v.ty)),
  };
}
