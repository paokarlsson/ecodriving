import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute, matchToRoute, curveTargets, gradeAt, gradeAvg } from '../js/route.js';
import { releasePoint, coastCurveSpeed, coastDistance, fitAC, decel, DEFAULT_MODEL } from '../js/physics.js';
import { parseMaxspeed, assignLimits, buildTargets, mergeTargets, countKinds } from '../js/osm.js';
import { CoastRecorder, analyzeRun, combineRuns } from '../js/calibration.js';
import { DriveEngine, releaseMessage, brakeInfo } from '../js/drive.js';
import { demoData } from '../js/demo.js';
import { SimCar } from '../js/sim.js';
import { makeProjector } from '../js/geo.js';

const model = { A: 0.4, C: 0.0004 };
const flat = () => 0;

test('parseMaxspeed', () => {
  assert.equal(parseMaxspeed('50'), 50);
  assert.equal(parseMaxspeed('30 mph'), 48);
  assert.equal(parseMaxspeed('SE:urban'), 50);
  assert.equal(parseMaxspeed('SE:rural'), 70);
  assert.equal(parseMaxspeed('70;50'), 50);
  assert.equal(parseMaxspeed('none'), null);
  assert.equal(parseMaxspeed(undefined), null);
});

test('releasePoint på plan väg stämmer med rullsträckan', () => {
  const v0 = 70 / 3.6, vt = 50 / 3.6;
  const d = coastDistance(v0, vt, model);
  const rp = releasePoint({ s: 2000, v: vt }, v0, 0, flat, model, { step: 1 });
  assert.ok(Math.abs((2000 - rp.release) - d) < 3, `${2000 - rp.release} vs ${d}`);
  assert.equal(rp.late, false);
  assert.equal(rp.brakeNeeded, false);
});

test('releasePoint: uppför ger kortare rullsträcka, nedför längre', () => {
  const v0 = 70 / 3.6;
  const t = { s: 3000, v: 30 / 3.6 };
  const r0 = releasePoint(t, v0, 0, flat, model);
  const up = releasePoint(t, v0, 0, () => 0.02, model);
  const down = releasePoint(t, v0, 0, () => -0.02, model);
  assert.ok(3000 - up.release < 3000 - r0.release);
  assert.ok(3000 - down.release > 3000 - r0.release);
});

test('releasePoint: brant nedför kräver broms', () => {
  const rp = releasePoint({ s: 1000, v: 0 }, 20, 0, () => -0.08, model);
  assert.equal(rp.brakeNeeded, true);
});

test('releasePoint: för sent / onödigt', () => {
  const late = releasePoint({ s: 50, v: 0 }, 25, 0, flat, model);
  assert.equal(late.late, true);
  assert.equal(late.release, 0);
  const nn = releasePoint({ s: 500, v: 20 }, 15, 0, flat, model);
  assert.equal(nn.notNeeded, true);
});

test('fitAC återskapar A och C', () => {
  const pts = [];
  for (let v = 8; v <= 22; v += 0.5) pts.push({ v, a: 0.35 + 0.0005 * v * v + (Math.sin(v * 7) * 0.005) });
  const f = fitAC(pts);
  assert.ok(Math.abs(f.A - 0.35) < 0.02, `A=${f.A}`);
  assert.ok(Math.abs(f.C - 0.0005) < 0.0001, `C=${f.C}`);
  assert.ok(f.r2 > 0.95);
});

function synthRun({ A, C, grade = 0, wind = 0, dir = 1, t0 = 0 }) {
  // Simulerar ett rullprov 85 → 28 km/h med 1 Hz GPS
  const proj = makeProjector(57.7, 11.9);
  const out = [];
  let v = 85 / 3.6, s = 0, t = t0;
  while (v > 28 / 3.6) {
    const [lat, lon] = proj.toLL(dir * s, 0);
    out.push({ t, v, lat, lon, alt: 10 + grade * s, accuracy: 4 });
    const a = A + C * (v + wind * dir) ** 2 + 9.81 * grade;
    for (let k = 0; k < 10; k++) { s += v * 0.1; v -= a * 0.1; }
    t += 1;
  }
  return out;
}

test('kalibrering: två riktningar tar ut lutning och vind', () => {
  const A = 0.45, C = 0.00042;
  const r1 = analyzeRun(synthRun({ A, C, grade: 0.008, wind: 2, dir: 1 }));
  const r2 = analyzeRun(synthRun({ A, C, grade: -0.008, wind: 2, dir: -1 }));
  assert.ok(r1.ok && r2.ok, r1.reason || r2.reason);
  const c = combineRuns([r1, r2]);
  assert.ok(c.ok, c.reason);
  assert.ok(Math.abs(c.A - A) < 0.05, `A=${c.A}`);
  assert.ok(Math.abs(c.C - C) < 0.00015, `C=${c.C}`);
});

