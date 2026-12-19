import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signalOutcome, signalRows, learnText, compareText, findPrevious, backTarget, BACK_NAME, tripsForHome, tripMeta, statRows, tripWhen, showAllTripsRow } from '../js/summary.js';

test('signalOutcome: följd, sen, missad och ej avgjord', () => {
  assert.equal(signalOutcome({ followed: true }), 'followed');
  assert.equal(signalOutcome({ followed: true, late: true }), 'late');
  assert.equal(signalOutcome({ followed: false }), 'missed');
  assert.equal(signalOutcome({ followed: null }), 'open');
});

test('signalRows: mål, målfart, utfall och reaktionstid', () => {
  const rows = signalRows([
    { id: 1, label: 'kurva', targetKmh: 25.4, s: 300, followed: true, afterS: 0.62 },
    { id: 2, label: 'Korsning', targetKmh: 0, s: 600, followed: false, afterS: 4 },
    { id: 3, label: 'Rondell', targetKmh: 29.6, s: 900, followed: true, late: true, brakeNeeded: true, afterS: 1.25 },
    { id: 4, targetKmh: 50, s: 1200, followed: null },
  ]);
  assert.equal(rows[0].what, 'Kurva 25 km/h');
  assert.equal(rows[0].text, 'Följd');
  assert.equal(rows[0].reaction, '0,6 s');
  assert.equal(rows[0].n, 1);
  assert.equal(rows[0].s, 300);
  assert.equal(rows[1].what, 'Korsning');
  assert.equal(rows[1].outcome, 'missed');
  assert.equal(rows[1].text, 'Gasen släpptes inte');
  assert.equal(rows[1].reaction, '');
  assert.equal(rows[2].what, 'Rondell 30 km/h');
  assert.equal(rows[2].text, 'Följd, sen signal · broms kan ha behövts');
  assert.equal(rows[3].what, 'Mål 50 km/h');
  assert.equal(rows[3].text, 'Ej avgjord');
  assert.equal(rows[3].reaction, '');
  assert.deepEqual(signalRows(undefined), []);
});

test('learnText: antal rullningar, ingen i simuleringen', () => {
  assert.equal(learnText(0, false), 'Ingen rullning kunde användas för inlärning den här gången.');
  assert.match(learnText(1, false), /av 1 rullning hur/);
  assert.match(learnText(2, false), /av 2 rullningar hur/);
  assert.equal(learnText(3, true), null);
});

test('compareText: upp, ned, lika och ingen jämförelse', () => {
  assert.equal(compareText({ followed: 4, signals: 5 }, { followed: 3, signals: 5 }), '80 % följda, upp från 60 % förra gången hit.');
  assert.equal(compareText({ followed: 1, signals: 2 }, { followed: 3, signals: 4 }), '50 % följda, ned från 75 % förra gången hit.');
  assert.equal(compareText({ followed: 2, signals: 4 }, { followed: 1, signals: 2 }), 'Lika som förra gången hit (50 % följda).');
  assert.equal(compareText({ followed: 2, signals: 4 }, null), null);
  assert.equal(compareText({ followed: 2, signals: 4 }, { followed: 0, signals: 0 }), null);
  assert.equal(compareText({ followed: 0, signals: 0 }, { followed: 1, signals: 2 }), null);
});

test('findPrevious: nyaste körningen till samma mål, inte den aktuella', () => {
  const list = [
    { id: 'drive-3', kind: 'drive', title: 'Ica' },
    { id: 'free-2', kind: 'free', title: 'Ica' },
    { id: 'cal-1', kind: 'calibration', title: 'Ica' },
    { id: 'drive-2', kind: 'drive', title: 'Ica' },
    { id: 'drive-1', kind: 'drive', title: 'Ica' },
    { id: 'drive-0', kind: 'drive', title: 'Skolan' },
  ];
  assert.equal(findPrevious(list, 'Ica', 'drive-3').id, 'drive-2');
  assert.equal(findPrevious(list, 'Skolan', 'drive-3').id, 'drive-0');
  assert.equal(findPrevious(list, null, 'drive-3'), null);
  assert.equal(findPrevious(list, 'Jobbet', 'drive-3'), null);
  assert.equal(findPrevious(undefined, 'Ica', null), null);
});

test('backTarget (UI-49): startpunkten när körningen hade en rutt', () => {
  const plan = { apiRoute: { from: { lat: 59.3, lon: 18.0 }, to: { lat: 59.4, lon: 18.1 } } };
  assert.deepEqual(backTarget(plan), { name: 'Tillbaka till start', lat: 59.3, lon: 18.0, back: true });
  assert.equal(BACK_NAME, 'Tillbaka till start');
  // ca 5 km bort: knappen visas
  assert.ok(backTarget(plan, { lat: 59.345, lon: 18.0 }));
  // okänd position räknas som okänd
  assert.ok(backTarget(plan, { lat: null, lon: null }));
});

