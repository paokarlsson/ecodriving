import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROFILES, DEFAULT_VIEW, normalizeProfile, loadProfiles, activeProfile, vehicleSettings,
  capLimits, vehicleModel, coastKeyFor, resolveTheme, describeVehicle, describeView, truckChip,
  instrSize, upcoming, timeline, TRUCK,
} from '../js/profiles.js';
import { DEFAULT_MODEL, coastDistance } from '../js/physics.js';
import { DEFAULT_SETTINGS } from '../js/store.js';

test('standardprofiler: bil, lastbil och kväll', () => {
  const list = loadProfiles(null);
  assert.equal(list.length, 3);
  assert.deepEqual(list.map(p => p.vehicle.kind), ['bil', 'lastbil', 'bil']);
  assert.equal(list[1].view.instr, 'tidslinje');
  assert.equal(list[1].view.hojd, 'pa');
  assert.equal(list[2].view.tema, 'morkt');
});

test('normalizeProfile rättar ogiltiga värden', () => {
  const p = normalizeProfile({ id: 'x', name: '  ', vehicle: { kind: 'lastbil', weightT: 200, maxKmh: 120 }, view: { instr: 'hologram', hojd: 'pa' } });
  assert.equal(p.name, 'Lastbil');
  assert.equal(p.vehicle.weightT, TRUCK.weightMax);
  assert.equal(p.vehicle.maxKmh, 80);
  assert.equal(p.view.instr, 'ring');
  assert.equal(p.view.hojd, 'pa');
  assert.deepEqual(Object.keys(p.view).sort(), Object.keys(DEFAULT_VIEW).sort());
  const car = normalizeProfile({ vehicle: { kind: 'bil', weightT: 38, maxKmh: 90 } });
  assert.equal(car.vehicle.weightT, null);
  assert.equal(car.vehicle.maxKmh, null);
});

test('dubbletter tas bort och okänt id ger första profilen', () => {
  const list = loadProfiles([{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }, { id: 'b', name: 'C' }]);
  assert.deepEqual(list.map(p => p.name), ['A', 'C']);
  assert.equal(activeProfile(list, 'finns-inte').id, 'a');
  assert.equal(activeProfile(list, 'b').name, 'C');
});

test('lastbil: lägre sidokraft, längre framförhållning, maxfart', () => {
  const truck = loadProfiles(null)[1];
  const s = vehicleSettings(truck, DEFAULT_SETTINGS);
  assert.ok(Math.abs(s.aLat - 0.15 * 9.81) < 1e-9);
  assert.equal(s.lookahead, 8000);
  assert.equal(s.maxKmh, 80);
  // Lägre inställd sidokraft än lastbilens gräns behålls
  assert.equal(vehicleSettings(truck, { ...DEFAULT_SETTINGS, aLat: 1.2 }).aLat, 1.2);
  const car = vehicleSettings(loadProfiles(null)[0], DEFAULT_SETTINGS);
  assert.equal(car.aLat, DEFAULT_SETTINGS.aLat);
  assert.equal(car.maxKmh, null);
  assert.equal(car.lookahead, 5000);
});

test('capLimits sänker gränser över maxfarten, okända lämnas', () => {
  assert.deepEqual(capLimits([50, 100, null, 90, 70], 80), [50, 80, null, 80, 70]);
  const raw = [110];
  assert.equal(capLimits(raw, null), raw);
});

test('tung lastbil rullar längre än typbilen', () => {
  const truck = loadProfiles(null)[1];
  const m = vehicleModel(DEFAULT_MODEL, truck);
  const v1 = 80 / 3.6, v2 = 50 / 3.6;
  assert.ok(coastDistance(v1, v2, m) > 1.5 * coastDistance(v1, v2, DEFAULT_MODEL));
  // Tyngre → längre
  const light = vehicleModel(DEFAULT_MODEL, normalizeProfile({ vehicle: { kind: 'lastbil', weightT: 12, trailer: false, maxKmh: 90 } }));
  assert.ok(coastDistance(v1, v2, m) > coastDistance(v1, v2, light));
  assert.equal(vehicleModel(DEFAULT_MODEL, loadProfiles(null)[0]), DEFAULT_MODEL);
  assert.equal(coastKeyFor(truck), 'truck');
  assert.equal(coastKeyFor(loadProfiles(null)[0]), 'car');
});

test('tema efter klockan', () => {
  const at = h => new Date(2026, 11, 6, h, 0);
  assert.equal(resolveTheme('auto', at(12)), 'light');
  assert.equal(resolveTheme('auto', at(21)), 'dark');
  assert.equal(resolveTheme('auto', at(5)), 'dark');
  assert.equal(resolveTheme('morkt', at(12)), 'dark');
  assert.equal(resolveTheme('ljust', at(23)), 'light');
});

