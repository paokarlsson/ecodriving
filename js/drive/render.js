// Körvyns rendering (UI-33): ringen, instruktionsvisningarna, G-plattan, lutningen,
// skyltarna, fartkurvan och bilvärdena (renderObdDrive: OBD-raden, pedalbågen,
// brickan). Inga sidoeffekter vid import. Planen läses via ctx.drivePlan()
// (förhandsvisningens egen plan, annars den riktiga). Körningens logik (onDriveObs,
// reroute, simulering m.m.) och OBD-anslutningen ligger kvar i app.js; det
// renderingen behöver därifrån (obd, obdActive m.m.) kommer in via ctx.
import { drawSlappvy, canvasFont, slappFas, ringOver } from '../slappvy.js';
import { GRAPH, coastProfile, releaseOnProfile, drawSpeedGraph } from '../speedgraph.js';
import { drawDrive } from '../mapview.js';
import { decel } from '../physics.js';
import { travelHeading } from '../drive.js';
import { headingAt, xyAt, gradeAt, gradeAvg, elevationAt } from '../route.js';
import { fmtDist, fmtTimeTo, brakeText } from '../format.js';
import { instruction as buildInstruction, instrLine, instrSub, blockText, describeTarget } from './instruction.js';
import { instrPart } from './parts.js';
import { instrSize, fitBlockNum, bigLayout, upcoming, nextAfter, timeline, groupMarks, placeLabels, TRUCK, FIELDS, MAX_FIELDS, shownValues } from '../profiles.js';
import { engineBraking } from '../obd.js';
import { driveState } from '../drivestate.js';
import { updateDriveLocks, renderEditUi } from './edit.js';   // edit.js har inga sidoeffekter och importerar inte render.js
import { tok } from '../theme.js';
import { applyTextTier } from '../ui/textscale.js';

let ctx = null;
let driveSession = null, driveUi = null;   // UI-33: körningens och körvyns tillstånd i app.js; byts aldrig ut
const $ = id => ctx.$(id);
const kmh = v => Math.round(v * 3.6);
// Det som ligger kvar i app.js, läst vid anropet
const esc = s => ctx.esc(s);
const drivePlan = () => ctx.drivePlan();
const model = () => ctx.model();
const profile = () => ctx.profile();
const planSettings = () => ctx.planSettings();
const routeEnvelope = m => ctx.routeEnvelope(m);
const freeRoadText = view => ctx.freeRoadText(view);
const obd = () => ctx.obd;
const obdActive = () => ctx.obdActive();
const releaseFresh = () => ctx.releaseFresh();
const releasePhase = () => ctx.releasePhase();

export function init(c) {
  ctx = c;
  driveSession = c.driveSession;
  driveUi = c.driveUi;
}

/**
 * G-plattan: bollen rör sig dit kraften trycker föraren. Åt höger i
 * vänstersväng och tvärtom, uppåt vid broms och nedåt vid gas. Fältet är
 * symmetriskt: total kraft upp till planerad sidokraft är grönt, 150 % gult
 * och 200 % (plattans kant) rött. Det blå stråket visar hur mycket bilen
 * bromsar av sig själv när den rullar med släppt gas, i nuvarande fart och backe.
 */
const GPAD = { R: 88, trail: 12, gMin: 0.02, coastBand: 0.035, still: 2 };

export function renderGMeter() {
  if (!ctx) return;
  const plan = drivePlan();
  if (!driveSession.meter || driveUi.view?.matdata !== 'gplatta') return;
  const tr = driveSession.tracker;
  const inCurve = tr && tr.inside();
  const planned = inCurve
    ? (tr.active.curve.v ** 2) / tr.active.curve.radius / 9.81
    : planSettings().aLat / 9.81;
  const c = driveSession.meter.current();
  const v = driveSession.meter.v;
  const lat = c.side, lon = c.lonSrc ? c.lonG : 0;
  const range = planned * 2;
  const clamp = x => Math.max(-1, Math.min(1, x));
  const toX = g => 100 + clamp(g / range) * GPAD.R;
  const toY = g => 100 - clamp(-g / range) * GPAD.R; // broms (negativ) uppåt

  // Rullningens inbromsning (g) i nuvarande fart och backe
  const moving = v > GPAD.still;
  let coastG = null;
  if (moving) {
    const grade = plan?.route?.hasEle ? gradeAt(plan.route, driveSession.engine?.s || 0) : 0;
    coastG = -decel(v, grade, driveSession.engine?.model || model()) / 9.81;
  }
  drawGField(coastG == null ? null : coastG / range);

  const tick = $('d-gcoast');
  tick.style.display = coastG == null ? 'none' : '';
  if (coastG != null) { const y = toY(coastG).toFixed(1); tick.setAttribute('y1', y); tick.setAttribute('y2', y); }

  const x = toX(lat), y = toY(lon);
  const ball = $('d-gball');
  ball.setAttribute('cx', x.toFixed(1));
  ball.setAttribute('cy', y.toFixed(1));
  const trail = driveSession.gtrail || (driveSession.gtrail = []);
  trail.push([x, y]);
  while (trail.length > GPAD.trail) trail.shift();
  $('d-gtrail').innerHTML = trail.slice(0, -1).map(([px, py], i, a) =>
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(3 + i * 0.4).toFixed(2)}" style="fill:var(--clay)" opacity="${((i + 1) / (a.length + 1) * 0.5).toFixed(2)}"/>`).join('');
  const g2 = x => x.toFixed(2).replace('.', ',').replace('-', '−');
  $('d-gtotal').textContent = `${g2(Math.hypot(lat, lon))} g`;
  $('d-gparts').textContent = `sida ${g2(Math.abs(lat))} g · längs ${g2(lon)} g`;
  $('d-glimit').textContent = `kurvgräns ${g2(planned)} g`;
}

