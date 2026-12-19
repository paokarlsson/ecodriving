import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

/** Det som publiceringen till GitHub Pages kopierar (pages.yml). */
function published() {
  const m = read('.github/workflows/pages.yml').match(/cp -r (.+) _site\//);
  assert.ok(m, 'cp-raden i pages.yml');
  return m[1].trim().split(/\s+/);
}
const covered = (path, list) => list.includes(path.split('/')[0]);

test('allt som service workern cachar publiceras och finns', () => {
  const list = published();
  const shell = [...read('sw.js').match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]).filter(p => p !== './');
  for (const p of shell) {
    assert.ok(existsSync(new URL(p, root)), `${p} finns`);
    assert.ok(covered(p, list), `${p} publiceras`);
  }
});

test('varje modul i js/ finns i service workerns SHELL (annars saknas den offline)', () => {
  const shell = new Set([...read('sw.js').match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]));
  const files = readdirSync(new URL('js/', root), { recursive: true })
    .map(f => String(f).replaceAll('\\', '/')).filter(f => f.endsWith('.js')).map(f => 'js/' + f);
  assert.ok(files.length > 30, 'hittade modulerna');
  // Används bara av test/ och tools/, inte av appen
  const notInApp = new Set(['js/contrast.js', 'js/simrun.js']);
  for (const f of files) if (!notInApp.has(f)) assert.ok(shell.has(f), `${f} finns i SHELL i sw.js`);
});

test('filer som appen hämtar själv publiceras (rutterna för simulering)', () => {
  const list = published();
  const dir = read('js/app.js').match(/const SIM_DIR = '([^']+)'/)[1];
  assert.ok(existsSync(new URL(dir + 'index.json', root)), `${dir}index.json finns`);
  assert.ok(covered(dir, list), `${dir} publiceras`);
});

test('UI-röktesterna körs i ett eget CI-jobb', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['test:ui'], 'scripts.test:ui i package.json');
  const yml = read('.github/workflows/pages.yml');
  assert.match(yml, /^ {2}ui:/m, 'jobbet ui i pages.yml');
  assert.ok(yml.includes('test/ui/smoke.spec.mjs'), 'pages.yml kör röktesterna');
  assert.ok(yml.includes('test/ui/visual.spec.mjs'), 'pages.yml kör den visuella jämförelsen');
  assert.match(yml, /needs: \[test, ui\]/, 'publiceringen väntar på båda jobben');
});
