// Bränslemodell ur OBD (bränsleflöde i l/h): flödet som håller farten på plan
// väg, extra flöde för acceleration och tomgång. Används för att räkna vad
// en rullning sparar och för backen som bilen känner den.
import { G } from './physics.js';

export const LEARN = {
  binKmh: 10,         // inlärning per 10 km/h
  steadyA: 0.15,      // m/s²: jämn fart
  learnRate: 0.08,    // vikt för nytt värde (glidande medel)
  minCount: 5,        // så många mätningar innan ett fack gäller
};

/**
 * Värdet för farten ur inlärda fack {"50": {p, n}}, mellan facken linjärt;
 * med ett fack följer det typvärdets form, utan fack är det typvärdet.
 */
function fromBins(bins, kmh, typical) {
  const pts = Object.entries(bins)
    .filter(([, b]) => b.n >= LEARN.minCount)
    .map(([k, b]) => [Number(k), b.p]).sort((a, b) => a[0] - b[0]);
  if (!pts.length) return { x: typical(kmh), learned: false };
  if (pts.length === 1) return { x: pts[0][1] + (typical(kmh) - typical(pts[0][0])), learned: true };
  let i = 0;
  while (i < pts.length - 2 && kmh > pts[i + 1][0]) i++;
  const [k0, p0] = pts[i], [k1, p1] = pts[i + 1];
  const t = (kmh - k0) / (k1 - k0);
  const lo = Math.min(p0, p1) * 0.5;
  return { x: Math.max(lo, p0 + t * (p1 - p0)), learned: true };
}

/** Glidande medel in i ett fack. */
function toBin(bins, kmh, value) {
  const k = String(Math.round(kmh / LEARN.binKmh) * LEARN.binKmh);
  const b = bins[k] || { p: value, n: 0 };
  b.p = b.n ? b.p + Math.max(LEARN.learnRate, 1 / (b.n + 1)) * (value - b.p) : value;
  b.n++;
  bins[k] = b;
}

// Motorn behöver ungefär effekten
// (rullmotstånd + acceleration + backe) · fart, och bränslet följer effekten.
export const FUEL = {
  q: 0.5,          // l/h per (m/s² · m/s), typvärde (bensin, ca 1 500 kg; körlogg 2026-11-28)
  idle: 1.1,       // l/h tomgång, typvärde
  overIdle: 0.5,   // l/h utöver tomgången när bilen rullar med gas (högre varv)
  maxGrade: 0.02,  // brantare än så (enligt höjddatan) lärs inte flödet för farten
};

export class FuelModel {
  /** json: sparad modell; coast: rullmodellen {A, C} (rullmotståndet som ska övervinnas). */
  constructor(json = null, coast = null) {
    this.bins = { ...(json?.bins || {}) };     // flöde (l/h) som håller farten på plan väg
    this.q = json?.q ?? null;
    this.qN = json?.qN ?? 0;
    this.idle = json?.idle ?? null;
    this.idleN = json?.idleN ?? 0;
    this.A = coast?.A ?? 0.2;
    this.C = coast?.C ?? 0.00025;
  }

  idleLh() { return this.idleN >= 3 ? this.idle : FUEL.idle; }
  qLh() { return this.qN >= LEARN.minCount ? this.q : FUEL.q; }

  /** Typvärde: flödet som håller farten på plan väg (l/h). */
  typical(kmh) {
    const v = kmh / 3.6;
    return this.idleLh() + FUEL.overIdle + this.qLh() * (this.A + this.C * v * v) * v;
  }

  level(kmh) { return fromBins(this.bins, kmh, k => this.typical(k)); }
  extra(kmh, a) { return this.qLh() * a * Math.max(0, kmh) / 3.6; }

  /** Flödet (l/h) för att hålla farten kmh i lutningen grade, aldrig under 0. */
  holdLh(kmh, grade = 0) {
    return Math.max(0, this.level(kmh).x + this.extra(kmh, G * (grade || 0)));
  }

  /** Tomgång: bilen står still med motorn igång. */
  learnIdle(lh) {
    if (lh == null || !(lh > 0.2) || lh > 4) return;
    this.idle = this.idleN ? this.idle + Math.max(LEARN.learnRate, 1 / (this.idleN + 1)) * (lh - this.idle) : lh;
    this.idleN++;
  }

  /**
   * En mätning med gas (pedal eller farthållare, inte avstängt bränsle): fart
   * (km/h), acceleration (m/s²), flöde (l/h), lutning. Jämn fart lär flödet för
   * farten, omräknat till plan väg; tydlig acceleration lär q.
   */
  learn(kmh, a, lh, grade = 0) {
    if (kmh == null || a == null || lh == null || !Number.isFinite(a) || !Number.isFinite(lh) || kmh < 20 || lh <= 0) return;
    const gr = grade || 0;
    const aEff = a + G * gr;
    if (Math.abs(a) < LEARN.steadyA && Math.abs(gr) <= FUEL.maxGrade) {
      const flat = lh - this.extra(kmh, G * gr);
      if (flat > this.idleLh() * 0.5) toBin(this.bins, kmh, flat);
    } else if (aEff > 0.4) {
      const extra = lh - this.level(kmh).x;
      if (extra <= 0) return;
      const q = Math.max(0.15, Math.min(2, extra / (aEff * kmh / 3.6)));
      this.q = this.qN ? this.q + Math.max(LEARN.learnRate, 1 / (this.qN + 1)) * (q - this.q) : q;
      this.qN++;
    }
  }

  /**
   * Backen (m/s², g·lutning) ur en mätning med gas: det flöde som inte går
   * till farten på plan väg eller till accelerationen a går till backen.
   */
  hillWithGas(kmh, a, lh) {
    const v = kmh / 3.6;
    if (v < 5 || lh == null) return null;
    return (lh - this.level(kmh).x) / (this.qLh() * v) - a;
  }

  /** Backen ur en rullning: inbromsningen utöver rullmodellen. */
  hillCoasting(kmh, a) {
    const v = kmh / 3.6;
    return -a - (this.A + this.C * v * v);
  }

  toJSON() { return { bins: this.bins, q: this.q, qN: this.qN, idle: this.idle, idleN: this.idleN }; }
}
