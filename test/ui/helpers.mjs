// Gemensam start för UI-röktesterna i test/ui/ (npm run test:ui).
// Playwright importeras först i loadPw, så att rectInside kan enhetstestas utan Playwright.
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { installNetMock } from './netmock.mjs';

export const ROOT = new URL('../../', import.meta.url).pathname;

/** Playwright kan vara globalt installerat, och ESM-import hittar inte globala paket. */
export async function loadPw() {
  try { return await import('playwright'); } catch {
    return createRequire(execSync('npm root -g').toString().trim() + '/')('playwright');
  }
}

/** Statisk server i repots rot. Returnerar processen; anroparen stänger den med kill(). */
export async function startServer(port) {
  const server = spawn('python3', ['-m', 'http.server', String(port)], { cwd: ROOT, stdio: 'ignore' });
  const base = `http://localhost:${port}/`;
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) return server; } catch { /* inte uppe än */ }
    await new Promise(r => setTimeout(r, 150));
  }
  server.kill();
  throw new Error(`Servern svarar inte på port ${port}`);
}

/** Ny kontext per test (inget localStorage läcker). net 'off': nätet avstängt utom localhost; 'mock': fixturen (netmock.mjs). */
export async function newPage(browser, { w = 390, h = 844, theme = 'light', onboarded = true, net = 'off' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, deviceScaleFactor: 1 });
  if (net === 'mock') await installNetMock(ctx);
  else await ctx.route('**/*', r => (new URL(r.request().url()).hostname === 'localhost' ? r.continue() : r.abort()));
  if (onboarded) {
    await ctx.addInitScript(t => {
      if (sessionStorage.getItem('ui.init')) return;
      sessionStorage.setItem('ui.init', '1');
      localStorage.setItem('bromsfri.safetyAck', 'true');
      localStorage.setItem('bromsfri.vehicle', '"bil"');
      localStorage.setItem('bromsfri.onboarded', 'true');
      localStorage.setItem('bromsfri.theme', JSON.stringify(t === 'dark' ? 'morkt' : 'ljust'));
    }, theme);
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  return { ctx, page, errors };
}

/** Id för skärmen som visas (section.screen utan hidden). */
export const visibleScreen = page => page.evaluate(() => document.querySelector('section.screen:not([hidden])')?.id);

/** Ligger rektangeln helt inom vyn (vw x vh), med tolerans i px? */
export function rectInside(r, vw, vh, tol = 0.5) {
  return !!r && r.x >= -tol && r.y >= -tol && r.x + r.width <= vw + tol && r.y + r.height <= vh + tol;
}
