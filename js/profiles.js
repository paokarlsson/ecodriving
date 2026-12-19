// Profiler: fordon och hur körvyn ser ut. Varje fordon (personbil,
// lastbil, övriga) har en profil med samma id som fordonet; vilket fordon
// som används väljs första gången och byts under Inställningar.
// Ren logik utan DOM, så att den går att testa i Node.
import { G } from './physics.js';
// Cirkulär med drive/parts.js men säker: båda använder bara varandras exporter i funktioner.
import { instrPart } from './drive/parts.js';

/** Valen i körvyn. Första värdet är standard. */
export const VIEW_OPTIONS = Object.freeze({
  instr: ['ring', 'tidslinje', 'karta', 'matare', 'zonkurva', 'slappljus'],
  fart: ['stor', 'liten'],
  nasta: ['nasta', 'lista', 'av'],
  hojd: ['av', 'pa'],
  bilvarden: ['gas', 'allt', 'av'],
  minikarta: ['av', 'pa'],
  matdata: ['av', 'fartkurva', 'gplatta'],
});

/** Texter för valen, i den ordning de visas i Anpassa. */
export const VIEW_LABELS = Object.freeze({
  instr: { title: 'Instruktion', ring: 'Stor', tidslinje: 'Tidslinje', karta: 'Karta', matare: 'Fartmätare', zonkurva: 'Rullkurva', slappljus: 'Släppljus' },
  fart: { title: 'Fart och gräns', stor: 'Stor', liten: 'Liten' },
  nasta: { title: 'Nästa mål', nasta: 'Bara nästa', lista: 'Lista', av: 'Av' },
  hojd: { title: 'Höjdprofil', av: 'Av', pa: 'På' },
  bilvarden: { title: 'Värden', gas: 'Gas och varvtal', allt: 'Rutor', av: 'Av' },
  minikarta: { title: 'Liten karta', av: 'Av', pa: 'På' },
  matdata: { title: 'Mätdata', av: 'Av', fartkurva: 'Fartkurva', gplatta: 'G-platta' },
});

/** UI-23: visningarna i svepet och prickarna; övriga väljs i Anpassa. */
export const SWIPE_INSTR = Object.freeze(['ring', 'slappljus', 'karta']);

/**
 * Visningen i svepet före eller efter cur (dir = 1 eller -1), runt om. Används
 * när föraren byter instruktion under körningen. Är cur inte med i svepet
 * (t.ex. tidslinje eller rullkurva) börjar svepet om.
 */
export function nextInstr(cur, dir = 1) {
  const list = SWIPE_INSTR, i = list.indexOf(cur);
  if (i < 0) return dir < 0 ? list[list.length - 1] : list[0];
  return list[(i + (dir < 0 ? list.length - 1 : 1)) % list.length];
}

/** UI-38: tryck på prickarna. Vänster halva går till förra visningen, höger halva till nästa. Tangentbord/okänd position: nästa. */
export function dotsDir(x, width) {
  if (!(width > 0) || !Number.isFinite(x)) return 1;
  return x < width / 2 ? -1 : 1;
}

/**
 * Fälten som går att visa i rutorna (Värden → Rutor). obd: värdet kommer
 * från OBD-dosan och visas som – utan den. short: kortare etikett i rutan. Ordningen är den i väljaren.
 */
export const FIELDS = Object.freeze({
  gas: { label: 'Gas', obd: true },
  bransle: { label: 'Bränsle', obd: true },
  varvtal: { label: 'Varvtal', obd: true },
  last: { label: 'Motorlast', obd: true },
  kylvatska: { label: 'Kylvätska', obd: true },
  sparat: { label: 'Sparat', obd: true },
  lutning: { label: 'Lutning', short: 'Lutn.', obd: false },
  snitt: { label: 'Snittfart', short: 'Snitt', obd: false },
  tid: { label: 'Körtid', short: 'Tid', obd: false },
  kord: { label: 'Körd sträcka', short: 'Sträcka', obd: false },
});
export const FIELD_IDS = Object.freeze(Object.keys(FIELDS));
export const DEFAULT_FIELDS = Object.freeze(['gas', 'bransle', 'varvtal']);
/** UI-31: standardrutorna när ingen OBD-dosa har anslutits. */
export const NO_OBD_FIELDS = Object.freeze(['snitt', 'tid', 'lutning']);
/** Högst så många rutor på en rad. */
export const MAX_FIELDS = 4;

