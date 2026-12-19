// UI-35: färger och mått som variabler. Ersätter en stylelint-regel (repot har inga beroenden).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { contrast, cssVars } from '../js/contrast.js';
import { tok, kindColor, KIND_VAR, LIGHT, scaledFont, rootScale } from '../js/theme.js';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('css/app.css');
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const rootBlock = sel => {
  const i = noComments.indexOf(`${sel} {`);
  return noComments.slice(i, noComments.indexOf('}', i) + 1);
};
const ROOTS = [':root', ':root[data-theme="dark"]'];
const outside = ROOTS.reduce((s, sel) => s.replace(rootBlock(sel), ''), noComments);
const light = cssVars(css), dark = cssVars(css, ROOTS[1]);
const jsFiles = dir => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap(f => {
  const p = `${dir}/${f}`;
  return statSync(new URL(`../${p}`, import.meta.url)).isDirectory() ? jsFiles(p) : p.endsWith('.js') ? [p] : [];
});
const js = jsFiles('js').map(read).join('\n');

test('inga hex-färger utanför :root-blocken', () => {
  const bad = [...outside.matchAll(/([\w-]+)\s*:\s*([^;{}]*)/g)]
    .filter(m => /#[0-9a-f]{3,8}\b/i.test(m[2])).map(m => m[0].trim());
  assert.deepEqual(bad, []);
});

test('inga hex-värden i canvasfilerna', () => {
  for (const f of ['js/mapview.js', 'js/speedgraph.js', 'js/slappvy.js', 'js/drive/render.js', 'js/screens/overview.js']) {
    assert.ok(!/'#[0-9a-f]{3,6}'/i.test(read(f)), f);
  }
});

test('måltyper och skyltar finns i båda temana, mörka måltyper läsbara', () => {
  const names = [...Object.values(KIND_VAR), '--sign-bg', '--sign-ring', '--sign-ink', '--sign-yellow',
    '--sign-unknown-bg', '--sign-unknown-line', '--sign-unknown-ink'];
  for (const n of names) {
    assert.ok(light[n.slice(2)], `${n} i :root`);
    assert.ok(dark[n.slice(2)], `${n} i mörkt tema`);
  }
  // Slutmarkören (--kind-end) är medvetet dämpad; väjning (senap) är ljus i ljust tema
  // och syns där genom formen och kanten mot bakgrunden.
  for (const n of Object.values(KIND_VAR)) {
    const k = n.slice(2);
    if (k !== 'kind-end') {
      const c = contrast(dark[k], dark.bg);
      assert.ok(c >= 3, `${n} mot mörk --bg: ${c.toFixed(2)}`);
    }
    if (k !== 'kind-end' && k !== 'kind-give-way') {
      const c = contrast(light[k], light.bg);
      assert.ok(c >= 3, `${n} mot ljus --bg: ${c.toFixed(2)}`);
    }
  }
});

test('inga oanvända variabler', () => {
  const declared = [...rootBlock(':root').matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]);
  // Avståndsskalan --sp-* är definierad men ännu inte införd (UI-35, uppföljning).
  // --paused-ink hålls kvar: den är kontrastlåst i contrast.test.mjs och beskriven i README.
  const unused = declared.filter(n => !n.startsWith('--sp-') && n !== '--paused-ink'
    && !noComments.includes(`var(${n})`) && !noComments.includes(`var(${n},`) && !js.includes(`'${n}'`));
  assert.deepEqual(unused, []);
  for (const n of ['radius', 'warn-bg', 'zone-yellow', 'fill', 'on-fill']) assert.ok(!(n in light) && !(n in dark), `--${n} borttagen`);
});

test('typskalan ersätter px-storlekarna', () => {
  assert.ok(!/font(-size)?:[^;]*(?<![\d.])(13|14|15|16|17|18|20|22)px/.test(css));
  assert.ok(!/border-radius:[^;]*(?<![\d.])(6|20|999)px/.test(outside));
});

test('texten följer telefonens textstorlek (UI-43)', () => {
  assert.match(css, /@supports\s*\(font:\s*-apple-system-body\)/);
  const sign = css.match(/\n\.sign-limit \{[^}]*\}/)[0];
  assert.match(sign, /min-width:\s*max\(44px,\s*[\d.]+em\)/);
  assert.ok(!/font:[^;]*(?<![\d.])(12|23)px/.test(css), 'inga 12/23 px-texter kvar');
  for (const sel of ['.lead', 'ul.plain', '.hint', '.field small', '.prof-info span', '.row-item small']) {
    const re = new RegExp('\\n' + sel.replace('.', '\\.') + ' \\{[^}]*\\}');
    const rule = css.match(re)?.[0];
    assert.ok(rule, sel);
    assert.ok(!/line-height:\s*\d+px/.test(rule), `${sel} har enhetslös radhöjd`);
  }
  // Utan DOM (nodtester) är skalan 1, så kartans text är exakt som förut
  assert.equal(rootScale(), 1);
  assert.equal(scaledFont(600, 11), '600 11px Jost, system-ui, sans-serif');
});

test('tok() är ren och faller tillbaka på ljust tema', () => {
  assert.equal(tok('--kind-stop', () => ''), '#C4562F');
  assert.equal(tok('--finns-inte', () => ''), '#888');
  assert.equal(kindColor('stop', n => dark[n.slice(2)]), '#E0703F');
  assert.equal(kindColor('okänd', n => dark[n.slice(2)]), dark.muted);
  assert.equal(tok('--bg'), '#F4EDE1'); // node: inget document
  for (const [n, v] of Object.entries(LIGHT)) assert.equal(v.toUpperCase(), light[n.slice(2)]?.toUpperCase(), n);
});