const smoothstep = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
// Oliv, senap och lera; rullningens stråk i bläck
const GCOL = { green: [79, 93, 54], yellow: [214, 160, 41], red: [196, 86, 47], blue: [36, 28, 20] };

/**
 * Ritar fältets färger. Plattans koordinater är normerade (kanten = 200 %
 * av planerat), så fältet ser likadant ut för alla nivåer; bara rullningens
 * stråk flyttar sig. Ritas om när stråket flyttat sig märkbart eller storleken ändrats.
 */
export function drawGField(coastN) {
  if (!ctx) return;
  const cv = $('d-gfield');
  const n = Math.round(cv.clientWidth * Math.min(2, window.devicePixelRatio || 1));
  if (!n) return;
  const key = `${n}|${coastN == null ? '-' : Math.round(coastN * 200)}`;
  if (driveUi.gfieldKey === key) return;
  driveUi.gfieldKey = key;
  cv.width = cv.height = n;
  const gc = cv.getContext('2d');
  const img = gc.createImageData(n, n);
  const d = img.data;
  const { green: Gc, yellow: Y, red: R, blue: B } = GCOL;
  const scale = 100 / GPAD.R; // pixlar utanför R är rött
  const bandW = 0.07;
  for (let py = 0; py < n; py++) {
    const v = -(((py + 0.5) / n) * 2 - 1) * scale; // +1 = 200 % gas … −1 = 200 % broms (normerat)
    for (let px = 0; px < n; px++) {
      const u = (((px + 0.5) / n) * 2 - 1) * scale;
      const sc = 2 * Math.hypot(u, v);
      const t1 = smoothstep((sc - 0.85) / 0.55), t2 = smoothstep((sc - 1.45) / 0.5);
      let r = Gc[0] + (Y[0] - Gc[0]) * t1, g = Gc[1] + (Y[1] - Gc[1]) * t1, b = Gc[2] + (Y[2] - Gc[2]) * t1;
      r += (R[0] - r) * t2; g += (R[1] - g) * t2; b += (R[2] - b) * t2;
      if (coastN != null) {
        const w = 0.9 * Math.exp(-(((v - coastN) / bandW) ** 2)) * (1 - smoothstep(Math.abs(u) * 2 * 0.9));
        r += (B[0] - r) * w; g += (B[1] - g) * w; b += (B[2] - b) * w;
      }
      const k = (py * n + px) * 4;
      d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
    }
  }
  gc.putImageData(img, 0, 0);
}

/** over = andel 0..1 av ringen i lera: farten över rullkurvan under rullningen (UI-47). */
export function setRing(mode, main, sub, progress, over = 0) {
  const wrap = $('d-ringwrap');
  wrap.dataset.mode = mode;
  if (mode === 'paused') $('drive').dataset.state = 'paus';   // UI-19: även under ny rutt
  // Släpp om och Rullar: siffran först, vad den gäller under (UI-05)
  wrap.classList.toggle('lead-num', mode === 'approach' || mode === 'coasting');
  $('d-main').textContent = main;
  $('d-sub').textContent = sub;
  const p = Math.max(0, Math.min(1, progress)) * 100;
  $('d-ring').setAttribute('stroke-dasharray', `${p} ${100 - p}`);
  const o = Math.round(Math.max(0, Math.min(1, over)) * 100);
  $('d-ringover').setAttribute('stroke-dasharray', `${o} ${100 - o}`);
  wrap.classList.toggle('over', o > 0);
  wrap.classList.toggle('flash', mode === 'coasting' && releaseFresh());
}

/** "1,2 km" → ["1,2", "km"], för siffra och enhet i olika storlek. */
function splitDist(m) {
  return splitLast(fmtDist(m));
}
/** "8 s" → ["8", "s"], "→ 22 km/h" → ["→ 22", "km/h"]; "SLÄPP" står ensamt. */
function splitLast(t) {
  const i = t.lastIndexOf(' ');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)];
}
/** UI-22: logiken finns i js/drive/instruction.js; här samlas tillståndet från driveSession, driveUi och plan. */
function instruction(view) {
  const plan = drivePlan();
  return buildInstruction(view, {
    plan,
    approachDist: driveSession.engine?.approachDist ?? (driveUi.truck ? TRUCK.approachDist : 800),
    phase: view.mode === 'coasting' ? releasePhase() : null,
    freeText: plan?.free && view.mode === 'free' ? freeRoadText(view) : '',
  });
}

/** Bromsbrickan (UI-06): texten sätts bara när den ändras, så att role=status inte läser upp den hela tiden. */
export function setBrakeBadge(bt) {
  if (driveUi.brakeTxt === bt) return;
  driveUi.brakeTxt = bt;
  $('d-braketxt').textContent = bt;
  $('d-brake').hidden = !bt;
}

/** Ringen som instruktion: rubrik, avstånd och båge efter läget. */
function renderRingInstr(view, ins) {
  const over = ins.urgent ? 0 : ringOver(coastDev(view));   // UI-47; inte under Släpp nu
  if (ins.big != null) setRing(view.mode, ins.label, ins.big, ins.progress, over);
  else setRing(view.mode, ins.ringHead, ins.dist != null ? fmtDist(ins.dist) : '', ins.progress, over);
  $('d-target').textContent = ins.ringNote ?? ins.note;
}

