// UI-34: gemensamma komponenter i js/ui/components.js, med en minimal falsk DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choiceGroup, emptyState, confirmButton, listRow, longPress } from '../js/ui/components.js';

class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {}; this.className = ''; this.listeners = []; this._text = ''; }
  get textContent() { return this._text + this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  set innerHTML(v) { this._text = ''; this.children = []; if (v) throw new Error('innerHTML med innehåll används inte'); }
  append(...xs) { this.children.push(...xs); }
  appendChild(x) { this.children.push(x); return x; }
  replaceChildren() { this._text = ''; this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) { if (type === 'click') this.listeners.push(fn); }
  click() { for (const fn of this.listeners) fn({ currentTarget: this }); }
  querySelectorAll(sel) {
    assert.equal(sel, '[role="radio"]');
    const out = [];
    const walk = e => { for (const c of e.children) if (typeof c !== 'string') { if (c.attrs.role === 'radio') out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}
globalThis.document = { createElement: tag => new El(tag) };

function fakeTimers() {
  const t = { fn: null, cleared: 0 };
  t.setTimeout = (fn) => { t.fn = fn; return 1; };
  t.clearTimeout = () => { t.cleared++; t.fn = null; };
  return t;
}

test('confirmButton: första trycket frågar, inget raderas', () => {
  const b = new El('button'); b.textContent = 'Radera';
  let n = 0; const timers = fakeTimers();
  confirmButton(b, { confirmText: 'Tryck igen för att radera', onConfirm: () => n++, timers });
  b.click();
  assert.equal(b.textContent, 'Tryck igen för att radera');
  assert.equal(b.dataset.sure, '1');
  assert.equal(n, 0);
});

test('confirmButton: återställs när tiden gått ut', () => {
  const b = new El('button'); b.textContent = 'Radera';
  let n = 0; const timers = fakeTimers();
  confirmButton(b, { confirmText: 'Tryck igen', onConfirm: () => n++, timers });
  b.click();
  timers.fn();
  assert.equal(b.textContent, 'Radera');
  assert.equal(b.dataset.sure, undefined);
  assert.equal(n, 0);
  b.click(); // börjar om: frågar igen
  assert.equal(b.textContent, 'Tryck igen');
  assert.equal(n, 0);
});

test('confirmButton: två tryck bekräftar en gång och återställer texten', () => {
  const b = new El('button'); b.textContent = 'Glöm';
  let n = 0; const timers = fakeTimers();
  confirmButton(b, { confirmText: 'Tryck igen', onConfirm: () => n++, timers });
  b.click(); b.click();
  assert.equal(n, 1);
  assert.equal(b.textContent, 'Glöm');
  assert.equal(b.dataset.sure, undefined);
  assert.equal(timers.fn, null, 'timern rensas');
});

test('choiceGroup: aria-checked, ingen ombyggnad med samma värden, klick ger ursprungsvärdet', () => {
  const box = new El('div');
  const picks = [];
  const opts = [[80, '80'], [90, '90'], [100, '100']];
  choiceGroup(box, opts, 90, v => picks.push(v));
  assert.equal(box.getAttribute('role'), 'radiogroup');
  const [a, b, c] = box.children;
  assert.deepEqual([a, b, c].map(x => x.getAttribute('aria-checked')), ['false', 'true', 'false']);
  assert.equal(a.className, 'choice pill');
  choiceGroup(box, opts, 100, v => picks.push(v));
  assert.equal(box.children[0], a, 'samma knappobjekt, så fokus ligger kvar');
  assert.equal(c.getAttribute('aria-checked'), 'true');
  a.click();
  assert.deepEqual(picks, [80]);
  assert.equal(typeof picks[0], 'number');
  assert.equal(a.getAttribute('aria-checked'), 'true');
  assert.equal(c.getAttribute('aria-checked'), 'false');
});

test('choiceGroup: senaste onPick gäller, andra värden bygger om', () => {
  const box = new El('div');
  let got = null;
  choiceGroup(box, [['a', 'A'], ['b', 'B']], 'a', () => { got = 'gammal'; });
  const first = box.children[0];
  choiceGroup(box, [['a', 'A'], ['b', 'B']], 'a', v => { got = v; });
  box.children[1].click();
  assert.equal(got, 'b');
  choiceGroup(box, [['x', 'X']], 'z', () => {}, { className: '' });
  assert.notEqual(box.children[0], first);
  assert.equal(box.children.length, 1);
  assert.equal(box.children[0].className, 'choice');
  assert.equal(box.children[0].getAttribute('aria-checked'), 'false', 'okänt värde markerar inget');
});

test('emptyState: li.empty med span.pick och text som inte tolkas som HTML', () => {
  const ul = new El('ul');
  ul.append(new El('li'));
  emptyState(ul, '<b>Inga</b> träffar');
  assert.equal(ul.children.length, 1);
  const li = ul.children[0];
  assert.equal(li.className, 'list-row empty');
  assert.equal(li.children[0].className, 'pick');
  assert.equal(li.children[0].textContent, '<b>Inga</b> träffar');
});

test('listRow: knapp med titel som text och metarad', () => {
  let n = 0;
  const li = listRow({ title: '<i>Göteborg</i>', meta: 'Stad · 12 km', onClick: () => n++ });
  const b = li.children[0];
  assert.equal(b.className, 'pick');
  assert.equal(b.children[0], '<i>Göteborg</i>');
  assert.equal(b.children[1].className, 'meta');
  assert.equal(b.textContent, '<i>Göteborg</i>Stad · 12 km');
  b.click();
  assert.equal(n, 1);
  assert.equal(listRow({ title: 'X' }).children[0].children.length, 1);
});

test('listRow: li har klassen list-row', () => {
  assert.equal(listRow({ title: 'X', onClick: () => {} }).className, 'list-row');
});

test('listRow utan onClick ger span.pick (ingen knapp)', () => {
  const li = listRow({ title: 'Logg', meta: 'i går' });
  assert.equal(li.children[0].tagName, 'SPAN');
  assert.equal(li.children[0].className, 'pick');
  assert.equal(li.children.length, 1);
});

test('listRow med onDelete ger knappen .del med aria-label och anropar onDelete, inte onClick', () => {
  let picked = 0, deleted = 0;
  const li = listRow({ title: 'Hem', onClick: () => picked++, onDelete: () => deleted++, deleteLabel: 'Ta bort favorit' });
  assert.equal(li.children.length, 2);
  const d = li.children[1];
  assert.equal(d.tagName, 'BUTTON');
  assert.equal(d.className, 'del');
  assert.equal(d.getAttribute('aria-label'), 'Ta bort favorit');
  d.click();
  assert.equal(deleted, 1);
  assert.equal(picked, 0);
  assert.equal(listRow({ title: 'X', onDelete: () => {} }).children[1].getAttribute('aria-label'), 'Ta bort');
});

test('choiceGroup: knapparna får klassen choice plus variantklassen', () => {
  const a = new El('div'); choiceGroup(a, [[1, 'Ett']], 1, () => {});
  assert.equal(a.children[0].className, 'choice pill');
  const b = new El('div'); choiceGroup(b, [[1, 'Ett']], 1, () => {}, { className: '' });
  assert.equal(b.children[0].className, 'choice');
});

// UI-44: listRow med ikon, avstånd, stjärna och ⋯; longPress med falska timers.
test('listRow: aside, toggle med aria-pressed och more med aria-label', () => {
  let starred = 0, more = 0;
  const li = listRow({ title: 'Hem', meta: 'Storgatan 1', icon: 'home', aside: '2,4 km',
    toggle: { pressed: true, label: 'Ta bort favorit', onClick: () => starred++ },
    more: { label: 'Ändra Hem', onClick: () => more++ }, onClick: () => {} });
  const [icon, , aside, star, dots] = li.children;
  assert.equal(icon.className, 'row-icon home');
  assert.equal(icon.attrs['aria-hidden'], 'true');
  assert.equal(aside.className, 'aside');
  assert.equal(aside.textContent, '2,4 km');
  assert.equal(star.className, 'star');
  assert.equal(star.attrs['aria-pressed'], 'true');
  assert.equal(star.attrs['aria-label'], 'Ta bort favorit');
  assert.equal(star.textContent, '★');
  assert.equal(dots.attrs['aria-label'], 'Ändra Hem');
  star.click(); dots.click();
  assert.equal(starred, 1); assert.equal(more, 1);
  const plain = listRow({ title: 'x' });
  assert.equal(plain.children.length, 1);
});

class EvEl {
  constructor() { this.l = {}; }
  addEventListener(type, fn) { (this.l[type] ||= []).push(fn); }
  fire(type, e = {}) {
    const ev = { defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...e };
    for (const fn of this.l[type] || []) fn(ev);
    return ev;
  }
}
function queueTimers() {
  let id = 0; const q = new Map();
  return { setTimeout: (fn, ms) => { q.set(++id, { fn, ms }); return id; }, clearTimeout: i => q.delete(i),
    run(ms) { for (const [i, t] of [...q]) if (t.ms === ms) { q.delete(i); t.fn(); } }, size: () => q.size };
}

test('longPress: fn efter ms, inte vid tidig pointerup eller rörelse; nästa klick sväljs', () => {
  const el = new EvEl(); const timers = queueTimers(); let n = 0;
  longPress(el, () => n++, { ms: 550, timers });
  el.fire('pointerdown', { button: 0, clientX: 10, clientY: 10 });
  el.fire('pointerup');
  timers.run(550);
  assert.equal(n, 0, 'tidig pointerup avbryter');
  el.fire('pointerdown', { button: 0, clientX: 10, clientY: 10 });
  el.fire('pointermove', { clientX: 30, clientY: 10 });
  timers.run(550);
  assert.equal(n, 0, 'rörelse över 10 px avbryter');
  el.fire('pointerdown', { button: 0, clientX: 10, clientY: 10 });
  el.fire('pointermove', { clientX: 14, clientY: 12 });
  timers.run(550);
  assert.equal(n, 1);
  el.fire('pointerup');
  const c = el.fire('click');
  assert.ok(c.defaultPrevented && c.stopped, 'klicket efter långtrycket sväljs');
  const c2 = el.fire('click');
  assert.ok(!c2.defaultPrevented, 'nästa klick går igenom');
  const cm = el.fire('contextmenu');
  assert.ok(cm.defaultPrevented);
  assert.equal(n, 2, 'högerklick/contextmenu öppnar också');
});
