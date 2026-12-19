import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instruction, instrLine, instrSub, blockText, describeTarget, targetKmh, DEFAULT_APPROACH } from '../js/drive/instruction.js';
import { PAUSE_TEXT } from '../js/drive.js';
import { driveState } from '../js/drivestate.js';
import { kindLabel } from '../js/osm.js';

const curve = { kind: 'curve', v: 25 / 3.6, s: 1000 };
const limit = { kind: 'limit', v: 50 / 3.6, s: 1000 };
const signal = { kind: 'traffic_signals', v: 0, s: 1000 };

test('describeTarget och targetKmh: fart bara för mål som har en', () => {
  assert.equal(describeTarget(limit), describeTarget(limit, true));
  assert.match(describeTarget(limit), / · 50 km\/h$/);
  assert.equal(describeTarget(limit).charAt(0), describeTarget(limit).charAt(0).toUpperCase());
  for (const kind of ['stop', 'end', 'traffic_signals']) {
    const lab = kindLabel(kind);
    assert.equal(describeTarget({ kind, v: 0 }), lab.charAt(0).toUpperCase() + lab.slice(1));
    assert.equal(describeTarget({ kind, v: 0 }, false), lab);
    assert.equal(targetKmh({ kind, v: 10 }), null);
  }
  assert.equal(describeTarget(null), '');
  assert.equal(targetKmh(limit), 50);
  assert.equal(targetKmh(null), null);
});

test('approach: Släpp om, avstånd, båge och Rullar sedan', () => {
  const view = { mode: 'approach', distToRelease: 400, distToNext: 700, v: 20, target: curve };
  const ins = instruction(view);
  assert.equal(ins.head, 'Släpp om');
  assert.equal(ins.ringHead, 'Släpp om');
  assert.equal(ins.dist, 400);
  assert.equal(DEFAULT_APPROACH, 800);
  assert.equal(ins.progress, 0.5);
  assert.equal(instruction(view, { approachDist: 1600 }).progress, 0.25);
  assert.equal(instruction({ ...view, distToRelease: 5000 }).progress, 1);
  assert.equal(instruction({ ...view, distToRelease: -20 }).progress, 0);
  assert.match(ins.sub, /^Rullar sedan /);
  assert.equal(instruction({ ...view, distToNext: null }).sub, '');
  assert.equal(ins.eyebrow, describeTarget(curve));
  assert.equal(ins.note, describeTarget(curve));
  assert.equal(ins.ringNote, ins.note);
  assert.equal(ins.urgent, false);
  assert.ok(ins.big && ins.label);
});

test('coasting: Släpp nu, sent och Rullar efter fasen', () => {
  const view = { mode: 'coasting', distToTarget: 300, target: curve };
  const rel = instruction(view, { phase: 'release' });
  assert.equal(rel.urgent, true);
  assert.equal(rel.head, 'Släpp nu');
  assert.equal(rel.ringHead, 'Släpp nu');
  assert.equal(rel.head, rel.ringHead);
  const late = instruction(view, { phase: 'late' });
  assert.equal(late.urgent, true);
  assert.equal(late.head, 'Sent – släpp nu');
  assert.equal(late.ringHead, 'Sent – släpp nu');
  for (const phase of [null, 'ack', 'missed']) {
    const r = instruction(view, { phase });
    assert.equal(r.head, 'Rullar');
    assert.equal(r.ringHead, 'Rullar');
    assert.equal(r.urgent, false);
    assert.equal(r.eyebrow, 'Rullar');
  }
  const r = instruction(view);
  assert.equal(r.progress, 1);
  assert.equal(r.dist, 300);
  assert.equal(r.sub, 'kvar till målet');
  assert.equal(r.note, 'Mot ' + describeTarget(curve, false));
  assert.ok(r.big && r.label);
});

test('coasting mot trafikljus: eyebrow säger målet, inte Rullar', () => {
  const r = instruction({ mode: 'coasting', distToTarget: 200, target: signal });
  assert.equal(r.eyebrow, 'Mot ' + describeTarget(signal, false));
  assert.equal(r.head, 'Rullar');
});

