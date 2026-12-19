import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtDist } from '../js/format.js';
import { DEFAULT_SETTINGS } from '../js/store.js';
import * as home from '../js/screens/home.js';
import * as logs from '../js/screens/logs.js';
import * as privacy from '../js/screens/privacy.js';
import * as settings from '../js/screens/settings.js';
import * as summary from '../js/screens/summary.js';
import * as overview from '../js/screens/overview.js';
import * as prefs from '../js/screens/prefs.js';
import * as obdScreen from '../js/screens/obd.js';
import * as nav from '../js/ui/nav.js';
import * as editUi from '../js/drive/edit.js';

test('skärmmodulerna går att importera utan DOM och exporterar init/enter', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  for (const m of [home, logs, privacy, settings]) {
    assert.equal(typeof m.init, 'function');
    assert.equal(typeof m.enter, 'function');
  }
  assert.doesNotThrow(() => logs.refresh()); // före init: gör ingenting
  assert.doesNotThrow(() => settings.renderObdRow()); // före init: gör ingenting
  for (const f of ['init', 'show', 'redrawMap']) assert.equal(typeof summary[f], 'function');
  assert.doesNotThrow(() => summary.redrawMap()); // före init: gör ingenting
  for (const f of ['init', 'enter', 'leave', 'planRoute', 'render', 'redrawMap', 'cancelLoad', 'legendExtra']) {
    assert.equal(typeof overview[f], 'function');
  }
  assert.doesNotThrow(() => overview.redrawMap()); // före init: gör ingenting
  assert.doesNotThrow(() => overview.render()); // före init: gör ingenting
  for (const f of ['init', 'enterVehicle', 'enterSound', 'enterStyle', 'enterAdv', 'renderThemeSettings']) {
    assert.equal(typeof prefs[f], 'function');
    if (f !== 'init') assert.doesNotThrow(() => prefs[f]()); // före init: gör ingenting
  }
  for (const f of ['init', 'enter', 'renderCard', 'renderLive']) {
    assert.equal(typeof obdScreen[f], 'function');
    if (f !== 'init') assert.doesNotThrow(() => obdScreen[f]()); // före init: gör ingenting
  }
});

test('obd.protocolName: kända och okända protokoll', () => {
  assert.equal(obdScreen.protocolName('A6'), 'CAN 11 bit, 500 kbit/s');
  assert.equal(obdScreen.protocolName(null), '–');
  assert.equal(obdScreen.protocolName('Z'), 'Z');
});

test('obd.renderCard: ingen dosa sparad, sedan en sparad dosa (fejkad $)', () => {
  const el = new Proxy({}, { get: (o, k) => (o[k] ||= { textContent: '', innerHTML: '', hidden: false, checked: false, className: '', classList: { toggle() {} }, style: {}, addEventListener() {} }) });
  const store = { obd: null };
  let rows = 0;
  obdScreen.init({
    $: id => el[id], esc: s => String(s), store,
    obdLink: { state: 'off', session: null, device: null, error: null },
    obd: { last: null, step: null },
    pickAndConnectObd() {}, renderObdRow: () => rows++,
  });
  obdScreen.enter();
  assert.equal(el['obd-title'].textContent, 'Ingen dosa ansluten');
  assert.equal(el['obd-connect'].textContent, 'Anslut OBD-dosa');
  assert.equal(el['obd-forget'].hidden, true);
  assert.equal(el['obd-live'].hidden, true);
  assert.equal(rows, 1);
  store.obd = { name: 'Vgate', auto: true };
  obdScreen.renderCard();
  assert.equal(el['obd-title'].textContent, 'Vgate · inte ansluten');
  assert.equal(el['obd-connect'].textContent, 'Anslut');
  assert.equal(el['obd-auto'].checked, true);
  assert.equal(el['obd-forget'].hidden, false);
  assert.equal(rows, 2);
});

test('overview.legendExtra: lägsta kurvfart och spann för gränser', () => {
  assert.equal(overview.legendExtra('curve', { curves: [{ v: 10 }, { v: 20 }] }), ' (lägst 36 km/h)');
  assert.equal(overview.legendExtra('limit', { limits: [null, 50, 70] }), ' (50–70 km/h)');
  assert.equal(overview.legendExtra('limit', { limits: [null] }), '');
  assert.equal(overview.legendExtra('stop', {}), '');
});

