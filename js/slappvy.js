// Släppvyerna: tre instruktioner som ritas på en canvas och visar när gasen
// ska släppas och hur väl bilen sedan följer rullkurvan.
//  - matare:    fartmätare; visaren är farten, märket rullkurvans fart här
//  - zonkurva:  rullkurvan med bromszon (över) och rullzon (under)
//  - slappljus: lamprad som räknar ner de sista 8 s och sedan blir vattenpass
// slappFas är ren logik (testas i Node); ritningen behöver en canvas.
import { profileAt } from './speedgraph.js';
import { modeToColor } from './drivestate.js';

export const SLAPP_KINDS = Object.freeze(['matare', 'zonkurva', 'slappljus']);

/** Sekunder före släpp då lamporna börjar tändas, och då "Snart" visas. */
export const LIGHT_SECS = 8;
export const SOON_SECS = 5;
/** km/h över rullkurvan som räknas som för fort, under som för långsamt. */
const OVER_KMH = 3, UNDER_KMH = 4;
/** Canvashöjd (px) under vilken bara huvudraden ritas, utan underrad och mittord. */
const SHORT_H = 140;

/** km/h över OVER_KMH där ringens överbåge i Rullar blir hel (UI-47). */
export const RING_FULL_KMH = 12;
/**
 * Ringens överbåge under rullningen (UI-47): andel 0..1 av ringen i --state-over.
 * dev = km/h över rullkurvan (slappFas). 0 upp till OVER_KMH, sedan linjärt
 * till hel vid OVER_KMH + RING_FULL_KMH; minst 8 % så att den syns.
 */
export function ringOver(dev) {
  if (dev == null || !Number.isFinite(dev) || dev <= OVER_KMH) return 0;
  return Math.min(1, Math.max(0.08, (dev - OVER_KMH) / RING_FULL_KMH));
}

const WORDS = {
  gas: 'Släpp om', snart: 'Snart', slapp: 'Släpp nu', rulla: 'Rulla', over: 'För fort',
  bromsa: 'Bromsa', under: 'Under kurvan', fri: 'Fri väg', paus: 'Pausad', framme: 'Framme',
};
// Färg per fas, som CSS-variabel, samma lägesfärger som resten av körvyn (UI-19):
// oliv före släpp, senap snart, lera släpp och för fort, grafit rulla
const COLORS = {
  gas: modeToColor('fri'), snart: modeToColor('snart'), slapp: modeToColor('slapp'), rulla: modeToColor('rulla'),
  over: modeToColor('over'), bromsa: modeToColor('over'), under: modeToColor('snart'),
  fri: '--muted', paus: modeToColor('paus'), framme: modeToColor('framme'),
};

/**
 * Fasen just nu. d: {mode, s, v, distToRelease, profile, fresh, brakeNeeded}
 * (m, m/s). tRel = sekunder till släpp, dev = km/h över rullkurvan.
 */
export function slappFas(d) {
  const v = Math.max(0, d.v || 0);
  let fas = 'fri', tRel = null, dev = null;
  if (d.mode === 'paused') fas = 'paus';
  else if (d.mode === 'arrived') fas = 'framme';
  else if (d.mode === 'approach' && d.distToRelease != null) {
    tRel = d.distToRelease / Math.max(v, 1);
    fas = tRel > SOON_SECS ? 'gas' : 'snart';
  } else if (d.mode === 'coasting') {
    const pv = d.profile ? profileAt(d.profile, d.s) : null;
    dev = pv == null ? 0 : (v - pv) * 3.6;
    if (d.fresh) fas = 'slapp';
    else if (dev > OVER_KMH) fas = d.brakeNeeded ? 'bromsa' : 'over';
    else if (dev < -UNDER_KMH) fas = 'under';
    else fas = 'rulla';
  }
  return { fas, word: WORDS[fas], color: COLORS[fas], tRel, dev };
}

/**
 * Lamporna i släppljuset: n färgnycklar ('free' | 'approach' | 'release' |
 * 'paused' | 'danger') eller null för släckt. blink = raden ska blinka.
 */
