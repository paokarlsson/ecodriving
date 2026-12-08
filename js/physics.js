// Fysikmodell för rullning med släppt gas:  a(v, s) = A + C·v² + g·θ(s)
// a är inbromsning i m/s² (positiv = farten minskar), θ lutning (uppför positiv).

export const G = 9.81;

/** Typvärden för en personbil i växel, används tills bilen är kalibrerad. */
// Typvärden från en verklig bil (körlogg 2026-11-24, rullningar efter
// släpp-signal 95→72 och 80→69 km/h, korrigerade för ruttens lutning):
// ca 0,20–0,29 m/s² på plan väg. C är låst till ett typiskt luftmotstånd,
// eftersom farterna var för lika för att skilja A från C.
export const DEFAULT_MODEL = Object.freeze({ A: 0.15, C: 0.00025 });

export function decel(v, grade, model) {
  return model.A + model.C * v * v + G * grade;
}

/**
 * Räknar baklänges från ett fartmål. Returnerar profilen "farten man måste
 * ha för att rulla ner exakt till målet" och var gasen ska släppas för
 * den som håller farten vNow fram till dess.
 *
 * - release: sträcka s där gasen ska släppas (null om det ligger längre bort än maxBack)
 * - late: föraren är redan förbi släpp-punkten
 * - brakeNeeded: nedförsbacke gör att målet inte nås utan broms
 */
export function releasePoint(target, vNow, sNow, gradeAt, model, { step = 5, maxBack = 5000 } = {}) {
  let s = target.s;
  let v2 = target.v * target.v;
  const goal = vNow * vNow;
  let brakeNeeded = false;
  let hill = false;
  if (v2 >= goal) return { release: null, late: false, brakeNeeded: false, hill: false, notNeeded: true };
  const sStop = Math.max(sNow, target.s - maxBack);
  while (s > sStop) {
    const ds = Math.min(step, s - sStop);
    const v = Math.sqrt(Math.max(0, v2));
    const a = decel(v, gradeAt(s - ds / 2), model);
    if (a < 0) hill = true;
    const nv2 = v2 + 2 * a * ds;
    if (nv2 <= 0) { brakeNeeded = true; }
    if (nv2 >= goal) {
      // Linjär interpolation av korsningen inom steget.
      const f = (goal - v2) / (nv2 - v2);
      return { release: s - f * ds, late: false, brakeNeeded, hill };
    }
    v2 = Math.max(0, nv2);
    s -= ds;
  }
  if (sStop === sNow) return { release: sNow, late: true, brakeNeeded, hill };
  return { release: null, late: false, brakeNeeded, hill };
}

/** Rullsträcka på plan väg från v1 ner till v2 (m/s). */
export function coastDistance(v1, v2, model, grade = 0) {
  let v = v1, d = 0;
  const dt = 0.05;
  for (let i = 0; i < 1e6 && v > v2; i++) {
    const a = decel(v, grade, model);
    if (a <= 0) return Infinity;
    d += v * dt;
    v -= a * dt;
  }
  return d;
}

/**
 * Minstakvadratanpassning a = A + C·v².
 * Ger {A, C, r2, n}. Om C blir negativ (för lite spridning i fart eller
 * brus) anpassas bara A med C = 0 och quality markeras som 'low'.
 */
export function fitAC(points) {
  const n = points.length;
  if (n < 3) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of points) {
    const x = p.v * p.v;
    sx += x; sy += p.a; sxx += x * x; sxy += x * p.a;
  }
  const mx = sx / n, my = sy / n;
  const varx = sxx / n - mx * mx;
  let C = varx > 1e-9 ? (sxy / n - mx * my) / varx : 0;
  let A = my - C * mx;
  let quality = 'ok';
  if (C < 0) { C = 0; A = my; quality = 'low'; }
  let ssr = 0, sst = 0;
  for (const p of points) {
    const f = A + C * p.v * p.v;
    ssr += (p.a - f) ** 2;
    sst += (p.a - my) ** 2;
  }
  const r2 = sst > 0 ? 1 - ssr / sst : 0;
  return { A, C, r2, n, quality };
}