test('overview.render: simulering utan fartmål (fejkad $)', () => {
  const el = new Proxy({}, { get: (o, k) => (o[k] ||= { textContent: '', innerHTML: '', hidden: false, disabled: true, addEventListener() {} }) });
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  let bg = 0;
  try {
    const plan = { dest: { name: 'Sim' }, route: { length: 2500 }, targets: [], limits: [], warnings: ['Obs'], sim: { speed: 4 } };
    overview.init({ $: id => el[id], esc: s => String(s), store: { favorites: [] }, toast() {}, getPlan: () => plan,
      renderBackgroundStatus: () => bg++ });
    overview.render();
  } finally { globalThis.requestAnimationFrame = raf; }
  assert.equal(el['ov-start'].textContent, 'Starta simulering (4×)');
  assert.equal(el['ov-start'].disabled, false);
  assert.equal(el['ov-fav'].hidden, true);
  assert.equal(el['ov-title'].textContent, 'Sim');
  assert.match(el['ov-summary'].innerHTML, /<b>0<\/b> fartmål/);
  assert.equal(el['ov-warn'].innerHTML, 'Obs');
  assert.equal(bg, 1);
});

test('drive/edit.js (pennläget) går att importera utan DOM och gör ingenting före init', () => {
  for (const f of ['init', 'setEditing', 'renderEditUi', 'updateDriveLocks', 'resetDriveLocks', 'setFocus', 'renderThumb']) {
    assert.equal(typeof editUi[f], 'function');
  }
  assert.doesNotThrow(() => editUi.renderEditUi());
  assert.doesNotThrow(() => editUi.resetDriveLocks());
  assert.doesNotThrow(() => editUi.updateDriveLocks(0));
  assert.doesNotThrow(() => editUi.setEditing(false));
  assert.doesNotThrow(() => editUi.setFocus(false));
  assert.doesNotThrow(() => editUi.renderThumb(null, {}));
});

test('nav.js går att importera utan DOM', () => {
  for (const f of ['show', 'back', 'resetTo', 'init', 'depth']) assert.equal(typeof nav[f], 'function');
  assert.equal(nav.depth(), 0);
});

test('settings: privacySummary och shareLink', () => {
  assert.equal(settings.privacySummary({ askShare: true, anonId: null }), 'Fråga efter körningen: på · ID –');
  assert.equal(settings.privacySummary({ askShare: false, anonId: 'x1' }), 'Fråga efter körningen: av · ID x1');
  assert.equal(settings.shareLink('https://a.se/app/?demo=drive&x=1#key=k'), 'https://a.se/app/');
});

test('settings.enter fyller i integritets- och OBD-raden (fejkad $)', () => {
  const el = new Proxy({}, { get: (o, k) => (o[k] ||= { textContent: '', hidden: false, addEventListener() {} }) });
  const store = { askShare: false, anonId: 'id9', settings: { ...DEFAULT_SETTINGS }, obd: null };
  let installed = 0, themed = 0;
  settings.init({
    $: id => el[id], store, toast() {}, show() {}, obdLink: { state: 'off', device: null },
    renderInstall: () => installed++, renderThemeSettings: () => themed++,
    profile: () => ({ vehicle: { kind: 'bil' }, view: {} }), describeView: () => 'vy', VEHICLE_NAMES: { bil: 'Bil' },
  });
  settings.enter();
  assert.equal(el['set-priv-text'].textContent, 'Fråga efter körningen: av · ID id9');
  assert.equal(typeof el['set-obd-text'].textContent, 'string');
  assert.equal(el['set-view-text'].textContent, 'vy');
  assert.equal(el['set-share-link'].hidden, true);
  assert.deepEqual([installed, themed], [1, 1]);
});

