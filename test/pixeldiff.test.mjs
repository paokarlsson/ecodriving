import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pixelDiff, MAX_RATIO, MAX_BLOCK_RATIO } from './ui/pixeldiff.mjs';

const img = (n, v = 100) => new Uint8ClampedArray(n * 4).fill(v);

test('identiska buffertar skiljer inte', () => {
  const r = pixelDiff(img(4), img(4), 2, 2);
  assert.equal(r.ratio, 0);
  assert.equal(r.count, 0);
  assert.equal(r.sizeMismatch, false);
});

test('gränsen 16 är inklusive, 17 avviker', () => {
  const b = img(4); b[0] = 116;
  assert.equal(pixelDiff(img(4), b, 2, 2).count, 0);
  b[0] = 117;
  assert.equal(pixelDiff(img(4), b, 2, 2).count, 1);
});

test('alfa-skillnad räknas', () => {
  const b = img(4); b[3] = 0;
  assert.equal(pixelDiff(img(4), b, 2, 2).count, 1);
});

test('0,5 % är tillåtet, mer är fel', () => {
  const b = img(200); b[0] = 255;
  assert.ok(pixelDiff(img(200), b, 20, 10).ratio <= MAX_RATIO);
  b[4] = 255;
  assert.ok(pixelDiff(img(200), b, 20, 10).ratio > MAX_RATIO);
});

test('olika storlek ger sizeMismatch', () => {
  const r = pixelDiff(img(4), img(6), 2, 2);
  assert.equal(r.sizeMismatch, true);
  assert.equal(r.ratio, 1);
});

test('masken är röd där pixeln avviker och grå annars', () => {
  const b = img(4); b[5] = 0;
  const { mask } = pixelDiff(img(4), b, 2, 2);
  assert.deepEqual([...mask.slice(4, 8)], [255, 0, 0, 255]);
  assert.deepEqual([...mask.slice(0, 4)], [25, 25, 25, 255]);
});

test('funktionen går att skicka som text (inga yttre referenser)', () => {
  const f = (0, eval)('(' + pixelDiff.toString() + ')');
  assert.equal(f(img(1), img(1), 1, 1).ratio, 0);
});

test('en ram på 44x44 (som ✕-knappen) som flyttas 30 px fäller rutkriteriet men inte totalen', () => {
  const w = 390, h = 844;
  const draw = x0 => {
    const d = new Uint8ClampedArray(w * h * 4).fill(240);
    for (let y = 700; y < 744; y++) for (let x = x0; x < x0 + 44; x++) {
      if (y > 702 && y < 741 && x > x0 + 2 && x < x0 + 41) continue; // 3 px ram
      const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 20; }
    return d;
  };
  const r = pixelDiff(draw(300), draw(330), w, h);
  assert.ok(r.ratio <= MAX_RATIO, 'totalen under 0,5 %');
  assert.ok(r.worst.ratio > MAX_BLOCK_RATIO, 'någon ruta över 10 %');
  assert.equal(r.worst.w, 32);
});

test('identiska bilder har ingen sämsta ruta', () => {
  assert.equal(pixelDiff(img(4), img(4), 2, 2).worst, null);
});

test('rutor i kanten räknas mot sin faktiska yta', () => {
  const b = img(40 * 33); b[(32 * 40 + 39) * 4] = 0; // en pixel i nedre raden (1 px hög)
  const r = pixelDiff(img(40 * 33), b, 40, 33);
  assert.deepEqual([r.worst.x, r.worst.y, r.worst.w, r.worst.h], [32, 32, 8, 1]);
  assert.equal(r.worst.ratio, 1 / 8);
});