/** Ritar instruktionen efter registrets render-namn (js/drive/parts.js). */
function instrRenderer(name) {
  switch (name) {
    // UI-48: Stor ritar både ring och block, så att inget står kvar med gammalt innehåll när sizeInstr byter
    case 'stor': return (view, ins) => { renderRingInstr(view, ins); renderBlock(ins); };
    case 'timeline': return (view, ins) => renderTimeline(view, ins);
    case 'map': return (view, ins) => renderMapCard(ins);
    case 'slapp': return (view, ins, kind) => renderSlappvy(view, ins, kind);
  }
  return () => {};
}

export function renderDrive(view, obs = null) {
  if (!ctx) return;
  const plan = drivePlan();
  driveUi.lastView = view;
  $('d-speed').textContent = view.paused === 'nogps' ? '–' : kmh(view.v || 0);
  $('d-ringspeed').firstChild.textContent = $('d-speed').textContent;
  updateDriveLocks(view.paused === 'nogps' ? null : (view.v || 0) * 3.6);
  if (plan?.free) {
    const secs = Math.max(0, Math.round(Date.now() / 1000 - (driveSession.free?.startWall ?? Date.now() / 1000)));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0'), ss = String(secs % 60).padStart(2, '0');
    $('d-remaining').innerHTML = `<span class="rec-dot small" aria-hidden="true"></span>${mm}:${ss} · ${esc(fmtDist(driveSession.free?.dist) || '0 m')}`;
  } else $('d-remaining').textContent = view.remaining != null ? fmtDist(view.remaining) + ' kvar' : '';
  const ins = instruction(view);
  $('drive').dataset.state = driveState(ins);   // UI-19: lägesfärgen för alla visningar
  setBrakeBadge(brakeText(ins.brake));
  const v = driveUi.view || profile().view;
  instrRenderer(instrPart(v.instr).render)(view, ins, v.instr);
  renderSigns(view);
  renderObdDrive();
  if (!plan) return;
  const s = view.s || 0;
  if (v.nasta !== 'av') renderUpcoming(view);
  if (v.hojd === 'pa') drawGrade(view);
  if (v.matdata === 'fartkurva') {
    const graph = speedGraphData(view);
    $('d-graph').hidden = !graph;
    $('d-graphhint').hidden = !!graph;
    if (graph) drawSpeedGraph($('d-graph'), graph);
    $('d-keycoast').textContent = graph?.adjusted ? 'rullkurva · justerad' : 'rullkurva';
  }
  if (driveUi.showMap) {
    const moving = (view.v || 0) > 3;
    const heading = moving || driveSession.compass == null ? smoothHeading(plan.route, s) : driveSession.compass;
    const free = plan.free ? { roads: driveSession.free.roads, trail: driveSession.free.trail, horizon: !!plan.horizon } : null;
    const hd = plan.free && driveSession.lastObs ? (travelHeading(driveSession.trail, driveSession.lastObs) ?? heading) : heading;
    const big = !!instrPart(v.instr).hostsMap;
    const viewMeters = big ? (driveUi.truck ? 1600 : 700) : (driveUi.truck ? 900 : 450);
    // Med kartan som instruktion ligger kortet längst ner: bilen ovanför det
    const carY = big ? Math.max(0.45, 1 - 150 / Math.max(1, $('d-mapwrap').clientHeight)) : 0.8;
    drawDrive($('d-map'), plan.route, plan.targets, s, hd, { limits: plan.limits, curves: plan.curves, signals: plan.signals, free, viewMeters, carY });
  }
}

/** Släppvyerna (fartmätare, rullkurva, släppljus): samma data som fartgrafen. */
function renderSlappvy(view, ins, kind) {
  const plan = drivePlan();
  const gd = plan ? speedGraphData(view) : null;
  const s = view.s || 0;
  let limit = gd?.limit ?? null;
  if (limit == null && plan) {
    const li = Math.min(plan.route.n - 1, Math.max(0, Math.round(s / plan.route.step)));
    if (plan.limits?.[li] != null) limit = plan.limits[li] / 3.6;
  }
  // UI-23: samma rubrik och avstånd som ringen (instrLine), aldrig "Gasa"
  const head = instrLine(ins);
  const sub = instrSub(ins);
  drawSlappvy($('d-cv'), kind, {
    mode: view.mode, s, v: view.paused === 'nogps' ? null : view.v || 0, target: gd?.target ?? null, profile: gd?.profile ?? null,
    releaseS: gd?.releaseS ?? null, hist: driveSession.speedHist || [], limit, distToRelease: view.distToRelease,
    fresh: releaseFresh(), brakeNeeded: !!view.brakeNeeded, head, sub,
    span: driveSession.engine?.approachDist ?? (driveUi.truck ? TRUCK.approachDist : 800),
  });
}

function renderBlock(ins) {
  const el = $('d-block');
  el.dataset.mode = ins.mode;
  el.classList.toggle('urgent', ins.urgent);
  // Kompakt block visar inte sub: skälet till pausen får stå i eyebrow (UI-02)
  $('d-beye').textContent = ins.mode === 'paused' && driveUi.blockSub === false ? ins.sub : ins.eyebrow;
  const bt = blockText(ins, { compact: driveUi.blockSub === false });
  $('d-bhead').textContent = bt.head;
  if (ins.big) {
    const [n, u] = splitLast(ins.big);
    $('d-bnum').innerHTML = u ? `${esc(n)}<small> ${esc(u)}</small>` : esc(n);
  } else if (ins.dist != null) {
    const [n, u] = splitDist(ins.dist);
    $('d-bnum').innerHTML = `${esc(n)}<small> ${esc(u)}</small>`;
  } else $('d-bnum').textContent = '';
  fitBnum();
  $('d-bsub').textContent = driveUi.blockSub === false ? '' : bt.sub;
  $('d-bbarlbl').textContent = bt.bar;
  $('d-bbar').style.width = `${Math.round(Math.max(0, Math.min(1, ins.progress)) * 100)}%`;
}

