import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { showTryCard, shortestSimRoute } from '../js/home.js';

test('showTryCard: bara på en helt tom hemskärm', () => {
  assert.equal(showTryCard({ favorites: [], recents: [], drivenOnce: false }), true);
  assert.equal(showTryCard({ favorites: [{ name: 'Jobbet' }] }), false);
  assert.equal(showTryCard({ recents: [{ name: 'Affären' }] }), false);
  assert.equal(showTryCard({ drivenOnce: true }), false);
  assert.equal(showTryCard(), true);
});

test('shortestSimRoute: lägst km, vid lika avgör min', () => {
  assert.equal(shortestSimRoute([{ id: 'a', km: 5, min: 8 }, { id: 'b', km: 2.7, min: 6 }, { id: 'c', km: 9, min: 12 }]).id, 'b');
  assert.equal(shortestSimRoute([{ id: 'a', km: 3, min: 8 }, { id: 'b', km: 3, min: 5 }]).id, 'b');
});

test('shortestSimRoute: tomt och ogiltigt', () => {
  assert.equal(shortestSimRoute([]), null);
  assert.equal(shortestSimRoute(null), null);
  assert.equal(shortestSimRoute([{ id: 'x' }, null]), null);
  assert.equal(shortestSimRoute([{ id: 'x' }, { id: 'y', km: 4, min: 7 }]).id, 'y');
});

test('shortestSimRoute: de riktiga testvägarna ger Stortorget → sjukhuset', () => {
  const index = JSON.parse(readFileSync(new URL('../data/rutter/ostersund/index.json', import.meta.url), 'utf8'));
  assert.equal(shortestSimRoute(index).id, 'stortorget-sjukhuset');
});
