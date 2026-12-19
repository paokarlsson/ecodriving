// Körvyns register (UI-21): varje visning och modul har element, ritfunktion,
// etikett och miniatyr, och pennläget får samma delar som förut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VIEW_OPTIONS, VIEW_LABELS, EDIT_PARTS } from '../js/profiles.js';
import {
  INSTR_PARTS, RENDER_NAMES, MODULE_PARTS, instrPart, miniMapOn, partVisibility, EDIT_TARGETS, partName, thumbMods,
} from '../js/drive/parts.js';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('css/app.css');
const render = read('js/drive/render.js');   // körvyns rendering (UI-33)
const STD = { instr: 'ring', fart: 'stor', nasta: 'nasta', hojd: 'av', bilvarden: 'av', minikarta: 'av', matdata: 'av' };

test('varje visning har element, ritfunktion, storleksregel, miniatyr och etikett', () => {
  for (const v of VIEW_OPTIONS.instr) {
    const p = INSTR_PARTS[v];
    assert.ok(p, v);
    assert.ok(p.el, v);
    assert.ok(RENDER_NAMES.includes(p.render), v);
    assert.ok(['stor', 'redraw'].includes(p.size), v);
    assert.ok(p.thumb, v);
    assert.equal(typeof VIEW_LABELS.instr[v], 'string');
    assert.ok(VIEW_LABELS.instr[v].length > 0, v);
  }
  assert.deepEqual(Object.keys(INSTR_PARTS), VIEW_OPTIONS.instr);
});

test('varje modul har namn och element för varje val utom Av', () => {
  for (const key of Object.keys(VIEW_OPTIONS).filter(k => k !== 'instr' && k !== 'fart')) {
    const part = MODULE_PARTS[key];
    assert.ok(part?.name, key);
    for (const val of VIEW_OPTIONS[key].filter(o => o !== 'av')) assert.ok(part.els[val], `${key}.${val}`);
    assert.ok(VIEW_LABELS[key].title, key);
  }
  assert.deepEqual(Object.keys(MODULE_PARTS), [...EDIT_PARTS]);
});

test('elementen finns i index.html, miniatyrerna i CSS och ritfunktionerna i js/drive/render.js', () => {
  const ids = new Set(['d-instr', ...Object.values(INSTR_PARTS).map(p => p.el),
    ...Object.values(MODULE_PARTS).flatMap(p => Object.values(p.els))]);
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), id);
  for (const p of Object.values(INSTR_PARTS)) assert.ok(css.includes(`.prof-thumb .${p.thumb}`), p.thumb);
  for (const name of RENDER_NAMES) assert.ok(render.includes(`case '${name}'`), name);
});

test('pennläget får samma delar och namn som förut', () => {
  assert.deepEqual(EDIT_TARGETS.map(t => [...t]), [
    ['d-instr', 'instr'], ['d-next', 'nasta'], ['d-list', 'nasta'], ['d-gradewrap', 'hojd'],
    ['d-obdrow', 'bilvarden'], ['d-miniwrap', 'minikarta'], ['d-curvewrap', 'matdata'], ['d-gmod', 'matdata'],
  ]);
  assert.equal(partName('instr'), 'instruktionen');
  assert.equal(partName('nasta'), 'nästa mål');
  assert.equal(partName('bilvarden'), 'värdena');
});

test('partVisibility visar rätt delar och rör inte värdena', () => {
  const std = partVisibility(STD);
  assert.equal(std['d-ringwrap'], true);
  assert.equal(std['d-next'], true);
  assert.equal(std['d-block'], false);
  assert.equal(std['d-cvwrap'], false);
  assert.equal(std['d-miniwrap'], false);
  assert.ok(!('d-obdrow' in std));
  const map = partVisibility({ ...STD, instr: 'karta', minikarta: 'pa' });
  assert.equal(map['d-mapwrap'], true);
  assert.equal(map['d-miniwrap'], false);
  assert.equal(miniMapOn({ ...STD, instr: 'karta', minikarta: 'pa' }), false);
  assert.equal(partVisibility({ ...STD, minikarta: 'pa' })['d-miniwrap'], true);
  for (const k of ['matare', 'zonkurva', 'slappljus']) assert.equal(partVisibility({ ...STD, instr: k })['d-cvwrap'], true, k);
  const odd = partVisibility({ ...STD, instr: 'xyz' });
  assert.equal(odd['d-ringwrap'], true);
  assert.equal(instrPart('xyz'), INSTR_PARTS.ring);
});

test('thumbMods räknar modulrutorna i miniatyren', () => {
  assert.equal(thumbMods(STD), 1);
  assert.equal(thumbMods({ ...STD, instr: 'karta', minikarta: 'pa' }), 1);
  assert.equal(thumbMods({ ...STD, minikarta: 'pa' }), 2);
  assert.equal(thumbMods({ ...STD, nasta: 'av' }), 0);
});
