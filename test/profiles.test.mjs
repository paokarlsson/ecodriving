import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROFILES, DEFAULT_VIEW, normalizeProfile, loadProfiles, activeProfile, vehicleSettings,
  capLimits, vehicleModel, coastKeyFor, resolveTheme, describeVehicle, describeView, truckChip,
  instrSize, fitBlockNum, bigLayout, normalizeInstr, upcoming, nextAfter, timeline, TRUCK, vehicleProfiles, migrateProfiles, VEHICLE_KINDS, nextInstr, dotsDir, SWIPE_INSTR, VIEW_OPTIONS,
  normalizeFields, FIELD_IDS, MAX_FIELDS, FIELDS, DEFAULT_FIELDS, NO_OBD_FIELDS, shownValues, removePart, swapPart, addPart, addableParts, setField, addField, removeField,
} from '../js/profiles.js';
import { DEFAULT_MODEL, coastDistance } from '../js/physics.js';
import { DEFAULT_SETTINGS } from '../js/store.js';

test('standardprofiler: en per fordon', () => {
  const list = loadProfiles(null);
  assert.deepEqual(list.map(p => p.id), ['bil', 'lastbil', 'ovriga']);
  assert.deepEqual(list.map(p => p.vehicle.kind), ['bil', 'lastbil', 'ovriga']);
  assert.equal(list[1].view.instr, 'ring');   // UI-48: lastbilen börjar i Stor
  assert.equal(list[1].view.hojd, 'pa');
  assert.equal(list[0].view.tema, undefined);
});

test('vehicleProfiles: exakt en profil per fordon', () => {
  assert.deepEqual(vehicleProfiles(null).map(p => p.id), VEHICLE_KINDS);
  const saved = [
    { id: 'lastbil', vehicle: { kind: 'lastbil', weightT: 60 }, view: { instr: 'block' } },
    { id: 'bil', vehicle: { kind: 'lastbil' } },        // fel sorts fordon: standard används
    { id: 'p123', vehicle: { kind: 'bil' } },           // okänt id räknas inte
  ];
  const list = vehicleProfiles(saved);
  assert.deepEqual(list.map(p => p.vehicle.kind), ['bil', 'lastbil', 'ovriga']);
  assert.equal(list[1].vehicle.weightT, 60);
  assert.equal(list[1].view.instr, 'ring');   // UI-48: Block blir Stor
  assert.equal(list[0].view.instr, 'ring');
});

test('äldre profiler flyttas till fordon', () => {
  // Standardprofilerna från förr, med Kvällskörning vald
  const old = [
    { id: 'bil', name: 'Bil – vardag', vehicle: { kind: 'bil' }, view: { instr: 'ring', tema: 'ljust' } },
    { id: 'lastbil', name: 'Lastbil – lång tur', vehicle: { kind: 'lastbil', weightT: 44 }, view: { instr: 'tidslinje' } },
    { id: 'kvall', name: 'Kvällskörning', vehicle: { kind: 'bil' }, view: { instr: 'block', bilvarden: 'allt', tema: 'morkt' } },
  ];
  const m = migrateProfiles(old, 'kvall');
  assert.equal(m.vehicle, 'bil');
  assert.deepEqual(m.profiles.map(p => p.id), ['bil', 'lastbil', 'ovriga']);
  assert.equal(m.profiles[0].view.instr, 'ring');       // den valda profilens körvy, Block blir Stor (UI-48)
  assert.equal(m.profiles[0].view.bilvarden, 'allt');
  assert.equal(m.profiles[1].vehicle.weightT, 44);
  assert.equal(m.profiles[2].vehicle.kind, 'ovriga');
  // En egen lastbilsprofil som var vald
  const m2 = migrateProfiles([{ id: 'p9', name: 'Min bil', vehicle: { kind: 'lastbil', weightT: 26, trailer: false } }], 'p9');
  assert.equal(m2.vehicle, 'lastbil');
  assert.equal(m2.profiles[1].vehicle.weightT, 26);
  assert.equal(m2.profiles[1].name, 'Lastbil');
  // Inget sparat: personbil
  assert.equal(migrateProfiles(null, null).vehicle, 'bil');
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
  // Övriga planerar som en bil men lär sig för sig
  const other = loadProfiles(null)[2];
  assert.equal(coastKeyFor(other), 'other');
  assert.equal(vehicleModel(DEFAULT_MODEL, other), DEFAULT_MODEL);
  assert.equal(vehicleSettings(other, DEFAULT_SETTINGS).lookahead, 5000);
});

