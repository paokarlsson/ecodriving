// B-04: fart mot momentan bränsleförbrukning ur alla sparade körningar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SAMPLE_FIELDS } from '../js/logbook.js';
import { fuelCurve, fuelTrips, fuelCurveLabel, CURVE } from '../js/fuelcurve.js';

/** En loggrad med fälten satta via SAMPLE_FIELDS (inga hårdkodade index). */
function row(f) {
  const r = new Array(SAMPLE_FIELDS.length).fill(null);
  for (const [k, v] of Object.entries(f)) r[SAMPLE_FIELDS.indexOf(k)] = v;
  return r;
}
const rows = (n, f) => Array.from({ length: n }, () => row(f));
const log = rs => ({ rows: rs });

test('fuelCurve: tomt och utan fuelLh ger [] och fuelTrips 0', () => {
  assert.deepEqual(fuelCurve([]), []);
  assert.deepEqual(fuelCurve(undefined), []);
  const sim = [log(rows(20, { kmh: 50 })), { rows: [] }, null];
  assert.deepEqual(fuelCurve(sim), []);
  assert.equal(fuelTrips(sim), 0);
});

test('fuelCurve: flera körningar slås ihop i samma fack', () => {
  const logs = [log(rows(5, { kmh: 50, fuelLh: 3 })), log(rows(5, { kmh: 50, fuelLh: 3 }))];
  const pts = fuelCurve(logs);
  assert.equal(pts.length, 1);
  assert.equal(pts[0].kmh, 50);
  assert.equal(pts[0].n, 10);
  assert.equal(pts[0].lh, 3);
  assert.ok(Math.abs(pts[0].l100 - 6) < 1e-9);
  assert.equal(fuelTrips(logs), 2);
});

test('fuelCurve: färre än minN rader ger inget fack', () => {
  assert.equal(CURVE.minN, 5);
  assert.deepEqual(fuelCurve([log(rows(4, { kmh: 70, fuelLh: 4 }))]), []);
});

test('fuelCurve: obdKmh går före GPS-farten', () => {
  const pts = fuelCurve([log(rows(5, { kmh: 30, obdKmh: 80, fuelLh: 4 }))]);
  assert.equal(pts.length, 1);
  assert.equal(pts[0].kmh, 80);
  assert.ok(Math.abs(pts[0].l100 - 5) < 1e-9);
  // utan obdKmh används GPS-farten
  assert.equal(fuelCurve([log(rows(5, { kmh: 30, fuelLh: 1 }))])[0].kmh, 30);
});

test('fuelCurve: låg fart, NaN, null, negativt flöde och korta rader ignoreras', () => {
  const bad = [
    ...rows(10, { kmh: 5, fuelLh: 1 }),
    ...rows(10, { kmh: NaN, fuelLh: 1 }),
    ...rows(10, { kmh: 50, fuelLh: null }),
    ...rows(10, { kmh: 50, fuelLh: NaN }),
    ...rows(10, { kmh: 50, fuelLh: -1 }),
    ...rows(10, { kmh: 200, fuelLh: 9 }),
    [0, 0, 0, 0, 50], // äldre, kortare rad
  ];
  assert.deepEqual(fuelCurve([log(bad)]), []);
});

test('fuelCurve: fuelCut räknas med (rullning ingår i förbrukningen)', () => {
  const pts = fuelCurve([log([...rows(5, { kmh: 60, fuelLh: 4 }), ...rows(5, { kmh: 60, fuelLh: 0, fuelCut: 1 })])]);
  assert.equal(pts[0].n, 10);
  assert.equal(pts[0].lh, 2);
});

test('fuelCurve: sorterat i stigande fart och l100 kapat vid 40', () => {
  const pts = fuelCurve([log([
    ...rows(5, { kmh: 90, fuelLh: 6 }),
    ...rows(5, { kmh: 11, fuelLh: 20 }),
    ...rows(5, { kmh: 51, fuelLh: 3 }),
  ])]);
  assert.deepEqual(pts.map(p => p.kmh), [10, 50, 90]);
  assert.equal(pts[0].l100, CURVE.maxL100);
});

test('fuelCurveLabel: svensk decimalkomma', () => {
  const s = fuelCurveLabel([{ kmh: 50, l100: 5.83 }, { kmh: 70, l100: 6.1 }]);
  assert.match(s, /50 km\/h: 5,8 l\/100 km; 70 km\/h: 6,1 l\/100 km/);
  assert.equal(fuelCurveLabel([]), '');
});

test('index.html har kortet och canvasen för grafen i Mina körningar', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const logs = html.slice(html.indexOf('id="logs"'), html.indexOf('</section>', html.indexOf('id="logs"')));
  assert.match(logs, /id="logs-fuel-card"/);
  assert.match(logs, /id="logs-fuel-canvas"/);
  assert.match(logs, /id="logs-fuel-note"/);
});
