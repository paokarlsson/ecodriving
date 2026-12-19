// UI-04: penna, helskärm och svep låses under färd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { driveLocks, EDIT_LOCK_KMH, SWIPE_LOCK_KMH } from '../js/profiles.js';

const open = { edit: false, swipe: false };
const locked = { edit: true, swipe: true };

test('gränserna', () => {
  assert.equal(EDIT_LOCK_KMH, 5);
  assert.equal(SWIPE_LOCK_KMH, 10);
});

test('stillastående är olåst, i fart låses först pennan och sedan svepet', () => {
  assert.deepEqual(driveLocks(0), open);
  assert.deepEqual(driveLocks(6), { edit: true, swipe: false });
  assert.deepEqual(driveLocks(11), locked);
});

test('gränsen är strikt större än', () => {
  assert.deepEqual(driveLocks(5), open);
  assert.deepEqual(driveLocks(10), { edit: true, swipe: false });
});

test('hysteres: låst läge släpper först 2 km/h under gränsen', () => {
  assert.deepEqual(driveLocks(4, { prev: locked }), { edit: true, swipe: false });
  assert.deepEqual(driveLocks(9, { prev: locked }), { edit: true, swipe: true });
  assert.equal(driveLocks(2.9, { prev: locked }).edit, false);
  assert.equal(driveLocks(3.1, { prev: locked }).edit, true);
  assert.equal(driveLocks(7.9, { prev: locked }).swipe, false);
});

test('förhandsvisningen låses aldrig', () => {
  assert.deepEqual(driveLocks(70, { preview: true }), open);
  assert.deepEqual(driveLocks(70, { preview: true, prev: locked }), open);
});

test('okänd fart behåller förra läget', () => {
  assert.deepEqual(driveLocks(null, { prev: locked }), locked);
  assert.deepEqual(driveLocks(NaN, { prev: { edit: true, swipe: false } }), { edit: true, swipe: false });
  assert.deepEqual(driveLocks(null), open);
  assert.deepEqual(driveLocks(undefined), open);
});

test('css: i fart döljs helskärm och penna, simuleringsbrickan är neutral', () => {
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  const rule = css.match(/([^{}]*#drive\.moving[^{}]*)\{([^}]*)\}/);
  assert.ok(rule, 'regel för #drive.moving saknas');
  assert.match(rule[1], /#d-full/);
  assert.match(rule[1], /#d-edit/);
  assert.doesNotMatch(rule[1], /#d-sound|#d-stop/);
  assert.match(rule[2], /display:\s*none/);
  const badge = css.match(/\.preview-note\.sim-badge\s*\{([^}]*)\}/);
  assert.ok(badge, 'regel för .preview-note.sim-badge saknas');
  assert.doesNotMatch(badge[1], /var\(--accent\)/);
});
