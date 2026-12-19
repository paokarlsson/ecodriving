import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { slappFas, lights, LIGHT_SECS, canvasFont, ringOver, zonAxis } from '../js/slappvy.js';

// Rullkurva: 30 m/s vid s = 0 ner till 10 m/s vid s = 1000 (rak linje räcker här)
const profile = [[0, 30], [1000, 10]];

test('släppvyn: faser före släpp räknas i sekunder', () => {
  assert.equal(slappFas({ mode: 'approach', v: 20, distToRelease: 400 }).fas, 'gas');   // 20 s
  assert.equal(slappFas({ mode: 'approach', v: 20, distToRelease: 80 }).fas, 'snart');  // 4 s
  assert.equal(slappFas({ mode: 'free', v: 20 }).fas, 'fri');
  assert.equal(slappFas({ mode: 'paused' }).fas, 'paus');
});

test('släppvyn: efter släpp jämförs farten med rullkurvan', () => {
  const at = (v, extra = {}) => slappFas({ mode: 'coasting', s: 500, v, profile, ...extra });
  assert.equal(at(20).fas, 'rulla');                       // på kurvan (20 m/s vid 500 m)
  assert.equal(at(22).fas, 'over');                        // ca 7 km/h över
  assert.equal(at(22, { brakeNeeded: true }).fas, 'bromsa');
  assert.equal(at(18).fas, 'under');                       // ca 7 km/h under
  assert.equal(at(20, { fresh: true }).fas, 'slapp');      // precis släppt
  assert.ok(Math.abs(at(21).dev - 3.6) < 1e-9);
});

test('släppljuset: nedräkning och vattenpass', () => {
  const off = lights({ fas: 'gas', tRel: LIGHT_SECS + 1 });
  assert.equal(off.lamps.filter(Boolean).length, 0);
  const half = lights({ fas: 'snart', tRel: LIGHT_SECS / 2 });
  assert.equal(half.lamps.filter(Boolean).length, 5);
  assert.deepEqual(half.lamps.slice(0, 5), ['free', 'free', 'free', 'free', 'approach']);
  assert.equal(lights({ fas: 'slapp' }).blink, true);
  const on = lights({ fas: 'rulla', dev: 0 }).lamps;
  assert.deepEqual(on.map((x, i) => x ? i : -1).filter(i => i >= 0), [4, 5]);   // mitten
  const fast = lights({ fas: 'over', dev: 9 }).lamps;
  assert.ok(fast.indexOf('danger') >= 7);                  // åt höger, mörkröd
  const slow = lights({ fas: 'under', dev: -9 }).lamps;
  assert.ok(slow.indexOf('approach') <= 2);               // åt vänster, senap
});

test('canvasFont: minst 14 px (UI-09), större storlekar orörda', () => {
  assert.ok(canvasFont(500, 11).includes('14px'));
  assert.ok(canvasFont(600, 26).includes('26px'));
  assert.ok(canvasFont(600, 26).includes('Jost'));
});

test('ringen i Rullar: avvikelse → överbåge (UI-47)', () => {
  assert.equal(ringOver(null), 0); assert.equal(ringOver(NaN), 0);
  assert.equal(ringOver(-10), 0); assert.equal(ringOver(0), 0); assert.equal(ringOver(3), 0);  // på kurvan: bara fylld rulla
  assert.equal(ringOver(3.1), 0.08);                                // minsta synliga båge
  assert.ok(Math.abs(ringOver(9) - 0.5) < 1e-9);
  assert.equal(ringOver(15), 1); assert.equal(ringOver(40), 1);
  let prev = 0;                                                     // monoton
  for (let d = 0; d <= 20; d += 0.5) { const r = ringOver(d); assert.ok(r >= prev); prev = r; }
  // kedjan med slappFas: 22 m/s mot 20 på kurvan (7,2 km/h över) ger båge, 20 ger ingen
  assert.ok(ringOver(slappFas({ mode: 'coasting', s: 500, v: 22, profile }).dev) > 0);
  assert.equal(ringOver(slappFas({ mode: 'coasting', s: 500, v: 20, profile }).dev), 0);
});

test('släppvyn (UI-23): före släpp står Släpp om, aldrig Gasa', () => {
  assert.equal(slappFas({ mode: 'approach', v: 20, distToRelease: 400 }).word, 'Släpp om');   // 20 s
  const all = [
    { mode: 'approach', v: 20, distToRelease: 400 }, { mode: 'approach', v: 20, distToRelease: 80 },
    { mode: 'approach', v: 20, distToRelease: 0 }, { mode: 'free', v: 20 }, { mode: 'paused' }, { mode: 'arrived' },
    ...[10, 20, 25, 30].map(v => ({ mode: 'coasting', s: 500, v, profile })),
  ];
  for (const d of all) assert.notEqual(slappFas(d).word, 'Gasa', JSON.stringify(d));
});

test('släppvyn (UI-23): ingen text i vyerna säger gasa, inte heller stapeln', () => {
  const src = readFileSync(new URL('../js/slappvy.js', import.meta.url), 'utf8');
  const strings = src.match(/(['`])(?:\\.|(?!\1).)*\1/g) || [];
  for (const str of strings) assert.doesNotMatch(str, /gasa/i, str);
});

test('UI-48: rullkurvans y-axel börjar vid lägsta relevanta fart', () => {
  assert.deepEqual(zonAxis(70 / 3.6, 30 / 3.6, 80 / 3.6), { yMin: 25, yMax: 100 });
  assert.deepEqual(zonAxis(0, 0, null), { yMin: 0, yMax: 50 });
  for (const [v, tv, lim] of [[20, 20, null], [30, 25, 30], [5, 2, 25], [36, 33, 36], [10, 0, 50 / 3.6]]) {
    const { yMin, yMax } = zonAxis(v, tv, lim);
    assert.ok(yMax - yMin >= 50, `${v} ${tv}`);
    assert.ok(yMin <= Math.min(v, tv) * 3.6 && yMax >= Math.max(v, tv) * 3.6);
  }
});
