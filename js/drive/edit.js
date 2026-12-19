// Pennläget i körvyn (UI-30, UI-04): ramarnas rubrikrad, panelen Delar, väljarna, helskärm,
// låsningen i fart och svepet mellan visningarna. Inga sidoeffekter vid import (UI-33).
// Renderingen av körvyn (sizeInstr, renderDrive) ligger i js/drive/render.js och
// renderObdDrive, updateView och switchInstr i app.js; allt kommer in via ctx.
import { EDIT_TARGETS, partName, instrPart, thumbMods } from './parts.js';
import {
  VIEW_OPTIONS, VIEW_LABELS, FIELDS, FIELD_IDS, shownValues, removePart, swapPart, addPart,
  setField, addField, removeField, partOptions, INSTR_HINTS, editRows, driveLocks, dotsDir,
} from '../profiles.js';

let ctx = null;

// Varje del får knappar för att byta och ta bort, rutorna kan bytas,
// tas bort och läggas till, och under delarna listas det som går att lägga till.
// Delarna och deras namn står i registret (EDIT_TARGETS, partName i js/drive/parts.js).

export function setEditing(on) {
  if (!ctx) return;
  const { $, driveUi, renderObdDrive, sizeInstr, renderDrive } = ctx;
  driveUi.editing = !!on;
  $('drive').classList.toggle('editing', driveUi.editing);
  const b = $('d-edit');
  b.setAttribute('aria-pressed', String(driveUi.editing));
  b.setAttribute('aria-label', driveUi.editing ? 'Klar med körvyn' : 'Redigera körvyn');
  if (!driveUi.editing) closeFieldSheet();
  // Värden (#d-obdrow) visas först av renderObdDrive; rubrikraden ska följa ramens synlighet.
  renderObdDrive();
  renderEditUi();
  requestAnimationFrame(() => {
    sizeInstr();
    if (driveUi.lastView) renderDrive(driveUi.lastView);
  });
}

/** UI-30: rubrikraden i varje dels ram (namn, Byt, ×) och panelen Delar, efter körvyn som visas. */
export function renderEditUi() {
  if (!ctx) return;
  const { $, esc, driveUi } = ctx;
  document.querySelectorAll('#drive .ed-tools').forEach(el => el.remove());
  const v = driveUi.view;
  $('d-edadd').hidden = !driveUi.editing || !v;
  if (!driveUi.editing || !v) return;
  for (const [id, key] of EDIT_TARGETS) {
    const el = $(id);
    if (el.hidden) continue;
    const swap = partOptions(key).length > 1;
    const name = partName(key);
    const tools = document.createElement('div');
    tools.className = 'ed-tools';
    tools.innerHTML = `<span class="ed-name">${esc(VIEW_LABELS[key]?.title || name)}</span>`
      + (swap ? `<button type="button" data-part="${key}" aria-label="Byt ${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg></button>` : '')
      + (key !== 'instr' ? `<button type="button" data-remove="${key}" aria-label="Ta bort ${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button>` : '');
    el.appendChild(tools);
  }
  // UI-31: Värden som de visas (utan dosa blir Gas och varvtal till Rutor)
  const sv = shownValues(v, ctx.hasObd());
  $('d-edchips').innerHTML = editRows({ ...v, bilvarden: sv.mode }).map(r => {
    if (r.key === 'bilvarden' && sv.needsObd) r = { ...r, label: `${r.label} · kräver OBD-dosa` };
    if (r.toggle) {
      return `<label class="ed-row"><span>${esc(r.title)}</span>`
        + (r.disabled ? `<b>${esc(r.label)}</b>` : `<input type="checkbox" role="switch" data-toggle="${r.key}"${r.on ? ' checked' : ''}>`)
        + '</label>';
    }
    return `<button type="button" class="ed-row" data-part="${r.key}"><span>${esc(r.title)}</span><b>${esc(r.label)}</b><span aria-hidden="true">›</span></button>`;
  }).join('');
}

/** UI-04: dölj penna och helskärm i fart och stäng pennläget om bilen börjar rulla. */
export function updateDriveLocks(vKmh) {
  if (!ctx) return;
  const { $, driveUi, toast } = ctx;
  driveUi.locks = driveLocks(vKmh, { preview: !!driveUi.preview, prev: driveUi.locks });
  $('drive').classList.toggle('moving', driveUi.locks.edit);
  if (driveUi.locks.edit && driveUi.editing) { setEditing(false); toast('Stanna för att ändra körvyn', false, 2500); }
}

/** Låsningen följer inte med till nästa körning eller förhandsvisning. */
export function resetDriveLocks() {
  if (!ctx) return;
  const { $, driveUi } = ctx;
  driveUi.locks = null;
  $('drive').classList.remove('moving');
}

