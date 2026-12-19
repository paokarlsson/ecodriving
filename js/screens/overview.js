// Ruttöversikten (UI-25): laddningen i steg, felkortet, kartan, grafen och Starta.
// Inga sidoeffekter vid import (UI-33). Planen ligger kvar i app.js (ctx.getPlan/setPlan).
import { fmtDist, signalCountText, routeErrorText, overviewSteps } from '../format.js';
import { buildRoute } from '../route.js';
import { isFavorite, addFavorite } from '../favorites.js';
import { countKinds, kindLabel } from '../osm.js';
import { drawOverview, KIND_VAR } from '../mapview.js';
import { roadLayer, VIEW0, zoomAt, panBy, clampView } from '../mapbg.js';
import { shapeFor } from '../mapmarks.js';
import { drawEnvelope } from '../speedgraph.js';

let ctx = null;
let ovSeq = 0, ovPre = null, ovDest = null;   // UI-25: senaste laddning, förhandsritad rutt och mål
// UI-37: kartans vy (zoom och panorering), vägarna ur planens OSM-element och väntande ritning
let view = VIEW0, lastRoute = null, roadsMemo = { els: null, route: null, roads: [] }, drawPending = false;
const MAX_K = 8;

const kmh = v => Math.round(v * 3.6);

const PLURAL = {
  traffic_signals: 'trafikljus', roundabout: 'rondeller', curve: 'kurvor',
  limit: 'sänkta gränser', give_way: 'väjningsplikter', stop: 'stopplikter',
};

/** UI-26: rutorna i sammanfattningen, [{ value, unit }]: sträcka, tid och ställen att rulla. */
export function summaryStats({ length, duration, stops }) {
  const out = [];
  const d = fmtDist(length);                 // t.ex. "9,5 km" eller "800 m"
  const i = d.lastIndexOf(' ');
  if (i > 0) out.push({ value: d.slice(0, i), unit: d.slice(i + 1) });
  if (duration) out.push({ value: String(Math.round(duration / 60)), unit: 'min' });
  if (stops != null) out.push({ value: String(stops), unit: stops === 1 ? 'ställe att rulla' : 'ställen att rulla' });
  return out;
}

/** UI-26: unika sänkningar i ruttordning, t.ex. ['80→50', '70→30'] (samma villkor som limit-målen i osm.js). */
export function limitDrops(limits = []) {
  const seen = new Set(), out = [];
  for (let i = 1; i < limits.length; i++) {
    const a = limits[i - 1], b = limits[i];
    if (a != null && b != null && b < a) {
      const k = `${a}→${b}`;
      if (!seen.has(k)) { seen.add(k); out.push(k); }
    }
  }
  return out;
}

const statsHtml = list => list.map(s =>
  `<div class="ov-stat"><b>${ctx.esc(s.value)}</b><span>${ctx.esc(s.unit)}</span></div>`).join('');

export function planRoute(dest) {
  ctx.rememberTrip(dest);
  ovDest = dest;
  ctx.show('overview');
  loadRoute(dest);
}

/** UI-25: rutten ritas så snart den kommit, laddningen visas i steg och ett fel stannar kvar i översikten. */
async function loadRoute(dest) {
  const { $, startPosition, getRoute, prepare, applyFullPlan } = ctx;
  const seq = ++ovSeq;
  const live = () => seq === ovSeq && !$('overview').hidden;
  ctx.setPlan(null); ovPre = null; ctx.resetBgProgress();
  $('ov-title').textContent = dest.name;
  $('ov-title').title = dest.name;
  $('ov-summary').innerHTML = '';
  $('ov-counts').innerHTML = '';
  $('ov-warn').hidden = true;
  $('ov-bg').hidden = true;
  $('ov-envwrap').hidden = true;
  $('ov-err').hidden = true;
  $('ov-start').hidden = false;
  $('ov-start').disabled = true;
  $('ov-start').textContent = 'Starta';
  $('ov-fav').hidden = true;
  view = VIEW0; lastRoute = null;
  $('ov-zoom').hidden = true;
  const g = $('ov-map').getContext('2d'); g.clearRect(0, 0, 9999, 9999);
  const steps = (stage, prog) => { if (live()) renderLoadSteps(overviewSteps(stage, prog)); };
  steps('position');
  try {
    const here = await startPosition();
    if (!live()) return;
    steps('route');
    const r = await getRoute(here, dest);
    if (!live()) return;
    ovPre = buildRoute(r.coords);
    draw();
    $('ov-summary').innerHTML = statsHtml(summaryStats({ length: r.distance, duration: r.duration }));
    steps('roaddata');
    const p = await prepare(r.coords, null, (text, prog) => steps('roaddata', prog),
      full => applyFullPlan(full.route, full));
    if (!live()) return;
    // origin = körningens startpunkt; ligger kvar när rutten planeras om (UI-49)
    ctx.setPlan({ dest, ...p, duration: r.duration, origin: { lat: here.lat, lon: here.lon },
      apiRoute: { from: { lat: here.lat, lon: here.lon }, to: { lat: dest.lat, lon: dest.lon }, distance: r.distance, duration: r.duration, coords: r.coords } });
    ovPre = null;
    render();
  } catch (e) {
    if (e?.name === 'AbortError' || !live()) return;
    console.warn('Rutt kunde inte hämtas', e?.code || '', e?.message || e);   // statuskoden finns i message
    ovPre = null;
    $('ov-load').hidden = true;
    $('ov-summary').innerHTML = '';
    g.clearRect(0, 0, 9999, 9999);
    $('ov-err-text').textContent = routeErrorText(e);
    $('ov-err').hidden = false;
    $('ov-zoom').hidden = true;
    $('ov-start').hidden = true;
  }
}