/** UI-43: krymp blockets siffra om raden ('→ 50 km/h') inte ryms i bredden, t.ex. vid stor text.
 *  Mäter alltid från basstorleken (data-num), så siffran växer tillbaka när texten blir kortare. */
function fitBnum() {
  const el = $('d-bnum'); if (!el || !el.textContent) return;
  const box = $('d-instr'); const base = parseFloat(box.dataset.num || '0'); if (!base) return;
  const ratio = parseFloat(box.dataset.ratio || '0.4');
  box.style.setProperty('--blk-num', `${base}px`); box.style.setProperty('--blk-unit', `${Math.round(base * ratio)}px`);
  const f = fitBlockNum(base, el.scrollWidth, el.clientWidth, 28, ratio);
  if (f.num === base) return;
  box.style.setProperty('--blk-num', `${f.num}px`); box.style.setProperty('--blk-unit', `${f.unit}px`);
}

const SQUARE_KINDS = new Set(['traffic_signals', 'stop', 'give_way']);
function renderTimeline(view, ins) {
  const plan = drivePlan();
  const s = view.s || 0;
  const tgt = view.target;
  let releaseS = null, coastTo = null;
  if (view.mode === 'approach' && tgt) { releaseS = s + view.distToRelease; coastTo = tgt.s; }
  if (view.mode === 'coasting' && tgt) { releaseS = s; coastTo = tgt.s; }
  const tl = timeline(plan?.targets || [], s, { truck: driveUi.truck, releaseS, coastTo });
  const pct = f => `${((1 - f) * 100).toFixed(1)}%`;
  let html = '';
  if (tl.coast) html += `<div class="tl-coast" style="top:${pct(tl.coast.to)};bottom:${(tl.coast.from * 100).toFixed(1)}%"></div>`;
  for (const m of tl.marks) {
    const goal = tgt && m.target === tgt;
    html += `<div class="tl-mark${SQUARE_KINDS.has(m.target.kind) ? ' sq' : ''}${goal ? ' goal' : ''}" style="top:${pct(m.f)}"></div>`;
  }
  // Mål i rad med samma text får en gemensam etikett
  const groups = groupMarks(tl.marks, describeTarget);
  for (const g of groups) {
    const goal = tgt && g.marks.some(m => m.target === tgt);
    const dists = g.marks.map(m => fmtDist(m.dist)).join(' · ');
    html += `<div class="tl-label${goal ? ' goal' : ''}"><b>${esc(g.text)}</b><span>${esc(dists)}${goal && view.mode === 'approach' ? ' · släpp om ' + esc(fmtTimeTo(view.distToRelease, view.v)) : ''}</span></div>`;
  }
  const box = $('d-tlmarks');
  box.innerHTML = html;
  // Etiketter för mål som ligger tätt flyttas isär (bilen längst ner) men
  // stannar inom vägremsan; de som inte får plats döljs
  const H = box.clientHeight;
  const ys = placeLabels(groups.map(g => (1 - g.marks[0].f) * H), H, 42);
  box.querySelectorAll('.tl-label').forEach((el, i) => {
    if (ys[i] == null) el.hidden = true;
    else el.style.top = `${ys[i].toFixed(0)}px`;
  });
  $('d-tlscale').textContent = `${tl.scale / 1000} km`;
  $('d-tlroad').setAttribute('aria-label', tl.marks.length
    ? 'Vägen framåt: ' + tl.marks.map(m => `${describeTarget(m.target)} om ${fmtDist(m.dist)}`).join(', ')
    : `Inga fartmål inom ${tl.scale / 1000} km`);
  const card = $('d-tlcard');
  card.classList.toggle('urgent', ins.urgent);
  if (ins.urgent) {
    $('d-tleye').textContent = 'Nu'; $('d-tlhead').textContent = ins.head; $('d-tlside').textContent = '';
  } else if (ins.mode === 'approach' || ins.mode === 'coasting') {
    $('d-tleye').textContent = ins.label || ins.head;
    $('d-tlhead').textContent = ins.big ?? fmtDist(ins.dist);
    $('d-tlside').textContent = ins.mode === 'approach' ? ins.sub : (ins.ringNote || '');
  } else {
    $('d-tleye').textContent = ins.head;
    $('d-tlhead').textContent = view.distToNext != null ? fmtDist(view.distToNext) : '–';
    $('d-tlside').textContent = ins.sub || (view.next ? describeTarget(view.next) : '');
  }
}

function renderMapCard(ins) {
  const card = $('d-mapwrap').querySelector('.map-card');
  card.classList.toggle('urgent', ins.urgent);
  $('d-mapeye').textContent = ins.eyebrow || ins.head;
  $('d-maphead').textContent = ins.urgent ? ins.head
    : ins.big ? `${ins.big} ${ins.label}`
    : ins.dist != null ? `${ins.head} ${ins.mode === 'coasting' ? '· ' : ''}${fmtDist(ins.dist)}` : (ins.sub || ins.head);
}

