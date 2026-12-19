// Bromsfri körning – appens vyer och flöden.
import { haversine, angleDiff, headingXY } from './geo.js';
import { store, osmCache, netCache } from './store.js';
import { getRoute, geocode, elevations, ApiError } from './api.js';
import { buildRoute, headingAt, xyAt, curveTargets, gradeAt, gradeAvg, elevationAt, matchToRoute, latLonAt } from './route.js';
import { fetchOsmAlongRoute, fetchOsmNetwork, cellsAround, assignLimits, buildTargets, countKinds, kindLabel, signalsAlong } from './osm.js';
import { drawSlappvy, canvasFont, slappFas, ringOver } from './slappvy.js';
import { buildNetwork, buildHorizon, HORIZON } from './horizon.js';
import { FuelModel } from './fuelmodel.js';
import { CoastSaving } from './fuelsave.js';
import { ElevationFuser, ElevationMap, ELEV, thinProfile, compareProfile } from './elevation.js';
import { DEFAULT_MODEL, decel, buildEnvelope } from './physics.js';
import { describeModel } from './calibration.js';
import { DriveEngine, releaseMessage, travelHeading, gpsSilence } from './drive.js';
import { LateralMeter, CurveTracker, isStraightAt } from './lateral.js';
import { DriveLog, makeLogStore } from './logbook.js';
import { RawRecorder, readRaw, deleteRaw, deleteRawDb, persistStorage } from './rawstore.js';
import { keysToWipe, WIPE_QUESTION } from './wipe.js';
import { showTryCard, shortestSimRoute } from './home.js';
import { popAction, newGen } from './router.js';
import { newCue, resolveCue, cuePhase, shouldRepeat, cueBadge, cueFresh, CUE } from './releasecue.js';
import { fmtDist, fmtTimeTo, brakeText, searchMeta, searchErrorText, roadDataDoneText, signalCountText, routeErrorText, overviewSteps } from './format.js';
import { CoastLearner, CoastStats, acceptSegment } from './coastlearn.js';
import { ObdLink, chooseDevice, knownDevice, bleSupported, engineBraking } from './obd.js';

// Körloggar i telefonens lagring
const safeStorage = {
  getItem: k => { try { return localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: k => { try { localStorage.removeItem(k); } catch { /* blockerad */ } },
};
const logStore = makeLogStore(safeStorage, { onRemove: id => deleteRaw(id) });
import { drawOverview, drawDrive, KIND_COLOR } from './mapview.js';
import { GRAPH, coastProfile, releaseOnProfile, profileAt, drawSpeedGraph, drawEnvelope } from './speedgraph.js';
import { unlockAudio, sounds, speak } from './audio.js';
import {
  normalizeProfile, vehicleProfiles, migrateProfiles, vehicleSettings, capLimits, vehicleModel, coastKeyFor,
  resolveTheme, describeVehicle, describeView, truckChip, instrSize, bigLayout, upcoming, nextAfter, timeline, groupMarks, placeLabels, isTruck, isVehicleKind, nextInstr, SWIPE_INSTR,
  VIEW_OPTIONS, VIEW_LABELS, VEHICLE_KINDS, VEHICLE_NAMES, DEFAULT_PROFILES, THEMES, TRUCK,
  FIELDS, FIELD_IDS, MAX_FIELDS, normalizeFields, removePart, swapPart, addPart, setField, addField, removeField,
  partOptions, INSTR_HINTS, editRows,
  driveLocks,
} from './profiles.js';
import { vehicleSummary, soundSummary, styleSummary, obdStatusSummary, curveWord, resetStyle, isStyleDefault } from './settingsummary.js';
import { newAnonId } from './anonid.js';
import { demoData } from './demo.js';
import { parseDemoParams } from './demohook.js';
import { signalRows, learnText, compareText, findPrevious, backTarget } from './summary.js';
import { instruction as buildInstruction, instrLine, instrSub, blockText, describeTarget, targetKmh } from './drive/instruction.js';
import { instrPart, partVisibility, miniMapOn, EDIT_TARGETS, partName, thumbMods } from './drive/parts.js';
import { RealCar, seededRandom } from './sim.js';
import { driveState } from './drivestate.js';
import { sendLog, keyFor, recordSent, sentLabel, readShared, listShared, deleteShared } from './upload.js';
import {
  isIOS, needsMotionPermission, requestMotionPermission, startPosition, locationGranted,
  watchGps, watchMotion, watchCompass, keepAwake,
} from './sensors.js';

const $ = id => document.getElementById(id);
const kmh = v => Math.round(v * 3.6);
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Navigering ----------
// Skärmstacken följer webbläsarens historik (router.js), så att bakåtgesten
// går en skärm bakåt i stället för att lämna appen.
const stack = [];
let onboarding = false;
let gen = newGen();
const hstate = () => ({ app: 1, gen, depth: stack.length - 1 });

/** Visar skärmen id (gemensamt för show och bakåt). */
function render(id) {
  // Tillbaka på hemskärmen = ingen pågående resa att återställa vid omladdning
  if (id === 'home') setTripStage(null);
  hideActionToast();
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
  const enter = screens[id];
  if (enter) enter();
}
function show(id, { replace = false } = {}) {
  const first = !stack.length;
  if (replace && stack.length) stack[stack.length - 1] = id;
  else if (stack[stack.length - 1] !== id) stack.push(id);
  else replace = true;  // samma skärm: ingen ny historikpost
  (first || replace ? history.replaceState : history.pushState).call(history, hstate(), '');
  window.scrollTo(0, 0);
  render(id);
}
/** Nollställ stacken (efter onboarding/körning): gamla historikposter blir inaktuella. */
function resetTo(id) { gen = newGen(); stack.length = 0; show(id); }
/** Appens egna tillbaka-knappar går via historiken så att stack och historik följs åt. */
function back() {
  if (stack.length <= 1) return;
  if (history.state?.app === 1 && history.state.gen === gen) history.back();
  else popTo(stack.length - 2);
}
function popTo(depth) {
  stack.length = Math.max(1, depth + 1);
  render(stack[stack.length - 1]);
}
const guarded = () => !$('drive').hidden && (!!drive.engine || !!drive.preview);
window.addEventListener('popstate', e => {
  const a = popAction(e.state, { gen, depth: stack.length - 1, guarded: guarded() });
  if (a.type === 'skip') history.back();
  else if (a.type === 'guard') {
    history.pushState(hstate(), '');
    toast(drive.preview ? 'Tryck på ✕ för att stänga förhandsvisningen.' : 'Håll in ✕ för att avsluta körningen.');
  } else if (a.type === 'pop') popTo(a.to);
});
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', back));

let toastTimer = null;
/** Kort meddelande längst ned; action = { label, onClick } ger en knapp (t.ex. Ångra). */
function toast(msg, isErr = false, ms = 4000, action = null) {
  const t = $('toast');
  t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-act';
    b.textContent = action.label;
    b.addEventListener('click', () => { clearTimeout(toastTimer); t.hidden = true; action.onClick(); });
    t.appendChild(b);
  }
  t.classList.toggle('err', isErr);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/** En toast med knapp (Ångra) gäller skärmen den visades på: dölj den vid byte. */
function hideActionToast() {
  const t = $('toast');
  if (t.hidden || !t.querySelector('.toast-act')) return;
  clearTimeout(toastTimer);
  t.hidden = true;
}

/** Efter säkerhetstexten och fordonsvalet vid första start: till Hem. */
function finishOnboarding() {
  onboarding = false;
  store.onboarded = true;
  resetTo('home');
}

const screens = {
  home: enterHome,
  settings: enterSettings,
  'settings-vehicle': renderVehicleSettings,
  'settings-sound': enterSetSound,
  'settings-style': enterSetStyle,
  'settings-obd': renderObdCard,
  'settings-adv': enterSetAdv,
  vehicle: enterVehicle,
  customize: enterCustomize,
  privacy: enterPrivacy,
};

// ---------- Välkommen ----------
$('welcome-ok').addEventListener('click', () => {
  store.safetyAck = true;
  unlockAudio();
  if (!onboarding) back();
  else if (store.vehicle) finishOnboarding();
  else show('vehicle', { replace: true });
});

// ---------- Fordonsval (första gången) ----------
// Ett tryck väljer fordonet och går vidare; det byts sedan under Inställningar.
let choosing = false;
function enterVehicle() {
  choosing = false;
  const box = $('veh-list');
  box.innerHTML = VEHICLE_KINDS.map(k => `
    <button class="veh" data-v="${k}">
      <span class="top"><b>${VEHICLE_NAMES[k]}</b><svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
      ${vehicleArt(k, 'art')}
    </button>`).join('');
}
$('veh-list').addEventListener('click', e => {
  const b = e.target.closest('[data-v]');
  if (!b || choosing) return;
  choosing = true;
  b.classList.add('pressed');
  setVehicle(b.dataset.v);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => {
    finishOnboarding();
    toast(`${VEHICLE_NAMES[b.dataset.v]} är valt. Du kan byta under Inställningar.`, false, 3500);
  }, reduced ? 0 : 160);
});

// ---------- Hem ----------
/** Typvärden, eller ett sparat rullprov från en äldre version av appen. */
function baseModel() {
  const p = profile();
  if (isTruck(p)) return vehicleModel(DEFAULT_MODEL, p);
  // Ett gammalt rullprov gjordes med bilen, inte med övriga fordon
  return p.vehicle.kind === 'ovriga' ? DEFAULT_MODEL : (store.calibration || DEFAULT_MODEL);
}
const coastKey = () => coastKeyFor(profile());
function coastStats() { return new CoastStats((store.coastLearn || {})[coastKey()] || {}); }
/** Modellen som används: rullprovet förfinat av inlärda rullningar. */
function model() {
  const base = baseModel();
  const fit = coastStats().fit(base);
  return fit ? { ...base, A: fit.A, C: fit.C, coastSegments: fit.segments } : base;
}
/** Inställningar som påverkar fartmålen, med fordonets gränser (lastbil: sidokraft, maxfart). */
function planSettings() { return vehicleSettings(profile(), store.settings); }
/**
 * Bromsfria fartkurvan för planens rutt (physics.js). Räknas om när
 * målen, gränserna eller rullmodellen ändras.
 */
let envCache = null;
function routeEnvelope(m = drive.engine?.model || model()) {
  if (!plan?.route) return null;
  const { route, targets, limits } = plan;
  const c = envCache;
  if (c && c.route === route && c.targets === targets && c.limits === limits && c.A === m.A && c.C === m.C) return c.env;
  const grade = route.hasEle ? x => gradeAt(route, x) : () => 0;
  const env = buildEnvelope(route, targets, limits, grade, m, { maxKmh: planSettings().maxKmh });
  envCache = { route, targets, limits, A: m.A, C: m.C, env };
  return env;
}
/** Fartmål ur vägdata för aktuellt läge. Kan räknas om utan ny hämtning. */
function computeTargets(p) {
  const s = planSettings();
  const limits = capLimits(p.rawLimits, s.maxKmh);
  const targets = buildTargets(p.route, p.elements, limits, s);
  const curves = curveTargets(p.route, s.aLat, { limits });
  return { ...p, limits, targets, curves, signals: signalsAlong(p.route, p.elements) };
}

// ---------- Installera som app ----------
// Chrome/Edge (Android och dator) ger ett installationsanrop via
// beforeinstallprompt; Safari på iPhone har inget sådant, där visas hur man
// lägger till appen på hemskärmen. Inget visas när appen redan körs installerad.
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; renderInstall(); });
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  renderInstall();
  toast('Appen är installerad. Öppna den från hemskärmen.');
});

const INSTALL_TEXT = {
  prompt: 'Installera appen på hemskärmen.',
  ios: 'Installera: Dela → Lägg till på hemskärmen.',
};
function installState() {
  if (isStandalone()) return null;
  if (installPrompt) return 'prompt';
  if (isIOS) return 'ios';
  return null;
}
function renderInstall() {
  const st = installState();
  const snoozed = Date.now() - (store.installDismissed || 0) < 14 * 86400 * 1000;
  $('install-card').hidden = !st || snoozed;
  $('set-install').hidden = !st;
  for (const [text, btn] of [['install-text', 'install-btn'], ['set-install-text', 'set-install-btn']]) {
    if (st) $(text).textContent = INSTALL_TEXT[st];
    $(btn).hidden = st !== 'prompt';
  }
}
async function doInstall() {
  const p = installPrompt;
  if (!p) return;
  installPrompt = null;   // ett anrop kan bara visas en gång
  p.prompt();
  try { await p.userChoice; } catch { /* avbrutet */ }
  renderInstall();
}
$('install-btn').addEventListener('click', doInstall);
$('set-install-btn').addEventListener('click', doInstall);
$('install-later').addEventListener('click', () => { store.installDismissed = Date.now(); renderInstall(); });

function enterHome() {
  locationGranted().then(ok => { if (ok) startPosition().catch(() => {}); });
  renderHomeVehicle();
  renderFavorites();
  renderInstall();
  renderOnline();
}

/** Raden under sökfältet när telefonen saknar nät. */
function renderOnline() {
  $('search-offline').hidden = navigator.onLine;
}
window.addEventListener('offline', renderOnline);
window.addEventListener('online', () => {
  renderOnline();
  // Misslyckades senaste sökningen: sök igen nu när nätet är tillbaka
  const q = $('search-input').value.trim();
  if (q.length >= 3 && $('search-results').querySelector('.search-err')) runSearch(q, true);
});

$('open-settings').addEventListener('click', () => show('settings'));

let lastFocus = null;
let searchCtrl = null, searchTimer = null, searchSeq = 0, noAutocomplete = false;

/**
 * Sök: medan man skriver (efter 3 tecken och en kort paus) används
 * autocomplete, som klarar början av ord; Sök-knappen gör en vanlig sökning.
 */
async function runSearch(q, partial) {
  const seq = ++searchSeq;
  searchCtrl?.abort();
  searchCtrl = new AbortController();
  const ul = $('search-results');
  if (!partial || !ul.children.length) ul.innerHTML = '<li><span class="pick"><span class="spinner"></span>Söker…</span></li>';
  try {
    if (!lastFocus) { try { lastFocus = await startPosition(); } catch { /* sök utan fokus */ } }
    const signal = searchCtrl.signal;
    let res;
    try {
      res = await geocode(q, lastFocus, { partial: partial && !noAutocomplete, signal });
    } catch (e) {
      // Finns inte autocomplete hos tjänsten: sök vanligt även medan man skriver
      if (!(partial && !noAutocomplete && e.code === 'route')) throw e;
      noAutocomplete = true;
      res = await geocode(q, lastFocus, { signal });
    }
    if (seq !== searchSeq) return;   // en nyare sökning har startat
    renderSearchResults(res);
  } catch (err) {
    if (err.name === 'AbortError' || seq !== searchSeq) return;
    ul.innerHTML = `<li class="search-err"><span class="pick">${esc(searchErrorText(err))}</span><button class="btn small" type="button">Försök igen</button></li>`;
    ul.querySelector('button').addEventListener('click', () => runSearch(q, partial));
  }
}

function renderSearchResults(res) {
  const ul = $('search-results');
  ul.innerHTML = '';
  if (!res.length) { ul.innerHTML = '<li><span class="pick">Inga träffar i Sverige.</span></li>'; return; }
  for (const r of res) {
    const li = document.createElement('li');
    const meta = searchMeta(r.kind, r.distance);
    li.innerHTML = `<button class="pick">${esc(r.name)}${meta ? `<span class="meta">${esc(meta)}</span>` : ''}</button>`;
    li.querySelector('button').addEventListener('click', () => planRoute(r));
    ul.appendChild(li);
  }
}

$('search-form').addEventListener('submit', e => {
  e.preventDefault();
  clearTimeout(searchTimer);
  const q = $('search-input').value.trim();
  if (q) runSearch(q, false);
});

$('search-input').addEventListener('input', () => {
  clearTimeout(searchTimer);
  $('search-clear').hidden = !$('search-input').value;
  const q = $('search-input').value.trim();
  if (q.length < 3) {
    searchSeq++; searchCtrl?.abort();
    if (!q) $('search-results').innerHTML = '';
    return;
  }
  searchTimer = setTimeout(() => runSearch(q, true), 350);
});

$('search-clear').addEventListener('click', () => {
  const input = $('search-input');
  input.value = '';
  searchSeq++; searchCtrl?.abort();
  clearTimeout(searchTimer);
  $('search-results').innerHTML = '';
  $('search-clear').hidden = true;
  input.focus();
});

