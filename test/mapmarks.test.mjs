// UI-37: markörformer och kurvetiketter i ruttöversikten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KIND_SHAPE, shapeFor, curveLabel, pickCurveLabels } from '../js/mapmarks.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('pickCurveLabels: inga kurvor ger inga etiketter', () => {
  assert.deepEqual(pickCurveLabels(null), []);
  assert.deepEqual(pickCurveLabels([]), []);
});

test('pickCurveLabels: långsammaste kurvan först', () => {
  const out = pickCurveLabels([{ s: 100, v: 10 }, { s: 1000, v: 5.56 }, { s: 2000, v: 8 }]);
  assert.equal(out[0].text, 'kurva 20 km/h');
  assert.equal(out[0].s, 1000);
  assert.equal(out.length, 3);
});

test('pickCurveLabels: högst max etiketter', () => {
  const curves = Array.from({ length: 7 }, (_, k) => ({ s: k * 1000, v: 5 + k }));
  assert.equal(pickCurveLabels(curves).length, 4);
  assert.equal(pickCurveLabels(curves, 2).length, 2);
});

test('pickCurveLabels: kurvor närmare än minGap ger bara den långsammare', () => {
  const near = pickCurveLabels([{ s: 500, v: 10 }, { s: 550, v: 7 }]);
  assert.equal(near.length, 1);
  assert.equal(near[0].s, 550);
  assert.equal(pickCurveLabels([{ s: 500, v: 10 }, { s: 700, v: 7 }]).length, 2);
});

test('pickCurveLabels: ogiltig fart hoppas över', () => {
  assert.deepEqual(pickCurveLabels([{ s: 1, v: NaN }, { s: 500, v: 0 }, { s: 900 }, { v: 5 }]), []);
});

test('curveLabel: fart i km/h, ingen radie', () => {
  const t = curveLabel(5.56);
  assert.equal(t, 'kurva 20 km/h');
  assert.ok(!/R|\bm\b/.test(t));
});

test('KIND_SHAPE: sex måltyper med sex olika former, okänd typ blir cirkel', () => {
  const kinds = ['stop', 'give_way', 'limit', 'roundabout', 'curve', 'traffic_signals'];
  assert.equal(new Set(kinds.map(k => KIND_SHAPE[k])).size, 6);
  assert.equal(shapeFor('okänd'), 'circle');
  assert.equal(shapeFor('stop'), 'octagon');
});

test('översiktskartan har inga R-etiketter och använder pickCurveLabels', () => {
  const src = read('js/mapview.js');
  const ov = src.slice(src.indexOf('export function drawOverview'), src.indexOf('export function drawDrive'));
  assert.ok(ov.includes('pickCurveLabels('));
  assert.ok(!/radiusLabel|TIGHT_RADIUS|fmtRadius/.test(ov));
});

test('teckenförklaringen börjar med Start och Mål och använder formerna', () => {
  const src = read('js/screens/overview.js');
  assert.ok(src.includes('mk-start') && src.includes('mk-flag'));
  assert.ok(src.includes('mk-${shapeFor(k)}'));
  assert.ok(!src.includes('style="background:var(${KIND_VAR[k]})"'));
});
