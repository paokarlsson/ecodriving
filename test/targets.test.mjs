import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute } from '../js/route.js';
import { assignLimits, buildTargets, countKinds, roundaboutEntries } from '../js/osm.js';
import { demoData } from '../js/demo.js';
import { makeProjector } from '../js/geo.js';

// Demorutten går norrut längs x = 0 de första 1400 m.
function setup() {
  const { coords, elements } = demoData();
  const r = buildRoute(coords);
  const proj = makeProjector(57.700, 11.970);
  const ll = (x, y) => { const [lat, lon] = proj.toLL(x, y); return { lat, lon }; };
  const geom = pts => pts.map(([x, y]) => ll(x, y));
  const kinds = els => countKinds(buildTargets(r, els, assignLimits(r, els), { aLat: 2.5 }));
  return { r, elements, ll, geom, kinds };
}

test('stopplikt på en korsande sidoväg ger inget mål', () => {
  const { elements, ll, geom, kinds } = setup();
  const side = { type: 'way', id: 50, tags: { highway: 'residential' }, geometry: geom([[200, 600], [6, 600], [0, 600]]) };
  const stop = { type: 'node', id: 51, tags: { highway: 'stop' }, ...ll(6, 600) };
  assert.equal(kinds([...elements, side, stop]).stop, undefined);
});

test('stopplikt utan hämtad väg: bara om noden ligger på ruttens linje', () => {
  const { elements, ll, kinds } = setup();
  assert.equal(kinds([...elements, { type: 'node', id: 52, tags: { highway: 'stop' }, ...ll(6, 600) }]).stop, undefined);
  assert.equal(kinds([...elements, { type: 'node', id: 53, tags: { highway: 'stop' }, ...ll(1, 600) }]).stop, 1);
});

test('stopplikt på vägen rutten följer ger mål, men inte i fel riktning', () => {
  const { elements, ll, kinds } = setup();
  const stop = tags => ({ type: 'node', id: 54, tags: { highway: 'stop', ...tags }, ...ll(0, 600) });
  assert.equal(kinds([...elements, stop({})]).stop, 1);
  assert.equal(kinds([...elements, stop({ direction: 'forward' })]).stop, 1);
  assert.equal(kinds([...elements, stop({ direction: 'backward' })]).stop, undefined);
});

test('rondell: infart när rutten följer ringen, inte när den korsar den på bro', () => {
  const { r, geom } = setup();
  const ring = (cx, cy, R, ccw) => {
    const p = [];
    for (let k = 0; k <= 24; k++) { const a = (ccw ? 1 : -1) * k * 15 * Math.PI / 180; p.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]); }
    return geom(p);
  };
  // Ring som rutten korsar rakt igenom (planskilt)
  const crossed = { type: 'way', id: 60, tags: { highway: 'primary', junction: 'roundabout' }, geometry: ring(0, 300, 20, true) };
  assert.deepEqual(roundaboutEntries(r, [crossed]), []);
  // Ring som rutten följer en bit i ringens riktning
  const along = { type: 'way', id: 61, tags: { highway: 'primary', junction: 'roundabout' }, geometry: ring(-20, 1000, 20, true) };
  const e = roundaboutEntries(r, [along]);
  assert.equal(e.length, 1);
  assert.ok(e[0] > 960 && e[0] < 1000, `s=${e[0]}`);
});
