// B-03: repliker som läses upp (js/speechlog.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addSpoken, spokenFromEvents, fmtSpokenAt, spokenRows, spokenAt, flushPendingSpoken } from '../js/speechlog.js';
import { DriveLog } from '../js/logbook.js';

test('addSpoken lägger till {t, text} och trimmar', () => {
  const l = [];
  addSpoken(l, '  Framme ', 12.5);
  assert.deepEqual(l, [{ t: 12.5, text: 'Framme' }]);
});

test('addSpoken ignorerar tom, null och blank text', () => {
  const l = [];
  addSpoken(l, '', 1); addSpoken(l, null, 2); addSpoken(l, '   ', 3); addSpoken(l, undefined, 4);
  assert.deepEqual(l, []);
  assert.equal(addSpoken(null, 'x', 1), null);
});

test('addSpoken: samma text inom 2 s räknas som en, efter 5 s läggs den till', () => {
  const l = [];
  addSpoken(l, 'Ny rutt', 10); addSpoken(l, 'Ny rutt', 11);
  assert.equal(l.length, 1);
  addSpoken(l, 'Ny rutt', 15);
  assert.equal(l.length, 2);
});

test('addSpoken kapar listan till max', () => {
  const l = [];
  for (let i = 0; i < 5; i++) addSpoken(l, `r${i}`, i * 10, 3);
  assert.deepEqual(l.map(x => x.text), ['r2', 'r3', 'r4']);
});

test('addSpoken: negativ t blir 0', () => {
  assert.deepEqual(addSpoken([], 'Kör försiktigt', -3), [{ t: 0, text: 'Kör försiktigt' }]);
});

test('spokenFromEvents plockar bara say med text och tål undefined', () => {
  const ev = [
    { t: 1, type: 'release', s: 100 },
    { t: 2, type: 'say', text: 'Släpp gasen' },
    { t: 3, type: 'pause', reason: 'gps' },
    { t: 4, type: 'say' },
    { type: 'say', text: 'Framme' },
  ];
  assert.deepEqual(spokenFromEvents(ev), [{ t: 2, text: 'Släpp gasen' }, { t: 0, text: 'Framme' }]);
  assert.deepEqual(spokenFromEvents(undefined), []);
});

test('fmtSpokenAt', () => {
  assert.equal(fmtSpokenAt(0), '0:00');
  assert.equal(fmtSpokenAt(65), '1:05');
  assert.equal(fmtSpokenAt(3725), '1:02:05');
  assert.equal(fmtSpokenAt(null), '0:00');
});

test('spokenRows sorterar efter t och formaterar at', () => {
  assert.deepEqual(spokenRows([{ t: 70, text: 'b' }, { t: 3, text: 'a' }]), [{ at: '0:03', text: 'a' }, { at: '1:10', text: 'b' }]);
  assert.deepEqual(spokenRows(null), []);
});

test('DriveLog.event behåller say-händelsens text oförändrad', () => {
  const log = new DriveLog({ kind: 'drive' }, 1_700_000_000_000);
  log.event(1_700_000_000.123, 'say', { text: 'Släpp gasen, kurva 25' });
  const e = log.events.find(x => x.type === 'say');
  assert.equal(e.text, 'Släpp gasen, kurva 25');
  assert.deepEqual(spokenFromEvents(log.events).map(x => x.text), ['Släpp gasen, kurva 25']);
});

test('spokenAt: observationstid sedan första positionen, 0 före den', () => {
  assert.equal(spokenAt(null, 1000), 0);
  assert.equal(spokenAt(1000, null), 0);
  assert.equal(spokenAt(1000, 1009), 9);
  assert.equal(spokenAt(1000, 999), 0);
});

test('startrepliken före första positionen: loggens första rad och replik får t=0', () => {
  const log = new DriveLog({ kind: 'drive' });
  const pending = ['Kör försiktigt. Bromsen används alltid vid behov.'];
  // Första positionen (t.ex. andra körningen i samma session: inget gammalt lastObs styr t0)
  const t = 5000;
  flushPendingSpoken(log, pending, t);
  log.sample(t, { s: 0, lat: 59, lon: 18, kmh: 0, acc: 5 });
  log.event(t + 12, 'say', { text: 'Släpp gasen' });
  assert.equal(pending.length, 0);
  assert.equal(log.t0, t);
  assert.equal(log.rows[0][0], 0);
  assert.deepEqual(spokenFromEvents(log.events).map(x => x.t), [0, 12]);
});
