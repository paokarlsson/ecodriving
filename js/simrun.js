// Simulerade körningar på riktiga rutter: appens körmotor (DriveEngine) och en
// realistisk förare (RealCar). Ren logik utan DOM, används av
// tools/simulate.mjs och av simuleringsläget i appen.
//
// Två sätt att säga till föraren:
// - 'signal': dagens släpp-punkter från DriveEngine
// - 'kurva':  bromsfria kurvan (buildEnvelope): släpp när farten når kurvan
//             en reaktionsmarginal framåt, där kurvan ligger under taket
import { buildRoute, gradeAt, curveTargets } from './route.js';
import { assignLimits, buildTargets } from './osm.js';
import { buildEnvelope, envelopeAt, DEFAULT_MODEL } from './physics.js';
import { DriveEngine } from './drive.js';
import { RealCar, seededRandom } from './sim.js';

/** Appens standardinställningar för personbil (store.js). */
export const SIM_SETTINGS = Object.freeze({ aLat: 2.45, giveWayKmh: 20, roundaboutKmh: 25, marginS: 1.5 });

export const SIM = Object.freeze({
  rollMarginKmh: 1,    // så nära kurvan räknas som "nära linjen"
  overKmh: 1,          // över kurvan räknas först 1 km/h över
  maxT: 7200,          // s
  brakeMinKmh: 5,      // en inbromsning räknas om den sänker farten minst så mycket
  resumeKmh: 4,        // kurvsättet: så långt under kurvan gasar föraren igen
});

/** Plan för en rutt ur sparad data {coords, osm}: rutt, gränser, mål, kurvor, bromsfri kurva. */
export function planFromData(data, { settings = SIM_SETTINGS, model = DEFAULT_MODEL } = {}) {
  const route = buildRoute(data.coords);
  const elements = data.osm || [];
  const limits = assignLimits(route, elements);
  const targets = buildTargets(route, elements, limits, settings);
  const curves = curveTargets(route, settings.aLat, { limits });
  const grade = route.hasEle ? s => gradeAt(route, s) : () => 0;
  const envelope = buildEnvelope(route, targets, limits, grade, model);
  return { route, limits, targets, curves, envelope, model, settings };
}

/**
 * Bestämmer om föraren ska släppa gasen enligt bromsfria kurvan: farten har
 * nått kurvan en reaktionsmarginal framåt, och kurvan ligger där under taket
 * (den sjunker mot något). Ger målet föraren rullar mot: kurvans lägsta
 * punkt framför bilen (ett riktigt fartmål om något ligger där), eller null.
 */
export function envelopeRelease(plan, s, v, marginS = SIM_SETTINGS.marginS) {
  const env = plan.envelope;
  const ahead = s + v * marginS;
  const ev = envelopeAt(env, ahead);
  const i = Math.min(env.n - 1, Math.max(0, Math.round(ahead / env.step)));
  if (ev == null || ev >= env.cap[i] - 0.5 / 3.6) return null;
  if (v < ev - SIM.rollMarginKmh / 3.6) return null;
  // Kurvans lägsta punkt framåt: där den börjar stiga igen
  let jMin = i;
  for (let j = i + 1; j < env.n && (j - i) * env.step < 5000; j++) {
    if (env.V[j] < env.V[jMin]) jMin = j;
    else if (env.V[j] > env.V[jMin] + 0.5 / 3.6) break;
  }
  const sMin = jMin * env.step;
  const real = plan.targets.find(t => Math.abs(t.s - sMin) <= 40 && t.kind !== 'limit');
  return real || { id: `env-${jMin}`, s: sMin, v: env.V[jMin], kind: 'envelope' };
}

/**
 * En simulerad körning. Stegar en sekund i taget och anropar onStep(state)
 * efter varje steg om den finns. Ger sammanfattningen.
 */