/** Nästa mål efter det som styr nu, eller en lista med de närmaste. */
function renderUpcoming(view) {
  const plan = drivePlan();
  const v = driveUi.view;
  const s = view.s || 0;
  const look = driveSession.engine?.lookahead ?? (driveUi.truck ? TRUCK.lookahead : 5000);
  const ups = upcoming(plan.targets, s, { n: 4, within: look });
  if (v.nasta === 'nasta') {
    // Målet efter det som instruktionen visar: i fri väg närmaste målet, annars målet som styr
    const shown = view.mode === 'free' ? view.next : view.target;
    // UI-09: kortet visas bara när nästa mål ligger inom ca 1 km från det som visas
    const after = nextAfter(ups, shown, s);
    $('d-next').classList.toggle('far', !after);
    if (after) {
      $('d-nextt').textContent = describeTarget(after.target);
      $('d-nextd').textContent = fmtDist(after.dist);
    }
  } else {
    const rows = ups.slice(0, 3);
    $('d-listrows').innerHTML = rows.length ? rows.map(u => {
      const go = view.target && u.target === view.target;
      const sub = go && view.mode === 'approach' ? `släpp om ${fmtTimeTo(view.distToRelease, view.v)}` : go && view.mode === 'coasting' ? 'rullar nu' : '';
      return `<li${go ? ' class="go"' : ''}><b>${esc(fmtDist(u.dist))}</b><span>${esc(describeTarget(u.target))}${sub ? `<small>${esc(sub)}</small>` : ''}</span></li>`;
    }).join('') : `<li><span><small>Inga fartmål inom ${esc(fmtDist(look))}</small></span></li>`;
  }
}

/** Höjdprofilen framåt med släpp-punkt och mål. Bil 2 km, lastbil 5 km. */
function drawGrade(view) {
  const plan = drivePlan();
  const cv = $('d-grade');
  const route = plan.route;
  const s0 = view.s || 0;
  const range = driveUi.truck ? 5000 : 2000;
  const grade = route.hasEle ? gradeAvg(route, s0) : null;
  $('d-gradelabel').textContent = route.hasEle
    ? `Höjd · ${range / 1000} km framåt · ${grade >= 0 ? '+' : '−'}${Math.abs(grade * 100).toFixed(1).replace('.', ',')} %`
    : 'Höjddata saknas för vägen';
  cv.hidden = !route.hasEle;
  if (!route.hasEle) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const end = Math.min(route.length, s0 + range);
  const n = 60, pts = [];
  for (let i = 0; i <= n; i++) { const x = s0 + (end - s0) * i / n; pts.push([x, elevationAt(route, x)]); }
  let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
  if (hi - lo < 20) { const m = (hi + lo) / 2; lo = m - 10; hi = m + 10; }
  const X = x => (x - s0) / range * w, Y = e => 8 + (1 - (e - lo) / (hi - lo)) * (h - 14);
  const col = tok;
  g.beginPath(); g.moveTo(0, h);
  for (const [x, e] of pts) g.lineTo(X(x), Y(e));
  g.lineTo(X(end), h); g.closePath();
  g.fillStyle = col('--surface'); g.fill();
  g.beginPath();
  pts.forEach(([x, e], i) => (i ? g.lineTo(X(x), Y(e)) : g.moveTo(X(x), Y(e))));
  g.strokeStyle = col('--muted'); g.lineWidth = 2; g.stroke();
  const tgt = view.target;
  if (tgt && tgt.s <= end) {
    const tx = X(tgt.s);
    g.strokeStyle = col('--fg'); g.lineWidth = 2;
    g.beginPath(); g.moveTo(tx, Y(elevationAt(route, tgt.s)) - 10); g.lineTo(tx, h); g.stroke();
    g.beginPath(); g.arc(tx, Y(elevationAt(route, tgt.s)) - 14, 5, 0, Math.PI * 2); g.fillStyle = col('--bg'); g.fill(); g.stroke();
  }
  if (view.mode === 'approach' && view.distToRelease <= range) {
    const rx = X(s0 + view.distToRelease);
    g.strokeStyle = col('--release'); g.setLineDash([4, 4]); g.lineWidth = 2;
    g.beginPath(); g.moveTo(rx, 4); g.lineTo(rx, h); g.stroke(); g.setLineDash([]);
    g.fillStyle = col('--accent'); g.font = canvasFont(600, 14); g.textBaseline = 'top';
    g.textAlign = rx > w - 60 ? 'right' : 'left';
    g.fillText('SLÄPP', rx + (rx > w - 60 ? -6 : 6), 2);
  }
}

