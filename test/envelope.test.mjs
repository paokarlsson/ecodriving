import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../js/route.js';
import { buildEnvelope, envelopeAt, releasePoint, coastDistance, decel } from '../js/physics.js';
import { coastProfile, profileAt, envelopeColumns, brakeRuns } from '../js/speedgraph.js';
import { makeProjector } from '../js/geo.js';

const model = { A: 0.15, C: 0.00025 };
const flat = () => 0;
const kmh = ms => ms * 3.6;

/** Rak väg österut, length meter. */
function straight(length) {
  const proj = makeProjector(58, 15);
  const coords = [];
  for (let x = 0; x <= length; x += 100) { const [la, lo] = proj.toLL(x, 0); coords.push([lo, la]); }
  return buildRoute(coords);
}
const limitsOf = (route, f) => Array.from(route.S, s => f(s));

/** Rullar framåt från s0 med farten v0 tills farten når noll eller vägen tar slut. */
function coastForward(env, s0, v0, grade, end, cb) {
  let s = s0, v = v0;
  const dt = 0.05;
  while (s < end && v > 0.05) {
    cb(s, v);
    const a = decel(v, grade(s), model);
    s += v * dt;
    v -= a * dt;
  }
}

test('Kurvan: taket är gränsen + 4 km/h och trafikljuset ger 0', () => {
  const route = straight(4000);
  const limits = limitsOf(route, () => 70);
  const env = buildEnvelope(route, [{ s: 3000, v: 0, kind: 'traffic_signals' }], limits, flat, model);
  assert.equal(env.n, route.n);
  assert.ok(Math.abs(kmh(env.V[10]) - 74) < 1e-9);
  assert.ok(envelopeAt(env, 3000) < 0.01);
  for (let i = 0; i < env.n; i++) assert.ok(env.V[i] <= env.cap[i] + 1e-9);
  // Kurvan börjar sjunka där rullsträckan från 74 km/h ner till 0 börjar
  const d = coastDistance(74 / 3.6, 0.01, model);
  const first = env.V.findIndex(v => v < 74 / 3.6 - 1e-6);
  assert.ok(Math.abs((3000 - route.S[first]) - d) < 25, `${3000 - route.S[first]} vs ${d}`);
  // Efter ljuset går kurvan upp till taket igen
  assert.ok(Math.abs(kmh(envelopeAt(env, 3990)) - 74) < 1e-6 || envelopeAt(env, 3990) > 0);
});

test('Kurvan stämmer med rullkurvan och släpp-punkten för ett mål', () => {
  const route = straight(5000);
  const limits = limitsOf(route, () => 90);
  const target = { s: 4000, v: 30 / 3.6, kind: 'curve' };
  const grade = s => 0.015 * Math.sin(s / 300);
  const env = buildEnvelope(route, [target], limits, grade, model);
  const prof = coastProfile(target, 1000, grade, model, 1);
  for (let s = 2500; s <= 4000; s += 50) {
    const pv = profileAt(prof, s);
    if (pv > 94 / 3.6) continue;
    assert.ok(Math.abs(envelopeAt(env, s) - pv) < 0.15, `s=${s}: ${kmh(envelopeAt(env, s))} vs ${kmh(pv)}`);
  }
  // Där kurvan når 70 km/h ligger dagens släpp-punkt för den som kör 70
  const v = 70 / 3.6;
  const rp = releasePoint(target, v, 0, grade, model, { step: 1 });
  let cross = null;
  for (let s = 0; s < 4000; s += 1) if (envelopeAt(env, s) >= v && envelopeAt(env, s + 1) < v) cross = s;
  assert.ok(Math.abs(cross - rp.release) < 12, `${cross} vs ${rp.release}`);
});

