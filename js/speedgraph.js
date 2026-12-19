// Fartkurva mot nästa mål: fart (km/h) mot sträcka. Den blå kurvan är farten
// bilen får om den rullar med släppt gas ända fram till målet (räknad
// baklänges från målet med rullmodellen och ruttens lutning). Den svarta
// linjen är förarens GPS-fart. Röd yta = över kurvan efter släpp-punkten
// (fart som måste bromsas bort), grön = under (släppte för tidigt).
import { decel, envelopeAt } from './physics.js';

/** Canvastypsnitt: minst 14 px, skalat efter telefonens textstorlek (som canvasFont i slappvy.js, UI-09). */
const rootScale = () => { try { return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16; } catch { return 1; } };
const canvasFont = (w, px) => `${w} ${Math.round(Math.max(14, px) * rootScale())}px Jost, system-ui, sans-serif`;

export const GRAPH = {
  behind: 150,     // m bakom bilen som syns
  after: 50,       // m efter målet
  maxAhead: 1500,  // m: mål längre bort visas inte
  histKeep: 400,   // m fartlinje som sparas bakåt
  step: 5,         // m mellan kurvans punkter
  vMax: 60,        // m/s, kurvan räknas inte högre än så
};

/**
 * Rullkurvan bakåt från målet till sFrom: [[s, v], …] i stigande s.
 * v är farten man måste ha vid s för att rulla ner till target.v vid target.s.
 * Där rullningen inte räcker (brant nedför) planar kurvan ut.
 */
export function coastProfile(target, sFrom, gradeAt, model, step = GRAPH.step) {
  const out = [];
  let s = target.s, v2 = target.v * target.v;
  out.push([s, Math.sqrt(v2)]);
  while (s > sFrom) {
    const ds = Math.min(step, s - sFrom);
    const v = Math.sqrt(v2);
    const a = decel(v, gradeAt(s - ds / 2), model);
    v2 = Math.min(GRAPH.vMax ** 2, Math.max(0, v2 + 2 * a * ds));
    s -= ds;
    out.push([s, Math.sqrt(v2)]);
  }
  return out.reverse();
}

/** Kurvans fart vid s (linjär interpolation), null utanför. */
export function profileAt(profile, s) {
  if (!profile.length || s < profile[0][0] || s > profile[profile.length - 1][0]) return null;
  let lo = 0, hi = profile.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (profile[mid][0] <= s) lo = mid; else hi = mid;
  }
  const [s0, v0] = profile[lo], [s1, v1] = profile[hi];
  return s1 === s0 ? v0 : v0 + (v1 - v0) * (s - s0) / (s1 - s0);
}

/** Släpp-punkten: närmast målet där kurvan når farten v (null om farten redan är lägre). */
export function releaseOnProfile(profile, v) {
  if (!profile.length || v <= profile[profile.length - 1][1]) return null;
  for (let i = profile.length - 1; i > 0; i--) {
    const [s0, v0] = profile[i - 1], [s1, v1] = profile[i];
    if (v0 >= v && v1 < v) return s0 + (s1 - s0) * (v0 - v) / (v0 - v1);
  }
  return profile[0][0]; // släppet ligger före kurvans början
}

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/**
 * Ritar grafen. d = {s, v, hist: [[s, v], …], target, profile, releaseS}
 * (m och m/s). Fönstret följer bilen: GRAPH.behind bakom till GRAPH.after
 * efter målet, minst 300 m brett.
 */