export function lights(f, n = 10) {
  const out = Array(n).fill(null);
  let blink = false;
  if (f.fas === 'gas' || f.fas === 'snart') {
    const lit = f.tRel < LIGHT_SECS ? Math.min(n, Math.ceil((LIGHT_SECS - f.tRel) / (LIGHT_SECS / n))) : 0;
    for (let i = 0; i < lit; i++) out[i] = i < n * 0.4 ? 'free' : i < n * 0.8 ? 'approach' : 'release';
  } else if (f.fas === 'slapp') {
    out.fill('release'); blink = true;
  } else if (f.dev != null) {
    // Vattenpass: mitten = på kurvan, 3 km/h per lampa åt sidan
    const c = (n - 1) / 2, p = c + Math.max(-c, Math.min(c, f.dev / 3));
    const key = f.dev > OVER_KMH - 1 ? 'danger' : f.dev < -(UNDER_KMH - 1) ? 'approach' : 'paused';
    for (let i = 0; i < n; i++) if (Math.abs(i - p) < 0.8) out[i] = key;
    blink = f.fas === 'bromsa';
  }
  return { lamps: out, blink };
}

// ---------- Ritning ----------

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
/** Telefonens textstorlek relativt 16 px (1 i node, där document saknas). */
const rootScale = () => { try { return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16; } catch { return 1; } };
/** Canvastypsnitt: minst 14 px, skalat efter telefonens textstorlek (UI-09). */
export const canvasFont = (w, px) => `${w} ${Math.round(Math.max(14, px) * rootScale())}px Jost, system-ui, sans-serif`;
const FONT = canvasFont;
/** Lampornas färg: samma lägesfärger som övriga körvyn (UI-19). Mittlamporna (rulla) är grafit. */
export const KEYVAR = Object.freeze({ free: modeToColor('fri'), approach: modeToColor('snart'), release: modeToColor('slapp'), paused: modeToColor('rulla'), danger: modeToColor('over') });

function withAlpha(g, a, fn) { g.globalAlpha = a; fn(); g.globalAlpha = 1; }

/** Typsnitt som får text att rymmas i max px, men inte under min px (UI-23). */
function fitFont(g, text, w, px, max, min = 22) {
  for (; px > min; px -= 2) { g.font = FONT(w, px); if (g.measureText(text).width <= max) return; }
  g.font = FONT(w, min);
}

/** UI-23: stor rad uppe till vänster (samma ord som ringen, instrLine) och undertext. */
function head(g, f, d, col, muted, w, h = 999) {
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const text = d.head || f.word;
  // Låg canvas (liggande): mindre rad och ingen underrad, så den inte ritas över mätaren
  const px = Math.round(Math.min(30, Math.max(14, h * 0.35)));
  g.fillStyle = col; fitFont(g, text, 700, px, w - 36, Math.min(22, px)); g.fillText(text, 18, Math.min(40, px + 6));
  if (d.sub && h >= SHORT_H) { g.fillStyle = muted; fitFont(g, d.sub, 500, 17, w - 36, 14); g.fillText(d.sub, 18, 66); }
}

/**
 * Stapeln före släpp/rulla längst ner (när vyn har plats): bilen till vänster,
 * sträckan till släppet och rullningen till målet skalade mot span meter.
 */
function bar(g, w, h, d, c) {
  if (d.target == null || d.releaseS == null || d.mode !== 'approach' && d.mode !== 'coasting') return;
  const span = d.span || 800, L = 18, R = 18, bh = 22, y = h - bh - 36;
  const X = m => L + Math.min(1, Math.max(0, (m - d.s) / span)) * (w - L - R);
  const r0 = Math.max(d.s, d.releaseS), t = d.target.s;
  g.fillStyle = c.line; g.beginPath(); g.roundRect(L, y, w - L - R, bh, 6); g.fill();
  if (r0 > d.s) { g.fillStyle = c.free; g.beginPath(); g.roundRect(X(d.s), y, X(r0) - X(d.s), bh, [6, 0, 0, 6]); g.fill(); }
  if (t > r0) { g.fillStyle = c.rulla; g.beginPath(); g.roundRect(X(r0), y, X(t) - X(r0), bh, r0 > d.s ? [0, 6, 6, 0] : 6); g.fill(); }
  g.font = FONT(600, 12); g.fillStyle = c.muted; g.textAlign = 'center';
  if (X(r0) - X(d.s) > 40) g.fillText('före släpp', (X(d.s) + X(r0)) / 2, y + bh + 17);
  if (X(t) - X(r0) > 40) g.fillText('rulla', (X(r0) + X(t)) / 2, y + bh + 17);
  g.fillStyle = c.fg; g.beginPath(); g.moveTo(L, y - 2); g.lineTo(L - 7, y - 14); g.lineTo(L + 7, y - 14); g.closePath(); g.fill();
}

