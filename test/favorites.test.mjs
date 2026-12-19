// UI-44: ren logik för favoriter och senaste (js/favorites.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { favTitle, favIcon, samePlace, isFavorite, addFavorite, removePlace, restoreAt, renameFavorite, distanceText } from '../js/favorites.js';

const A = { name: 'Stortorget 1, Malmö', lat: 55.6050, lon: 13.0020 };
const B = { name: 'Drottninggatan 12, 111 51 Stockholm', lat: 59.3326, lon: 18.0649 };
const C = { name: 'Gamla torget', lat: 59.8586, lon: 17.6389 };

test('favTitle: label, adressens första del, och utan komma', () => {
  assert.deepEqual(favTitle({ ...A, label: ' Hem ' }), { title: 'Hem', sub: 'Stortorget 1, Malmö' });
  assert.deepEqual(favTitle(A), { title: 'Stortorget 1', sub: 'Malmö' });
  assert.deepEqual(favTitle(B), { title: 'Drottninggatan 12', sub: '111 51 Stockholm' });
  assert.deepEqual(favTitle(C), { title: 'Gamla torget', sub: null });
  assert.deepEqual(favTitle({ ...C, label: '   ' }), { title: 'Gamla torget', sub: null });
});

test('favIcon: icon, härledd av label, annars stjärna', () => {
  assert.equal(favIcon({ ...A, icon: 'work' }), 'work');
  assert.equal(favIcon({ ...A, label: 'hem' }), 'home');
  assert.equal(favIcon({ ...A, label: 'Jobbet' }), 'work');
  assert.equal(favIcon({ ...A, label: 'Mormor' }), 'star');
  assert.equal(favIcon(A), 'star');
});

test('addFavorite: ingen dubblett på namn eller inom 50 m, listan muteras inte', () => {
  const list = [A];
  const same = addFavorite(list, { name: A.name, lat: 0, lon: 0 });
  assert.equal(same, list);
  const near = addFavorite(list, { name: 'Annat namn', lat: A.lat + 0.0002, lon: A.lon }); // ca 22 m
  assert.equal(near, list);
  const out = addFavorite(list, B, { label: 'Jobb' });
  assert.notEqual(out, list);
  assert.equal(list.length, 1);
  assert.deepEqual(out[1], { name: B.name, lat: B.lat, lon: B.lon, label: 'Jobb' });
  assert.ok(isFavorite(out, B));
  assert.ok(!samePlace({ name: 'x' }, { name: 'y' }));
});

test('removePlace och restoreAt: tillbaka på samma plats, index kläms, ingen dubbel restore', () => {
  const list = [A, B, C];
  const r = removePlace(list, B);
  assert.equal(r.index, 1);
  assert.equal(r.removed, B);
  assert.deepEqual(r.list, [A, C]);
  assert.equal(list.length, 3);
  assert.deepEqual(restoreAt(r.list, r.removed, r.index), [A, B, C]);
  // listan har krympt under tiden: index kläms
  assert.deepEqual(restoreAt([], B, 5), [B]);
  // redan tillbaka: ingen dubblett
  const back = restoreAt(r.list, B, 1);
  assert.equal(restoreAt(back, B, 1), back);
  const none = removePlace(list, { name: 'Finns inte' });
  assert.equal(none.removed, null);
  assert.equal(none.list, list);
});

test('renameFavorite: trim, 24 tecken, tomt namn tar bort label', () => {
  const list = [A, B];
  const out = renameFavorite(list, 0, { label: '  Hem  ', icon: 'home' });
  assert.deepEqual(out[0], { ...A, label: 'Hem', icon: 'home' });
  assert.equal(list[0].label, undefined);
  assert.equal(renameFavorite(list, 1, { label: 'x'.repeat(40), icon: null })[1].label.length, 24);
  const cleared = renameFavorite(out, 0, { label: '  ', icon: null });
  assert.equal('label' in cleared[0], false);
  assert.equal('icon' in cleared[0], false);
  assert.equal(renameFavorite(list, 9, { label: 'a' }), list);
});

test('distanceText: null utan position, under 50 m och med NaN; annars kort text', () => {
  assert.equal(distanceText(A, null), null);
  assert.equal(distanceText(A, { lat: A.lat, lon: A.lon }), null);
  assert.equal(distanceText({ name: 'x', lat: NaN, lon: 1 }, A), null);
  assert.equal(distanceText({ name: 'x' }, A), null);
  assert.equal(distanceText({ name: 'x', lat: A.lat + 0.0216, lon: A.lon }, A), '2,4 km');
});