export function drawSpeedGraph(canvas, d) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const fg = css('--fg', '#141a16'), muted = css('--muted', '#5b665f'), grid = css('--line', '#dfe3df');
  const blue = css('--release', '#0b6bcb'), red = css('--danger', '#c53030'), green = css('--zone-green', '#1f9d5c');
  const font = canvasFont(500, 11);

  const { s, v, hist, target, profile, releaseS } = d;
  const x0 = Math.min(s - GRAPH.behind, target.s + GRAPH.after - 300);
  const x1 = target.s + GRAPH.after;
  // Fartskala: 0 till närmaste 25-tal över gränsen (eller bilens fart, om den
  // är högre), så att skalan ligger still. Rullkurvan räknas inte: den del som
  // ligger över skalan går ut ur bilden i stället för att klippas till ett tak.
  const top = Math.max(v, target.v, d.limit ?? 0, ...hist.filter(([m]) => m >= x0).map(p => p[1]));
  const yMaxK = Math.max(50, Math.ceil((top * 3.6 + 5) / 25) * 25);

  const L = 30, R = 10, T = 10, B = 20;
  const X = m => L + (m - x0) / (x1 - x0) * (w - L - R);
  const Yfree = ms => T + (1 - Math.max(0, ms * 3.6) / yMaxK) * (h - T - B);
  const Y = ms => Yfree(Math.min(yMaxK / 3.6, ms));

  g.font = font;
  g.textBaseline = 'middle';
  // Rutnät och fartaxel
  g.lineWidth = 1;
  g.fillStyle = muted;
  g.textAlign = 'right';
  for (let k = 0; k <= yMaxK; k += 25) {
    g.strokeStyle = grid;
    g.beginPath(); g.moveTo(L, Y(k / 3.6)); g.lineTo(w - R, Y(k / 3.6)); g.stroke();
    g.fillText(String(k), L - 5, Y(k / 3.6));
  }
  // Sträckaxel: meter kvar till målet
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const span = x1 - x0, tick = span > 900 ? 500 : span > 450 ? 200 : 100;
  for (let m = 0; m <= target.s - x0; m += tick) {
    const xx = X(target.s - m);
    if (xx < L + 10) continue;
    g.fillText(m === 0 ? 'mål' : String(m), xx, h - 5);
  }

  // Avvikelse efter släpp-punkten: röd över kurvan, grön under
  const after = hist.filter(([m]) => releaseS != null && m >= releaseS && m <= target.s && m >= x0);
  if (after.length > 1) {
    for (const [col, pick] of [[red, (a, b) => Math.max(a, b)], [green, (a, b) => Math.min(a, b)]]) {
      g.beginPath();
      after.forEach(([m, val], i) => { const pv = profileAt(profile, m) ?? val; (i ? g.lineTo : g.moveTo).call(g, X(m), Y(pick(val, pv))); });
      for (let i = after.length - 1; i >= 0; i--) { const m = after[i][0]; g.lineTo(X(m), Y(profileAt(profile, m) ?? after[i][1])); }
      g.closePath();
      g.globalAlpha = 0.28; g.fillStyle = col; g.fill(); g.globalAlpha = 1;
    }
  }

  // Målet och målfarten
  g.strokeStyle = muted; g.lineWidth = 1;
  g.beginPath(); g.moveTo(X(target.s), T); g.lineTo(X(target.s), h - B); g.stroke();
  g.setLineDash([2, 3]);
  g.beginPath(); g.moveTo(X(target.s) - 14, Y(target.v)); g.lineTo(w - R, Y(target.v)); g.stroke();
  g.setLineDash([]);

  // Släpp-punkten
  if (releaseS != null && X(releaseS) >= L) {
    const rv = profileAt(profile, releaseS) ?? v;
    g.strokeStyle = blue; g.lineWidth = 1.5; g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(X(releaseS), Y(rv) - 10); g.lineTo(X(releaseS), h - B); g.stroke();
    g.setLineDash([]);
    g.fillStyle = blue; g.textAlign = 'left'; g.font = canvasFont(600, 11);
    g.fillText('släpp', Math.min(X(releaseS) + 4, w - R - 30), Math.max(T + 9, Y(rv) - 12));
    g.font = font;
  }

  g.save();
  g.beginPath(); g.rect(L, T, w - L - R, h - T); g.clip();
  // Bromsfria kurvan för hela rutten: bred, ljus linje bakom rullkurvan
  if (d.envelope) {
    g.strokeStyle = blue; g.globalAlpha = 0.25; g.lineWidth = 7; g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    for (let m = Math.max(0, x0), i = 0; m <= x1; m += GRAPH.step, i++) {
      const ev = envelopeAt(d.envelope, m);
      (i ? g.lineTo : g.moveTo).call(g, X(m), Yfree(ev));
    }
    g.stroke();
    g.globalAlpha = 1; g.lineCap = 'butt';
  }
  // Rullkurvan
  g.strokeStyle = blue; g.lineWidth = 2.5; g.lineJoin = 'round';
  g.beginPath();
  let started = false;
  for (const [m, pv] of profile) {
    if (m < x0 - GRAPH.step) continue;
    if (!started) { g.moveTo(X(m), Yfree(pv)); started = true; } else g.lineTo(X(m), Yfree(pv));
  }
  g.stroke();

  // Förarens fart
  const vis = hist.filter(([m]) => m >= x0 - 10);
  if (vis.length > 1) {
    g.strokeStyle = fg; g.lineWidth = 2;
    g.beginPath();
    vis.forEach(([m, val], i) => (i ? g.lineTo : g.moveTo).call(g, X(m), Y(val)));
    g.stroke();
  }
  g.restore();
  // Teckenförklaringen står i modulens rubrik (index.html), inte i grafen,
  // så att den aldrig skymmer rullkurvan
  // Bilen nu
  g.fillStyle = fg; g.strokeStyle = css('--surface', '#fff'); g.lineWidth = 2;
  g.beginPath(); g.arc(X(s), Y(v), 5, 0, Math.PI * 2); g.fill(); g.stroke();
}

