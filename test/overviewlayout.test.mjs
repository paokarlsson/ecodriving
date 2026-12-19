import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// UI-41: ruttöversikten i två kolumner i liggande läge. Layouten kan inte mätas
// utan webbläsare, så här kontrolleras strukturen som gör den möjlig.
const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const html = read('index.html');
const css = read('css/app.css');
const ovStart = html.indexOf('id="overview"');
const ov = html.slice(ovStart, html.indexOf('</section>', ovStart));
/** Blocken med liggande media query som rör #overview, som text (fram till nästa @media). */
const landscape = css.split('@media').filter(b => /^\s*\(orientation: landscape\) and \(max-height: 500px\)\s*\{/.test(b) && b.includes('#overview')).join('\n');

test('kartan är ett eget barn till #overview, mellan rubrikraden och innehållet', () => {
  assert.ok(ovStart >= 0 && ov.length > 0, '#overview finns');
  const bar = ov.indexOf('class="bar"');
  const map = ov.indexOf('class="ov-mapwrap"');
  const content = ov.indexOf('class="content"');
  assert.ok(bar >= 0 && map > bar, 'ov-mapwrap efter .bar');
  assert.ok(content > map, 'ov-mapwrap före .content');
  for (const id of ['ov-map', 'ov-load', 'ov-err']) {
    const at = ov.indexOf(`id="${id}"`);
    assert.ok(at > map && at < content, `#${id} ligger i ov-mapwrap`);
  }
});

test('liggande: #overview är ett rutnät med kartan i vänster kolumn i full höjd', () => {
  assert.ok(landscape.length > 0, 'liggande media query för #overview finns');
  assert.match(landscape, /#overview\s*\{[^}]*display:\s*grid/);
  const mapRule = landscape.match(/#overview > \.ov-mapwrap\s*\{([^}]*)\}/);
  assert.ok(mapRule, 'regel för #overview > .ov-mapwrap');
  assert.match(mapRule[1], /grid-row:\s*1 \/ -1/);
  assert.match(mapRule[1], /grid-column:\s*1\b/);
});

test('liggande: rubrik, innehåll och knappar i höger kolumn', () => {
  const rules = [...landscape.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => /grid-column:\s*2\b/.test(m[2])).map(m => m[1]).join(',');
  for (const sel of ['#overview > .bar', '#overview > .content', '#overview > .actions']) {
    assert.ok(rules.includes(sel), `${sel} har grid-column: 2`);
  }
});
