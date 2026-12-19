// B-04: fart mot momentan bränsleförbrukning ur alla sparade körningar.
// Ren logik utan DOM; ritas i js/fuelcurvegraph.js.
import { SAMPLE_FIELDS } from './logbook.js';

export const CURVE = { binKmh: 10, minKmh: 10, maxKmh: 150, minN: 5, maxL100: 40 };

/**
 * Fack per 10 km/h ur loggarnas rader: [{kmh, l100, lh, n}] i stigande fart,
 * bara fack med n >= minN. Fart = obdKmh i första hand, annars GPS-fart.
 * l/100 km = medelflödet delat med medelfarten i facket. Rullning med
 * avstängt bränsle (fuelCut) räknas med.
 */
export function fuelCurve(logs, opt = CURVE) {
  const iK = SAMPLE_FIELDS.indexOf('kmh'), iO = SAMPLE_FIELDS.indexOf('obdKmh'),
    iF = SAMPLE_FIELDS.indexOf('fuelLh');
  const bins = new Map();
  for (const log of logs || []) for (const r of (log?.rows || [])) {
    if (!Array.isArray(r)) continue;
    const kmh = Number.isFinite(r[iO]) ? r[iO] : r[iK];
    const lh = r[iF];
    if (!Number.isFinite(kmh) || !Number.isFinite(lh) || lh < 0) continue;
    if (kmh < opt.minKmh || kmh > opt.maxKmh) continue;
    const k = Math.round(kmh / opt.binKmh) * opt.binKmh;
    const b = bins.get(k) || { sumLh: 0, sumKmh: 0, n: 0 };
    b.sumLh += lh; b.sumKmh += kmh; b.n++; bins.set(k, b);
  }
  return [...bins.entries()].filter(([, b]) => b.n >= opt.minN).sort((a, b) => a[0] - b[0])
    .map(([k, b]) => {
      const lh = b.sumLh / b.n, v = b.sumKmh / b.n;
      return { kmh: k, lh, l100: Math.min(opt.maxL100, lh / v * 100), n: b.n };
    });
}

/** Antal körningar som har minst en rad med bränsleflöde. */
export function fuelTrips(logs) {
  const i = SAMPLE_FIELDS.indexOf('fuelLh');
  return (logs || []).filter(l => (l?.rows || []).some(r => Array.isArray(r) && Number.isFinite(r[i]))).length;
}

const dec1 = x => x.toFixed(1).replace('.', ',');

/** Text för skärmläsare: "50 km/h: 5,8 l/100 km; 70 km/h: 6,1 l/100 km". */
export function fuelCurveLabel(pts) {
  if (!pts?.length) return '';
  return 'Förbrukning efter fart: ' + pts.map(p => `${p.kmh} km/h: ${dec1(p.l100)} l/100 km`).join('; ');
}
