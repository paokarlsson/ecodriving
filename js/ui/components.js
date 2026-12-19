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

/** Listrad: <li class="list-row"><button|span class="pick">titel<span class="meta">meta</span></…>[<button class="del">]</li>.
 *  Utan onClick blir raden en ren textrad (span). Titel och meta läggs in som text. */
export function listRow({ title, meta, onClick, onDelete, deleteLabel = 'Ta bort' }) {
  const li = document.createElement('li');
  li.className = 'list-row';
  const b = document.createElement(onClick ? 'button' : 'span');
  if (onClick) b.type = 'button';
  b.className = 'pick';
  b.append(title);
  if (meta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = meta; b.append(m); }
  if (onClick) b.addEventListener('click', onClick);
  li.append(b);
  if (onDelete) {
    const d = document.createElement('button');
    d.type = 'button'; d.className = 'del'; d.setAttribute('aria-label', deleteLabel); d.textContent = '×';
    d.addEventListener('click', onDelete);
    li.append(d);
  }
  return li;
}