/**
 * Bromsfri fartkurva för hela rutten: den högsta fart vid varje punkt som
 * bilen kan ha och ändå nå varje fartmål framåt, och aldrig gå över
 * gränsen + overKmh, genom att bara släppa gasen. Den som håller sig under
 * kurvan och släpper gasen när kurvan nås behöver i teorin aldrig bromsa.
 *
 * Räknas i ett pass baklänges: farten på väg mot ett mål räknas ur
 * rullmodellen, och vid varje punkt gäller det lägsta av den farten, taket
 * och punktens fartmål. Lösningarna till rullmodellen korsar inte varandra,
 * så det lägsta av alla målens rullkurvor blir detsamma som en kurva räknad
 * från det lägsta. Sänkta gränser behöver därför inga egna mål: taket sjunker
 * och kurvan räknas baklänges därifrån.
 *
 * Där rullningen ökar farten (nedför) kan bromsen behövas:
 * - Ligger kurvan på taket hålls den där, och sträckan markeras.
 * - Annars får kurvan sjunka högst hillDropKmh före backen (släpp lite
 *   tidigare). Mer än så, eller en stopplikt nedanför en backe, blir en
 *   mjuk inbromsning (brakeDecel) i stället, och sträckan markeras.
 *
 * Ger {step, n, S, V (m/s), cap (m/s), brake (1 = broms kan behövas), overKmh}
 * med ett värde per sampel i rutten.
 */
export const ENVELOPE = Object.freeze({
  overKmh: 4,         // km/h över gränsen som kurvan får ligga
  unknownKmh: 120,    // tak där gränsen är okänd
  hillDropKmh: 10,    // så mycket får kurvan sjunka före en nedförsbacke
  brakeDecel: 0.7,    // m/s²: mjuk inbromsning där rullningen inte räcker
  brakeMark: 0.02,    // m/s²: så mycket ska rullningen öka farten för att markeras
  step: 5,            // m mellan beräkningssteg
});

export function buildEnvelope(route, targets, limits, gradeAt, model, opts = {}) {
  const o = { ...ENVELOPE, ...opts };
  const n = route.n, step = route.step;
  const S = route.S;
  const unknown = Math.min(o.unknownKmh, o.maxKmh || Infinity) / 3.6;
  const cap = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const lim = limits ? limits[i] : null;
    cap[i] = lim != null && Number.isFinite(lim) ? (lim + o.overKmh) / 3.6 : unknown;
  }
  const V = new Float64Array(n);
  const brake = new Uint8Array(n);
  // Punktmål (trafikljus, kurvor, rondeller, slutet). Sänkta gränser ligger i taket.
  const pts = (targets || []).filter(t => t.kind !== 'limit' && Number.isFinite(t.s) && t.s >= 0)
    .slice().sort((a, b) => b.s - a.s);
  const capIdx = s => Math.min(n - 1, Math.max(0, Math.floor(s / step)));
  const drop = o.hillDropKmh / 3.6;

  let pos = Math.max(route.length, S[n - 1], pts.length ? pts[0].s : 0);
  let v = cap[n - 1];
  let hill = null;   // {floor, braking}: nedförsbacke där kurvan sjunker baklänges
  let k = 0;         // nästa punktmål

  const integrate = to => {
    while (pos > to + 1e-9) {
      const ds = Math.min(o.step, pos - to);
      const mid = pos - ds / 2;
      const c = cap[capIdx(mid)];
      const a = decel(v, gradeAt(mid), model);
      let nv;
      if (a >= 0) {
        hill = null;
        nv = Math.sqrt(v * v + 2 * a * ds);
      } else if (v >= c - 1e-6) {
        // På taket i en nedförsbacke: kurvan ligger kvar på taket
        nv = v;
        if (a < -o.brakeMark) brake[capIdx(mid)] = 1;
      } else {
        if (!hill) hill = { floor: Math.max(0, v - drop), braking: false };
        const v2 = v * v + 2 * a * ds;
        // Har inbromsningen börjat gäller den resten av backen uppåt
        if (!hill.braking && v2 >= hill.floor * hill.floor) nv = Math.sqrt(v2);
        else {
          hill.braking = true;
          nv = Math.sqrt(v * v + 2 * o.brakeDecel * ds);
          brake[capIdx(mid)] = 1;
        }
      }
      v = nv;
      pos -= ds;
    }
  };

  for (let i = n - 1; i >= 0; i--) {
    while (k < pts.length && pts[k].s >= S[i]) {
      integrate(Math.min(pos, pts[k].s));
      if (pts[k].v < v) { v = pts[k].v; hill = null; }
      k++;
    }
    integrate(S[i]);
    if (cap[i] < v) { v = cap[i]; hill = null; }
    V[i] = v;
  }
  return { step, n, S, V, cap, brake, overKmh: o.overKmh };
}

/** Kurvans fart (m/s) vid s, linjärt mellan samplen. */
export function envelopeAt(env, s) {
  if (!env || !env.n) return null;
  const x = Math.max(0, Math.min(env.n - 1, s / env.step));
  const i = Math.floor(x), f = x - i;
  return i >= env.n - 1 ? env.V[env.n - 1] : env.V[i] + (env.V[i + 1] - env.V[i]) * f;
}