export class SimRun {
  constructor(plan, { strategy = 'signal', seed = 1, obeyProb = 0.85 } = {}) {
    this.plan = plan;
    this.strategy = strategy;
    this.car = new RealCar(plan.route, plan.targets, plan.limits, plan.curves, plan.model, { rand: seededRandom(seed), obeyProb });
    this.engine = new DriveEngine(plan.route, plan.targets, plan.model, { marginS: plan.settings.marginS });
    this.signals = 0;
    this.brakeJ = 0;       // J/kg som bromsarna tagit (rörelseenergi)
    this.brakes = 0;       // inbromsningar som sänkt farten minst SIM.brakeMinKmh
    this.brakeStartV = null;
    this.overM = 0;        // m över bromsfria kurvan
    this.rollM = 0;        // m med släppt gas
    this.arrived = null;
    this.events = [];
    // Bromsenergi: mät farten före och efter varje delsteg där föraren bromsar
    const car = this.car, sub = car.substep.bind(car);
    car.substep = h => {
      const v0 = car.v, s0 = car.s;
      sub(h);
      if (car.braking && car.v < v0) this.brakeJ += 0.5 * (v0 * v0 - car.v * car.v);
      if (car.braking && this.brakeStartV == null) this.brakeStartV = v0;
      if (!car.braking && this.brakeStartV != null) {
        if (this.brakeStartV - car.v >= SIM.brakeMinKmh / 3.6) this.brakes++;
        this.brakeStartV = null;
      }
      const ev = envelopeAt(plan.envelope, car.s);
      if (ev != null && car.v > ev + SIM.overKmh / 3.6) this.overM += car.s - s0;
      if (car.coast && car.t >= car.coast.at && !car.braking) this.rollM += car.s - s0;
    };
  }

  get t() { return this.car.t; }

  /** Ett steg på dt sekunder. Ger {obs, view, events}. */
  step(dt = 1) {
    const car = this.car;
    const obs = car.step(dt);
    const out = this.engine.update(obs);
    const events = [];
    for (const e of out.events) {
      if (e.type === 'release' && this.strategy === 'signal') { this.signals++; car.onRelease(e.target); events.push(e); }
      if (e.type === 'arrived') this.arrived = e.stats;
    }
    if (this.strategy === 'kurva' && car.coast && car.t >= car.coast.at) {
      // Långt under linjen: föraren gasar igen
      const ev = envelopeAt(this.plan.envelope, car.s);
      if (ev != null && car.v < ev - SIM.resumeKmh / 3.6) car.coast = null;
    }
    if (this.strategy === 'kurva' && !car.coast && !car.braking) {
      const tg = envelopeRelease(this.plan, car.s, car.v, this.plan.settings.marginS);
      if (tg) { this.signals++; car.onRelease(tg); events.push({ type: 'release', target: tg, byEnvelope: true }); }
    }
    if (car.s >= this.plan.route.length - 2 && car.v < 0.5) this.arrived = this.arrived || {};
    this.events.push(...events);
    return { obs, view: out.view, events };
  }

  get done() { return !!this.arrived || this.car.t >= SIM.maxT; }

  summary() {
    const c = this.car, len = this.plan.route.length;
    return {
      strategy: this.strategy,
      arrived: !!this.arrived,
      timeS: Math.round(c.t),
      avgKmh: c.t ? +(Math.min(c.s, len) / c.t * 3.6).toFixed(1) : 0,
      signals: this.signals,
      ignored: c.stats.ignored,
      brakes: this.brakes,
      brakeKJperT: Math.round(this.brakeJ),     // J/kg = kJ/ton
      overEnvelopePct: +(this.overM / len * 100).toFixed(1),
      rollPct: +(this.rollM / len * 100).toFixed(1),
      redLights: c.stats.redLights,
      stops: c.stats.stops,
    };
  }

  /** Kör till slut. */
  run() {
    while (!this.done) this.step(1);
    return this.summary();
  }
}
