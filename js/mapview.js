// Enkel vektorkarta på canvas: ruttöversikt och vriden körkarta.
// Ingen kartbakgrund (inga tiles) – bara rutten, fartmålen och trafikljusen.
// Markörerna (UI-37) har en form per måltyp (js/mapmarks.js), start är ett A
// och målet en flagga.

/** Kurvor snävare än så här får radien utskriven på kartan (m). */
export const TIGHT_RADIUS = 100;

// Färger ur CSS-variablerna (UI-35): måltyperna är --kind-* per tema, skyltarna --sign-*.
import { tok, kindColor, KIND_VAR } from './theme.js';
import { shapeFor, pickCurveLabels } from './mapmarks.js';
export { KIND_VAR };

function setup(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

/** Hela rutten inpassad i canvasen, norr upp. */
/**
 * marks = [{s, outcome}]: släpp-punkter i sammanfattningen (UI-28), färgade som
 * listan: följd = rulla, sent släpp = snart, gasen släpptes inte = över, ej avgjord = grå.
 */
export function drawOverview(canvas, route, targets, curves = null, marks = null, signals = null) {
  const { g, w, h } = setup(canvas);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < route.n; i++) {
    minX = Math.min(minX, route.X[i]); maxX = Math.max(maxX, route.X[i]);
    minY = Math.min(minY, route.Y[i]); maxY = Math.max(maxY, route.Y[i]);
  }
  const pad = 22;
  const sc = Math.min((w - 2 * pad) / Math.max(1, maxX - minX), (h - 2 * pad) / Math.max(1, maxY - minY));
  const ox = (w - (maxX - minX) * sc) / 2, oy = (h - (maxY - minY) * sc) / 2;
  const P = (x, y) => [ox + (x - minX) * sc, h - (oy + (y - minY) * sc)];
  drawRoute(g, route, P, 0, route.n - 1, tok('--route'), 5);
  const [sx, sy] = P(route.X[0], route.Y[0]);
  const [ex, ey] = P(route.X[route.n - 1], route.Y[route.n - 1]);
  if (marks) {
    drawTargets(g, route, targets, P);
    // I sammanfattningen får start (ring) och mål (kvadrat) egna former, så att
    // de inte förväxlas med de runda signalprickarna
    ring(g, sx, sy, 7, tok('--accent'), tok('--bg'));
    square(g, ex, ey, 7, tok('--fg'), tok('--bg'));
    const col = { followed: tok('--state-rulla'), late: tok('--state-snart'), missed: tok('--state-over'), open: tok('--muted') };
    for (const m of marks) {
      const [x, y] = P(...xyAtIndex(route, m.s));
      dot(g, x, y, 6, col[m.outcome] || col.open, tok('--bg'));
    }
    return;
  }
  // Ordning: fartmål, trafikljus ovanpå (små, annars dolda under målen), sist
  // start (A) och målflaggan, så att de alltid syns. Mål som ligger på start
  // eller mål ritas inte, de skulle bara skymma A och flaggan.
  const nearEnds = ([x, y]) => Math.hypot(x - sx, y - sy) < 11 || Math.hypot(x - ex, y - ey) < 11;
  const tBoxes = drawTargets(g, route, (targets || []).filter(t => !nearEnds(P(...xyAtIndex(route, t.s)))), P);
  const sBoxes = drawSignals(g, route, signals, P);
  startA(g, sx, sy);
  flag(g, ex, ey);
  // Etiketterna får inte hamna på start (A), målflaggan, trafikljusen eller
  // tidigare etiketter. Mot fartmålen räknas en mindre ruta (markörens kärna),
  // annars får ingen etikett plats där kurvorna ligger tätt.
  const placed = [
    ...sBoxes,
    ...tBoxes.map(b => ({ x: b.x + 4, y: b.y + 4, w: b.w - 8, h: b.h - 8 })),
    { x: sx - 10, y: sy - 10, w: 20, h: 20 },
    { x: ex - 4, y: ey - 20, w: 14, h: 22 },
  ];
  // Kurvfart vid de viktigaste kurvorna: gå igenom kurvorna i viktordning tills
  // fyra etiketter fått plats. En kurva vars etikett inte får plats ersätts av nästa.
  let labels = 0;
  for (const c of pickCurveLabels(curves, Infinity)) {
    if (labels >= 4) break;
    const [x, y] = P(...xyAtIndex(route, c.s));
    const b = pillLabel(g, x, y, c.text, placed, w, h);
    if (b) { placed.push(b); labels++; }
  }
  canvas.dataset.labels = String(labels);
  return labels;
}