function renderLoadSteps(list) {
  const { $, esc } = ctx;
  const el = $('ov-load');
  el.hidden = false;
  el.innerHTML = list.map(s => `<li class="${s.state}"><i aria-hidden="true">${s.state === 'done' ? '✓'
    : s.state === 'active' ? '<span class="spinner"></span>' : '·'}</i>${esc(s.label)}${s.detail ? ' ' + esc(s.detail) : ''}</li>`).join('');
}

/** Ritar översikten för den färdiga planen (f.d. renderOverview i app.js). */
export function render() {
  if (!ctx) return;
  const { $, esc, store } = ctx;
  const plan = ctx.getPlan();
  const { route, targets, dest, duration, warnings } = plan;
  $('ov-load').hidden = true;
  $('ov-err').hidden = true;
  $('ov-start').hidden = false;
  $('ov-title').textContent = dest.name;
  $('ov-title').title = dest.name;
  const n = targets.filter(t => t.kind !== 'end').length;
  $('ov-summary').innerHTML = statsHtml(summaryStats({ length: route.length, duration, stops: n }));
  const c = countKinds(targets);
  // UI-20: trafikljus ger inget fartmål men visas ändå, som gröna
  const ns = (plan.signals || []).length;
  if (ns) c.traffic_signals = ns;
  const order = ['traffic_signals', 'roundabout', 'curve', 'limit', 'give_way', 'stop'];
  // UI-37: samma former som på kartan, och Start och Mål först
  $('ov-counts').innerHTML = '<li><i class="mk mk-start" aria-hidden="true">A</i>Start</li><li><i class="mk mk-flag" aria-hidden="true"></i>Mål</li>'
    + order.filter(k => c[k]).map(k =>
    `<li><i class="mk mk-${shapeFor(k)}" style="--c:var(${KIND_VAR[k]})"></i>${k === 'traffic_signals'
      ? esc(signalCountText(ns))
      : `${c[k]} ${esc(c[k] > 1 ? PLURAL[k] : kindLabel(k))}${esc(legendExtra(k, plan))}`}</li>`).join('');
  // UI-26: täckningen visas bara som varning under 60 % (warnings, prepare i app.js), inte som ruta
  const w = [...(warnings || [])];
  $('ov-warn').innerHTML = w.map(esc).join('<br>');
  $('ov-warn').hidden = !w.length;
  $('ov-start').disabled = false;
  $('ov-start').textContent = plan.sim ? `Starta simulering (${plan.sim.speed}×)` : 'Starta';
  $('ov-fav').hidden = !!plan.sim || !!dest.back || isFavorite(store.favorites, dest);
  ctx.renderBackgroundStatus();
  $('ov-zoom').hidden = false;
  draw();
  requestAnimationFrame(renderEnvelope);
}

/** Vägarna ur planens OSM-element, räknas om när elementen eller rutten byts (delplan, applyFullPlan). */
function roadsOf(plan) {
  if (plan.elements !== roadsMemo.els || plan.route !== roadsMemo.route) {
    roadsMemo = { els: plan.elements, route: plan.route, roads: plan.elements ? roadLayer(plan.elements, plan.route) : [] };
  }
  return roadsMemo.roads;
}

/** Ritar kartan i nästa frame, högst en gång per frame (UI-37: zoom och panorering). */
function draw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    const { $ } = ctx;
    if ($('overview').hidden) return;
    const plan = ctx.getPlan();
    if (plan) {
      if (plan.route !== lastRoute) { lastRoute = plan.route; view = VIEW0; }
      drawOverview($('ov-map'), plan.route, plan.targets, plan.curves, null, plan.signals, { roads: roadsOf(plan), view, keepOut: zoomBox() });
    } else if (ovPre) {
      drawOverview($('ov-map'), ovPre, []);
    }
    $('ov-zout').disabled = view.k <= 1;
    $('ov-zreset').disabled = view.k <= 1 && !view.tx && !view.ty;
    $('ov-zin').disabled = view.k >= MAX_K;
  });
}