/** Rutornas fält: kända, utan dubbletter, högst MAX_FIELDS. Saknas listan används standard. */
export function normalizeFields(list) {
  if (!Array.isArray(list)) return [...DEFAULT_FIELDS];
  const out = [];
  for (const f of list) if (FIELDS[f] && !out.includes(f) && out.length < MAX_FIELDS) out.push(f);
  return out;
}

/**
 * UI-31: Värden som de faktiskt visas. Utan dosa blir 'gas' till rutor och orörda
 * standardfält byts mot fält som fungerar utan dosa. needsObd: något synligt fält kräver dosa.
 * Det som lagras i profilen ändras inte.
 */
export function shownValues(view, hasObd) {
  let mode = view?.bilvarden || 'gas';
  let falt = normalizeFields(view?.falt);
  if (!hasObd && mode !== 'av') {
    if (mode === 'gas') mode = 'allt';
    if (falt.join() === DEFAULT_FIELDS.join()) falt = [...NO_OBD_FIELDS];
  }
  const needsObd = mode !== 'av' && !hasObd && falt.some(f => FIELDS[f].obd);
  return { mode, falt, needsObd };
}

export const DEFAULT_VIEW = Object.freeze({
  ...Object.fromEntries(Object.entries(VIEW_OPTIONS).map(([k, v]) => [k, v[0]])),
  falt: DEFAULT_FIELDS,
});

/** Fordonen som går att välja, i den ordning de visas. */
export const VEHICLE_KINDS = Object.freeze(['bil', 'lastbil', 'ovriga']);
export const VEHICLE_NAMES = Object.freeze({ bil: 'Personbil', lastbil: 'Lastbil', ovriga: 'Övriga' });

/**
 * Fordon. Lastbilen planerar med lägre sidokraft, längre framförhållning och
 * sin egen maxfart. Övriga (skåpbil, husbil, buss …) planerar som en bil men
 * lär sig sina rullningar för sig.
 */