/** Körkarta runt bilen, vriden så att färdriktningen pekar uppåt. */
/**
 * free = {roads: [[{lat, lon}, …], …], trail: [{lat, lon}, …], horizon: bool}:
 * körning utan rutt. Vägarna runt bilen och spåret ritas, och vägen framåt
 * streckad (eller inte alls när den inte är känd).
 */
export function drawDrive(canvas, route, targets, s, headingDeg, { limits = null, curves = null, signals = null, viewMeters = 650, free = null, carY = 0.8 } = {}) {
  const { g, w, h } = setup(canvas);
  const i = Math.min(route.n - 1, Math.max(0, Math.round(s / route.step)));
  const cx = route.X[i], cy = route.Y[i];
  const sc = h / viewMeters;
  const rot = (headingDeg ?? route.H[i]) * Math.PI / 180;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const px = w / 2, py = h * carY;
  const P = (x, y) => {
    const dx = x - cx, dy = y - cy;
    const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
    return [px + rx * sc, py - ry * sc];
  };
  const back = Math.max(0, i - Math.round(200 / route.step));
  const end = Math.min(route.n - 1, i + Math.round(viewMeters * 1.2 / route.step));
  if (free) {
    const far = viewMeters * 1.5;
    const toP = p => { const [x, y] = route.proj.toXY(p.lat, p.lon); return [x, y]; };
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = tok('--line');
    g.lineWidth = 7;
    g.beginPath();
    for (const way of free.roads || []) {
      let inside = false;
      const pts = way.map(toP);
      for (const [x, y] of pts) if (Math.abs(x - cx) < far && Math.abs(y - cy) < far) { inside = true; break; }
      if (!inside) continue;
      pts.forEach(([x, y], k) => { const [a, b] = P(x, y); if (k) g.lineTo(a, b); else g.moveTo(a, b); });
    }
    g.stroke();
    if (free.trail && free.trail.length > 1) {
      g.strokeStyle = tok('--release');
      g.lineWidth = 5;
      g.beginPath();
      free.trail.forEach((p, k) => { const [a, b] = P(...toP(p)); if (k) g.lineTo(a, b); else g.moveTo(a, b); });
      g.stroke();
    }
    if (free.horizon) {
      g.setLineDash([10, 8]);
      drawRoute(g, route, P, i, end, tok('--route'), 5);
      g.setLineDash([]);
    }
  } else {
    drawRoute(g, route, P, back, i, tok('--route-done'), 9);
    drawRoute(g, route, P, i, end, tok('--route'), 9);
  }
  // Trafikljusen som neutrala grå markörer, utan signalfärg (UI-37)
  drawSignals(g, route, (signals || []).filter(t => t >= s && t - s < viewMeters * 1.2), P);
  drawTargets(g, route, targets.filter(t => t.s >= s && t.s - s < viewMeters * 1.2), P);
  const ahead = t => t >= s - 20 && t - s < viewMeters;
  // Rekommenderad kurvfart som skylt vid kurvans början
  for (const c of curves || []) {
    if (!ahead(c.s)) continue;
    const [x, y] = P(...xyAtIndex(route, c.s));
    curveSign(g, x + 16, y - 16, Math.round(c.v * 3.6));
    if (c.radius < TIGHT_RADIUS) radiusTag(g, x + 16, y - 16 + 19, c.radius);
  }
  // Hastighetsgräns där den ändras framför bilen
  if (limits) {
    for (let k = Math.max(1, i); k <= Math.min(route.n - 1, i + Math.round(viewMeters / route.step)); k++) {
      if (limits[k] != null && limits[k] !== limits[k - 1]) {
        const [x, y] = P(route.X[k], route.Y[k]);
        limitSign(g, x - 18, y - 14, limits[k]);
      }
    }
  }
  // Bilen
  g.save();
  g.translate(px, py);
  g.fillStyle = tok('--fg');
  g.strokeStyle = tok('--bg');
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, -12); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath();
  g.fill(); g.stroke();
  g.restore();
}

