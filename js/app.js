// Bromsfri körning – appens vyer och flöden.
import { tok } from './theme.js';
import { haversine, angleDiff, headingXY } from './geo.js';
import { store, osmCache, netCache } from './store.js';
import { getRoute, elevations, ApiError } from './api.js';
import { buildRoute, headingAt, curveTargets, gradeAt, gradeAvg, elevationAt, matchToRoute, latLonAt } from './route.js';
import { fetchOsmAlongRoute, fetchOsmNetwork, cellsAround, assignLimits, buildTargets, signalsAlong } from './osm.js';
import { buildNetwork, buildHorizon, HORIZON } from './horizon.js';
import { FuelModel } from './fuelmodel.js';
import { CoastSaving } from './fuelsave.js';
import { ElevationFuser, ElevationMap, ELEV, thinProfile, compareProfile } from './elevation.js';
import { DEFAULT_MODEL, buildEnvelope } from './physics.js';
import { DriveEngine, releaseMessage, travelHeading, gpsSilence } from './drive.js';
import { LateralMeter, CurveTracker, isStraightAt } from './lateral.js';
import { DriveLog, makeLogStore } from './logbook.js';
import { RawRecorder, readRaw, deleteRaw, persistStorage } from './rawstore.js';
import { shortestSimRoute } from './home.js';
import { newCue, resolveCue, cuePhase, shouldRepeat, cueBadge, cueFresh, CUE } from './releasecue.js';
import { roadDataDoneText } from './format.js';
import { CoastLearner, CoastStats, acceptSegment } from './coastlearn.js';
import { ObdLink, chooseDevice, knownDevice, engineBraking, shouldAutoConnect, bleSupported } from './obd.js';
import { createDriveSession, createDriveUi } from './drive/state.js';

