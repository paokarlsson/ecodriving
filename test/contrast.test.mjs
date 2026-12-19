import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrast, cssVars } from '../js/contrast.js';

const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

test('kontrastformeln', () => {
  assert.ok(Math.abs(contrast('#000000', '#FFFFFF') - 21) < 0.01);
  assert.ok(Math.abs(contrast('#C4562F', '#E7D9C2') - 3.2) < 0.05);
});

for (const [name, sel] of [['ljust', ':root'], ['mörkt', ':root[data-theme="dark"]']]) {
  test(`lägesfärger, kontroller och text har tillräcklig kontrast (${name} tema)`, () => {
    const v = cssVars(css, sel);
    const check = (fg, bg, min) => {
      assert.ok(v[fg] && v[bg], `--${fg} och --${bg} finns`);
      const c = contrast(v[fg], v[bg]);
      assert.ok(c >= min, `--${fg} mot --${bg}: ${c.toFixed(2)} < ${min}`);
    };
    for (const fg of ['approach-ink', 'release-ink', 'paused-ink', 'free']) {
      for (const bg of ['bg', 'surface', 'ring-bg']) check(fg, bg, 3);
    }
    for (const bg of ['bg', 'surface']) check('control-line', bg, 3);
    check('muted', 'bg', 4.5);
  });
}
