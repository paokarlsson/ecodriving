// UI-22: vad instruktionen ska säga, oberoende av visning. Ren logik, testas i Node.
import { kindLabel, nextSignalDist } from '../osm.js';
import { fmtDist, instrText, roadDataAt, freeRoadNote } from '../format.js';
import { cueFresh } from '../releasecue.js';
import { PAUSE_TEXT } from '../drive.js';

const kmh = v => Math.round(v * 3.6);
/** Standardavstånd (m) för bågen i 'approach' när motorn inte anger något. */
export const DEFAULT_APPROACH = 800;
/** Målets fart till instruktionen; stopp, trafikljus och mål har ingen. */
export const targetKmh = t => (t && !['traffic_signals', 'stop', 'end'].includes(t.kind)) ? kmh(t.v) : null;

/** "Kurva · 25 km/h"; stopp, trafikljus och mål bara med namn. */
export function describeTarget(t, capitalize = true) {
  if (!t) return '';
  const label = kindLabel(t.kind);
  const name = capitalize ? label.charAt(0).toUpperCase() + label.slice(1) : label;
  if (t.kind === 'traffic_signals' || t.kind === 'stop' || t.kind === 'end') return name;
  return `${name} · ${kmh(t.v)} km/h`;
}

/**
 * Vad instruktionen ska säga, oberoende av hur den visas (ring, block,
 * tidslinje eller karta). urgent = gasen ska släppas nu.
 *
 * ctx: { plan, approachDist, phase, freeText }
 *  plan: aktuell plan (eller förhandsvisningens), kan vara null
 *  approachDist: m, för bågen i 'approach' (standard 800)
 *  phase: cuePhase(driveSession.cue, now) – 'release'|'late'|'ack'|'missed'|null
 *  freeText: färdig text för körning utan rutt (freeRoadText(view) i app.js)
 */
export function instruction(view, { plan = null, approachDist = DEFAULT_APPROACH, phase = null, freeText = '' } = {}) {
  const ins = { mode: view.mode, head: '', ringHead: '', dist: null, note: '', eyebrow: '', progress: 0, urgent: false, sub: '', brake: null };
  // UI-06: skälet till broms visas i en egen bricka under instruktionen
  if (view.mode === 'approach' || view.mode === 'coasting') ins.brake = view.brake ?? (view.brakeNeeded ? { reason: 'backe' } : null);
  switch (view.mode) {
    case 'free':
      ins.head = ins.ringHead = plan?.free ? 'Utan rutt' : 'Fri väg';
      ins.eyebrow = ins.head;
      if (!plan?.free) {
        // UI-20: säg vad appen vet om vägen framför (trafikljus, saknad vägdata)
        const s = view.s || 0;
        const nextText = view.next && view.distToNext != null ? `${kindLabel(view.next.kind)} om ${fmtDist(view.distToNext)}` : '';
        const n = freeRoadNote({ state: roadDataAt(plan?.roadData, s), signalDist: nextSignalDist(plan?.signals, s), distToNext: view.distToNext, nextText });
        ins.note = n;
        ins.sub = n ? n.charAt(0).toUpperCase() + n.slice(1) : '';
      }
      if (plan?.free) ins.note = ins.sub = freeText;
      break;
    case 'approach': {
      ins.head = ins.ringHead = 'Släpp om';
      ins.dist = view.distToRelease;
      ins.eyebrow = describeTarget(view.target);
      ins.note = describeTarget(view.target);
      // B-01: tid till släpp, inte sträcka; bågen krymper mot noll
      const t = instrText({ mode: 'approach', distToRelease: view.distToRelease, v: view.v });
      ins.big = t.big; ins.label = t.label; ins.ringNote = ins.note;
      ins.progress = Math.max(0, Math.min(1, view.distToRelease / approachDist));
      if (view.distToNext != null) ins.sub = `Rullar sedan ${fmtDist(Math.max(0, view.distToNext - view.distToRelease))}`;
      break;
    }
    case 'coasting': {
      // UI-18: 'Släpp nu' tills släppet märks; efter 3 s utan reaktion 'Sent – släpp nu'
      const ph = phase;
      const fresh = cueFresh(ph);
      const late = ph === 'late';
      ins.urgent = fresh;
      // UI-23: alla visningar säger samma sak som ringen; rösten säger fortfarande "Släpp gasen"
      ins.head = ins.ringHead = fresh ? (late ? 'Sent – släpp nu' : 'Släpp nu') : 'Rullar';
      ins.dist = view.distToTarget;
      ins.eyebrow = 'Mot ' + describeTarget(view.target, false);
      ins.note = ins.eyebrow;
      ins.sub = 'kvar till målet';
      // UI-05: SLÄPP ensamt, sedan målfarten stor; ringen är fylld hela rullningen,
      // med en båge i lera när farten ligger över rullkurvan (UI-47, se coastDev)
      const t = instrText({ mode: 'coasting', distToTarget: view.distToTarget, fresh, late,
        targetKmh: targetKmh(view.target), targetLabel: view.target ? kindLabel(view.target.kind) : '' });
      ins.big = t.big; ins.label = t.label; ins.ringNote = t.note;
      // Målfarten står redan i big: upprepa den inte i eyebrow
      if (!fresh && targetKmh(view.target) != null) ins.eyebrow = 'Rullar';
      ins.progress = 1;
      break;
    }
    case 'paused':
      ins.head = ins.ringHead = 'Pausad';
      ins.note = ins.sub = PAUSE_TEXT[view.paused] || PAUSE_TEXT.offroute;
      break;
    case 'arrived':
      ins.head = ins.ringHead = 'Framme';
      ins.progress = 1;
      break;
  }
  return ins;
}

