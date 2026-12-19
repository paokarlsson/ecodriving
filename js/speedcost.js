// B-05: vad det sparar att köra 10 km/h långsammare och vad det kostar att köra 10 km/h fortare.
// Bygger på bränslemodellens flöde på plan väg (FuelModel.holdLh), samma kurva som B-04 ska rita.
// Ren logik utan DOM; anroparen bygger FuelModel (js/screens/prefs.js).

export const SPEED_COST = { stepKmh: 10, priceKrL: 18, choices: [70, 80, 90, 100, 110, 120], defaultKmh: 110 };

/** l/100 km på plan väg vid farten kmh. */
export function l100(fm, kmh) { return fm.holdLh(kmh, 0) / kmh * 100; }

/**
 * fm: FuelModel; kmh: farten man kör nu; maxKmh: fordonets högsta fart (lastbil) eller null.
 * -> { kmh, l100, learned, lower: {kmh, dL100, kr100, min100} | null, higher: {...} | null }
 * dL100 > 0 = mer bränsle vid den andra farten. min100 = minuter per 100 km (+ = längre tid).
 */
export function speedCost(fm, kmh, { step = SPEED_COST.stepKmh, price = SPEED_COST.priceKrL, maxKmh = null } = {}) {
  const base = l100(fm, kmh);
  const at = k => {
    if (k < 30 || (maxKmh != null && k > maxKmh)) return null;
    const d = l100(fm, k) - base;
    return { kmh: k, dL100: d, kr100: d * price, min100: 6000 / k - 6000 / kmh };
  };
  return { kmh, l100: base, learned: fm.level(kmh).learned, lower: at(kmh - step), higher: at(kmh + step) };
}

/** Raderna som visas (svenska, decimalkomma). Ingen tydlig skillnad (|dL100| < 0,05) ger egen text. */
export function speedCostText(r) {
  const n = (x, d = 1) => Math.abs(x).toFixed(d).replace('.', ',');
  const lines = [];
  if (r.lower) lines.push(r.lower.dL100 < -0.05
    ? `${r.kmh} → ${r.lower.kmh} km/h sparar ca ${n(r.lower.dL100)} l/100 km (${Math.round(-r.lower.kr100)} kr) men tar ${n(r.lower.min100, 0)} min längre per 100 km.`
    : `${r.kmh} → ${r.lower.kmh} km/h: ingen tydlig skillnad i bränsle.`);
  if (r.higher) lines.push(r.higher.dL100 > 0.05
    ? `${r.kmh} → ${r.higher.kmh} km/h kostar ca ${n(r.higher.dL100)} l/100 km (${Math.round(r.higher.kr100)} kr) och sparar ${n(r.higher.min100, 0)} min per 100 km.`
    : `${r.kmh} → ${r.higher.kmh} km/h: ingen tydlig skillnad i bränsle.`);
  return lines;
}

const NOUN = { bil: 'bilen', lastbil: 'lastbilen', ovriga: 'fordonet' };

/**
 * Typvärdena i bränslemodellen gäller en bensinbil (js/fuelmodel.js). För lastbil och övriga
 * visas siffror först när appen lärt sig fordonet med OBD-dosan; annars blev det bilsiffror.
 */
export function speedCostShown(learned, kind = 'bil') { return learned || kind === 'bil'; }

/** Källan: inlärt med OBD-dosan eller typvärden; kind = fordonet (bil, lastbil, ovriga). */
export function speedCostSource(learned, kind = 'bil', price = SPEED_COST.priceKrL) {
  const noun = NOUN[kind] || NOUN.ovriga;
  if (!speedCostShown(learned, kind))
    return `Typvärden finns bara för personbil. Kör med OBD-dosan så lär sig appen ${noun} och visar vad farten kostar.`;
  return (learned ? `Bygger på det appen lärt sig om ${noun} med OBD-dosan` : 'Typvärden för en bensinbil; blir exaktare med OBD-dosa')
    + `. Plan väg, ${price} kr/l.`;
}
