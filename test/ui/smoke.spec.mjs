// UI-röktester med Playwright och Chromium: npm run test:ui (PORT, standard 8765).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadPw, startServer, newPage, visibleScreen, rectInside } from './helpers.mjs';
import { VIEW_OPTIONS, VIEW_LABELS, SWIPE_INSTR } from '../../js/profiles.js';
import { DEMO_MODES } from '../../js/demohook.js';

const PORT = Number(process.env.PORT || 8765);
const BASE = `http://localhost:${PORT}/`;
let server, browser;

const waitScreen = (page, id, timeout = 10000) =>
  page.waitForFunction(id => document.querySelector('section.screen:not([hidden])')?.id === id, id, { timeout });

/** Hem → Simulera körning → körvyn, några sekunder in. */
async function startSim(page) {
  await page.goto(BASE);
  await waitScreen(page, 'home');
  await page.click('#try-sim');
  await waitScreen(page, 'drive');
  await page.evaluate(() => window.__bromsfri.simStep(30));
}

describe('UI-röktester', () => {
  before(async () => {
    server = await startServer(PORT);
    const { chromium } = await loadPw();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser?.close();
    server?.kill();
  });

  it('första start leder via välkomst och fordonsval till Hem', async () => {
    const { ctx, page, errors } = await newPage(browser, { onboarded: false });
    await page.goto(BASE);
    assert.equal(await visibleScreen(page), 'welcome');
    await page.click('#welcome-ok');
    await waitScreen(page, 'vehicle');
    await page.click('#veh-list [data-v]');
    await waitScreen(page, 'home');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('Inställningars huvudsida får plats på en skärm (360×780)', async () => {
    const { ctx, page, errors } = await newPage(browser, { w: 360, h: 780 });
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.click('#open-settings');
    await waitScreen(page, 'settings');
    const h = await page.evaluate(() => document.scrollingElement.scrollHeight);
    assert.ok(h <= 780, `huvudsidan är ${h} px hög`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('alla visningar och lägen visas utan sidfel', async () => {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
    await waitScreen(page, 'drive');
    // Tangentbordsbytet ska verkligen byta visning: prickarna och toasten följer med.
    const seen = [];
    for (const _ of SWIPE_INSTR) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      seen.push(await page.evaluate(() => {
        const i = [...document.querySelectorAll('#d-dots i')].findIndex(el => el.classList.contains('on'));
        return { i, toast: document.getElementById('toast')?.textContent.trim() };
      }));
    }
    // UI-23: svepet går bara runt Ring, Släppljus och Karta
    const order = SWIPE_INSTR.map((_, k) => SWIPE_INSTR[(SWIPE_INSTR.indexOf('ring') + 1 + k) % SWIPE_INSTR.length]);
    assert.deepEqual(seen.map(s => SWIPE_INSTR[s.i]), order, 'aktiv prick efter varje ArrowRight');
    assert.deepEqual(seen.map(s => s.toast), order.map(v => VIEW_LABELS.instr[v]), 'toast efter varje ArrowRight');
    for (const mode of DEMO_MODES) {
      for (const instr of VIEW_OPTIONS.instr) {
        await page.goto(BASE + `?demo=drive&mode=${mode}&instr=${instr}`);
        await waitScreen(page, 'drive');
        await page.waitForTimeout(50);
        const on = await page.evaluate(() => [...document.querySelectorAll('#d-dots i')].findIndex(el => el.classList.contains('on')));
        if (SWIPE_INSTR.includes(instr)) assert.equal(SWIPE_INSTR[on], instr, `${mode}/${instr}`);
        else assert.equal(on, -1, `${mode}/${instr}: ingen prick utanför svepet`);
      }
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  for (const [w, h] of [[360, 780], [844, 390]]) {
    it(`✕ ligger inom skärmen när kurvskylten visas (${w}x${h})`, async () => {
      const { ctx, page, errors } = await newPage(browser, { w, h });
      await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
      await waitScreen(page, 'drive');
      await page.evaluate(() => { document.getElementById('d-curve').hidden = false; });
      await page.waitForTimeout(100);
      const box = await page.locator('#d-stop').boundingBox();
      assert.ok(rectInside(box, w, h), `#d-stop ${JSON.stringify(box)} inom ${w}x${h}`);
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('att hålla in ✕ leder till sammanfattningen', async () => {
    const { ctx, page, errors } = await newPage(browser);
    await startSim(page);
    await page.hover('#d-stop');
    await page.mouse.down();
    await page.waitForTimeout(1100); // över STOP_HOLD_MS (900 ms)
    await page.mouse.up();
    await waitScreen(page, 'summary');
    // UI-28: ingen inlärningsrad i simuleringen; minikartan visas bara när det finns signaler
    const s = await page.evaluate(() => ({
      learnHidden: document.getElementById('sum-learn').hidden,
      rows: document.querySelectorAll('#sum-signal-list li').length,
      mapHidden: document.getElementById('sum-map').hidden,
      keyHidden: document.getElementById('sum-map-key').hidden,
      backHidden: document.getElementById('sum-back').hidden,
    }));
    assert.equal(s.learnHidden, true);
    assert.equal(s.mapHidden, s.rows === 0);
    assert.equal(s.keyHidden, s.mapHidden);
    // UI-49: ingen "Kör tillbaka" efter en simulering
    assert.equal(s.backHidden, true);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  /** history.back() i körvyn: skyddet ska ha körts (toast + ny post), körvyn ligger kvar. */
  async function backIsGuarded(page, toastText, label) {
    await page.evaluate(() => { const t = document.getElementById('toast'); t.hidden = true; t.textContent = ''; });
    const len = await page.evaluate(() => history.length);
    await page.evaluate(() => history.back());
    await page.waitForFunction(s => {
      const t = document.getElementById('toast');
      return !t.hidden && t.textContent.includes(s);
    }, toastText, { timeout: 3000 }).catch(() => assert.fail(`${label}: ingen toast "${toastText}" efter bakåt`));
    assert.equal(await page.evaluate(() => history.length), len, `${label}: skyddet lägger tillbaka posten`);
    assert.equal(await visibleScreen(page), 'drive', label);
  }

  it('bakåt under körning lämnar inte körvyn', async () => {
    const { ctx, page, errors } = await newPage(browser);
    // En annan sida före appen, så att bakåt utan skydd hade lämnat appen.
    await page.goto(BASE + 'README.md');
    await startSim(page);
    for (let i = 0; i < 3; i++) await backIsGuarded(page, 'Håll in ✕', `simulerad körning, bakåt ${i + 1}`);
    assert.ok(page.url().startsWith(BASE) && !page.url().endsWith('README.md'), page.url());

    await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
    await waitScreen(page, 'drive');
    for (let i = 0; i < 3; i++) await backIsGuarded(page, 'Tryck på ✕', `förhandsvisning, bakåt ${i + 1}`);
    assert.ok(!page.url().endsWith('README.md'), page.url());
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