/** Zoomknapparnas hörn i kartans koordinater (från knapparna till kanterna), så att rutten inte hamnar under dem. */
function zoomBox() {
  const z = ctx.$('ov-zoom'), c = ctx.$('ov-map');
  if (z.hidden) return null;
  const zr = z.getBoundingClientRect(), cr = c.getBoundingClientRect();
  if (!zr.width) return null;
  return { w: Math.max(0, cr.right - zr.left), h: Math.max(0, cr.bottom - zr.top) };
}

function mapSize() {
  const c = ctx.$('ov-map');
  return [c.clientWidth, c.clientHeight];
}

/** UI-37: nyp/dra och mushjul på kartan, samt knapparna +, − och återställ. */
function initZoom() {
  const { $ } = ctx;
  const map = $('ov-map');
  const pointers = new Map();
  let prev = null;   // {d, mx, my} för nypet
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  const at = e => { const r = map.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  map.addEventListener('pointerdown', e => {
    if (!ctx.getPlan()) return;
    map.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, at(e));
    prev = pointers.size === 2 ? pinch() : null;
  });
  map.addEventListener('pointermove', e => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const p = at(e);
    pointers.set(e.pointerId, p);
    const [w, h] = mapSize();
    if (pointers.size === 1) {
      view = panBy(view, p.x - old.x, p.y - old.y, w, h);
    } else if (pointers.size === 2 && prev) {
      const cur = pinch();
      view = zoomAt(view, cur.d / Math.max(1, prev.d), cur.mx, cur.my, w, h, MAX_K);
      view = panBy(view, cur.mx - prev.mx, cur.my - prev.my, w, h);
      prev = cur;
    } else return;
    draw();
  });
  const up = e => { pointers.delete(e.pointerId); prev = pointers.size === 2 ? pinch() : null; };
  map.addEventListener('pointerup', up);
  map.addEventListener('pointercancel', up);
  map.addEventListener('wheel', e => {
    if (!ctx.getPlan()) return;
    e.preventDefault();
    const [w, h] = mapSize();
    view = zoomAt(view, Math.exp(-e.deltaY * 0.002), e.offsetX, e.offsetY, w, h, MAX_K);
    draw();
  }, { passive: false });
  const step = f => { const [w, h] = mapSize(); view = zoomAt(view, f, w / 2, h / 2, w, h, MAX_K); draw(); };
  $('ov-zin').addEventListener('click', () => step(1.5));
  $('ov-zout').addEventListener('click', () => step(1 / 1.5));
  $('ov-zreset').addEventListener('click', () => { view = VIEW0; draw(); });
}

function renderEnvelope() {
  const { $ } = ctx;
  const plan = ctx.getPlan();
  const env = ctx.routeEnvelope(ctx.model());
  $('ov-envwrap').hidden = !env;
  if (!env) return;
  const braking = env.brake.some(Boolean);
  $('ov-envnote').textContent = braking ? '· randigt: broms kan behövas' : '';
  drawEnvelope($('ov-env'), env, plan.route.length);
}

/** Tillägg i teckenförklaringen: lägsta kurvfart och de faktiska sänkningarna av gränsen (UI-26). */
export function legendExtra(k, plan) {
  if (k === 'curve' && plan.curves && plan.curves.length) {
    return ` (lägst ${kmh(Math.min(...plan.curves.map(c => c.v)))} km/h)`;
  }
  if (k === 'limit') {
    const d = limitDrops(plan.limits);
    if (d.length) return ` (${d.slice(0, 3).join(', ')}${d.length > 3 ? ' …' : ''})`;
  }
  return '';
}

/** loadSimRoute: en pågående loadRoute får inte rita över eller ersätta simuleringen (UI-25). */
export function cancelLoad() { ovSeq++; ovPre = null; }

/** Resize: ritar om kartan (och grafen) om översikten visas. true om något ritades. */
export function redrawMap() {
  if (!ctx) return false;
  const { $ } = ctx;
  if ($('overview').hidden) return false;
  const plan = ctx.getPlan();
  if (!plan && !ovPre) return false;
  const [w, h] = mapSize();
  if (view.k > 1 || view.tx || view.ty) view = clampView(view, w, h);
  draw();
  if (plan) renderEnvelope();
  return true;
}

/** UI-03: innehållet ritas av planRoute/render, så enter och leave gör ingenting än. */
export function enter() {}
export function leave() {}

export function init(c) {
  ctx = c;
  const { $, store, toast } = c;
  $('ov-fav').addEventListener('click', () => {
    const plan = ctx.getPlan();
    if (!plan) return;
    store.favorites = addFavorite(store.favorites, plan.dest);
    $('ov-fav').hidden = true;
    toast('Sparad som favorit.');
  });
  $('ov-start').addEventListener('click', () => ctx.startDrive());
  $('ov-retry').addEventListener('click', () => { if (ovDest) loadRoute(ovDest); });
  $('ov-free').addEventListener('click', () => ctx.startFreeDrive());
  initZoom();
}
