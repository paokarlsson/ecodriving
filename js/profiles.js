// Profiler: fordon (bil eller lastbil) och hur körvyn ser ut.
// Ren logik utan DOM, så att den går att testa i Node.
import { G } from './physics.js';

/** Valen i körvyn. Första värdet är standard. */
export const VIEW_OPTIONS = Object.freeze({
  instr: ['ring', 'block', 'tidslinje', 'karta'],
  fart: ['stor', 'liten'],
  nasta: ['nasta', 'lista', 'av'],
  hojd: ['av', 'pa'],
  bilvarden: ['gas', 'allt', 'av'],
  minikarta: ['av', 'pa'],
  matdata: ['av', 'fartkurva', 'gplatta'],
  tema: ['ljust', 'morkt', 'auto'],
});

/** Texter för valen, i den ordning de visas i Anpassa. */
export const VIEW_LABELS = Object.freeze({
  instr: { title: 'Instruktion', ring: 'Ring', block: 'Block', tidslinje: 'Tidslinje', karta: 'Karta' },
  tema: { title: 'Tema', ljust: 'Ljust', morkt: 'Mörkt', auto: 'Efter klockan' },
  fart: { title: 'Fart och gräns', stor: 'Stor', liten: 'Liten' },
  nasta: { title: 'Nästa mål', nasta: 'Bara nästa', lista: 'Lista', av: 'Av' },
  hojd: { title: 'Höjdprofil', av: 'Av', pa: 'På' },
  bilvarden: { title: 'Bilens värden (OBD)', gas: 'Gas och varvtal', allt: 'Allt', av: 'Av' },
  minikarta: { title: 'Liten karta', av: 'Av', pa: 'På' },
  matdata: { title: 'Mätdata', av: 'Av', fartkurva: 'Fartkurva', gplatta: 'G-platta' },
});

export const DEFAULT_VIEW = Object.freeze(Object.fromEntries(
  Object.entries(VIEW_OPTIONS).map(([k, v]) => [k, v[0]])));

/** Fordon. Lastbilen planerar med lägre sidokraft, längre framförhållning och sin egen maxfart. */
export const VEHICLE_DEFAULTS = Object.freeze({
  bil: Object.freeze({ kind: 'bil', name: '', weightT: null, trailer: false, maxKmh: null }),
  lastbil: Object.freeze({ kind: 'lastbil', name: '', weightT: 38, trailer: true, maxKmh: 80 }),
});

export const TRUCK = Object.freeze({
  aLat: 0.15 * G,       // m/s²: högsta sidokraft i kurvor (0,15 g)
  lookahead: 8000,      // m framåt som fartmål beaktas
  approachDist: 1500,   // m kvar till signal då nedräkning visas
  maxKmhChoices: [80, 90],
  weightMin: 3.5,
  weightMax: 64,
});
export const CAR = Object.freeze({ lookahead: 5000, approachDist: 800 });

export const DEFAULT_PROFILES = Object.freeze([
  { id: 'bil', name: 'Bil – vardag', vehicle: { ...VEHICLE_DEFAULTS.bil, name: 'Personbil' },
    view: { ...DEFAULT_VIEW } },
  { id: 'lastbil', name: 'Lastbil – lång tur', vehicle: { ...VEHICLE_DEFAULTS.lastbil, name: 'Lastbil' },
    view: { ...DEFAULT_VIEW, instr: 'tidslinje', fart: 'liten', nasta: 'av', hojd: 'pa', tema: 'auto' } },
  { id: 'kvall', name: 'Kvällskörning', vehicle: { ...VEHICLE_DEFAULTS.bil, name: 'Personbil' },
    view: { ...DEFAULT_VIEW, instr: 'block', bilvarden: 'allt', tema: 'morkt' } },
]);

