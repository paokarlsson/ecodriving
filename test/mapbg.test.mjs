// UI-37: bakgrunden i ruttöversikten (vägar och gatunamn ur OSM-datan) samt zoom och panorering.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadLayer, streetLabels, VIEW0, zoomAt, panBy, clampView } from '../js/mapbg.js';
import { buildRoute } from '../js/route.js';

const route = buildRoute([[14.70, 63.17], [14.71, 63.17], [14.72, 63.171]]);
const way = (highway, geometry, name, ref) => ({ type: 'way', tags: { highway, ...(name ? { name } : {}), ...(ref ? { ref } : {}) }, geometry });
const g2 = [{ lat: 63.17, lon: 14.70 }, { lat: 63.171, lon: 14.705 }];

test('roadLayer: större och mindre vägar, namn eller ref', () => {
  const r = roadLayer([
    way('secondary', g2, 'Storgatan'),
    way('residential', g2, 'Lillgränd'),
    way('primary_link', g2, null, 'E14'),
  ], route);
  assert.deepEqual(r.map(x => [x.major, x.name]), [[true, 'Storgatan'], [false, 'Lillgränd'], [true, 'E14']]);
});

test('roadLayer: noder, vägar utan geometri och med en giltig punkt hoppas över', () => {
  const r = roadLayer([
    { type: 'node', lat: 63.17, lon: 14.7, tags: { highway: 'traffic_signals' } },
    { type: 'way', tags: { highway: 'primary' } },
    way('primary', [{ lat: 63.17, lon: 14.7 }]),
    way('primary', [{ lat: 63.17, lon: 14.7 }, { lat: null, lon: 14.71 }]),
  ], route);
  assert.deepEqual(r, []);
  assert.deepEqual(roadLayer(null, route), []);
});

test('roadLayer: punkterna projiceras med ruttens projektor', () => {
  const [r] = roadLayer([way('primary', g2)], route);
  assert.deepEqual(r.pts[0], route.proj.toXY(63.17, 14.70));
  assert.equal(r.name, '');
});

test('streetLabels: ett per namn, större först, sedan längre, högst n, utan tomma namn', () => {
  const roads = [
    { pts: [[0, 0], [100, 0]], major: false, name: 'Kort' },
    { pts: [[0, 0], [500, 0]], major: false, name: 'Lång' },
    { pts: [[0, 0], [50, 0]], major: true, name: 'Stor' },
    { pts: [[0, 0], [80, -400]], major: false, name: 'Lång' },
    { pts: [[0, 0], [900, 0]], major: true, name: '' },
  ];
  const l = streetLabels(roads, 3);
  assert.deepEqual(l.map(x => x.name), ['Stor', 'Lång', 'Kort']);
  assert.equal(streetLabels(roads, 2).length, 2);
  const lang = l[1];
  assert.equal(lang.x, 250);
  assert.equal(lang.y, 0);
  assert.ok(lang.len > 900);
});

test('streetLabels: vinkeln hålls i [-π/2, π/2] så att texten inte står upp och ned', () => {
  const l = streetLabels([
    { pts: [[100, 0], [0, 0]], major: false, name: 'Väst' },
    { pts: [[0, 0], [-10, -100]], major: false, name: 'Syd' },
  ]);
  for (const x of l) assert.ok(x.angle >= -Math.PI / 2 && x.angle <= Math.PI / 2, x.name);
  assert.ok(Math.abs(l.find(x => x.name === 'Väst').angle) < 1e-9);
});

test('zoomAt: ankarpunkten ligger kvar och k hålls i [1, 8]', () => {
  const w = 300, h = 200;
  const v = zoomAt(VIEW0, 2, 100, 50, w, h);
  assert.equal(v.k, 2);
  // Baspunkten under (100, 50) före zoomen ligger kvar där
  assert.equal(v.k * 100 + v.tx, 100);
  assert.equal(v.k * 50 + v.ty, 50);
  assert.equal(zoomAt(v, 100, 150, 100, w, h).k, 8);
  assert.equal(zoomAt(v, 0.1, 150, 100, w, h).k, 1);
  assert.deepEqual(zoomAt(VIEW0, 0.5, 150, 100, w, h), { k: 1, tx: 0, ty: 0 });
});

test('panBy/clampView: vid k=1 högst en tredjedel, inzoomat går det att dra men inte förbi gränsen', () => {
  const w = 300, h = 300;
  const a = panBy(VIEW0, 1000, -1000, w, h);
  assert.equal(a.tx, 100);
  assert.equal(a.ty, -100);
  const z = { k: 4, tx: -450, ty: -450 };
  const b = panBy(z, 50, 0, w, h);
  assert.equal(b.tx, -400);
  const c = panBy(z, -5000, 5000, w, h);
  assert.equal(c.tx, w - 4 * w - w / 3);
  assert.equal(c.ty, h / 3);
  assert.deepEqual(clampView(VIEW0, w, h), { k: 1, tx: 0, ty: 0 });
});