function renderFavorites() {
  renderRecents();
  const favs = store.favorites;
  $('fav-title').hidden = !favs.length;
  const ul = $('favorites');
  ul.innerHTML = '';
  favs.forEach((f, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<button class="pick">${esc(f.name)}</button><button class="del" aria-label="Ta bort favorit">×</button>`;
    li.querySelector('.pick').addEventListener('click', () => planRoute(f));
    li.querySelector('.del').addEventListener('click', () => {
      const l = store.favorites; l.splice(i, 1); store.favorites = l; renderFavorites();
    });
    ul.appendChild(li);
  });
  $('try-card').hidden = !showTryCard({ favorites: store.favorites, recents: store.recents, drivenOnce: store.drivenOnce });
}

// ---------- Rutt ----------
let plan = null; // {dest, route, targets, limits, duration, warnings}

/**
 * Bygger rutt och fartmål. Utan färdiga element hämtas vägdata längs rutten.
 * Med onComplete returneras planen så snart början av rutten har vägdata
 * (plan.partial = true); onComplete(plan) anropas sedan med hela rutten.
 * Utan onComplete väntar funktionen tills allt är hämtat.
 */
async function prepare(coords, elements = null, onStep = () => {}, onComplete = null) {
  let route = buildRoute(coords);
  const warnings = [];
  if (!route.hasEle) {
    onStep('Hämtar höjddata…');
    try {
      const pts = [];
      for (let i = 0; i < coords.length; i++) pts.push([coords[i][1], coords[i][0]]);
      const step = Math.max(1, Math.ceil(pts.length / 400));
      const sel = pts.filter((_, i) => i % step === 0);
      const el = await elevations(sel);
      const withEle = coords.map((c, i) => [c[0], c[1], el[Math.min(el.length - 1, Math.round(i / step))]]);
      route = buildRoute(withEle);
    } catch { warnings.push('Höjddata saknas – backar räknas inte in.'); }
  }
  if (elements) return planFromElements(route, elements, warnings, null);

  const t0 = performance.now();
  return new Promise(resolve => {
    let early = false;
    const done = p => {
      console.info(`Vägdata: ${Math.round(performance.now() - t0)} ms${early ? ' (körbar tidigare)' : ''}`);
      if (early) onComplete(p); else resolve(p);
    };
    fetchOsmAlongRoute(route, {
      cache: osmCache,
      onProgress: (n, total) => {
        if (total && !early) onStep(`Hämtar trafikljus och hastighetsgränser… ${n}/${total}`, { n, total });
        if (early) onBackgroundProgress(route, n, total);
      },
      onReady: onComplete ? part => {
        early = true;
        console.info(`Vägdata för början: ${Math.round(performance.now() - t0)} ms`);
        resolve(planFromElements(route, part, warnings, part.stats));
      } : null,
    }).then(els => {
      const w = [...warnings];
      const st = els.stats;
      if (st?.failed) {
        w.push(`Vägdata saknas för ${st.failed} av ${st.batches} delar av rutten (${st.error}). Där saknas gränser och trafikljus.`);
      }
      done(planFromElements(route, els, w, st));
    }, e => {
      done(planFromElements(route, [], [...warnings, `Kunde inte hämta trafikljus och hastighetsgränser (${e.message}). Bara kurvor används.`], e.stats || { error: e.message }));
    });
  });
}

function planFromElements(route, elements, warnings, osmStats) {
  const partial = !!osmStats?.partial;
  const rawLimits = assignLimits(route, elements);
  const coverage = rawLimits.coverage ?? 0;
  const w = [...warnings];
  // Med bara början hämtad är täckningen missvisande låg: vänta på resten.
  if (!partial && elements.length && coverage < 0.6) {
    w.push(coverage === 0
      ? 'Ingen hastighetsgräns hittades i OpenStreetMap längs rutten. Fartmål för gränser saknas, övriga fartmål gäller.'
      : `Hastighetsgräns finns i OpenStreetMap för bara ${Math.round(coverage * 100)} % av rutten; resten räknas med närmaste kända gräns.`);
  }
  // UI-20: vet appen vad som finns framför? failed = hämtningen misslyckades helt,
  // readyS = sträckan där bara början är hämtad (resten kommer i bakgrunden).
  const roadData = {
    failed: !partial && !elements.length && !!(osmStats?.error || osmStats?.failed),
    readyS: partial ? (osmStats.readyTimeout ? 0 : (osmStats.readyS ?? 0)) : null,
  };
  return computeTargets({ route, elements, rawLimits, coverage, warnings: w, osmStats, partial, roadData });
}

/** Status för vägdata som hämtas i bakgrunden, i ruttöversikten och körvyn. */
let bgProgress = null;
function onBackgroundProgress(route, n, total) {
  if (!plan || plan.route !== route || !plan.partial) return;
  bgProgress = { n, total };
  renderBackgroundStatus();
}
function renderBackgroundStatus() {
  const el = $('ov-bg');
  if (!el) return;
  const on = !!(plan && plan.partial);
  el.hidden = !on;
  if (on) {
    const p = bgProgress && bgProgress.total ? ` ${bgProgress.n}/${bgProgress.total}` : '';
    const slow = plan.osmStats?.readyTimeout;
    el.innerHTML = `<span class="spinner"></span>` + (slow
      ? `Vägdata från OpenStreetMap dröjer${esc(p)}. Du kan starta nu med bara kurvor; trafikljus och gränser läggs till när de kommer.`
      : `Vägdata för resten av rutten hämtas${esc(p)}. Du kan starta nu; trafikljus och gränser längre fram läggs till under körningen.`);
  }
}

/** Hela rutans vägdata har kommit: byt in den i planen och i en pågående körning. */
function applyFullPlan(route, p) {
  if (!plan || plan.route !== route) return;   // ny rutt sedan dess
  const wasPartial = plan.partial;
  plan = { ...plan, ...p };
  bgProgress = null;
  if (drive.engine && drive.engine.route === route) {
    drive.engine.setTargets(plan.targets);
    drive.tracker?.setCurves(plan.curves, planSettings().aLat);
    drive.log?.event(Date.now() / 1000, 'osm-complete', { route: routeMeta(plan) });
    if (wasPartial) {   // UI-20; pricken döljs i nästa renderSigns
      const done = roadDataDoneText(p);
      toast(done.text, false, done.ok ? 2500 : 3000);
    }
  }
  if (!$('overview').hidden) renderOverview();
  else renderBackgroundStatus();
}

// ---------- Resmål som överlever omladdning ----------
const TRIP_MAX_AGE = 12 * 3600 * 1000;

function rememberTrip(dest) {
  store.lastTrip = { dest: dest ? { name: dest.name, lat: dest.lat, lon: dest.lon } : null, stage: 'overview', at: Date.now() };
  // UI-49: returresan ("Tillbaka till start") hamnar inte i Senaste, raden vore tvetydig
  if (dest && !dest.back) {
    store.recents = [{ name: dest.name, lat: dest.lat, lon: dest.lon }, ...store.recents.filter(r => r.name !== dest.name)];
  }
}

function setTripStage(stage) {
  const t = store.lastTrip;
  if (t && t.stage !== stage) store.lastTrip = { ...t, stage, at: Date.now() };
}

function renderRecents() {
  const favNames = new Set(store.favorites.map(f => f.name));
  const list = store.recents.filter(r => !favNames.has(r.name));
  $('recent-title').hidden = !list.length;
  const ul = $('recents');
  ul.innerHTML = '';
  for (const r of list) {
    const li = document.createElement('li');
    li.innerHTML = `<button class="pick">${esc(r.name)}</button>`;
    li.querySelector('.pick').addEventListener('click', () => planRoute(r));
    ul.appendChild(li);
  }
}

let ovSeq = 0, ovPre = null, ovDest = null;   // UI-25: senaste laddning, förhandsritad rutt och mål
function planRoute(dest) {
  rememberTrip(dest);
  ovDest = dest;
  show('overview');
  loadRoute(dest);
}

/** UI-25: rutten ritas så snart den kommit, laddningen visas i steg och ett fel stannar kvar i översikten. */
async function loadRoute(dest) {
  const seq = ++ovSeq;
  const live = () => seq === ovSeq && !$('overview').hidden;
  plan = null; ovPre = null; bgProgress = null;
  $('ov-title').textContent = dest.name;
  $('ov-summary').innerHTML = '';
  $('ov-counts').innerHTML = '';
  $('ov-warn').hidden = true;
  $('ov-bg').hidden = true;
  $('ov-envwrap').hidden = true;
  $('ov-err').hidden = true;
  $('ov-start').hidden = false;
  $('ov-start').disabled = true;
  $('ov-start').textContent = 'Starta';
  $('ov-fav').hidden = true;
  const ctx = $('ov-map').getContext('2d'); ctx.clearRect(0, 0, 9999, 9999);
  const steps = (stage, prog) => { if (live()) renderLoadSteps(overviewSteps(stage, prog)); };
  steps('position');
  try {
    const here = await startPosition();
    if (!live()) return;
    steps('route');
    const r = await getRoute(here, dest);
    if (!live()) return;
    ovPre = buildRoute(r.coords);
    requestAnimationFrame(() => { if (live() && !plan && ovPre) drawOverview($('ov-map'), ovPre, []); });
    $('ov-summary').innerHTML = `<span><b>${fmtDist(r.distance)}</b></span>` +
      (r.duration ? `<span><b>${Math.round(r.duration / 60)}</b> min</span>` : '');
    steps('roaddata');
    const p = await prepare(r.coords, null, (text, prog) => steps('roaddata', prog),
      full => applyFullPlan(full.route, full));
    if (!live()) return;
    // origin = körningens startpunkt; ligger kvar när rutten planeras om (UI-49)
    plan = { dest, ...p, duration: r.duration, origin: { lat: here.lat, lon: here.lon },
      apiRoute: { from: { lat: here.lat, lon: here.lon }, to: { lat: dest.lat, lon: dest.lon }, distance: r.distance, duration: r.duration, coords: r.coords } };
    ovPre = null;
    renderOverview();
  } catch (e) {
    if (e?.name === 'AbortError' || !live()) return;
    console.warn('Rutt kunde inte hämtas', e?.code || '', e?.message || e);   // statuskoden finns i message
    ovPre = null;
    $('ov-load').hidden = true;
    $('ov-summary').innerHTML = '';
    ctx.clearRect(0, 0, 9999, 9999);
    $('ov-err-text').textContent = routeErrorText(e);
    $('ov-err').hidden = false;
    $('ov-start').hidden = true;
  }
}

function renderLoadSteps(list) {
  const el = $('ov-load');
  el.hidden = false;
  el.innerHTML = list.map(s => `<li class="${s.state}"><i aria-hidden="true">${s.state === 'done' ? '✓'
    : s.state === 'active' ? '<span class="spinner"></span>' : '·'}</i>${esc(s.label)}${s.detail ? ' ' + esc(s.detail) : ''}</li>`).join('');
}

function renderOverview() {
  const { route, targets, dest, duration, warnings } = plan;
  $('ov-load').hidden = true;
  $('ov-err').hidden = true;
  $('ov-start').hidden = false;
  $('ov-title').textContent = dest.name;
  const n = targets.filter(t => t.kind !== 'end').length;
  $('ov-summary').innerHTML =
    `<span><b>${fmtDist(route.length)}</b></span>` +
    (duration ? `<span><b>${Math.round(duration / 60)}</b> min</span>` : '') +
    `<span><b>${n}</b> fartmål</span>` +
    (plan.coverage != null && !plan.partial ? `<span><b>${Math.round(plan.coverage * 100)}</b> % med gräns</span>` : '');
  const c = countKinds(targets);
  // UI-20: trafikljus ger inget fartmål men visas ändå, som gröna
  const ns = (plan.signals || []).length;
  if (ns) c.traffic_signals = ns;
  const order = ['traffic_signals', 'roundabout', 'curve', 'limit', 'give_way', 'stop'];
  $('ov-counts').innerHTML = order.filter(k => c[k]).map(k =>
    `<li><i style="background:${KIND_COLOR[k]}"></i>${k === 'traffic_signals'
      ? esc(signalCountText(ns))
      : `${c[k]} ${esc(c[k] > 1 ? PLURAL[k] : kindLabel(k))}${esc(legendExtra(k))}`}</li>`).join('');
  const w = [...(warnings || [])];
  $('ov-warn').innerHTML = w.map(esc).join('<br>');
  $('ov-warn').hidden = !w.length;
  $('ov-start').disabled = false;
  $('ov-start').textContent = plan.sim ? `Starta simulering (${plan.sim.speed}×)` : 'Starta';
  $('ov-fav').hidden = !!plan.sim || !!dest.back || store.favorites.some(f => f.name === dest.name);
  renderBackgroundStatus();
  requestAnimationFrame(() => { drawOverview($('ov-map'), route, targets, plan.curves); renderOverviewEnvelope(); });
}
function renderOverviewEnvelope() {
  const env = routeEnvelope(model());
  $('ov-envwrap').hidden = !env;
  if (!env) return;
  const braking = env.brake.some(Boolean);
  $('ov-envnote').textContent = `· gränsen + ${env.overKmh} km/h` + (braking ? ' · rött: broms kan behövas' : '');
  drawEnvelope($('ov-env'), env, plan.route.length);
}
function legendExtra(k) {
  if (k === 'curve' && plan.curves && plan.curves.length) {
    return ` (lägst ${kmh(Math.min(...plan.curves.map(c => c.v)))} km/h)`;
  }
  if (k === 'limit') {
    const known = plan.limits.filter(x => x != null);
    if (known.length) return ` (${Math.min(...known)}–${Math.max(...known)} km/h)`;
  }
  return '';
}

const PLURAL = {
  traffic_signals: 'trafikljus', roundabout: 'rondeller', curve: 'kurvor',
  limit: 'sänkta gränser', give_way: 'väjningsplikter', stop: 'stopplikter',
};


$('ov-fav').addEventListener('click', () => {
  if (!plan) return;
  const f = store.favorites;
  f.push({ name: plan.dest.name, lat: plan.dest.lat, lon: plan.dest.lon });
  store.favorites = f;
  $('ov-fav').hidden = true;
  toast('Sparad som favorit.');
});

// ---------- Körning ----------
const drive = {
  engine: null, stops: [], muted: false, compass: null,
  rerouting: false, lastReroute: 0, rerouteTries: 0, trail: [], coastStart: null, cue: null, lastObs: null,
};

$('ov-start').addEventListener('click', () => startDrive());
$('ov-retry').addEventListener('click', () => { if (ovDest) loadRoute(ovDest); });
$('ov-free').addEventListener('click', startFreeDrive);

function startDrive() {
  if (!plan) return;
  if (!plan.free && !plan.sim) setTripStage('driving');
  unlockAudio();
  if (needsMotionPermission()) requestMotionPermission();
  const s = planSettings();
  endPreview(false);
  applyDriveView(profile());
  drive.baseModel = model();
  drive.liveAdj = null;
  drive.engine = new DriveEngine(plan.route, plan.targets, drive.baseModel, {
    marginS: s.marginS, endless: !!plan.free, lookahead: s.lookahead, approachDist: s.approachDist,
  });
  resetFree();
  drive.fuelModel = new FuelModel(store.fuelModel, drive.baseModel);
  drive.saving = new CoastSaving();
  drive.elev = new ElevationFuser();
  drive.elevT = null; drive.elevKmh = null; drive.elevGrade = null;
  drive.altTrail = [];
  drive.gasHist = []; drive.gasLearnT = null;
  resetSpeedGraph();
  setBrakeBadge('');
  drive.coastStart = null;
  drive.cue = null;
  drive.cueClock = null;
  drive.rerouting = false;
  drive.lastReroute = 0;
  drive.rerouteTries = 0;
  drive.trail = [];
  drive.meter = new LateralMeter();
  // Telefonen sitter oftast likadant: börja med förra körningens inlärda axel
  const ga = store.gyroAxis;
  if (ga && ga.method === 'interval' && Array.isArray(ga.axis)) { drive.meter.axis = ga.axis; drive.meter.axisR2 = ga.r2; }
  useAccAxis(drive.meter);
  drive.gtrail = [];
  drive.gfieldKey = null;
  // Simulering: inga sensorer, ingen inlärning och ingen logg
  drive.tracker = plan.sim ? null : new CurveTracker(plan.route, plan.curves, planSettings().aLat);
  drive.curveLog = [];
  drive.coast = plan.sim ? null : new CoastLearner(model());
  drive.coastFound = 0;
  drive.coastUsed = 0;
  drive.signalLog = []; // en post per släpp-signal för sammanfattningen
  drive.lastReleaseT = null;
  drive.accRatios = [];
  drive.accWarned = false;
  resetDriveObd();
  drive.log = plan.sim ? null : new DriveLog({
    kind: plan.free ? 'free' : 'drive',
    dest: plan.dest ? { name: plan.dest.name, lat: plan.dest.lat, lon: plan.dest.lon } : null,
    settings: { ...planSettings(), vehicle: profile().vehicle, view: profile().view },
    model: { ...model(), source: modelSource() },
    route: routeMeta(plan),
  });
  drive.logSavedAt = Date.now();
  drive.raw = drive.log ? new RawRecorder(drive.log.id) : null;
  if (drive.raw) { persistStorage(); recordApi(); }
  show('drive');
  renderDrive(drive.engine.view('free', { next: plan.targets[0], distToNext: plan.targets[0]?.s }));
  drive.stops.push(keepAwake());
  startGpsWatch();
  renderObdChip();
  $('d-preview').hidden = !plan.sim;
  if (plan.sim) {
    $('d-preview').textContent = `SIM ${plan.sim.speed}×`;
    $('d-preview').classList.add('sim-badge');
    $('d-preview').setAttribute('aria-label', `Simulering ${plan.sim.speed} gånger snabbare. Håll in ✕ för att avsluta.`);
    startSimFeed();
    return;
  }
  autoConnectObd();
  drive.stops.push(watchGps(onDriveObs, e => toast(e.message, true)));
  drive.stops.push(watchCompass(h => { drive.compass = h; drive.raw?.addCompass(Date.now() / 1000, h); }));
  drive.stops.push(watchMotion(onDriveMotion));
  if (store.settings.voice && !drive.muted) speak(`Kör försiktigt. Bromsen används alltid vid behov.`);
}

/** Ruttens fartmål och kurvor i loggen. */
function routeMeta(p) {
  const r1 = x => Math.round(x);
  return {
    lengthM: r1(p.route.length),
    limitCoverage: p.coverage != null ? Math.round(p.coverage * 100) / 100 : null,
    osm: p.osmStats ? { ...p.osmStats, elements: p.elements ? p.elements.length : null } : null,
    warnings: p.warnings || [],
    targets: p.targets.map(t => ({ s: r1(t.s), kmh: r1(t.v * 3.6), kind: t.kind })),
    curves: (p.curves || []).map(c => ({ s: r1(c.s), sEnd: r1(c.sEnd), kmh: r1(c.v * 3.6), radiusM: r1(c.radius), dir: c.dir })),
  };
}

function modelSource() {
  const base = store.calibration ? 'rullprov' : 'typvärden';
  const n = coastStats().segments;
  return n ? `${base} + ${n} rullningar` : base;
}

function saveDriveLog(stats = null) {
  if (!drive.log) return;
  // Resan slutar: en pågående rullning räknas med innan loggen avslutas
  if (stats && drive.coast) {
    const seg = drive.coast.cut('slut');
    if (seg) handleCoastSegment(seg, drive.lastObs?.t ?? Date.now() / 1000);
  }
  if (stats) finishSaving('slut', drive.lastObs?.t ?? Date.now() / 1000);
  // Kurvor som precis tagit slut mäts färdigt innan loggen avslutas
  if (stats && drive.tracker && drive.meter) {
    for (const ev of drive.tracker.flush(drive.meter)) logCurve(ev.record, drive.lastObs?.t ?? Date.now() / 1000);
  }
  const elevation = stats ? finishElevation(drive.lastObs?.t ?? Date.now() / 1000) : null;
  const m = drive.meter;
  if (stats && m?.axis) store.gyroAxis = { axis: m.axis, r2: m.axisR2, method: 'interval', date: new Date().toISOString() };
  if (stats && drive.fuelModel) store.fuelModel = drive.fuelModel.toJSON();
  if (stats && m?.fwd) store.accAxis = { axis: m.fwd, r2: m.fwdR2, date: new Date().toISOString() };
  if (stats) drive.log.finish({
    ...stats, curves: (drive.curveLog || []).length,
    gyroAxis: m?.axis ? m.axis.map(x => Math.round(x * 1e5) / 1e5).join(',') : null,
    gyroAxisR2: m?.axisR2 ?? null, gyroSign: m?.sign ?? null,
    accAxis: m?.fwd ? m.fwd.map(x => Math.round(x * 1e5) / 1e5).join(',') : null, accAxisR2: m?.fwdR2 ?? null,
    coastFound: drive.coastFound ?? 0, coastUsed: drive.coastUsed ?? 0,
    obd: drive.obdUsed ? obdSummary() : null,
    horizons: plan?.free ? drive.free.builds : undefined,
    elevation: elevation ?? undefined,
    modelAfter: (() => { const mm = model(); return { A: mm.A, C: mm.C, source: modelSource() }; })(),
  });
  logStore.save(drive.log);
  drive.logSavedAt = Date.now();
  if (stats && drive.raw) {
    const log = drive.log, raw = drive.raw;
    drive.raw = null;
    log.meta.raw = { ...raw.counts };
    rawClosing.set(log.id, raw.close().then(c => { log.meta.raw = c; logStore.save(log); }).finally(() => rawClosing.delete(log.id)));
  }
}

/** Rådata som fortfarande skrivs klart efter körningen, per logg-ID. */
const rawClosing = new Map();

/** Svaren från API:erna (rutt och vägdata) till rådatan. */
function recordApi() {
  if (!drive.raw || !plan) return;
  if (plan.apiRoute) drive.raw.addApi('route', plan.apiRoute);
  if (plan.elements) drive.raw.addApi('osm', { stats: plan.osmStats || null, elements: plan.elements });
}

/** En rullning är klar: logga den, och lär av den om den är ren. */
function handleCoastSegment(seg, t) {
  if (seg.dur < 3) return; // inte värt att logga
  drive.coastFound++;
  let verdict = acceptSegment(seg, model());
  // Bara rullningar som börjar vid en släpp-signal räknas: då vet appen att
  // gasen släpptes helt. Att bara lätta lite på gasen ser ut som en "lätt"
  // rullning och skulle annars få modellen att tro att bilen rullar längre.
  const r = drive.lastReleaseT;
  const fromSignal = r != null && seg.startT >= r - 3 && seg.startT <= r + 8;
  // Med gaspedalen från OBD vet appen att gasen var helt släppt hela rullningen
  const pedalOk = pedalReleasedBetween(seg.startT, seg.endT);
  if (verdict.ok && !fromSignal && !pedalOk) verdict = { ok: false, reason: 'började inte vid en släpp-signal', resid: verdict.resid };
  const meanA = seg.points.length ? seg.points.reduce((a, p) => a + p.a, 0) / seg.points.length : null;
  const learn = verdict.ok;
  drive.log?.event(t, 'coast', {
    s: seg.s, durS: seg.dur, fromKmh: seg.fromV * 3.6, toKmh: seg.toV * 3.6, end: seg.end,
    points: seg.points.length, meanA, resid: verdict.resid ?? null, cutShare: seg.cutShare,
    accepted: verdict.ok, reason: verdict.reason ?? null, learned: learn, fromSignal, pedalOk,
  });
  if (!learn) return;
  const st = coastStats();
  st.add(seg.points);
  store.coastLearn = { ...(store.coastLearn || {}), [coastKey()]: st.toJSON() };
  drive.coastUsed++;
  const m = model();
  drive.baseModel = m;
  if (drive.engine) drive.engine.model = m;
  drive.coast.setModel(m);
}

function stopDrive() {
  if (drive.focus) setFocus(false);
  drive.stops.forEach(f => f());
  drive.stops = [];
  resetDriveLocks();
  setBrakeBadge('');
}

// ---------- GPS-vakt (UI-02) ----------
// Körvyn ritas bara om när en position kommer. Vakten tonar ner instruktionen
// efter 3 s utan position och pausar efter 8 s, så att en gammal instruktion
// ('Släpp om 200 m') inte står kvar i en tunnel.
function startGpsWatch() {
  drive.gpsWall = null;
  drive.gpsStart = Date.now() / 1000;
  drive.gpsState = 'ok';
  setGpsNote(null);
  const timer = setInterval(checkGps, 1000);
  drive.stops.push(() => { clearInterval(timer); drive.gpsState = null; setGpsNote(null); });
}

function checkGps() {
  if (!drive.engine || drive.rerouting || drive.preview) return;
  const now = Date.now() / 1000;
  const state = gpsSilence(now, drive.gpsWall, drive.gpsStart);
  if (state === drive.gpsState) return;   // agera bara på byte
  drive.gpsState = state;
  if (state === 'lost') {
    const { view, events } = drive.engine.noGps();
    drive.log?.event(obsTime(now) ?? now, 'gpsLost', { s: drive.engine.s, kmh: drive.engine.v * 3.6, silentS: Math.round(now - drive.gpsWall) });
    for (const ev of events) handleDriveEvent(ev, drive.lastObs);   // pausljud och röst
    setGpsNote(null, true);
    renderDrive(view);
  } else setGpsNote(state === 'stale' ? 'Ingen GPS – senaste värde' : state === 'waiting' ? 'Väntar på GPS…' : null);
}

/** text: skylten över instruktionen. lost: pausad – gamla avstånd runt om tonas ner. */
function setGpsNote(text, lost = false) {
  $('drive').classList.toggle('gps-stale', !!text);
  $('drive').classList.toggle('gps-lost', lost);
  $('d-gpsnote').hidden = !text;
  if (text) $('d-gpsnote').textContent = text;
}

// ---------- Simulerad körning ----------
// En simulerad förare (RealCar i sim.js) kör en sparad rutt i den vanliga
// körvyn. Den ger GPS-observationer en gång per simulerad sekund, i vald
// takt, och släpper gasen vid appens signaler. Sensorer, OBD, inlärning och
// logg är avstängda (startDrive), så simuleringen påverkar inte bilens värden.
const SIM_DIR = 'data/rutter/ostersund/';
const SIM_SPEEDS = [1, 2, 4, 10];
let simSpeed = 4;
let simIndex = null;

async function enterSim() {
  show('sim');
  pillGroup($('sim-speed'), SIM_SPEEDS.map(k => [k, `${k}×`]), simSpeed, k => { simSpeed = k; }, () => enterSimSpeeds());
  const ul = $('sim-list');
  if (!simIndex) {
    ul.innerHTML = '<li><span class="spinner"></span> Hämtar rutter…</li>';
    try { await loadSimIndex(); }
    catch { ul.innerHTML = ''; toast('Kunde inte hämta rutterna', true); return; }
  }
  ul.innerHTML = '';
  for (const r of simIndex) {
    const li = document.createElement('li');
    const lims = (r.limits || []).join(', ');
    li.innerHTML = `<button class="pick">${esc(r.name)}<span class="meta">${esc(String(r.km).replace('.', ','))} km · ca ${r.min} min${lims ? ` · ${esc(lims)} km/h` : ''}</span></button>`;
    li.querySelector('.pick').addEventListener('click', () => loadSimRoute(r));
    ul.appendChild(li);
  }
}
async function loadSimIndex() {
  if (!simIndex) simIndex = await (await fetch(SIM_DIR + 'index.json')).json();
  return simIndex;
}

// Hemskärmens kort "Prova en simulerad körning" (UI-27): kortaste testvägen i 4×.
$('try-sim').addEventListener('click', async () => {
  let r;
  try { r = shortestSimRoute(await loadSimIndex()); } catch { /* utan nät */ }
  if (!r) { toast('Kunde inte hämta testvägen', true); return; }
  simSpeed = 4;
  await loadSimRoute(r);           // visar översikten med plan.sim
  if (plan?.sim) startDrive();     // startar direkt; slutar i sammanfattningen som vanligt
});

function enterSimSpeeds() {
  pillGroup($('sim-speed'), SIM_SPEEDS.map(k => [k, `${k}×`]), simSpeed, k => { simSpeed = k; }, () => enterSimSpeeds());
}

async function loadSimRoute(r) {
  let d;
  try { d = await (await fetch(`${SIM_DIR}${r.id}.json`)).json(); }
  catch { toast('Kunde inte hämta rutten', true); return; }
  ovSeq++; ovPre = null;   // UI-25: en pågående loadRoute får inte rita över eller ersätta simuleringen
  const p = planFromElements(buildRoute(d.coords), d.osm || [], [], null);
  plan = { dest: { name: d.name }, ...p, duration: d.duration, sim: { speed: simSpeed, seed: Math.floor(Math.random() * 1e6) } };
  show('overview');
  renderOverview();
}

function startSimFeed() {
  const car = new RealCar(plan.route, plan.targets, plan.limits, plan.curves, drive.baseModel, { rand: seededRandom(plan.sim.seed) });
  const t0 = Date.now() / 1000;
  let timer = null;
  const tick = () => {
    if (!drive.engine) return;
    const obs = car.step(1);
    obs.t += t0;
    onDriveObs(obs);
    if (car.s >= plan.route.length - 2 && car.v < 0.5) clearInterval(timer);
  };
  drive.sim = { car, step: tick };
  timer = setInterval(tick, 1000 / plan.sim.speed);
  drive.stops.push(() => { clearInterval(timer); drive.sim = null;
    $('d-preview').textContent = 'Förhandsvisning på testväg · ✕ stänger';
    $('d-preview').classList.remove('sim-badge');
    $('d-preview').removeAttribute('aria-label');
    $('d-preview').hidden = true;
  });
}
$('set-sim').addEventListener('click', enterSim);

// ---------- Körning utan rutt ----------
// Vägen framåt räknas fram ur OSM:s vägnät runt bilen (horizon.js) och blir
// en vanlig rutt för körmotorn, så att släpp-signaler, kurvor, gränser och
// rullmodellen fungerar som med rutt. När bilen svänger av, eller närmar sig
// slutet av vägen framåt, räknas en ny fram.
const FREE = {
  netRadius: 1300,    // m: vägnät som ska finnas runt bilen
  keepRadius: 2600,   // m: vägnät längre bort släpps
  retryMs: 30000,     // ms innan celler som inte gick att hämta försöks igen
  rebuildMs: 1500,    // ms mellan omräkningar
  nearEnd: 700,       // m kvar av vägen framåt då den förlängs
  offDist: 20,        // m från vägen framåt (plus GPS-noggrannheten, högst 20 m)
  offAngle: 50,       // grader mellan färdriktning och väg
  trailStep: 10,      // m mellan punkter i spåret på kartan
  trailKeep: 3000,    // m spår
};

function resetFree() {
  drive.free = {
    cells: new Map(), failed: new Map(), loading: false, net: null, roads: [],
    builtAt: 0, builds: 0, dist: 0, trail: [], trailLen: 0, startWall: Date.now() / 1000, lastKey: null,
  };
}

$('free-btn').addEventListener('click', startFreeDrive);

/** Plan utan resmål: en rak bit väg tills vägnätet och färdriktningen är kända. */
function startFreeDrive() {
  plan = { free: true, dest: null, warnings: [], elements: [], horizon: null, coverage: null, osmStats: null };
  Object.assign(plan, freeRouteParts(null, drive.lastObs || { lat: 0, lon: 0 }, 0));
  startDrive();
}

/** Rak väg längs kursen när vägen framåt inte är känd. */
function straightCoords(lat, lon, heading, len = 300) {
  const r = heading * Math.PI / 180;
  const dLat = Math.cos(r) * len / 111320;
  const dLon = Math.sin(r) * len / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  return [[lon, lat], [lon + dLon, lat + dLat]];
}

/** Rutt, gränser, mål och kurvor för vägen framåt (h = null: rak väg utan mål). */
function freeRouteParts(h, obs, heading) {
  const route = buildRoute(h ? h.coords : straightCoords(obs.lat, obs.lon, heading ?? 0));
  const els = drive.free?.elements || [];
  const set = planSettings();
  const rawLimits = els.length ? assignLimits(route, els) : new Array(route.n).fill(null);
  const limits = capLimits(rawLimits, set.maxKmh);
  let targets = [], curves = [];
  if (h) {
    targets = buildTargets(route, els, limits, { ...set, noEnd: true, minTargetS: 5, skipStart: 0 });
    curves = curveTargets(route, set.aLat, { limits, skipStart: 0 });
    for (const t of targets) [t.lat, t.lon] = latLonAt(route, t.s);
  }
  return { route, rawLimits, limits, targets, curves, horizon: h };
}

/** Vägnätet runt bilen: hämtas i bakgrunden, cellerna sparas i telefonen. */
function ensureNetwork(obs) {
  const f = drive.free;
  if (f.loading || obs.accuracy > 60) return;
  const now = Date.now();
  const want = cellsAround(obs.lat, obs.lon, FREE.netRadius);
  // Närmast först: de första fyra cellerna i ett eget anrop, sedan tolv i taget
  const missing = want.filter(k => !f.cells.has(k) && !(f.failed.get(k) > now - FREE.retryMs))
    .slice(0, f.cells.size ? 12 : 4);
  if (!missing.length) return;
  f.loading = true;
  const engine = drive.engine;
  fetchOsmNetwork(missing, { cache: netCache }).then(res => {
    if (drive.engine !== engine) return;
    for (const k of missing) {
      if (res.failed.includes(k)) f.failed.set(k, Date.now());
      else f.cells.set(k, true);
    }
    const keep = new Set(cellsAround(obs.lat, obs.lon, FREE.keepRadius));
    for (const k of [...f.cells.keys()]) if (!keep.has(k)) f.cells.delete(k);
    const all = new Map((f.elements || []).map(e => [e.type + e.id, e]));
    for (const e of res.elements) all.set(e.type + e.id, e);
    // Släpp element som ligger helt utanför de celler som finns kvar
    const near = e => {
      const p = e.type === 'node' ? e : (e.geometry || [])[0];
      return p && haversine(p.lat, p.lon, obs.lat, obs.lon) < FREE.keepRadius + 1500;
    };
    f.elements = [...all.values()].filter(near);
    f.net = buildNetwork(f.elements, obs.lat, obs.lon);
    f.roads = f.net.ways.map(w => w.g);
    f.builtAt = 0;   // räkna om vägen framåt med det nya vägnätet
    // Vägnätet som användes, till rådatan (nyhämtat och från telefonens cache)
    drive.raw?.addApi('osmnet', { cells: missing, fetched: res.fetched, failed: res.failed, error: res.error, elements: res.elements });
    drive.log?.event(drive.lastObs?.t ?? Date.now() / 1000, 'network', {
      cells: f.cells.size, fetched: res.fetched.length, failed: res.failed.length, error: res.error, ways: f.net.ways.length,
    });
    if (res.failed.length && !f.netToast) { f.netToast = true; toast(`Vägdata gick inte att hämta (${res.error}). Försöker igen.`, true); }
  }).catch(e => {
    for (const k of missing) f.failed.set(k, Date.now());
    drive.log?.event(drive.lastObs?.t ?? Date.now() / 1000, 'network', { error: e.message });
  }).finally(() => { f.loading = false; });
}

/**
 * Före varje position: behövs en ny väg framåt? Bilen har lämnat den, är
 * nära slutet, eller vägnätet har kommit. force = körmotorn har sett att
 * bilen är utanför.
 */
function updateFree(obs, prevObs, force = false) {
  const f = drive.free;
  if (!f) return;
  if (prevObs && (obs.accuracy ?? 0) < 30) {
    const d = haversine(prevObs.lat, prevObs.lon, obs.lat, obs.lon);
    if (d < 200) f.dist += d;
  }
  const last = f.trail[f.trail.length - 1];
  const step = last ? haversine(last.lat, last.lon, obs.lat, obs.lon) : Infinity;
  if (step >= FREE.trailStep && (obs.accuracy ?? 0) < 30) {
    f.trail.push({ lat: obs.lat, lon: obs.lon, d: step === Infinity ? 0 : step });
    f.trailLen += step === Infinity ? 0 : step;
    while (f.trail.length > 2 && f.trailLen > FREE.trailKeep) f.trailLen -= f.trail.shift().d || 0;
  }
  ensureNetwork(obs);
  const heading = travelHeading(drive.trail, obs);
  const moving = (obs.speed ?? 0) >= HORIZON.minSpeed;
  let need = force || f.builtAt === 0 || !plan.horizon;
  let urgent = need;
  if (!need) {
    const m = matchToRoute(plan.route, obs.lat, obs.lon, drive.engine.sHint);
    const tol = FREE.offDist + Math.min(20, obs.accuracy ?? 0);
    const off = !m || m.dist > tol || (heading != null && moving && angleDiff(heading, headingAt(plan.route, m.s)) > FREE.offAngle);
    const left = m ? plan.route.length - m.s : 0;
    need = off || left < (plan.horizon.reason === 'length' ? FREE.nearEnd : 15);
    urgent = off;
  }
  if (!need) return;
  if (heading == null || (!moving && plan.horizon)) {
    // Ingen färdriktning än: behåll det som finns, men flytta den raka biten till bilen
    if (!plan.horizon && (f.builtAt === 0 || haversine(plan.route.pts[0].lat, plan.route.pts[0].lon, obs.lat, obs.lon) > 50)) setFreeRoute(null, obs, heading ?? 0);
    return;
  }
  // Avsvängd: räkna om direkt. Förlängning och försök utan känd väg högst var 1,5 s.
  if (!urgent && Date.now() - f.builtAt < FREE.rebuildMs) return;
  const h = f.net ? buildHorizon(f.net, obs.lat, obs.lon, heading) : null;
  setFreeRoute(h, obs, heading);
}

function setFreeRoute(h, obs, heading) {
  const f = drive.free;
  f.builtAt = Date.now();
  f.builds++;
  const parts = freeRouteParts(h, obs, heading);
  plan = { ...plan, ...parts, elements: f.elements || [] };
  if (drive.engine) {
    drive.engine.setRoute(plan.route, plan.targets);
    newCurveTracker(obs.t);
  }
  // Varje väg framåt med geometri till rådatan; i loggen bara när den blir en annan
  drive.raw?.addApi('horizon', {
    t: obs.t, lat: obs.lat, lon: obs.lon, heading, reason: h?.reason ?? null, name: h?.name ?? null, wayId: h?.wayId ?? null,
    coords: h ? h.coords.map(c => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6]) : null,
    targets: plan.targets.map(t => ({ s: Math.round(t.s), kmh: Math.round(t.v * 3.6), kind: t.kind, lat: t.lat, lon: t.lon })),
  });
  const key = h ? `${h.wayId}|${h.reason}` : 'none';
  if (key !== f.lastKey) {
    f.lastKey = key;
    drive.log?.event(obs.t, 'horizon', {
      lat: obs.lat, lon: obs.lon, heading, found: !!h, name: h?.name ?? null, reason: h?.reason ?? null,
      lengthM: h ? Math.round(h.length) : null, targets: plan.targets.map(t => `${t.kind}@${Math.round(t.s)}:${Math.round(t.v * 3.6)}`).join(' '),
    });
  }
}

/** Raden under ringen utan rutt: vägens namn och gräns, eller vad som saknas. */
function freeRoadText(view) {
  const f = drive.free;
  if (!f.net) return f.loading ? 'Hämtar vägnätet…' : '';
  if (!plan.horizon) return (view.v || 0) < HORIZON.minSpeed ? 'Vägen framåt visas när du kör' : 'Ingen känd väg här';
  const i = Math.min(plan.route.n - 1, Math.max(0, Math.round((view.s || 0) / plan.route.step)));
  const lim = plan.limits[i];
  return [plan.horizon.name, lim != null ? `${lim} km/h` : null].filter(Boolean).join(' · ');
}

/**
 * Varje OBD-värde: lär bränslemodellen och backen som bilen känner den.
 * Accelerationen tas över ca 3 s, eftersom bilens fart
 * kommer i hela km/h (1 km/h på 1 s är redan 0,28 m/s²).
 */
function learnFromObd(s) {
  if (!drive.engine || !drive.fuelModel) return;
  const h = drive.gasHist;
  if (s.kmh != null) {
    h.push({ t: s.t, kmh: s.kmh });
    while (h.length > 2 && s.t - h[1].t >= 3) h.shift();
  }
  if (s.kmh != null && (drive.gasLearnT == null || s.t - drive.gasLearnT >= 1)) {
    drive.gasLearnT = s.t;
    const old = h[0];
    const dt = old ? s.t - old.t : 0;
    if (dt >= 2.5 && dt <= 4.5) {
      const a = (s.kmh - old.kmh) / 3.6 / dt;
      const kmh = (s.kmh + old.kmh) / 2;
      const grade = plan?.route?.hasEle ? gradeAvg(plan.route, drive.engine.s || 0) : 0;
      const lh = drive.fuelNow?.lh;
      if (s.released === false && !s.fuelCut && lh != null) drive.fuelModel.learn(kmh, a, lh, grade);
      // Backen som bilen känner den (m/s²). Mer inbromsning än 0,8 m/s² utöver
      // rullmodellen med släppt gas är broms, inte backe.
      let hill = null;
      if (kmh >= 20) {
        if (s.released === false && !s.fuelCut) hill = drive.fuelModel.hillWithGas(kmh, a, lh);
        else if (s.released === true) hill = drive.fuelModel.hillCoasting(kmh, a);
        if (hill != null && (hill > 0.8 || hill < -1.5)) hill = null;
      }
      drive.elevGrade = kmh >= 25 && hill != null ? hill / 9.81 : null;
    } else drive.elevGrade = null;
    elevStep(s);
    if (s.kmh === 0 && s.pedalReleased !== false && !s.fuelCut && drive.fuelNow?.lh != null) drive.fuelModel.learnIdle(drive.fuelNow.lh);
  }
}

// ---------- Höjdprofil ur OBD och GPS ----------
/** Ett steg i höjdfiltret per OBD-sekund: körd sträcka ur bilens fart, OBD-backen och GPS-höjden. */
function elevStep(s) {
  const f = drive.elev;
  if (!f || s.kmh == null) return;
  const dt = drive.elevT != null ? s.t - drive.elevT : 0;
  const prevKmh = drive.elevKmh ?? s.kmh;
  drive.elevT = s.t; drive.elevKmh = s.kmh;
  if (dt < 0 || dt > 10) return;
  const o = drive.lastObs;
  const fresh = !!o && drive.obsWall != null && Date.now() / 1000 - drive.obsWall < 3 && o.alt != null;
  f.step({
    ds: (s.kmh + prevKmh) / 2 / 3.6 * dt,
    grade: drive.elevGrade,
    alt: fresh ? o.alt : null,
    altSd: fresh ? (o.altAccuracy ?? (o.accuracy != null ? o.accuracy * ELEV.altSdPerAcc : null)) : null,
    lat: o?.lat ?? null, lon: o?.lon ?? null,
  });
}

/** Körningen slutar: profilen jämnas ut, sparas per kartruta och skrivs i loggen. */
function finishElevation(t) {
  const f = drive.elev;
  if (!f || f.dist < 300 || !f.steps.some(x => x.grade != null)) return null;
  drive.elev = null; // en gång per körning
  const thin = thinProfile(f.smooth());
  const map = new ElevationMap(store.elevMap);
  const knownBefore = thin.filter(p => p.lat != null && map.at(p.lat, p.lon)).length;
  const cells = map.add(thin);
  store.elevMap = map.toJSON();
  // Jämförelse med GPS-höjden och ruttens höjddata (som har ett annat nollplan)
  const gps = compareProfile(thin, p => nearestObs(p)?.alt ?? null);
  const r = plan?.route;
  const dem = r?.hasEle ? compareProfile(thin, p => {
    const m = p.lat != null ? matchToRoute(r, p.lat, p.lon) : null;
    return m ? elevationAt(r, m.s) : null;
  }) : null;
  const cur = f.current();
  const res = {
    distM: f.dist, points: thin.length, cells, knownBefore, mapCells: map.size(),
    biasEnd: cur?.bias ?? null, gpsGradeRms: gps?.gradeRms ?? null,
    demOffsetM: dem?.offsetM ?? null, demGradeRms: dem?.gradeRms ?? null,
  };
  drive.log?.event(t, 'elevation', {
    ...res,
    // Profilen: [m från start, höjd (m, GPS:ens nollplan), osäkerhet (m), lat, lon]
    profile: thin.map(p => [Math.round(p.d), Math.round(p.h * 10) / 10, Math.round(p.sd * 10) / 10,
      p.lat != null ? Math.round(p.lat * 1e6) / 1e6 : null, p.lon != null ? Math.round(p.lon * 1e6) / 1e6 : null]),
  });
  return res;
}

/** Närmaste GPS-punkt i körningens spår (för jämförelsen i loggen). */
function nearestObs(p) {
  if (p.lat == null) return null;
  let best = null, bd = Infinity;
  for (const o of drive.altTrail || []) {
    const d = (o.lat - p.lat) ** 2 + ((o.lon - p.lon) * 0.45) ** 2;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

// ---------- Bränsle sparat genom rullning ----------
/** Rullningen slutade: räkna vad den sparade, visa det och skriv det i loggen. */
function finishSaving(reason, t) {
  const sv = drive.saving;
  if (!sv?.cur || !drive.engine) return;
  const s0 = sv.cur.s0, s1 = drive.engine.s || 0;
  const r = plan?.route;
  const grade = r?.hasEle && s1 - s0 > 20 ? (elevationAt(r, s1) - elevationAt(r, s0)) / (s1 - s0) : 0;
  const res = sv.end({
    s: s1, fuelL: drive.fuelKnown ? drive.fuelL : null, grade, reason,
    holdLh: (kmh, g) => drive.fuelModel.holdLh(kmh, g),
  });
  if (!res) return;
  drive.log?.event(t, 'saved', { ...res, grade });
  // Efter en signal visas det alltid; annars bara märkbara rullningar
  if (res.savedL > 0.002 && (res.signal || res.savedL >= 0.02)) {
    drive.badge = { text: `Rullningen sparade ca ${Math.round(res.savedL * 1000)} ml`, late: false, until: Date.now() + 6000 };
    renderObdDrive();
  }
}

// ---------- Kurvkraft ----------
/**
 * Lär gyrots axel per GPS-intervall. Svängen sedan förra positionen tas ur
 * GPS-kursen (Doppler, noggrann i fart) eller, utan kurs, ur rutten.
 * Returnerar true första gången axeln blir inlärd.
 */
function learnGyroFromGps(meter, prev, cur, routeTurn = null) {
  if (!meter) return false;
  const had = !!meter.axis;
  const dt = prev ? cur.t - prev.t : Infinity;
  const v = cur.speed ?? 0;
  let turn = null;
  if (prev && dt > 0 && dt < 2.5 && v > 3) {
    if (cur.heading != null && prev.heading != null && (prev.speed ?? 0) > 3) {
      turn = (((cur.heading - prev.heading + 540) % 360) - 180) * Math.PI / 180;
    } else if (routeTurn != null) turn = routeTurn;
  }
  if (turn == null) { meter.resetInterval(); return false; }
  meter.learnInterval(turn);
  meter.setStraight(Math.abs(turn / dt) < 0.5 * Math.PI / 180);
  return !had && !!meter.axis;
}

/**
 * Gas och broms: GPS-fartens ändring sedan förra positionen, som reserv och
 * för att lära telefonens framåtaxel. Sparar axeln och loggar första gången.
 */
function learnAccFromGps(meter, prev, cur, log, learn = true) {
  if (!meter) return;
  const dt = prev ? cur.t - prev.t : Infinity;
  const ok = prev && dt > 0.3 && dt < 2.5 && cur.speed != null && prev.speed != null
    && (cur.accuracy == null || cur.accuracy < 30);
  const dvdt = ok ? (cur.speed - prev.speed) / dt : null;
  // Under ca 7 km/h är GPS-farten för osäker för att lära av
  if (meter.learnLon(dvdt, learn && ok && Math.max(cur.speed, prev.speed) > 2)) {
    store.accAxis = { axis: meter.fwd, r2: meter.fwdR2, date: new Date().toISOString() };
    log?.event(cur.t, 'accAxis', { axis: meter.fwd.map(x => Math.round(x * 1e5) / 1e5).join(','), r2: meter.fwdR2 });
  }
}

/** Telefonen sitter oftast likadant: börja med förra körningens framåtaxel. */
function useAccAxis(meter) {
  const a = store.accAxis;
  if (a && Array.isArray(a.axis) && a.axis.length === 3) { meter.fwd = a.axis; meter.fwdR2 = a.r2; }
}

/** Signerad kursändring längs rutten mellan s0 och s1 (rad, höger positiv). */
function routeTurnBetween(route, s0, s1) {
  const i0 = Math.max(0, Math.round(s0 / route.step)), i1 = Math.min(route.n - 1, Math.round(s1 / route.step));
  let d = 0;
  for (let i = i0 + 1; i <= i1; i++) d += ((route.H[i] - route.H[i - 1] + 540) % 360) - 180;
  return d * Math.PI / 180;
}

function onDriveMotion(m) {
  drive.raw?.addMotion(m);
  if (!drive.meter) return;
  drive.meter.addMotion(m);
  if (drive.coast && m.ax != null) drive.coast.addAccel(m.t, Math.hypot(m.ax, m.ay, m.az));
  sampleCurve(m.t);
}

let gmeterAt = 0;
function sampleCurve(t) {
  if (!drive.meter) return;
  if (drive.tracker && drive.tracker.inside()) {
    const c = drive.meter.current();
    drive.tracker.sample(t, c.a, drive.meter.v, c.yaw, c.accG);
  }
  const now = performance.now();
  if (now - gmeterAt > 150) { gmeterAt = now; renderGMeter(); }
}

/**
 * G-plattan: bollen rör sig dit kraften trycker föraren. Åt höger i
 * vänstersväng och tvärtom, uppåt vid broms och nedåt vid gas. Fältet är
 * symmetriskt: total kraft upp till planerad sidokraft är grönt, 150 % gult
 * och 200 % (plattans kant) rött. Det blå stråket visar hur mycket bilen
 * bromsar av sig själv när den rullar med släppt gas, i nuvarande fart och backe.
 */
const GPAD = { R: 88, trail: 12, gMin: 0.02, coastBand: 0.035, still: 2 };

function renderGMeter() {
  if (!drive.meter || drive.view?.matdata !== 'gplatta') return;
  const tr = drive.tracker;
  const inCurve = tr && tr.inside();
  const planned = inCurve
    ? (tr.active.curve.v ** 2) / tr.active.curve.radius / 9.81
    : planSettings().aLat / 9.81;
  const c = drive.meter.current();
  const v = drive.meter.v;
  const lat = c.side, lon = c.lonSrc ? c.lonG : 0;
  const range = planned * 2;
  const clamp = x => Math.max(-1, Math.min(1, x));
  const toX = g => 100 + clamp(g / range) * GPAD.R;
  const toY = g => 100 - clamp(-g / range) * GPAD.R; // broms (negativ) uppåt

  // Rullningens inbromsning (g) i nuvarande fart och backe
  const moving = v > GPAD.still;
  let coastG = null;
  if (moving) {
    const grade = plan?.route?.hasEle ? gradeAt(plan.route, drive.engine?.s || 0) : 0;
    coastG = -decel(v, grade, drive.engine?.model || model()) / 9.81;
  }
  drawGField(coastG == null ? null : coastG / range);

  const tick = $('d-gcoast');
  tick.style.display = coastG == null ? 'none' : '';
  if (coastG != null) { const y = toY(coastG).toFixed(1); tick.setAttribute('y1', y); tick.setAttribute('y2', y); }

  const x = toX(lat), y = toY(lon);
  const ball = $('d-gball');
  ball.setAttribute('cx', x.toFixed(1));
  ball.setAttribute('cy', y.toFixed(1));
  const trail = drive.gtrail || (drive.gtrail = []);
  trail.push([x, y]);
  while (trail.length > GPAD.trail) trail.shift();
  $('d-gtrail').innerHTML = trail.slice(0, -1).map(([px, py], i, a) =>
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(3 + i * 0.4).toFixed(2)}" style="fill:var(--clay)" opacity="${((i + 1) / (a.length + 1) * 0.5).toFixed(2)}"/>`).join('');
  const g2 = x => x.toFixed(2).replace('.', ',').replace('-', '−');
  $('d-gtotal').textContent = `${g2(Math.hypot(lat, lon))} g`;
  $('d-gparts').textContent = `sida ${g2(Math.abs(lat))} g · längs ${g2(lon)} g`;
  $('d-glimit').textContent = `kurvgräns ${g2(planned)} g`;
}

const smoothstep = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
// Oliv, senap och lera; rullningens stråk i bläck
const GCOL = { green: [79, 93, 54], yellow: [214, 160, 41], red: [196, 86, 47], blue: [36, 28, 20] };

/**
 * Ritar fältets färger. Plattans koordinater är normerade (kanten = 200 %
 * av planerat), så fältet ser likadant ut för alla nivåer; bara rullningens
 * stråk flyttar sig. Ritas om när stråket flyttat sig märkbart eller storleken ändrats.
 */
function drawGField(coastN) {
  const cv = $('d-gfield');
  const n = Math.round(cv.clientWidth * Math.min(2, window.devicePixelRatio || 1));
  if (!n) return;
  const key = `${n}|${coastN == null ? '-' : Math.round(coastN * 200)}`;
  if (drive.gfieldKey === key) return;
  drive.gfieldKey = key;
  cv.width = cv.height = n;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(n, n);
  const d = img.data;
  const { green: Gc, yellow: Y, red: R, blue: B } = GCOL;
  const scale = 100 / GPAD.R; // pixlar utanför R är rött
  const bandW = 0.07;
  for (let py = 0; py < n; py++) {
    const v = -(((py + 0.5) / n) * 2 - 1) * scale; // +1 = 200 % gas … −1 = 200 % broms (normerat)
    for (let px = 0; px < n; px++) {
      const u = (((px + 0.5) / n) * 2 - 1) * scale;
      const sc = 2 * Math.hypot(u, v);
      const t1 = smoothstep((sc - 0.85) / 0.55), t2 = smoothstep((sc - 1.45) / 0.5);
      let r = Gc[0] + (Y[0] - Gc[0]) * t1, g = Gc[1] + (Y[1] - Gc[1]) * t1, b = Gc[2] + (Y[2] - Gc[2]) * t1;
      r += (R[0] - r) * t2; g += (R[1] - g) * t2; b += (R[2] - b) * t2;
      if (coastN != null) {
        const w = 0.9 * Math.exp(-(((v - coastN) / bandW) ** 2)) * (1 - smoothstep(Math.abs(u) * 2 * 0.9));
        r += (B[0] - r) * w; g += (B[1] - g) * w; b += (B[2] - b) * w;
      }
      const k = (py * n + px) * 4;
      d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}


function trackCurves(view, obs) {
  if (!drive.tracker || view.mode === 'paused') return;
  const s = view.s || 0, v = view.v || 0;
  drive.meter.setSpeed(v);
  drive.meter.setStraight(v < 0.5 || isStraightAt(plan.route, s));
  for (const ev of drive.tracker.update(s, obs.t, v, drive.meter)) {
    if (ev.type === 'exit') logCurve(ev.record, obs.t);
  }
  renderGMeter();
}

/** Ny rutt under körningen: kurvor som precis tagit slut mäts klart på den gamla. */
function newCurveTracker(t) {
  if (drive.tracker && drive.meter) for (const ev of drive.tracker.flush(drive.meter)) logCurve(ev.record, t);
  drive.tracker = new CurveTracker(plan.route, plan.curves, planSettings().aLat);
}

function logCurve(record, t) {
  const rec = { ...record };
  drive.curveLog.push(rec);
  drive.log?.event(t, 'curve', {
    s: rec.s, dir: rec.dir, radiusM: rec.radius, radiusMeasM: rec.radiusMeas, accPeakG: rec.accPeakG,
    plannedKmh: rec.plannedV * 3.6, maxKmh: rec.maxV * 3.6, plannedG: rec.plannedG, peakG: rec.peakG,
    gyroTurnDeg: rec.gyroTurn, routeTurnDeg: rec.routeTurn, valid: rec.valid, reason: rec.reason, ask: rec.ask,
  });
  checkGyroAgainstAccel(rec);
}

/**
 * Kontroll: i tydliga kurvor ska gyrot och accelerometern visa ungefär samma
 * sidokraft. Accelerometern visar normalt något mer (den får med gupp och
 * fartändringar). Skiljer de sig mycket i flera kurvor sitter telefonen
 * troligen löst, eller så är gyrots axel fel inlärd.
 */
function checkGyroAgainstAccel(rec) {
  if (!rec.valid || rec.accPeakG == null || rec.peakG < 0.1 || drive.accWarned) return;
  drive.accRatios = drive.accRatios || [];
  drive.accRatios.push(rec.accPeakG / rec.peakG);
  if (drive.accRatios.length < 5) return;
  const s = drive.accRatios.slice().sort((a, b) => a - b), med = s[Math.floor(s.length / 2)];
  if (med < 0.5 || med > 2.5) {
    drive.accWarned = true;
    drive.log?.event(drive.lastObs?.t ?? Date.now() / 1000, 'sensorMismatch', { accOverGyro: med });
    toast(med > 2.5
      ? 'Gyrot visar mycket mindre än accelerometern i kurvorna. Sitter telefonen fast i hållaren?'
      : 'Accelerometern visar mycket mindre än gyrot. Sitter telefonen fast i hållaren?', true, 7000);
  }
}

function onDriveObs(obs) {
  // GPS-vakten (UI-02): egen tidsstämpel, eftersom obsWall inte sätts under omräkning
  drive.gpsWall = Date.now() / 1000;
  if (drive.gpsState && drive.gpsState !== 'ok') { drive.gpsState = 'ok'; setGpsNote(null); }
  if (!drive.engine || drive.rerouting) return;
  // UI-18: signalens klocka följer körningens tid (GPS eller simulerad), inte väggklockan
  drive.cueClock = obs.t * 1000;
  const prevObs = drive.lastObs;
  const prevS = drive.engine.s;
  drive.lastObs = obs;
  if (obs.alt != null && drive.altTrail && drive.altTrail.length < 20000) drive.altTrail.push({ lat: obs.lat, lon: obs.lon, alt: obs.alt });
  drive.obsWall = Date.now() / 1000;
  drive.raw?.addGps(obs);
  if (plan.free) updateFree(obs, prevObs);
  const { view, events } = drive.engine.update(obs);
  if (plan.free) drive.engine.stats.distance = drive.free.dist;
  recordSpeed(view, obs);
  if (drive.meter) {
    const onRoute = !view.paused && view.mode !== 'paused';
    const rt = onRoute && prevObs ? routeTurnBetween(plan.route, prevS, drive.engine.s) : null;
    if (!drive.sim && learnGyroFromGps(drive.meter, prevObs, obs, rt)) {
      store.gyroAxis = { axis: drive.meter.axis, r2: drive.meter.axisR2, method: 'interval', date: new Date().toISOString() };
      drive.log?.event(obs.t, 'gyroAxis', { axis: drive.meter.axis.map(x => Math.round(x * 1e5) / 1e5).join(','), r2: drive.meter.axisR2 });
    }
  }
  if (drive.meter && !drive.sim) learnAccFromGps(drive.meter, prevObs, obs, drive.log, true);
  const arrived = events.some(e => e.type === 'arrived');
  if (!arrived) trackCurves(view, obs);
  logDrive(view, obs, events);
  if (drive.coast && !arrived) {
    const seg = drive.coast.addGps({
      t: obs.t, v: obs.speed, s: view.s, acc: obs.accuracy,
      grade: gradeAt(plan.route, view.s || 0),
      // Utan höjddata går backen inte att räkna bort
      ok: view.mode !== 'paused' && !view.paused && plan.route.hasEle,
      gas: obdActive() && obd.last.released === false,
      cut: obdActive() ? (obd.last.fuelCut ?? null) : null,
    });
    if (seg) handleCoastSegment(seg, obs.t);
  }
  applyLiveCoast(view);
  for (const ev of events) handleDriveEvent(ev, obs);
  checkCue();
  if (drive.engine) {
    // Fortfarande utanför rutten: försök igen om förra försöket misslyckades.
    if (drive.engine.paused === 'offroute' && !plan.free) {
      if (!events.some(e => e.type === 'offroute')) reroute(obs);
    } else drive.rerouteTries = 0;
    renderDrive(view, obs);
  }
  drive.trail.push({ t: obs.t, lat: obs.lat, lon: obs.lon, accuracy: obs.accuracy });
  while (drive.trail.length && obs.t - drive.trail[0].t > 30) drive.trail.shift();
}

/** OBD-värden för en mätpunkt i körloggen (tomt utan aktiv dosa). */
function obdFields() {
  if (!obdActive()) return {};
  const o = obd.last;
  return {
    coolant: o.coolant, load: o.load,
    cruise: o.cruise ?? null, fuelL100: drive.fuelNow?.l100 ?? null,
    pedal: o.pedal, rpm: o.rpm, obdKmh: o.kmh, pedalRaw: o.pedalRaw,
    gas: o.released == null ? null : !o.released,
    fuelLh: o.fuelRate, maf: o.maf, fuelCut: o.fuelCut,
  };
}

function logDrive(view, obs, events) {
  const L = drive.log;
  if (!L) return;
  const i = Math.min(plan.route.n - 1, Math.max(0, Math.round((view.s || 0) / plan.route.step)));
  const m = drive.meter ? drive.meter.current() : null;
  const wrote = L.sample(obs.t, {
    s: view.s, lat: obs.lat, lon: obs.lon, kmh: (obs.speed ?? view.v ?? 0) * 3.6, acc: obs.accuracy,
    mode: view.mode, limit: plan.limits[i], g: m?.g, side: m?.side, lonG: m?.lonG, rel: view.distToRelease, alt: obs.alt,
    coastAdj: drive.liveAdj ? Math.round(drive.liveAdj.dA * 1000) / 1000 : undefined,
    heading: obs.heading,
    altFused: drive.elev?.current()?.h,
    gradeObd: drive.elevGrade != null ? drive.elevGrade * 100 : undefined,
    ...obdFields(),
    other: drive.obdOther,
  });
  if (wrote) drive.obdOther = null;
  for (const ev of events) {
    const tg = ev.target;
    const at = { s: view.s, kmh: (view.v || 0) * 3.6 };
    if (ev.type === 'release') L.event(obs.t, 'release', { ...at, kind: tg.kind, targetS: tg.s, targetKmh: tg.v * 3.6, late: ev.late, brakeNeeded: ev.brakeNeeded });
    else if (ev.type === 'follow') L.event(obs.t, 'follow', { followed: ev.followed, kind: tg?.kind, targetS: tg?.s, afterS: ev.afterS ?? null, byPedal: !!ev.byPedal });
    else if (ev.type === 'reached') L.event(obs.t, 'reached', { ...at, kind: tg.kind, targetS: tg.s, targetKmh: tg.v * 3.6 });
    else if (ev.type === 'pause') L.event(obs.t, 'pause', { ...at, reason: ev.reason, acc: obs.accuracy });
    else if (ev.type === 'resume' || ev.type === 'offroute') L.event(obs.t, ev.type, at);
  }
  if (Date.now() - drive.logSavedAt > 30000) saveDriveLog();
}

function say(text) {
  if (drive.muted) return;
  if (store.settings.voice) speak(text);
}

function handleDriveEvent(ev, obs) {
  switch (ev.type) {
    case 'release':
      drive.sim?.car.onRelease(ev.target);
      if (!drive.muted) { ev.brakeNeeded ? sounds.warn() : sounds.release(); }
      setTimeout(() => say(releaseMessage(ev)), 550);
      // UI-18: 'Släpp nu' står kvar tills släppet märks; en ny signal ersätter den gamla
      drive.cue = { ...newCue(cueNow(), null, ev.target.id), brake: !!ev.brakeNeeded };
      drive.coastStart = { id: ev.target.id, dist: ev.target.s - drive.engine.s };
      drive.lastReleaseT = obs.t;
      drive.saving?.signal(obs.t, ev.target.kind);
      drive.signalLog?.push({ id: ev.target.id, label: ev.target.label, kind: ev.target.kind, targetKmh: ev.target.v * 3.6, s: ev.target.s,
        late: !!ev.late, brakeNeeded: !!ev.brakeNeeded, followed: null, afterS: null });
      break;
    case 'pause':
      drive.saving?.abort();
      drive.cue = null;
      if (plan?.free && ev.reason === 'offroute') break;
      if (!drive.muted) sounds.pause();
      say(ev.reason === 'gps' ? 'Pausad, svag GPS' : ev.reason === 'nogps' ? 'Pausad, ingen GPS' : 'Pausad');
      break;
    case 'resume':
      if (!drive.muted) sounds.resume();
      break;
    case 'offroute':
      if (plan?.free) updateFree(obs, null, true);
      else reroute(obs);
      break;
    case 'follow': {
      // Utfallet till sammanfattningens lista; i fri körning kan id upprepas
      const sg = ev.target && drive.signalLog?.findLast(x => x.id === ev.target.id && x.followed == null);
      if (sg) { sg.followed = ev.followed; sg.afterS = ev.afterS ?? null; }
      // Händelser för ett annat mål än den aktuella signalen ändrar inte körvyn
      if (drive.cue && ev.target && drive.cue.id != null && ev.target.id !== drive.cue.id) {
        drive.reactions.push({ afterS: ev.afterS ?? null, followed: ev.followed, byPedal: !!ev.byPedal, repeated: false });
        break;
      }
      drive.cue = resolveCue(drive.cue, ev.followed, cueNow());
      drive.reactions.push({ afterS: ev.afterS ?? null, followed: ev.followed, byPedal: !!ev.byPedal, repeated: !!drive.cue?.repeated });
      showCueBadge(ev.followed ? 'ack' : 'missed', ev);
      break;
    }
    case 'arrived':
      if (!drive.muted) sounds.done();
      say('Framme');
      showSummary(ev.stats, true, finishDrive(ev.stats, 'arrived', obs.t));
      break;
  }
}

/** Signalens klocka i ms: körningens tid när den finns, annars väggklockan (testkrok). */
const cueNow = () => drive.cueClock ?? Date.now();

/** UI-18: kvittot (i ringens bricka eller under instruktionen i övriga visningar) (inget ljud när signalen missades). */
function showCueBadge(phase, ev) {
  const b = cueBadge(phase, ev);
  drive.badge = b && { text: b.text, late: b.cls === 'late', muted: b.cls === 'muted', until: Date.now() + (phase === 'ack' ? CUE.ackMs : CUE.missMs) };
  renderObdDrive();
}

/** UI-18: upprepa ljudet en gång efter 3 s utan reaktion; ge upp efter ca 8 s. */
function checkCue() {
  const now = cueNow();
  const cue = drive.cue;
  if (!cue || cue.frozen || cue.state !== 'waiting') return;
  if (shouldRepeat(cue, now)) {
    cue.repeated = true;
    if (!drive.muted) { cue.brake ? sounds.warn() : sounds.release(); } // samma ljud som signalen
  }
  // Säkerhetsventil om motorns follow-händelse aldrig kommer (t.ex. efter omräkning)
  if (cuePhase(cue, now) === 'missed') {
    drive.cue = resolveCue(cue, false, cue.t0 + CUE.maxMs);
    showCueBadge('missed');
  }
}
const releasePhase = () => cuePhase(drive.cue, cueNow());
const releaseFresh = () => cueFresh(releasePhase());

/** Väntetid (ms) före nästa försök att räkna om rutten: 5, 10, 20, 40, 60 s. */
function rerouteWait(tries) {
  return tries === 0 ? 0 : Math.min(60000, 5000 * 2 ** (tries - 1));
}

/** Under denna fart (m/s) räknas ingen ny rutt: bilen står parkerad eller i kö. */
const REROUTE_MIN_V = 2;
/** Så nära målet (m) räknas avvikelse från rutten som framme. */
const ARRIVE_NEAR_M = 150;

async function reroute(obs) {
  if (plan.free || drive.rerouting) return;
  // Nära målet: framme, även om sista biten inte följer rutten (parkering, infart)
  if (plan.dest && haversine(obs.lat, obs.lon, plan.dest.lat, plan.dest.lon) < ARRIVE_NEAR_M) {
    const stats = { ...drive.engine.stats, endT: obs.t };
    drive.engine.arrived = true;
    handleDriveEvent({ type: 'arrived', stats }, obs);
    return;
  }
  // Stillastående utanför rutten (t.ex. parkerad en bit från en ort som mål):
  // ingen ny rutt förrän bilen rör sig, annars räknas den om var femte sekund.
  const v = obs.speed ?? drive.engine?.v ?? 0;
  if (v < REROUTE_MIN_V) return;
  if (Date.now() - drive.lastReroute < rerouteWait(drive.rerouteTries)) return;
  drive.rerouting = true;
  drive.lastReroute = Date.now();
  const engine = drive.engine;
  setRing('paused', 'Ny rutt', 'beräknas…', 0);
  try {
    const heading = travelHeading(drive.trail, obs);
    const r = await getRoute({ lat: obs.lat, lon: obs.lon, heading }, plan.dest);
    if (drive.engine !== engine) return;   // körningen avslutades under tiden
    bgProgress = null;
    const p = await prepare(r.coords, null, () => {}, full => applyFullPlan(full.route, full));
    if (drive.engine !== engine) return;
    const stats = drive.engine.stats;
    plan = { ...plan, ...p, duration: r.duration,
      apiRoute: { from: { lat: obs.lat, lon: obs.lon }, to: { lat: plan.dest.lat, lon: plan.dest.lon }, distance: r.distance, duration: r.duration, coords: r.coords } };
    recordApi();
    drive.engine = new DriveEngine(plan.route, plan.targets, model(), { marginS: store.settings.marginS });
    resetSpeedGraph();
    drive.engine.stats = stats;
    drive.cue = null; // ny motor: den gamla signalen följs inte upp
    newCurveTracker(obs.t);
    drive.log?.event(obs.t, 'reroute', { lat: obs.lat, lon: obs.lon, heading, tries: drive.rerouteTries + 1, route: routeMeta(plan) });
    drive.rerouteTries = 0;
    if (!drive.muted) sounds.resume();
    say('Ny rutt');
  } catch (e) {
    if (drive.engine !== engine) return;
    drive.rerouteTries++;
    drive.log?.event(obs.t, 'rerouteFailed', { tries: drive.rerouteTries, error: e.message });
    // Visa felet en gång; därefter försöker appen tyst igen.
    if (drive.rerouteTries === 1) toast(`${e.message}. Försöker igen.`, true);
    setRing('paused', 'Ny rutt', 'försöker igen…', 0);
  } finally {
    drive.rerouting = false;
  }
}

/** over = andel 0..1 av ringen i lera: farten över rullkurvan under rullningen (UI-47). */
function setRing(mode, main, sub, progress, over = 0) {
  const wrap = $('d-ringwrap');
  wrap.dataset.mode = mode;
  if (mode === 'paused') $('drive').dataset.state = 'paus';   // UI-19: även under ny rutt
  // Släpp om och Rullar: siffran först, vad den gäller under (UI-05)
  wrap.classList.toggle('lead-num', mode === 'approach' || mode === 'coasting');
  $('d-main').textContent = main;
  $('d-sub').textContent = sub;
  const p = Math.max(0, Math.min(1, progress)) * 100;
  $('d-ring').setAttribute('stroke-dasharray', `${p} ${100 - p}`);
  const o = Math.round(Math.max(0, Math.min(1, over)) * 100);
  $('d-ringover').setAttribute('stroke-dasharray', `${o} ${100 - o}`);
  wrap.classList.toggle('over', o > 0);
  wrap.classList.toggle('flash', mode === 'coasting' && releaseFresh());
}

/** "1,2 km" → ["1,2", "km"], för siffra och enhet i olika storlek. */
function splitDist(m) {
  return splitLast(fmtDist(m));
}
/** "8 s" → ["8", "s"], "→ 22 km/h" → ["→ 22", "km/h"]; "SLÄPP" står ensamt. */
function splitLast(t) {
  const i = t.lastIndexOf(' ');
  return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)];
}
/** UI-22: logiken finns i js/drive/instruction.js; här samlas tillståndet från drive och plan. */
function instruction(view) {
  return buildInstruction(view, {
    plan,
    approachDist: drive.engine?.approachDist ?? (drive.truck ? TRUCK.approachDist : 800),
    phase: view.mode === 'coasting' ? releasePhase() : null,
    freeText: plan?.free && view.mode === 'free' ? freeRoadText(view) : '',
  });
}

/** Bromsbrickan (UI-06): texten sätts bara när den ändras, så att role=status inte läser upp den hela tiden. */
function setBrakeBadge(bt) {
  if (drive.brakeTxt === bt) return;
  drive.brakeTxt = bt;
  $('d-braketxt').textContent = bt;
  $('d-brake').hidden = !bt;
}

/** Ringen som instruktion: rubrik, avstånd och båge efter läget. */
function renderRingInstr(view, ins) {
  const over = ins.urgent ? 0 : ringOver(coastDev(view));   // UI-47; inte under Släpp nu
  if (ins.big != null) setRing(view.mode, ins.label, ins.big, ins.progress, over);
  else setRing(view.mode, ins.ringHead, ins.dist != null ? fmtDist(ins.dist) : '', ins.progress, over);
  $('d-target').textContent = ins.ringNote ?? ins.note;
}

/** Ritar instruktionen efter registrets render-namn (js/drive/parts.js). */
function instrRenderer(name) {
  switch (name) {
    // UI-48: Stor ritar både ring och block, så att inget står kvar med gammalt innehåll när sizeInstr byter
    case 'stor': return (view, ins) => { renderRingInstr(view, ins); renderBlock(ins); };
    case 'timeline': return (view, ins) => renderTimeline(view, ins);
    case 'map': return (view, ins) => renderMapCard(ins);
    case 'slapp': return (view, ins, kind) => renderSlappvy(view, ins, kind);
  }
  return () => {};
}

function renderDrive(view, obs = null) {
  drive.lastView = view;
  $('d-speed').textContent = view.paused === 'nogps' ? '–' : kmh(view.v || 0);
  $('d-ringspeed').firstChild.textContent = $('d-speed').textContent;
  updateDriveLocks(view.paused === 'nogps' ? null : (view.v || 0) * 3.6);
  if (plan?.free) {
    const secs = Math.max(0, Math.round(Date.now() / 1000 - (drive.free?.startWall ?? Date.now() / 1000)));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0'), ss = String(secs % 60).padStart(2, '0');
    $('d-remaining').innerHTML = `<span class="rec-dot small" aria-hidden="true"></span>${mm}:${ss} · ${esc(fmtDist(drive.free?.dist) || '0 m')}`;
  } else $('d-remaining').textContent = view.remaining != null ? fmtDist(view.remaining) + ' kvar' : '';
  const ins = instruction(view);
  $('drive').dataset.state = driveState(ins);   // UI-19: lägesfärgen för alla visningar
  setBrakeBadge(brakeText(ins.brake));
  const v = drive.view || profile().view;
  instrRenderer(instrPart(v.instr).render)(view, ins, v.instr);
  renderSigns(view);
  renderObdDrive();
  if (!plan) return;
  const s = view.s || 0;
  if (v.nasta !== 'av') renderUpcoming(view);
  if (v.hojd === 'pa') drawGrade(view);
  if (v.matdata === 'fartkurva') {
    const graph = speedGraphData(view);
    $('d-graph').hidden = !graph;
    $('d-graphhint').hidden = !!graph;
    if (graph) drawSpeedGraph($('d-graph'), graph);
    $('d-keycoast').textContent = graph?.adjusted ? 'rullkurva · justerad' : 'rullkurva';
  }
  if (drive.showMap) {
    const moving = (view.v || 0) > 3;
    const heading = moving || drive.compass == null ? smoothHeading(plan.route, s) : drive.compass;
    const free = plan.free ? { roads: drive.free.roads, trail: drive.free.trail, horizon: !!plan.horizon } : null;
    const hd = plan.free && drive.lastObs ? (travelHeading(drive.trail, drive.lastObs) ?? heading) : heading;
    const big = !!instrPart(v.instr).hostsMap;
    const viewMeters = big ? (drive.truck ? 1600 : 700) : (drive.truck ? 900 : 450);
    // Med kartan som instruktion ligger kortet längst ner: bilen ovanför det
    const carY = big ? Math.max(0.45, 1 - 150 / Math.max(1, $('d-mapwrap').clientHeight)) : 0.8;
    drawDrive($('d-map'), plan.route, plan.targets, s, hd, { limits: plan.limits, curves: plan.curves, free, viewMeters, carY });
  }
}

/** Släppvyerna (fartmätare, rullkurva, släppljus): samma data som fartgrafen. */
function renderSlappvy(view, ins, kind) {
  const gd = plan ? speedGraphData(view) : null;
  const s = view.s || 0;
  let limit = gd?.limit ?? null;
  if (limit == null && plan) {
    const li = Math.min(plan.route.n - 1, Math.max(0, Math.round(s / plan.route.step)));
    if (plan.limits?.[li] != null) limit = plan.limits[li] / 3.6;
  }
  // UI-23: samma rubrik och avstånd som ringen (instrLine), aldrig "Gasa"
  const head = instrLine(ins);
  const sub = instrSub(ins);
  drawSlappvy($('d-cv'), kind, {
    mode: view.mode, s, v: view.paused === 'nogps' ? null : view.v || 0, target: gd?.target ?? null, profile: gd?.profile ?? null,
    releaseS: gd?.releaseS ?? null, hist: drive.speedHist || [], limit, distToRelease: view.distToRelease,
    fresh: releaseFresh(), brakeNeeded: !!view.brakeNeeded, head, sub,
    span: drive.engine?.approachDist ?? (drive.truck ? TRUCK.approachDist : 800),
  });
}

function renderBlock(ins) {
  const el = $('d-block');
  el.dataset.mode = ins.mode;
  el.classList.toggle('urgent', ins.urgent);
  // Kompakt block visar inte sub: skälet till pausen får stå i eyebrow (UI-02)
  $('d-beye').textContent = ins.mode === 'paused' && drive.blockSub === false ? ins.sub : ins.eyebrow;
  const bt = blockText(ins, { compact: drive.blockSub === false });
  $('d-bhead').textContent = bt.head;
  if (ins.big) {
    const [n, u] = splitLast(ins.big);
    $('d-bnum').innerHTML = u ? `${esc(n)}<small> ${esc(u)}</small>` : esc(n);
  } else if (ins.dist != null) {
    const [n, u] = splitDist(ins.dist);
    $('d-bnum').innerHTML = `${esc(n)}<small> ${esc(u)}</small>`;
  } else $('d-bnum').textContent = '';
  $('d-bsub').textContent = drive.blockSub === false ? '' : bt.sub;
  $('d-bbarlbl').textContent = bt.bar;
  $('d-bbar').style.width = `${Math.round(Math.max(0, Math.min(1, ins.progress)) * 100)}%`;
}

const SQUARE_KINDS = new Set(['traffic_signals', 'stop', 'give_way']);
function renderTimeline(view, ins) {
  const s = view.s || 0;
  const tgt = view.target;
  let releaseS = null, coastTo = null;
  if (view.mode === 'approach' && tgt) { releaseS = s + view.distToRelease; coastTo = tgt.s; }
  if (view.mode === 'coasting' && tgt) { releaseS = s; coastTo = tgt.s; }
  const tl = timeline(plan?.targets || [], s, { truck: drive.truck, releaseS, coastTo });
  const pct = f => `${((1 - f) * 100).toFixed(1)}%`;
  let html = '';
  if (tl.coast) html += `<div class="tl-coast" style="top:${pct(tl.coast.to)};bottom:${(tl.coast.from * 100).toFixed(1)}%"></div>`;
  for (const m of tl.marks) {
    const goal = tgt && m.target === tgt;
    html += `<div class="tl-mark${SQUARE_KINDS.has(m.target.kind) ? ' sq' : ''}${goal ? ' goal' : ''}" style="top:${pct(m.f)}"></div>`;
  }
  // Mål i rad med samma text får en gemensam etikett
  const groups = groupMarks(tl.marks, describeTarget);
  for (const g of groups) {
    const goal = tgt && g.marks.some(m => m.target === tgt);
    const dists = g.marks.map(m => fmtDist(m.dist)).join(' · ');
    html += `<div class="tl-label${goal ? ' goal' : ''}"><b>${esc(g.text)}</b><span>${esc(dists)}${goal && view.mode === 'approach' ? ' · släpp om ' + esc(fmtTimeTo(view.distToRelease, view.v)) : ''}</span></div>`;
  }
  const box = $('d-tlmarks');
  box.innerHTML = html;
  // Etiketter för mål som ligger tätt flyttas isär (bilen längst ner) men
  // stannar inom vägremsan; de som inte får plats döljs
  const H = box.clientHeight;
  const ys = placeLabels(groups.map(g => (1 - g.marks[0].f) * H), H, 42);
  box.querySelectorAll('.tl-label').forEach((el, i) => {
    if (ys[i] == null) el.hidden = true;
    else el.style.top = `${ys[i].toFixed(0)}px`;
  });
  $('d-tlscale').textContent = `${tl.scale / 1000} km`;
  $('d-tlroad').setAttribute('aria-label', tl.marks.length
    ? 'Vägen framåt: ' + tl.marks.map(m => `${describeTarget(m.target)} om ${fmtDist(m.dist)}`).join(', ')
    : `Inga fartmål inom ${tl.scale / 1000} km`);
  const card = $('d-tlcard');
  card.classList.toggle('urgent', ins.urgent);
  if (ins.urgent) {
    $('d-tleye').textContent = 'Nu'; $('d-tlhead').textContent = ins.head; $('d-tlside').textContent = '';
  } else if (ins.mode === 'approach' || ins.mode === 'coasting') {
    $('d-tleye').textContent = ins.label || ins.head;
    $('d-tlhead').textContent = ins.big ?? fmtDist(ins.dist);
    $('d-tlside').textContent = ins.mode === 'approach' ? ins.sub : (ins.ringNote || '');
  } else {
    $('d-tleye').textContent = ins.head;
    $('d-tlhead').textContent = view.distToNext != null ? fmtDist(view.distToNext) : '–';
    $('d-tlside').textContent = ins.sub || (view.next ? describeTarget(view.next) : '');
  }
}

function renderMapCard(ins) {
  const card = $('d-mapwrap').querySelector('.map-card');
  card.classList.toggle('urgent', ins.urgent);
  $('d-mapeye').textContent = ins.eyebrow || ins.head;
  $('d-maphead').textContent = ins.urgent ? ins.head
    : ins.big ? `${ins.big} ${ins.label}`
    : ins.dist != null ? `${ins.head} ${ins.mode === 'coasting' ? '· ' : ''}${fmtDist(ins.dist)}` : (ins.sub || ins.head);
}

/** Nästa mål efter det som styr nu, eller en lista med de närmaste. */
function renderUpcoming(view) {
  const v = drive.view;
  const s = view.s || 0;
  const look = drive.engine?.lookahead ?? (drive.truck ? TRUCK.lookahead : 5000);
  const ups = upcoming(plan.targets, s, { n: 4, within: look });
  if (v.nasta === 'nasta') {
    // Målet efter det som instruktionen visar: i fri väg närmaste målet, annars målet som styr
    const shown = view.mode === 'free' ? view.next : view.target;
    // UI-09: kortet visas bara när nästa mål ligger inom ca 1 km från det som visas
    const after = nextAfter(ups, shown, s);
    $('d-next').classList.toggle('far', !after);
    if (after) {
      $('d-nextt').textContent = describeTarget(after.target);
      $('d-nextd').textContent = fmtDist(after.dist);
    }
  } else {
    const rows = ups.slice(0, 3);
    $('d-listrows').innerHTML = rows.length ? rows.map(u => {
      const go = view.target && u.target === view.target;
      const sub = go && view.mode === 'approach' ? `släpp om ${fmtTimeTo(view.distToRelease, view.v)}` : go && view.mode === 'coasting' ? 'rullar nu' : '';
      return `<li${go ? ' class="go"' : ''}><b>${esc(fmtDist(u.dist))}</b><span>${esc(describeTarget(u.target))}${sub ? `<small>${esc(sub)}</small>` : ''}</span></li>`;
    }).join('') : `<li><span><small>Inga fartmål inom ${esc(fmtDist(look))}</small></span></li>`;
  }
}

/** Höjdprofilen framåt med släpp-punkt och mål. Bil 2 km, lastbil 5 km. */
function drawGrade(view) {
  const cv = $('d-grade');
  const route = plan.route;
  const s0 = view.s || 0;
  const range = drive.truck ? 5000 : 2000;
  const grade = route.hasEle ? gradeAvg(route, s0) : null;
  $('d-gradelabel').textContent = route.hasEle
    ? `Höjd · ${range / 1000} km framåt · ${grade >= 0 ? '+' : '−'}${Math.abs(grade * 100).toFixed(1).replace('.', ',')} %`
    : 'Höjddata saknas för vägen';
  cv.hidden = !route.hasEle;
  if (!route.hasEle) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const end = Math.min(route.length, s0 + range);
  const n = 60, pts = [];
  for (let i = 0; i <= n; i++) { const x = s0 + (end - s0) * i / n; pts.push([x, elevationAt(route, x)]); }
  let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
  if (hi - lo < 20) { const m = (hi + lo) / 2; lo = m - 10; hi = m + 10; }
  const X = x => (x - s0) / range * w, Y = e => 8 + (1 - (e - lo) / (hi - lo)) * (h - 14);
  const col = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  g.beginPath(); g.moveTo(0, h);
  for (const [x, e] of pts) g.lineTo(X(x), Y(e));
  g.lineTo(X(end), h); g.closePath();
  g.fillStyle = col('--surface'); g.fill();
  g.beginPath();
  pts.forEach(([x, e], i) => (i ? g.lineTo(X(x), Y(e)) : g.moveTo(X(x), Y(e))));
  g.strokeStyle = col('--muted'); g.lineWidth = 2; g.stroke();
  const tgt = view.target;
  if (tgt && tgt.s <= end) {
    const tx = X(tgt.s);
    g.strokeStyle = col('--fg'); g.lineWidth = 2;
    g.beginPath(); g.moveTo(tx, Y(elevationAt(route, tgt.s)) - 10); g.lineTo(tx, h); g.stroke();
    g.beginPath(); g.arc(tx, Y(elevationAt(route, tgt.s)) - 14, 5, 0, Math.PI * 2); g.fillStyle = col('--bg'); g.fill(); g.stroke();
  }
  if (view.mode === 'approach' && view.distToRelease <= range) {
    const rx = X(s0 + view.distToRelease);
    g.strokeStyle = col('--release'); g.setLineDash([4, 4]); g.lineWidth = 2;
    g.beginPath(); g.moveTo(rx, 4); g.lineTo(rx, h); g.stroke(); g.setLineDash([]);
    g.fillStyle = col('--accent'); g.font = canvasFont(600, 14); g.textBaseline = 'top';
    g.textAlign = rx > w - 60 ? 'right' : 'left';
    g.fillText('SLÄPP', rx + (rx > w - 60 ? -6 : 6), 2);
  }
}

/** Instruktionens storlek efter utrymmet som blir kvar. */
function sizeInstr() {
  const box = $('d-instr');
  if (!box || $('drive').hidden) return;
  const kind = drive.view?.instr || 'ring';
  const part = instrPart(kind);
  // UI-30: i pennläget ligger rubrikraden överst i ramen (padding-top)
  const innerH = box.clientHeight - (parseFloat(getComputedStyle(box).paddingTop) || 0);
  if (part.size === 'stor') {
    // UI-48: Stor visar ringen, men blocket när det är lågt eller i liggande helskärm.
    // Helskärm med ringen: farten står under ringen och tar sin höjd av utrymmet
    const avail = innerH - (drive.focus ? 54 : 0);
    const lay = bigLayout(avail, { focus: !!drive.focus, width: box.clientWidth });
    drive.bigLayout = lay;
    // Alltid: applyDriveView döljer d-block varje gång vyn används
    $('d-ringwrap').hidden = lay === 'block';
    $('d-block').hidden = lay !== 'block';
    $('drive').classList.toggle('ring-focus', !!drive.focus && lay !== 'block');
    if (lay === 'ring') {
      const sz = instrSize('ring', avail, { truck: !!drive.truck, width: box.clientWidth });
      box.style.setProperty('--ring-d', `${sz.d}px`);
      const wrap = $('d-ringwrap');
      wrap.classList.toggle('compact', sz.compact);
      wrap.classList.toggle('no-note', !sz.note);
      if (sz.compact) {
        wrap.style.setProperty('--ring-dist', `${sz.dist}px`);
        wrap.style.setProperty('--ring-head', `${Math.max(16, sz.head)}px`);
        wrap.style.setProperty('--ring-note', `${Math.max(16, sz.sub)}px`);
      }
    } else {
      const sz = instrSize('block', innerH, { truck: !!drive.truck, width: box.clientWidth });
      box.style.setProperty('--blk-num', `${sz.num}px`);
      box.style.setProperty('--blk-head', `${sz.head}px`);
      box.style.setProperty('--blk-unit', `${sz.unit}px`);
      $('d-block').classList.toggle('compact', sz.compact);
      if (drive.blockSub !== sz.sub) { drive.blockSub = sz.sub; if (drive.lastView) renderDrive(drive.lastView); }
    }
  }
  // Tidslinjens etiketter och kartan räknas i pixlar: rita om vid ny storlek
  if (part.size === 'redraw' && drive.lastView && drive.instrH !== box.clientHeight) {
    drive.instrH = box.clientHeight;
    renderDrive(drive.lastView);
  }
}

/**
 * Under en rullning mot ett mål justeras modellen efter hur bilen faktiskt
 * rullar just nu (vind, väglag, last). Gäller släppsignal, bromsvarning och
 * fartkurva tills rullningen tar slut; den sparade modellen ändras inte här.
 */
function applyLiveCoast(view) {
  if (!drive.engine || !drive.coast) return;
  const base = drive.baseModel || model();
  // Med OBD vet appen om bränslet är avstängt (motorbroms) och använder hur
  // mycket bilen brukar bromsa i just det läget, innan rullningen hunnit mätas
  const live = view.mode === 'coasting' ? drive.coast.live(base, coastStats().modeOffsets(base)) : null;
  const was = drive.liveAdj;
  drive.liveAdj = live;
  drive.engine.model = live ? { ...base, A: base.A + live.dA } : base;
  const r3 = x => x == null ? null : Math.round(x * 1000) / 1000;
  if (live && (!was || was.mode !== live.mode)) {
    drive.log?.event(drive.lastObs?.t, 'liveCoast', { dA: r3(live.dA), measured: r3(live.meas), predicted: r3(live.pred), mode: live.mode, modeOffset: r3(live.modeOffset) });
  }
}

// ---------- Fartkurva ----------
function resetSpeedGraph() {
  drive.speedHist = [];
  drive.graph = { key: null, profile: null, release: null };
}

/** Förarens fart längs rutten, för den svarta linjen i grafen. */
function recordSpeed(view, obs) {
  const h = drive.speedHist || (drive.speedHist = []);
  if (view.mode === 'paused' || view.paused || view.s == null) return;
  const v = obs.speed ?? view.v;
  if (v == null || !Number.isFinite(v)) return;
  const last = h[h.length - 1];
  if (last && view.s < last[0] - 30) h.length = 0; // ny rutt eller hopp bakåt
  if (last && Math.abs(view.s - last[0]) < 0.5) last[1] = v;
  else h.push([view.s, v]);
  while (h.length && h[0][0] < view.s - GRAPH.histKeep) h.shift();
}

/** UI-47: km/h över rullkurvan under rullningen, eller null (ingen kurva, ingen GPS). */
function coastDev(view) {
  if (view.mode !== 'coasting' || view.paused === 'nogps' || !plan) return null;
  const gd = speedGraphData(view);
  if (!gd?.profile) return null;
  return slappFas({ mode: 'coasting', s: view.s || 0, v: view.v || 0, profile: gd.profile }).dev;
}

/**
 * Grafens data när den ska visas: ett mål närmar sig (släpp om … eller
 * rullar), inom GRAPH.maxAhead, och föraren har inte valt kartan.
 */
function speedGraphData(view) {
  if (view.mode !== 'approach' && view.mode !== 'coasting') return null;
  const target = view.target;
  const s = view.s || 0, v = view.v || 0;
  if (!target || target.s - s > GRAPH.maxAhead || target.s < s) return null;
  const m = drive.engine?.model || model();
  const gr = drive.graph || (drive.graph = { key: null, profile: null, release: null });
  const key = `${target.id ?? target.s}|${target.v}|${m.A.toFixed(3)}|${m.C}`;
  if (gr.key !== key) {
    const grade = plan.route.hasEle ? x => gradeAt(plan.route, x) : () => 0;
    gr.profile = coastProfile(target, Math.max(0, target.s - GRAPH.maxAhead - GRAPH.behind - 100), grade, m);
    gr.key = key;
  }
  // Släpp-punkten följer farten fram till släppet och ligger sedan still
  const id = target.id ?? target.s;
  if (view.mode === 'approach') {
    const r = releaseOnProfile(gr.profile, v);
    gr.release = { id, s: r };
  } else if (!gr.release || gr.release.id !== id || gr.release.s == null) {
    gr.release = { id, s };
  }
  const li = Math.min(plan.route.n - 1, Math.max(0, Math.round(s / plan.route.step)));
  const limit = plan.limits?.[li] != null ? plan.limits[li] / 3.6 : null;
  return { s, v, hist: drive.speedHist || [], target, profile: gr.profile, releaseS: gr.release.s, limit, adjusted: !!drive.liveAdj, envelope: routeEnvelope(m) };
}


/** Hastighetsgräns och rekommenderad kurvfart vid bilens läge. */
function renderSigns(view) {
  if (!plan) return;
  const s = view.s || 0;
  const vk = (view.v || 0) * 3.6;
  const i = Math.min(plan.route.n - 1, Math.max(0, Math.round(s / plan.route.step)));
  const limit = plan.limits[i];
  const lim = $('d-limit');
  // UI-20: okänd gräns är en grå skylt med '?', inte en dold skylt
  lim.hidden = false;
  lim.classList.toggle('unknown', limit == null);
  lim.textContent = limit == null ? '?' : limit;
  lim.setAttribute('aria-label', limit == null ? 'Hastighetsgräns okänd' : `Hastighetsgräns ${limit}`);
  $('d-osmdot').hidden = !plan.partial;

  // Kurva vi är i, eller nästa inom 300 m
  const cur = (plan.curves || []).find(c => s >= c.s - 300 && s <= c.sEnd + 10);
  const cs = $('d-curve');
  cs.hidden = !cur;
  // UI-05: kurvskylten döljs när instruktionen redan gäller samma kurva
  const same = cur && view.target?.kind === 'curve' && (view.mode === 'approach' || view.mode === 'coasting')
    && view.target.s >= cur.s - 50 && view.target.s <= cur.sEnd + 10;
  if (same) cs.hidden = true;
  let rec = limit;
  if (cur) {
    const ck = kmh(cur.v);
    const inside = s >= cur.s;
    cs.querySelector('b').textContent = ck;
    cs.classList.toggle('left', cur.dir === 'left');
    if (inside) rec = rec == null ? ck : Math.min(rec, ck);
  }
  const over = view.paused !== 'nogps' && rec != null && vk > rec + 3;
  $('d-speed').parentElement.classList.toggle('over', over);
  $('d-ringspeed').classList.toggle('over', over);
  // UI-19: för fort visas också med form: ram (CSS) och överskottet i km/h
  const overText = over ? `+${Math.round(vk - rec)}` : '';
  for (const id of ['d-speedover', 'd-ringspeedover']) {
    $(id).textContent = overText;
    $(id).hidden = !over;
  }
}

/** Kurs längs rutten över de närmaste ca 50 m – lugnare än enskilda segment. */
function smoothHeading(route, s) {
  const [x0, y0] = xyAt(route, Math.max(0, s - 10));
  const [x1, y1] = xyAt(route, Math.min(route.length, s + 40));
  if (Math.hypot(x1 - x0, y1 - y0) < 1) return headingAt(route, s);
  return (Math.atan2(x1 - x0, y1 - y0) * 180 / Math.PI + 360) % 360;
}

$('d-sound').addEventListener('click', () => {
  drive.muted = !drive.muted;
  $('d-sound').setAttribute('aria-pressed', String(drive.muted));
  $('d-sound').setAttribute('aria-label', drive.muted ? 'Ljud av' : 'Ljud på');
  if (!drive.muted) unlockAudio();
});
/**
 * Gemensamt slut för "Framme" och Avsluta: sparar loggen, stoppar körningen
 * och ger loggens id (läst innan loggen stängs) till delningskortet.
 */
function finishDrive(stats, event, t = drive.lastObs?.t ?? Date.now() / 1000) {
  const logId = stats ? drive.log?.id ?? null : null;
  if (stats) { drive.log?.event(t, event, { s: drive.engine?.s }); saveDriveLog(stats); }
  if (stats && drive.log) store.drivenOnce = true;  // bara riktiga körningar (inte simulering/förhandsvisning)
  stopDrive();
  drive.engine = null;
  return logId;
}

/** Avsluta körningen och visa sammanfattningen. */
function endDrive() {
  if (drive.editing) setEditing(false);
  if (drive.preview) { endPreview(); return; }
  const arrived = drive.lastView?.mode === 'arrived' || (!!drive.engine && !plan?.free && drive.engine.s >= plan.route.length - 50);
  const stats = drive.engine ? { ...drive.engine.stats, endT: drive.lastObs?.t ?? null } : null;
  const logId = finishDrive(stats, 'stopped');
  if (stats && (plan?.free || stats.distance > 50 || stats.signals > 0)) showSummary(stats, arrived, logId);
  else back();
}

// Avsluta kräver att knappen hålls in, så att ett feltryck under färd inte
// avslutar körningen. Med tangentbord (click utan pekare) räcker ett tryck.
const STOP_HOLD_MS = 900;
$('d-stop').style.setProperty('--hold-ms', STOP_HOLD_MS + 'ms');  // samma tid för ringen i CSS
let stopTimer = null;
function cancelStopHold() {
  clearTimeout(stopTimer);
  stopTimer = null;
  $('d-stop').classList.remove('holding');
}
$('d-stop').addEventListener('pointerdown', e => {
  e.preventDefault();
  if (drive.preview) { endPreview(); return; }
  $('d-stop').classList.add('holding');
  stopTimer = setTimeout(() => { stopTimer = null; $('d-stop').classList.remove('holding'); endDrive(); }, STOP_HOLD_MS);
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) {
  $('d-stop').addEventListener(ev, () => {
    if (stopTimer && ev === 'pointerup') toast('Håll in ✕ för att avsluta körningen.');
    cancelStopHold();
  });
}
$('d-stop').addEventListener('contextmenu', e => e.preventDefault());
$('d-stop').addEventListener('click', e => { if (e.detail === 0) endDrive(); });
window.addEventListener('resize', () => {
  if (!$('overview').hidden && plan) { drawOverview($('ov-map'), plan.route, plan.targets, plan.curves); renderOverviewEnvelope(); }
  else if (!$('overview').hidden && ovPre) drawOverview($('ov-map'), ovPre, []);
  else if (!$('summary').hidden && sumMap && !$('sum-map').hidden) drawOverview($('sum-map'), sumMap.route, [], null, sumMap.marks);
});
// Instruktionen får det som blir över när modulerna fått sitt
if ('ResizeObserver' in window) new ResizeObserver(() => sizeInstr()).observe($('d-instr'));

// ---------- Sammanfattning ----------
/**
 * Sammanfattning efter körningen med återkoppling (UI-28): rutorna, en minikarta
 * med släpp-punkterna, vad appen lärde sig, jämförelse med förra körningen till
 * samma mål och en rad per signal (js/summary.js). Resten finns i den exporterade loggen.
 */
let sumMap = null; // {route, marks}: minikartan, ritas om vid resize
let sumBack = null; // UI-49: målet för "Kör tillbaka" (startpunkten), eller null
function showSummary(st, arrived = false, logId = null) {
  const secs = st.endT != null && st.startT != null ? st.endT - st.startT : null;
  const mins = secs != null ? Math.max(0, Math.round(secs / 60)) : null;
  const free = !!plan?.free;
  $('sum-title').textContent = free ? 'Körning utan rutt' : plan?.sim ? (arrived ? 'Simulering: framme' : 'Simulering avslutad') : arrived ? 'Framme' : 'Körning avslutad';
  const rows = [
    [fmtDist(st.distance) || '0 m', 'körd sträcka'],
    [mins != null ? `${mins} min` : '–', 'tid'],
  ];
  if (st.signals) rows.push([`${st.followed} av ${st.signals}`, 'släpp-signaler följda']);
  else rows.push(['0', 'släpp-signaler']);
  // Sena signaler räknas som i listan (följd efter en sen signal), så att rutan och listan stämmer
  const sigs = signalRows(drive.signalLog);
  const lateN = drive.signalLog ? sigs.filter(r => r.outcome === 'late').length : st.late;
  if (lateN > 0) rows.push([String(lateN), lateN === 1 ? 'sen signal' : 'sena signaler']);
  if (st.brakeWarnings > 0) rows.push([String(st.brakeWarnings), 'bromsvarningar']);
  if (drive.obdUsed) {
    const o = obdSummary();
    if (o.fuelSavedL != null && o.fuelSavedL > 0) rows.push([`${Math.round(o.fuelSavedL * 1000)} ml`, 'bränsle sparat genom att rulla (uppskattat)']);
    else if (o.fuelL != null) rows.push([`${o.fuelL.toFixed(2).replace('.', ',')} l`, 'bränsle']);
  }
  $('sum-stats').innerHTML = rows.map(([b, t]) => `<div class="stat"><b>${esc(b)}</b><span>${esc(t)}</span></div>`).join('');
  summaryLogId = logId;
  $('sum-share').hidden = !logId || !store.askShare;
  $('sum-share-btns').hidden = false;
  $('sum-share-done').hidden = true;
  // Återkopplingen per signal
  $('sum-signals').hidden = !sigs.length;
  $('sum-signal-list').innerHTML = sigs.map(r =>
    `<li class="sig-row ${r.outcome}"><span class="sig-dot" aria-hidden="true"></span>` +
    `<span class="sig-what">${esc(r.what)}</span><span class="sig-rt">${esc(r.reaction)}</span>` +
    `<span class="sig-out">${esc(r.text)}</span></li>`).join('');
  const lt = learnText(drive.coastUsed ?? 0, !!plan?.sim);
  $('sum-learn').hidden = !lt;
  $('sum-learn').textContent = lt || '';
  // Jämförelse med förra körningen till samma mål (inte fri körning, simulering
  // eller "Tillbaka till start", vars namn är detsamma för alla startpunkter)
  const destName = plan?.free || plan?.dest?.back ? null : drive.log?.meta?.dest?.name;
  const prev = findPrevious(logStore.list(), destName, logId);
  const ct = compareText(st, prev ? logStore.load(prev.id)?.stats ?? null : null);
  $('sum-compare').hidden = !ct;
  $('sum-compare').textContent = ct || '';
  const showMap = !!plan?.route && !free && sigs.length > 0;
  $('sum-map').hidden = !showMap;
  $('sum-map-key').hidden = !showMap;
  // UI-49: "Kör tillbaka" när körningen hade en rutt och startpunkten är känd
  const lo = drive.lastObs;
  sumBack = backTarget(plan, lo ? { lat: lo.lat, lon: lo.lon } : null);
  $('sum-back').hidden = !sumBack;
  resetTo('home');
  show('summary');
  // Kartan ritas när canvasen syns och har fått sin storlek
  if (showMap) {
    const m = sumMap = { route: plan.route, marks: sigs.map(r => ({ s: r.s, outcome: r.outcome })) };
    requestAnimationFrame(() => drawOverview($('sum-map'), m.route, [], null, m.marks));
  } else sumMap = null;
}

$('sum-done').addEventListener('click', () => resetTo('home'));
// UI-49: planera rutten från nuvarande position till startpunkten och öppna översikten
$('sum-back').addEventListener('click', () => {
  const d = sumBack;
  if (!d) return;
  sumBack = null;
  resetTo('home');
  planRoute(d);
});

// Frivillig delning av körningen som just slutade. Kortet förklarar vad som
// skickas, så knappen räcker som svar och ingen extra fråga visas.
let summaryLogId = null;
for (const [id, gps] of [['sum-send-gps', true], ['sum-send-nogps', false]]) {
  $(id).addEventListener('click', async () => {
    const log = summaryLogId && logStore.load(summaryLogId);
    if (!log) { toast('Loggen gick inte att läsa.', true); return; }
    const ok = await sendToDeveloper(log, gps, $(id), { ask: false });
    if (!ok) return;
    $('sum-share-btns').hidden = true;
    $('sum-share-done').textContent = `Skickad ${gps ? 'med' : 'utan'} GPS. Tack!`;
    $('sum-share-done').hidden = false;
  });
}
$('sum-share-never').addEventListener('click', () => {
  store.askShare = false;
  $('sum-share').hidden = true;
  toast('Appen frågar inte längre. Det går att ändra under Inställningar → Integritet och körningar.', false, 6000);
});

// ---------- Inställningar ----------
// Huvudsidan är en kort lista; varje rad öppnar en egen skärm (UI-29).
function enterSettings() {
  renderInstall();
  $('set-share-link').hidden = true;
  renderThemeSettings();
  const p = profile(), s = store.settings;
  $('set-vehicle-text').textContent = vehicleSummary(p.vehicle, VEHICLE_NAMES);
  $('set-view-text').textContent = describeView(p.view);
  $('set-sound-text').textContent = soundSummary(s);
  $('set-style-text').textContent = styleSummary(s);
  renderObdRow();
  $('set-priv-text').textContent = `Fråga efter körningen: ${store.askShare ? 'på' : 'av'} · ID ${store.anonId || '–'}`;
}
/** OBD-radens status på huvudsidan. */
function renderObdRow() {
  const el = $('set-obd-text');
  if (el) el.textContent = obdStatusSummary({ saved: store.obd, state: obdLink.state, name: obdLink.device?.name });
}
function enterSetSound() { $('set-voice').checked = store.settings.voice; }
function enterSetStyle() {
  const s = store.settings;
  bindRange('set-margin', 'marginS', v => `${v.toFixed(1).replace('.', ',')} s`, s);
  bindGForce(s, 'set-alat', 'aLat');
  bindRange('set-giveway', 'giveWayKmh', v => `${v} km/h`, s);
  bindRange('set-rb', 'roundaboutKmh', v => `${v} km/h`, s);
  $('set-style-reset').disabled = isStyleDefault(s);
}
function enterSetAdv() {
  renderCoastShow();
  const p = profile();
  $('set-coast-title').textContent = isTruck(p) ? 'Lastbilens rullning' : p.vehicle.kind === 'ovriga' ? 'Fordonets rullning' : 'Bilens rullning';
}
$('set-go-vehicle').addEventListener('click', () => show('settings-vehicle'));
$('set-go-sound').addEventListener('click', () => show('settings-sound'));
$('set-go-style').addEventListener('click', () => show('settings-style'));
$('set-go-obd').addEventListener('click', () => show('settings-obd'));
$('set-go-adv').addEventListener('click', () => show('settings-adv'));
$('set-view').addEventListener('click', () => show('customize'));
$('set-privacy').addEventListener('click', () => show('privacy'));
$('set-style-reset').addEventListener('click', () => {
  const prev = store.settings;
  store.settings = resetStyle(prev);
  enterSetStyle();
  toast('Körstilen är återställd.', false, 5000, { label: 'Ångra', onClick: () => { store.settings = prev; enterSetStyle(); } });
});
/** Komfort i kurvor visas i g men sparas som m/s². */
function bindGForce(s, id, key) {
  const input = $(id), out = $(id + '-out');
  const label = g => `${g.toFixed(2).replace('.', ',')} g · ${curveWord(g)}`;
  const g0 = s[key] / 9.81;
  input.value = g0.toFixed(2);
  out.textContent = label(g0);
  input.oninput = () => {
    const g = Number(input.value);
    out.textContent = label(g);
    store.settings = { ...store.settings, [key]: Math.round(g * 9.81 * 100) / 100 };
    $('set-style-reset').disabled = false;
  };
}

function bindRange(id, key, fmt, s) {
  const input = $(id), out = $(id + '-out');
  input.value = s[key];
  out.textContent = fmt(Number(s[key]));
  input.oninput = () => {
    const v = Number(input.value);
    out.textContent = fmt(v);
    store.settings = { ...store.settings, [key]: v };
    $('set-style-reset').disabled = false;
  };
}
$('set-voice').addEventListener('change', e => { store.settings = { ...store.settings, voice: e.target.checked }; });

$('set-logs').addEventListener('click', () => show('logs'));

function enterLogs() {
  $('logs-text-card').hidden = true;
  const ul = $('logs-list');
  ul.innerHTML = '';
  const list = logStore.list();
  if (!list.length) { ul.innerHTML = '<li><span class="pick">Ingen data ännu. Varje körning sparas här.</span></li>'; return; }
  for (const e of list) {
    const li = document.createElement('li');
    const when = new Date(e.startedAt).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
    const dist = e.kind === 'calibration' ? '' : (e.distanceM ? ` · ${fmtDist(e.distanceM)}` : '');
    const sent = sentLabel(store.shared, e.id);
    li.innerHTML = `<span class="log-title">${esc(e.title)}</span>
      <span class="log-meta">${esc(when)}${esc(dist)} · ${e.samples} mätpunkter · ${e.events} händelser${e.raw ? ` · rådata: ${e.raw.gps} GPS, ${e.raw.motion} sensorvärden${e.raw.api ? `, ${e.raw.api} API-svar` : ''}` : ''}${sent ? ` · skickad ${esc(sent)}` : ''}</span>
      <span class="log-btns">
        <button class="btn small primary" data-a="copy">Kopiera för analys</button>
        <button class="btn small" data-a="file">Spara fil</button>
        ${navigator.canShare ? '<button class="btn small" data-a="share">Dela</button>' : ''}
        <button class="btn small ghost danger" data-a="del">Radera</button>
      </span>
      <span class="log-btns">
        <button class="btn small" data-a="send-gps">Skicka med GPS</button>
        <button class="btn small" data-a="send-nogps">Skicka utan GPS</button>
      </span>`;
    li.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', async () => {
      const log = logStore.load(e.id);
      if (!log) { toast('Loggen gick inte att läsa.', true); return; }
      const a = b.dataset.a;
      if (a === 'copy') copyLog(log);
      if (a === 'file') downloadLog(log);
      if (a === 'share') shareLog(log);
      if (a === 'send-gps' || a === 'send-nogps') sendToDeveloper(log, a === 'send-gps', b);
      if (a === 'del') {
        if (b.dataset.sure) { logStore.remove(e.id); enterLogs(); }
        else { b.dataset.sure = '1'; b.textContent = 'Tryck igen för att radera'; }
      }
    }));
    ul.appendChild(li);
  }
}
screens.logs = enterLogs;

