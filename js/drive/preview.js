// Förhandsvisning av körvyn: profilens delar på en testväg, utan GPS. Riktig rendering, så att
// det man ser är det man får. Har en egen plan (driveUi.previewPlan); den riktiga planen i app.js
// rörs inte (UI-22, UI-33). Inga sidoeffekter vid import.
import { demoData } from '../demo.js';
import { buildRoute } from '../route.js';
import { newCue } from '../releasecue.js';
import { profileAt } from '../speedgraph.js';

let ctx = null;

/** Förhandsvisningens plan på testvägen. buildPlan(route, elements) bygger planen (planFromElements i app.js). */
export function previewPlan(buildPlan) {
  const d = demoData();
  return { ...buildPlan(buildRoute(d.coords), d.elements), dest: { name: 'Testväg (förhandsvisning)' }, free: false };
}

/** Ren: vyn för ett fast läge (approach, release, late, coasting, over, paused, arrived), utan justeringen för 'over'. */
export function previewView(plan, mode, maxKmh) {
  const s = 380, v = Math.min(70, maxKmh || 70) / 3.6;
  const target = plan.targets.find(t => t.s > s + 200) || plan.targets[0];
  // Fasta lägen för testkroken (?demo=drive&mode=…); 'release' är "Släpp nu", 'late' "Sent – släpp nu"
  const base = { s, v, target, next: target, remaining: plan.route.length - s };
  return mode === 'approach' ? {
    ...base, mode, distToNext: target ? target.s - s : null,
    distToRelease: target ? Math.max(60, Math.round((target.s - s) * 0.45)) : 240, brakeNeeded: false,
  } : mode === 'release' || mode === 'late' || mode === 'coasting' || mode === 'over' ? { ...base, mode: 'coasting', distToTarget: target ? target.s - s : 300 }
    : mode === 'paused' ? { ...base, mode: 'paused', paused: 'offroute' }
    : { ...base, mode: 'arrived', s: plan.route.length, v: 0, remaining: 0 };
}

/** Öppnar förhandsvisningen med profilen p i läget mode. Ger förhandsvisningens plan. Gör ingenting före init. */
export function show(p, mode = 'approach') {
  if (!ctx) return;
  const { $, driveSession, driveUi } = ctx;
  if (driveSession.engine) return;
  const plan = previewPlan(ctx.planFromRoute);
  driveUi.preview = true;
  driveUi.previewProfile = p;
  driveUi.previewPlan = plan;
  ctx.resetDriveLocks();
  $('d-preview').textContent = 'Förhandsvisning på testväg · ✕ stänger';
  $('d-preview').classList.remove('sim-badge');
  $('d-preview').removeAttribute('aria-label');
  ctx.applyDriveView(p);
  $('d-preview').hidden = false;
  ctx.show('drive');
  driveSession.cue = mode === 'release' || mode === 'late' ? newCue(Date.now(), mode) : null;
  const view = previewView(plan, mode, ctx.planSettings().maxKmh);
  const target = view.target;
  if (mode === 'over') {   // UI-47: 9 km/h över rullkurvan, bågen blir halv
    // Läget flyttas närmare målet, där farten (kurvan + 9) ligger klart under
    // hastighetsgränsen, så att bilden bara visar avvikelsen mot rullkurvan.
    const gd = ctx.speedGraphData(view);
    if (gd?.profile && target) {
      const lim = gd.limit != null ? gd.limit * 3.6 : 70;
      let s2 = view.s;
      while (s2 < target.s - 50 && profileAt(gd.profile, s2) * 3.6 + 9 > lim - 6) s2 += 10;
      const pv = profileAt(gd.profile, s2);
      Object.assign(view, { s: s2, distToTarget: target.s - s2, remaining: plan.route.length - s2 });
      if (pv != null) { view.v = pv + 9 / 3.6; view.brake = { reason: 'forFort', overKmh: 9 }; }
    }
  }
  requestAnimationFrame(() => {
    ctx.sizeInstr();
    ctx.renderDrive(view);
    if (driveUi.view.matdata === 'gplatta') {
      ctx.drawGField(null);
      $('d-gtotal').textContent = '0,08 g';
      $('d-gparts').textContent = 'sida 0,03 g · längs −0,07 g';
      $('d-glimit').textContent = `kurvgräns ${(ctx.planSettings().aLat / 9.81).toFixed(2).replace('.', ',')} g`;
    }
  });
  return plan;
}

/** Tillbaka från förhandsvisningen till Körvyn. Förhandsvisningens plan släpps. */
export function end(goBack = true) {
  if (!ctx || !ctx.driveUi.preview) return;
  const { $, driveSession, driveUi } = ctx;
  driveUi.preview = false;
  driveUi.previewProfile = null;
  driveUi.previewPlan = null;
  driveSession.cue = null;
  ctx.resetDriveLocks();
  $('d-preview').hidden = true;
  ctx.applyTheme();
  if (!goBack) return;
  if (ctx.navDepth() > 1) ctx.back();
  else ctx.resetTo('home');
}

export function init(c) { ctx = c; }