function drawMatare(g, w, h, d, f, c) {
  const known = d.v != null;   // null = ingen GPS (UI-02): ingen visare
  const vk = (d.v || 0) * 3.6;
  const pv = d.profile && d.mode !== 'free' ? profileAt(d.profile, d.s) : null;
  const pk = pv == null ? null : pv * 3.6;
  const max = Math.max(80, Math.ceil(Math.max(vk, (d.limit || 0) * 3.6) / 20) * 20 + 20);
  const big = h > 400;
  const r = Math.max(40, Math.min(w * 0.4, h * (big ? 0.32 : 0.36))), cx = w / 2;
  const cy = big ? h * 0.44 : Math.min(h * 0.58, 80 + r + 16);   // UI-23: plats för raden överst
  const a0 = Math.PI * 0.8, sweep = Math.PI * 1.4;
  const A = k => a0 + sweep * Math.min(max, Math.max(0, k)) / max;
  g.lineCap = 'round';
  g.lineWidth = Math.max(10, r * 0.13); g.strokeStyle = c.bg;
  g.beginPath(); g.arc(cx, cy, r, a0, a0 + sweep); g.stroke();
  if (known && pk != null && Math.abs(pk - vk) > 1) {
    g.strokeStyle = pk > vk ? c.free : c.danger;
    withAlpha(g, pk > vk ? 0.55 : 0.7, () => { g.beginPath(); g.arc(cx, cy, r, A(Math.min(vk, pk)), A(Math.max(vk, pk))); g.stroke(); });
  }
  g.lineCap = 'butt';
  g.font = FONT(500, 12); g.fillStyle = c.muted; g.textAlign = 'center'; g.textBaseline = 'middle';
  const step = max > 140 ? 40 : 20;
  for (let k = 0; k <= max; k += step) { const a = A(k); g.fillText(String(k), cx + Math.cos(a) * (r - 26), cy + Math.sin(a) * (r - 26)); }
  if (pk != null && h >= SHORT_H) {
    const ap = A(pk);
    g.save(); g.translate(cx + Math.cos(ap) * (r + 13), cy + Math.sin(ap) * (r + 13)); g.rotate(ap + Math.PI / 2);
    g.fillStyle = c.rulla; g.beginPath(); g.moveTo(0, 14); g.lineTo(-11, -6); g.lineTo(11, -6); g.closePath(); g.fill(); g.restore();
  }
  if (known) {
    const av = A(vk);
    g.strokeStyle = c.fg; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(av) * (r + 4), cy + Math.sin(av) * (r + 4)); g.stroke();
    g.lineCap = 'butt';
  }
  g.fillStyle = c.fg; g.beginPath(); g.arc(cx, cy, 9, 0, Math.PI * 2); g.fill();
  g.textBaseline = 'alphabetic';
  // Mittordet hoppas över när raden överst redan säger det ("Släpp om", "Släpp nu")
  // och i en låg canvas, där raden överst annars hamnar ovanpå
  const dup = d.head && d.head.toLowerCase().includes(f.word.toLowerCase());
  if (f.fas !== 'gas' && !dup && h >= SHORT_H) { g.fillStyle = c.phase; g.font = FONT(600, big ? 34 : 28); g.fillText(f.word, cx, cy + r * 0.62); }
  if (pk != null && h >= SHORT_H) { g.fillStyle = c.muted; g.font = FONT(500, 14); g.fillText(`rullfart här ${Math.round(Math.min(pk, 199))}`, cx, cy + r * 0.62 + 22); }
  head(g, f, d, c.phase, c.muted, w, h);
  if (big) bar(g, w, h, d, c);
}

