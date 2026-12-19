// Körvyns delar: en post per visning och modul. Ren data utan DOM (UI-21).
// app.js knyter ritfunktionerna till namnen här; test/parts.test.mjs kräver
// element, ritfunktion, etikett och miniatyr för varje värde i VIEW_OPTIONS.
import { VIEW_OPTIONS } from '../profiles.js';

/** Instruktionens visningar. el = elementet som visas, render = namn i instrRenderer (app.js),
 *  size = hur sizeInstr hanterar den, thumb = klass i .prof-thumb. */
export const INSTR_PARTS = Object.freeze({
  // UI-48: Stor visar ringen eller blocket (alt) efter utrymmet, se bigLayout i profiles.js
  ring:      { el: 'd-ringwrap', alt: 'd-block', render: 'stor', size: 'stor', thumb: 't-ring' },
  tidslinje: { el: 'd-tl',       render: 'timeline', size: 'redraw', thumb: 't-tl' },
  karta:     { el: 'd-mapwrap',  render: 'map',      size: 'redraw', thumb: 't-map', hostsMap: true },
  matare:    { el: 'd-cvwrap',   render: 'slapp',    size: 'redraw', thumb: 't-meter' },
  zonkurva:  { el: 'd-cvwrap',   render: 'slapp',    size: 'redraw', thumb: 't-zon' },
  slappljus: { el: 'd-cvwrap',   render: 'slapp',    size: 'redraw', thumb: 't-light' },
});
export const RENDER_NAMES = Object.freeze(['stor', 'timeline', 'map', 'slapp']);
export const INSTR_NAME = 'instruktionen';

/** Modulerna under instruktionen: namn i pennläget och element per val (av = dold).
 *  managed: synligheten sätts av någon annan (renderObdDrive), inte av applyDriveView. */
export const MODULE_PARTS = Object.freeze({
  nasta:     { name: 'nästa mål',    els: { nasta: 'd-next', lista: 'd-list' } },
  hojd:      { name: 'höjdprofilen', els: { pa: 'd-gradewrap' } },
  bilvarden: { name: 'värdena',      els: { gas: 'd-obdrow', allt: 'd-obdrow' }, managed: true },
  minikarta: { name: 'kartan',       els: { pa: 'd-miniwrap' } },
  matdata:   { name: 'mätdatan',     els: { fartkurva: 'd-curvewrap', gplatta: 'd-gmod' } },
});

/** Posten för en visning; okänt eller gammalt värde blir den första (ring). */
export const instrPart = kind => INSTR_PARTS[kind] || INSTR_PARTS[VIEW_OPTIONS.instr[0]];
/** Liten karta syns inte när kartan redan är instruktionen. */
export const miniMapOn = v => v.minikarta === 'pa' && !instrPart(v.instr).hostsMap;

/** {elementId: synlig} för alla delar utom managed (bilvarden). Visningar som delar element slås ihop med eller. */
export function partVisibility(v) {
  const out = {};
  const cur = instrPart(v.instr).el;
  for (const p of Object.values(INSTR_PARTS)) {
    out[p.el] = out[p.el] || p.el === cur;
    if (p.alt) out[p.alt] = out[p.alt] || false;   // sizeInstr väljer mellan el och alt
  }
  for (const [key, part] of Object.entries(MODULE_PARTS)) {
    if (part.managed) continue;
    for (const [val, id] of Object.entries(part.els)) {
      out[id] = out[id] || (v[key] === val && (key !== 'minikarta' || miniMapOn(v)));
    }
  }
  return out;
}

/** [elementId, key] för pennläget, i skärmordning (instruktionen först). */
export const EDIT_TARGETS = Object.freeze([['d-instr', 'instr'],
  ...Object.entries(MODULE_PARTS).flatMap(([k, p]) => [...new Set(Object.values(p.els))].map(id => [id, k]))]);
/** Delens namn i pennläget (”Byt …”, ”Ta bort …”). */
export const partName = key => key === 'instr' ? INSTR_NAME : MODULE_PARTS[key]?.name;

/** Antal modulrutor i miniatyren. */
export const thumbMods = v => Object.keys(MODULE_PARTS).filter(k => k === 'minikarta' ? miniMapOn(v) : v[k] !== 'av').length;