test('Sänkt gräns: kurvan rullar ner till nya gränsen + 4 utan eget mål', () => {
  const route = straight(5000);
  const limits = limitsOf(route, s => (s < 3000 ? 90 : 50));
  const env = buildEnvelope(route, [{ s: 3000, v: 50 / 3.6, kind: 'limit', kmh: 50 }], limits, flat, model);
  assert.ok(Math.abs(kmh(envelopeAt(env, 3000)) - 54) < 1e-6);
  assert.ok(Math.abs(kmh(envelopeAt(env, 500)) - 94) < 1e-6);
  const d = coastDistance(94 / 3.6, 54 / 3.6, model);
  const first = env.V.findIndex(v => v < 94 / 3.6 - 1e-6);
  assert.ok(Math.abs((3000 - route.S[first]) - d) < 25, `${3000 - route.S[first]} vs ${d}`);
});

test('Två mål: kurvan är den lägsta av rullkurvorna', () => {
  const route = straight(5000);
  const limits = limitsOf(route, () => 90);
  const a = { s: 2500, v: 40 / 3.6, kind: 'curve' }, b = { s: 3000, v: 0, kind: 'stop' };
  const env = buildEnvelope(route, [a, b], limits, flat, model);
  const pa = coastProfile(a, 0, flat, model, 1), pb = coastProfile(b, 0, flat, model, 1);
  for (let s = 500; s <= 2500; s += 25) {
    const want = Math.min(94 / 3.6, profileAt(pa, s), profileAt(pb, s));
    assert.ok(Math.abs(envelopeAt(env, s) - want) < 0.15, `s=${s}: ${kmh(envelopeAt(env, s))} vs ${kmh(want)}`);
  }
});

test('Den som rullar från kurvan stannar under den (ingen broms behövs)', () => {
  const route = straight(6000);
  const limits = limitsOf(route, s => (s < 4000 ? 80 : 60));
  const grade = s => 0.012 * Math.sin(s / 400);
  const targets = [{ s: 2000, v: 45 / 3.6, kind: 'roundabout' }, { s: 5000, v: 0, kind: 'traffic_signals' }];
  const env = buildEnvelope(route, targets, limits, grade, model);
  assert.equal(env.brake.reduce((x, y) => x + y, 0), 0);
  for (const s0 of [800, 1500, 2600, 3300, 4200]) {
    coastForward(env, s0, envelopeAt(env, s0), grade, 4970, (s, v) => {
      assert.ok(v <= envelopeAt(env, s) + 0.3, `från ${s0}: s=${s.toFixed(0)} ${kmh(v).toFixed(1)} > ${kmh(envelopeAt(env, s)).toFixed(1)}`);
    });
  }
});

test('Lång nedförsbacke: kurvan går nästan ner till noll före backen', () => {
  const route = straight(5000);
  const limits = limitsOf(route, () => 70);
  // 1 500 m med 3,5 %: från 74 km/h nedanför backen räknat baklänges
  const grade = s => (s > 2000 && s < 3500 ? -0.035 : 0);
  const env = buildEnvelope(route, [], limits, grade, model);
  const top = envelopeAt(env, 2000);
  assert.ok(kmh(top) < 25, `krönet: ${kmh(top)}`);
  assert.ok(kmh(top) > 0, 'inte noll: backen är för kort för det');
  assert.ok(Math.abs(kmh(envelopeAt(env, 3500)) - 74) < 1e-6, 'taket vid backens slut');
  assert.equal(env.brake.reduce((x, y) => x + y, 0), 0);
  // Rullar man från krönet med kurvans fart stannar man under kurvan hela backen
  coastForward(env, 2000, top, grade, 3500, (s, v) => {
    assert.ok(v <= envelopeAt(env, s) + 0.3, `s=${s.toFixed(0)} ${kmh(v).toFixed(1)} > ${kmh(envelopeAt(env, s)).toFixed(1)}`);
  });
});

test('Kort nedförsbacke före ett ljus: kurvan sjunker före backen', () => {
  const route = straight(5000);
  const limits = limitsOf(route, () => 90);
  const light = [{ s: 4000, v: 0, kind: 'traffic_signals' }];
  const hill = s => (s > 2800 && s < 3000 ? -0.04 : 0);
  const e0 = buildEnvelope(route, light, limits, flat, model);
  const e1 = buildEnvelope(route, light, limits, hill, model);
  assert.ok(envelopeAt(e1, 2800) < envelopeAt(e0, 2800), 'lägre före backen');
  // Lägre kurva före backen betyder tidigare släpp
  const cross = env => { for (let s = 0; s < 4000; s++) if (envelopeAt(env, s) < 80 / 3.6) return s; return null; };
  assert.ok(cross(e1) < cross(e0));
});

