import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, push, next, dropScreenScoped, toastBottom, DEFAULT_MS, MAX_QUEUE } from '../js/ui/toastq.js';

const empty = () => ({ cur: null, queue: [] });
const info = m => normalize(m);
const err = m => normalize(m, true);

test('normalize: gamla och nya signaturen', () => {
  const f = () => {};
  const a = normalize('Fel', true, 6000, { label: 'Ångra', onClick: f });
  assert.equal(a.err, true);
  assert.equal(a.sticky, true);
  assert.equal(a.ms, 6000);
  assert.equal(a.action.fn, f);
  assert.equal(a.action.label, 'Ångra');
  const b = normalize('Klart', { action: { label: 'Ångra', fn: f } });
  assert.equal(b.err, false);
  assert.equal(b.sticky, false);
  assert.equal(b.ms, DEFAULT_MS);
  assert.equal(b.action.fn, f);
  assert.equal(normalize('Hej').action, null);
  // Fel som appen själv försöker igen med ligger inte kvar
  const c = normalize('Vägdata gick inte att hämta. Försöker igen.', { err: true, sticky: false, ms: 6000 });
  assert.equal(c.err, true);
  assert.equal(c.sticky, false);
  assert.equal(c.ms, 6000);
  assert.equal(normalize('Hej', false, 1500).ms, 1500);
});

test('push: tomt blir cur, samma text köas inte, annan info köas', () => {
  let s = push(empty(), info('A'));
  assert.equal(s.cur.msg, 'A');
  assert.equal(s.changed, true);
  s = push(s, info('A'));
  assert.equal(s.queue.length, 0);
  assert.equal(s.changed, true);
  s = push(s, info('B'));
  assert.equal(s.cur.msg, 'A');
  assert.deepEqual(s.queue.map(x => x.msg), ['B']);
  assert.equal(s.changed, false);
  s = push(s, info('B'));
  assert.deepEqual(s.queue.map(x => x.msg), ['B']);
});

test('push: kön är högst tre, äldsta info släpps först och fel sist', () => {
  let s = push(empty(), info('cur'));
  for (const it of [err('E1'), info('I1'), info('I2'), info('I3')]) s = push(s, it);
  assert.equal(s.queue.length, MAX_QUEUE);
  assert.deepEqual(s.queue.map(x => x.msg), ['E1', 'I2', 'I3']);
});

test('push: info över ett kvarliggande fel visas direkt och felet kommer tillbaka', () => {
  let s = push(empty(), err('Fel'));
  s = push(s, info('Håll in ✕'));
  assert.equal(s.cur.msg, 'Håll in ✕');
  assert.equal(s.changed, true);
  assert.equal(s.queue[0].msg, 'Fel');
  s = next(s);
  assert.equal(s.cur.msg, 'Fel');
  // fel över fel köas
  s = push(s, err('Fel 2'));
  assert.equal(s.cur.msg, 'Fel');
  assert.deepEqual(s.queue.map(x => x.msg), ['Fel 2']);
});

test('next: tar nästa ur kön, null när kön är tom', () => {
  let s = push(push(empty(), info('A')), info('B'));
  s = next(s);
  assert.equal(s.cur.msg, 'B');
  s = next(s);
  assert.equal(s.cur, null);
  assert.equal(s.changed, true);
});

test('dropScreenScoped: Ångra släpps vid skärmbyte, fel med Försök igen ligger kvar', () => {
  const undo = normalize('Borttagen', false, 6000, { label: 'Ångra', onClick: () => {} });
  const retry = normalize('Kunde inte hämta', { err: true, action: { label: 'Försök igen', fn: () => {} } });
  let s = { cur: undo, queue: [info('B')] };
  s = dropScreenScoped(s);
  assert.equal(s.cur.msg, 'B');
  assert.equal(s.changed, true);
  s = dropScreenScoped({ cur: retry, queue: [undo, info('C')] });
  assert.equal(s.cur, retry);
  assert.equal(s.changed, false);
  assert.deepEqual(s.queue.map(x => x.msg), ['C']);
  assert.equal(dropScreenScoped({ cur: undo, queue: [] }).cur, null);
});

test('toastBottom: ovanför .actions när de syns', () => {
  assert.equal(toastBottom({ viewportH: 800 }), 18);
  assert.equal(toastBottom({ viewportH: 800, actionsTop: 700 }), 108);
  // .actions nedanför skärmen: överst i stället, så att knapparna i innehållet inte täcks
  assert.equal(toastBottom({ viewportH: 390, actionsTop: 420 }), null);
  assert.equal(toastBottom({ viewportH: 800, actionsTop: 900 }), null);
  assert.equal(toastBottom({ viewportH: 800, actionsTop: 50 }), 18);
});
