// Korta sammanfattningar för raderna på Inställningars huvudsida, och
// återställning av körstilen. Utan DOM, så att det går att testa i node.
import { DEFAULT_SETTINGS } from './store.js';

const dec = (v, n) => v.toFixed(n).replace('.', ',');

/** Kurvkänsla för sidokraften i g. */
export const curveWord = g => (g < 0.2 ? 'mjukt' : g <= 0.28 ? 'lagom' : 'sportigt');

/** Fordonet, t.ex. "Lastbil · 40 t · släp · 80 km/h". v = profile().vehicle. */
export function vehicleSummary(v, names) {
  const base = names[v.kind] || 'Personbil';
  if (v.kind !== 'lastbil') return base;
  const w = Number(v.weightT);
  return `${base} · ${dec(w, Number.isInteger(w) ? 0 : 1)} t${v.trailer ? ' · släp' : ''} · ${v.maxKmh} km/h`;
}

export const soundSummary = s => (s.voice ? 'Röst och ton' : 'Bara ton');

export const styleSummary = s => `Marginal ${dec(s.marginS, 1)} s · kurvor ${curveWord(s.aLat / 9.81)}`;

/** OBD-dosans status, med samma ord som OBD-kortets rubrik. ble = Web Bluetooth finns (UI-32). */
export function obdStatusSummary({ saved, state, name, ble = true }) {
  if (!ble && !saved) return 'Kräver Chrome på Android';
  const n = saved?.name || name || 'OBD-dosa';
  if (state === 'connected') return `${n} · ansluten`;
  if (state === 'connecting' || state === 'testing') return `${n} · ansluter…`;
  if (state === 'lost') return `${n} · tappad`;
  return saved ? `${n} · inte ansluten` : 'Ingen dosa ansluten';
}

/** Körstilens inställningar. Rösten hör till Ljud och röst och återställs inte. */
export const STYLE_KEYS = ['marginS', 'aLat', 'giveWayKmh', 'roundaboutKmh'];
export const resetStyle = s => ({ ...s, ...Object.fromEntries(STYLE_KEYS.map(k => [k, DEFAULT_SETTINGS[k]])) });
export const isStyleDefault = s => STYLE_KEYS.every(k => s[k] === DEFAULT_SETTINGS[k]);