test('kalibrering: underkänner backe och gas', () => {
  const hill = analyzeRun(synthRun({ A: 0.4, C: 0.0004, grade: 0.03 }));
  assert.equal(hill.ok, false);
  const events = [];
  const rec = new CoastRecorder(e => events.push(e.type));
  for (let t = 0; t < 5; t++) rec.addGps({ t, v: 80 / 3.6, lat: 0, lon: 0 });
  assert.equal(rec.state, 'recording');
  assert.deepEqual(events, ['cue']);
  rec.addGps({ t: 6, v: 75 / 3.6 });
  rec.addGps({ t: 7, v: 72 / 3.6 });
  rec.addGps({ t: 8, v: 78 / 3.6 });
  assert.equal(rec.state, 'failed');
});

test('kalibrering: inspelning slutar vid 30 km/h', () => {
  const rec = new CoastRecorder();
  const run = synthRun({ A: 0.4, C: 0.0004 });
  for (let t = -4; t < 0; t++) rec.addGps({ t, v: 85 / 3.6, lat: run[0].lat, lon: run[0].lon });
  for (const p of run) rec.addGps(p);
  rec.addGps({ ...run[run.length - 1], t: 999, v: 25 / 3.6 });
  assert.equal(rec.state, 'done');
  const res = analyzeRun(rec.result().gps);
  assert.ok(res.ok, res.reason);
});

test('rutt: omsampling, kartmatchning och lutning', () => {
  const { coords } = demoData();
  const r = buildRoute(coords);
  assert.ok(Math.abs(r.length - (1400 + Math.PI * 35 / 2 + 2400)) < 30, `length ${r.length}`);
  const [lat, lon] = r.proj.toLL(5, 600);
  const m = matchToRoute(r, lat, lon);
  assert.ok(Math.abs(m.s - 600) < 1);
  assert.ok(Math.abs(m.dist - 5) < 0.5);
  // Nedförsbacken
  const sDown = 1400 + 55 + 1200;
  assert.ok(gradeAt(r, sDown) < -0.03, `grade ${gradeAt(r, sDown)}`);
  assert.ok(Math.abs(gradeAt(r, 300)) < 0.001);
});

test('kurva hittas med rimlig fart', () => {
  const { coords } = demoData();
  const r = buildRoute(coords);
  const c = curveTargets(r, 2.5);
  assert.equal(c.length, 1);
  assert.ok(c[0].s > 1350 && c[0].s < 1430, `s=${c[0].s}`);
  const kmh = c[0].v * 3.6;
  assert.ok(kmh > 25 && kmh < 40, `${kmh} km/h`);
});

test('gränser och fartmål ur OSM-data', () => {
  const { coords, elements } = demoData();
  const r = buildRoute(coords);
  const L = assignLimits(r, elements);
  assert.equal(L[Math.round(500 / r.step)], 70);   // korsande 30-väg ignoreras vid 900 m
  assert.equal(L[Math.round(900 / r.step)], 70);
  assert.equal(L[Math.round(2000 / r.step)], 50);
  assert.equal(L[Math.round(3000 / r.step)], 70);
  assert.equal(L[r.n - 1], 40);
  const t = buildTargets(r, elements, L, { aLat: 2.5, giveWayKmh: 20, roundaboutKmh: 25 });
  const kinds = countKinds(t);
  assert.equal(kinds.traffic_signals, undefined, 'trafikljus räknas som gröna');
  assert.equal(kinds.roundabout, 1);
  assert.equal(kinds.give_way, 1);
  assert.equal(kinds.curve, 1);
  assert.ok(kinds.limit >= 2);
  assert.equal(t[t.length - 1].kind, 'end');
  assert.ok(!t.some(x => x.s > 850 && x.s < 950), 'inget fartmål vid ljuset (900 m)');
  const gw = t.find(x => x.kind === 'give_way');
  assert.ok(gw.v > 0, 'väjningsplikt: lägre fart, inget stopp');
});

test('stopplikt är stopp, väjningsplikt är det inte', () => {
  const { coords, elements } = demoData();
  const r = buildRoute(coords);
  const L = assignLimits(r, elements);
  const els = elements.map(e => e.id === 13 ? { ...e, tags: { highway: 'stop' } } : e);
  const t = buildTargets(r, els, L, { aLat: 2.5, giveWayKmh: 20 });
  const st = t.find(x => x.kind === 'stop');
  assert.ok(st, 'stopplikt finns');
  assert.equal(st.v, 0);
  assert.equal(countKinds(t).give_way, undefined);
});

