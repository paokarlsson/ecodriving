import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rectInside } from './ui/helpers.mjs';

test('rectInside: inuti, utanför och tolerans', () => {
  assert.equal(rectInside({ x: 10, y: 10, width: 44, height: 44 }, 360, 780), true);
  assert.equal(rectInside({ x: 330, y: 10, width: 44, height: 44 }, 360, 780), false, 'sticker ut till höger');
  assert.equal(rectInside({ x: 10, y: 760, width: 44, height: 44 }, 360, 780), false, 'sticker ut nedåt');
  assert.equal(rectInside({ x: -5, y: 10, width: 44, height: 44 }, 360, 780), false, 'negativt x');
  assert.equal(rectInside({ x: -0.3, y: 0, width: 360.5, height: 780 }, 360, 780), true, 'inom toleransen');
  assert.equal(rectInside(null, 360, 780), false);
});