async function copyLog(log) {
  const text = JSON.stringify(log.toJSON());
  try {
    await navigator.clipboard.writeText(text);
    toast(`Kopierat (${Math.round(text.length / 1024)} kB). Klistra in i chatten.`);
  } catch {
    // Reserv: visa texten markerad så att den går att kopiera för hand
    if ($('logs').hidden) show('logs');
    $('logs-text-card').hidden = false;
    const ta = $('logs-text');
    ta.value = text;
    ta.focus();
    ta.select();
  }
}

/** Hela loggen med all rådata (GPS, gyro, accelerometer, kompass, API-svar). */
async function logFile(log) {
  const json = log.toJSON({ full: true });
  try { json.raw = await readRaw(log.id); } catch { json.raw = null; }
  const text = JSON.stringify(json);
  return new File([text], `${log.id}.json`, { type: 'application/json' });
}

async function downloadLog(log, file = null) {
  const f = file || await logFile(log);
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url; a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function shareLog(log) {
  const f = await logFile(log);
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'Körlogg' });
    else downloadLog(log, f);
  } catch (e) { if (e.name !== 'AbortError') downloadLog(log, f); }
}

const SEND_CONFIRM = {
  gps: 'Skicka hela körloggen till utvecklaren, med GPS-spåret?\n\n'
    + 'Med följer var du har kört (även start och resmål), tider, fart, sensordata och OBD-värden.\n\n'
    + 'Loggen används bara för att kalibrera appen. Du kan ta bort allt du skickat under Inställningar → Integritet och körningar.',
  nogps: 'Skicka körloggen till utvecklaren, utan position?\n\n'
    + 'Koordinater, färdriktning, resmål, vägnamn och kartdata tas bort. Fart, höjd, tider, sensordata och OBD-värden följer med.\n\n'
    + 'Loggen används bara för att kalibrera appen. Du kan ta bort allt du skickat under Inställningar → Integritet och körningar.',
};