test('mergeTargets behåller tidigaste läge och lägsta fart', () => {
  const m = mergeTargets([{ s: 100, v: 5, kind: 'a' }, { s: 120, v: 0, kind: 'b' }, { s: 300, v: 3, kind: 'c' }]);
  assert.equal(m.length, 2);
  assert.equal(m[0].s, 100);
  assert.equal(m[0].v, 0);
  assert.equal(m[0].kind, 'b');
});

test('körning på demorutten: signaler ges före varje fartmål och följs', () => {
  const { coords, elements } = demoData();
  const r = buildRoute(coords);
  const L = assignLimits(r, elements);
  const targets = buildTargets(r, elements, L, { aLat: 2.5, giveWayKmh: 20, roundaboutKmh: 25 });
  const eng = new DriveEngine(r, targets, model, { marginS: 1.5 });
  const car = new SimCar(r, L, model, { startV: 0 });
  const releases = [];
  let arrived = null;
  for (let i = 0; i < 3000 && !arrived; i++) {
    const obs = car.step(1, targets);
    const { events } = eng.update(obs);
    for (const e of events) {
      if (e.type === 'release') { releases.push({ s: obs.lat && eng.s, e }); car.onRelease(e.target); }
      if (e.type === 'arrived') arrived = e.stats;
    }
  }
  assert.ok(arrived, 'kom fram');
  assert.ok(releases.length >= 5, `releases ${releases.length}`);
  for (const r0 of releases) assert.ok(r0.s < r0.e.target.s, 'signal före målet');
  assert.ok(arrived.followed >= arrived.signals - 1, JSON.stringify(arrived));
  assert.ok(releaseMessage(releases[0].e).startsWith('Släpp'));
});

test('releaseMessage säger kurvans fart, samma tal som skylten', () => {
  assert.equal(releaseMessage({ target: { kind: 'curve', v: 25 / 3.6 } }), 'Släpp gasen, kurva 25');
  assert.equal(releaseMessage({ target: { kind: 'roundabout', v: 20 / 3.6 } }), 'Släpp gasen, rondell');
});

test('fartmål som kommer under körningen används, och redan signalerade mål upprepas inte', () => {
  const { coords, elements } = demoData();
  const r = buildRoute(coords);
  const L = assignLimits(r, elements);
  const full = buildTargets(r, elements, L, { aLat: 2.5, giveWayKmh: 20, roundaboutKmh: 25 });
  // Bara de första 400 m med vägdata, resten kurvor
  const near = elements.filter(el => {
    const p = el.type === 'node' ? el : el.geometry[0];
    const m = matchToRoute(r, p.lat, p.lon);
    return m && m.s < 400;
  });
  const partial = buildTargets(r, near, assignLimits(r, near), { aLat: 2.5, giveWayKmh: 20, roundaboutKmh: 25 });
  assert.ok(partial.length < full.length, `${partial.length} < ${full.length}`);
  const eng = new DriveEngine(r, partial, model, { marginS: 1.5 });
  const car = new SimCar(r, L, model, { startV: 0 });
  const fired = [];
  let swapped = false, arrived = null;
  for (let i = 0; i < 3000 && !arrived; i++) {
    const obs = car.step(1, full);
    if (!swapped && eng.s > 300) { eng.setTargets(full); swapped = true; }
    for (const e of eng.update(obs).events) {
      if (e.type === 'release') { fired.push(e.target.s); car.onRelease(e.target); }
      if (e.type === 'arrived') arrived = e.stats;
    }
  }
  assert.ok(swapped && arrived);
  for (let i = 1; i < fired.length; i++) assert.ok(fired[i] - fired[i - 1] >= 40, `dubbelsignal vid ${fired[i]}`);
  // Mål längre fram som bara finns i full data ger signal
  const late = full.filter(t => t.s > 800 && t.kind !== 'end' && !partial.some(p => Math.abs(p.s - t.s) < 40));
  if (late.length) assert.ok(late.some(t => fired.some(s => Math.abs(s - t.s) < 40)), 'nya mål signaleras');
});