test('tema: matcha system är standard', () => {
  assert.equal(resolveTheme('system', false), 'light');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme(undefined, true), 'dark');
  assert.equal(resolveTheme('morkt', false), 'dark');
  assert.equal(resolveTheme('ljust', true), 'light');
});

test('beskrivningar', () => {
  const [car, truck] = loadProfiles(null);
  assert.equal(describeVehicle(truck), 'Lastbil · 38 t · släp · max 80 km/h');
  assert.equal(truckChip(truck), '38 t · släp');
  assert.equal(truckChip(car), '');
  assert.equal(describeView(car.view), 'Stor · nästa mål');
  assert.equal(describeView(truck.view), 'Stor · höjdprofil');
  assert.equal(describeVehicle(loadProfiles(null)[2]), 'Övrigt fordon');
});

test('instruktionen anpassar sig till utrymmet', () => {
  assert.equal(instrSize('ring', 600).d, 342);
  // Inget tak: ringen blir så stor som bredden och höjden tillåter
  assert.equal(instrSize('ring', 600, { width: 500 }).d, 500);
  assert.equal(instrSize('ring', 330, { width: 342 }).d, 322);
  assert.equal(instrSize('ring', 600, { width: 120 }).d, 140);
  assert.equal(instrSize('ring', 220).d, 212);
  assert.equal(instrSize('ring', 170).compact, false);
  // Lite plats kvar: liten ring med texten bredvid
  assert.equal(instrSize('ring', 86).compact, true);
  assert.equal(instrSize('ring', 86).d, 78);
  assert.equal(instrSize('ring', 50).d, 48);
  assert.equal(instrSize('ring', 50).note, false);
  assert.equal(instrSize('ring', 600, { width: 280 }).d, 280);
  assert.equal(instrSize('block', 500).num, 96);
  assert.equal(instrSize('block', 500, { truck: true }).num, 80);
  assert.equal(instrSize('block', 200).num, 40);
  assert.equal(instrSize('block', 200).sub, false);
  assert.equal(instrSize('block', 200).compact, false);
  // Lite plats kvar: rubrik och siffra på en rad
  assert.equal(instrSize('block', 150).compact, true);
  assert.equal(instrSize('block', 150).num, 36);
  assert.equal(instrSize('block', 84).num, 28);
});