/**
 * UI-48: texterna i blocket. Ingen upprepad rubrik vid SLÄPP eller under rullningen, och förloppsraden
 * får en etikett som stämmer i varje läge. Kompakt block (`compact`) visar ingen etikett under raden,
 * så under rullningen och vid sen signal står etiketten som rubrik i stället.
 */
export function blockText(ins, { compact = false } = {}) {
  const cap = t => t ? t[0].toUpperCase() + t.slice(1) : '';
  if (ins.mode === 'coasting' && compact) return { head: cap(ins.label || ''), sub: '', bar: '' };   // "Sent – släpp nu" / "Kurva om 110 m"
  if (ins.urgent) return { head: '', sub: '', bar: ins.label || '' };                       // bara SLÄPP (+ "sent – släpp nu" vid raden)
  if (ins.mode === 'approach') return { head: ins.head, sub: ins.sub, bar: ins.label || '' }; // Släpp om / 8 s / "till släpp"
  // Rullar / → 22 km/h / "kurva om 110 m"; står Rullar redan i eyebrow upprepas den inte
  if (ins.mode === 'coasting') return { head: ins.eyebrow === ins.head ? '' : ins.head, sub: '', bar: ins.label || '' };
  return { head: ins.label || ins.head, sub: ins.sub, bar: '' };
}

/**
 * Den mindre raden under instrLine i släppvyerna (UI-23): målet före släpp,
 * skälet när det brådskar, och vad appen vet om vägen på fri väg / utan rutt
 * (UI-20) eller varför den är pausad. Aldrig "Gasa".
 */
export function instrSub(ins) {
  if (ins.mode === 'approach') return ins.note || '';
  if (ins.mode === 'coasting') return ins.urgent ? (ins.ringNote || '') : '';
  if (ins.mode === 'free' || ins.mode === 'paused') return ins.sub || '';
  return '';
}

/** UI-23: en rad med rubrik och avstånd, samma ord som ringen (canvasvyerna). */
export function instrLine(ins) {
  if (ins.mode === 'approach') return `Släpp om ${ins.big ?? (ins.dist != null ? fmtDist(ins.dist) : '')}`.trim();
  if (ins.mode === 'coasting') {
    if (ins.urgent) return ins.ringHead;
    // Under rullningen står "kurva om 110 m" (eller "110 m kvar") i label
    const note = ins.ringNote || (ins.dist != null ? ins.label : '');
    return note ? `Rullar · ${note}` : 'Rullar';
  }
  return ins.head;   // Fri väg / Utan rutt / Pausad / Framme / ''
}