test('körmotor pausar vid dålig GPS och utanför rutten', () => {
  const { coords } = demoData();
  const r = buildRoute(coords);
  const eng = new DriveEngine(r, [{ id: 0, s: r.length, v: 0, kind: 'end' }], DEFAULT_MODEL);
  const [lat, lon] = r.proj.toLL(0, 100);
  let out = eng.update({ t: 0, lat, lon, speed: 15, accuracy: 80 });
  assert.equal(out.view.mode, 'paused');
  assert.equal(out.events[0].type, 'pause');
  out = eng.update({ t: 1, lat, lon, speed: 15, accuracy: 5 });
  assert.equal(out.events[0].type, 'resume');
  const [la2, lo2] = r.proj.toLL(200, 120);
  for (let t = 2; t < 8; t++) out = eng.update({ t, lat: la2, lon: lo2, speed: 15, accuracy: 5 });
  assert.equal(out.view.paused, 'offroute');
});

test('fri väg i låg fart: nästa mål är det närmaste, inte målet i slutet', () => {
  const { coords } = demoData();
  const r = buildRoute(coords);
  const targets = [
    { id: 0, s: 600, v: 40 / 3.6, kind: 'curve' },
    { id: 1, s: 1200, v: 30 / 3.6, kind: 'curve' },
    { id: 2, s: r.length, v: 0, kind: 'end' },
  ];
  const eng = new DriveEngine(r, targets, DEFAULT_MODEL);
  const [lat, lon] = r.proj.toLL(0, 100);
  // 5 m/s: under båda kurvornas fart, så bara slutet kräver ett släpp
  const out = eng.update({ t: 0, lat, lon, speed: 5, accuracy: 5 });
  assert.equal(out.view.mode, 'free');
  assert.equal(out.view.target.kind, 'end', 'slutet styr släppet');
  assert.equal(out.view.next.id, 0, 'närmaste målet visas');
  assert.ok(Math.abs(out.view.distToNext - (600 - out.view.s)) < 1e-6);
});

test('decel är positiv på plan väg', () => {
  assert.ok(decel(20, 0, DEFAULT_MODEL) > 0);
});

import { curveSpeedForRadius, comfortLatAccel } from '../js/route.js';

test('rekommenderad kurvfart: lagom sidokraft, mindre i hög fart', () => {
  const g = 9.81, base = 0.25 * g;
  const v35 = curveSpeedForRadius(35, base) * 3.6;
  assert.ok(v35 > 30 && v35 < 36, `R=35: ${v35}`);
  const v400 = curveSpeedForRadius(400, base);
  const aUsed = v400 * v400 / 400;
  assert.ok(Math.abs(aUsed - comfortLatAccel(v400, base)) < 0.01, 'självkonsistent');
  assert.ok(aUsed < base, 'mindre sidokraft i hög fart');
  assert.equal(curveSpeedForRadius(Infinity, base), Infinity);
  const { coords } = demoData();
  const c = curveTargets(buildRoute(coords), base)[0];
  assert.ok(c.sEnd > c.s && c.radius > 25 && c.radius < 50, JSON.stringify(c));
  assert.equal(c.dir, 'right');
});

test('under rullning varnar motorn för broms om modellen visar att farten inte räcker', async () => {
  const { DriveEngine } = await import('../js/drive.js');
  const { buildRoute } = await import('../js/route.js');
  const coords = [];
  for (let i = 0; i <= 60; i++) coords.push([18 + i * 0.0009, 59]); // rak väg ca 3 km österut
  const route = buildRoute(coords);
  const target = { s: 2000, v: 30 / 3.6, kind: 'limit', id: 1 };
  const e = new DriveEngine(route, [target], { A: 0.15, C: 0.00025 }, { marginS: 0 });
  const at = s => { const f = s / route.length; return { lat: 59, lon: 18 + f * 60 * 0.0009 }; };
  let t = 0, view;
  for (let s = 0; s < 1990; s += 25) {
    t += 1;
    ({ view } = e.update({ t, ...at(s), speed: 80 / 3.6, accuracy: 5 }));
    if (view.mode === 'coasting') break;
  }
  assert.equal(view.mode, 'coasting');
  assert.ok(!view.brakeNeeded);
  // Bilen rullar lättare än modellen trodde: modellen justeras, farten räcker inte längre utan broms
  e.model = { A: 0.02, C: 0.0001 };
  t += 1;
  ({ view } = e.update({ t, ...at(e.s + 20), speed: 78 / 3.6, accuracy: 5 }));
  assert.equal(view.mode, 'coasting');
  assert.ok(view.brakeNeeded);
  assert.equal(view.brake.reason, 'forFort');
  assert.ok(view.brake.overKmh >= 1);
});

