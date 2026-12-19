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
import * as customize from '../js/screens/customize.js';
import * as preview from '../js/drive/preview.js';
import * as render from '../js/drive/render.js';
import { DEFAULT_PROFILES, normalizeProfile } from '../js/profiles.js';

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
  for (const f of ['init', 'enter', 'leave', 'planRoute', 'render', 'redrawMap', 'cancelLoad', 'legendExtra',
    'summaryStats', 'limitDrops']) {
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

/** Kör fn med en fejkad navigator (med eller utan Web Bluetooth). */
function withNavigator(nav, fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  try { fn(); } finally {
    if (had) Object.defineProperty(globalThis, 'navigator', had); else delete globalThis.navigator;
  }
}

const fakeEls = () => new Proxy({}, { get: (o, k) => (o[k] ||= { textContent: '', innerHTML: '', hidden: false, checked: false, className: '', classList: { toggle() {}, add() {}, remove() {} }, style: {}, addEventListener() {} }) });

test('obd.renderCard: ingen dosa sparad, sedan en sparad dosa (fejkad $)', () => withNavigator({ bluetooth: {} }, () => {
  const el = fakeEls();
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
}));

test('obd.renderCard utan Web Bluetooth: bara Kräver Chrome på Android (UI-32)', () => withNavigator({}, () => {
  const el = fakeEls();
  const store = { obd: null };
  obdScreen.init({
    $: id => el[id], esc: s => String(s), store,
    obdLink: { state: 'off', session: null, device: null, error: null },
    obd: { last: null, step: null },
    pickAndConnectObd() {}, renderObdRow() {},
  });
  obdScreen.renderCard();
  assert.equal(el['obd-title'].textContent, 'Kräver Chrome på Android');
  for (const id of ['obd-steps', 'obd-connect', 'obd-hint', 'obd-live', 'obd-forget']) assert.equal(el[id].hidden, true, id);
  store.obd = { name: 'Vgate' };
  obdScreen.renderCard();
  assert.equal(el['obd-forget'].hidden, false); // en sparad dosa går ändå att glömma
  assert.equal(el['obd-connect'].hidden, true);
}));

test('obd.obdCardMode (UI-32)', () => {
  const m = obdScreen.obdCardMode;
  assert.equal(m({ ble: false, saved: null, state: 'idle' }), 'unsupported');
  assert.equal(m({ ble: false, saved: { id: 'x' }, state: 'connected' }), 'unsupported');
  assert.equal(m({ ble: true, saved: { id: 'x' }, state: 'connected' }), 'on');
  assert.equal(m({ ble: true, saved: null, state: 'connecting' }), 'busy');
  assert.equal(m({ ble: true, saved: null, state: 'testing' }), 'busy');
  assert.equal(m({ ble: true, saved: { id: 'x' }, state: 'off' }), 'saved');
  assert.equal(m({ ble: true, saved: null, state: 'off' }), 'new');
});

test('overview.legendExtra: lägsta kurvfart och faktiska sänkningar (UI-26)', () => {
  assert.equal(overview.legendExtra('curve', { curves: [{ v: 10 }, { v: 20 }] }), ' (lägst 36 km/h)');
  assert.equal(overview.legendExtra('limit', { limits: [null, 50, 70] }), '');
  assert.equal(overview.legendExtra('limit', { limits: [80, 80, 50, null, 70, 30, 80, 50] }), ' (80→50, 70→30)');
  assert.equal(overview.legendExtra('limit', { limits: [90, 80, 70, 60, 50] }), ' (90→80, 80→70, 70→60 …)');
  assert.equal(overview.legendExtra('limit', { limits: [null] }), '');
  assert.equal(overview.legendExtra('stop', {}), '');
});

test('overview.limitDrops: unika sänkningar i ruttordning, null bryter (UI-26)', () => {
  assert.deepEqual(overview.limitDrops([]), []);
  assert.deepEqual(overview.limitDrops(), []);
  assert.deepEqual(overview.limitDrops([80, 50, 80, 50]), ['80→50']);
  assert.deepEqual(overview.limitDrops([80, null, 50]), []);
  assert.deepEqual(overview.limitDrops([50, 70, 70]), []);
});

test('overview.summaryStats: sträcka, tid och ställen att rulla (UI-26)', () => {
  assert.deepEqual(overview.summaryStats({ length: 9500, duration: 600, stops: 4 }), [
    { value: '9,5', unit: 'km' }, { value: '10', unit: 'min' }, { value: '4', unit: 'ställen att rulla' }]);
  assert.equal(overview.summaryStats({ length: 9500, duration: 600, stops: 1 })[2].unit, 'ställe att rulla');
  assert.equal(overview.summaryStats({ length: 800, stops: 0 }).length, 2);
  assert.deepEqual(overview.summaryStats({ length: 800 }), [{ value: '800', unit: 'm' }]);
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
  assert.match(el['ov-summary'].innerHTML, /<b>0<\/b><span>ställen att rulla<\/span>/);
  assert.doesNotMatch(el['ov-summary'].innerHTML, /fartmål|med gräns/);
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

test('drive/render.js går att importera utan DOM och gör ingenting före init', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  for (const f of ['init', 'renderDrive', 'sizeInstr', 'renderGMeter', 'drawGField', 'setRing', 'setBrakeBadge',
    'resetSpeedGraph', 'recordSpeed', 'speedGraphData']) {
    assert.equal(typeof render[f], 'function');
  }
  for (const f of ['renderDrive', 'sizeInstr', 'renderGMeter', 'resetSpeedGraph']) {
    assert.doesNotThrow(() => render[f]({ mode: 'approach' }));
  }
  assert.doesNotThrow(() => render.drawGField(null));
  assert.doesNotThrow(() => render.recordSpeed({ mode: 'approach', s: 0, v: 1 }, { speed: 1 }));
  assert.equal(render.speedGraphData({ mode: 'approach' }), null);
});

test('recordSpeed/resetSpeedGraph: fartens historik med fejkad ctx', () => {
  const driveSession = {}, driveUi = {};
  render.init({ $: () => ({}), driveSession, driveUi, drivePlan: () => null });
  render.resetSpeedGraph();
  assert.deepEqual(driveSession.speedHist, []);
  render.recordSpeed({ mode: 'approach', s: 100, v: 10 }, { speed: 12 });
  assert.deepEqual(driveSession.speedHist, [[100, 12]]);
  render.recordSpeed({ mode: 'paused', s: 110 }, { speed: 12 });
  assert.equal(driveSession.speedHist.length, 1);
  render.recordSpeed({ mode: 'approach', s: 100.2, v: 13 }, {});
  assert.deepEqual(driveSession.speedHist, [[100, 13]]);   // samma punkt: farten skrivs över
  render.recordSpeed({ mode: 'approach', s: 50 }, { speed: 5 });
  assert.deepEqual(driveSession.speedHist, [[50, 5]]);      // hopp bakåt mer än 30 m
  assert.equal(render.speedGraphData({ mode: 'paused' }), null);
});

test('nav.js går att importera utan DOM', () => {
  for (const f of ['show', 'back', 'resetTo', 'init', 'depth', 'hooks']) assert.equal(typeof nav[f], 'function');
  assert.equal(nav.depth(), 0);
});

test('nav.hooks: enter-funktion eller { enter, leave } (ren)', () => {
  const f = () => {}, g = () => {};
  assert.deepEqual(nav.hooks(f), { enter: f, leave: null });
  assert.deepEqual(nav.hooks({ enter: f, leave: g }), { enter: f, leave: g });
  assert.deepEqual(nav.hooks(undefined), { enter: null, leave: null });
  assert.deepEqual(nav.hooks({ enter: f }), { enter: f, leave: null });
});

test('nav: leave anropas vid byte och vid bakåt (fejkad DOM och historik)', () => {
  const sections = ['a', 'b', 'c'].map(id => ({ id, hidden: true, addEventListener() {} }));
  const listeners = {};
  let hstate = null, backs = 0;
  globalThis.document = { querySelectorAll: () => sections };
  globalThis.window = { scrollTo() {}, addEventListener: (t, f) => { listeners[t] = f; } };
  globalThis.history = {
    get state() { return hstate; },
    replaceState: s => { hstate = s; }, pushState: s => { hstate = s; }, back: () => { backs++; },
  };
  try {
    const log = [];
    const mk = id => ({ enter: () => log.push('enter:' + id), leave: next => log.push(`leave:${id}>${next}`) });
    nav.init({ screens: { a: mk('a'), b: mk('b'), c: () => log.push('enter:c') }, beforeRender: id => log.push('before:' + id), guarded: () => false, onGuard() {} });
    nav.resetTo('a');
    const gen = hstate.gen;
    nav.show('b');
    assert.deepEqual(log, ['before:a', 'enter:a', 'leave:a>b', 'before:b', 'enter:b']);
    assert.equal(sections.find(s => !s.hidden).id, 'b');
    // Samma skärm igen: enter men ingen leave
    log.length = 0;
    nav.show('b');
    assert.deepEqual(log, ['before:b', 'enter:b']);
    assert.equal(nav.depth(), 2);
    // Bakåtgesten: popstate till djup 0 med samma gen
    log.length = 0;
    listeners.popstate({ state: { app: 1, gen, depth: 0 } });
    assert.deepEqual(log, ['leave:b>a', 'before:a', 'enter:a']);
    assert.equal(nav.depth(), 1);
    // Enter-funktion utan leave (c), sedan back() när historiken har en annan gen: popTo
    nav.show('c');
    log.length = 0;
    hstate = { app: 1, gen: 'annan', depth: 1 };
    nav.back();
    assert.equal(backs, 0);
    assert.deepEqual(log, ['before:a', 'enter:a']);
    nav.show('b');
    log.length = 0;
    hstate = { app: 1, gen: 'annan', depth: 1 };
    nav.back();
    assert.deepEqual(log, ['leave:b>a', 'before:a', 'enter:a']);
    // back() med samma gen går via history.back (popstate gör bytet)
    nav.show('b');
    nav.back();
    assert.equal(backs, 1);
    // resetTo: leave på skärmen som lämnas
    log.length = 0;
    nav.resetTo('c');
    assert.deepEqual(log, ['leave:b>c', 'before:c', 'enter:c']);
  } finally {
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.history;
  }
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
    driveSession: { signalLog: [], coastUsed: 0, log: null, lastObs: null },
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

test('logMeta: datum, sträcka, signaler och skickad (UI-36)', () => {
  const e = { kind: 'drive', distanceM: 9300, samples: 5, events: 2, signals: 5, followed: 4, raw: { gps: 10, motion: 20, api: 3 } };
  assert.equal(logs.logMeta(e, { when: '19 dec. 10:00', sent: '' }),
    `19 dec. 10:00 · ${fmtDist(9300)} · 80 % av signalerna följda`);
  // Kalibrering: bara datum, skickad.
  const c = { kind: 'calibration', distanceM: 500, samples: 1, events: 0, raw: { gps: 4, motion: 6 } };
  assert.equal(logs.logMeta(c, { when: 'W', sent: 'med GPS' }), 'W · skickad med GPS');
  // distanceM 0, gammal rad utan signals: bara datum.
  assert.equal(logs.logMeta({ kind: 'drive', distanceM: 0, samples: 3, events: 1 }, { when: 'W', sent: '' }), 'W');
  for (const m of [logs.logMeta(e, { when: 'W', sent: '' })]) assert.doesNotMatch(m, /mätpunkter|rådata/);
});

test('privacy.enter: inget skickat döljer ID och knappar (UI-36)', () => {
  const on = { addEventListener() {} };
  const el = { 'pv-ask': { checked: false, ...on }, 'pv-id': { textContent: '' }, 'pv-newid': on, 'pv-export': on, 'pv-delete': on,
    'pv-none': { hidden: true }, 'pv-id-card': { hidden: false }, 'pv-shared-btns': { hidden: false } };
  const store = { askShare: true, anonId: 'abc', shared: null };
  privacy.init({ $: id => el[id], store, toast() {}, downloadLog() {} });
  privacy.enter();
  assert.equal(el['pv-none'].hidden, false);
  assert.equal(el['pv-id-card'].hidden, true);
  assert.equal(el['pv-shared-btns'].hidden, true);
  store.shared = { ids: [{ anonId: 'abc', key: 'k' }], sent: [] };
  privacy.enter();
  assert.equal(el['pv-none'].hidden, true);
  assert.equal(el['pv-id-card'].hidden, false);
  assert.equal(el['pv-shared-btns'].hidden, false);
});

test('privacy.enter fyller i val och ID från store (fejkad $)', () => {
  const on = { addEventListener() {} };
  const el = { 'pv-ask': { checked: false, ...on }, 'pv-id': { textContent: '' }, 'pv-newid': on, 'pv-export': on, 'pv-delete': on,
    'pv-none': {}, 'pv-id-card': {}, 'pv-shared-btns': {} };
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
    'screens/settings.js', 'screens/home.js', 'screens/summary.js', 'screens/overview.js', 'screens/obd.js', 'drive/edit.js', 'drive/render.js', 'ui/nav.js', 'settingsummary.js', 'wipe.js', 'router.js']) {
    const msrc = fs.readFileSync(new URL(`../js/${mod}`, import.meta.url), 'utf8');
    for (const [, name] of msrc.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let)\s+([A-Za-z_$][\w$]*)/g)) {
      if (imported.has(name) || declared.has(name)) continue;
      if (new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}\\s*\\(`).test(src)) missing.push(`${mod}:${name}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('customize och preview går att importera utan DOM och gör ingenting före init', () => {
  for (const f of ['init', 'enter', 'render', 'syncView']) assert.equal(typeof customize[f], 'function');
  for (const f of ['init', 'show', 'end', 'previewPlan', 'previewView']) assert.equal(typeof preview[f], 'function');
  assert.doesNotThrow(() => customize.enter());
  assert.doesNotThrow(() => customize.render());
  assert.doesNotThrow(() => customize.syncView({}));
  assert.equal(preview.show({}), undefined);
  assert.doesNotThrow(() => preview.end());
});

test('preview.previewView: de fasta lägena (ren)', () => {
  const pl = { route: { length: 3000 }, targets: [{ s: 900 }, { s: 1500 }] };
  const a = preview.previewView(pl, 'approach', 70);
  assert.equal(a.mode, 'approach');
  assert.equal(a.distToNext, 520);
  assert.equal(preview.previewView(pl, 'release', 70).mode, 'coasting');
  assert.equal(preview.previewView(pl, 'paused', 70).paused, 'offroute');
  const f = preview.previewView(pl, 'arrived', 70);
  assert.equal(f.s, 3000);
  assert.equal(f.v, 0);
});

const fakeDom = () => new Proxy({}, { get: (o, k) => (o[k] ||= {
  textContent: '', innerHTML: '', hidden: false, className: '', style: {},
  classList: { toggle() {}, add() {}, remove() {} }, removeAttribute() {}, setAttribute() {}, addEventListener() {},
}) });

test('förhandsvisningen har en egen plan och rör inte den riktiga (UI-22)', () => {
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => {};
  try {
    const real = { dest: { name: 'Göteborg' }, route: { length: 12000 }, targets: [] };
    const before = structuredClone(real);
    const el = fakeDom();
    const driveUi = { view: {} }, driveSession = { engine: null };
    let shown = null, backs = 0;
    const noop = () => {};
    preview.init({
      $: id => el[id], driveSession, driveUi, show: id => { shown = id; }, back: () => { backs++; }, resetTo: noop, navDepth: () => 2,
      resetDriveLocks: noop, applyDriveView: noop, applyTheme: noop, planSettings: () => ({ maxKmh: 70, aLat: 2 }),
      sizeInstr: noop, renderDrive: noop, drawGField: noop, speedGraphData: () => null,
      planFromRoute: route => ({ route, targets: [{ s: 900 }], limits: [], curves: [] }),
    });
    const pp = preview.show({ view: {} });
    assert.equal(driveUi.preview, true);
    assert.equal(driveUi.previewPlan, pp);
    assert.notEqual(pp, real);
    assert.equal(pp.dest.name, 'Testväg (förhandsvisning)');
    assert.equal(shown, 'drive');
    assert.equal(el['d-preview'].hidden, false);
    preview.end();
    assert.equal(driveUi.preview, false);
    assert.equal(driveUi.previewPlan, null);
    assert.equal(el['d-preview'].hidden, true);
    assert.equal(backs, 1);
    assert.deepEqual(real, before);
  } finally {
    globalThis.requestAnimationFrame = raf;
  }
});

test('customize.enter/render/syncView med fejkad $', () => {
  const el = fakeDom();
  let saved = null;
  let prof = normalizeProfile(JSON.parse(JSON.stringify(DEFAULT_PROFILES[0])));
  customize.init({
    $: id => el[id], toast() {}, driveUi: {}, profile: () => prof,
    saveProfile: p => { saved = p; prof = p; }, previewDrive() {}, setEditing() {},
  });
  globalThis.document = { documentElement: { dataset: { theme: 'light' } } }; // renderThumb läser temat
  try { customize.enter(); } finally { delete globalThis.document; }
  assert.match(el['cu-thumb'].innerHTML, /t-main/);
  assert.notEqual(el['cu-vehicle'].textContent, '');
  assert.notEqual(el['cu-parts'].textContent, '');
  const view = { ...prof.view, instr: 'karta' };
  customize.syncView(view);
  assert.equal(saved.view.instr, 'karta');
  assert.notEqual(saved.view, view); // en kopia sparas
});