const pick = (v, list) => (list.includes(v) ? v : list[0]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Fyller i saknade eller ogiltiga värden. Används på allt som läses från lagringen. */
export function normalizeProfile(p = {}) {
  const kind = p.vehicle?.kind === 'lastbil' ? 'lastbil' : 'bil';
  const vd = VEHICLE_DEFAULTS[kind];
  const v = { ...vd, ...(p.vehicle || {}), kind };
  if (kind === 'lastbil') {
    const w = Number(v.weightT);
    v.weightT = Number.isFinite(w) ? clamp(Math.round(w * 2) / 2, TRUCK.weightMin, TRUCK.weightMax) : vd.weightT;
    v.trailer = !!v.trailer;
    v.maxKmh = TRUCK.maxKmhChoices.includes(Number(v.maxKmh)) ? Number(v.maxKmh) : vd.maxKmh;
  } else {
    v.weightT = null; v.trailer = false; v.maxKmh = null;
  }
  v.name = String(v.name || '').slice(0, 40);
  const view = {};
  for (const [k, list] of Object.entries(VIEW_OPTIONS)) view[k] = pick(p.view?.[k], list);
  const name = String(p.name || '').trim().slice(0, 40) || (kind === 'lastbil' ? 'Lastbil' : 'Bil');
  return { id: String(p.id || newId()), name, vehicle: v, view };
}

export function newId() {
  return 'p' + Math.random().toString(36).slice(2, 9);
}

/** Lista med profiler att använda: sparade om de finns, annars standardprofilerna. */
export function loadProfiles(saved) {
  const list = Array.isArray(saved) && saved.length ? saved : DEFAULT_PROFILES;
  const seen = new Set();
  return list.map(normalizeProfile).filter(p => !seen.has(p.id) && seen.add(p.id));
}

export function activeProfile(profiles, id) {
  return profiles.find(p => p.id === id) || profiles[0];
}

export const isTruck = p => p?.vehicle?.kind === 'lastbil';

/** Inställningar för fartmålen med fordonets gränser inlagda. */
export function vehicleSettings(profile, settings) {
  if (!isTruck(profile)) return { ...settings, lookahead: CAR.lookahead, approachDist: CAR.approachDist, maxKmh: null };
  return {
    ...settings,
    aLat: Math.min(settings.aLat, TRUCK.aLat),
    lookahead: TRUCK.lookahead,
    approachDist: TRUCK.approachDist,
    maxKmh: profile.vehicle.maxKmh,
  };
}

/** Hastighetsgränser per ruttpunkt, aldrig över fordonets maxfart. Okända gränser lämnas. */
export function capLimits(limits, maxKmh) {
  if (!maxKmh || !limits) return limits;
  return limits.map(l => (l == null ? l : Math.min(l, maxKmh)));
}

/**
 * Typvärden för rullningen. En tung lastbil rullar längre än en bil:
 * rullmotståndet är ungefär detsamma per kilo, luftmotståndet delas på
 * en mycket större massa. A = rull + motorbroms, C = ½·ρ·CdA / m.
 */
export function vehicleModel(base, profile) {
  if (!isTruck(profile)) return base;
  const m = profile.vehicle.weightT * 1000;
  const cdA = profile.vehicle.trailer ? 6.5 : 5.5;  // m²
  const A = 0.06 + 1.2 / profile.vehicle.weightT;   // m/s²: rull (~0,006 g) + motorbroms
  const C = 0.5 * 1.2 * cdA / m;
  return { A: Math.round(A * 1000) / 1000, C: Math.round(C * 1e7) / 1e7 };
}

/** Nyckel för inlärda rullningar: bil och lastbil lär sig var för sig. */
export function coastKeyFor(profile) {
  return isTruck(profile) ? 'truck' : 'car';
}

/** Ljust eller mörkt just nu. "Efter klockan": mörkt kl. 20–06. */
export function resolveTheme(tema, date = new Date()) {
  if (tema === 'morkt') return 'dark';
  if (tema === 'auto') { const h = date.getHours(); return h >= 20 || h < 6 ? 'dark' : 'light'; }
  return 'light';
}

/** Kort beskrivning av fordonet: "Lastbil · 38 t · släp · 80 km/h". */
export function describeVehicle(profile) {
  const v = profile.vehicle;
  if (!isTruck(profile)) return v.name || 'Personbil';
  const w = String(v.weightT).replace('.', ',');
  return [v.name || 'Lastbil', `${w} t`, v.trailer ? 'släp' : null, `max ${v.maxKmh} km/h`].filter(Boolean).join(' · ');
}

/** Kort beskrivning av körvyn: "Ring · bara nästa mål · ljust". */
export function describeView(view) {
  const L = VIEW_LABELS;
  const parts = [L.instr[view.instr]];
  if (view.nasta === 'nasta') parts.push('nästa mål');
  if (view.nasta === 'lista') parts.push('lista framåt');
  if (view.hojd === 'pa') parts.push('höjdprofil');
  if (view.minikarta === 'pa') parts.push('liten karta');
  if (view.matdata !== 'av') parts.push(L.matdata[view.matdata].toLowerCase());
  parts.push(L.tema[view.tema].toLowerCase());
  return parts.join(' · ');
}

/** Kort text för brickan i körvyn: "38 t · släp". */
export function truckChip(profile) {
  if (!isTruck(profile)) return '';
  const w = String(profile.vehicle.weightT).replace('.', ',');
  return profile.vehicle.trailer ? `${w} t · släp` : `${w} t`;
}

/**
 * Storlek på instruktionen efter det utrymme som blir över när modulerna
 * fått sitt (px). Ringen är kvadratisk, blocket väljer sifferstorlek.
 */
export function instrSize(kind, avail, { truck = false, width = 342 } = {}) {
  const a = Math.max(0, avail);
  if (kind === 'ring') {
    const d = Math.round(clamp(Math.min(a - 8, width), 140, 300));
    return { d, dist: Math.round(d * 0.2), head: Math.round(d * 0.09), sub: Math.max(14, Math.round(d * 0.055)) };
  }
  if (kind === 'block') {
    let num = a >= 420 ? 96 : a >= 330 ? 72 : a >= 250 ? 56 : 40;
    if (truck) num = Math.min(num, 80);
    return { num, head: num >= 72 ? 40 : num >= 56 ? 32 : 26, unit: Math.round(num * 0.4), sub: a >= 300 };
  }
  return {};
}

/**
 * Mål längs vägen framåt som rader: avstånd från nuvarande läge.
 * targets ska vara sorterade på s.
 */
export function upcoming(targets, s, { n = 3, within = 8000 } = {}) {
  const out = [];
  for (const t of targets || []) {
    if (t.s <= s + 2) continue;
    if (t.s - s > within || out.length >= n) break;
    out.push({ target: t, dist: t.s - s });
  }
  return out;
}

/**
 * Tidslinjen: mål som andel (0 = bilen, 1 = skalans slut) och, om gasen
 * ska släppas, var rullningen börjar. Skala 2 km för bil, 5 km för lastbil.
 */
export function timeline(targets, s, { truck = false, releaseS = null, coastTo = null } = {}) {
  const scale = truck ? 5000 : 2000;
  const marks = upcoming(targets, s, { n: 4, within: scale }).map(u => ({ ...u, f: u.dist / scale }));
  let coast = null;
  if (coastTo != null) {
    const a = releaseS == null ? 0 : clamp((releaseS - s) / scale, 0, 1);
    const b = clamp((coastTo - s) / scale, 0, 1);
    if (b > a) coast = { from: a, to: b };
  }
  return { scale, marks, coast };
}