/** Instruktionens storlek efter utrymmet som blir kvar. */
export function sizeInstr() {
  if (!ctx) return;
  applyTextTier();
  const box = $('d-instr');
  if (!box || $('drive').hidden) return;
  const kind = driveUi.view?.instr || 'ring';
  const part = instrPart(kind);
  // UI-30: i pennläget ligger rubrikraden överst i ramen (padding-top)
  const innerH = box.clientHeight - (parseFloat(getComputedStyle(box).paddingTop) || 0);
  if (part.size === 'stor') {
    // UI-48: Stor visar ringen, men blocket när det är lågt eller i liggande helskärm.
    // Helskärm med ringen: farten står under ringen och tar sin höjd av utrymmet
    const avail = innerH - (driveUi.focus ? 54 : 0);
    const lay = bigLayout(avail, { focus: !!driveUi.focus, width: box.clientWidth });
    driveUi.bigLayout = lay;
    // Alltid: applyDriveView döljer d-block varje gång vyn används
    $('d-ringwrap').hidden = lay === 'block';
    $('d-block').hidden = lay !== 'block';
    $('drive').classList.toggle('ring-focus', !!driveUi.focus && lay !== 'block');
    if (lay === 'ring') {
      const sz = instrSize('ring', avail, { truck: !!driveUi.truck, width: box.clientWidth });
      box.style.setProperty('--ring-d', `${sz.d}px`);
      const wrap = $('d-ringwrap');
      wrap.classList.toggle('compact', sz.compact);
      wrap.classList.toggle('no-note', !sz.note);
      if (sz.compact) {
        wrap.style.setProperty('--ring-dist', `${sz.dist}px`);
        wrap.style.setProperty('--ring-head', `${Math.max(16, sz.head)}px`);
        wrap.style.setProperty('--ring-note', `${Math.max(16, sz.sub)}px`);
      }
    } else {
      const sz = instrSize('block', innerH, { truck: !!driveUi.truck, width: box.clientWidth });
      box.style.setProperty('--blk-num', `${sz.num}px`);
      box.style.setProperty('--blk-head', `${sz.head}px`);
      box.style.setProperty('--blk-unit', `${sz.unit}px`);
      box.dataset.num = sz.num; box.dataset.ratio = sz.unit / sz.num;
      $('d-block').classList.toggle('compact', sz.compact);
      fitBnum();
      if (driveUi.blockSub !== sz.sub) { driveUi.blockSub = sz.sub; if (driveUi.lastView) renderDrive(driveUi.lastView); }
    }
  }
  // Tidslinjens etiketter och kartan räknas i pixlar: rita om vid ny storlek
  if (part.size === 'redraw' && driveUi.lastView && driveUi.instrH !== box.clientHeight) {
    driveUi.instrH = box.clientHeight;
    renderDrive(driveUi.lastView);
  }
}

// ---------- Fartkurva ----------
export function resetSpeedGraph() {
  if (!ctx) return;
  driveSession.speedHist = [];
  driveSession.graph = { key: null, profile: null, release: null };
}

/** Förarens fart längs rutten, för den svarta linjen i grafen. */
export function recordSpeed(view, obs) {
  if (!ctx) return;
  const h = driveSession.speedHist || (driveSession.speedHist = []);
  if (view.mode === 'paused' || view.paused || view.s == null) return;
  const v = obs.speed ?? view.v;
  if (v == null || !Number.isFinite(v)) return;
  const last = h[h.length - 1];
  if (last && view.s < last[0] - 30) h.length = 0; // ny rutt eller hopp bakåt
  if (last && Math.abs(view.s - last[0]) < 0.5) last[1] = v;
  else h.push([view.s, v]);
  while (h.length && h[0][0] < view.s - GRAPH.histKeep) h.shift();
}

/** UI-47: km/h över rullkurvan under rullningen, eller null (ingen kurva, ingen GPS). */
function coastDev(view) {
  const plan = drivePlan();
  if (view.mode !== 'coasting' || view.paused === 'nogps' || !plan) return null;
  const gd = speedGraphData(view);
  if (!gd?.profile) return null;
  return slappFas({ mode: 'coasting', s: view.s || 0, v: view.v || 0, profile: gd.profile }).dev;
}

/**
 * Grafens data när den ska visas: ett mål närmar sig (släpp om … eller
 * rullar), inom GRAPH.maxAhead, och föraren har inte valt kartan.
 */
export function speedGraphData(view) {
  if (!ctx) return null;
  const plan = drivePlan();
  if (view.mode !== 'approach' && view.mode !== 'coasting') return null;
  const target = view.target;
  const s = view.s || 0, v = view.v || 0;
  if (!target || target.s - s > GRAPH.maxAhead || target.s < s) return null;
  const m = driveSession.engine?.model || model();
  const gr = driveSession.graph || (driveSession.graph = { key: null, profile: null, release: null });
  const key = `${target.id ?? target.s}|${target.v}|${m.A.toFixed(3)}|${m.C}`;
  if (gr.key !== key) {
    const grade = plan.route.hasEle ? x => gradeAt(plan.route, x) : () => 0;
    gr.profile = coastProfile(target, Math.max(0, target.s - GRAPH.maxAhead - GRAPH.behind - 100), grade, m);
    gr.key = key;
  }
  // Släpp-punkten följer farten fram till släppet och ligger sedan still
  const id = target.id ?? target.s;
  if (view.mode === 'approach') {
    const r = releaseOnProfile(gr.profile, v);
    gr.release = { id, s: r };
  } else if (!gr.release || gr.release.id !== id || gr.release.s == null) {
    gr.release = { id, s };
  }
  const li = Math.min(plan.route.n - 1, Math.max(0, Math.round(s / plan.route.step)));
  const limit = plan.limits?.[li] != null ? plan.limits[li] / 3.6 : null;
  return { s, v, hist: driveSession.speedHist || [], target, profile: gr.profile, releaseS: gr.release.s, limit, adjusted: !!driveSession.liveAdj, envelope: routeEnvelope(m) };
}


