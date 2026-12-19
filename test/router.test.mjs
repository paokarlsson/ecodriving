import { test } from 'node:test';
import assert from 'node:assert/strict';
import { popAction, newGen } from '../js/router.js';

const ctx = { gen: 'g1', depth: 2, guarded: false };

test('popAction: främmande eller inaktuell post backas förbi', () => {
  assert.deepEqual(popAction(null, ctx), { type: 'skip' });
  assert.deepEqual(popAction({ foo: 1 }, ctx), { type: 'skip' });
  assert.deepEqual(popAction({ app: 1, gen: 'g0', depth: 1 }, ctx), { type: 'skip' });
});

test('popAction: bakåt, samma och framåt', () => {
  assert.deepEqual(popAction({ app: 1, gen: 'g1', depth: 1 }, ctx), { type: 'pop', to: 1 });
  assert.deepEqual(popAction({ app: 1, gen: 'g1', depth: 0 }, ctx), { type: 'pop', to: 0 });
  assert.deepEqual(popAction({ app: 1, gen: 'g1', depth: 2 }, ctx), { type: 'none' });
  assert.deepEqual(popAction({ app: 1, gen: 'g1', depth: 3 }, ctx), { type: 'skip' });
});

test('popAction: körvyn/förhandsvisningen stoppar bakåt', () => {
  assert.deepEqual(popAction({ app: 1, gen: 'g1', depth: 1 }, { ...ctx, guarded: true }), { type: 'guard' });
});

test('newGen: olika varje gång', () => {
  assert.notEqual(newGen(), newGen());
});
