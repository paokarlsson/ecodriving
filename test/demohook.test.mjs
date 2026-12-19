import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDemoParams, DEMO_MODES } from '../js/demohook.js';
import { VIEW_OPTIONS } from '../js/profiles.js';

test('ingen krok utan ?demo=drive', () => {
  assert.equal(parseDemoParams(''), null);
  assert.equal(parseDemoParams(undefined), null);
  assert.equal(parseDemoParams('?foo=1'), null);
  assert.equal(parseDemoParams('?demo=other'), null);
});

test('?demo=drive ger standardvärden', () => {
  assert.deepEqual(parseDemoParams('?demo=drive'), { mode: 'approach', instr: null, theme: null });
});

test('giltiga värden används', () => {
  assert.deepEqual(parseDemoParams('?demo=drive&mode=coasting&instr=karta&theme=dark'), { mode: 'coasting', instr: 'karta', theme: 'dark' });
  // UI-48: Block är en del av Stor (ring)
  assert.equal(parseDemoParams('?demo=drive&instr=block').instr, 'ring');
  assert.equal(parseDemoParams('?demo=drive&mode=over').mode, 'over');
});

test('ogiltiga värden ger standardvärden', () => {
  assert.deepEqual(parseDemoParams('?demo=drive&mode=x&instr=x&theme=blue'), { mode: 'approach', instr: null, theme: null });
});

test('alla lägen och instruktioner godtas', () => {
  for (const mode of DEMO_MODES) assert.equal(parseDemoParams(`?demo=drive&mode=${mode}`).mode, mode);
  for (const instr of VIEW_OPTIONS.instr) assert.equal(parseDemoParams(`?demo=drive&instr=${instr}`).instr, instr);
  assert.ok(Object.isFrozen(DEMO_MODES));
  assert.equal(parseDemoParams('?demo=drive&mode=late').mode, 'late'); // UI-18: Sent – släpp nu
});
