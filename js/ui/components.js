// Gemensamma UI-komponenter (UI-34): val, tomlägen, bekräfta-knapp och listrad. Inga sidoeffekter vid import.

/** Radiogrupp: varje val får klassen choice plus variantklassen (standard pill). Har gruppen redan samma värden byts bara aria-checked, så att fokus ligger kvar. */
export function choiceGroup(box, options, current, onPick, { className = 'pill' } = {}) {
  const key = options.map(([v]) => String(v)).join('|');
  box.setAttribute('role', 'radiogroup');
  box.__pick = onPick; // senaste onPick gäller alltid
  if (box.dataset.choices !== key) {
    box.dataset.choices = key;
    box.innerHTML = '';
    for (const [value, label] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = ['choice', className].filter(Boolean).join(' ');
      b.setAttribute('role', 'radio');
      b.dataset.value = String(value);
      b.textContent = label;
      b.addEventListener('click', () => { setChecked(box, String(value)); box.__pick(value); });
      box.appendChild(b);
    }
  }
  setChecked(box, String(current));
}

/** Markerar knappen med värdet value i gruppen. */
export function setChecked(box, value) {
  for (const b of box.querySelectorAll('[role="radio"]'))
    b.setAttribute('aria-checked', String(b.dataset.value === value));
}

/** Tomläge i en lista: <li class="list-row empty"><span class="pick">text</span></li>, med textContent (ingen HTML). */
export function emptyState(ul, text) {
  ul.replaceChildren();
  const li = document.createElement('li');
  li.className = 'list-row empty';
  const s = document.createElement('span');
  s.className = 'pick';
  s.textContent = text;
  li.append(s);
  ul.append(li);
}

/** Knapp som kräver två tryck. Efter ms (3 s) går den tillbaka till ursprungstexten. Returnerar reset. */
export function confirmButton(btn, { confirmText, onConfirm, ms = 3000, timers = globalThis }) {
  const label = btn.textContent;
  let t = null;
  const reset = () => { timers.clearTimeout(t); t = null; delete btn.dataset.sure; btn.textContent = label; };
  btn.addEventListener('click', () => {
    if (!btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = confirmText; t = timers.setTimeout(reset, ms); return; }
    reset();
    onConfirm();
  });
  return reset;
}

const ROW_ICONS = { home: '⌂', work: '▣', star: '★' };

/** Listrad: <li class="list-row">[<span class="row-icon">]<button|span class="pick">titel<span class="meta">meta</span></…>
 *  [<span class="aside">][<button class="star">][<button class="more">][<button class="del">]</li>.
 *  Utan onClick blir raden en ren textrad (span). Titel, meta och aside läggs in som text.
 *  icon: 'home'|'work'|'star'. toggle: { pressed, label, onClick } (stjärna). more: { label, onClick } (⋯). */
export function listRow({ title, meta, onClick, onDelete, deleteLabel = 'Ta bort', icon, aside, toggle, more }) {
  const li = document.createElement('li');
  li.className = 'list-row';
  if (icon) {
    const ic = document.createElement('span');
    ic.className = `row-icon ${icon}`; ic.setAttribute('aria-hidden', 'true'); ic.textContent = ROW_ICONS[icon] || ROW_ICONS.star;
    li.append(ic);
  }
  const b = document.createElement(onClick ? 'button' : 'span');
  if (onClick) b.type = 'button';
  b.className = 'pick';
  b.append(title);
  if (meta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = meta; b.append(m); }
  if (onClick) b.addEventListener('click', onClick);
  li.append(b);
  if (aside) { const a = document.createElement('span'); a.className = 'aside'; a.textContent = aside; li.append(a); }
  if (toggle) {
    const t = document.createElement('button');
    t.type = 'button'; t.className = 'star';
    t.setAttribute('aria-pressed', String(!!toggle.pressed)); t.setAttribute('aria-label', toggle.label);
    t.textContent = toggle.pressed ? '★' : '☆';
    t.addEventListener('click', toggle.onClick);
    li.append(t);
  }
  if (more) {
    const m = document.createElement('button');
    m.type = 'button'; m.className = 'more'; m.setAttribute('aria-label', more.label); m.textContent = '⋯';
    m.addEventListener('click', more.onClick);
    li.append(m);
  }
  if (onDelete) {
    const d = document.createElement('button');
    d.type = 'button'; d.className = 'del'; d.setAttribute('aria-label', deleteLabel); d.textContent = '×';
    d.addEventListener('click', onDelete);
    li.append(d);
  }
  return li;
}

/** Långtryck (UI-44): fn anropas efter ms om fingret ligger still (högst 10 px rörelse). Klicket som följer
 *  på ett långtryck sväljs. Högerklick/contextmenu ger också fn (och ingen systemmeny). Returnerar cancel. */
export function longPress(el, fn, { ms = 550, timers = globalThis } = {}) {
  let t = null, x = 0, y = 0, fired = false;
  const cancel = () => { if (t != null) timers.clearTimeout(t); t = null; };
  el.addEventListener('pointerdown', e => {
    if (e.button != null && e.button !== 0) return;
    cancel(); fired = false; x = e.clientX ?? 0; y = e.clientY ?? 0;
    t = timers.setTimeout(() => { t = null; fired = true; fn(); }, ms);
  });
  el.addEventListener('pointermove', e => { if (t != null && Math.hypot((e.clientX ?? 0) - x, (e.clientY ?? 0) - y) > 10) cancel(); });
  // Följer inget klick (t.ex. för att dialogen täcker raden) släpps spärren strax efter
  el.addEventListener('pointerup', () => { cancel(); if (fired) timers.setTimeout(() => { fired = false; }, 400); });
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('click', e => {
    if (!fired) return;
    fired = false; e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  el.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (fired) return;   // redan öppnad av långtrycket
    cancel(); fired = false; fn();
  });
  return cancel;
}