test('summary.show: fri körning utan rutt (fejkad $)', () => {
  const el = new Proxy({}, { get: (o, k) => (o[k] ||= { textContent: '', innerHTML: '', hidden: false, addEventListener() {} }) });
  const shown = [];
  summary.init({
    $: id => el[id], esc: s => String(s), store: { askShare: true }, toast() {},
    logStore: { list: () => [], load: () => null },
    drive: { signalLog: [], coastUsed: 0, log: null, lastObs: null },
    getPlan: () => ({ free: true }), obdSummary: () => ({}), sendToDeveloper: async () => false,
    show: id => shown.push(id), resetTo() {}, planRoute() {},
  });
  summary.show({ distance: 1200, startT: 0, endT: 600, signals: 0 }, false, null);
  assert.equal(el['sum-title'].textContent, 'Körning utan rutt');
  assert.match(el['sum-stats'].innerHTML, /10 min/);
  assert.equal(el['sum-share'].hidden, true);
  assert.equal(el['sum-map'].hidden, true);
  assert.equal(el['sum-back'].hidden, true);
  assert.deepEqual(shown, ['summary']);
  assert.doesNotThrow(() => summary.redrawMap()); // ingen karta: gör ingenting
});

test('logMeta: avstånd, rådata och skickad', () => {
  const e = { kind: 'drive', distanceM: 12300, samples: 5, events: 2, raw: { gps: 10, motion: 20, api: 3 } };
  assert.equal(logs.logMeta(e, { when: '2026-12-19 10:00', sent: '' }),
    `2026-12-19 10:00 · ${fmtDist(12300)} · 5 mätpunkter · 2 händelser · rådata: 10 GPS, 20 sensorvärden, 3 API-svar`);
  // Kalibrering: inget avstånd, rådata utan API-svar, skickad.
  const c = { kind: 'calibration', distanceM: 500, samples: 1, events: 0, raw: { gps: 4, motion: 6 } };
  assert.equal(logs.logMeta(c, { when: 'W', sent: 'i går' }),
    'W · 1 mätpunkter · 0 händelser · rådata: 4 GPS, 6 sensorvärden · skickad i går');
  // distanceM 0 och ingen rådata.
  assert.equal(logs.logMeta({ kind: 'drive', distanceM: 0, samples: 3, events: 1 }, { when: 'W', sent: '' }),
    'W · 3 mätpunkter · 1 händelser');
});

test('privacy.enter fyller i val och ID från store (fejkad $)', () => {
  const on = { addEventListener() {} };
  const el = { 'pv-ask': { checked: false, ...on }, 'pv-id': { textContent: '' }, 'pv-newid': on, 'pv-export': on, 'pv-delete': on };
  const store = { askShare: true, anonId: null };
  privacy.init({ $: id => el[id], store, toast() {}, downloadLog() {} });
  privacy.enter();
  assert.equal(el['pv-ask'].checked, true);
  assert.equal(el['pv-id'].textContent, '–');
  store.anonId = 'abc123';
  privacy.enter();
  assert.equal(el['pv-id'].textContent, 'abc123');
});

test('app.js anropar inga modulfunktioner som saknas i importlistan', async () => {
  // Skydd under UI-33 (skärmar flyttas ut): en import som kortas ned får inte
  // lämna kvar anrop i app.js som ger ReferenceError först vid klick.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const imported = new Set();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) imported.add(name);
    }
  }
  const declared = new Set([...src.matchAll(/(?:function\s*\*?\s*|(?:const|let|var)\s+)([A-Za-z_$][\w$]*)/g)].map(m => m[1]));
  const missing = [];
  for (const mod of ['upload.js', 'anonid.js', 'format.js', 'screens/logs.js', 'screens/privacy.js',
    'screens/settings.js', 'screens/home.js', 'screens/summary.js', 'screens/overview.js', 'screens/obd.js', 'drive/edit.js', 'ui/nav.js', 'settingsummary.js', 'wipe.js', 'router.js']) {
    const msrc = fs.readFileSync(new URL(`../js/${mod}`, import.meta.url), 'utf8');
    for (const [, name] of msrc.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let)\s+([A-Za-z_$][\w$]*)/g)) {
      if (imported.has(name) || declared.has(name)) continue;
      if (new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}\\s*\\(`).test(src)) missing.push(`${mod}:${name}`);
    }
  }
  assert.deepEqual(missing, []);
});