/** Hastighetsgräns och rekommenderad kurvfart vid bilens läge. */
function renderSigns(view) {
  const plan = drivePlan();
  if (!plan) return;
  const s = view.s || 0;
  const vk = (view.v || 0) * 3.6;
  const i = Math.min(plan.route.n - 1, Math.max(0, Math.round(s / plan.route.step)));
  const limit = plan.limits[i];
  const lim = $('d-limit');
  // UI-20: okänd gräns är en grå skylt med '?', inte en dold skylt
  lim.hidden = false;
  lim.classList.toggle('unknown', limit == null);
  lim.textContent = limit == null ? '?' : limit;
  lim.setAttribute('aria-label', limit == null ? 'Hastighetsgräns okänd' : `Hastighetsgräns ${limit}`);
  $('d-osmdot').hidden = !plan.partial;

  // Kurva vi är i, eller nästa inom 300 m
  const cur = (plan.curves || []).find(c => s >= c.s - 300 && s <= c.sEnd + 10);
  const cs = $('d-curve');
  cs.hidden = !cur;
  // UI-05: kurvskylten döljs när instruktionen redan gäller samma kurva
  const same = cur && view.target?.kind === 'curve' && (view.mode === 'approach' || view.mode === 'coasting')
    && view.target.s >= cur.s - 50 && view.target.s <= cur.sEnd + 10;
  if (same) cs.hidden = true;
  let rec = limit;
  if (cur) {
    const ck = kmh(cur.v);
    const inside = s >= cur.s;
    cs.querySelector('b').textContent = ck;
    cs.classList.toggle('left', cur.dir === 'left');
    if (inside) rec = rec == null ? ck : Math.min(rec, ck);
  }
  const over = view.paused !== 'nogps' && rec != null && vk > rec + 3;
  $('d-speed').parentElement.classList.toggle('over', over);
  $('d-ringspeed').classList.toggle('over', over);
  // UI-19: för fort visas också med form: ram (CSS) och överskottet i km/h
  const overText = over ? `+${Math.round(vk - rec)}` : '';
  for (const id of ['d-speedover', 'd-ringspeedover']) {
    $(id).textContent = overText;
    $(id).hidden = !over;
  }
}

/** Kurs längs rutten över de närmaste ca 50 m – lugnare än enskilda segment. */
function smoothHeading(route, s) {
  const [x0, y0] = xyAt(route, Math.max(0, s - 10));
  const [x1, y1] = xyAt(route, Math.min(route.length, s + 40));
  if (Math.hypot(x1 - x0, y1 - y0) < 1) return headingAt(route, s);
  return (Math.atan2(x1 - x0, y1 - y0) * 180 / Math.PI + 360) % 360;
}

// ---------- Bilvärdena: OBD-raden, pedalbågen och brickan (UI-33 steg 11) ----------
/** Förbrukning som värde och enhet för rutan "Bränsle". */
function fuelCell(f) {
  if (!f) return { v: '–', u: '' };
  const n1 = x => x.toFixed(1).replace('.', ',');
  if (f.cut && f.lh < 0.05) return { v: '0', u: 'l/100 km' };
  if (f.l100 != null) return { v: n1(Math.min(99, f.l100)), u: 'l/100 km' };
  return { v: n1(f.lh), u: 'l/h' };
}

/** Exempelvärden för förhandsvisningen av körvyn. */
const PREVIEW_OBD = { t: Infinity, pedal: 0, released: true, rpm: 1150, fuelCut: true, load: 14, coolant: 88 };

/** Körtid i sekunder (GPS-tid sedan första positionen). */
function driveSecs() {
  const t0 = driveSession.engine?.stats?.startT;
  return t0 != null && driveSession.lastObs ? Math.max(0, driveSession.lastObs.t - t0) : null;
}
/** Körd sträcka i meter. */
function driveDist() {
  const plan = drivePlan();
  if (plan?.free) return driveSession.free?.dist ?? null;
  return driveSession.engine?.stats?.distance ?? null;
}

/** Exempelvärden för fälten i förhandsvisningen (de som inte kommer från PREVIEW_OBD). */
const PREVIEW_FIELDS = { bransle: { v: '0', u: 'l/100 km' }, sparat: { v: '35', u: 'ml' }, snitt: { v: '54', u: 'km/h' }, tid: { v: '12:40', u: '' }, kord: { v: '11,4', u: 'km' } };

/** Värde och enhet för ett fält i rutorna. s = senaste OBD-värden (eller null). */
function fieldValue(id, s) {
  const plan = drivePlan();
  const none = { v: '–', u: '' };
  const n1 = x => x.toFixed(1).replace('.', ',');
  // UI-31: utan sparad dosa får OBD-fälten inga exempelvärden i förhandsvisningen
  if (driveUi.preview && PREVIEW_FIELDS[id] && (!FIELDS[id].obd || ctx.hasObd())) return PREVIEW_FIELDS[id];
  switch (id) {
    case 'gas': return !s ? none : s.cruise ? { v: 'farthållare', u: '' } : s.pedal != null ? { v: `${Math.round(s.pedal)}`, u: '%' } : none;
    case 'bransle': return s ? fuelCell(driveSession.fuelNow) : none;
    case 'varvtal': return s?.rpm != null ? { v: Math.round(s.rpm).toLocaleString('sv-SE'), u: '' } : none;
    case 'last': return s?.load != null ? { v: `${Math.round(s.load)}`, u: '%' } : none;
    case 'kylvatska': return s?.coolant != null ? { v: `${Math.round(s.coolant)}`, u: '°C' } : none;
    case 'sparat': {
      if (!driveSession.saving || !driveSession.obdUsed) return none;
      const ml = Math.round(driveSession.saving.totalL() * 1000);
      return ml >= 1000 ? { v: n1(ml / 1000), u: 'l' } : { v: String(ml), u: 'ml' };
    }
    case 'lutning': {
      const lv = driveUi.lastView;
      if (!plan?.route || !lv) return none;
      const g = gradeAvg(plan.route, lv.s || 0, 50) * 100;
      const r = Math.round(g * 10) / 10;
      return { v: (r > 0 ? '+' : r < 0 ? '−' : '') + n1(Math.abs(r)), u: '%' };
    }
    case 'snitt': {
      const t = driveSecs(), d = driveDist();
      return t > 10 && d != null ? { v: String(Math.round(d / t * 3.6)), u: 'km/h' } : none;
    }
    case 'tid': {
      const t = driveSecs();
      if (t == null) return none;
      const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = Math.floor(t % 60);
      return { v: h ? `${h}:${String(m).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`, u: h ? 'h' : '' };
    }
    case 'kord': {
      const d = driveDist();
      return d == null ? none : d < 1000 ? { v: String(Math.round(d / 10) * 10), u: 'm' } : { v: n1(d / 1000), u: 'km' };
    }
  }
  return none;
}