/** Skickar en logg med rådata till utvecklaren, efter en fråga om ask. Returnerar true när den är skickad. */
async function sendToDeveloper(log, gps, btn, { ask = true } = {}) {
  if (ask && !confirm(gps ? SEND_CONFIRM.gps : SEND_CONFIRM.nogps)) return false;
  if (!store.anonId) store.anonId = newAnonId();
  const anonId = store.anonId;
  const { shared, key } = keyFor(store.shared, anonId);
  store.shared = shared;
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Skickar…';
  try {
    await rawClosing.get(log.id);
    const json = log.toJSON({ full: true });
    try { json.raw = await readRaw(log.id); } catch { json.raw = null; }
    const { bytes } = await sendLog({ json, gps, anonId, key, logId: log.id });
    store.shared = recordSent(store.shared, { logId: log.id, gps, at: Date.now(), bytes, anonId });
    toast(`Skickad ${gps ? 'med' : 'utan'} GPS (${fmtBytes(bytes)}). Tack!`);
    if (!$('logs').hidden) enterLogs();
    btn.disabled = false;
    btn.textContent = label;
    return true;
  } catch (e) {
    toast(e.message || 'Loggen gick inte att skicka.', true, 6000);
    btn.disabled = false;
    btn.textContent = label;
    return false;
  }
}

