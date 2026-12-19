// Körvyn under Inställningar: miniatyr, sammanfattning, Återställ och Redigera körvyn. Inga sidoeffekter vid import (UI-33).
// Förhandsvisningen (js/drive/preview.js) och pennläget (js/drive/edit.js) kommer in via ctx.
import { normalizeProfile, describeVehicle, describeView, DEFAULT_PROFILES } from '../profiles.js';
import { renderThumb } from '../drive/edit.js';

let ctx = null;
// Varje val sparas direkt; edit är kopian som förhandsvisningen utgår från.
let edit = null;

/** Sidans enter. Gör ingenting före init. */
export function enter() {
  if (!ctx) return;
  edit = normalizeProfile(JSON.parse(JSON.stringify(ctx.profile())));
  render();
}

/** Spara bara körvyn: fordonets värden kan ha ändrats under Inställningar. */
function save() {
  if (!edit) return;
  ctx.saveProfile({ ...ctx.profile(), view: { ...edit.view } });
}

/** Körvyn: miniatyr och sammanfattning; delarna väljs i pennläget (UI-30). Gör ingenting före init/enter. */
export function render() {
  if (!ctx || !edit) return;
  const { $ } = ctx;
  renderThumb($('cu-thumb'), edit.view);
  $('cu-vehicle').textContent = describeVehicle(edit);
  $('cu-parts').textContent = describeView(edit.view);
}

/** Förhandsvisningen ändrade vyn: spara direkt, som på sidan (anropas från updateView). */
export function syncView(view) {
  if (!ctx || !edit) return;
  edit.view = { ...view };
  save();
}

export function init(c) {
  ctx = c;
  const { $, toast, profile } = c;
  $('cu-reset').addEventListener('click', () => {
    const base = DEFAULT_PROFILES.find(x => x.id === edit.vehicle.kind) || DEFAULT_PROFILES[0];
    const prev = { ...edit.view };
    const std = normalizeProfile({ ...edit, view: { ...base.view } }).view;
    if (JSON.stringify(std) === JSON.stringify(normalizeProfile(edit).view)) { toast('Körvyn är redan standard.'); return; }
    edit.view = { ...base.view };
    save();
    render();
    // Ångra bara om föraren är kvar på Körvyn för samma fordon: annars skulle
    // den gamla vyn skrivas in i ett annat fordons profil.
    const id = profile().id;
    toast('Körvyn är återställd.', false, 6000, {
      label: 'Ångra',
      onClick: () => {
        if (!edit || $('customize').hidden || profile().id !== id) return;
        edit.view = prev; save(); render();
      },
    });
  });
  // Redigera körvyn: förhandsvisningen öppnas direkt i pennläget; varje ändring sparas (updateView)
  $('cu-preview').addEventListener('click', () => { c.previewDrive(normalizeProfile(edit)); if (c.driveUi.preview) c.setEditing(true); });
}