export const VEHICLE_DEFAULTS = Object.freeze({
  bil: Object.freeze({ kind: 'bil', name: '', weightT: null, trailer: false, maxKmh: null }),
  lastbil: Object.freeze({ kind: 'lastbil', name: '', weightT: 38, trailer: true, maxKmh: 80 }),
  ovriga: Object.freeze({ kind: 'ovriga', name: '', weightT: null, trailer: false, maxKmh: null }),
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

/** En profil per fordon. id = fordonet. */
export const DEFAULT_PROFILES = Object.freeze([
  { id: 'bil', name: 'Personbil', vehicle: { ...VEHICLE_DEFAULTS.bil, name: 'Personbil' },
    view: { ...DEFAULT_VIEW, falt: [...DEFAULT_FIELDS] } },
  { id: 'lastbil', name: 'Lastbil', vehicle: { ...VEHICLE_DEFAULTS.lastbil, name: 'Lastbil' },
    view: { ...DEFAULT_VIEW, instr: 'ring', fart: 'liten', nasta: 'av', hojd: 'pa', falt: [...DEFAULT_FIELDS] } },
  { id: 'ovriga', name: 'Övriga', vehicle: { ...VEHICLE_DEFAULTS.ovriga, name: 'Övrigt fordon' },
    view: { ...DEFAULT_VIEW, falt: [...DEFAULT_FIELDS] } },
]);

export const isVehicleKind = k => VEHICLE_KINDS.includes(k);

/** UI-48: Block är en del av Stor (nyckeln ring); gamla sparade värden flyttas dit. */
export const normalizeInstr = v => (v === 'block' ? 'ring' : v);

const pick = (v, list) => (list.includes(v) ? v : list[0]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Fyller i saknade eller ogiltiga värden. Används på allt som läses från lagringen. */
export function normalizeProfile(p = {}) {
  const kind = isVehicleKind(p.vehicle?.kind) ? p.vehicle.kind : 'bil';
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
  const src = { ...(p.view || {}), instr: normalizeInstr(p.view?.instr) };
  for (const [k, list] of Object.entries(VIEW_OPTIONS)) view[k] = pick(src[k], list);
  view.falt = normalizeFields(p.view?.falt);
  const name = String(p.name || '').trim().slice(0, 40) || VEHICLE_NAMES[kind];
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

const defaultFor = kind => normalizeProfile(DEFAULT_PROFILES.find(p => p.id === kind));

/**
 * Exakt en profil per fordon, i ordningen VEHICLE_KINDS. En sparad profil
 * används för sitt fordon om den har fordonets id och rätt sorts fordon.
 */
export function vehicleProfiles(saved) {
  const list = Array.isArray(saved) ? saved.map(normalizeProfile) : [];
  return VEHICLE_KINDS.map(kind =>
    list.find(p => p.id === kind && p.vehicle.kind === kind) || defaultFor(kind));
}

/**
 * Äldre versioner hade fria profiler (t.ex. "Bil – vardag", "Kvällskörning")
 * och en vald profil. Den valda profilen blir sitt fordons profil, och
 * fordonet blir det valda. För övriga fordon behålls en profil med samma
 * sorts fordon om det finns någon, annars standard.
 */
export function migrateProfiles(saved, activeId) {
  const list = loadProfiles(saved);
  const active = activeProfile(list, activeId);
  const vehicle = active.vehicle.kind;
  const profiles = VEHICLE_KINDS.map(kind => {
    const src = kind === vehicle ? active
      : list.find(p => p.id === kind && p.vehicle.kind === kind) || list.find(p => p.vehicle.kind === kind);
    return src ? normalizeProfile({ ...src, id: kind, name: VEHICLE_NAMES[kind] }) : defaultFor(kind);
  });
  return { vehicle, profiles };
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

/** Nyckel för inlärda rullningar: varje sorts fordon lär sig för sig. */
export function coastKeyFor(profile) {
  const kind = profile?.vehicle?.kind;
  return kind === 'lastbil' ? 'truck' : kind === 'ovriga' ? 'other' : 'car';
}

/** Teman att välja under Inställningar. Första är standard. */
export const THEMES = Object.freeze([['system', 'Matcha system'], ['ljust', 'Ljust'], ['morkt', 'Mörkt']]);

/** Ljust eller mörkt: valt tema, eller telefonens läge med "Matcha system". */
export function resolveTheme(tema, systemDark = false) {
  if (tema === 'morkt') return 'dark';
  if (tema === 'ljust') return 'light';
  return systemDark ? 'dark' : 'light';
}

/** Kort beskrivning av fordonet: "Lastbil · 38 t · släp · 80 km/h". */
export function describeVehicle(profile) {
  const v = profile.vehicle;
  if (!isTruck(profile)) return v.name || (v.kind === 'ovriga' ? 'Övrigt fordon' : 'Personbil');
  const w = String(v.weightT).replace('.', ',');
  return [v.name || 'Lastbil', `${w} t`, v.trailer ? 'släp' : null, `max ${v.maxKmh} km/h`].filter(Boolean).join(' · ');
}

/** Kort beskrivning av körvyn: "Ring · nästa mål · höjdprofil". */
export function describeView(view) {
  const L = VIEW_LABELS;
  const parts = [L.instr[view.instr]];
  if (view.nasta === 'nasta') parts.push('nästa mål');
  if (view.nasta === 'lista') parts.push('lista framåt');
  if (view.hojd === 'pa') parts.push('höjdprofil');
  if (view.minikarta === 'pa') parts.push('liten karta');
  if (view.matdata !== 'av') parts.push(L.matdata[view.matdata].toLowerCase());
  return parts.join(' · ');
}

/** Kort text för brickan i körvyn: "38 t · släp". */
export function truckChip(profile) {
  if (!isTruck(profile)) return '';
  const w = String(profile.vehicle.weightT).replace('.', ',');
  return profile.vehicle.trailer ? `${w} t · släp` : `${w} t`;
}

/** UI-48: Stor visar ringen, men blocket när höjden är liten (under 170 px, där ringen annars blir kompakt) eller i liggande helskärm. */
export function bigLayout(avail, { focus = false, width = 342 } = {}) {
  if (avail < 170) return 'block';
  if (focus && width > avail * 1.6) return 'block';
  return 'ring';
}

/**
 * Storlek på instruktionen efter det utrymme som blir över när modulerna
 * fått sitt (px). Ringen är kvadratisk, blocket väljer sifferstorlek.
 */
export function instrSize(kind, avail, { truck = false, width = 342 } = {}) {
  const a = Math.max(0, avail);
  if (kind === 'ring') {
    // Litet utrymme (många moduler på): en liten ring med texten bredvid,
    // i stället för en ring så liten att texten inuti inte går att läsa
    if (a < 170) {
      const d = Math.round(clamp(a - 8, 48, 160));
      return { d, dist: a >= 130 ? 40 : a >= 100 ? 32 : 26, head: 15, sub: 13, note: a >= 80, compact: true };
    }
    const d = Math.round(Math.max(140, Math.min(a - 8, width)));
    return { d, dist: Math.round(d * 0.2), head: Math.round(d * 0.09), sub: Math.max(14, Math.round(d * 0.055)), note: true, compact: false };
  }
  if (kind === 'block') {
    // Litet utrymme (många moduler på): rubrik och siffra på en rad, så att
    // blocket inte växer ut över modulerna under
    if (a < 170) {
      const n = a >= 130 ? 36 : 28;
      return { num: n, head: n, unit: Math.round(n * 0.55), sub: false, compact: true };
    }
    let num = a >= 420 ? 96 : a >= 330 ? 72 : a >= 250 ? 56 : 40;
    if (truck) num = Math.min(num, 80);
    return { num, head: num >= 72 ? 40 : num >= 56 ? 32 : 26, unit: Math.round(num * 0.4), sub: a >= 300, compact: false };
  }
  return {};
}

/**
 * UI-43: krymp blockets siffra så att raden ryms i bredden (stor text, smal skärm).
 * textW = uppmätt bredd vid num px, maxW = tillgänglig bredd, ratio = enhet/siffra.
 * Tom eller dold rad (maxW 0) och rad som redan ryms ger num oförändrad.
 */
export function fitBlockNum(num, textW, maxW, min = 28, ratio = 0.4) {
  if (!(textW > maxW) || !(maxW > 0)) return { num, unit: Math.round(num * ratio) };
  const n = Math.max(min, Math.floor(num * maxW / textW));
  return { num: n, unit: Math.round(n * ratio) };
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

/** Målet efter det som visas, om det ligger högst gap m efter det (annars null). shown = null: räknat från s. */
export function nextAfter(ups, shown, s, gap = 1000) {
  const after = (ups || []).find(u => !shown || u.target.s > shown.s + 1);
  if (!after) return null;
  const from = shown ? Math.max(shown.s, s) : s;
  return after.target.s - from <= gap ? after : null;
}

/**
 * Etiketter för tidslinjen: mål i rad med samma text slås ihop till en
 * etikett (vid det närmaste) som visar alla avstånd. marks är sorterade
 * närmast först; label(target) ger etikettens text.
 */
export function groupMarks(marks, label) {
  const out = [];
  for (const m of marks) {
    const text = label(m.target);
    const last = out[out.length - 1];
    if (last && last.text === text) last.marks.push(m);
    else out.push({ text, marks: [m] });
  }
  return out;
}

/**
 * Lodräta lägen (px, 0 = överkant) för etiketter så att de inte överlappar
 * och inte hamnar utanför höjden h. want är önskade lägen, närmast bilen
 * (längst ner) först. Etiketter som inte får plats blir null.
 */
export function placeLabels(want, h, gap) {
  const fit = Math.max(1, Math.floor(Math.max(0, h) / gap) + 1);
  const ys = [];
  let prev = Infinity;
  for (let i = 0; i < want.length && i < fit; i++) {
    const y = Math.min(want[i], prev - gap);
    ys.push(y);
    prev = y;
  }
  // Det som trycktes ovanför kanten skjuts tillbaka nedåt
  let below = -Infinity;
  for (let i = ys.length - 1; i >= 0; i--) {
    ys[i] = Math.max(ys[i], 0, below + gap);
    below = ys[i];
  }
  return want.map((_, i) => (i < ys.length ? ys[i] : null));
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

// ---------- Redigera körvyn under körningen ----------
// Pennan i körvyn: delar tas bort, läggs till och byts direkt på skärmen.
// Funktionerna ger en ny körvy och ändrar inte den gamla.

/** Delar som går att ta bort och lägga till, med värdet när delen är av. */
export const EDIT_PARTS = Object.freeze(['nasta', 'hojd', 'bilvarden', 'minikarta', 'matdata']);

/** Delen tas bort (blir Av). Instruktionen och farten går inte att ta bort. */
export function removePart(view, key) {
  if (!EDIT_PARTS.includes(key)) return view;
  return { ...view, [key]: 'av' };
}

/** Delen byts till sitt nästa val (hoppar över Av), t.ex. Bara nästa → Lista. */
export function swapPart(view, key) {
  const list = VIEW_OPTIONS[key];
  if (!list) return view;
  const opts = list.filter(o => o !== 'av');
  if (opts.length < 2) return view;
  const i = opts.indexOf(view[key]);
  return { ...view, [key]: opts[(i + 1) % opts.length] };
}

/** Delen läggs till med valet value. */
export function addPart(view, key, value) {
  if (!EDIT_PARTS.includes(key) || !VIEW_OPTIONS[key].includes(value) || value === 'av') return view;
  return { ...view, [key]: value };
}

/** Delar som går att lägga till: [{key, value, label}]. */
export function addableParts(view) {
  const out = [];
  const add = (key, value, label) => out.push({ key, value, label });
  if (view.nasta === 'av') { add('nasta', 'nasta', 'Nästa mål'); add('nasta', 'lista', 'Vägen framåt'); }
  if (view.hojd === 'av') add('hojd', 'pa', 'Höjdprofil');
  if (view.bilvarden === 'av') { add('bilvarden', 'allt', 'Värden i rutor'); add('bilvarden', 'gas', 'Gas och varvtal'); }
  if (view.minikarta === 'av' && !instrPart(view.instr).hostsMap) add('minikarta', 'pa', 'Liten karta');
  if (view.matdata === 'av') { add('matdata', 'fartkurva', 'Fartkurva'); add('matdata', 'gplatta', 'G-platta'); }
  return out;
}

// ---------- UI-30: redigeraren i förhandsvisningen ----------

/** Delarna i redigeraren, i skärmordning. */
export const PART_ORDER = Object.freeze(['instr', 'fart', 'nasta', 'hojd', 'bilvarden', 'minikarta', 'matdata']);

/** Valen för en del i väljaren: samma som VIEW_OPTIONS men med Av sist (standard är oförändrad). */
export function partOptions(key) {
  const l = VIEW_OPTIONS[key] || [];
  return [...l.filter(o => o !== 'av'), ...(l.includes('av') ? ['av'] : [])];
}

/** På/av-del (bara Av och ett val): visas som brytare. */
export const isTogglePart = key => { const l = VIEW_OPTIONS[key] || []; return l.length === 2 && l.includes('av'); };

/** En rad förklaring per visning i karusellen. */
export const INSTR_HINTS = Object.freeze({
  ring: 'Stor siffra med meter kvar till där du släpper gasen.',
  tidslinje: 'Målen framåt på en linje, med var du ska släppa.',
  karta: 'Kartan med vägen framåt och nästa mål.',
  matare: 'Fartmätare som visar när farten är rätt för målet.',
  zonkurva: 'Kurva över farten när bilen rullar fram till målet.',
  slappljus: 'Ljus som går från grönt till "släpp nu".',
});

/** Raderna i redigerarens panel Delar: [{key, title, value, label, toggle, on, disabled}]. */
export function editRows(view) {
  return PART_ORDER.map(key => {
    const value = view[key];
    // Liten karta: kartan är redan instruktionen
    const disabled = key === 'minikarta' && !!instrPart(view.instr).hostsMap;
    return {
      key, title: VIEW_LABELS[key].title, value,
      label: disabled ? 'Ingår i kartan' : VIEW_LABELS[key][value],
      toggle: isTogglePart(key), on: value !== 'av', disabled,
    };
  });
}

/** Fältet i ruta i byts till id. Finns id redan i en annan ruta byter de två plats. */
export function setField(view, i, id) {
  const falt = [...normalizeFields(view.falt)];
  if (!FIELDS[id] || i < 0 || i >= falt.length) return view;
  const j = falt.indexOf(id);
  if (j >= 0) falt[j] = falt[i];
  falt[i] = id;
  return { ...view, falt };
}

/** En ruta till, längst till höger. */
export function addField(view, id) {
  const falt = normalizeFields(view.falt);
  if (!FIELDS[id] || falt.includes(id) || falt.length >= MAX_FIELDS) return view;
  return { ...view, falt: [...falt, id], bilvarden: 'allt' };
}

/** Ruta i tas bort. Tas den sista bort försvinner hela raden (Värden: Av). */
export function removeField(view, i) {
  const falt = normalizeFields(view.falt).filter((_, k) => k !== i);
  if (!falt.length) return { ...view, falt: [...DEFAULT_FIELDS], bilvarden: 'av' };
  return { ...view, falt };
}

/** UI-04: över denna fart döljs penna och helskärm (km/h). */
export const EDIT_LOCK_KMH = 5;
/** UI-04: över denna fart byter svep, prickar och pilar inte visning (km/h). */
export const SWIPE_LOCK_KMH = 10;
/**
 * Vad som är låst under färd. vKmh = aktuell fart (null = okänd).
 * prev = förra resultatet: hysteres på 2 km/h, så att GPS-brus kring gränsen
 * inte får knapparna att blinka. Förhandsvisningen låses aldrig.
 */
export function driveLocks(vKmh, { preview = false, prev = null } = {}) {
  if (preview) return { edit: false, swipe: false };
  if (vKmh == null || !Number.isFinite(vKmh)) return prev ?? { edit: false, swipe: false };
  const lock = (limit, was) => (was ? vKmh > limit - 2 : vKmh > limit);
  return { edit: lock(EDIT_LOCK_KMH, prev?.edit), swipe: lock(SWIPE_LOCK_KMH, prev?.swipe) };
}