const fmtBytes = n => (n >= 1e6 ? `${(n / 1e6).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);

/** Länk till appen, utan frågor och fragment. */
function shareLink() {
  const url = new URL(location.href);
  url.hash = '';
  url.search = '';
  return url.toString();
}
$('set-app-share').addEventListener('click', async () => {
  const link = shareLink();
  const field = $('set-share-link');
  field.value = link;
  field.hidden = false;
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Bromsfri körning', text: 'Appen som säger när du ska släppa gasen:', url: link });
      return;
    }
    await navigator.clipboard.writeText(link);
    toast('Länken är kopierad.');
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    field.focus();
    field.select();
    toast('Markera länken och kopiera den.');
  }
});


function renderCoastShow() {
  const m = model(), st = coastStats();
  const fmt = x => x.toFixed(3).replace('.', ',');
  const learned = st.segments
    ? `Inlärt av ${st.segments} rullningar.`
    : 'Inga inlärda rullningar ännu – typvärden används.';
  $('set-coast-show').textContent = `${learned} ${describeModel(m)}.`;
  $('set-coast-show').title = `A = ${fmt(m.A)} m/s², C = ${m.C.toFixed(5).replace('.', ',')} 1/m`;
}
$('set-coast-reset').addEventListener('click', e => {
  const b = e.currentTarget;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tryck igen för att glömma'; return; }
  delete b.dataset.sure;
  b.textContent = 'Glöm inlärda rullningar';
  const all = { ...(store.coastLearn || {}) };
  delete all[coastKey()];
  store.coastLearn = all;
  renderCoastShow();
  toast('De inlärda rullningarna är borttagna. Rullprovet gäller.');
});
document.querySelectorAll('[data-test-sound]').forEach(b => b.addEventListener('click', () => {
  unlockAudio();
  sounds.release();
  if (store.settings.voice) setTimeout(() => speak('Släpp gasen, rulla mot ljuset'), 550);
}));
$('set-safety').addEventListener('click', () => show('welcome'));
$('set-reset').addEventListener('click', async () => {
  const s = readShared(store.shared);
  let keepShared = s.ids.length > 0;
  if (keepShared && confirm('Du har skickat körloggar till utvecklaren. Vill du ta bort dem från servern först? (Avbryt = behåll dem på servern; nycklarna för att ta bort dem senare sparas kvar i telefonen.)')) {
    try { await deleteShared(store.shared); store.shared = null; keepShared = false; }
    catch (e) { toast(e.message || 'Det gick inte att ta bort från servern. Inget är raderat.', true, 6000); return; }
  }
  if (!confirm(WIPE_QUESTION + (keepShared ? ' Nycklarna för det du har delat sparas, så att du kan ta bort det under Inställningar → Integritet och körningar.' : ''))) return;
  try { keysToWipe(Object.keys(localStorage), { keepShared }).forEach(k => localStorage.removeItem(k)); } catch { /* blockerad lagring */ }
  await deleteRawDb();
  location.reload();
});

// ---------- OBD-dosa ----------
const obd = { last: null, step: null, lostToast: false, state: 'off' };
const obdLink = new ObdLink({ onState: onObdState, onSample: onObdSample, onStep: step => { obd.step = step; renderObdCard(); } });

/** Ger dosan färska värden just nu? */
function obdActive() {
  return obdLink.state === 'connected' && !!obd.last && Date.now() / 1000 - obd.last.t < 3;
}

function resetDriveObd() {
  drive.obdOther = null;
  drive.reactions = [];
  drive.badge = null;
  drive.obdUsed = false;
  drive.pedalHist = [];
  drive.fuelL = 0; drive.fuelKnown = false; drive.fuelNow = null;
  drive.ebrakeM = 0; drive.fuelCutKnown = false;
  drive.obdPrevT = null;
  drive.obsWall = null;
  obd.lostToast = false;
}

/** Väggklockans tid (s) i GPS-tidens skala. */
function obsTime(wallT) {
  if (!drive.lastObs || drive.obsWall == null) return null;
  return drive.lastObs.t + (wallT - drive.obsWall);
}

/** Var gasen helt släppt (enligt OBD) hela tiden mellan t0 och t1? */
function pedalReleasedBetween(t0, t1) {
  const h = (drive.pedalHist || []).filter(p => p.t >= t0 && p.t <= t1);
  if (h.length < Math.max(2, (t1 - t0) * 0.5)) return false;
  return h.every(p => p.released);
}

/**
 * Momentan förbrukning: bränsleflöde och fart jämnas ut över ca 3 s
 * (luftflödet läses en gång i sekunden). l/100 km från 10 km/h, annars l/h.
 */
function fuelNow(prev, s, dt) {
  if (s.fuelRate == null || s.kmh == null) return prev && dt < 5 ? prev : null;
  const k = prev && dt > 0 ? Math.min(1, dt / 3) : 1;
  const lh = prev ? prev.lh + k * (s.fuelRate - prev.lh) : s.fuelRate;
  const kmh = prev ? prev.kmh + k * (s.kmh - prev.kmh) : s.kmh;
  return { lh, kmh, l100: kmh >= 10 ? lh / kmh * 100 : null, cut: !!s.fuelCut };
}

function onObdSample(s) {
  obd.last = s;
  if (!$('settings-obd').hidden) renderObdLive();
  if (!drive.engine) return;
  drive.obdUsed = true;
  drive.raw?.addObd(s);
  if (s.extra) {
    drive.raw?.addObdExtra(s.t, s.extra);
    drive.obdOther = { ...(drive.obdOther || {}), [s.extra.name]: s.extra.value };
  }
  // Dosans tid räknas om till GPS-tidens skala (positionernas tidsstämplar)
  const t = obsTime(s.t);
  const dt = drive.obdPrevT != null ? Math.min(2, s.t - drive.obdPrevT) : 0;
  drive.obdPrevT = s.t;
  if (s.fuelRate != null) { drive.fuelL += s.fuelRate * dt / 3600; drive.fuelKnown = true; }
  drive.fuelNow = fuelNow(drive.fuelNow, s, dt);
  learnFromObd(s);
  if (t != null && !drive.engine.paused) {
    const end = drive.saving.update({ t, released: s.released, s: drive.engine.s, v: s.kmh != null ? s.kmh / 3.6 : drive.engine.v, fuelL: drive.fuelKnown ? drive.fuelL : null });
    if (end) finishSaving(end, t);
  }
  if (s.fuelCut != null) drive.fuelCutKnown = true;
  if (drive.fuelCutKnown ? s.fuelCut : engineBraking(s)) drive.ebrakeM += (s.kmh || 0) / 3.6 * dt;
  if (t == null) return;
  drive.pedalHist.push({ t, released: s.released });
  while (drive.pedalHist.length && t - drive.pedalHist[0].t > 180) drive.pedalHist.shift();
  if (drive.rerouting) return;
  const events = drive.engine.pedal(t, s.released);
  for (const ev of events) {
    const tg = ev.target;
    drive.log?.event(t, 'follow', { followed: ev.followed, kind: tg?.kind, targetS: tg?.s, afterS: ev.afterS ?? null, byPedal: true });
    handleDriveEvent(ev, drive.lastObs);
  }
  renderObdDrive();
}

function onObdState(state, link) {
  renderObdChip();
  renderObdCard();
  const prev = obd.state;
  obd.state = state;
  if (!drive.engine) return;
  const t = Date.now() / 1000;
  if (state === 'lost') {
    // Varje nytt försök går via 'lost' igen; loggas bara när anslutningen tappas
    if (prev !== 'lost') drive.log?.event(t, 'obd', { state, error: link.error });
    if (!obd.lostToast) toast('OBD-dosan tappade anslutningen. Fortsätter med GPS.', true);
    obd.lostToast = true;
  } else if (state === 'connected') {
    const info = link.session?.info;
    drive.log?.event(t, 'obd', {
      state, protocol: info?.protocol, pedalPid: info?.pedalPid, version: info?.version, fuelType: info?.fuelType,
      pids: info ? [...info.supported].sort((a, b) => a - b).map(p => p.toString(16).padStart(2, '0')).join(',') : null,
    });
    if (obd.lostToast) toast('OBD-dosan är ansluten igen.');
    obd.lostToast = false;
  }
  renderObdDrive();
}

/** Ansluter till den sparade dosan vid körstart, om webbläsaren minns den. */
async function autoConnectObd() {
  const saved = store.obd;
  if (!saved || !saved.auto || obdLink.state !== 'off') return;
  const dev = obdLink.device && obdLink.device.id === saved.id ? obdLink.device : await knownDevice(saved.id);
  if (dev) obdLink.connect(dev).catch(() => {});
}

/** Väljer dosa i Chromes lista (måste ske i en tryckning) och ansluter. */
async function pickAndConnectObd() {
  try {
    const dev = await chooseDevice();
    store.obd = { id: dev.id, name: dev.name || 'OBD-dosa', auto: store.obd?.auto ?? true };
    obd.step = null;
    await obdLink.connect(dev);
  } catch (e) {
    if (e.message !== 'Ingen dosa valdes.') toast(e.message, true);
    renderObdCard();
  }
}

function renderObdChip() {
  const chip = $('d-obd');
  if (!chip) return;
  const st = obdLink.state;
  chip.hidden = !store.obd;
  chip.className = 'obd-chip ' + ({ connected: 'on', lost: 'lost', connecting: 'busy', testing: 'busy' }[st] || '');
  chip.setAttribute('aria-label', { connected: 'OBD-dosa ansluten', lost: 'OBD-dosan tappad, ansluter igen', connecting: 'Ansluter OBD-dosa', testing: 'Ansluter OBD-dosa' }[st] || 'Anslut OBD-dosa');
}
$('d-obd').addEventListener('click', () => {
  const st = obdLink.state;
  if (st === 'connected' || st === 'connecting' || st === 'testing') return;
  if (obdLink.device) obdLink.connect(obdLink.device).catch(e => toast(e.message, true));
  else pickAndConnectObd();
});

/** Momentan förbrukning som text: l/100 km när bilen rullar, annars l/h. */
function fuelNowText(f) {
  if (!f) return '';
  const n1 = x => x.toFixed(1).replace('.', ',');
  if (f.cut && f.lh < 0.05) return '<b>0</b> l/100 km';
  if (f.l100 != null) return `<b>${n1(Math.min(99, f.l100))}</b> l/100 km`;
  return `<b>${n1(f.lh)}</b> l/h`;
}

/** Förbrukning som värde och enhet för rutan "Bränsle". */
function fuelCell(f) {
  if (!f) return { v: '–', u: '' };
  const n1 = x => x.toFixed(1).replace('.', ',');
  if (f.cut && f.lh < 0.05) return { v: '0', u: 'l/100 km' };
  if (f.l100 != null) return { v: n1(Math.min(99, f.l100)), u: 'l/100 km' };
  return { v: n1(f.lh), u: 'l/h' };
}

/** Exempelvärden för förhandsvisningen av körvyn. */
const PREVIEW_OBD = { t: Infinity, pedal: 0, released: true, rpm: 1150, fuelCut: true, load: 14, coolant: 88 };

/** Körtid i sekunder (GPS-tid sedan första positionen). */
function driveSecs() {
  const t0 = drive.engine?.stats?.startT;
  return t0 != null && drive.lastObs ? Math.max(0, drive.lastObs.t - t0) : null;
}
/** Körd sträcka i meter. */
function driveDist() {
  if (plan?.free) return drive.free?.dist ?? null;
  return drive.engine?.stats?.distance ?? null;
}

/** Exempelvärden för fälten i förhandsvisningen (de som inte kommer från PREVIEW_OBD). */
const PREVIEW_FIELDS = { bransle: { v: '0', u: 'l/100 km' }, sparat: { v: '35', u: 'ml' }, snitt: { v: '54', u: 'km/h' }, tid: { v: '12:40', u: '' }, kord: { v: '11,4', u: 'km' } };

/** Värde och enhet för ett fält i rutorna. s = senaste OBD-värden (eller null). */
function fieldValue(id, s) {
  const none = { v: '–', u: '' };
  const n1 = x => x.toFixed(1).replace('.', ',');
  if (drive.preview && PREVIEW_FIELDS[id]) return PREVIEW_FIELDS[id];
  switch (id) {
    case 'gas': return !s ? none : s.cruise ? { v: 'farthållare', u: '' } : s.pedal != null ? { v: `${Math.round(s.pedal)}`, u: '%' } : none;
    case 'bransle': return s ? fuelCell(drive.fuelNow) : none;
    case 'varvtal': return s?.rpm != null ? { v: Math.round(s.rpm).toLocaleString('sv-SE'), u: '' } : none;
    case 'last': return s?.load != null ? { v: `${Math.round(s.load)}`, u: '%' } : none;
    case 'kylvatska': return s?.coolant != null ? { v: `${Math.round(s.coolant)}`, u: '°C' } : none;
    case 'sparat': {
      if (!drive.saving || !drive.obdUsed) return none;
      const ml = Math.round(drive.saving.totalL() * 1000);
      return ml >= 1000 ? { v: n1(ml / 1000), u: 'l' } : { v: String(ml), u: 'ml' };
    }
    case 'lutning': {
      const lv = drive.lastView;
      if (!plan?.route || !lv) return none;
      const g = gradeAvg(plan.route, lv.s || 0, 50) * 100;
      const r = Math.round(g * 10) / 10;
      return { v: (r > 0 ? '+' : r < 0 ? '−' : '') + n1(Math.abs(r)), u: '%' };
    }
    case 'snitt': {
      const t = driveSecs(), d = driveDist();
      return t > 10 && d != null ? { v: String(Math.round(d / t * 3.6)), u: 'km/h' } : none;
    }
    case 'tid': {
      const t = driveSecs();
      if (t == null) return none;
      const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = Math.floor(t % 60);
      return { v: h ? `${h}:${String(m).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`, u: h ? 'h' : '' };
    }
    case 'kord': {
      const d = driveDist();
      return d == null ? none : d < 1000 ? { v: String(Math.round(d / 10) * 10), u: 'm' } : { v: n1(d / 1000), u: 'km' };
    }
  }
  return none;
}

/** Pedalbågen, brickan och värdena i körvyn, efter profilens val. */
function renderObdDrive() {
  if (!drive.engine && !drive.preview) return;
  const mode = drive.view?.bilvarden || 'gas';
  const falt = normalizeFields(drive.view?.falt);
  const live = drive.preview || obdActive();
  const s = drive.preview ? PREVIEW_OBD : live ? obd.last : null;
  // Rutorna syns utan dosa om något fält inte behöver den, och alltid när körvyn redigeras
  const on = mode !== 'av' && (live || drive.editing || (mode === 'allt' && falt.some(f => !FIELDS[f].obd)));
  const arc = $('d-pedalarc');
  arc.toggleAttribute('hidden', !live || mode === 'av');
  const row = $('d-obdrow');
  const wasHidden = row.hidden;
  row.hidden = !on;
  // UI-30: rubrikraden (namn, ⇄, ×) följer ramens synlighet i redigeringsläget
  if (drive.editing && wasHidden !== row.hidden) renderEditUi();
  row.classList.toggle('all', mode === 'allt');
  if (live) {
    arc.classList.toggle('released', !!s.released);
    $('d-pedalfg').setAttribute('stroke-dasharray', `${(s.pedal ?? 0).toFixed(1)} 100`);
  }
  const ebrake = $('d-ebrake');
  ebrake.hidden = !live || !(s.fuelCut ?? engineBraking(s));
  if (live) ebrake.textContent = s.fuelCut ? 'Bränsle av' : 'Motorbroms';
  if (on && mode === 'allt') {
    const ed = !!drive.editing;
    const plus = ed && falt.length < MAX_FIELDS;
    // Samma rutor som förut: bara värdena byts, så att ett tryck på en ruta inte tappas
    const key = `${falt.join(',')}|${ed}`;
    if (row.dataset.cells !== key) {
      row.dataset.cells = key;
      row.querySelectorAll('.obd-cell').forEach(c => c.remove());
      const label = id => esc(FIELDS[id].label);
      const html = falt.map((id, i) => (ed
        ? `<button type="button" class="obd-cell" data-slot="${i}" aria-label="${label(id)}: byt eller ta bort"><span>${label(id)}</span><b></b></button>`
        : `<span class="obd-cell"><span>${label(id)}</span><b></b></span>`)).join('')
        + (plus ? '<button type="button" class="obd-cell ed-plus" data-slot="add" aria-label="Lägg till ruta"><span>Lägg till</span><b>+</b></button>' : '');
      row.style.setProperty('--cells', String(Math.max(1, falt.length + (plus ? 1 : 0))));
      row.insertAdjacentHTML('afterbegin', html);
    }
    const cells = row.querySelectorAll('.obd-cell:not(.ed-plus) > b');
    falt.forEach((id, i) => {
      const f = fieldValue(id, s);
      // Text i stället för siffra (farthållare) får mindre stil för att rymmas i cellen
      cells[i].className = /^[a-zåäö]/i.test(f.v) ? 'txt' : '';
      cells[i].innerHTML = `${esc(f.v)}${f.u ? `<small> ${esc(f.u)}</small>` : ''}`;
    });
    $('d-obdline').innerHTML = '';
  } else {
    row.querySelectorAll('.obd-cell').forEach(c => c.remove());
    delete row.dataset.cells;
  }
  if (on && mode !== 'allt') {
    const gas = fieldValue('gas', s), rpm = fieldValue('varvtal', s);
    $('d-obdline').innerHTML = `gas <b>${esc(gas.v)}${gas.u ? ' ' + esc(gas.u) : ''}</b> · <b>${esc(rpm.v)}</b> rpm`;
  }
  const b = drive.badge;
  const badge = $('d-badge');
  badge.hidden = !b || Date.now() > b.until;
  if (b && !badge.hidden) { badge.textContent = b.text; badge.className = 'ring-badge' + (b.late ? ' late' : '') + (b.muted ? ' muted' : ''); }
  // UI-18: utanför ringen visas samma kvitto under instruktionen, i alla andra visningar
  const rc = $('d-receipt');
  const showRc = !badge.hidden && !(instrPart(drive.view?.instr).size === 'stor' && drive.bigLayout !== 'block');
  rc.hidden = !showRc;
  if (showRc) { rc.textContent = b.text; rc.className = 'cue-receipt' + (b.late ? ' late' : '') + (b.muted ? ' muted' : ''); }
}

const PROTOCOLS = {
  1: 'SAE J1850 PWM', 2: 'SAE J1850 VPW', 3: 'ISO 9141-2', 4: 'ISO 14230-4 (KWP)', 5: 'ISO 14230-4 (KWP, snabb)',
  6: 'CAN 11 bit, 500 kbit/s', 7: 'CAN 29 bit, 500 kbit/s', 8: 'CAN 11 bit, 250 kbit/s', 9: 'CAN 29 bit, 250 kbit/s', A: 'SAE J1939',
};
const protocolName = p => (p ? PROTOCOLS[p.replace(/^A(?=.)/, '').toUpperCase()] || p : '–');
const PEDAL_NAME = { 0x5a: 'gaspedal (relativ)', 0x49: 'gaspedal', 0x45: 'gasspjäll (relativt)', 0x11: 'gasspjäll' };

/** OBD-kortet under Inställningar → OBD-dosa (och statusraden på huvudsidan). */
function renderObdCard() {
  renderObdRow();
  if (!$('obd-card')) return;
  const saved = store.obd;
  const st = obdLink.state;
  const info = obdLink.session?.info;
  const busy = st === 'connecting' || st === 'testing';
  const on = st === 'connected';
  $('obd-card').classList.toggle('off', !saved && !busy && !on);
  $('obd-dot').className = 'obd-dot ' + (on ? 'on' : busy || st === 'lost' ? 'busy' : '');
  const name = saved?.name || obdLink.device?.name || 'OBD-dosa';
  $('obd-title').textContent = on ? `${name} · ansluten`
    : busy ? `${name} · ${st === 'testing' ? 'testar vad bilen redovisar…' : 'ansluter…'}`
    : st === 'lost' ? `${name} · tappad, försöker igen`
    : saved ? `${name} · inte ansluten` : 'Ingen dosa ansluten';
  $('obd-sub').textContent = on ? obdRateText()
    : obdLink.error && !busy ? obdLink.error
    : saved ? 'Slå på tändningen och tryck på Anslut.'
    : 'Med en OBD-dosa (Bluetooth 4.0/BLE) läser appen gaspedalen, farten och varvtalet direkt från bilen. Utan dosa används GPS som förut.';
  $('obd-steps').hidden = !!saved || on || busy;

  const test = $('obd-test');
  test.hidden = !info && !busy;
  if (!test.hidden) {
    const sup = info?.supported || new Set();
    const has = pid => sup.has(pid);
    const rows = busy && !info?.supported?.size ? [['…', obd.step === 'protokoll' ? 'Letar bilens protokoll' : 'Startar dosan', '']] : [
      ['yes', 'Dosa', info?.version || '–'],
      ['yes', 'Protokoll', protocolName(info?.protocol)],
      [has(0x0d) ? 'yes' : 'no', 'Fart', has(0x0d) ? 'finns' : 'saknas, GPS används'],
      [has(0x0c) ? 'yes' : 'no', 'Varvtal', has(0x0c) ? 'finns' : 'saknas'],
      [info?.pedalPid != null ? 'yes' : 'no', 'Gaspedal', info?.pedalPid != null ? PEDAL_NAME[info.pedalPid] : 'saknas, GPS används'],
      [has(0x5e) || has(0x10) ? 'yes' : 'no', 'Bränsle', has(0x5e) ? 'bränsleflöde' : has(0x10) ? 'räknas ur luftflödet' : 'saknas'],
      [has(0x03) ? 'yes' : 'no', 'Avstängt bränsle', has(0x03) ? 'syns' : 'syns inte, motorbroms uppskattas'],
    ];
    test.innerHTML = rows.map(([m, k, v]) => `<li><span class="mark ${m}">${m === 'yes' ? '✓' : m === 'no' ? '–' : '…'}</span><span>${esc(k)}</span><span class="v">${esc(v)}</span></li>`).join('');
  }
  $('obd-live').hidden = !on;
  $('obd-auto-row').hidden = !saved;
  $('obd-auto').checked = !!saved?.auto;
  $('obd-connect').hidden = on || busy;
  $('obd-connect').textContent = saved ? 'Anslut' : 'Anslut OBD-dosa';
  $('obd-retest').hidden = !on;
  $('obd-disconnect').hidden = !on && st !== 'lost';
  $('obd-forget').hidden = !saved;
  $('obd-hint').textContent = bleSupported()
    ? 'Fungerar i Chrome på Android. Dosan ska inte parkopplas i telefonens Bluetooth-inställningar.'
    : 'Den här webbläsaren saknar Bluetooth. Använd Chrome på Android.';
  if (on) renderObdLive();
}

function obdRateText() {
  const rate = obd.last?.rate;
  return rate ? `${rate.toFixed(1).replace('.', ',')} avläsningar per sekund` : 'Läser…';
}

function renderObdLive() {
  const s = obd.last;
  if (!s || $('obd-live').hidden) return;
  $('obd-sub').textContent = obdRateText();
  $('obd-kmh').textContent = s.kmh != null ? `${Math.round(s.kmh)} km/h` : '–';
  $('obd-rpm').textContent = s.rpm != null ? `${Math.round(s.rpm).toLocaleString('sv-SE')} rpm` : '–';
  $('obd-pedal').textContent = s.pedal != null ? `${Math.round(s.pedal)} %` : '–';
  const bar = $('obd-pedalbar');
  bar.style.width = `${s.pedal ?? 0}%`;
  bar.className = s.released ? 'released' : '';
  $('obd-coolant').textContent = s.coolant != null ? `${Math.round(s.coolant)} °C` : '–';
  $('obd-load').textContent = s.load != null ? `${Math.round(s.load)} %` : '–';
  const other = Object.entries(s.other || {}).filter(([k]) => k !== 'coolantC' && k !== 'loadPct').sort(([a], [b]) => a.localeCompare(b));
  $('obd-other-n').textContent = other.length ? `(${other.length} värden)` : '(läses…)';
  if ($('obd-other-box').open) {
    $('obd-other').innerHTML = other.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'number' ? v.toLocaleString('sv-SE', { maximumFractionDigits: 2 }) : v)}</dd>`).join('');
  }
}

