import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDist, fmtTimeTo, instrText, brakeText, searchMeta, searchErrorText } from '../js/format.js';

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

test('fmtTimeTo: sekunder till släpp, sträcka när bilen nästan står still eller tiden är lång', () => {
  assert.equal(fmtTimeTo(240, 30), '8 s');
  assert.equal(fmtTimeTo(241, 30), '9 s');
  assert.equal(fmtTimeTo(0, 20), '0 s');
  assert.equal(fmtTimeTo(-5, 20), '0 s');
  assert.equal(fmtTimeTo(250, 1), '250 m');
  assert.equal(fmtTimeTo(250, 0), '250 m');
  assert.equal(fmtTimeTo(250, undefined), '250 m');
  assert.equal(fmtTimeTo(5000, 20), '5,0 km');
  assert.equal(fmtTimeTo(null, 20), '');
  assert.equal(fmtTimeTo(NaN, 20), '');
});

test('instrText: siffran säger bara en sak och står med vad den gäller', () => {
  assert.deepEqual(instrText({ mode: 'approach', distToRelease: 240, v: 30 }), { big: '8 s', label: 'till släpp', note: '' });
  const fresh = instrText({ mode: 'coasting', fresh: true, distToTarget: 300, targetKmh: 22, targetLabel: 'kurva' });
  assert.equal(fresh.big, 'SLÄPP');
  assert.equal(fresh.label, '');
  assert.equal(fresh.note, 'Kurva 22');
  assert.doesNotMatch(fresh.big, /\d/);
  const curve = instrText({ mode: 'coasting', fresh: false, distToTarget: 110, targetKmh: 22, targetLabel: 'kurva' });
  assert.equal(curve.big, '→ 22 km/h');
  assert.equal(curve.label, 'kurva om 110 m');
  assert.equal(curve.note, '');
  const stop = instrText({ mode: 'coasting', fresh: false, distToTarget: 80, targetKmh: null, targetLabel: 'stopplikt' });
  assert.equal(stop.big, 'Rullar');
  assert.equal(stop.label, 'stopplikt om 80 m');
  assert.equal(instrText({ mode: 'coasting', distToTarget: 80, targetKmh: 30, targetLabel: 'kurva', brakeNeeded: true }).note, '');
  assert.equal(instrText({ mode: 'free' }), null);
  // UI-18: ingen reaktion efter 3 s
  assert.equal(instrText({ mode: 'coasting', fresh: true, late: true, distToTarget: 300, targetKmh: 22, targetLabel: 'kurva' }).label, 'sent – släpp nu');
});

test('brakeText: bromsbrickans text efter skäl (UI-06)', () => {
  assert.equal(brakeText(null), '');
  assert.equal(brakeText({ reason: 'backe' }), 'Nedförsbacke – broms kan behövas');
  assert.equal(brakeText({ reason: 'sen' }), 'Sent – broms kan behövas');
  assert.equal(brakeText({ reason: 'forFort', overKmh: 6 }), '6 km/h för fort för rullning');
  assert.equal(brakeText({ reason: 'forFort' }), 'För fort för rullning');
});
