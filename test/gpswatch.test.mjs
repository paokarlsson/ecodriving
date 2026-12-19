import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRoute } from '../js/route.js';
import { DEFAULT_MODEL } from '../js/physics.js';
import { DriveEngine, DRIVE, gpsSilence, PAUSE_TEXT } from '../js/drive.js';
import { demoData } from '../js/demo.js';

// UI-02: när GPS:en tystnar tonas instruktionen ner (3 s) och körningen pausas (8 s).

test('gpsSilence: gränser för nedtoning och paus', () => {
  assert.equal(DRIVE.gpsStale, 3);
  assert.equal(DRIVE.gpsLost, 8);
  assert.equal(gpsSilence(10, null, 9), 'ok');
  assert.equal(gpsSilence(13, null, 10), 'waiting');
  assert.equal(gpsSilence(12.9, 10, 0), 'ok');
  assert.equal(gpsSilence(13, 10, 0), 'stale');
  assert.equal(gpsSilence(17.9, 10, 0), 'stale');
  assert.equal(gpsSilence(18, 10, 0), 'lost');
});

test('PAUSE_TEXT har text för ingen GPS', () => {
  assert.equal(PAUSE_TEXT.nogps, 'Ingen GPS');
  assert.equal(PAUSE_TEXT.gps, 'Svag GPS');
  assert.equal(PAUSE_TEXT.offroute, 'Utanför rutten');
});

function engine() {
  const r = buildRoute(demoData().coords);
  const eng = new DriveEngine(r, [{ id: 0, s: r.length, v: 0, kind: 'end' }], DEFAULT_MODEL);
  const [lat, lon] = r.proj.toLL(0, 100);
  return { eng, lat, lon };
}

test('DriveEngine.noGps pausar en gång och återupptar på nästa goda position', () => {
  const { eng, lat, lon } = engine();
  let out = eng.update({ t: 0, lat, lon, speed: 15, accuracy: 5 });
  assert.equal(out.view.paused, null);
  out = eng.noGps();
  assert.equal(out.view.mode, 'paused');
  assert.equal(out.view.paused, 'nogps');
  assert.deepEqual(out.events, [{ type: 'pause', reason: 'nogps' }]);
  assert.deepEqual(eng.noGps().events, [], 'inget nytt pausljud');
  out = eng.update({ t: 10, lat, lon, speed: 15, accuracy: 5 });
  assert.ok(out.events.some(e => e.type === 'resume'));
  assert.equal(out.view.paused, null);
});

test('DriveEngine.noGps byter skäl utan ny pausljud när motorn redan är pausad', () => {
  const { eng, lat, lon } = engine();
  eng.update({ t: 0, lat, lon, speed: 15, accuracy: 80 });
  assert.equal(eng.paused, 'gps');
  const out = eng.noGps();
  assert.deepEqual(out.events, []);
  assert.equal(out.view.paused, 'nogps');
});

test('DriveEngine.noGps efter målet ger framme utan händelser', () => {
  const { eng } = engine();
  eng.arrived = true;
  const out = eng.noGps();
  assert.equal(out.view.mode, 'arrived');
  assert.deepEqual(out.events, []);
});

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('pillern ligger dold på egen rad ovanför #d-instr och täcker inget', () => {
  const html = read('index.html');
  const css = read('css/app.css');
  const iNote = html.indexOf('id="d-gpsnote"'), iInstr = html.indexOf('id="d-instr"');
  assert.ok(iNote > 0 && iNote < iInstr, '#d-gpsnote ligger före #d-instr, inte inuti');
  const note = html.slice(html.lastIndexOf('<p', iNote)).match(/^<p[^>]*>/);
  assert.ok(note);
  assert.match(note[0], /\bhidden\b/);
  assert.match(note[0], /role="status"/);
  const rules = re => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => re.test(m[1])).map(m => m[2]);
  assert.ok(rules(/\.gps-stale/).some(b => /opacity/.test(b)), 'nedtoning för .gps-stale');
  const pill = rules(/^\s*\.gps-note\s*$/);
  assert.ok(pill.some(b => /pointer-events:\s*none/.test(b)), '.gps-note släpper igenom svep');
  assert.ok(!pill.some(b => /position:\s*absolute/.test(b)), '.gps-note ligger i flödet, inte ovanpå innehållet');
  assert.ok(rules(/\.gps-lost/).some(b => /opacity/.test(b)), 'gamla avstånd tonas ner även när pausad');
});
