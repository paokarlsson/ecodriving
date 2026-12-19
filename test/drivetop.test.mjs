import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// UI-01: ✕ (Avsluta) ska alltid synas i körvyns topprad. Layouten kan inte
// mätas utan webbläsare, så här kontrolleras strukturen som gör det möjligt.
const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const html = read('index.html');
const css = read('css/app.css');
const top = html.slice(html.indexOf('class="drive-top"'), html.indexOf('id="d-preview"'));
const signs = top.slice(top.indexOf('class="signs"'), top.indexOf('class="drive-btns"'));
/** Alla regler i css vars selektor matchar re, som text. */
const rules = re => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => re.test(m[1])).map(m => m[2]);

test('✕ är sista knappen i en egen knappkolumn efter skyltarna', () => {
  assert.ok(top.length > 0, 'toppraden finns');
  assert.ok(signs.length > 0, '.signs kommer före .drive-btns');
  assert.match(top, /class="drive-btns">[\s\S]*id="d-full"[\s\S]*id="d-edit"[\s\S]*id="d-sound"[\s\S]*id="d-stop"[\s\S]*<\/div>\s*<\/div>/);
  const btns = top.slice(top.indexOf('class="drive-btns"'));
  const ids = [...btns.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ['d-full', 'd-edit', 'd-sound', 'd-stop'], '✕ sist i kolumnen');
});

test('OBD-chipet ligger bland skyltarna och toppraden har ingen spacer', () => {
  assert.match(signs, /id="d-obd"/);
  assert.doesNotMatch(top, /class="spacer"/);
});

test('toppraden är ett rutnät där mittkolumnen får krympa', () => {
  const r = rules(/(^|\s|,)\.drive-top\s*$/);
  assert.ok(r.length > 0, 'regeln .drive-top finns');
  assert.match(r[0], /display:\s*grid/);
  assert.match(r[0], /minmax\(0,\s*1fr\)/);
});

test('✕ växer inte vid håll-in utan visar en ring', () => {
  for (const body of rules(/#d-stop/)) assert.doesNotMatch(body, /scale\(1\.3\)/);
  assert.match(html, /id="d-stop"[\s\S]*?class="hold-ring"/);
  assert.match(css, /\.hold-ring/);
});

test('fart och knappar hänger i radens överkant, så de inte flyttas i höjdled', () => {
  const r = rules(/(^|\s|,)\.drive-top\s*$/);
  assert.match(r[0], /align-items:\s*start/);
});

test('mycket smal skärm: knapparna får en egen rad, så farten syns', () => {
  const m = css.match(/@media \(max-width: 339px\) \{([\s\S]*?)\n\}/);
  assert.ok(m, 'brytpunkt vid 339 px finns');
  assert.match(m[1], /grid-template-areas:\s*"btns"\s*"speed"\s*"signs"/);
  assert.match(m[1], /\.drive-btns\s*\{[^}]*justify-self:\s*end/);
});

test('hemmets fordonspiller krymper och kortar namnet, så inställningsknappen får plats', () => {
  assert.ok(rules(/(^|\s)\.veh-pill\s*$/).some(b => /min-width:\s*0/.test(b) && /flex:\s*0 1 auto/.test(b)));
  assert.ok(rules(/(^|\s)\.veh-pill span\s*$/).some(b => /text-overflow:\s*ellipsis/.test(b)));
});