/**
 * Bromsfria kurvan i cols kolumner mellan s0 och s1 (m): per kolumn den
 * lägsta farten (så att dippar före mål syns även på en lång rutt), det
 * högsta taket och om bromsen kan behövas någonstans i kolumnen.
 */
export function envelopeColumns(env, s0, s1, cols) {
  const out = [];
  const span = Math.max(1e-6, s1 - s0);
  for (let c = 0; c < cols; c++) {
    const a = s0 + span * c / cols, b = s0 + span * (c + 1) / cols;
    let v = Math.min(envelopeAt(env, a), envelopeAt(env, b));
    let cap = -Infinity, brake = false;
    const i0 = Math.max(0, Math.ceil(a / env.step)), i1 = Math.min(env.n - 1, Math.floor(b / env.step));
    for (let i = i0; i <= i1; i++) {
      if (env.V[i] < v) v = env.V[i];
      if (env.cap[i] > cap) cap = env.cap[i];
      if (env.brake[i]) brake = true;
    }
    if (cap === -Infinity) cap = env.cap[Math.min(env.n - 1, Math.max(0, Math.round((a + b) / 2 / env.step)))];
    out.push({ s0: a, s1: b, v, cap, brake });
  }
  return out;
}

/** UI-26: sammanhängande kolumnintervall där bromsen kan behövas, [[i0, i1], …]. */
export function brakeRuns(cols) {
  const out = [];
  for (let i = 0; i < cols.length; i++) {
    if (!cols[i].brake) continue;
    if (out.length && out[out.length - 1][1] === i - 1) out[out.length - 1][1] = i;
    else out.push([i, i]);
  }
  return out;
}

/**
 * Hela rutens bromsfria kurva i ruttöversikten ("Så fort du kan köra och ändå
 * bara rulla", UI-26): fart (km/h) mot sträcka. Streckad linje = taket
 * ("gräns", gränsen + tillägget), neutral yta under kurvan och randigt i
 * för fort-färgen där rullningen inte räcker och bromsen kan behövas.
 */