/**
 * Helskärm: bara farten och instruktionen syns (övriga delar döljs, men
 * finns kvar i körvyn). Där webbläsaren kan döljs även dess ramar.
 */
export function setFocus(on) {
  if (!ctx) return;
  const { $, driveUi, sizeInstr, renderDrive } = ctx;
  driveUi.focus = !!on;
  $('drive').classList.toggle('focus', driveUi.focus);
  $('drive').classList.toggle('ring-focus', driveUi.focus && (driveUi.view?.instr || 'ring') === 'ring');
  $('d-full').setAttribute('aria-pressed', String(driveUi.focus));
  $('d-full').setAttribute('aria-label', driveUi.focus ? 'Lämna helskärm' : 'Helskärm');
  const el = document.documentElement;
  try {
    if (driveUi.focus && el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    if (!driveUi.focus && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  } catch { /* helskärm stöds inte: bara layouten ändras */ }
  requestAnimationFrame(() => {
    sizeInstr();
    if (driveUi.lastView) renderDrive(driveUi.lastView);
  });
}

/** UI-30: väljaren för en del. Instruktionen väljs i en karusell med miniatyrer, Av står sist. */
function openPartSheet(key) {
  const { $, esc, driveUi } = ctx;
  const raw = driveUi.view;
  if (!raw || !VIEW_OPTIONS[key]) return;
  // UI-31: valt är det som visas; utan dosa märks Gas och varvtal med att den krävs
  const noObd = key === 'bilvarden' && !ctx.hasObd();
  const v = key === 'bilvarden' ? { ...raw, bilvarden: shownValues(raw, ctx.hasObd()).mode } : raw;
  const sheet = $('d-edsheet');
  sheet.dataset.part = key;
  delete sheet.dataset.slot;
  $('d-edsheet-t').textContent = VIEW_LABELS[key].title;
  const box = $('d-edfields');
  box.classList.toggle('carousel', key === 'instr');
  box.innerHTML = partOptions(key).map(o => (key === 'instr'
    ? `<button type="button" class="ed-card" role="radio" aria-checked="${o === v.instr}" data-opt="${o}">`
      + `<span class="prof-thumb" data-thumb="${o}" aria-hidden="true"></span>`
      + `<b>${esc(VIEW_LABELS.instr[o])}</b><small>${esc(INSTR_HINTS[o])}</small></button>`
    : `<button type="button" class="choice pill" role="radio" aria-checked="${o === v[key]}" data-opt="${o}">${esc(VIEW_LABELS[key][o])}${noObd && o === 'gas' ? '<small> kräver OBD-dosa</small>' : ''}</button>`)).join('');
  box.querySelectorAll('[data-thumb]').forEach(el => renderThumb(el, { ...v, instr: el.dataset.thumb }));
  $('d-edsheet-rm').hidden = true;
  sheet.hidden = false;
  const cur = box.querySelector('[aria-checked="true"]');
  cur?.scrollIntoView({ inline: 'center', block: 'nearest' });
  cur?.focus({ preventScroll: true });
}

/** Väljaren för en ruta: vilket fält den visar (slot = index eller 'add'). */
function openFieldSheet(slot) {
  const { $, esc, driveUi } = ctx;
  const falt = shownValues(driveUi.view, ctx.hasObd()).falt;
  const cur = slot === 'add' ? null : falt[slot];
  delete $('d-edsheet').dataset.part;
  $('d-edfields').classList.remove('carousel');
  $('d-edsheet').dataset.slot = String(slot);
  $('d-edsheet-t').textContent = slot === 'add' ? 'Lägg till ruta' : `Byt ${FIELDS[cur].label.toLowerCase()} mot`;
  $('d-edfields').innerHTML = FIELD_IDS
    .filter(id => slot !== 'add' || !falt.includes(id))
    .map(id => `<button type="button" class="choice pill" role="radio" aria-checked="${id === cur}" data-field="${id}">${esc(FIELDS[id].label)}${FIELDS[id].obd ? '<small> kräver OBD-dosa</small>' : ''}</button>`).join('');
  $('d-edsheet-rm').hidden = slot === 'add';
  $('d-edsheet').hidden = false;
  $('d-edfields').querySelector('[aria-checked="true"], .pill')?.focus();
}

/** UI-31: vyn med de visade rutorna, så att rutans index pekar rätt när standard byts utan dosa. */
function shownBase(v) {
  const sv = shownValues(v, ctx.hasObd());
  return { ...v, bilvarden: sv.mode === 'av' ? v.bilvarden : sv.mode, falt: sv.falt };
}

function closeFieldSheet() { ctx.$('d-edsheet').hidden = true; }

// Svep åt sidan på instruktionen byter visning: åt vänster nästa, åt höger förra
let instrSwipe = null;

/** Liten skiss av körvyn i appens tema. */
export function renderThumb(el, view) {
  if (!el) return;
  el.classList.toggle('dark', document.documentElement.dataset.theme === 'dark');
  const main = instrPart(view.instr).thumb;
  const mods = thumbMods(view);
  el.innerHTML = `<i class="t-top"></i><i class="t-main"><i class="${main}"></i></i>${'<i class="t-mod"></i>'.repeat(mods)}<i class="t-foot"></i>`;
}

/** Registrerar lyssnarna. Anropas i app.js där avsnittet låg, så att ordningen på #drive och document är densamma. */
export function init(c) {
  ctx = c;
  const { $, driveUi, toast, updateView, switchInstr } = ctx;
  $('d-edit').addEventListener('click', () => {
    if (driveUi.locks?.edit && !driveUi.editing && !driveUi.preview) { toast('Stanna för att ändra körvyn'); return; }
    setEditing(!driveUi.editing);
  });
  $('d-full').addEventListener('click', () => {
    if (!driveUi.focus && driveUi.locks?.edit && !driveUi.preview) { toast('Stanna för att ändra körvyn'); return; }
    if (driveUi.editing) setEditing(false);
    setFocus(!driveUi.focus);
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && driveUi.focus) setFocus(false);
  });
  $('drive').addEventListener('click', e => {
    if (!driveUi.editing) return;
    // Farten: ett tryck byter mellan stor och liten
    if (e.target.closest('.speed-now')) { updateView(v => swapPart(v, 'fart')); return; }
    const t = e.target.closest('[data-part], [data-remove], [data-slot]');
    if (!t) return;
    e.stopPropagation();
    if (t.dataset.part) openPartSheet(t.dataset.part);
    else if (t.dataset.remove) {
      // × tar bort delen; Ångra lägger tillbaka samma val om pennläget är kvar
      const key = t.dataset.remove, prev = driveUi.view?.[key];
      updateView(v => removePart(v, key));
      toast(`${VIEW_LABELS[key]?.title || partName(key)} är borttagen.`, false, 6000, { label: 'Ångra', onClick: () => {
        if ($('drive').hidden || !driveUi.editing) return;
        updateView(v => addPart(v, key, prev));
      } });
    } else if (t.dataset.slot != null) openFieldSheet(t.dataset.slot === 'add' ? 'add' : Number(t.dataset.slot));
  });
  // Brytarna i panelen Delar (Höjdprofil, Liten karta)
  $('d-edchips').addEventListener('change', e => {
    const key = e.target.dataset?.toggle;
    if (!key) return;
    updateView(v => ({ ...v, [key]: e.target.checked ? partOptions(key)[0] : 'av' }));
  });
  $('d-edfields').addEventListener('click', e => {
    const o = e.target.closest('[data-opt]');
    if (o) {
      e.stopPropagation();
      const part = $('d-edsheet').dataset.part, opt = o.dataset.opt;
      closeFieldSheet();
      if (part === 'instr') updateView(v => (v.instr === opt ? v : { ...v, instr: opt }), { instr: opt });
      else if (part) updateView(v => (v[part] === opt ? v : { ...v, [part]: opt }));
      return;
    }
    const b = e.target.closest('[data-field]');
    if (!b) return;
    e.stopPropagation();
    const slot = $('d-edsheet').dataset.slot;
    const id = b.dataset.field;
    closeFieldSheet();
    updateView(v => (slot === 'add' ? addField(shownBase(v), id) : setField(shownBase(v), Number(slot), id)));
  });
  $('d-edsheet-rm').addEventListener('click', e => {
    e.stopPropagation();
    const slot = Number($('d-edsheet').dataset.slot);
    closeFieldSheet();
    updateView(v => removeField(shownBase(v), slot));
  });
  $('d-edsheet-x').addEventListener('click', e => { e.stopPropagation(); closeFieldSheet(); });
  $('d-instr').addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    instrSwipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  });
  $('d-instr').addEventListener('pointerup', e => {
    const sw = instrSwipe;
    instrSwipe = null;
    if (!sw || sw.id !== e.pointerId) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > 1.5 * Math.abs(dy) && performance.now() - sw.t < 1000) switchInstr(dx < 0 ? 1 : -1);
  });
  $('d-instr').addEventListener('pointercancel', () => { instrSwipe = null; });
  $('d-dots').addEventListener('click', e => {
    // UI-38: vänster halva förra, höger halva nästa. e.detail === 0: Enter/Space från tangentbordet, så nästa
    const r = e.currentTarget.getBoundingClientRect();
    switchInstr(e.detail === 0 ? 1 : dotsDir(e.clientX - r.left, r.width));
  });
  document.addEventListener('keydown', e => {
    if ($('drive').hidden || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea, select')) return;
    if (e.key === 'ArrowRight') switchInstr(1);
    else if (e.key === 'ArrowLeft') switchInstr(-1);
  });
}