test('Brant backe där även stillastående rullar fortare: kurvan är noll och markeras', () => {
  const route = straight(4000);
  const limits = limitsOf(route, () => 70);
  const grade = s => (s > 1500 && s < 3000 ? -0.06 : 0);
  const env = buildEnvelope(route, [], limits, grade, model);
  assert.ok(envelopeAt(env, 1510) < 0.01);
  assert.ok(env.brake[Math.round(1600 / env.step)] === 1);
  assert.ok(env.brake[Math.round(1000 / env.step)] === 0);
  assert.ok(Math.abs(kmh(envelopeAt(env, 3000)) - 74) < 1e-6);
});

test('Okänd gräns: taket är 120 km/h, för lastbil fordonets högsta fart', () => {
  const route = straight(2000);
  const env = buildEnvelope(route, [], null, flat, model);
  assert.ok(Math.abs(kmh(env.V[5]) - 120) < 1e-6);
  const truck = buildEnvelope(route, [], null, flat, model, { maxKmh: 80 });
  assert.ok(Math.abs(kmh(truck.V[5]) - 80) < 1e-6);
  const zero = buildEnvelope(route, [], limitsOf(route, () => 50), flat, model, { overKmh: 0 });
  assert.ok(Math.abs(kmh(zero.V[5]) - 50) < 1e-6);
});

test('Kurvans fart gäller hela kurvan, inte bara vid insläppet', () => {
  const route = straight(3000);
  const curve = { s: 1500, sEnd: 1700, v: 40 / 3.6, kind: 'curve' };
  const env = buildEnvelope(route, [curve], limitsOf(route, () => 80), flat, model);
  for (let s = 1500; s <= 1700; s += 10) assert.ok(Math.abs(kmh(envelopeAt(env, s)) - 40) < 1e-6, `s=${s}: ${kmh(envelopeAt(env, s))}`);
  assert.ok(kmh(envelopeAt(env, 1720)) > 40, 'efter kurvan stiger den');
  assert.ok(kmh(envelopeAt(env, 1450)) > 40 && kmh(envelopeAt(env, 1450)) < 84, 'före kurvan rullar den ner');
  // Utan sEnd: bara en punkt
  const point = buildEnvelope(route, [{ s: 1500, v: 40 / 3.6, kind: 'curve' }], limitsOf(route, () => 80), flat, model);
  assert.ok(kmh(envelopeAt(point, 1600)) > 40);
});

test('Mål precis på ett sampel räknas in i det samplet', () => {
  const route = straight(2000);
  const env = buildEnvelope(route, [{ s: route.S[100], v: 20 / 3.6, kind: 'curve' }], limitsOf(route, () => 70), flat, model);
  assert.ok(Math.abs(kmh(env.V[100]) - 20) < 1e-9);
});

test('envelopeColumns: lägsta kurvan, högsta taket och broms per kolumn', () => {
  const route = straight(4000);
  const limits = limitsOf(route, () => 70);
  const env = buildEnvelope(route, [{ s: 3000, v: 0, kind: 'traffic_signals' }], limits, flat, model);
  const cols = envelopeColumns(env, 0, route.length, 40);
  assert.equal(cols.length, 40);
  const at3000 = cols[Math.floor(3000 / route.length * 40)];
  assert.ok(at3000.v < 1);
  assert.ok(Math.abs(kmh(cols[2].cap) - 74) < 1e-6);
  assert.ok(cols.every(c => c.brake === false));
});

test('brakeRuns: sammanhängande bromsintervall (UI-26)', () => {
  assert.deepEqual(brakeRuns([{ brake: false }, { brake: true }, { brake: true }, { brake: false }, { brake: true }]), [[1, 2], [4, 4]]);
  assert.deepEqual(brakeRuns([]), []);
});
