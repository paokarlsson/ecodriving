// Skärmbilder av alla huvudskärmar: npm run shots [-- --out dir]
// 390x844 och 844x390, ljust och mörkt, körvyn i fasta lägen via testkroken
// (?demo=drive), sök, ruttöversikt och sammanfattning, plus en uppsättning vid
// 150 % text. Nätet är mockat med fixturen ost-brunflo (test/ui/netmock.mjs).
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_MODES } from '../js/demohook.js';
import { VIEW_OPTIONS } from '../js/profiles.js';
import { installNetMock } from '../test/ui/netmock.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8765;
const BASE = `http://localhost:${PORT}/index.html`;
const argOut = process.argv.indexOf('--out');
const OUT = resolve(argOut > 0 && process.argv[argOut + 1] ? process.argv[argOut + 1] : resolve(ROOT, 'shots'));
const SIZES = [[360, 780], [390, 844], [844, 390]];
const THEMES = ['light', 'dark'];
/** Skärmar som nås med appens egna knappar från Hem. */
const CLICKS = {
  home: [],
  settings: ['open-settings'],
  customize: ['open-settings', 'set-view'],
  privacy: ['open-settings', 'set-privacy'],
  sim: ['open-settings', 'set-go-adv', 'set-sim'],
  logs: ['open-settings', 'set-go-adv', 'set-logs'],
  'settings-vehicle': ['open-settings', 'set-go-vehicle'],
  'settings-sound': ['open-settings', 'set-go-sound'],
  'settings-style': ['open-settings', 'set-go-style'],
  'settings-obd': ['open-settings', 'set-go-obd'],
  'settings-adv': ['open-settings', 'set-go-adv'],
};

/** Playwright kan vara globalt installerat, och ESM-import hittar inte globala paket. */
async function loadPw() {
  try { return await import('playwright'); } catch {
    const root = execSync('npm root -g').toString().trim();
    return createRequire(root + '/')('playwright');
  }
}

async function waitForPort(ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* inte uppe än */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`Servern svarar inte på port ${PORT}`);
}

const errors = [];
let count = 0;

const waitScreen = (page, id, timeout = 10000) =>
  page.waitForFunction(id => document.querySelector('section.screen:not([hidden])')?.id === id, id, { timeout });

/** Sök "Brunflo" från Hem och vänta på träffarna. */
async function search(page) {
  await waitScreen(page, 'home');
  await page.fill('#search-input', 'Brunflo');
  await page.press('#search-input', 'Enter');
  await page.waitForSelector('#search-results li', { timeout: 10000 });
}
/** Skärmar som kräver mer än knapptryck (nätet är mockat). */
const ACTS = {
  search,
  overview: async page => {
    await search(page);
    await page.click('#search-results li button');
    await page.waitForFunction(() => document.getElementById('ov-start') && !document.getElementById('ov-start').disabled, null, { timeout: 15000 });
  },
  summary: async page => {
    await waitScreen(page, 'home');
    await page.click('#try-sim');
    await waitScreen(page, 'drive');
    await page.evaluate(() => window.__bromsfri.simStep(30));
    await page.hover('#d-stop');
    await page.mouse.down();
    await page.waitForTimeout(1100);
    await page.mouse.up();
    await waitScreen(page, 'summary');
  },
};

async function shoot(browser, { w, h, theme, screen, onboarded = true, safetyOnly = false, query = '', name, textScale = 1, act = null }) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, deviceScaleFactor: 1 });
  await installNetMock(context);
  if (onboarded || safetyOnly) {
    await context.addInitScript(({ full, theme }) => {
      if (sessionStorage.getItem('shots.init')) return;
      sessionStorage.setItem('shots.init', '1');
      localStorage.setItem('bromsfri.safetyAck', 'true');
      if (full) {
        localStorage.setItem('bromsfri.vehicle', '"bil"');
        localStorage.setItem('bromsfri.onboarded', 'true');
        localStorage.setItem('bromsfri.theme', JSON.stringify(theme === 'dark' ? 'morkt' : 'ljust'));
      }
    }, { full: onboarded, theme });
  }
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await page.goto(BASE + query);
  // Telefonens textstorlek (UI-43): rotens teckenstorlek, ungefär som Androids textskalning
  if (textScale !== 1) await page.addStyleTag({ content: `html{font-size:${Math.round(textScale * 100)}%}` });
  for (const id of CLICKS[screen] || []) {
    await page.evaluate(id => document.getElementById(id).click(), id);
    await page.waitForTimeout(100);
  }
  // Går en väntan ut tas bilden ändå, så att felet syns.
  if (act) await act(page).catch(e => errors.push(`${name}: ${e.message.split('\n')[0]}`));
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(OUT, name + '.png') });
  count++;
  await context.close();
}

const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let browser;
try {
  mkdirSync(OUT, { recursive: true });
  await waitForPort();
  const { chromium } = await loadPw();
  browser = await chromium.launch();
  for (const [w, h] of SIZES) {
    for (const theme of THEMES) {
      const pre = `${w}x${h}-${theme}`;
      await shoot(browser, { w, h, theme, screen: 'welcome', onboarded: false, name: `${pre}-welcome` });
      await shoot(browser, { w, h, theme, screen: 'vehicle', onboarded: false, safetyOnly: true, name: `${pre}-vehicle` });
      for (const screen of Object.keys(CLICKS)) await shoot(browser, { w, h, theme, screen, name: `${pre}-${screen}` });
      for (const [screen, act] of Object.entries(ACTS)) await shoot(browser, { w, h, theme, screen, act, name: `${pre}-${screen}` });
      for (const instr of VIEW_OPTIONS.instr) {
        for (const mode of DEMO_MODES) {
          await shoot(browser, { w, h, theme, screen: 'drive', query: `?demo=drive&mode=${mode}&instr=${instr}&theme=${theme}`, name: `${pre}-drive-${instr}-${mode}` });
        }
      }
    }
  }
  // Stor text (UI-43): 130, 150 och 200 %
  for (const s of [130, 150, 200]) {
    const textScale = s / 100;
    for (const screen of ['home', 'settings']) {
      await shoot(browser, { w: 390, h: 844, theme: 'light', screen, textScale, name: `390x844-light-${screen}-text${s}` });
    }
    if (s === 150) await shoot(browser, { w: 390, h: 844, theme: 'light', screen: 'drive', textScale, query: '?demo=drive&mode=approach&instr=ring&theme=light', name: '390x844-light-drive-ring-approach-text150' });
    for (const instr of ['ring', 'block']) {
      for (const mode of ['approach', 'coasting']) {
        await shoot(browser, { w: 360, h: 780, theme: 'light', screen: 'drive', textScale, query: `?demo=drive&mode=${mode}&instr=${instr}&theme=light`, name: `360x780-light-drive-${instr}-${mode}-text${s}` });
      }
    }
  }
  console.log(`${count} skärmbilder i ${OUT}`);
} finally {
  await browser?.close();
  server.kill();
}
if (errors.length) {
  console.error(`Fel på sidan (${errors.length}):\n` + errors.join('\n'));
  process.exit(1);
}