function drawRoute(g, route, P, from, to, color, width) {
  if (to <= from) return;
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = from; i <= to; i++) {
    const [x, y] = P(route.X[i], route.Y[i]);
    if (i === from) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
}

/** Fartmålen som markörer med en form per typ. Returnerar markörernas rutor. */
function drawTargets(g, route, targets, P) {
  const boxes = [];
  for (const t of targets || []) {
    if (t.kind === 'end') continue;
    const [x, y] = P(...xyAtIndex(route, t.s));
    marker(g, x, y, shapeFor(t.kind), kindColor(t.kind), tok('--bg'));
    boxes.push({ x: x - 9, y: y - 9, w: 18, h: 18 });
  }
  return boxes;
}

/** Trafikljus (s i meter) som små grå rutor. Returnerar rutorna. */
function drawSignals(g, route, signals, P) {
  const boxes = [];
  for (const sig of signals || []) {
    if (!Number.isFinite(sig)) continue;
    const [x, y] = P(...xyAtIndex(route, sig));
    marker(g, x, y, 'signal', kindColor('traffic_signals'), tok('--bg'), 5);
    boxes.push({ x: x - 7, y: y - 7, w: 14, h: 14 });
  }
  return boxes;
}

/** En markör: octagon, triangle (spetsen nedåt), limit (rund skylt), diamond, signal eller circle. */
function marker(g, x, y, shape, fill, bg, r = 7) {
  g.lineWidth = 2;
  g.strokeStyle = bg;
  g.fillStyle = fill;
  g.beginPath();
  if (shape === 'octagon') {
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + k * Math.PI / 4;
      const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
      if (k) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
  } else if (shape === 'triangle') {
    g.moveTo(x - r, y - r * 0.75); g.lineTo(x + r, y - r * 0.75); g.lineTo(x, y + r); g.closePath();
  } else if (shape === 'diamond') {
    g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath();
  } else if (shape === 'signal') {
    const rw = r * 0.8;
    g.roundRect ? g.roundRect(x - rw, y - r, 2 * rw, 2 * r, 2) : g.rect(x - rw, y - r, 2 * rw, 2 * r);
  } else if (shape === 'limit') {
    g.arc(x, y, r + 1, 0, Math.PI * 2);
    g.fillStyle = tok('--sign-bg');
    g.fill(); g.stroke();
    g.beginPath(); g.arc(x, y, r - 1.5, 0, Math.PI * 2);
    g.lineWidth = 3; g.strokeStyle = tok('--sign-ring'); g.stroke();
    return;
  } else {
    g.arc(x, y, r - 1, 0, Math.PI * 2);
  }
  g.fill();
  g.stroke();
}

/** Start i översikten: cirkel med ett A. */
function startA(g, x, y) {
  dot(g, x, y, 9, tok('--accent'), tok('--bg'));
  g.fillStyle = tok('--bg');
  g.font = '600 11px Jost, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('A', x, y + 0.5);
}

/** Mål i översikten: flagga med stång från punkten och uppåt. */
function flag(g, x, y) {
  g.lineCap = 'round';
  g.strokeStyle = tok('--bg'); g.lineWidth = 4;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 16); g.stroke();
  g.strokeStyle = tok('--fg'); g.lineWidth = 2;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 16); g.stroke();
  g.beginPath(); g.moveTo(x, y - 17); g.lineTo(x + 10, y - 13); g.lineTo(x, y - 9); g.closePath();
  g.fillStyle = tok('--fg'); g.fill();
  g.lineWidth = 1.5; g.strokeStyle = tok('--bg'); g.stroke();
  dot(g, x, y, 3, tok('--fg'), tok('--bg'));
}