// Körloggar i telefonens lagring
const safeStorage = {
  getItem: k => { try { return localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: k => { try { localStorage.removeItem(k); } catch { /* blockerad */ } },
};
const logStore = makeLogStore(safeStorage, { onRemove: id => deleteRaw(id) });
import { unlockAudio, sounds, speak, PRIO, audioNeedsUnlock, onAudioState } from './audio.js';
import {
  normalizeProfile, vehicleProfiles, migrateProfiles, vehicleSettings, capLimits, vehicleModel, coastKeyFor,
  resolveTheme, describeView, truckChip, isTruck, isVehicleKind, nextInstr, SWIPE_INSTR,
  VIEW_LABELS, VEHICLE_KINDS, VEHICLE_NAMES,
} from './profiles.js';
import { newAnonId } from './anonid.js';
import { parseDemoParams } from './demohook.js';
import { addSpoken, spokenAt, flushPendingSpoken } from './speechlog.js';
import { choiceGroup, listRow } from './ui/components.js';
import { applyTextTier } from './ui/textscale.js';
import { targetKmh } from './drive/instruction.js';
import { instrPart, partVisibility, miniMapOn } from './drive/parts.js';
import { RealCar, seededRandom } from './sim.js';
import { sendLog, keyFor, recordSent } from './upload.js';
import * as homeScreen from './screens/home.js';
import * as logsScreen from './screens/logs.js';
import * as privacyScreen from './screens/privacy.js';
import * as settingsScreen from './screens/settings.js';
import * as summaryScreen from './screens/summary.js';
import * as overviewScreen from './screens/overview.js';
import * as prefsScreen from './screens/prefs.js';
import * as obdScreen from './screens/obd.js';
import * as customizeScreen from './screens/customize.js';
import * as previewScreen from './drive/preview.js';
import { renderGMeter, drawGField, setRing, setBrakeBadge, renderDrive, sizeInstr, resetSpeedGraph, recordSpeed, speedGraphData, renderObdDrive, init as initRender } from './drive/render.js';
import { setEditing, renderEditUi, resetDriveLocks, setFocus, init as initEdit } from './drive/edit.js';
import { show, back, resetTo, depth as navDepth, init as initNav } from './ui/nav.js';
import { normalize, push as pushToast, next as nextToast, dropScreenScoped, toastBottom } from './ui/toastq.js';
import {
  isIOS, needsMotionPermission, requestMotionPermission, startPosition, locationGranted,
  watchGps, watchMotion, watchCompass, keepAwake,
} from './sensors.js';

const $ = id => document.getElementById(id);
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- Navigering (js/ui/nav.js) ----------
let onboarding = false;
const guarded = () => !$('drive').hidden && (!!driveSession.engine || !!driveUi.preview);

// UI-15: toasten köas (js/ui/toastq.js) och läggs ovanför skärmens knappar, i körvyn under farten.
let tq = { cur: null, queue: [] }, toastTimer = null;
/**
 * Kort meddelande. Både toast(msg, isErr, ms, action) och toast(msg, { err, ms, action });
 * action = { label, fn } (eller onClick) ger en knapp (Ångra, Försök igen). Fel ligger kvar tills ✕,
 * utom med sticky: false (fel som appen själv försöker igen med eller går förbi).
 */
function toast(msg, a, ms, action) { applyToast(pushToast(tq, normalize(msg, a, ms, action))); }
function applyToast(s) { tq = s; if (s.changed !== false) renderToast(); }
function toastBtn(t, cls, text, fn, aria) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  if (aria) b.setAttribute('aria-label', aria);
  b.addEventListener('click', fn);
  t.appendChild(b);
}
function renderToast() {
  const t = $('toast'), it = tq.cur;
  clearTimeout(toastTimer);
  if (!it) { t.hidden = true; $('drive').classList.remove('has-toast'); return; }
  t.innerHTML = `<span>${esc(it.msg)}</span>`;
  if (it.action) toastBtn(t, 'toast-act', it.action.label, () => { applyToast(nextToast(tq)); it.action.fn(); });
  if (it.sticky) toastBtn(t, 'toast-x', '✕', () => applyToast(nextToast(tq)), 'Stäng');
  t.classList.toggle('err', it.err);
  t.hidden = false;
  placeToast(t);
  if (!it.sticky) toastTimer = setTimeout(() => applyToast(nextToast(tq)), it.ms);
}
/**
 * I körvyn: i en statusrad under farten, i farten-kolumnens bredd. Raden reserveras (.drive-top får
 * padding) så att toasten inte täcker instruktionen eller prickarna. Annars ovanför skärmens .actions,
 * eller under överkanten när .actions inte syns (liggande, lågt fönster).
 */
function placeToast(t) {
  const drive = !$('drive').hidden;
  t.classList.toggle('in-drive', drive);
  const d = $('drive');
  d.classList.remove('has-toast');
  if (drive) {
    const r = document.querySelector('#drive .drive-top')?.getBoundingClientRect();
    const top = r ? r.bottom : 60, w = r ? r.width : window.innerWidth - 32;
    t.style.left = r ? `${Math.round(r.left + r.width / 2)}px` : '';
    t.style.maxWidth = `${Math.round(w)}px`;
    // I pennläget skrollar körvyn: farten kan ligga ovanför skärmen, så toasten stannar överst
    t.style.top = `max(${Math.round(top + 6)}px, calc(8px + env(safe-area-inset-top)))`;
    t.style.bottom = '';
    d.style.setProperty('--toast-h', `${Math.ceil(t.getBoundingClientRect().height) + 6}px`);
    d.classList.add('has-toast');
  } else {
    t.style.left = t.style.maxWidth = '';
    const a = document.querySelector('.screen:not([hidden]) > .actions');
    const b = toastBottom({ viewportH: window.innerHeight, actionsTop: a ? a.getBoundingClientRect().top : null });
    if (b == null) {
      // Under headern (inte över dess knappar), annars överst
      const hb = document.querySelector('.screen:not([hidden]) header')?.getBoundingClientRect().bottom;
      t.style.top = hb > 0 && hb < window.innerHeight / 2 ? `${Math.round(hb + 8)}px` : 'calc(8px + env(safe-area-inset-top))';
      t.style.bottom = 'auto';
    } else {
      t.style.bottom = `calc(${b}px + env(safe-area-inset-bottom))`;
      t.style.top = '';
    }
  }
}

/** En toast med Ångra gäller skärmen den visades på: släpp den vid byte, och lägg om resten. */
function hideActionToast() {
  applyToast(dropScreenScoped(tq));
  requestAnimationFrame(() => { if (tq.cur) placeToast($('toast')); });
}

/** Efter säkerhetstexten och fordonsvalet vid första start: till Hem. */
function finishOnboarding() {
  onboarding = false;
  store.onboarded = true;
  resetTo('home');
}

const noop = () => {};
const screens = {
  home: homeScreen.enter,
  settings: settingsScreen.enter,
  'settings-vehicle': prefsScreen.enterVehicle,
  'settings-sound': prefsScreen.enterSound,
  'settings-style': prefsScreen.enterStyle,
  'settings-obd': obdScreen.enter,
  'settings-adv': prefsScreen.enterAdv,
  vehicle: enterVehicle,
  customize: () => customizeScreen.enter(),
  privacy: privacyScreen.enter,
  overview: { enter: overviewScreen.enter, leave: overviewScreen.leave },
  // Krokar för UI-03-resten; tomma för att beteendet ska vara oförändrat
  drive: { enter: noop, leave: noop },
  summary: { enter: noop, leave: noop },
  sim: { enter: noop, leave: noop },
};
initNav({
  screens,
  // Tillbaka på hemskärmen = ingen pågående resa att återställa vid omladdning
  beforeRender: id => { if (id === 'home') setTripStage(null); hideActionToast(); },
  guarded,
  onGuard: () => toast(driveUi.preview ? 'Tryck på ✕ för att stänga förhandsvisningen.' : 'Håll in ✕ för att avsluta körningen.'),
});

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
function routeEnvelope(m = driveSession.engine?.model || model()) {
  const plan = drivePlan();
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

// ---------- Rutt ----------
let plan = null; // {dest, route, targets, limits, duration, warnings}
/** Planen som körvyn ritar: förhandsvisningens egen plan, annars den riktiga (UI-22). */
/**
 * Planen som körvyn ritar: förhandsvisningens egen plan när den är öppen,
 * annars den riktiga. Bara det som kan köras utan driveSession.engine (renderingen,
 * applyDriveView, routeEnvelope) behöver läsa den; trackCurves och
 * finishElevation/finishSaving körs bara med driveSession.engine och läser plan direkt.
 */
const drivePlan = () => (driveUi.preview && driveUi.previewPlan) || plan;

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
  if (driveSession.engine && driveSession.engine.route === route) {
    driveSession.engine.setTargets(plan.targets);
    driveSession.tracker?.setCurves(plan.curves, planSettings().aLat);
    driveSession.log?.event(Date.now() / 1000, 'osm-complete', { route: routeMeta(plan) });
    if (wasPartial) {   // UI-20; pricken döljs i nästa renderSigns
      const done = roadDataDoneText(p);
      toast(done.text, false, done.ok ? 2500 : 3000);
    }
  }
  if (!$('overview').hidden) overviewScreen.render();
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

// ---------- Ruttöversikt (js/screens/overview.js) ----------
function planRoute(dest) { overviewScreen.planRoute(dest); }

// ---------- Körning ----------
// UI-33: körningens tillstånd och körvyns UI-tillstånd (js/drive/state.js); objekten byts aldrig ut
const driveSession = createDriveSession();
const driveUi = createDriveUi();

function startDrive() {
  if (!plan) return;
  if (!plan.free && !plan.sim) setTripStage('driving');
  unlockAudio();
  setTimeout(renderSoundBtn, 300); // UI-39: visar om webbläsaren ändå har stängt av ljudet
  if (needsMotionPermission()) requestMotionPermission();
  const s = planSettings();
  previewScreen.end(false);
  applyDriveView(profile());
  driveSession.baseModel = model();
  driveSession.liveAdj = null;
  driveSession.engine = new DriveEngine(plan.route, plan.targets, driveSession.baseModel, {
    marginS: s.marginS, endless: !!plan.free, lookahead: s.lookahead, approachDist: s.approachDist,
  });
  resetFree();
  driveSession.fuelModel = new FuelModel(store.fuelModel, driveSession.baseModel);
  driveSession.saving = new CoastSaving();
  driveSession.elev = new ElevationFuser();
  driveSession.elevT = null; driveSession.elevKmh = null; driveSession.elevGrade = null;
  driveSession.altTrail = [];
  driveSession.gasHist = []; driveSession.gasLearnT = null;
  resetSpeedGraph();
  setBrakeBadge('');
  driveSession.coastStart = null;
  driveSession.cue = null;
  driveSession.cueClock = null;
  driveSession.rerouting = false;
  driveSession.lastReroute = 0;
  driveSession.rerouteTries = 0;
  driveSession.trail = [];
  driveSession.meter = new LateralMeter();
  // Telefonen sitter oftast likadant: börja med förra körningens inlärda axel
  const ga = store.gyroAxis;
  if (ga && ga.method === 'interval' && Array.isArray(ga.axis)) { driveSession.meter.axis = ga.axis; driveSession.meter.axisR2 = ga.r2; }
  useAccAxis(driveSession.meter);
  driveSession.gtrail = [];
  driveUi.gfieldKey = null;
  // Simulering: inga sensorer, ingen inlärning och ingen logg
  driveSession.tracker = plan.sim ? null : new CurveTracker(plan.route, plan.curves, planSettings().aLat);
  driveSession.curveLog = [];
  driveSession.coast = plan.sim ? null : new CoastLearner(model());
  driveSession.coastFound = 0;
  driveSession.coastUsed = 0;
  driveSession.signalLog = []; // en post per släpp-signal för sammanfattningen
  driveSession.spoken = []; // B-03: replikerna som läses upp
  // Repliken och loggen räknar körningens tid (GPS eller simulerad) från första
  // positionen; repliker före den väntar i spokenPending (B-03)
  driveSession.spokenT0 = null;
  driveSession.spokenPending = [];
  driveSession.lastObs = null;
  driveSession.obsWall = null;
  const saidEl = $('d-said'); saidEl.hidden = true; saidEl.textContent = '';
  driveSession.lastReleaseT = null;
  driveSession.accRatios = [];
  driveSession.accWarned = false;
  resetDriveObd();
  driveSession.log = plan.sim ? null : new DriveLog({
    kind: plan.free ? 'free' : 'drive',
    dest: plan.dest ? { name: plan.dest.name, lat: plan.dest.lat, lon: plan.dest.lon } : null,
    settings: { ...planSettings(), vehicle: profile().vehicle, view: profile().view },
    model: { ...model(), source: modelSource() },
    route: routeMeta(plan),
  });
  driveSession.logSavedAt = Date.now();
  driveSession.raw = driveSession.log ? new RawRecorder(driveSession.log.id) : null;
  if (driveSession.raw) { persistStorage(); recordApi(); }
  show('drive');
  renderDrive(driveSession.engine.view('free', { next: plan.targets[0], distToNext: plan.targets[0]?.s }));
  driveSession.stops.push(keepAwake());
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
  clearObdManualOff();
  autoConnectObd();
  driveSession.stops.push(watchGps(onDriveObs, e => toast(e.message, { err: true, sticky: e.message !== 'Ingen GPS-position just nu', ms: 6000 })));
  driveSession.stops.push(watchCompass(h => { driveSession.compass = h; driveSession.raw?.addCompass(Date.now() / 1000, h); }));
  driveSession.stops.push(watchMotion(onDriveMotion));
  say('Kör försiktigt. Bromsen används alltid vid behov.');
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
  if (!driveSession.log) return;
  // Resan slutar: en pågående rullning räknas med innan loggen avslutas
  if (stats && driveSession.coast) {
    const seg = driveSession.coast.cut('slut');
    if (seg) handleCoastSegment(seg, driveSession.lastObs?.t ?? Date.now() / 1000);
  }
  if (stats) finishSaving('slut', driveSession.lastObs?.t ?? Date.now() / 1000);
  // Kurvor som precis tagit slut mäts färdigt innan loggen avslutas
  if (stats && driveSession.tracker && driveSession.meter) {
    for (const ev of driveSession.tracker.flush(driveSession.meter)) logCurve(ev.record, driveSession.lastObs?.t ?? Date.now() / 1000);
  }
  const elevation = stats ? finishElevation(driveSession.lastObs?.t ?? Date.now() / 1000) : null;
  const m = driveSession.meter;
  if (stats && m?.axis) store.gyroAxis = { axis: m.axis, r2: m.axisR2, method: 'interval', date: new Date().toISOString() };
  if (stats && driveSession.fuelModel) store.fuelModel = driveSession.fuelModel.toJSON();
  if (stats && m?.fwd) store.accAxis = { axis: m.fwd, r2: m.fwdR2, date: new Date().toISOString() };
  if (stats) driveSession.log.finish({
    ...stats, curves: (driveSession.curveLog || []).length,
    gyroAxis: m?.axis ? m.axis.map(x => Math.round(x * 1e5) / 1e5).join(',') : null,
    gyroAxisR2: m?.axisR2 ?? null, gyroSign: m?.sign ?? null,
    accAxis: m?.fwd ? m.fwd.map(x => Math.round(x * 1e5) / 1e5).join(',') : null, accAxisR2: m?.fwdR2 ?? null,
    coastFound: driveSession.coastFound ?? 0, coastUsed: driveSession.coastUsed ?? 0,
    obd: driveSession.obdUsed ? obdSummary() : null,
    horizons: plan?.free ? driveSession.free.builds : undefined,
    elevation: elevation ?? undefined,
    modelAfter: (() => { const mm = model(); return { A: mm.A, C: mm.C, source: modelSource() }; })(),
  });
  logStore.save(driveSession.log);
  driveSession.logSavedAt = Date.now();
  if (stats && driveSession.raw) {
    const log = driveSession.log, raw = driveSession.raw;
    driveSession.raw = null;
    log.meta.raw = { ...raw.counts };
    rawClosing.set(log.id, raw.close().then(c => { log.meta.raw = c; logStore.save(log); }).finally(() => rawClosing.delete(log.id)));
  }
}

/** Rådata som fortfarande skrivs klart efter körningen, per logg-ID. */
const rawClosing = new Map();

/** Svaren från API:erna (rutt och vägdata) till rådatan. */
function recordApi() {
  if (!driveSession.raw || !plan) return;
  if (plan.apiRoute) driveSession.raw.addApi('route', plan.apiRoute);
  if (plan.elements) driveSession.raw.addApi('osm', { stats: plan.osmStats || null, elements: plan.elements });
}

/** En rullning är klar: logga den, och lär av den om den är ren. */
function handleCoastSegment(seg, t) {
  if (seg.dur < 3) return; // inte värt att logga
  driveSession.coastFound++;
  let verdict = acceptSegment(seg, model());
  // Bara rullningar som börjar vid en släpp-signal räknas: då vet appen att
  // gasen släpptes helt. Att bara lätta lite på gasen ser ut som en "lätt"
  // rullning och skulle annars få modellen att tro att bilen rullar längre.
  const r = driveSession.lastReleaseT;
  const fromSignal = r != null && seg.startT >= r - 3 && seg.startT <= r + 8;
  // Med gaspedalen från OBD vet appen att gasen var helt släppt hela rullningen
  const pedalOk = pedalReleasedBetween(seg.startT, seg.endT);
  if (verdict.ok && !fromSignal && !pedalOk) verdict = { ok: false, reason: 'började inte vid en släpp-signal', resid: verdict.resid };
  const meanA = seg.points.length ? seg.points.reduce((a, p) => a + p.a, 0) / seg.points.length : null;
  const learn = verdict.ok;
  driveSession.log?.event(t, 'coast', {
    s: seg.s, durS: seg.dur, fromKmh: seg.fromV * 3.6, toKmh: seg.toV * 3.6, end: seg.end,
    points: seg.points.length, meanA, resid: verdict.resid ?? null, cutShare: seg.cutShare,
    accepted: verdict.ok, reason: verdict.reason ?? null, learned: learn, fromSignal, pedalOk,
  });
  if (!learn) return;
  const st = coastStats();
  st.add(seg.points);
  store.coastLearn = { ...(store.coastLearn || {}), [coastKey()]: st.toJSON() };
  driveSession.coastUsed++;
  const m = model();
  driveSession.baseModel = m;
  if (driveSession.engine) driveSession.engine.model = m;
  driveSession.coast.setModel(m);
}

function stopDrive() {
  if (driveUi.focus) setFocus(false);
  driveSession.stops.forEach(f => f());
  driveSession.stops = [];
  resetDriveLocks();
  setBrakeBadge('');
}

// ---------- GPS-vakt (UI-02) ----------
// Körvyn ritas bara om när en position kommer. Vakten tonar ner instruktionen
// efter 3 s utan position och pausar efter 8 s, så att en gammal instruktion
// ('Släpp om 200 m') inte står kvar i en tunnel.
function startGpsWatch() {
  driveSession.gpsWall = null;
  driveSession.gpsStart = Date.now() / 1000;
  driveSession.gpsState = 'ok';
  setGpsNote(null);
  const timer = setInterval(checkGps, 1000);
  driveSession.stops.push(() => { clearInterval(timer); driveSession.gpsState = null; setGpsNote(null); });
}

function checkGps() {
  if (!driveSession.engine || driveSession.rerouting || driveUi.preview) return;
  const now = Date.now() / 1000;
  const state = gpsSilence(now, driveSession.gpsWall, driveSession.gpsStart);
  if (state === driveSession.gpsState) return;   // agera bara på byte
  driveSession.gpsState = state;
  if (state === 'lost') {
    const { view, events } = driveSession.engine.noGps();
    driveSession.log?.event(obsTime(now) ?? now, 'gpsLost', { s: driveSession.engine.s, kmh: driveSession.engine.v * 3.6, silentS: Math.round(now - driveSession.gpsWall) });
    for (const ev of events) handleDriveEvent(ev, driveSession.lastObs);   // pausljud och röst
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
    catch { ul.innerHTML = ''; toast('Kunde inte hämta rutterna', { err: true, action: { label: 'Försök igen', fn: enterSim } }); return; }
  }
  ul.innerHTML = '';
  for (const r of simIndex) {
    const lims = (r.limits || []).join(', ');
    ul.appendChild(listRow({
      title: r.name,
      meta: `${String(r.km).replace('.', ',')} km · ca ${r.min} min${lims ? ` · ${lims} km/h` : ''}`,
      onClick: () => loadSimRoute(r),
    }));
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
  if (!r) { toast('Kunde inte hämta testvägen', { err: true, action: { label: 'Försök igen', fn: () => $('try-sim').click() } }); return; }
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
  catch { toast('Kunde inte hämta rutten', { err: true, action: { label: 'Försök igen', fn: () => loadSimRoute(r) } }); return; }
  overviewScreen.cancelLoad();   // UI-25: en pågående loadRoute får inte rita över eller ersätta simuleringen
  const p = planFromElements(buildRoute(d.coords), d.osm || [], [], null);
  plan = { dest: { name: d.name }, ...p, duration: d.duration, sim: { speed: simSpeed, seed: Math.floor(Math.random() * 1e6) } };
  show('overview');
  overviewScreen.render();
}

function startSimFeed() {
  const car = new RealCar(plan.route, plan.targets, plan.limits, plan.curves, driveSession.baseModel, { rand: seededRandom(plan.sim.seed) });
  const t0 = Date.now() / 1000;
  let timer = null;
  const tick = () => {
    if (!driveSession.engine) return;
    const obs = car.step(1);
    obs.t += t0;
    onDriveObs(obs);
    if (car.s >= plan.route.length - 2 && car.v < 0.5) clearInterval(timer);
  };
  driveSession.sim = { car, step: tick };
  timer = setInterval(tick, 1000 / plan.sim.speed);
  driveSession.stops.push(() => { clearInterval(timer); driveSession.sim = null;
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
  driveSession.free = {
    cells: new Map(), failed: new Map(), loading: false, net: null, roads: [],
    builtAt: 0, builds: 0, dist: 0, trail: [], trailLen: 0, startWall: Date.now() / 1000, lastKey: null,
  };
}

$('free-btn').addEventListener('click', startFreeDrive);

/** Plan utan resmål: en rak bit väg tills vägnätet och färdriktningen är kända. */
function startFreeDrive() {
  plan = { free: true, dest: null, warnings: [], elements: [], horizon: null, coverage: null, osmStats: null };
  Object.assign(plan, freeRouteParts(null, driveSession.lastObs || { lat: 0, lon: 0 }, 0));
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
  const els = driveSession.free?.elements || [];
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
  const f = driveSession.free;
  if (f.loading || obs.accuracy > 60) return;
  const now = Date.now();
  const want = cellsAround(obs.lat, obs.lon, FREE.netRadius);
  // Närmast först: de första fyra cellerna i ett eget anrop, sedan tolv i taget
  const missing = want.filter(k => !f.cells.has(k) && !(f.failed.get(k) > now - FREE.retryMs))
    .slice(0, f.cells.size ? 12 : 4);
  if (!missing.length) return;
  f.loading = true;
  const engine = driveSession.engine;
  fetchOsmNetwork(missing, { cache: netCache }).then(res => {
    if (driveSession.engine !== engine) return;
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
    driveSession.raw?.addApi('osmnet', { cells: missing, fetched: res.fetched, failed: res.failed, error: res.error, elements: res.elements });
    driveSession.log?.event(driveSession.lastObs?.t ?? Date.now() / 1000, 'network', {
      cells: f.cells.size, fetched: res.fetched.length, failed: res.failed.length, error: res.error, ways: f.net.ways.length,
    });
    if (res.failed.length && !f.netToast) { f.netToast = true; toast(`Vägdata gick inte att hämta (${res.error}). Försöker igen.`, { err: true, sticky: false, ms: 6000 }); }
  }).catch(e => {
    for (const k of missing) f.failed.set(k, Date.now());
    driveSession.log?.event(driveSession.lastObs?.t ?? Date.now() / 1000, 'network', { error: e.message });
  }).finally(() => { f.loading = false; });
}

/**
 * Före varje position: behövs en ny väg framåt? Bilen har lämnat den, är
 * nära slutet, eller vägnätet har kommit. force = körmotorn har sett att
 * bilen är utanför.
 */
function updateFree(obs, prevObs, force = false) {
  const f = driveSession.free;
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
  const heading = travelHeading(driveSession.trail, obs);
  const moving = (obs.speed ?? 0) >= HORIZON.minSpeed;
  let need = force || f.builtAt === 0 || !plan.horizon;
  let urgent = need;
  if (!need) {
    const m = matchToRoute(plan.route, obs.lat, obs.lon, driveSession.engine.sHint);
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
  const f = driveSession.free;
  f.builtAt = Date.now();
  f.builds++;
  const parts = freeRouteParts(h, obs, heading);
  plan = { ...plan, ...parts, elements: f.elements || [] };
  if (driveSession.engine) {
    driveSession.engine.setRoute(plan.route, plan.targets);
    newCurveTracker(obs.t);
  }
  // Varje väg framåt med geometri till rådatan; i loggen bara när den blir en annan
  driveSession.raw?.addApi('horizon', {
    t: obs.t, lat: obs.lat, lon: obs.lon, heading, reason: h?.reason ?? null, name: h?.name ?? null, wayId: h?.wayId ?? null,
    coords: h ? h.coords.map(c => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6]) : null,
    targets: plan.targets.map(t => ({ s: Math.round(t.s), kmh: Math.round(t.v * 3.6), kind: t.kind, lat: t.lat, lon: t.lon })),
  });
  const key = h ? `${h.wayId}|${h.reason}` : 'none';
  if (key !== f.lastKey) {
    f.lastKey = key;
    driveSession.log?.event(obs.t, 'horizon', {
      lat: obs.lat, lon: obs.lon, heading, found: !!h, name: h?.name ?? null, reason: h?.reason ?? null,
      lengthM: h ? Math.round(h.length) : null, targets: plan.targets.map(t => `${t.kind}@${Math.round(t.s)}:${Math.round(t.v * 3.6)}`).join(' '),
    });
  }
}

/** Raden under ringen utan rutt: vägens namn och gräns, eller vad som saknas. */
function freeRoadText(view) {
  const f = driveSession.free;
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
  if (!driveSession.engine || !driveSession.fuelModel) return;
  const h = driveSession.gasHist;
  if (s.kmh != null) {
    h.push({ t: s.t, kmh: s.kmh });
    while (h.length > 2 && s.t - h[1].t >= 3) h.shift();
  }
  if (s.kmh != null && (driveSession.gasLearnT == null || s.t - driveSession.gasLearnT >= 1)) {
    driveSession.gasLearnT = s.t;
    const old = h[0];
    const dt = old ? s.t - old.t : 0;
    if (dt >= 2.5 && dt <= 4.5) {
      const a = (s.kmh - old.kmh) / 3.6 / dt;
      const kmh = (s.kmh + old.kmh) / 2;
      const grade = plan?.route?.hasEle ? gradeAvg(plan.route, driveSession.engine.s || 0) : 0;
      const lh = driveSession.fuelNow?.lh;
      if (s.released === false && !s.fuelCut && lh != null) driveSession.fuelModel.learn(kmh, a, lh, grade);
      // Backen som bilen känner den (m/s²). Mer inbromsning än 0,8 m/s² utöver
      // rullmodellen med släppt gas är broms, inte backe.
      let hill = null;
      if (kmh >= 20) {
        if (s.released === false && !s.fuelCut) hill = driveSession.fuelModel.hillWithGas(kmh, a, lh);
        else if (s.released === true) hill = driveSession.fuelModel.hillCoasting(kmh, a);
        if (hill != null && (hill > 0.8 || hill < -1.5)) hill = null;
      }
      driveSession.elevGrade = kmh >= 25 && hill != null ? hill / 9.81 : null;
    } else driveSession.elevGrade = null;
    elevStep(s);
    if (s.kmh === 0 && s.pedalReleased !== false && !s.fuelCut && driveSession.fuelNow?.lh != null) driveSession.fuelModel.learnIdle(driveSession.fuelNow.lh);
  }
}

// ---------- Höjdprofil ur OBD och GPS ----------
/** Ett steg i höjdfiltret per OBD-sekund: körd sträcka ur bilens fart, OBD-backen och GPS-höjden. */
function elevStep(s) {
  const f = driveSession.elev;
  if (!f || s.kmh == null) return;
  const dt = driveSession.elevT != null ? s.t - driveSession.elevT : 0;
  const prevKmh = driveSession.elevKmh ?? s.kmh;
  driveSession.elevT = s.t; driveSession.elevKmh = s.kmh;
  if (dt < 0 || dt > 10) return;
  const o = driveSession.lastObs;
  const fresh = !!o && driveSession.obsWall != null && Date.now() / 1000 - driveSession.obsWall < 3 && o.alt != null;
  f.step({
    ds: (s.kmh + prevKmh) / 2 / 3.6 * dt,
    grade: driveSession.elevGrade,
    alt: fresh ? o.alt : null,
    altSd: fresh ? (o.altAccuracy ?? (o.accuracy != null ? o.accuracy * ELEV.altSdPerAcc : null)) : null,
    lat: o?.lat ?? null, lon: o?.lon ?? null,
  });
}

/** Körningen slutar: profilen jämnas ut, sparas per kartruta och skrivs i loggen. */
function finishElevation(t) {
  const f = driveSession.elev;
  if (!f || f.dist < 300 || !f.steps.some(x => x.grade != null)) return null;
  driveSession.elev = null; // en gång per körning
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
  driveSession.log?.event(t, 'elevation', {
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
  for (const o of driveSession.altTrail || []) {
    const d = (o.lat - p.lat) ** 2 + ((o.lon - p.lon) * 0.45) ** 2;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

// ---------- Bränsle sparat genom rullning ----------
/** Rullningen slutade: räkna vad den sparade, visa det och skriv det i loggen. */
function finishSaving(reason, t) {
  const sv = driveSession.saving;
  if (!sv?.cur || !driveSession.engine) return;
  const s0 = sv.cur.s0, s1 = driveSession.engine.s || 0;
  const r = plan?.route;
  const grade = r?.hasEle && s1 - s0 > 20 ? (elevationAt(r, s1) - elevationAt(r, s0)) / (s1 - s0) : 0;
  const res = sv.end({
    s: s1, fuelL: driveSession.fuelKnown ? driveSession.fuelL : null, grade, reason,
    holdLh: (kmh, g) => driveSession.fuelModel.holdLh(kmh, g),
  });
  if (!res) return;
  driveSession.log?.event(t, 'saved', { ...res, grade });
  // Efter en signal visas det alltid; annars bara märkbara rullningar
  if (res.savedL > 0.002 && (res.signal || res.savedL >= 0.02)) {
    driveSession.badge = { text: `Rullningen sparade ca ${Math.round(res.savedL * 1000)} ml`, late: false, until: Date.now() + 6000 };
    renderObdDrive();
  }
}

// ---------- Kurvkraft (rendering: G-plattan, ringen och instruktionen i js/drive/render.js) ----------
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
  driveSession.raw?.addMotion(m);
  if (!driveSession.meter) return;
  driveSession.meter.addMotion(m);
  if (driveSession.coast && m.ax != null) driveSession.coast.addAccel(m.t, Math.hypot(m.ax, m.ay, m.az));
  sampleCurve(m.t);
}

let gmeterAt = 0;
function sampleCurve(t) {
  if (!driveSession.meter) return;
  if (driveSession.tracker && driveSession.tracker.inside()) {
    const c = driveSession.meter.current();
    driveSession.tracker.sample(t, c.a, driveSession.meter.v, c.yaw, c.accG);
  }
  const now = performance.now();
  if (now - gmeterAt > 150) { gmeterAt = now; renderGMeter(); }
}

function trackCurves(view, obs) {
  if (!driveSession.tracker || view.mode === 'paused') return;
  const s = view.s || 0, v = view.v || 0;
  driveSession.meter.setSpeed(v);
  driveSession.meter.setStraight(v < 0.5 || isStraightAt(plan.route, s));
  for (const ev of driveSession.tracker.update(s, obs.t, v, driveSession.meter)) {
    if (ev.type === 'exit') logCurve(ev.record, obs.t);
  }
  renderGMeter();
}

/** Ny rutt under körningen: kurvor som precis tagit slut mäts klart på den gamla. */
function newCurveTracker(t) {
  if (driveSession.tracker && driveSession.meter) for (const ev of driveSession.tracker.flush(driveSession.meter)) logCurve(ev.record, t);
  driveSession.tracker = new CurveTracker(plan.route, plan.curves, planSettings().aLat);
}

function logCurve(record, t) {
  const rec = { ...record };
  driveSession.curveLog.push(rec);
  driveSession.log?.event(t, 'curve', {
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
  if (!rec.valid || rec.accPeakG == null || rec.peakG < 0.1 || driveSession.accWarned) return;
  driveSession.accRatios = driveSession.accRatios || [];
  driveSession.accRatios.push(rec.accPeakG / rec.peakG);
  if (driveSession.accRatios.length < 5) return;
  const s = driveSession.accRatios.slice().sort((a, b) => a - b), med = s[Math.floor(s.length / 2)];
  if (med < 0.5 || med > 2.5) {
    driveSession.accWarned = true;
    driveSession.log?.event(driveSession.lastObs?.t ?? Date.now() / 1000, 'sensorMismatch', { accOverGyro: med });
    toast(med > 2.5
      ? 'Gyrot visar mycket mindre än accelerometern i kurvorna. Sitter telefonen fast i hållaren?'
      : 'Accelerometern visar mycket mindre än gyrot. Sitter telefonen fast i hållaren?', true, 7000);
  }
}

function onDriveObs(obs) {
  // GPS-vakten (UI-02): egen tidsstämpel, eftersom obsWall inte sätts under omräkning
  driveSession.gpsWall = Date.now() / 1000;
  if (driveSession.gpsState && driveSession.gpsState !== 'ok') { driveSession.gpsState = 'ok'; setGpsNote(null); }
  if (!driveSession.engine || driveSession.rerouting) return;
  // UI-18: signalens klocka följer körningens tid (GPS eller simulerad), inte väggklockan
  driveSession.cueClock = obs.t * 1000;
  const prevObs = driveSession.lastObs;
  const prevS = driveSession.engine.s;
  driveSession.lastObs = obs;
  if (driveSession.spokenT0 == null) {
    driveSession.spokenT0 = obs.t;
    flushPendingSpoken(driveSession.log, driveSession.spokenPending, obs.t);
  }
  if (obs.alt != null && driveSession.altTrail && driveSession.altTrail.length < 20000) driveSession.altTrail.push({ lat: obs.lat, lon: obs.lon, alt: obs.alt });
  driveSession.obsWall = Date.now() / 1000;
  driveSession.raw?.addGps(obs);
  if (plan.free) updateFree(obs, prevObs);
  const { view, events } = driveSession.engine.update(obs);
  if (plan.free) driveSession.engine.stats.distance = driveSession.free.dist;
  recordSpeed(view, obs);
  if (driveSession.meter) {
    const onRoute = !view.paused && view.mode !== 'paused';
    const rt = onRoute && prevObs ? routeTurnBetween(plan.route, prevS, driveSession.engine.s) : null;
    if (!driveSession.sim && learnGyroFromGps(driveSession.meter, prevObs, obs, rt)) {
      store.gyroAxis = { axis: driveSession.meter.axis, r2: driveSession.meter.axisR2, method: 'interval', date: new Date().toISOString() };
      driveSession.log?.event(obs.t, 'gyroAxis', { axis: driveSession.meter.axis.map(x => Math.round(x * 1e5) / 1e5).join(','), r2: driveSession.meter.axisR2 });
    }
  }
  if (driveSession.meter && !driveSession.sim) learnAccFromGps(driveSession.meter, prevObs, obs, driveSession.log, true);
  const arrived = events.some(e => e.type === 'arrived');
  if (!arrived) trackCurves(view, obs);
  logDrive(view, obs, events);
  if (driveSession.coast && !arrived) {
    const seg = driveSession.coast.addGps({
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
  if (driveSession.engine) {
    // Fortfarande utanför rutten: försök igen om förra försöket misslyckades.
    if (driveSession.engine.paused === 'offroute' && !plan.free) {
      if (!events.some(e => e.type === 'offroute')) reroute(obs);
    } else driveSession.rerouteTries = 0;
    renderDrive(view, obs);
  }
  driveSession.trail.push({ t: obs.t, lat: obs.lat, lon: obs.lon, accuracy: obs.accuracy });
  while (driveSession.trail.length && obs.t - driveSession.trail[0].t > 30) driveSession.trail.shift();
}

/** OBD-värden för en mätpunkt i körloggen (tomt utan aktiv dosa). */
function obdFields() {
  if (!obdActive()) return {};
  const o = obd.last;
  return {
    coolant: o.coolant, load: o.load,
    cruise: o.cruise ?? null, fuelL100: driveSession.fuelNow?.l100 ?? null,
    pedal: o.pedal, rpm: o.rpm, obdKmh: o.kmh, pedalRaw: o.pedalRaw,
    gas: o.released == null ? null : !o.released,
    fuelLh: o.fuelRate, maf: o.maf, fuelCut: o.fuelCut,
  };
}

function logDrive(view, obs, events) {
  const L = driveSession.log;
  if (!L) return;
  const i = Math.min(plan.route.n - 1, Math.max(0, Math.round((view.s || 0) / plan.route.step)));
  const m = driveSession.meter ? driveSession.meter.current() : null;
  const wrote = L.sample(obs.t, {
    s: view.s, lat: obs.lat, lon: obs.lon, kmh: (obs.speed ?? view.v ?? 0) * 3.6, acc: obs.accuracy,
    mode: view.mode, limit: plan.limits[i], g: m?.g, side: m?.side, lonG: m?.lonG, rel: view.distToRelease, alt: obs.alt,
    coastAdj: driveSession.liveAdj ? Math.round(driveSession.liveAdj.dA * 1000) / 1000 : undefined,
    heading: obs.heading,
    altFused: driveSession.elev?.current()?.h,
    gradeObd: driveSession.elevGrade != null ? driveSession.elevGrade * 100 : undefined,
    ...obdFields(),
    other: driveSession.obdOther,
  });
  if (wrote) driveSession.obdOther = null;
  for (const ev of events) {
    const tg = ev.target;
    const at = { s: view.s, kmh: (view.v || 0) * 3.6 };
    if (ev.type === 'release') L.event(obs.t, 'release', { ...at, kind: tg.kind, targetS: tg.s, targetKmh: tg.v * 3.6, late: ev.late, brakeNeeded: ev.brakeNeeded });
    else if (ev.type === 'follow') L.event(obs.t, 'follow', { followed: ev.followed, kind: tg?.kind, targetS: tg?.s, afterS: ev.afterS ?? null, byPedal: !!ev.byPedal });
    else if (ev.type === 'reached') L.event(obs.t, 'reached', { ...at, kind: tg.kind, targetS: tg.s, targetKmh: tg.v * 3.6 });
    else if (ev.type === 'pause') L.event(obs.t, 'pause', { ...at, reason: ev.reason, acc: obs.accuracy });
    else if (ev.type === 'resume' || ev.type === 'offroute') L.event(obs.t, ev.type, at);
  }
  if (Date.now() - driveSession.logSavedAt > 30000) saveDriveLog();
}

function say(text, prio) {
  if (driveUi.muted || !store.settings.voice) return; // bara det som faktiskt läses upp
  speak(text, prio);
  noteSpoken(text);
}

/** B-03: repliken visas under instruktionen, sparas för sammanfattningen och loggas som 'say'. */
function noteSpoken(text) {
  if (!driveSession.spoken) return; // förhandsvisning eller ingen körning
  // Samma tidsbas som TID och körloggen: senaste observationens tid sedan första positionen
  const t = driveSession.lastObs?.t;
  addSpoken(driveSession.spoken, text, spokenAt(driveSession.spokenT0, t));
  if (t == null || driveSession.spokenT0 == null) driveSession.spokenPending?.push(text); // loggas vid första positionen
  else driveSession.log?.event(t, 'say', { text });
  const el = $('d-said');
  el.textContent = `”${text}”`;
  el.hidden = false;
}

function handleDriveEvent(ev, obs) {
  switch (ev.type) {
    case 'release':
      driveSession.sim?.car.onRelease(ev.target);
      if (!driveUi.muted) { ev.brakeNeeded ? sounds.warn() : sounds.release(); }
      setTimeout(() => say(releaseMessage(ev), PRIO.release), 550);
      // UI-18: 'Släpp nu' står kvar tills släppet märks; en ny signal ersätter den gamla
      driveSession.cue = { ...newCue(cueNow(), null, ev.target.id), brake: !!ev.brakeNeeded };
      driveSession.coastStart = { id: ev.target.id, dist: ev.target.s - driveSession.engine.s };
      driveSession.lastReleaseT = obs.t;
      driveSession.saving?.signal(obs.t, ev.target.kind);
      driveSession.signalLog?.push({ id: ev.target.id, label: ev.target.label, kind: ev.target.kind, targetKmh: ev.target.v * 3.6, s: ev.target.s,
        late: !!ev.late, brakeNeeded: !!ev.brakeNeeded, followed: null, afterS: null });
      break;
    case 'pause':
      driveSession.saving?.abort();
      driveSession.cue = null;
      if (plan?.free && ev.reason === 'offroute') break;
      if (!driveUi.muted) sounds.pause();
      say(ev.reason === 'gps' ? 'Pausad, svag GPS' : ev.reason === 'nogps' ? 'Pausad, ingen GPS' : 'Pausad');
      break;
    case 'resume':
      if (!driveUi.muted) sounds.resume();
      break;
    case 'offroute':
      if (plan?.free) updateFree(obs, null, true);
      else reroute(obs);
      break;
    case 'follow': {
      // Utfallet till sammanfattningens lista; i fri körning kan id upprepas
      const sg = ev.target && driveSession.signalLog?.findLast(x => x.id === ev.target.id && x.followed == null);
      if (sg) { sg.followed = ev.followed; sg.afterS = ev.afterS ?? null; }
      // Händelser för ett annat mål än den aktuella signalen ändrar inte körvyn
      if (driveSession.cue && ev.target && driveSession.cue.id != null && ev.target.id !== driveSession.cue.id) {
        driveSession.reactions.push({ afterS: ev.afterS ?? null, followed: ev.followed, byPedal: !!ev.byPedal, repeated: false });
        break;
      }
      driveSession.cue = resolveCue(driveSession.cue, ev.followed, cueNow());
      driveSession.reactions.push({ afterS: ev.afterS ?? null, followed: ev.followed, byPedal: !!ev.byPedal, repeated: !!driveSession.cue?.repeated });
      showCueBadge(ev.followed ? 'ack' : 'missed', ev);
      break;
    }
    case 'arrived':
      if (!driveUi.muted) sounds.done();
      say('Framme');
      summaryScreen.show(ev.stats, true, finishDrive(ev.stats, 'arrived', obs.t));
      break;
  }
}

/** Signalens klocka i ms: körningens tid när den finns, annars väggklockan (testkrok). */
const cueNow = () => driveSession.cueClock ?? Date.now();

/** UI-18: kvittot (i ringens bricka eller under instruktionen i övriga visningar) (inget ljud när signalen missades). */
function showCueBadge(phase, ev) {
  const b = cueBadge(phase, ev);
  driveSession.badge = b && { text: b.text, late: b.cls === 'late', muted: b.cls === 'muted', until: Date.now() + (phase === 'ack' ? CUE.ackMs : CUE.missMs) };
  renderObdDrive();
}

/** UI-18: upprepa ljudet en gång efter 3 s utan reaktion; ge upp efter ca 8 s. */
function checkCue() {
  const now = cueNow();
  const cue = driveSession.cue;
  if (!cue || cue.frozen || cue.state !== 'waiting') return;
  if (shouldRepeat(cue, now)) {
    cue.repeated = true;
    if (!driveUi.muted) { cue.brake ? sounds.warn() : sounds.release(); } // samma ljud som signalen
  }
  // Säkerhetsventil om motorns follow-händelse aldrig kommer (t.ex. efter omräkning)
  if (cuePhase(cue, now) === 'missed') {
    driveSession.cue = resolveCue(cue, false, cue.t0 + CUE.maxMs);
    showCueBadge('missed');
  }
}
const releasePhase = () => cuePhase(driveSession.cue, cueNow());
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
  if (plan.free || driveSession.rerouting) return;
  // Nära målet: framme, även om sista biten inte följer rutten (parkering, infart)
  if (plan.dest && haversine(obs.lat, obs.lon, plan.dest.lat, plan.dest.lon) < ARRIVE_NEAR_M) {
    const stats = { ...driveSession.engine.stats, endT: obs.t };
    driveSession.engine.arrived = true;
    handleDriveEvent({ type: 'arrived', stats }, obs);
    return;
  }
  // Stillastående utanför rutten (t.ex. parkerad en bit från en ort som mål):
  // ingen ny rutt förrän bilen rör sig, annars räknas den om var femte sekund.
  const v = obs.speed ?? driveSession.engine?.v ?? 0;
  if (v < REROUTE_MIN_V) return;
  if (Date.now() - driveSession.lastReroute < rerouteWait(driveSession.rerouteTries)) return;
  driveSession.rerouting = true;
  driveSession.lastReroute = Date.now();
  const engine = driveSession.engine;
  setRing('paused', 'Ny rutt', 'beräknas…', 0);
  try {
    const heading = travelHeading(driveSession.trail, obs);
    const r = await getRoute({ lat: obs.lat, lon: obs.lon, heading }, plan.dest);
    if (driveSession.engine !== engine) return;   // körningen avslutades under tiden
    bgProgress = null;
    const p = await prepare(r.coords, null, () => {}, full => applyFullPlan(full.route, full));
    if (driveSession.engine !== engine) return;
    const stats = driveSession.engine.stats;
    plan = { ...plan, ...p, duration: r.duration,
      apiRoute: { from: { lat: obs.lat, lon: obs.lon }, to: { lat: plan.dest.lat, lon: plan.dest.lon }, distance: r.distance, duration: r.duration, coords: r.coords } };
    recordApi();
    driveSession.engine = new DriveEngine(plan.route, plan.targets, model(), { marginS: store.settings.marginS });
    resetSpeedGraph();
    driveSession.engine.stats = stats;
    driveSession.cue = null; // ny motor: den gamla signalen följs inte upp
    newCurveTracker(obs.t);
    driveSession.log?.event(obs.t, 'reroute', { lat: obs.lat, lon: obs.lon, heading, tries: driveSession.rerouteTries + 1, route: routeMeta(plan) });
    driveSession.rerouteTries = 0;
    if (!driveUi.muted) sounds.resume();
    say('Ny rutt');
  } catch (e) {
    if (driveSession.engine !== engine) return;
    driveSession.rerouteTries++;
    driveSession.log?.event(obs.t, 'rerouteFailed', { tries: driveSession.rerouteTries, error: e.message });
    // Visa felet en gång; därefter försöker appen tyst igen.
    if (driveSession.rerouteTries === 1) toast(`${e.message}. Försöker igen.`, { err: true, sticky: false, ms: 6000 });
    setRing('paused', 'Ny rutt', 'försöker igen…', 0);
  } finally {
    driveSession.rerouting = false;
  }
}

/**
 * Under en rullning mot ett mål justeras modellen efter hur bilen faktiskt
 * rullar just nu (vind, väglag, last). Gäller släppsignal, bromsvarning och
 * fartkurva tills rullningen tar slut; den sparade modellen ändras inte här.
 */
function applyLiveCoast(view) {
  if (!driveSession.engine || !driveSession.coast) return;
  const base = driveSession.baseModel || model();
  // Med OBD vet appen om bränslet är avstängt (motorbroms) och använder hur
  // mycket bilen brukar bromsa i just det läget, innan rullningen hunnit mätas
  const live = view.mode === 'coasting' ? driveSession.coast.live(base, coastStats().modeOffsets(base)) : null;
  const was = driveSession.liveAdj;
  driveSession.liveAdj = live;
  driveSession.engine.model = live ? { ...base, A: base.A + live.dA } : base;
  const r3 = x => x == null ? null : Math.round(x * 1000) / 1000;
  if (live && (!was || was.mode !== live.mode)) {
    driveSession.log?.event(driveSession.lastObs?.t, 'liveCoast', { dA: r3(live.dA), measured: r3(live.meas), predicted: r3(live.pred), mode: live.mode, modeOffset: r3(live.modeOffset) });
  }
}

// ---------- Fartkurva (js/drive/render.js) ----------
/**
 * Ljudknappen (UI-39): markerad med "Ljudet är avstängt" när webbläsaren har stängt av ljudet
 * (suspended, eller interrupted på iOS efter ett samtal). Avslaget ljud visas aldrig som avstängt.
 */
function renderSoundBtn() {
  const b = $('d-sound');
  const blocked = !driveUi.muted && audioNeedsUnlock();
  const off = 'Ljudet är avstängt – tryck för att slå på';
  b.classList.toggle('blocked', blocked);
  b.setAttribute('aria-pressed', String(driveUi.muted));
  b.setAttribute('aria-label', blocked ? off : driveUi.muted ? 'Ljud av' : 'Ljud på');
  b.title = blocked ? off : '';
  // Pekskärmar visar aldrig title: säg det i klartext en gång per gång ljudet stängs av,
  // när körvyn syns (offsetParent är null när skärmen är dold).
  if (blocked && !soundWasBlocked && b.offsetParent) toast(off);
  soundWasBlocked = blocked;
}
let soundWasBlocked = false;
onAudioState(renderSoundBtn);
$('d-sound').addEventListener('click', () => {
  if (!driveUi.muted && audioNeedsUnlock()) { unlockAudio(); setTimeout(renderSoundBtn, 300); return; }
  driveUi.muted = !driveUi.muted;
  if (!driveUi.muted) unlockAudio();
  renderSoundBtn();
});
/**
 * Gemensamt slut för "Framme" och Avsluta: sparar loggen, stoppar körningen
 * och ger loggens id (läst innan loggen stängs) till delningskortet.
 */
function finishDrive(stats, event, t = driveSession.lastObs?.t ?? Date.now() / 1000) {
  const logId = stats ? driveSession.log?.id ?? null : null;
  if (stats) { driveSession.log?.event(t, event, { s: driveSession.engine?.s }); saveDriveLog(stats); }
  if (stats && driveSession.log) store.drivenOnce = true;  // bara riktiga körningar (inte simulering/förhandsvisning)
  stopDrive();
  driveSession.engine = null;
  return logId;
}

/** Avsluta körningen och visa sammanfattningen. */
function endDrive() {
  if (driveUi.editing) setEditing(false);
  if (driveUi.preview) { previewScreen.end(); return; }
  const arrived = driveUi.lastView?.mode === 'arrived' || (!!driveSession.engine && !plan?.free && driveSession.engine.s >= plan.route.length - 50);
  const stats = driveSession.engine ? { ...driveSession.engine.stats, endT: driveSession.lastObs?.t ?? null } : null;
  const logId = finishDrive(stats, 'stopped');
  if (stats && (plan?.free || stats.distance > 50 || stats.signals > 0)) summaryScreen.show(stats, arrived, logId);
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
  if (driveUi.preview) { previewScreen.end(); return; }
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
// UI-43: data-text på <html> vid stor text (körvyns regler i css/app.css)
applyTextTier();
window.addEventListener('resize', () => {
  applyTextTier();
  if (!overviewScreen.redrawMap()) summaryScreen.redrawMap();
  logsScreen.redraw();
});
// Instruktionen får det som blir över när modulerna fått sitt
if ('ResizeObserver' in window) new ResizeObserver(() => sizeInstr()).observe($('d-instr'));

// ---------- Sammanfattning (js/screens/summary.js) ----------

// ---------- Inställningar ----------
// Huvudsidan finns i js/screens/settings.js och undersidorna i js/screens/prefs.js.

// ---------- Loggar (js/screens/logs.js) ----------
logsScreen.init({ $, store, logStore, openTrip: id => summaryScreen.showLog(id) });
screens.logs = logsScreen.enter;

async function copyLog(log) {
  const text = JSON.stringify(log.toJSON());
  try {
    await navigator.clipboard.writeText(text);
    toast(`Kopierat (${Math.round(text.length / 1024)} kB). Klistra in i chatten.`);
  } catch {
    // Reserv: visa texten markerad så att den går att kopiera för hand
    if (!$('summary').hidden && !$('sum-dev').hidden) {
      // UI-36: i sammanfattningen finns JSON-rutan under För utvecklare
      $('sum-dev').open = true;
      const ta = $('sum-json');
      ta.value = text; ta.focus(); ta.select();
      return;
    }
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
    logsScreen.refresh();
    btn.disabled = false;
    btn.textContent = label;
    return true;
  } catch (e) {
    toast(e.message || 'Loggen gick inte att skicka.', { err: true, action: { label: 'Försök igen', fn: () => sendToDeveloper(log, gps, btn, { ask: false }) } });
    btn.disabled = false;
    btn.textContent = label;
    return false;
  }
}

const fmtBytes = n => (n >= 1e6 ? `${(n / 1e6).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);

// ---------- OBD-dosa ----------
const obd = { last: null, step: null, lostToast: false, state: 'off', known: false };
const obdLink = new ObdLink({ onState: onObdState, onSample: onObdSample, onStep: step => { obd.step = step; obdScreen.renderCard(); } });

/** Ger dosan färska värden just nu? */
function obdActive() {
  return obdLink.state === 'connected' && !!obd.last && Date.now() / 1000 - obd.last.t < 3;
}

function resetDriveObd() {
  driveSession.obdOther = null;
  driveSession.reactions = [];
  driveSession.badge = null;
  driveSession.obdUsed = false;
  driveSession.pedalHist = [];
  driveSession.fuelL = 0; driveSession.fuelKnown = false; driveSession.fuelNow = null;
  driveSession.ebrakeM = 0; driveSession.fuelCutKnown = false;
  driveSession.obdPrevT = null;
  driveSession.obsWall = null;
  obd.lostToast = false;
}

/** Väggklockans tid (s) i GPS-tidens skala. */
function obsTime(wallT) {
  if (!driveSession.lastObs || driveSession.obsWall == null) return null;
  return driveSession.lastObs.t + (wallT - driveSession.obsWall);
}

/** Var gasen helt släppt (enligt OBD) hela tiden mellan t0 och t1? */
function pedalReleasedBetween(t0, t1) {
  const h = (driveSession.pedalHist || []).filter(p => p.t >= t0 && p.t <= t1);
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
  if (!$('settings-obd').hidden) obdScreen.renderLive();
  if (!driveSession.engine) return;
  driveSession.obdUsed = true;
  driveSession.raw?.addObd(s);
  if (s.extra) {
    driveSession.raw?.addObdExtra(s.t, s.extra);
    driveSession.obdOther = { ...(driveSession.obdOther || {}), [s.extra.name]: s.extra.value };
  }
  // Dosans tid räknas om till GPS-tidens skala (positionernas tidsstämplar)
  const t = obsTime(s.t);
  const dt = driveSession.obdPrevT != null ? Math.min(2, s.t - driveSession.obdPrevT) : 0;
  driveSession.obdPrevT = s.t;
  if (s.fuelRate != null) { driveSession.fuelL += s.fuelRate * dt / 3600; driveSession.fuelKnown = true; }
  driveSession.fuelNow = fuelNow(driveSession.fuelNow, s, dt);
  learnFromObd(s);
  if (t != null && !driveSession.engine.paused) {
    const end = driveSession.saving.update({ t, released: s.released, s: driveSession.engine.s, v: s.kmh != null ? s.kmh / 3.6 : driveSession.engine.v, fuelL: driveSession.fuelKnown ? driveSession.fuelL : null });
    if (end) finishSaving(end, t);
  }
  if (s.fuelCut != null) driveSession.fuelCutKnown = true;
  if (driveSession.fuelCutKnown ? s.fuelCut : engineBraking(s)) driveSession.ebrakeM += (s.kmh || 0) / 3.6 * dt;
  if (t == null) return;
  driveSession.pedalHist.push({ t, released: s.released });
  while (driveSession.pedalHist.length && t - driveSession.pedalHist[0].t > 180) driveSession.pedalHist.shift();
  if (driveSession.rerouting) return;
  const events = driveSession.engine.pedal(t, s.released);
  for (const ev of events) {
    const tg = ev.target;
    driveSession.log?.event(t, 'follow', { followed: ev.followed, kind: tg?.kind, targetS: tg?.s, afterS: ev.afterS ?? null, byPedal: true });
    handleDriveEvent(ev, driveSession.lastObs);
  }
  renderObdDrive();
}

function onObdState(state, link) {
  renderObdChip();
  obdScreen.renderCard();
  const prev = obd.state;
  obd.state = state;
  if (!driveSession.engine) return;
  const t = Date.now() / 1000;
  if (state === 'lost') {
    // Varje nytt försök går via 'lost' igen; loggas bara när anslutningen tappas
    if (prev !== 'lost') driveSession.log?.event(t, 'obd', { state, error: link.error });
    // Före första anslutningen väntar dosan bara på tändningen: inget om tappad anslutning
    if (!obd.lostToast && link.wasConnected) toast('OBD-dosan tappade anslutningen. Fortsätter med GPS.', { err: true, sticky: false, ms: 6000 });
    if (link.wasConnected) obd.lostToast = true;
  } else if (state === 'connected') {
    const info = link.session?.info;
    driveSession.log?.event(t, 'obd', {
      state, protocol: info?.protocol, pedalPid: info?.pedalPid, version: info?.version, fuelType: info?.fuelType,
      pids: info ? [...info.supported].sort((a, b) => a - b).map(p => p.toString(16).padStart(2, '0')).join(',') : null,
    });
    if (obd.lostToast) toast('OBD-dosan är ansluten igen.');
    obd.lostToast = false;
  }
  renderObdDrive();
}

/**
 * Ansluter till den sparade dosan utan att föraren trycker (B-02): när appen öppnas,
 * blir synlig igen och vid Starta, om webbläsaren minns dosan. Inte efter Koppla från.
 */
async function autoConnectObd() {
  const saved = store.obd;
  if (!shouldAutoConnect({ saved, ble: bleSupported(), getDevices: !!navigator.bluetooth?.getDevices, state: obdLink.state,
    visible: document.visibilityState === 'visible', sim: !!driveSession.sim || !!parseDemoParams(location.search) })) return;
  const dev = obdLink.device && obdLink.device.id === saved.id ? obdLink.device : await knownDevice(saved.id);
  // Kortet lovar automatisk anslutning bara när webbläsaren faktiskt minns dosan
  obd.known = !!dev;
  if (dev && obdLink.state === 'off') obdLink.connect(dev).catch(() => {});
  else obdScreen.renderCard();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && driveSession.engine) {
    unlockAudio(); // tyst försök; kan misslyckas utan knapptryckning, då markeras ljudknappen
    setTimeout(renderSoundBtn, 300);
  }
  if (document.visibilityState === 'visible') autoConnectObd();
  else if (!driveSession.engine && obdLink.state !== 'connected') obdLink.disconnect(); // ingen jakt i bakgrunden
});

/** Föraren ansluter själv: den automatiska anslutningen gäller igen efter Koppla från. */
function clearObdManualOff() {
  if (store.obd?.manualOff) store.obd = { ...store.obd, manualOff: false };
}

/** Väljer dosa i Chromes lista (måste ske i en tryckning) och ansluter. */
async function pickAndConnectObd() {
  try {
    const dev = await chooseDevice();
    store.obd = { id: dev.id, name: dev.name || 'OBD-dosa', auto: store.obd?.auto ?? true, manualOff: false };
    obd.step = null;
    await obdLink.connect(dev);
  } catch (e) {
    if (e.message !== 'Ingen dosa valdes.') toast(e.message, { err: true, action: { label: 'Försök igen', fn: pickAndConnectObd } });
    obdScreen.renderCard();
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

// ---------- OBD-kortet (js/screens/obd.js) ----------
obdScreen.init({ $, esc, store, obdLink, obd, pickAndConnectObd, clearObdManualOff, renderObdRow: settingsScreen.renderObdRow });

/** Median av talen, eller null. */
function median(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function obdSummary() {
  const r = (driveSession.reactions || []).filter(x => x.byPedal && x.afterS != null).map(x => x.afterS);
  const km = (driveSession.engine?.stats.distance ?? 0) / 1000;
  return {
    reactMedianS: median(r),
    fuelL: driveSession.fuelKnown ? driveSession.fuelL : null,
    fuelPer100: driveSession.fuelKnown && km > 1 ? driveSession.fuelL / km * 100 : null,
    ebrakeKm: driveSession.ebrakeM / 1000,
    fuelCutKnown: driveSession.fuelCutKnown,
    fuelSavedL: driveSession.saving?.list.length ? driveSession.saving.totalL() : null,
    fuelSavedSignalL: driveSession.saving?.list.length ? driveSession.saving.signalL() : null,
    savedCoasts: driveSession.saving?.list.length ?? 0,
  };
}


/** Stapel per signal: tid till släppt gas, orange om sen eller inte släppt. */

// ---------- Fordon, körvy och tema (undersidorna i js/screens/prefs.js) ----------
// Varje fordon har en profil (id = fordonet) med sin körvy. Valt fordon
// sparas i store.vehicle; temat gäller hela appen (store.theme).
let profCache = null;
/** En profil per fordon (sparade eller standard). */
function profiles() { return profCache || (profCache = vehicleProfiles(store.profiles)); }
/** Valt fordons profil; under förhandsvisning den som förhandsvisas. */
function profile() {
  if (driveUi.preview && driveUi.previewProfile) return driveUi.previewProfile;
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
    document.querySelector('meta[name="theme-color"]').content = tok('--bg');
    driveUi.gfieldKey = null;
  }
}
darkMq.addEventListener?.('change', () => {
  applyTheme();
  if (!$('settings').hidden) prefsScreen.renderThemeSettings();
});

/** Visar profilens delar i körvyn och flyttar kartan dit den ska. */
function applyDriveView(p) {
  const plan = drivePlan();
  const v = p.view;
  driveUi.view = v;
  driveUi.truck = isTruck(p);
  driveUi.blockSub = null;
  applyTheme();
  $('drive').classList.toggle('small-speed', v.fart === 'liten');
  $('d-truck').hidden = !driveUi.truck;
  $('d-truck').textContent = truckChip(p);
  // Delarna läses ur registret (js/drive/parts.js); d-obdrow sköts av renderObdDrive
  for (const [id, on] of Object.entries(partVisibility(v))) $(id).hidden = !on;
  const part = instrPart(v.instr);
  $('drive').classList.toggle('ring-focus', !!driveUi.focus && part.size === 'stor' && driveUi.bigLayout !== 'block');
  const mini = miniMapOn(v);
  (part.hostsMap ? $('d-mapwrap') : $('d-miniwrap')).prepend($('d-map'));
  driveUi.showMap = !!part.hostsMap || mini;
  driveUi.gfieldKey = null;
  driveUi.instrH = null;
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
  // UI-38: vänster halva går till förra visningen, höger halva till nästa
  const prev = VIEW_LABELS.instr[nextInstr(cur, -1)], next = VIEW_LABELS.instr[nextInstr(cur, 1)];
  $('d-dots').setAttribute('aria-label', `Visning: ${VIEW_LABELS.instr[cur]}. Vänster halva: ${prev}, höger halva: ${next}.`);
}

/**
 * Byter instruktion mitt i körningen, runt om bland Ring, Släppljus och Karta
 * (SWIPE_INSTR, UI-23); övriga visningar väljs under Anpassa.
 * Valet sparas i fordonets körvy, så att nästa körning börjar med det.
 * Under förhandsvisningen ändras bara det som förhandsvisas.
 */
let dotsLabelTimer = null;
function switchInstr(dir) {
  if ($('drive').hidden) return;
  if (driveUi.locks?.swipe && !driveUi.preview) { toast('Stanna för att ändra körvyn', false, 2000); return; }
  const instr = nextInstr(driveUi.view?.instr || profile().view.instr, dir);
  updateView(v => ({ ...v, instr }), { instr });
  const box = $('d-instr');
  box.classList.remove('switching');
  void box.offsetWidth;
  box.classList.add('switching');
  // UI-15: visningens namn står en kort stund i prickarnas rad i stället för som toast
  const dots = $('d-dots');
  dots.dataset.label = VIEW_LABELS.instr[instr];
  clearTimeout(dotsLabelTimer);
  dotsLabelTimer = setTimeout(() => { delete dots.dataset.label; }, 1500);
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
  if (driveUi.preview) {
    driveUi.previewProfile = p;
    // Startad från Körvyn: ändringen sparas direkt, som där
    customizeScreen.syncView(p.view);
  } else {
    saveProfile(p);
    if (driveSession.engine) driveSession.log?.event(driveSession.lastObs?.t ?? Date.now() / 1000, 'view', logData || { view: p.view });
  }
  applyDriveView(profile());
  requestAnimationFrame(() => {
    sizeInstr();
    if (driveUi.lastView) renderDrive(driveUi.lastView);
    else renderObdDrive();
  });
}

// ---------- Körvyns rendering (js/drive/render.js) ----------
initRender({ $, esc, driveSession, driveUi, drivePlan, profile, model, planSettings, routeEnvelope, freeRoadText, obd, obdActive, releaseFresh, releasePhase, hasObd: () => !!store.obd });

// ---------- Redigera körvyn (js/drive/edit.js) ----------
initEdit({ $, esc, toast, driveUi, hasObd: () => !!store.obd, updateView, switchInstr, renderObdDrive, sizeInstr, renderDrive });

// ---------- Hjälp: valpiller ----------
/** Grupp med valbara piller (radioknappar). Byggs bara om när värdena ändras, så att fokus ligger kvar (UI-34). */
function pillGroup(box, options, current, onPick, rerender) {
  choiceGroup(box, options, current, v => { onPick(v); rerender(); });
}

// ---------- Förhandsvisning av körvyn (js/drive/preview.js) ----------
previewScreen.init({
  $, driveSession, driveUi, show, back, resetTo, navDepth, resetDriveLocks, applyDriveView, applyTheme, planSettings,
  sizeInstr, renderDrive, drawGField, speedGraphData,
  planFromRoute: (route, els) => planFromElements(route, els, [], null),
});

// ---------- Körvyn (js/screens/customize.js) ----------
customizeScreen.init({ $, toast, driveUi, profile, saveProfile, previewDrive: previewScreen.show, setEditing });

// ---------- Hem och sök (js/screens/home.js) ----------
homeScreen.init({ $, esc, store, show, toast, planRoute, renderInstall, profile, vehicleArt, logStore, openTrip: id => summaryScreen.showLog(id) });

// ---------- Integritet (js/screens/privacy.js) ----------
privacyScreen.init({ $, store, toast, downloadLog });

// ---------- Inställningar, undersidor (js/screens/prefs.js) ----------
prefsScreen.init({ $, store, toast, profile, saveProfile, setVehicle, vehicleArt, pillGroup, applyTheme, model, coastStats, coastKey });

// ---------- Inställningar (js/screens/settings.js) ----------
settingsScreen.init({ $, store, toast, show, obdLink, renderInstall, renderThemeSettings: prefsScreen.renderThemeSettings, profile, describeView, VEHICLE_NAMES });

// ---------- Sammanfattning (js/screens/summary.js) ----------
summaryScreen.init({ $, esc, store, toast, logStore, driveSession, getPlan: () => plan, obdSummary, sendToDeveloper, copyLog, downloadLog, show, back, resetTo, planRoute });

// ---------- Ruttöversikt (js/screens/overview.js) ----------
overviewScreen.init({
  $, esc, store, toast, show, getPlan: () => plan, setPlan: p => { plan = p; },
  resetBgProgress: () => { bgProgress = null; }, renderBackgroundStatus, rememberTrip,
  startPosition, getRoute, prepare, applyFullPlan, model, routeEnvelope, startDrive, startFreeDrive,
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
  const pp = previewScreen.show(normalizeProfile(demoHook.instr ? { ...p, view: { ...p.view, instr: demoHook.instr } } : p), demoHook.mode);
  $('d-preview').hidden = true; // ren bild utan förhandsvisningsbricka
  if (pp) {
    pp.dest = { name: 'Testväg' }; // och utan ordet förhandsvisning i sidfoten
    $('d-dest').textContent = pp.dest.name;
  }
}

// Den sparade OBD-dosan ansluts av sig själv när appen öppnas (B-02)
if (store.onboarded) autoConnectObd();

// Gör det lättare att felsöka i konsolen. simStep(n) stegar en simulerad körning n sekunder.
window.__bromsfri = { store, plan: () => plan, ApiError, show, toast,
  simStep: (n = 1) => { for (let i = 0; i < n && driveSession.sim; i++) driveSession.sim.step(); return driveUi.lastView?.mode ?? null; } };