/** UI-48: y-axeln från lägsta relevanta fart (km/h), i steg om 25, minst 50 km/h spann. */
export function zonAxis(v, tv, limit) {          // m/s in
  const top = Math.max(v, tv, limit ?? 0) * 3.6, low = Math.min(v, tv) * 3.6;
  const yMax = Math.max(50, Math.ceil((top + 5) / 25) * 25);
  let yMin = Math.max(0, Math.floor((low - 5) / 25) * 25);
  if (yMax - yMin < 50) yMin = Math.max(0, yMax - 50);
  return { yMin, yMax };
}

function drawZonkurva(g, w, h, d, f, c) {
  if (!d.profile || !d.target) {
    head(g, f, d, c.phase, c.muted, w, h);
    g.fillStyle = c.muted; g.font = FONT(500, 15); g.textAlign = 'center';
    g.fillText('Kurvan visas när ett mål närmar sig.', w / 2, h / 2 + 20);
    return;
  }
  const t = d.target, s = d.s, v = d.v || 0;
  const x0 = Math.min(s - 150, t.s + 50 - 400), x1 = t.s + 50;
  const { yMin, yMax } = zonAxis(v, t.v, d.limit);
  // UI-48: marginaler för tresiffriga tal och 14 px under axeln
  const L = 40, R = 12, T = 78, B = 28;
  const X = m => L + (m - x0) / (x1 - x0) * (w - L - R);
  const Y = ms => T + (1 - (Math.min(yMax, Math.max(yMin, ms * 3.6)) - yMin) / (yMax - yMin)) * (h - T - B);
  g.font = FONT(500, 14); g.fillStyle = c.muted; g.textAlign = 'right'; g.textBaseline = 'middle';
  g.strokeStyle = c.line; g.lineWidth = 1;
  for (let k = yMin; k <= yMax; k += 25) { g.beginPath(); g.moveTo(L, Y(k / 3.6)); g.lineTo(w - R, Y(k / 3.6)); g.stroke(); g.fillText(String(k), L - 5, Y(k / 3.6)); }
  const pts = [];
  for (const [m, pv] of d.profile) if (m >= x0 - 5 && m <= t.s) pts.push([X(m), Y(pv)]);
  pts.push([X(t.s), Y(t.v)], [X(x1), Y(t.v)]);
  if (pts.length > 2) {
    g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
    g.beginPath(); g.moveTo(pts[0][0], T); pts.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(w - R, T); g.closePath();
    g.fillStyle = c.danger; withAlpha(g, 0.16, () => g.fill());
    g.beginPath(); g.moveTo(pts[0][0], h - B); pts.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(w - R, h - B); g.closePath();
    g.fillStyle = c.free; withAlpha(g, 0.16, () => g.fill());
    g.restore();
  }
  g.font = FONT(500, 14); g.textAlign = 'right'; g.fillStyle = c.danger; g.fillText('bromszon', w - R - 6, T + 14);
  g.textAlign = 'left'; g.fillStyle = c.free; g.fillText('rullzon', L + 6, h - B - 10);
  g.strokeStyle = c.muted; g.beginPath(); g.moveTo(X(t.s), T); g.lineTo(X(t.s), h - B); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = c.muted; g.fillText('mål', X(t.s), h - 7);
  if (d.releaseS != null && X(d.releaseS) > L) {
    const rv = profileAt(d.profile, d.releaseS) ?? v;
    g.setLineDash([5, 4]); g.strokeStyle = c.release; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(X(d.releaseS), Y(rv) - 8); g.lineTo(X(d.releaseS), h - B); g.stroke(); g.setLineDash([]);
    g.fillStyle = c.release; g.font = FONT(600, 14); g.fillText('släpp', X(d.releaseS), h - 7);
  }
  g.save(); g.beginPath(); g.rect(L, T - 10, w - L - R, h - T + 10); g.clip();
  g.strokeStyle = c.rulla; g.lineWidth = 4; g.lineJoin = 'round';
  g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
  const hist = (d.hist || []).filter(p => p[0] >= x0 - 10);
  if (hist.length > 1) {
    g.strokeStyle = c.fg; g.lineWidth = 3;
    g.beginPath(); hist.forEach(([m, hv], i) => i ? g.lineTo(X(m), Y(hv)) : g.moveTo(X(m), Y(hv))); g.stroke();
  }
  g.restore();
  g.fillStyle = c.phase; g.strokeStyle = c.surface; g.lineWidth = 3;
  g.beginPath(); g.arc(X(s), Y(v), 8, 0, Math.PI * 2); g.fill(); g.stroke();
  head(g, f, d, c.phase, c.muted, w, h);
}

