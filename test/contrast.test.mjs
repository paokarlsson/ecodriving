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

  test(`UI-19: körlägena har ett eget färgsystem skilt från accenten (${name} tema)`, () => {
    const v = cssVars(css, sel);
    const states = ['state-fri', 'state-snart', 'state-slapp', 'state-rulla', 'state-over'];
    for (const k of states) {
      assert.ok(v[k], `--${k} finns`);
      assert.notEqual(v[k].toUpperCase(), v.accent.toUpperCase(), `--${k} är inte --accent`);
    }
    const check = (fg, bg, min) => {
      const c = contrast(v[fg], v[bg]);
      assert.ok(c >= min, `--${fg} mot --${bg}: ${c.toFixed(2)} < ${min}`);
    };
    for (const k of ['state-fri', 'state-snart', 'state-slapp', 'state-rulla']) {
      for (const bg of ['bg', 'surface', 'ring-bg']) check(k, bg, 3);
    }
    // Paren som förväxlas i tid. Släpp mot snart skiljs med kulör och form (fylld ring, SLÄPP),
    // eftersom 1,8:1 för alla par inte går att förena med 3:1 mot bakgrunden.
    check('state-slapp', 'state-rulla', 1.8);
    check('state-snart', 'state-rulla', 1.8);
    // Par under 1,8:1, låsta med nuvarande nivå så att de inte försämras (README, UI-19):
    // mörkt fri–släpp 1,06 (skiljs bara med kulör; förväxlas inte i tid eftersom snart alltid
    // ligger emellan), mörkt fri–snart 1,49, ljust fri–snart 1,33, snart–släpp ~1,2,
    // ljust fri–släpp 1,60 och ljust fri–rulla 1,75.
    const floor = name === 'mörkt'
      ? { 'state-fri/state-slapp': 1.05, 'state-fri/state-snart': 1.45 }
      : { 'state-fri/state-snart': 1.3, 'state-snart/state-slapp': 1.2, 'state-fri/state-slapp': 1.55, 'state-fri/state-rulla': 1.7 };
    for (const [pair, min] of Object.entries(floor)) { const [a, b] = pair.split('/'); check(a, b, min); }
    const four = ['state-fri', 'state-snart', 'state-slapp', 'state-rulla'].map(k => v[k].toUpperCase());
    assert.equal(new Set(four).size, 4, 'de fyra lägena har olika färg');
    check('on-state', 'state-slapp', 3);
  });
}
