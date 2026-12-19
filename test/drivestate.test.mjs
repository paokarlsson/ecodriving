import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, driveState, modeToColor } from '../js/drivestate.js';
import { slappFas, KEYVAR } from '../js/slappvy.js';

test('driveState: körläget i färgsystemet (UI-19)', () => {
  assert.equal(driveState({ mode: 'approach' }), 'snart');
  assert.equal(driveState({ mode: 'coasting', urgent: true }), 'slapp');
  assert.equal(driveState({ mode: 'coasting', urgent: false }), 'rulla');
  assert.equal(driveState({ mode: 'coasting' }), 'rulla');
  assert.equal(driveState({ mode: 'free' }), 'fri');
  assert.equal(driveState({ mode: 'paused' }), 'paus');
  assert.equal(driveState({ mode: 'arrived' }), 'framme');
  assert.equal(driveState({}), 'fri');
  assert.equal(driveState(null), 'fri');
  assert.equal(driveState(undefined), 'fri');
  for (const m of ['approach', 'coasting', 'free', 'paused', 'arrived']) assert.ok(STATES.includes(driveState({ mode: m })));
});

test('modeToColor: lägesfärg per läge, paus och framme neutrala', () => {
  for (const s of ['fri', 'snart', 'slapp', 'rulla', 'over']) assert.equal(modeToColor(s), `--state-${s}`);
  assert.equal(modeToColor('paus'), '--muted');
  assert.equal(modeToColor('framme'), '--muted');
  assert.equal(modeToColor('okänt'), '--muted');
});

test('släppvyerna använder samma lägesfärger (rulla är grafit, inte teak)', () => {
  assert.equal(slappFas({ mode: 'paused' }).color, '--muted');
  assert.equal(slappFas({ mode: 'free', v: 10 }).color, '--muted');
  assert.equal(slappFas({ mode: 'approach', v: 20, distToRelease: 1000 }).color, '--state-fri');
  assert.equal(slappFas({ mode: 'approach', v: 20, distToRelease: 40 }).color, '--state-snart');
});

test('släppljusets lampor använder lägesfärgerna (rulla grafit, för fort som släpp)', () => {
  for (const v of Object.values(KEYVAR)) assert.match(v, /^--state-/);
  assert.equal(KEYVAR.paused, '--state-rulla');
  assert.equal(KEYVAR.danger, '--state-over');
});