export function drawEnvelope(canvas, env, length) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || !env) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const muted = css('--muted', '#5b665f'), grid = css('--line', '#dfe3df');
  const over = css('--state-over', '#C4562F'), fg = css('--fg', '#141a16');
  const area = css('--state-rulla', '#2E353B');
  const L = 30, R = 6, T = 24, B = 18;
  const pw = Math.max(1, Math.floor(w - L - R));
  const cols = envelopeColumns(env, 0, length, pw);
  const top = Math.max(50, ...cols.map(c => c.cap * 3.6).filter(Number.isFinite));
  const yMaxK = Math.ceil(top / 25) * 25;
  const X = c => L + c;
  const Y = ms => T + (1 - Math.min(yMaxK, Math.max(0, ms * 3.6)) / yMaxK) * (h - T - B);

  g.font = canvasFont(500, 11);
  g.fillStyle = muted; g.textAlign = 'right'; g.textBaseline = 'middle';
  g.lineWidth = 1;
  for (let k = 0; k <= yMaxK; k += yMaxK > 100 ? 50 : 25) {
    g.strokeStyle = grid;
    g.beginPath(); g.moveTo(L, Y(k / 3.6)); g.lineTo(w - R, Y(k / 3.6)); g.stroke();
    g.fillText(String(k), L - 5, Y(k / 3.6));
  }
  // Enheten ovanför den översta etiketten
  g.textAlign = 'left'; g.textBaseline = 'top';
  g.fillText('km/h', 8, 3);
  // Sträckaxel i km
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const km = length / 1000;
  const tick = [1, 2, 5, 10, 20, 50, 100].find(t => km / t <= 6) || 200;
  for (let k = tick; k < km; k += tick) {
    const x = X(k * 1000 / length * pw);
    if (x > w - R - 20) continue;
    g.fillText(`${k} km`, x, h - 4);
  }
  // Ytan under kurvan
  g.beginPath(); g.moveTo(X(0), Y(0));
  cols.forEach((c, i) => g.lineTo(X(i + 0.5), Y(c.v)));
  g.lineTo(X(pw), Y(0)); g.closePath();
  g.globalAlpha = 0.12; g.fillStyle = area; g.fill(); g.globalAlpha = 1;
  // Där bromsen kan behövas: tunn yta och snedstreck i för fort-färgen
  for (const [i0, i1] of brakeRuns(cols)) {
    g.save();
    g.beginPath(); g.rect(X(i0), T, i1 - i0 + 1, h - T - B); g.clip();
    g.beginPath();
    for (let i = i0; i <= i1; i++) g.rect(X(i), Y(cols[i].v), 1, Y(0) - Y(cols[i].v));
    g.globalAlpha = 0.25; g.fillStyle = over; g.fill(); g.globalAlpha = 1;
    g.strokeStyle = over; g.lineWidth = 1.5;
    g.beginPath();
    for (let x = X(i0) - h; x < X(i1 + 1); x += 6) { g.moveTo(x, h - B); g.lineTo(x + h, T); }
    g.stroke();
    g.restore();
  }
  // Taket (streckat)
  g.strokeStyle = muted; g.lineWidth = 1; g.setLineDash([3, 3]);
  g.beginPath();
  cols.forEach((c, i) => (i ? g.lineTo : g.moveTo).call(g, X(i + 0.5), Y(c.cap)));
  g.stroke(); g.setLineDash([]);
  // Kurvan, i för fort-färgen där bromsen kan behövas
  g.lineWidth = 2; g.lineJoin = 'round';
  for (let i = 1; i < cols.length; i++) {
    g.strokeStyle = cols[i].brake || cols[i - 1].brake ? over : fg;
    g.beginPath(); g.moveTo(X(i - 0.5), Y(cols[i - 1].v)); g.lineTo(X(i + 0.5), Y(cols[i].v)); g.stroke();
  }
  // Etiketten "gräns" vid takets högerkant, sist och på en ruta i ytans färg
  // så att snedstrecken och kurvan inte syns genom bokstäverna
  if (cols.length) {
    const yc = Y(cols[cols.length - 1].cap);
    const below = yc - 2 < T + 14;
    const tw = g.measureText('gräns').width, th = 13;
    const tx = w - R - 2, ty = below ? yc + 2 : yc - 2 - th;
    g.fillStyle = css('--surface', '#fff');
    g.fillRect(tx - tw - 3, ty, tw + 5, th);
    g.textAlign = 'right'; g.textBaseline = 'top'; g.fillStyle = muted;
    g.fillText('gräns', tx, ty + 1);
  }
}