function drawSlappljus(g, w, h, d, f, c, on) {
  const n = 10, gap = 6, dd = Math.min(38, (w - 32 - gap * (n - 1)) / n);
  const big = h > 400;
  const y = Math.max(84, big ? h * 0.32 : h * 0.4), x0 = (w - (dd * n + gap * (n - 1))) / 2;
  const { lamps, blink } = lights(f, n);
  for (let i = 0; i < n; i++) {
    const lit = lamps[i] && (!blink || on);
    g.fillStyle = lit ? css(KEYVAR[lamps[i]], '#888') : c.line;
    g.beginPath(); g.arc(x0 + i * (dd + gap) + dd / 2, y, dd / 2, 0, Math.PI * 2); g.fill();
  }
  // Mitten, för vattenpasset
  g.fillStyle = c.muted;
  g.beginPath(); g.moveTo(w / 2, y + dd / 2 + 5); g.lineTo(w / 2 - 5, y + dd / 2 + 12); g.lineTo(w / 2 + 5, y + dd / 2 + 12); g.closePath(); g.fill();
  let cap = '';
  if (f.fas === 'gas' && f.tRel >= LIGHT_SECS) cap = `lamporna tänds ${LIGHT_SECS} s före släpp`;
  // Tiden till släpp står i d.sub (samma regel som övriga visningar, B-01)
  else if ((f.fas === 'gas' || f.fas === 'snart') && !d.sub && !d.head) cap = `släpp om ${Math.ceil(f.tRel)} s`;
  else if (f.dev != null && f.fas !== 'slapp') cap = f.dev > OVER_KMH - 1 ? `${Math.round(f.dev)} km/h över kurvan` : f.dev < -(UNDER_KMH - 1) ? `${Math.round(-f.dev)} km/h under kurvan` : 'på kurvan';
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = FONT(500, 13); g.fillText(cap, w / 2, y + dd / 2 + 30);
  const wy = Math.min(h - (big ? 110 : 40), y + dd / 2 + (big ? 92 : 70));
  const word = d.head || f.word;
  g.fillStyle = c.phase; fitFont(g, word, 600, big ? 46 : 34, w - 36); g.fillText(word, w / 2, wy);
  if (d.sub) { g.fillStyle = c.muted; fitFont(g, d.sub, 500, 16, w - 36, 14); g.fillText(d.sub, w / 2, wy + 28); }
  if (big) bar(g, w, h, d, c);
}

const DRAW = { matare: drawMatare, zonkurva: drawZonkurva, slappljus: drawSlappljus };

/**
 * Ritar släppvyn kind på canvas. d: {mode, s, v, target, profile, releaseS,
 * hist, limit, distToRelease, fresh, brakeNeeded, sub, span}. Blinkar
 * lamporna ritar vyn om sig själv tills blinkandet slutar eller vyn döljs.
 */
export function drawSlappvy(canvas, kind, d) {
  canvas._sv = { kind, d };
  paint(canvas);
}

function paint(canvas) {
  const { kind, d } = canvas._sv || {};
  const fn = DRAW[kind];
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!fn || !w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const f = slappFas(d);
  const c = {
    fg: css('--fg', '#241C14'), muted: css('--muted', '#5B4A38'), line: css('--line', '#CDBB9C'),
    bg: css('--bg', '#F4EDE1'), surface: css('--surface', '#E7D9C2'), free: css('--state-fri', '#4F5D36'),
    release: css('--state-slapp', '#C4562F'), rulla: css('--state-rulla', '#2E353B'), danger: css('--state-over', '#C4562F'), phase: css(f.color, '#5B4A38'),
  };
  const blinking = kind === 'slappljus' && lights(f).blink;
  const on = !blinking || Math.floor(performance.now() / 170) % 2 === 0;
  fn(g, w, h, d, f, c, on);
  if (blinking && !canvas._svRaf) {
    canvas._svRaf = requestAnimationFrame(() => { canvas._svRaf = 0; if (canvas.offsetParent) paint(canvas); });
  }
}
