import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDist, searchMeta, searchErrorText } from '../js/format.js';

test('fmtDist avrundar som förut', () => {
  assert.equal(fmtDist(0), '0 m');
  assert.equal(fmtDist(42), '40 m');
  assert.equal(fmtDist(149), '150 m');
  assert.equal(fmtDist(1234), '1,2 km');
  assert.equal(fmtDist(12345), '12 km');
  assert.equal(fmtDist(null), '');
  assert.equal(fmtDist(NaN), '');
});

test('searchMeta visar inget avstånd under 50 m', () => {
  assert.equal(searchMeta('Gata', 0), 'Gata');
  assert.equal(searchMeta('Gata', 49), 'Gata');
  assert.equal(searchMeta('Gata', 50), 'Gata · 50 m');
  assert.equal(searchMeta('Gata', 1500), 'Gata · 1,5 km');
  assert.equal(searchMeta(undefined, 300), '300 m');
  assert.equal(searchMeta('Gata', null), 'Gata');
  assert.equal(searchMeta('Gata', NaN), 'Gata');
});

test('searchErrorText: tjänstens text bara för nyckel och kvot', () => {
  assert.equal(searchErrorText({ code: 'network' }), 'Ingen kontakt med söktjänsten');
  assert.equal(searchErrorText({ code: 'server' }), 'Ingen kontakt med söktjänsten');
  assert.equal(searchErrorText(new Error('x')), 'Ingen kontakt med söktjänsten');
  assert.equal(searchErrorText({ code: 'quota', message: 'X' }), 'X');
  assert.equal(searchErrorText({ code: 'key', message: 'Y' }), 'Y');
});
