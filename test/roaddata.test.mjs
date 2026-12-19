import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../js/route.js';
import { signalsAlong, nextSignalDist } from '../js/osm.js';
import { roadDataAt, freeRoadNote, roadDataDoneText, signalCountText } from '../js/format.js';
import { demoData } from '../js/demo.js';
import { makeProjector } from '../js/geo.js';

// UI-20: skilj på 'inget framför' och 'vet inte'. Demorutten går norrut längs
// x = 0 de första 1400 m, med trafikljus på 900 och 915 m.
function setup() {
  const { coords, elements } = demoData();
  const r = buildRoute(coords);
  const proj = makeProjector(57.700, 11.970);
  const ll = (x, y) => { const [lat, lon] = proj.toLL(x, y); return { lat, lon }; };
  return { r, elements, ll };
}

test('signalsAlong: två trafikljus i samma korsning blir ett', () => {
  const { r, elements } = setup();
  const s = signalsAlong(r, elements);
  assert.equal(s.length, 1);
  assert.ok(Math.abs(s[0] - 900) < 5, `s = ${s[0]}`);
});

test('signalsAlong: trafikljus långt från rutten räknas inte', () => {
  const { r, ll } = setup();
  assert.deepEqual(signalsAlong(r, [{ type: 'node', id: 1, tags: { highway: 'traffic_signals' }, ...ll(40, 500) }]), []);
  const near = signalsAlong(r, [{ type: 'node', id: 2, tags: { highway: 'traffic_signals' }, ...ll(2, 500) }]);
  assert.equal(near.length, 1);
});

test('signalsAlong: tom eller saknad lista ger inga trafikljus', () => {
  const { r } = setup();
  assert.deepEqual(signalsAlong(r, []), []);
  assert.deepEqual(signalsAlong(r, undefined), []);
});

test('nextSignalDist: bara trafikljus framför och inom 500 m', () => {
  assert.equal(nextSignalDist([900], 500), 400);
  assert.equal(nextSignalDist([900], 300), null);
  assert.equal(nextSignalDist([900], 950), null);
  assert.equal(nextSignalDist(null, 0), null);
});

test('roadDataAt: känd, laddas eller saknas', () => {
  assert.equal(roadDataAt(null, 0), 'known');
  assert.equal(roadDataAt({ failed: true }, 0), 'missing');
  assert.equal(roadDataAt({ readyS: 3000 }, 2000), 'known');
  assert.equal(roadDataAt({ readyS: 3000 }, 3500), 'loading');
  assert.equal(roadDataAt({ readyS: null }, 3500), 'known');
});

test('freeRoadNote: trafikljus först, sedan okänd vägdata, annars nästa mål', () => {
  const nextText = 'kurva om 600 m';
  assert.equal(freeRoadNote({ state: 'known', signalDist: 300, distToNext: 600, nextText }), 'Trafikljus om 300 m – räknas som grönt');
  assert.equal(freeRoadNote({ state: 'known', signalDist: 300, distToNext: null }), 'Trafikljus om 300 m – räknas som grönt');
  assert.equal(freeRoadNote({ state: 'known', signalDist: 400, distToNext: 200, nextText: 'kurva om 200 m' }), 'kurva om 200 m');
  assert.equal(freeRoadNote({ state: 'missing' }), 'Bara kurvor kända här');
  assert.equal(freeRoadNote({ state: 'loading', nextText }), 'Bara kurvor kända här');
  assert.equal(freeRoadNote({ state: 'known', nextText }), nextText);
  assert.equal(freeRoadNote({ state: 'known' }), '');
});

test('roadDataDoneText: säger bara klar när inget saknas', () => {
  assert.deepEqual(roadDataDoneText({ roadData: { failed: false }, osmStats: { failed: 0 } }), { text: 'Vägdata klar', ok: true });
  assert.deepEqual(roadDataDoneText({ roadData: { failed: false } }), { text: 'Vägdata klar', ok: true });
  assert.equal(roadDataDoneText({ roadData: { failed: true }, osmStats: { error: 'timeout' } }).text, 'Vägdata saknas – bara kurvor');
  assert.equal(roadDataDoneText({ roadData: { failed: true } }).ok, false);
  const some = roadDataDoneText({ roadData: { failed: false }, osmStats: { failed: 2, batches: 5 } });
  assert.equal(some.text, 'Vägdata saknas för delar av rutten');
  assert.equal(some.ok, false);
});

test('signalCountText: grönt i singular, gröna i plural', () => {
  assert.equal(signalCountText(1), '1 trafikljus (räknas som grönt)');
  assert.equal(signalCountText(2), '2 trafikljus (räknas som gröna)');
});