test('backTarget (UI-49): ingen knapp utan rutt, i simuleringen eller nära starten', () => {
  const from = { lat: 59.3, lon: 18.0 };
  assert.equal(backTarget(null), null);
  assert.equal(backTarget({}), null);
  assert.equal(backTarget({ free: true, apiRoute: { from } }), null);
  assert.equal(backTarget({ sim: { id: 'x' }, apiRoute: { from } }), null);
  assert.equal(backTarget({ preview: true, apiRoute: { from } }), null);
  assert.equal(backTarget({ apiRoute: { from: { lat: NaN, lon: 18 } } }), null);
  // ca 50 m från starten
  assert.equal(backTarget({ apiRoute: { from } }, { lat: 59.30045, lon: 18.0 }), null);
});

test('backTarget (UI-49): körningens start (origin) gäller även efter omplanerad rutt', () => {
  // Omplaneringen skriver om apiRoute.from till platsen där bilen lämnade rutten
  const plan = { origin: { lat: 59.3, lon: 18.0 }, apiRoute: { from: { lat: 59.4, lon: 18.2 } } };
  assert.deepEqual(backTarget(plan), { name: BACK_NAME, lat: 59.3, lon: 18.0, back: true });
  assert.equal(backTarget(plan, { lat: 59.30045, lon: 18.0 }), null);
});

// ---------- Mina körningar (UI-36) ----------

test('tripsForHome: bara drive/free, högst n, tålig mot skräp', () => {
  const list = [
    { id: 'a', kind: 'drive' }, { id: 'b', kind: 'calibration' }, { id: 'c', kind: 'free' },
    { id: 'd', kind: 'recording' }, null, { id: 'e', kind: 'drive' }, { id: 'f', kind: 'drive' },
  ];
  assert.deepEqual(tripsForHome(list).map(e => e.id), ['a', 'c', 'e']);
  assert.deepEqual(tripsForHome(list, 10).map(e => e.id), ['a', 'c', 'e', 'f']);
  assert.deepEqual(tripsForHome([]), []);
  assert.deepEqual(tripsForHome(null), []);
  assert.deepEqual(tripsForHome('x'), []);
});

test('tripMeta: datum, sträcka och andel följda signaler', () => {
  assert.equal(tripMeta({ distanceM: 9300, signals: 5, followed: 4 }, 'W'), 'W · 9,3 km · 80 % av signalerna följda');
  // Gammal indexrad utan signals-fält: bara datum och sträcka
  assert.equal(tripMeta({ distanceM: 9300 }, 'W'), 'W · 9,3 km');
  assert.equal(tripMeta({ distanceM: null, signals: 2, followed: 1 }, 'W'), 'W · 50 % av signalerna följda');
  assert.equal(tripMeta({ distanceM: null }, 'W'), 'W');
  assert.equal(tripMeta({ distanceM: 0, signals: 0, followed: 0 }, 'W'), 'W');
  assert.equal(tripMeta({ distanceM: 450, signals: 3, followed: null }, 'W'), 'W · 450 m');
});

test('statRows: rutorna ur stats', () => {
  const full = statRows({ distance: 12300, startT: 0, endT: 1200, signals: 5, followed: 4, late: 1, brakeWarnings: 2 });
  assert.deepEqual(full, [['12 km', 'körd sträcka'], ['20 min', 'tid'], ['4 av 5', 'släpp-signaler följda'], ['1', 'sen signal'], ['2', 'bromsvarningar']]);
  assert.deepEqual(statRows({ distance: 500, startT: 0, endT: 60, signals: 3, followed: 3 }, 2)[3], ['2', 'sena signaler']);
  const old = statRows({ distance: 800 });
  assert.deepEqual(old, [['800 m', 'körd sträcka'], ['–', 'tid'], ['0', 'släpp-signaler']]);
  assert.deepEqual(statRows(null), [['0 m', 'körd sträcka'], ['–', 'tid'], ['0', 'släpp-signaler']]);
});

test('tripWhen: svenskt datum med tid', () => {
  const t = tripWhen(new Date(2026, 11, 19, 14, 5).getTime());
  assert.match(t, /19 dec/);
  assert.match(t, /14:05/);
});

test('showAllTripsRow: bara under en lista med riktiga körningar (UI-36)', () => {
  const cal = { id: 'c', kind: 'calibration' }, trip = { id: 't', kind: 'drive' };
  assert.equal(showAllTripsRow([cal], tripsForHome([cal])), false);   // bara rullprov: ingen lös rad
  assert.equal(showAllTripsRow([], []), false);
  assert.equal(showAllTripsRow([trip], tripsForHome([trip])), false);  // allt syns redan
  assert.equal(showAllTripsRow([trip, cal], tripsForHome([trip, cal])), true);
});