$('obd-connect').addEventListener('click', () => {
  if (obdLink.device && store.obd && obdLink.device.id === store.obd.id) {
    obd.step = null;
    obdLink.connect(obdLink.device).catch(() => renderObdCard());
  } else pickAndConnectObd();
});
$('obd-retest').addEventListener('click', () => {
  const dev = obdLink.device;
  obdLink.disconnect();
  obd.step = null;
  if (dev) obdLink.connect(dev).catch(() => renderObdCard());
});
$('obd-disconnect').addEventListener('click', () => obdLink.disconnect());
$('obd-forget').addEventListener('click', async () => {
  const dev = obdLink.device;
  obdLink.disconnect();
  try { await dev?.forget?.(); } catch { /* stöds inte */ }
  store.obd = null;
  obd.last = null;
  obdLink.session = null;
  obdLink.error = null;
  renderObdCard();
});
$('obd-auto').addEventListener('change', e => {
  if (store.obd) store.obd = { ...store.obd, auto: e.target.checked };
});

/** Median av talen, eller null. */
function median(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function obdSummary() {
  const r = (drive.reactions || []).filter(x => x.byPedal && x.afterS != null).map(x => x.afterS);
  const km = (drive.engine?.stats.distance ?? 0) / 1000;
  return {
    reactMedianS: median(r),
    fuelL: drive.fuelKnown ? drive.fuelL : null,
    fuelPer100: drive.fuelKnown && km > 1 ? drive.fuelL / km * 100 : null,
    ebrakeKm: drive.ebrakeM / 1000,
    fuelCutKnown: drive.fuelCutKnown,
    fuelSavedL: drive.saving?.list.length ? drive.saving.totalL() : null,
    fuelSavedSignalL: drive.saving?.list.length ? drive.saving.signalL() : null,
    savedCoasts: drive.saving?.list.length ?? 0,
  };
}


/** Stapel per signal: tid till släppt gas, orange om sen eller inte släppt. */

// ---------- Fordon, körvy och tema ----------
// Varje fordon har en profil (id = fordonet) med sin körvy. Valt fordon
// sparas i store.vehicle; temat gäller hela appen (store.theme).
let profCache = null;
/** En profil per fordon (sparade eller standard). */
function profiles() { return profCache || (profCache = vehicleProfiles(store.profiles)); }
/** Valt fordons profil; under förhandsvisning den som förhandsvisas. */
function profile() {
  if (drive.preview && drive.previewProfile) return drive.previewProfile;
  const kind = isVehicleKind(store.vehicle) ? store.vehicle : 'bil';
  return profiles().find(p => p.id === kind);
}
function saveProfile(p) {
  store.profiles = profiles().map(x => (x.id === p.id ? normalizeProfile(p) : x));
  profCache = null;
}
function setVehicle(kind) { store.vehicle = kind; profCache = null; }

/**
 * Äldre versioner hade fria profiler och en vald profil. Den valda profilens
 * fordon blir valt, så att fordonsvalet inte visas för den som redan kört.
 */
function migrateOldProfiles() {
  if (store.vehicle || (!store.profiles && !store.activeProfile)) return;
  const m = migrateProfiles(store.profiles, store.activeProfile);
  store.profiles = m.profiles;
  store.vehicle = m.vehicle;
  store.activeProfile = null;
  profCache = null;
}

/** Fordonet som bild (symbolerna i index.html). Lastbilen med släp är bredare. */
function vehicleArt(kind, cls = '') {
  const w = kind === 'lastbil' ? 360 : 160;
  return `<svg class="${cls}" viewBox="0 0 ${w} 84" preserveAspectRatio="xMinYMax meet" aria-hidden="true"><use href="#v-${kind}"/></svg>`;
}

/** Temat på hela appen: valt, eller telefonens läge med "Matcha system". */
const darkMq = matchMedia('(prefers-color-scheme: dark)');
/** Testkrok för skärmbilder (se README, "Skärmbilder och testkrok"). */
const demoHook = parseDemoParams(location.search);
function applyTheme() {
  // Testkrokens tema gäller bara i minnet och sparas aldrig
  const hookTema = demoHook?.theme && (demoHook.theme === 'dark' ? 'morkt' : 'ljust');
  const t = resolveTheme(hookTema || store.theme, darkMq.matches);
  if (document.documentElement.dataset.theme !== t) {
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]').content = t === 'dark' ? '#241C14' : '#F4EDE1';
    drive.gfieldKey = null;
  }
}
darkMq.addEventListener?.('change', () => {
  applyTheme();
  if (!$('settings').hidden) renderThemeSettings();
});

