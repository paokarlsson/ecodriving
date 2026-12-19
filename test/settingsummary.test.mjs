import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../js/store.js';
import {
  curveWord, vehicleSummary, soundSummary, styleSummary, obdStatusSummary, resetStyle, isStyleDefault, STYLE_KEYS,
} from '../js/settingsummary.js';

const NAMES = { bil: 'Personbil', lastbil: 'Lastbil', ovriga: 'Övriga' };

test('vehicleSummary: bil och övriga ger bara namnet', () => {
  assert.equal(vehicleSummary({ kind: 'bil' }, NAMES), 'Personbil');
  assert.equal(vehicleSummary({ kind: 'ovriga' }, NAMES), 'Övriga');
  assert.equal(vehicleSummary({ kind: 'okänd' }, NAMES), 'Personbil');
});

test('vehicleSummary: lastbil med vikt, släp och högsta fart', () => {
  assert.equal(vehicleSummary({ kind: 'lastbil', weightT: 40, trailer: true, maxKmh: 80 }, NAMES), 'Lastbil · 40 t · släp · 80 km/h');
  assert.equal(vehicleSummary({ kind: 'lastbil', weightT: 18.5, trailer: false, maxKmh: 90 }, NAMES), 'Lastbil · 18,5 t · 90 km/h');
});

test('soundSummary', () => {
  assert.equal(soundSummary({ voice: true }), 'Röst och ton');
  assert.equal(soundSummary({ voice: false }), 'Bara ton');
});

test('styleSummary och curveWord', () => {
  assert.equal(styleSummary(DEFAULT_SETTINGS), 'Marginal 1,5 s · kurvor lagom');
  assert.equal(curveWord(0.19), 'mjukt');
  assert.equal(curveWord(0.2), 'lagom');
  assert.equal(curveWord(0.28), 'lagom');
  assert.equal(curveWord(0.29), 'sportigt');
  assert.equal(styleSummary({ marginS: 2, aLat: 0.15 * 9.81 }), 'Marginal 2,0 s · kurvor mjukt');
});

test('obdStatusSummary', () => {
  assert.equal(obdStatusSummary({ saved: null, state: 'off' }), 'Ingen dosa ansluten');
  const saved = { id: 'x', name: 'iCar' };
  assert.equal(obdStatusSummary({ saved, state: 'off' }), 'iCar · inte ansluten');
  assert.equal(obdStatusSummary({ saved, state: 'connected' }), 'iCar · ansluten');
  assert.equal(obdStatusSummary({ saved, state: 'testing' }), 'iCar · ansluter…');
  assert.equal(obdStatusSummary({ saved, state: 'connecting' }), 'iCar · ansluter…');
  assert.equal(obdStatusSummary({ saved, state: 'lost' }), 'iCar · tappad');
  assert.equal(obdStatusSummary({ saved: null, state: 'connected', name: 'Vgate' }), 'Vgate · ansluten');
  assert.equal(obdStatusSummary({ saved: null, state: 'connected' }), 'OBD-dosa · ansluten');
});

test('obdStatusSummary utan Web Bluetooth (UI-32)', () => {
  assert.equal(obdStatusSummary({ saved: null, state: 'off', ble: false }), 'Kräver Chrome på Android');
  assert.equal(obdStatusSummary({ saved: { name: 'iCar' }, state: 'off', ble: false }), 'iCar · inte ansluten');
  assert.equal(obdStatusSummary({ saved: null, state: 'off', ble: true }), 'Ingen dosa ansluten');
});

test('resetStyle återställer körstilen men behåller rösten och annat', () => {
  const s = { ...DEFAULT_SETTINGS, marginS: 2, aLat: 3, giveWayKmh: 35, roundaboutKmh: 15, voice: false, expertDrive: true };
  const copy = { ...s };
  const r = resetStyle(s);
  for (const k of STYLE_KEYS) assert.equal(r[k], DEFAULT_SETTINGS[k]);
  assert.equal(r.voice, false);
  assert.equal(r.expertDrive, true);
  assert.deepEqual(s, copy);
  assert.equal(isStyleDefault(r), true);
  assert.equal(isStyleDefault(DEFAULT_SETTINGS), true);
  assert.equal(isStyleDefault({ ...DEFAULT_SETTINGS, marginS: 1.6 }), false);
  assert.equal(isStyleDefault({ ...DEFAULT_SETTINGS, voice: false }), true);
});