/** Pedalbågen, brickan och värdena i körvyn, efter profilens val. */
export function renderObdDrive() {
  if (!ctx) return;
  if (!driveSession.engine && !driveUi.preview) return;
  // UI-31: Värden som de blir i bilen. Utan sparad dosa visar förhandsvisningen inga påhittade OBD-värden
  const hasObd = ctx.hasObd();
  const { mode, falt, needsObd } = shownValues(driveUi.view, hasObd);
  const live = driveUi.preview ? hasObd : obdActive();
  const s = driveUi.preview ? (hasObd ? PREVIEW_OBD : null) : live ? obd().last : null;
  // Rutorna syns utan dosa om något fält inte behöver den, och alltid i förhandsvisningen och när körvyn redigeras
  const on = mode !== 'av' && (live || driveUi.preview || driveUi.editing || (mode === 'allt' && falt.some(f => !FIELDS[f].obd)));
  const arc = $('d-pedalarc');
  arc.toggleAttribute('hidden', !live || mode === 'av');
  const row = $('d-obdrow');
  const wasHidden = row.hidden;
  row.hidden = !on;
  // UI-30: rubrikraden (namn, ⇄, ×) följer ramens synlighet i redigeringsläget
  if (driveUi.editing && wasHidden !== row.hidden) renderEditUi();
  row.classList.toggle('all', mode === 'allt');
  if (live) {
    arc.classList.toggle('released', !!s.released);
    $('d-pedalfg').setAttribute('stroke-dasharray', `${(s.pedal ?? 0).toFixed(1)} 100`);
  }
  const ebrake = $('d-ebrake');
  ebrake.hidden = !live || !(s.fuelCut ?? engineBraking(s));
  if (live) ebrake.textContent = s.fuelCut ? 'Bränsle av' : 'Motorbroms';
  if (on && mode === 'allt') {
    const ed = !!driveUi.editing;
    const plus = ed && falt.length < MAX_FIELDS;
    // Samma rutor som förut: bara värdena byts, så att ett tryck på en ruta inte tappas
    const key = `${falt.join(',')}|${ed}`;
    if (row.dataset.cells !== key) {
      row.dataset.cells = key;
      row.querySelectorAll('.obd-cell').forEach(c => c.remove());
      const label = id => esc(FIELDS[id].label);
      const short = id => esc(FIELDS[id].short || FIELDS[id].label);
      const html = falt.map((id, i) => (ed
        ? `<button type="button" class="obd-cell" data-slot="${i}" aria-label="${label(id)}: byt eller ta bort"><span>${short(id)}</span><b></b></button>`
        : `<span class="obd-cell"><span>${short(id)}</span><b></b></span>`)).join('')
        + (plus ? `<button type="button" class="obd-cell ed-plus" data-slot="add" aria-label="Lägg till ruta"><span>${falt.length + 1 >= MAX_FIELDS ? 'Ny' : 'Lägg till'}</span><b>+</b></button>` : '');
      row.style.setProperty('--cells', String(Math.max(1, falt.length + (plus ? 1 : 0))));
      row.insertAdjacentHTML('afterbegin', html);
    }
    const cells = row.querySelectorAll('.obd-cell:not(.ed-plus) > b');
    falt.forEach((id, i) => {
      const f = fieldValue(id, s);
      // Text i stället för siffra (farthållare) får mindre stil för att rymmas i cellen
      cells[i].className = /^[a-zåäö]/i.test(f.v) ? 'txt' : '';
      cells[i].innerHTML = `${esc(f.v)}${f.u ? `<small> ${esc(f.u)}</small>` : ''}`;
      cells[i].parentElement.classList.toggle('needs-obd', FIELDS[id].obd && !hasObd);
    });
    $('d-obdline').innerHTML = '';
  } else {
    row.querySelectorAll('.obd-cell').forEach(c => c.remove());
    delete row.dataset.cells;
  }
  row.classList.toggle('needs-obd', needsObd);
  $('d-obdneed').hidden = !needsObd || !on;
  if (on && mode !== 'allt') {
    const gas = fieldValue('gas', s), rpm = fieldValue('varvtal', s);
    $('d-obdline').innerHTML = `gas <b>${esc(gas.v)}${gas.u ? ' ' + esc(gas.u) : ''}</b> · <b>${esc(rpm.v)}</b> rpm`;
  }
  const b = driveSession.badge;
  const badge = $('d-badge');
  badge.hidden = !b || Date.now() > b.until;
  if (b && !badge.hidden) { badge.textContent = b.text; badge.className = 'ring-badge' + (b.late ? ' late' : '') + (b.muted ? ' muted' : ''); }
  // UI-18: utanför ringen visas samma kvitto under instruktionen, i alla andra visningar
  const rc = $('d-receipt');
  const showRc = !badge.hidden && !(instrPart(driveUi.view?.instr).size === 'stor' && driveUi.bigLayout !== 'block');
  rc.hidden = !showRc;
  if (showRc) { rc.textContent = b.text; rc.className = 'cue-receipt' + (b.late ? ' late' : '') + (b.muted ? ' muted' : ''); }
}