function ring(g, x, y, r, col, bg) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = bg; g.fill();
  g.lineWidth = 3.5; g.strokeStyle = col; g.stroke();
}

function square(g, x, y, r, fill, stroke) {
  g.fillStyle = fill; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  g.lineWidth = 2; g.strokeStyle = stroke; g.strokeRect(x - r, y - r, 2 * r, 2 * r);
}

function dot(g, x, y, r, fill, stroke) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = stroke;
  g.stroke();
}

function xyAtIndex(route, s) {
  const k = Math.min(route.n - 1, Math.max(0, Math.round(s / route.step)));
  return [route.X[k], route.Y[k]];
}

function limitSign(g, x, y, kmh) {
  g.beginPath();
  g.arc(x, y, 14, 0, Math.PI * 2);
  g.fillStyle = tok('--sign-bg');
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = tok('--sign-ring');
  g.stroke();
  g.fillStyle = tok('--sign-ink');
  g.font = '600 12px Jost, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(kmh), x, y + 0.5);
}

function curveSign(g, x, y, kmh) {
  const w = 30, h = 22;
  g.fillStyle = tok('--sign-yellow');
  g.strokeStyle = tok('--sign-ink');
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect ? g.roundRect(x - w / 2, y - h / 2, w, h, 4) : g.rect(x - w / 2, y - h / 2, w, h);
  g.fill();
  g.stroke();
  g.fillStyle = tok('--sign-ink');
  g.font = '600 12px Jost, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(kmh), x, y + 0.5);
}

const fmtRadius = r => `R ${Math.max(1, Math.round(r))} m`;

/**
 * Etikett bredvid en punkt i översikten. Provar lägen i två ringar runt punkten och
 * tar det första som inte krockar med markörer, tidigare etiketter eller
 * kanten. Returnerar etikettens ruta, eller null om den inte fick plats.
 */
function pillLabel(g, x, y, text, placed, w, h) {
  g.font = '600 11px Jost, system-ui, sans-serif';
  const bw = g.measureText(text).width + 10, bh = 17;
  // Två ringar med åtta lägen var: nära punkten först, sedan längre ut (med en kort linje).
  const spots = [];
  for (const d of [10, 24]) {
    spots.push([d, -bh - d / 2], [d, d / 2], [-bw - d, -bh - d / 2], [-bw - d, d / 2],
      [-bw / 2, -bh - d], [-bw / 2, d], [d, -bh / 2], [-bw - d, -bh / 2]);
  }
  for (const [dx, dy] of spots) {
    const b = { x: x + dx, y: y + dy, w: bw, h: bh };
    if (b.x < 2 || b.y < 2 || b.x + b.w > w - 2 || b.y + b.h > h - 2) continue;
    if (placed.some(o => b.x < o.x + o.w + 2 && o.x < b.x + b.w + 2 && b.y < o.y + o.h + 2 && o.y < b.y + b.h + 2)) continue;
    const cx = Math.max(b.x, Math.min(x, b.x + b.w)), cy = Math.max(b.y, Math.min(y, b.y + b.h));
    if (Math.hypot(cx - x, cy - y) > 14) {
      g.strokeStyle = tok('--muted'); g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(cx, cy); g.stroke();
    }
    pill(g, b, text);
    return b;
  }
  return null;
}

/** Radie under kurvskylten i körkartan. */
function radiusTag(g, x, y, r) {
  g.font = '600 11px Jost, system-ui, sans-serif';
  const text = fmtRadius(r);
  const bw = g.measureText(text).width + 10, bh = 16;
  pill(g, { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh }, text);
}

function pill(g, b, text) {
  g.fillStyle = 'rgba(36,28,20,0.86)';
  g.beginPath();
  g.roundRect ? g.roundRect(b.x, b.y, b.w, b.h, b.h / 2) : g.rect(b.x, b.y, b.w, b.h);
  g.fill();
  g.fillStyle = tok('--c-paper');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, b.x + b.w / 2, b.y + b.h / 2 + 0.5);
}