test('free: Utan rutt, Fri väg och not om vägen framför', () => {
  const ut = instruction({ mode: 'free' }, { plan: { free: true }, freeText: 'X' });
  assert.equal(ut.head, 'Utan rutt');
  assert.equal(ut.note, 'X');
  assert.equal(ut.sub, 'X');
  const fri = instruction({ mode: 'free' });
  assert.equal(fri.head, 'Fri väg');
  assert.equal(fri.eyebrow, 'Fri väg');
  assert.equal(fri.sub, '');
  const plan = { signals: [300], roadData: { failed: true } };
  const n = instruction({ mode: 'free', s: 100 }, { plan });
  assert.match(n.note, /^Trafikljus om /);
  assert.equal(n.sub, n.note.charAt(0).toUpperCase() + n.note.slice(1));
  const miss = instruction({ mode: 'free', s: 100 }, { plan: { roadData: { failed: true } } });
  assert.equal(miss.sub, 'Bara kurvor kända här');
  const next = instruction({ mode: 'free', s: 0, next: curve, distToNext: 900 }, { plan: {} });
  assert.equal(next.note, `${kindLabel('curve')} om 900 m`);
  assert.equal(next.sub.charAt(0), next.note.charAt(0).toUpperCase());
});

test('paused och arrived', () => {
  const p = instruction({ mode: 'paused', paused: 'nogps' });
  assert.equal(p.head, 'Pausad');
  assert.equal(p.sub, PAUSE_TEXT.nogps);
  assert.equal(p.note, PAUSE_TEXT.nogps);
  assert.equal(instruction({ mode: 'paused', paused: 'okänd' }).sub, PAUSE_TEXT.offroute);
  const a = instruction({ mode: 'arrived' });
  assert.equal(a.head, 'Framme');
  assert.equal(a.progress, 1);
});

test('okänt läge: tom rubrik och läget som det kom', () => {
  const r = instruction({ mode: 'konstigt' });
  assert.equal(r.mode, 'konstigt');
  assert.equal(r.head, '');
  assert.equal(r.brake, null);
});

test('bromsbrickan: view.brake först, annars backe; bara i approach och coasting', () => {
  const b = { reason: 'sent' };
  assert.equal(instruction({ mode: 'approach', distToRelease: 100, brake: b, brakeNeeded: true }).brake, b);
  assert.deepEqual(instruction({ mode: 'coasting', distToTarget: 100, brakeNeeded: true }).brake, { reason: 'backe' });
  assert.equal(instruction({ mode: 'coasting', distToTarget: 100 }).brake, null);
  assert.equal(instruction({ mode: 'free', brake: b, brakeNeeded: true }).brake, null);
});

test('driveState tar läget från instruction()', () => {
  assert.equal(driveState(instruction({ mode: 'approach', distToRelease: 100, target: curve })), 'snart');
  assert.equal(driveState(instruction({ mode: 'coasting', distToTarget: 100, target: curve }, { phase: 'release' })), 'slapp');
  assert.equal(driveState(instruction({ mode: 'coasting', distToTarget: 100, target: curve })), 'rulla');
  assert.equal(driveState(instruction({ mode: 'paused', paused: 'gps' })), 'paus');
  assert.equal(driveState(instruction({ mode: 'arrived' })), 'framme');
  assert.equal(driveState(instruction({ mode: 'free' })), 'fri');
});