test('beskrivningar', () => {
  const [car, truck] = loadProfiles(null);
  assert.equal(describeVehicle(truck), 'Lastbil · 38 t · släp · max 80 km/h');
  assert.equal(truckChip(truck), '38 t · släp');
  assert.equal(truckChip(car), '');
  assert.equal(describeView(car.view), 'Ring · nästa mål · ljust');
  assert.equal(describeView(truck.view), 'Tidslinje · höjdprofil · efter klockan');
});

test('instruktionen anpassar sig till utrymmet', () => {
  assert.equal(instrSize('ring', 600).d, 300);
  assert.equal(instrSize('ring', 220).d, 212);
  assert.equal(instrSize('ring', 50).d, 140);
  assert.equal(instrSize('ring', 600, { width: 280 }).d, 280);
  assert.equal(instrSize('block', 500).num, 96);
  assert.equal(instrSize('block', 500, { truck: true }).num, 80);
  assert.equal(instrSize('block', 200).num, 40);
  assert.equal(instrSize('block', 200).sub, false);
});

test('mål framåt och tidslinje', () => {
  const targets = [{ s: 100 }, { s: 900 }, { s: 1500 }, { s: 2600 }, { s: 4800 }, { s: 9000 }];
  const u = upcoming(targets, 120);
  assert.deepEqual(u.map(x => x.dist), [780, 1380, 2480]);
  const car = timeline(targets, 0, { releaseS: 500, coastTo: 900 });
  assert.equal(car.scale, 2000);
  assert.deepEqual(car.marks.map(m => m.f), [0.05, 0.45, 0.75]);
  assert.deepEqual(car.coast, { from: 0.25, to: 0.45 });
  const tr = timeline(targets, 0, { truck: true });
  assert.equal(tr.marks.length, 4);
  assert.equal(tr.coast, null);
});

import { needsConsent, setDataConsent, setGpsConsent, changeAnonId, readConsent, newAnonId, CONSENT_VERSION, dataSummary, gpsSummary } from '../js/consent.js';

test('samtycke: frågas tills båda valen är gjorda', () => {
  assert.equal(needsConsent(null), true);
  let c = setDataConsent(null, true, 1000);
  assert.equal(needsConsent(c), true);
  assert.match(c.anonId, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  c = setGpsConsent(c, 'vag', 2000);
  assert.equal(needsConsent(c), false);
  assert.deepEqual(c.data, { on: true, at: 1000, version: CONSENT_VERSION });
  assert.deepEqual(c.gps, { level: 'vag', at: 2000, version: CONSENT_VERSION });
  assert.equal(dataSummary(c), 'Delas · statistik om signaler och körvyn');
  assert.equal(gpsSummary(c), 'Bara vägdata');
  // Äldre textversion → fråga igen
  assert.equal(needsConsent({ ...c, gps: { ...c.gps, version: 0 } }), true);
});

test('samtycke: okänd GPS-nivå blir "Dela inte", byt ID', () => {
  const c = setGpsConsent(null, 'allt', 1);
  assert.equal(c.gps.level, 'nej');
  assert.equal(gpsSummary(readConsent(null)), 'Dela inte');
  assert.equal(dataSummary(null), 'Delas inte');
  let i = 0;
  const seq = () => (i++ % 32) / 32;
  assert.equal(newAnonId(seq), 'ABCD-EFGH');
  const d = changeAnonId(c);
  assert.notEqual(d.anonId, c.anonId);
  assert.deepEqual(d.gps, c.gps);
});

import { DriveEngine } from '../js/drive.js';
import { buildRoute } from '../js/route.js';

test('lastbilens framförhållning: mål 6 km bort syns bara med längre lookahead', () => {
  const coords = [];
  for (let i = 0; i <= 800; i++) coords.push([11.97, 57.7 + i * 10 / 111320, 20]);  // 8 km rakt norrut
  const route = buildRoute(coords);
  const targets = [{ id: 0, s: 6500, v: 0, kind: 'traffic_signals' }];
  const obs = (t, s) => ({ t, lat: 57.7 + s / 111320, lon: 11.97, speed: 80 / 3.6, accuracy: 5 });
  const run = opts => {
    const e = new DriveEngine(route, targets, { A: 0.03, C: 0.00003 }, opts);
    e.update(obs(0, 0));
    return e.update(obs(1, 22)).view;
  };
  assert.equal(run({}).target, undefined);
  assert.equal(run({ lookahead: 8000, approachDist: 1500 }).target?.id, 0);
});