/** Visar profilens delar i körvyn och flyttar kartan dit den ska. */
function applyDriveView(p) {
  const v = p.view;
  drive.view = v;
  drive.truck = isTruck(p);
  drive.blockSub = null;
  applyTheme();
  $('drive').classList.toggle('small-speed', v.fart === 'liten');
  $('d-truck').hidden = !drive.truck;
  $('d-truck').textContent = truckChip(p);
  // Delarna läses ur registret (js/drive/parts.js); d-obdrow sköts av renderObdDrive
  for (const [id, on] of Object.entries(partVisibility(v))) $(id).hidden = !on;
  const part = instrPart(v.instr);
  $('drive').classList.toggle('ring-focus', !!drive.focus && part.size === 'stor' && drive.bigLayout !== 'block');
  const mini = miniMapOn(v);
  (part.hostsMap ? $('d-mapwrap') : $('d-miniwrap')).prepend($('d-map'));
  drive.showMap = !!part.hostsMap || mini;
  drive.gfieldKey = null;
  drive.instrH = null;
  $('d-dest').textContent = plan?.free ? 'Körning utan rutt' : (plan?.dest?.name || '');
  renderInstrDots(v.instr);
  renderEditUi();
}

/** Prickarna under instruktionen: vilken av visningarna som visas. */
function renderInstrDots(cur) {
  // UI-23: bara visningarna i svepet; är en annan vald (från Anpassa) lyser ingen prick
  const list = SWIPE_INSTR;
  if ($('d-dots').children.length !== list.length) $('d-dots').innerHTML = '<i></i>'.repeat(list.length);
  $('d-dots').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', list[i] === cur));
  const next = VIEW_LABELS.instr[nextInstr(cur, 1)];
  $('d-dots').setAttribute('aria-label', `Visning: ${VIEW_LABELS.instr[cur]}. Byt till ${next}.`);
}

/**
 * Byter instruktion mitt i körningen, runt om bland Ring, Släppljus och Karta
 * (SWIPE_INSTR, UI-23); övriga visningar väljs under Anpassa.
 * Valet sparas i fordonets körvy, så att nästa körning börjar med det.
 * Under förhandsvisningen ändras bara det som förhandsvisas.
 */
function switchInstr(dir) {
  if ($('drive').hidden) return;
  if (drive.locks?.swipe && !drive.preview) { toast('Stanna för att ändra körvyn', false, 2000); return; }
  const instr = nextInstr(drive.view?.instr || profile().view.instr, dir);
  updateView(v => ({ ...v, instr }), { instr });
  const box = $('d-instr');
  box.classList.remove('switching');
  void box.offsetWidth;
  box.classList.add('switching');
  toast(VIEW_LABELS.instr[instr], false, 1500);
}

/**
 * Ändrar körvyn under körningen (fn: gammal vy → ny vy) och visar den direkt.
 * Ändringen sparas i fordonets körvy, så att nästa körning börjar med den.
 * Under förhandsvisningen ändras bara det som förhandsvisas (och Anpassa).
 */
function updateView(fn, logData = null) {
  const cur = profile();
  const view = fn(cur.view);
  if (view === cur.view) return;
  const p = normalizeProfile({ ...cur, view });
  if (drive.preview) {
    drive.previewProfile = p;
    // Startad från Körvyn: ändringen sparas direkt, som där
    if (edit) { edit.view = { ...p.view }; saveEditView(); }
  } else {
    saveProfile(p);
    if (drive.engine) drive.log?.event(drive.lastObs?.t ?? Date.now() / 1000, 'view', logData || { view: p.view });
  }
  applyDriveView(profile());
  requestAnimationFrame(() => {
    sizeInstr();
    if (drive.lastView) renderDrive(drive.lastView);
    else renderObdDrive();
  });
}

// ---------- Redigera körvyn (pennan) ----------
// Varje del får knappar för att byta och ta bort, rutorna kan bytas,
// tas bort och läggas till, och under delarna listas det som går att lägga till.
// Delarna och deras namn står i registret (EDIT_TARGETS, partName i js/drive/parts.js).

