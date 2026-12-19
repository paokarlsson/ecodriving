// Radera allt i telefonen (UI-10)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keysToWipe, WIPE_QUESTION } from '../js/wipe.js';

const KEYS = ['bromsfri.settings', 'bromsfri.shared', 'bromsfri.osm2.x', 'other'];

test('keysToWipe: allt med prefixet utom raderingsnycklarna', () => {
  assert.deepEqual(keysToWipe(KEYS), ['bromsfri.settings', 'bromsfri.osm2.x']);
});

test('keysToWipe: utan delat raderas även bromsfri.shared', () => {
  assert.deepEqual(keysToWipe(KEYS, { keepShared: false }), ['bromsfri.settings', 'bromsfri.shared', 'bromsfri.osm2.x']);
});

test('frågan säger vad som raderas', () => {
  for (const w of ['rådata', 'inlärd rullning', 'favoriter', 'inställningar']) assert.ok(WIPE_QUESTION.includes(w), w);
  for (const w of ['nyckel', 'kalibrering']) assert.ok(!WIPE_QUESTION.includes(w), w);
});
