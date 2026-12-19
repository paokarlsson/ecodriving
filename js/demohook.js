// Testkrok för skärmbilder: öppnar körvyn i ett fast läge på testvägen.
import { VIEW_OPTIONS } from './profiles.js';

/**
 * Lägen som kroken kan visa. 'release' = "Släpp nu", 'late' = "Sent – släpp nu",
 * 'coasting' = "Rullar", 'over' = "Rullar, för fort mot rullkurvan" (UI-47).
 */
export const DEMO_MODES = Object.freeze(['approach', 'release', 'late', 'coasting', 'over', 'paused', 'arrived']);

/**
 * Testkrok: ?demo=drive&mode=coasting&instr=block&theme=dark.
 * Null om ingen giltig krok. Okända värden ger standardvärden.
 */
export function parseDemoParams(search) {
  let q;
  try { q = new URLSearchParams(search || ''); } catch { return null; }
  if (q.get('demo') !== 'drive') return null;
  const mode = DEMO_MODES.includes(q.get('mode')) ? q.get('mode') : 'approach';
  const instr = VIEW_OPTIONS.instr.includes(q.get('instr')) ? q.get('instr') : null; // null = profilens egen
  const theme = ['light', 'dark'].includes(q.get('theme')) ? q.get('theme') : null;
  return { mode, instr, theme };
}