test('instrLine (UI-23): samma rad som ringen i alla lägen, aldrig Gasa', () => {
  const app = instruction({ mode: 'approach', distToRelease: 160, v: 20, distToNext: 400, target: curve });
  const line = instrLine(app);
  assert.ok(line.startsWith('Släpp om '), line);
  assert.ok(line.endsWith(app.big), line);
  assert.equal(instrLine(instruction({ mode: 'approach', distToRelease: 160, v: 20, target: curve })), `Släpp om ${app.big}`);
  assert.equal(instrLine({ mode: 'approach', big: null, dist: null }), 'Släpp om');
  const coast = { mode: 'coasting', distToTarget: 110, target: curve };
  assert.equal(instrLine(instruction(coast, { phase: 'release' })), 'Släpp nu');
  assert.equal(instrLine(instruction(coast, { phase: 'late' })), 'Sent – släpp nu');
  assert.match(instrLine(instruction(coast)), /^Rullar · kurva om /);
  assert.equal(instrLine(instruction({ mode: 'coasting', distToTarget: null, target: null })), 'Rullar');
  assert.equal(instrLine(instruction({ mode: 'paused', paused: 'offroute' })), 'Pausad');
  assert.equal(instrLine(instruction({ mode: 'arrived' })), 'Framme');
  assert.equal(instrLine(instruction({ mode: 'free', s: 0 })), 'Fri väg');
  const views = [
    { mode: 'approach', distToRelease: 160, v: 20, target: curve }, { mode: 'approach', distToRelease: 3000, v: 1, target: limit },
    coast, { mode: 'coasting', distToTarget: 50, target: signal }, { mode: 'paused', paused: 'nogps' },
    { mode: 'arrived' }, { mode: 'free', s: 0 },
  ];
  for (const v of views) for (const phase of [null, 'release', 'late', 'ack', 'missed']) {
    const l = instrLine(instruction(v, { phase }));
    assert.ok(!/gasa/i.test(l), `${v.mode}/${phase}: ${l}`);
  }
});

test('instrSub (UI-23/UI-20): underraden i släppvyerna visar också fri väg och utan rutt', () => {
  const fri = instruction({ mode: 'free', s: 0, next: { kind: 'traffic_signals' }, distToNext: 300 });
  assert.equal(instrSub(fri), 'Trafikljus om 300 m');
  const utan = instruction({ mode: 'free', s: 0 }, { plan: { free: true }, freeText: 'Gräns 70 · 3 km körda' });
  assert.equal(instrSub(utan), 'Gräns 70 · 3 km körda');
  assert.equal(instrSub(instruction({ mode: 'paused', paused: 'offroute' })), instruction({ mode: 'paused', paused: 'offroute' }).sub);
  const app = instruction({ mode: 'approach', distToRelease: 160, v: 20, target: curve });
  assert.equal(instrSub(app), app.note);
  assert.equal(instrSub(instruction({ mode: 'arrived' })), '');
  assert.doesNotMatch(instrSub(fri) + instrSub(app), /gasa/i);
});

test('UI-48: blockets texter (ingen upprepad rubrik vid SLÄPP, etikett vid raden)', () => {
  const a = blockText(instruction({ mode: 'approach', distToRelease: 400, distToNext: 700, v: 20, target: curve }));
  assert.equal(a.head, 'Släpp om');
  assert.equal(a.bar, 'till släpp');
  const view = { mode: 'coasting', distToTarget: 110, target: curve };
  const rel = blockText(instruction(view, { phase: 'release' }));
  assert.equal(rel.head, '');
  assert.equal(rel.bar, '');
  const late = blockText(instruction(view, { phase: 'late' }));
  assert.equal(late.head, '');
  assert.equal(late.bar, 'sent – släpp nu');
  const ci = instruction(view);
  const c = blockText(ci);
  assert.notEqual(c.head, ci.eyebrow);   // ingen upprepad "Rullar"
  assert.equal(c.head, '');
  assert.equal(c.sub, '');
  assert.equal(c.bar, 'kurva om 110 m');
  assert.equal(blockText(instruction({ mode: 'paused', paused: 'nogps' })).bar, '');
  assert.equal(blockText(instruction({ mode: 'arrived' })).bar, '');
  // Kompakt block visar ingen etikett under raden: den står som rubrik i stället
  const cc = blockText(ci, { compact: true });
  assert.equal(cc.head, 'Kurva om 110 m');
  assert.equal(cc.bar, '');
  assert.equal(blockText(instruction(view, { phase: 'late' }), { compact: true }).head, 'Sent – släpp nu');
  assert.equal(blockText(instruction(view, { phase: 'release' }), { compact: true }).head, '');
  assert.equal(blockText(instruction({ mode: 'approach', distToRelease: 400, distToNext: 700, v: 20, target: curve }), { compact: true }).head, 'Släpp om');
});