test('gasrådets lutning: höjddatans hopp jämnas ut, jämn backe behålls', () => {
  // 2 km rakt norrut, 1 % uppför, med ett hopp på 8 m i höjddatan vid 1 km
  const coords = [];
  for (let i = 0; i <= 200; i++) {
    const s = i * 10;
    const ele = 300 + 0.01 * s + (s >= 1000 && s < 1060 ? 8 : 0);
    coords.push([14.7, 63.1 + s / 111320, ele]);
  }
  const r = buildRoute(coords);
  const peak = Math.max(...[960, 980, 1000, 1020, 1040].map(s => Math.abs(gradeAt(r, s))));
  const peakAvg = Math.max(...[960, 980, 1000, 1020, 1040].map(s => Math.abs(gradeAvg(r, s))));
  assert.ok(peak > 0.05, `kort lutning ${peak}`);
  assert.ok(peakAvg < 0.03, `medellutning ${peakAvg}`);
  assert.ok(Math.abs(gradeAvg(r, 500) - 0.01) < 0.002);
});

test('brakeInfo: skälet till broms, backe före för fort före sent (UI-06)', () => {
  assert.deepEqual(brakeInfo({ hill: true, late: true }), { reason: 'backe' });
  assert.deepEqual(brakeInfo({ overKmh: 6, late: true }), { reason: 'forFort', overKmh: 6 });
  assert.deepEqual(brakeInfo({ late: true }), { reason: 'sen' });
  assert.equal(brakeInfo(), null);
  assert.equal(brakeInfo({ overKmh: 0 }), null);
});

test('releaseMessage säger skälet till broms (UI-06)', () => {
  const target = { kind: 'curve', v: 25 / 3.6 };
  assert.equal(releaseMessage({ target, brakeNeeded: true }), 'Släpp gasen, kurva 25. Nedförsbacke, broms kan behövas');
  assert.equal(releaseMessage({ target, late: true }), 'Släpp nu, kurva 25. Sent, broms kan behövas');
  assert.ok(releaseMessage({ target, brake: { reason: 'forFort', overKmh: 6 } }).endsWith('. 6 km/h för fort för rullning'));
});

test('coastCurveSpeed: farten på rullkurvan stämmer med släpp-punkten', () => {
  const flat = () => 0;
  const target = { s: 1000, v: 50 / 3.6 };
  assert.ok(Math.abs(coastCurveSpeed(target, 1000, flat, DEFAULT_MODEL) - target.v) < 1e-9);
  const v600 = coastCurveSpeed(target, 600, flat, DEFAULT_MODEL);
  const v300 = coastCurveSpeed(target, 300, flat, DEFAULT_MODEL);
  assert.ok(v600 > target.v && v300 > v600);
  const rp = releasePoint(target, v300, 0, flat, DEFAULT_MODEL);
  assert.ok(Math.abs(rp.release - 300) <= 5, `release ${rp.release}`);
});

test('coastBrake: backe, för fort och under kurvan under rullningen (UI-06)', () => {
  const { coords } = demoData();
  const eng = new DriveEngine(buildRoute(coords), [], DEFAULT_MODEL);
  const target = { s: 1000, v: 30 / 3.6 };
  // Nedförsbacke -6 % mellan bil och mål: rullkurvan slår i noll, skälet är backen
  eng.gradeAt = s => (s >= 500 && s <= 900 ? -0.06 : 0);
  assert.deepEqual(eng.coastBrake(target, 50 / 3.6, 600, null), { reason: 'backe' });
  assert.deepEqual(eng.coastBrake(target, 60 / 3.6, 600, { reason: 'sen' }), { reason: 'backe' });
  // Plan väg och för hög fart: rimligt antal km/h för fort
  eng.gradeAt = () => 0;
  const curve = coastCurveSpeed(target, 900, eng.gradeAt, DEFAULT_MODEL);
  const b = eng.coastBrake(target, curve + 10 / 3.6, 900, null);
  assert.equal(b.reason, 'forFort');
  assert.ok(Math.abs(b.overKmh - 10) <= 1, `overKmh ${b.overKmh}`);
  // Under kurvan: ingen varning, och 'sen' från släppet hålls bara medan keepLate
  assert.equal(eng.coastBrake(target, curve - 1, 900, null), null);
  assert.equal(eng.coastBrake(target, curve - 1, 900, { reason: 'sen' }), null);
  assert.deepEqual(eng.coastBrake(target, curve - 1, 900, { reason: 'sen' }, true), { reason: 'sen' });
  assert.deepEqual(eng.coastBrake(target, curve - 1, 900, { reason: 'backe' }), { reason: 'backe' });
});
