import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtDist } from '../js/format.js';
import * as logs from '../js/screens/logs.js';
import * as privacy from '../js/screens/privacy.js';

test('skärmmodulerna går att importera utan DOM och exporterar init/enter', () => {
  assert.equal(typeof globalThis.document, 'undefined');
  for (const m of [logs, privacy]) {
    assert.equal(typeof m.init, 'function');
    assert.equal(typeof m.enter, 'function');
  }
  assert.doesNotThrow(() => logs.refresh()); // före init: gör ingenting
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
  for (const mod of ['upload.js', 'anonid.js', 'format.js', 'screens/logs.js', 'screens/privacy.js']) {
    const msrc = fs.readFileSync(new URL(`../js/${mod}`, import.meta.url), 'utf8');
    for (const [, name] of msrc.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let)\s+([A-Za-z_$][\w$]*)/g)) {
      if (imported.has(name) || declared.has(name)) continue;
      if (new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}\\s*\\(`).test(src)) missing.push(`${mod}:${name}`);
    }
  }
  assert.deepEqual(missing, []);
});