function setEditing(on) {
  drive.editing = !!on;
  $('drive').classList.toggle('editing', drive.editing);
  const b = $('d-edit');
  b.setAttribute('aria-pressed', String(drive.editing));
  b.setAttribute('aria-label', drive.editing ? 'Klar med körvyn' : 'Redigera körvyn');
  if (!drive.editing) closeFieldSheet();
  // Värden (#d-obdrow) visas först av renderObdDrive; rubrikraden ska följa ramens synlighet.
  renderObdDrive();
  renderEditUi();
  requestAnimationFrame(() => {
    sizeInstr();
    if (drive.lastView) renderDrive(drive.lastView);
  });
}

/** UI-30: rubrikraden i varje dels ram (namn, Byt, ×) och panelen Delar, efter körvyn som visas. */
function renderEditUi() {
  document.querySelectorAll('#drive .ed-tools').forEach(el => el.remove());
  const v = drive.view;
  $('d-edadd').hidden = !drive.editing || !v;
  if (!drive.editing || !v) return;
  for (const [id, key] of EDIT_TARGETS) {
    const el = $(id);
    if (el.hidden) continue;
    const swap = partOptions(key).length > 1;
    const name = partName(key);
    const tools = document.createElement('div');
    tools.className = 'ed-tools';
    tools.innerHTML = `<span class="ed-name">${esc(VIEW_LABELS[key]?.title || name)}</span>`
      + (swap ? `<button type="button" data-part="${key}" aria-label="Byt ${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-3-3M20 16H6l3 3"/></svg></button>` : '')
      + (key !== 'instr' ? `<button type="button" data-remove="${key}" aria-label="Ta bort ${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button>` : '');
    el.appendChild(tools);
  }
  $('d-edchips').innerHTML = editRows(v).map(r => {
    if (r.toggle) {
      return `<label class="ed-row"><span>${esc(r.title)}</span>`
        + (r.disabled ? `<b>${esc(r.label)}</b>` : `<input type="checkbox" role="switch" data-toggle="${r.key}"${r.on ? ' checked' : ''}>`)
        + '</label>';
    }
    return `<button type="button" class="ed-row" data-part="${r.key}"><span>${esc(r.title)}</span><b>${esc(r.label)}</b><span aria-hidden="true">›</span></button>`;
  }).join('');
}

/** UI-04: dölj penna och helskärm i fart och stäng pennläget om bilen börjar rulla. */
function updateDriveLocks(vKmh) {
  drive.locks = driveLocks(vKmh, { preview: !!drive.preview, prev: drive.locks });
  $('drive').classList.toggle('moving', drive.locks.edit);
  if (drive.locks.edit && drive.editing) { setEditing(false); toast('Stanna för att ändra körvyn', false, 2500); }
}
/** Låsningen följer inte med till nästa körning eller förhandsvisning. */
function resetDriveLocks() {
  drive.locks = null;
  $('drive').classList.remove('moving');
}

$('d-edit').addEventListener('click', () => {
  if (drive.locks?.edit && !drive.editing && !drive.preview) { toast('Stanna för att ändra körvyn'); return; }
  setEditing(!drive.editing);
});

/**
 * Helskärm: bara farten och instruktionen syns (övriga delar döljs, men
 * finns kvar i körvyn). Där webbläsaren kan döljs även dess ramar.
 */
function setFocus(on) {
  drive.focus = !!on;
  $('drive').classList.toggle('focus', drive.focus);
  $('drive').classList.toggle('ring-focus', drive.focus && (drive.view?.instr || 'ring') === 'ring');
  $('d-full').setAttribute('aria-pressed', String(drive.focus));
  $('d-full').setAttribute('aria-label', drive.focus ? 'Lämna helskärm' : 'Helskärm');
  const el = document.documentElement;
  try {
    if (drive.focus && el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    if (!drive.focus && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  } catch { /* helskärm stöds inte: bara layouten ändras */ }
  requestAnimationFrame(() => {
    sizeInstr();
    if (drive.lastView) renderDrive(drive.lastView);
  });
}
$('d-full').addEventListener('click', () => {
  if (!drive.focus && drive.locks?.edit && !drive.preview) { toast('Stanna för att ändra körvyn'); return; }
  if (drive.editing) setEditing(false);
  setFocus(!drive.focus);
});
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && drive.focus) setFocus(false);
});
$('drive').addEventListener('click', e => {
  if (!drive.editing) return;
  // Farten: ett tryck byter mellan stor och liten
  if (e.target.closest('.speed-now')) { updateView(v => swapPart(v, 'fart')); return; }
  const t = e.target.closest('[data-part], [data-remove], [data-slot]');
  if (!t) return;
  e.stopPropagation();
  if (t.dataset.part) openPartSheet(t.dataset.part);
  else if (t.dataset.remove) {
    // × tar bort delen; Ångra lägger tillbaka samma val om pennläget är kvar
    const key = t.dataset.remove, prev = drive.view?.[key];
    updateView(v => removePart(v, key));
    toast(`${VIEW_LABELS[key]?.title || partName(key)} är borttagen.`, false, 6000, { label: 'Ångra', onClick: () => {
      if ($('drive').hidden || !drive.editing) return;
      updateView(v => addPart(v, key, prev));
    } });
  } else if (t.dataset.slot != null) openFieldSheet(t.dataset.slot === 'add' ? 'add' : Number(t.dataset.slot));
});

// Brytarna i panelen Delar (Höjdprofil, Liten karta)
$('d-edchips').addEventListener('change', e => {
  const key = e.target.dataset?.toggle;
  if (!key) return;
  updateView(v => ({ ...v, [key]: e.target.checked ? partOptions(key)[0] : 'av' }));
});

/** UI-30: väljaren för en del. Instruktionen väljs i en karusell med miniatyrer, Av står sist. */
function openPartSheet(key) {
  const v = drive.view;
  if (!v || !VIEW_OPTIONS[key]) return;
  const sheet = $('d-edsheet');
  sheet.dataset.part = key;
  delete sheet.dataset.slot;
  $('d-edsheet-t').textContent = VIEW_LABELS[key].title;
  const box = $('d-edfields');
  box.classList.toggle('carousel', key === 'instr');
  box.innerHTML = partOptions(key).map(o => (key === 'instr'
    ? `<button type="button" class="ed-card" role="radio" aria-checked="${o === v.instr}" data-opt="${o}">`
      + `<span class="prof-thumb" data-thumb="${o}" aria-hidden="true"></span>`
      + `<b>${esc(VIEW_LABELS.instr[o])}</b><small>${esc(INSTR_HINTS[o])}</small></button>`
    : `<button type="button" class="pill" role="radio" aria-checked="${o === v[key]}" data-opt="${o}">${esc(VIEW_LABELS[key][o])}</button>`)).join('');
  box.querySelectorAll('[data-thumb]').forEach(el => renderThumb(el, { ...v, instr: el.dataset.thumb }));
  $('d-edsheet-rm').hidden = true;
  sheet.hidden = false;
  const cur = box.querySelector('[aria-checked="true"]');
  cur?.scrollIntoView({ inline: 'center', block: 'nearest' });
  cur?.focus({ preventScroll: true });
}

/** Väljaren för en ruta: vilket fält den visar (slot = index eller 'add'). */
function openFieldSheet(slot) {
  const falt = normalizeFields(drive.view?.falt);
  const cur = slot === 'add' ? null : falt[slot];
  delete $('d-edsheet').dataset.part;
  $('d-edfields').classList.remove('carousel');
  $('d-edsheet').dataset.slot = String(slot);
  $('d-edsheet-t').textContent = slot === 'add' ? 'Lägg till ruta' : `Byt ${FIELDS[cur].label.toLowerCase()} mot`;
  $('d-edfields').innerHTML = FIELD_IDS
    .filter(id => slot !== 'add' || !falt.includes(id))
    .map(id => `<button type="button" class="pill" role="radio" aria-checked="${id === cur}" data-field="${id}">${esc(FIELDS[id].label)}${FIELDS[id].obd ? '<small> OBD</small>' : ''}</button>`).join('');
  $('d-edsheet-rm').hidden = slot === 'add';
  $('d-edsheet').hidden = false;
  $('d-edfields').querySelector('[aria-checked="true"], .pill')?.focus();
}
function closeFieldSheet() { $('d-edsheet').hidden = true; }
$('d-edfields').addEventListener('click', e => {
  const o = e.target.closest('[data-opt]');
  if (o) {
    e.stopPropagation();
    const part = $('d-edsheet').dataset.part, opt = o.dataset.opt;
    closeFieldSheet();
    if (part === 'instr') updateView(v => (v.instr === opt ? v : { ...v, instr: opt }), { instr: opt });
    else if (part) updateView(v => (v[part] === opt ? v : { ...v, [part]: opt }));
    return;
  }
  const b = e.target.closest('[data-field]');
  if (!b) return;
  e.stopPropagation();
  const slot = $('d-edsheet').dataset.slot;
  const id = b.dataset.field;
  closeFieldSheet();
  updateView(v => (slot === 'add' ? addField(v, id) : setField(v, Number(slot), id)));
});
$('d-edsheet-rm').addEventListener('click', e => {
  e.stopPropagation();
  const slot = Number($('d-edsheet').dataset.slot);
  closeFieldSheet();
  updateView(v => removeField(v, slot));
});
$('d-edsheet-x').addEventListener('click', e => { e.stopPropagation(); closeFieldSheet(); });

// Svep åt sidan på instruktionen byter visning: åt vänster nästa, åt höger förra
let instrSwipe = null;
$('d-instr').addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  instrSwipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
});
$('d-instr').addEventListener('pointerup', e => {
  const sw = instrSwipe;
  instrSwipe = null;
  if (!sw || sw.id !== e.pointerId) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (Math.abs(dx) >= 50 && Math.abs(dx) > 1.5 * Math.abs(dy) && performance.now() - sw.t < 1000) switchInstr(dx < 0 ? 1 : -1);
});
$('d-instr').addEventListener('pointercancel', () => { instrSwipe = null; });
$('d-dots').addEventListener('click', () => switchInstr(1));
document.addEventListener('keydown', e => {
  if ($('drive').hidden || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target.closest?.('input, textarea, select')) return;
  if (e.key === 'ArrowRight') switchInstr(1);
  else if (e.key === 'ArrowLeft') switchInstr(-1);
});

/** Liten skiss av körvyn i appens tema. */
function renderThumb(el, view) {
  el.classList.toggle('dark', document.documentElement.dataset.theme === 'dark');
  const main = instrPart(view.instr).thumb;
  const mods = thumbMods(view);
  el.innerHTML = `<i class="t-top"></i><i class="t-main"><i class="${main}"></i></i>${'<i class="t-mod"></i>'.repeat(mods)}<i class="t-foot"></i>`;
}

/** Hem: valt fordon som en liten bild; ett tryck öppnar Inställningar → Fordon. */
function renderHomeVehicle() {
  const p = profile();
  const name = VEHICLE_NAMES[p.vehicle.kind];
  $('home-veh').innerHTML = `${vehicleArt(p.vehicle.kind)}<span>${esc(name)}</span>`;
  $('home-veh').setAttribute('aria-label', `Fordon: ${name}. Tryck för att byta.`);
}
$('home-veh').addEventListener('click', () => show('settings-vehicle'));

/** Inställningar: fordonet byts med ett tryck. Lastbilen har vikt, släp och högsta fart. */
function renderVehicleSettings() {
  const p = profile();
  $('set-vehicle').innerHTML = VEHICLE_KINDS.map(k => `
    <button class="vrow" role="radio" aria-checked="${k === p.vehicle.kind}" data-v="${k}">
      <span>${VEHICLE_NAMES[k]}</span>${vehicleArt(k, 'art')}
      <span class="dot"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></span>
    </button>`).join('');
  const truck = isTruck(p);
  $('set-truck').hidden = !truck;
  if (!truck) return;
  $('set-weight').value = p.vehicle.weightT;
  $('set-weight-out').textContent = `${String(p.vehicle.weightT).replace('.', ',')} t`;
  $('set-trailer').checked = p.vehicle.trailer;
  pillGroup($('set-maxkmh'), TRUCK.maxKmhChoices.map(k => [k, `${k} km/h`]), p.vehicle.maxKmh,
    k => { saveProfile({ ...profile(), vehicle: { ...profile().vehicle, maxKmh: k } }); }, renderVehicleSettings);
}
$('set-vehicle').addEventListener('click', e => {
  const b = e.target.closest('[data-v]');
  if (!b || b.dataset.v === profile().vehicle.kind) return;
  setVehicle(b.dataset.v);
  renderVehicleSettings();
  $('set-vehicle').querySelector(`[data-v="${b.dataset.v}"]`)?.focus();
});
$('set-weight').addEventListener('input', e => {
  $('set-weight-out').textContent = `${String(Number(e.target.value)).replace('.', ',')} t`;
});
$('set-weight').addEventListener('change', e => {
  saveProfile({ ...profile(), vehicle: { ...profile().vehicle, weightT: Number(e.target.value) } });
});
$('set-trailer').addEventListener('change', e => {
  saveProfile({ ...profile(), vehicle: { ...profile().vehicle, trailer: e.target.checked } });
});

function renderThemeSettings() {
  const cur = store.theme;
  $('set-theme').innerHTML = THEMES.map(([id, label]) =>
    `<button type="button" role="radio" aria-checked="${id === cur}" data-t="${id}">${label}</button>`).join('');
}
$('set-theme').addEventListener('click', e => {
  const b = e.target.closest('[data-t]');
  if (!b) return;
  store.theme = b.dataset.t;
  applyTheme();
  renderThemeSettings();
  $('set-theme').querySelector(`[data-t="${b.dataset.t}"]`)?.focus();
});

// ---------- Körvyn ----------
// Varje val sparas direkt; edit är kopian som förhandsvisningen utgår från.
let edit = null;
function enterCustomize() {
  edit = normalizeProfile(JSON.parse(JSON.stringify(profile())));
  renderCustomize();
}
/** Spara bara körvyn: fordonets värden kan ha ändrats under Inställningar. */
function saveEditView() {
  if (!edit) return;
  saveProfile({ ...profile(), view: { ...edit.view } });
}

/** Grupp med valbara piller (radioknappar). */
function pillGroup(box, options, current, onPick, rerender = renderCustomize) {
  box.setAttribute('role', 'radiogroup');
  box.innerHTML = '';
  for (const [value, label] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(value === current));
    b.textContent = label;
    b.addEventListener('click', () => { onPick(value); rerender(); });
    box.appendChild(b);
  }
}

/** Körvyn: miniatyr och sammanfattning; delarna väljs i pennläget (UI-30). */
function renderCustomize() {
  const p = edit;
  renderThumb($('cu-thumb'), p.view);
  $('cu-vehicle').textContent = describeVehicle(p);
  $('cu-parts').textContent = describeView(p.view);
}
$('cu-reset').addEventListener('click', () => {
  const base = DEFAULT_PROFILES.find(x => x.id === edit.vehicle.kind) || DEFAULT_PROFILES[0];
  const prev = { ...edit.view };
  const std = normalizeProfile({ ...edit, view: { ...base.view } }).view;
  if (JSON.stringify(std) === JSON.stringify(normalizeProfile(edit).view)) { toast('Körvyn är redan standard.'); return; }
  edit.view = { ...base.view };
  saveEditView();
  renderCustomize();
  // Ångra bara om föraren är kvar på Körvyn för samma fordon: annars skulle
  // den gamla vyn skrivas in i ett annat fordons profil.
  const id = profile().id;
  toast('Körvyn är återställd.', false, 6000, {
    label: 'Ångra',
    onClick: () => {
      if (!edit || $('customize').hidden || profile().id !== id) return;
      edit.view = prev; saveEditView(); renderCustomize();
    },
  });
});
// Redigera körvyn: förhandsvisningen öppnas direkt i pennläget; varje ändring sparas (updateView)
$('cu-preview').addEventListener('click', () => { previewDrive(normalizeProfile(edit)); if (drive.preview) setEditing(true); });

// ---------- Förhandsvisning av körvyn ----------
// Körvyn med profilens delar på en testväg, utan GPS. Riktig rendering, så
// att det man ser är det man får.
let previewSaved = null;
function previewDrive(p, mode = 'approach') {
  if (drive.engine) return;
  previewSaved = { plan };
  drive.preview = true;
  drive.previewProfile = p;
  resetDriveLocks();
  $('d-preview').textContent = 'Förhandsvisning på testväg · ✕ stänger';
  $('d-preview').classList.remove('sim-badge');
  $('d-preview').removeAttribute('aria-label');
  const d = demoData();
  plan = { ...planFromElements(buildRoute(d.coords), d.elements, [], null), dest: { name: 'Testväg (förhandsvisning)' }, free: false };
  applyDriveView(p);
  $('d-preview').hidden = false;
  show('drive');
  const s = 380, v = Math.min(70, planSettings().maxKmh || 70) / 3.6;
  const target = plan.targets.find(t => t.s > s + 200) || plan.targets[0];
  // Fasta lägen för testkroken (?demo=drive&mode=…); 'release' är "Släpp nu", 'late' "Sent – släpp nu"
  const base = { s, v, target, next: target, remaining: plan.route.length - s };
  drive.cue = mode === 'release' || mode === 'late' ? newCue(Date.now(), mode) : null;
  const view = mode === 'approach' ? {
    ...base, mode, distToNext: target ? target.s - s : null,
    distToRelease: target ? Math.max(60, Math.round((target.s - s) * 0.45)) : 240, brakeNeeded: false,
  } : mode === 'release' || mode === 'late' || mode === 'coasting' || mode === 'over' ? { ...base, mode: 'coasting', distToTarget: target ? target.s - s : 300 }
    : mode === 'paused' ? { ...base, mode: 'paused', paused: 'offroute' }
    : { ...base, mode: 'arrived', s: plan.route.length, v: 0, remaining: 0 };
  if (mode === 'over') {   // UI-47: 9 km/h över rullkurvan, bågen blir halv
    // Läget flyttas närmare målet, där farten (kurvan + 9) ligger klart under
    // hastighetsgränsen, så att bilden bara visar avvikelsen mot rullkurvan.
    const gd = speedGraphData(view);
    if (gd?.profile && target) {
      const lim = gd.limit != null ? gd.limit * 3.6 : 70;
      let s2 = s;
      while (s2 < target.s - 50 && profileAt(gd.profile, s2) * 3.6 + 9 > lim - 6) s2 += 10;
      const pv = profileAt(gd.profile, s2);
      Object.assign(view, { s: s2, distToTarget: target.s - s2, remaining: plan.route.length - s2 });
      if (pv != null) { view.v = pv + 9 / 3.6; view.brake = { reason: 'forFort', overKmh: 9 }; }
    }
  }
  requestAnimationFrame(() => {
    sizeInstr();
    renderDrive(view);
    if (drive.view.matdata === 'gplatta') {
      drawGField(null);
      $('d-gtotal').textContent = '0,08 g';
      $('d-gparts').textContent = 'sida 0,03 g · längs −0,07 g';
      $('d-glimit').textContent = `kurvgräns ${(planSettings().aLat / 9.81).toFixed(2).replace('.', ',')} g`;
    }
  });
}
/** Tillbaka från förhandsvisningen till Anpassa. */
function endPreview(goBack = true) {
  if (!drive.preview) return;
  drive.preview = false;
  drive.previewProfile = null;
  plan = previewSaved?.plan ?? null;
  previewSaved = null;
  drive.cue = null;
  resetDriveLocks();
  $('d-preview').hidden = true;
  applyTheme();
  if (!goBack) return;
  if (stack.length > 1) back();
  else resetTo('home');
}

// ---------- Integritet ----------
function enterPrivacy() {
  $('pv-ask').checked = store.askShare;
  $('pv-id').textContent = store.anonId || '–';
}
$('pv-ask').addEventListener('change', e => { store.askShare = e.target.checked; });
$('pv-newid').addEventListener('click', () => {
  store.anonId = newAnonId();
  enterPrivacy();
  toast('Nytt ID. Ny data kan inte kopplas till den gamla.');
});
$('pv-export').addEventListener('click', async () => {
  const s = readShared(store.shared);
  const data = {
    anonId: store.anonId,
    askAfterDrive: store.askShare,
    note: 'Körloggar skickas bara när du trycker på Skicka, efter en körning eller under Exportera data.',
    sentFromThisPhone: s.sent.map(x => ({ ...x, at: new Date(x.at).toISOString() })),
    onServer: null,
  };
  if (s.ids.length) {
    try { data.onServer = await listShared(store.shared); } catch (e) { data.onServer = { error: e.message }; }
  } else data.onServer = [];
  const f = new File([JSON.stringify(data, null, 2)], 'bromsfri-delat.json', { type: 'application/json' });
  downloadLog(null, f);
});
$('pv-delete').addEventListener('click', async () => {
  const s = readShared(store.shared);
  if (!s.ids.length) { toast('Inget har skickats, så det finns inget att ta bort.'); return; }
  if (!confirm('Ta bort alla körloggar du har skickat till utvecklaren?')) return;
  try {
    const n = await deleteShared(store.shared);
    store.shared = null;
    toast(n ? `Borttaget: ${n} ${n === 1 ? 'logg' : 'loggar'}.` : 'Det fanns inget kvar på servern.');
  } catch (e) { toast(e.message || 'Det gick inte att ta bort.', true, 6000); }
});

// ---------- Start ----------
/**
 * Äldre versioner delade appen med en API-nyckel i länken (?key=… eller
 * #key=…) och sparade nyckeln i telefonen. Nyckeln finns nu på servern: en
 * sådan nyckel tas bort ur adressfältet och ur telefonen och används inte.
 */
function dropOldKey() {
  store.dropOldKey();
  try {
    const url = new URL(location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    if (!url.searchParams.has('key') && !hash.has('key')) return;
    url.searchParams.delete('key');
    hash.delete('key');
    const rest = hash.toString();
    history.replaceState(null, '', url.pathname + url.search + (rest ? '#' + rest : ''));
  } catch { /* adressen lämnas som den är */ }
}
dropOldKey();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

migrateOldProfiles();
applyTheme();
if (!store.safetyAck) {
  // Första gången: säkerhetsinformationen, sedan fordonsvalet
  onboarding = true;
  show('welcome');
} else if (!store.vehicle) {
  onboarding = true;
  show('vehicle');
} else {
  if (!store.onboarded) store.onboarded = true;
  // Resa som pågick när sidan laddades om: hämta samma rutt igen
  const trip = store.lastTrip;
  show('home');
  if (trip && trip.stage && Date.now() - trip.at < TRIP_MAX_AGE) {
    const wasDriving = trip.stage === 'driving';
    if (trip.dest) planRoute(trip.dest);
    if (wasDriving) toast('Sidan laddades om. Rutten är hämtad igen – tryck Starta för att fortsätta.', false, 7000);
  }
}

// Testkroken: körvyn i ett fast läge, bara när välkomst och fordonsval är klara
if (demoHook && store.safetyAck && store.vehicle) {
  const p = profile();
  previewDrive(normalizeProfile(demoHook.instr ? { ...p, view: { ...p.view, instr: demoHook.instr } } : p), demoHook.mode);
  $('d-preview').hidden = true; // ren bild utan förhandsvisningsbricka
  plan.dest = { name: 'Testväg' }; // och utan ordet förhandsvisning i sidfoten
  $('d-dest').textContent = plan.dest.name;
}

// Gör det lättare att felsöka i konsolen. simStep(n) stegar en simulerad körning n sekunder.
window.__bromsfri = { store, plan: () => plan, ApiError, show,
  simStep: (n = 1) => { for (let i = 0; i < n && drive.sim; i++) drive.sim.step(); return drive.lastView?.mode ?? null; } };


