import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textTier, applyTextTier } from '../js/ui/textscale.js';

test('textTier: normal, stor och mycket stor text', () => {
  assert.equal(textTier(16), '');
  assert.equal(textTier(17), '', 'iOS -apple-system-body (17 px) är normal');
  assert.equal(textTier(20.8), 'l', '130 % är gränsen');
  assert.equal(textTier(24), 'l');
  assert.equal(textTier(28), 'xl', '175 %');
  assert.equal(textTier(32), 'xl');
});

test('textTier: ogiltiga värden och egen bas', () => {
  assert.equal(textTier(NaN), '');
  assert.equal(textTier(0), '');
  assert.equal(textTier(34, 17), 'xl');
});

test('applyTextTier utan document ger tom nivå och kastar inte', () => {
  assert.equal(applyTextTier(undefined), '');
  assert.equal(applyTextTier(null), '');
});