test('UI-24: ringen i liggande vänsterkolumn blir cirka 340 px', () => {
  // 844x390: kolumnen ca 386 px bred och ca 358 px hög
  const sz = instrSize('ring', 358, { width: 386 });
  assert.equal(sz.compact, false);
  assert.equal(sz.d, 350);
  assert.equal(bigLayout(358, { focus: false, width: 386 }), 'ring');
  // smal liggande (640x360): bredden styr
  assert.equal(instrSize('ring', 328, { width: 290 }).d, 290);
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

import { newAnonId, readAnonId } from '../js/anonid.js';

test('anonymt ID: format och inläsning', () => {
  let i = 0;
  const seq = () => (i++ % 32) / 32;
  assert.equal(newAnonId(seq), 'ABCD-EFGH');
  assert.match(newAnonId(), /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(readAnonId(null), null);
  assert.equal(readAnonId({ anonId: '' }), null);
  // Äldre versioner sparade också val för automatisk delning bredvid ID:t
  assert.equal(readAnonId({ data: { on: true }, gps: { level: 'vag' }, anonId: 'K7F3-92QX' }), 'K7F3-92QX');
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

test('nextInstr (UI-23): svepet går runt Ring, Släppljus och Karta', () => {
  assert.equal(nextInstr('ring'), 'slappljus');
  assert.equal(nextInstr('slappljus'), 'karta');
  assert.equal(nextInstr('karta'), 'ring');
  assert.equal(nextInstr('ring', -1), 'karta');
  assert.equal(nextInstr('tidslinje', 1), 'ring');
  assert.equal(nextInstr('tidslinje', -1), 'karta');
  assert.equal(nextInstr('okänd'), 'ring');
  assert.ok(SWIPE_INSTR.every(i => VIEW_OPTIONS.instr.includes(i)));
});

test('dotsDir (UI-38): vänster halva förra, höger nästa', () => {
  assert.equal(dotsDir(10, 144), -1);
  assert.equal(dotsDir(71.9, 144), -1);
  assert.equal(dotsDir(72, 144), 1);
  assert.equal(dotsDir(140, 144), 1);
  assert.equal(dotsDir(NaN, 144), 1);
  assert.equal(dotsDir(10, 0), 1);
  assert.equal(nextInstr('ring', dotsDir(10, 144)), SWIPE_INSTR[SWIPE_INSTR.length - 1]);
  assert.equal(nextInstr('ring', dotsDir(130, 144)), 'slappljus');
});

test('tidslinjens etiketter: lika mål i rad slås ihop', async () => {
  const { groupMarks } = await import('../js/profiles.js');
  const t = (kind, speed) => ({ kind, speed });
  const marks = [t('give_way', 20), t('give_way', 20), t('limit', 50), t('give_way', 20)].map((target, i) => ({ target, dist: i * 100 }));
  const g = groupMarks(marks, x => `${x.kind} ${x.speed}`);
  assert.deepEqual(g.map(x => x.marks.length), [2, 1, 1]);
  assert.equal(g[0].text, 'give_way 20');
});

test('tidslinjens etiketter hålls inom remsan och överlappar inte', async () => {
  const { placeLabels } = await import('../js/profiles.js');
  // Fyra mål tätt intill bilen i en låg remsa: tidigare hamnade de ovanför
  const ys = placeLabels([140, 138, 135, 130], 150, 42);
  const shown = ys.filter(y => y != null);
  assert.equal(shown.length, 4);
  for (const y of shown) assert.ok(y >= 0 && y <= 150);
  for (let i = 1; i < shown.length; i++) assert.ok(shown[i - 1] - shown[i] >= 42);
  // För låg remsa: bara det som får plats visas, närmast bilen först
  const few = placeLabels([90, 88, 85, 80], 90, 42);
  assert.deepEqual(few.map(y => y != null), [true, true, true, false]);
  assert.ok(few.slice(0, 3).every(y => y >= 0 && y <= 90));
  // Glesa mål ligger kvar där de ska
  assert.deepEqual(placeLabels([200, 100, 10], 220, 42), [200, 100, 10]);
});

test('rutornas fält: standard, okända bort, högst fyra', () => {
  assert.deepEqual(normalizeProfile({}).view.falt, ['gas', 'bransle', 'varvtal']);
  assert.deepEqual(normalizeFields(['tid', 'hologram', 'tid', 'gas']), ['tid', 'gas']);
  assert.equal(normalizeFields(FIELD_IDS).length, MAX_FIELDS);
  assert.deepEqual(normalizeFields([]), []);
});

test('redigera körvyn: ta bort, byt och lägg till delar', () => {
  const v = normalizeProfile({ view: { nasta: 'nasta', matdata: 'fartkurva', hojd: 'av' } }).view;
  assert.equal(removePart(v, 'nasta').nasta, 'av');
  assert.equal(removePart(v, 'instr'), v);                 // instruktionen går inte att ta bort
  assert.equal(swapPart(v, 'nasta').nasta, 'lista');
  assert.equal(swapPart(swapPart(v, 'nasta'), 'nasta').nasta, 'nasta');
  assert.equal(swapPart(v, 'matdata').matdata, 'gplatta');
  assert.equal(swapPart(v, 'fart').fart, 'liten');
  assert.equal(swapPart(v, 'hojd'), v);                    // bara ett val: inget att byta till
  assert.equal(addPart(v, 'hojd', 'pa').hojd, 'pa');
  assert.equal(addPart(v, 'hojd', 'hologram'), v);
  const keys = addableParts(v).map(p => p.key);
  assert.ok(keys.includes('hojd') && !keys.includes('nasta') && !keys.includes('matdata'));
  // Med kartan som instruktion går den lilla kartan inte att lägga till
  assert.ok(!addableParts({ ...v, instr: 'karta' }).some(p => p.key === 'minikarta'));
  assert.equal(v.nasta, 'nasta');                          // den gamla vyn ändras inte
});

test('redigera körvyn: byt, lägg till och ta bort rutor', () => {
  const v = normalizeProfile({ view: { bilvarden: 'allt' } }).view;
  assert.deepEqual(setField(v, 1, 'tid').falt, ['gas', 'tid', 'varvtal']);
  assert.deepEqual(setField(v, 0, 'varvtal').falt, ['varvtal', 'bransle', 'gas']);   // byter plats
  assert.deepEqual(addField(v, 'lutning').falt, ['gas', 'bransle', 'varvtal', 'lutning']);
  assert.equal(addField(addField(v, 'lutning'), 'tid').falt.length, MAX_FIELDS);
  assert.equal(addField(v, 'gas'), v);
  assert.equal(addField({ ...v, bilvarden: 'av' }, 'tid').bilvarden, 'allt');
  assert.deepEqual(removeField(v, 1).falt, ['gas', 'varvtal']);
  const empty = removeField(removeField(removeField(v, 0), 0), 0);
  assert.equal(empty.bilvarden, 'av');
  assert.deepEqual(empty.falt, ['gas', 'bransle', 'varvtal']);
  // Sparas och läses tillbaka
  assert.deepEqual(normalizeProfile({ view: setField(v, 2, 'kylvatska') }).view.falt, ['gas', 'bransle', 'kylvatska']);
});

test('nextAfter: Sedan-kortet bara när nästa mål ligger inom ca 1 km (UI-09)', () => {
  const t0 = { s: 1000, v: 10 }, near = { s: 1800, v: 8 }, far = { s: 2500, v: 8 };
  const ups = (...ts) => upcoming(ts, 500, { n: 4, within: 5000 });
  assert.equal(nextAfter(ups(t0, near), t0, 500).target, near);       // 800 m efter det som visas
  assert.equal(nextAfter(ups(t0, far), t0, 500), null);               // 1500 m: dolt
  assert.equal(nextAfter(ups(t0), t0, 500), null);                    // inget mål efter
  assert.equal(nextAfter([], null, 500), null);
  // Fri väg (shown = null): avståndet räknas från bilen
  assert.equal(nextAfter(ups(t0), null, 500).target, t0);
  assert.equal(nextAfter(ups(far), null, 500), null);
});

test('UI-48: Block blir Stor (ring) i sparade profiler', () => {
  assert.equal(normalizeInstr('block'), 'ring');
  assert.equal(normalizeInstr('karta'), 'karta');
  assert.ok(!VIEW_OPTIONS.instr.includes('block'));
  assert.equal(normalizeProfile({ view: { instr: 'block' } }).view.instr, 'ring');
  assert.equal(normalizeProfile({ view: { instr: 'tidslinje' } }).view.instr, 'tidslinje');
});

test('UI-48: bigLayout väljer ring eller block efter utrymmet', () => {
  assert.equal(bigLayout(300), 'ring');
  assert.equal(bigLayout(170), 'ring');
  assert.equal(bigLayout(169), 'block');
  assert.equal(bigLayout(300, { focus: true, width: 800 }), 'block');
  assert.equal(bigLayout(500, { focus: true, width: 390 }), 'ring');
  assert.equal(bigLayout(300, { width: 800 }), 'ring');
});

// ---------- UI-30: redigeraren i förhandsvisningen ----------
import {
  PART_ORDER, partOptions, isTogglePart, INSTR_HINTS, editRows,
  VIEW_OPTIONS as VO30, DEFAULT_VIEW as DV30, EDIT_PARTS as EP30, addPart as add30, removePart as rm30,
} from '../js/profiles.js';

test('UI-30 partOptions: samma val som VIEW_OPTIONS, Av sist, standard oförändrad', () => {
  for (const [k, l] of Object.entries(VO30)) {
    const o = partOptions(k);
    assert.deepEqual([...o].sort(), [...l].sort(), k);
    if (l.includes('av')) assert.equal(o[o.length - 1], 'av', k);
  }
  assert.deepEqual(partOptions('hojd'), ['pa', 'av']);
  assert.deepEqual(partOptions('nasta'), ['nasta', 'lista', 'av']);
  assert.equal(VO30.hojd[0], 'av');
  assert.deepEqual(partOptions('okand'), []);
});

test('UI-30 isTogglePart: bara Höjdprofil och Liten karta', () => {
  assert.deepEqual(Object.keys(VO30).filter(isTogglePart).sort(), ['hojd', 'minikarta']);
});

test('UI-30 INSTR_HINTS: en förklaring per visning, inga extra', () => {
  assert.deepEqual(Object.keys(INSTR_HINTS).sort(), [...VO30.instr].sort());
  for (const k of VO30.instr) assert.ok(typeof INSTR_HINTS[k] === 'string' && INSTR_HINTS[k].length > 0, k);
});

test('UI-30 editRows: en rad per del i skärmordning, Liten karta ingår i Karta', () => {
  const rows = editRows(DV30);
  assert.deepEqual(rows.map(r => r.key), [...PART_ORDER]);
  assert.equal(rows.length, 7);
  for (const r of rows) {
    assert.ok(r.title && r.label, r.key);
    assert.equal(r.toggle, isTogglePart(r.key));
    assert.equal(r.on, DV30[r.key] !== 'av');
  }
  assert.equal(rows.find(r => r.key === 'instr').label, 'Stor');
  assert.equal(rows.find(r => r.key === 'minikarta').disabled, false);
  const m = editRows({ ...DV30, instr: 'karta', minikarta: 'pa' }).find(r => r.key === 'minikarta');
  assert.equal(m.disabled, true);
  assert.equal(m.label, 'Ingår i kartan');
});

test('UI-30 Ångra efter ×: addPart med förra värdet ger samma vy', () => {
  const views = [DV30, { ...DV30, nasta: 'lista', hojd: 'pa', bilvarden: 'allt', minikarta: 'pa', matdata: 'gplatta' }];
  for (const v of views) {
    for (const k of EP30) {
      if (v[k] === 'av') continue;
      assert.deepEqual(add30(rm30(v, k), k, v[k]), v, k);
    }
    for (const k of EP30) assert.equal(add30(v, k, 'av'), v);
  }
});

test('shownValues: Värden som de visas utan och med OBD-dosa (UI-31)', () => {
  assert.deepEqual(shownValues({ bilvarden: 'gas', falt: [...DEFAULT_FIELDS] }, false), { mode: 'allt', falt: ['snitt', 'tid', 'lutning'], needsObd: false });
  assert.deepEqual(shownValues({ bilvarden: 'gas', falt: [...DEFAULT_FIELDS] }, true), { mode: 'gas', falt: [...DEFAULT_FIELDS], needsObd: false });
  assert.deepEqual(shownValues({ bilvarden: 'allt', falt: ['gas', 'snitt'] }, false), { mode: 'allt', falt: ['gas', 'snitt'], needsObd: true });
  assert.deepEqual(shownValues({ bilvarden: 'allt', falt: ['gas', 'snitt'] }, true), { mode: 'allt', falt: ['gas', 'snitt'], needsObd: false });
  const av = shownValues({ bilvarden: 'av' }, false);
  assert.equal(av.mode, 'av');
  assert.equal(av.needsObd, false);
  assert.deepEqual(shownValues({ bilvarden: 'allt' }, false).falt, [...NO_OBD_FIELDS]);
  assert.deepEqual(shownValues(undefined, false), { mode: 'allt', falt: [...NO_OBD_FIELDS], needsObd: false });
  assert.ok(NO_OBD_FIELDS.every(f => FIELDS[f] && !FIELDS[f].obd));
});

test('fitBlockNum krymper blockets siffra så att raden ryms (UI-43)', () => {
  assert.deepEqual(fitBlockNum(96, 200, 280), { num: 96, unit: 38 });
  assert.deepEqual(fitBlockNum(96, 330, 280), { num: 81, unit: 32 });
  assert.equal(fitBlockNum(96, 2000, 280).num, 28);
  assert.equal(fitBlockNum(96, 330, 0).num, 96);
  assert.equal(fitBlockNum(96, NaN, 280).num, 96);
  // Kompakt block: enheten är 0.55 av siffran
  assert.deepEqual(fitBlockNum(36, 400, 300, 28, 0.55), { num: 28, unit: 15 });
  assert.deepEqual(fitBlockNum(36, 200, 300, 28, 0.55), { num: 36, unit: 20 });
});
