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

  it('UI-41: ruttöversikten liggande har kartan till vänster och siffrorna utan skroll', async () => {
    for (const [w, h] of [[844, 390], [640, 360]]) {
      const { ctx, page, errors } = await newPage(browser, { w, h, net: 'mock' });
      await page.goto(BASE);
      await waitScreen(page, 'home');
      await page.fill('#search-input', 'Brunflo');
      await page.press('#search-input', 'Enter');
      await page.click('#search-results li button');
      await waitScreen(page, 'overview');
      await page.waitForFunction(() => !document.getElementById('ov-start').disabled, null, { timeout: 15000 });
      const m = await page.evaluate(() => {
        const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height, right: b.right, bottom: b.bottom }; };
        return { map: r('#ov-map'), start: r('#ov-start'), sum: r('#ov-summary'), content: r('#overview .content') };
      });
      assert.ok(m.map.right <= m.start.x, `${w}×${h}: kartan (höger ${m.map.right}) står till vänster om Starta (${m.start.x})`);
      assert.ok(m.map.height > h - 90, `${w}×${h}: kartan är ${m.map.height} px hög`);
      assert.ok(rectInside(m.start, w, h), `${w}×${h}: Starta ligger i vyn`);
      assert.ok(m.sum.height > 0 && m.sum.bottom <= m.content.bottom + 0.5, `${w}×${h}: rutorna (${m.sum.y}–${m.sum.bottom}) syns utan skroll (innehållet slutar ${m.content.bottom})`);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  });

  it('UI-37: ruttöversikten ritar kurvetiketter och visar Start och Mål i förklaringen', async () => {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const { ctx, page, errors } = await newPage(browser, { w, h, net: 'mock' });
      await page.goto(BASE);
      await waitScreen(page, 'home');
      await page.fill('#search-input', 'Brunflo');
      await page.press('#search-input', 'Enter');
      await page.click('#search-results li button');
      await waitScreen(page, 'overview');
      await page.waitForFunction(() => !document.getElementById('ov-start').disabled, null, { timeout: 15000 });
      await page.waitForFunction(() => document.getElementById('ov-map').dataset.labels !== undefined, null, { timeout: 5000 });
      const r = await page.evaluate(() => ({
        labels: Number(document.getElementById('ov-map').dataset.labels),
        legend: [...document.querySelectorAll('#ov-counts li')].slice(0, 2).map(li => li.textContent.trim()),
      }));
      assert.ok(r.labels >= 1, `${w}×${h}: ${r.labels} kurvetiketter ritades`);
      assert.deepEqual(r.legend, ['AStart', 'Mål']);
      // Del 2: bakgrund ur vägdatan och zoomknapparna
      const map = () => page.evaluate(() => {
        const c = document.getElementById('ov-map');
        return { zoom: c.dataset.zoom, roads: Number(c.dataset.roads), zout: document.getElementById('ov-zout').disabled };
      });
      assert.equal(await page.isHidden('#ov-zoom'), false, `${w}×${h}: zoomknapparna syns`);
      assert.ok((await map()).roads >= 1, `${w}×${h}: vägar ritas under rutten`);
      await page.click('#ov-zin');
      await page.click('#ov-zin');
      await page.waitForFunction(() => document.getElementById('ov-map').dataset.zoom === '2.25', null, { timeout: 3000 });
      assert.equal((await map()).zout, false, `${w}×${h}: − är aktiv efter inzoomning`);
      await page.click('#ov-zreset');
      await page.waitForFunction(() => document.getElementById('ov-map').dataset.zoom === '1', null, { timeout: 3000 });
      assert.deepEqual(errors, []);
      await ctx.close();
    }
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

  // UI-43: Inställningarna vid stor text: inga överlapp och inget sidledsöverflöde
  for (const pct of [150, 200]) {
    it(`Inställningarna vid ${pct} % text (360×780)`, async () => {
      const { ctx, page, errors } = await newPage(browser, { w: 360, h: 780 });
      await page.goto(BASE);
      await waitScreen(page, 'home');
      await page.click('#open-settings');
      await waitScreen(page, 'settings');
      await page.addStyleTag({ content: `html{font-size:${pct}%}` });
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await page.waitForTimeout(200);
      const m = await page.evaluate(() => {
        const de = document.documentElement, th = document.getElementById('set-theme'), h1 = document.querySelector('#settings .bar h1');
        return {
          page: [de.scrollWidth, de.clientWidth],
          theme: th ? [th.scrollWidth, th.clientWidth, th.getBoundingClientRect().right] : null,
          h1: h1 ? [h1.scrollWidth, h1.clientWidth] : null,
          overlap: [...document.querySelectorAll('#settings .row-item')].filter(r => {
            const b = r.querySelector('b'), s = r.querySelector('small');
            return b && s && b.offsetParent && s.offsetParent && b.getBoundingClientRect().bottom > s.getBoundingClientRect().top + 1;
          }).map(r => r.querySelector('b').textContent),
          // långa ord ('Säkerhetsinformation') bryts i stället för att gå in under pilen
          titleClip: [...document.querySelectorAll('#settings .row-item b')].filter(b => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map(b => b.textContent),
        };
      });
      assert.ok(m.page[0] <= m.page[1], `inget sidledsöverflöde ${m.page}`);
      if (m.theme) assert.ok(m.theme[0] <= m.theme[1] && m.theme[2] <= 360, `temaväljaren ryms ${m.theme}`);
      if (m.h1) assert.ok(m.h1[0] <= m.h1[1], `rubriken ryms ${m.h1}`);
      assert.deepEqual(m.overlap, [], 'titel och undertext överlappar inte');
      assert.deepEqual(m.titleClip, [], 'radernas titlar ryms');
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  it('alla visningar och lägen visas utan sidfel', async () => {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
    await waitScreen(page, 'drive');
    // Tangentbordsbytet ska verkligen byta visning: prickarna och namnet i prickarnas rad följer med (UI-15).
    const seen = [];
    for (const _ of SWIPE_INSTR) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      seen.push(await page.evaluate(() => {
        const i = [...document.querySelectorAll('#d-dots i')].findIndex(el => el.classList.contains('on'));
        return { i, label: document.getElementById('d-dots').dataset.label };
      }));
    }
    // UI-23: svepet går bara runt Ring, Släppljus och Karta
    const order = SWIPE_INSTR.map((_, k) => SWIPE_INSTR[(SWIPE_INSTR.indexOf('ring') + 1 + k) % SWIPE_INSTR.length]);
    assert.deepEqual(seen.map(s => SWIPE_INSTR[s.i]), order, 'aktiv prick efter varje ArrowRight');
    assert.deepEqual(seen.map(s => s.label), order.map(v => VIEW_LABELS.instr[v]), 'visningens namn i prickarnas rad efter varje ArrowRight');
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

  it('tryckytor är minst 44 px och prickarna går åt båda håll (UI-38)', async () => {
    const { ctx, page, errors } = await newPage(browser, { w: 360, h: 780 });
    await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
    await waitScreen(page, 'drive');
    const box = await page.locator('#d-dots').boundingBox();
    assert.ok(box.height >= 44, `prickarna är ${box.height} px höga`);
    const active = () => page.evaluate(() => [...document.querySelectorAll('#d-dots i')].findIndex(el => el.classList.contains('on')));
    await page.click('#d-dots', { position: { x: 10, y: box.height / 2 } });
    await page.waitForTimeout(100);
    assert.equal(SWIPE_INSTR[await active()], SWIPE_INSTR[SWIPE_INSTR.length - 1], 'vänster halva: förra visningen');
    await page.click('#d-dots', { position: { x: box.width - 10, y: box.height / 2 } });
    await page.waitForTimeout(100);
    assert.equal(SWIPE_INSTR[await active()], 'ring', 'höger halva: nästa visning');
    const chip = await page.evaluate(() => {
      const el = document.createElement('button');
      el.className = 'obd-chip';
      document.body.append(el);
      const h = el.getBoundingClientRect().height;
      el.remove();
      return h;
    });
    assert.ok(chip >= 44, `OBD-chipet är ${chip} px högt`);
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.click('#open-settings');
    await waitScreen(page, 'settings');
    await page.click('#set-go-style');
    await waitScreen(page, 'settings-style');
    const range = await page.locator('#set-margin').boundingBox();
    assert.ok(range.height >= 44, `reglaget är ${range.height} px högt`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('prickarnas halvor är minst 44 px breda även liggande (UI-38)', async () => {
    const { ctx, page, errors } = await newPage(browser, { w: 844, h: 390 });
    await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
    await waitScreen(page, 'drive');
    const box = await page.locator('#d-dots').boundingBox();
    assert.ok(box.height >= 44, `prickarna är ${box.height} px höga`);
    assert.ok(box.width >= 88, `prickarna är ${box.width} px breda`);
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

  // UI-43: stor text (200 %): ✕ inom skärmen, skylten och blockets siffra klipps inte, inget sidledsöverflöde,
  // farten krockar inte med knapparna, Värden-etiketterna och kortets rubrik klipps inte, kartan behåller höjden
  for (const [w, h] of [[360, 780], [390, 844]]) {
    for (const instr of ['ring', 'block', 'karta', 'tidslinje', 'matare']) {
      for (const mode of ['approach', 'coasting']) {
        it(`körvyn vid 200 % text: ${instr} ${mode} (${w}x${h})`, async () => {
          const { ctx, page, errors } = await newPage(browser, { w, h });
          await page.goto(BASE + `?demo=drive&mode=${mode}&instr=${instr}`);
          await page.addStyleTag({ content: 'html{font-size:200%}' });
          await waitScreen(page, 'drive');
          await page.evaluate(() => window.dispatchEvent(new Event('resize')));
          await page.waitForTimeout(300);
          const box = await page.locator('#d-stop').boundingBox();
          assert.ok(rectInside(box, w, h), `#d-stop ${JSON.stringify(box)} inom ${w}x${h}`);
          const m = await page.evaluate(() => {
            const de = document.documentElement;
            const sign = document.querySelector('#drive .sign-limit:not([hidden])');
            const bnum = document.getElementById('d-bnum');
            const dest = document.getElementById('d-dest');
            return {
              page: [de.scrollWidth, de.clientWidth],
              sign: sign && sign.offsetParent ? [sign.scrollWidth, sign.clientWidth] : null,
              bnum: bnum && bnum.offsetParent && bnum.textContent ? [bnum.scrollWidth, bnum.clientWidth] : null,
              dest: dest ? [dest.offsetHeight, dest.offsetParent != null] : null,
              // siffran ('→ 50 km/h') ska ligga inne i kortet, inte bredvid rubriken utanför det
              bnumIn: bnum && bnum.offsetParent && bnum.textContent ? (() => {
                const r = bnum.getBoundingClientRect(), c = document.getElementById('d-instr').getBoundingClientRect();
                return r.left >= c.left - 1 && r.right <= c.right + 1 && r.bottom <= c.bottom + 1 && r.right <= innerWidth;
              })() : true,
              next: (() => { const t = document.getElementById('d-nextt'); return t && t.offsetParent && t.textContent ? [t.scrollWidth, t.clientWidth] : null; })(),
              speedHit: (() => {
                const a = document.querySelector('#drive .speed-now'), b = document.querySelector('#drive .drive-btns');
                if (!a || !b || !a.offsetParent || !b.offsetParent) return false;
                const r = a.getBoundingClientRect(), q = b.getBoundingClientRect();
                return r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom;
              })(),
              obdClip: [...document.querySelectorAll('#drive .obd-cell > span')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
              obdHit: (() => {
                const bs = [...document.querySelectorAll('#drive .obd-cell > b')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect());
                for (let i = 1; i < bs.length; i++) {
                  const r = bs[i - 1], q = bs[i];
                  if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) return true;
                }
                return false;
              })(),
              // den synliga kartan: canvasens höjd ovanför kartkortet
              mapH: (() => {
                const e = document.querySelector('#d-mapwrap .drive-map'), c = document.querySelector('#d-mapwrap .map-card');
                if (!e || !e.offsetParent) return null;
                const r = e.getBoundingClientRect();
                return Math.min(r.bottom, c && c.offsetParent ? c.getBoundingClientRect().top : r.bottom) - r.top;
              })(),
              foot: (() => { const f = document.querySelector('#drive .drive-foot'); if (!f || !f.offsetParent) return null; const r = f.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })(),
              headClip: [...document.querySelectorAll('#drive :is(.blk-head, .map-head, .tl-head)')].filter(e => e.offsetParent && e.textContent && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent),
            };
          });
          assert.ok(!m.speedHit, 'farten krockar inte med knapparna');
          assert.deepEqual(m.obdClip, [], 'Värden-etiketterna klipps inte');
          assert.ok(!m.obdHit, 'Värden-rutornas värden överlappar inte');
          if (instr === 'karta' && m.mapH != null) assert.ok(m.mapH >= 100, `synliga kartan är ${m.mapH} px hög`);
          if (m.foot) assert.ok(rectInside(m.foot, w, h), `foten ${JSON.stringify(m.foot)} inom ${w}x${h}`);
          assert.deepEqual(m.headClip, [], 'kortets rubrik klipps inte');
          assert.ok(m.page[0] <= m.page[1], `inget sidledsöverflöde ${m.page}`);
          if (m.sign) assert.ok(m.sign[0] <= m.sign[1], `gränsskylten klipps inte ${m.sign}`);
          if (m.bnum) assert.ok(m.bnum[0] <= m.bnum[1] + 1, `blockets siffra ryms ${m.bnum}`);
          assert.ok(m.bnumIn, 'blockets siffra ligger inne i kortet');
          if (m.next) assert.ok(m.next[0] <= m.next[1] + 1, `nästa mål delas inte mitt i ordet ${m.next}`);
          if (m.dest && m.dest[1]) assert.ok(m.dest[0] > 0, 'resmålet syns i foten');
          assert.deepEqual(errors, []);
          await ctx.close();
        });
      }
    }
  }

  // UI-43: stående vid 150 % text: vyn skrollar inte och foten med resmålet syns
  for (const [w, h] of [[360, 780], [390, 844]]) {
    it(`körvyn vid 150 % text: foten syns (${w}x${h})`, async () => {
      const { ctx, page, errors } = await newPage(browser, { w, h });
      for (const instr of ['ring', 'block', 'karta', 'tidslinje', 'matare']) {
        await page.goto(BASE + `?demo=drive&mode=approach&instr=${instr}`);
        await page.addStyleTag({ content: 'html{font-size:150%}' });
        await waitScreen(page, 'drive');
        await page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await page.waitForTimeout(250);
        const foot = await page.locator('#drive .drive-foot').boundingBox();
        assert.ok(foot && rectInside(foot, w, h), `${instr}: foten ${JSON.stringify(foot)} inom ${w}x${h}`);
      }
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  // UI-43: liggande telefon vid 150 och 200 % text: foten och ✕ syns
  for (const pct of [150, 200]) {
    for (const instr of ['ring', 'block', 'karta', 'tidslinje', 'matare']) {
      it(`liggande 844x390 vid ${pct} % text: foten syns (${instr}, approach)`, async () => {
        const [w, h] = [844, 390];
        const { ctx, page, errors } = await newPage(browser, { w, h });
        await page.goto(BASE + `?demo=drive&mode=approach&instr=${instr}`);
        await page.addStyleTag({ content: `html{font-size:${pct}%}` });
        await waitScreen(page, 'drive');
        await page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await page.waitForTimeout(300);
        const foot = await page.locator('#drive .drive-foot').boundingBox();
        assert.ok(foot && rectInside(foot, w, h), `foten ${JSON.stringify(foot)} inom ${w}x${h}`);
        const stop = await page.locator('#d-stop').boundingBox();
        assert.ok(rectInside(stop, w, h), `#d-stop ${JSON.stringify(stop)} inom ${w}x${h}`);
        assert.deepEqual(errors, []);
        await ctx.close();
      });
    }
  }

  // UI-15: toasten i körvyn ligger i statusraden under farten och täcker varken instruktionen eller prickarna
  for (const [w, h] of [[780, 360], [360, 780]]) {
    it(`toasten i körvyn täcker inte instruktionen eller prickarna (${w}x${h})`, async () => {
      const { ctx, page, errors } = await newPage(browser, { w, h });
      await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
      await waitScreen(page, 'drive');
      await page.evaluate(() => window.__bromsfri.toast('Vägdata gick inte att hämta (nätverksfel). Försöker igen.', true));
      await page.waitForFunction(() => !document.getElementById('toast').hidden);
      await page.waitForTimeout(100);
      const box = s => page.locator(s).boundingBox();
      const t = await box('#toast');
      const hit = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      assert.ok(rectInside(t, w, h), `#toast ${JSON.stringify(t)} inom ${w}x${h}`);
      for (const s of ['#d-dots', '#d-instr', '#drive .speed-now', '#d-stop']) {
        const b = await box(s);
        assert.ok(!hit(t, b), `#toast ${JSON.stringify(t)} täcker ${s} ${JSON.stringify(b)}`);
      }
      // 16 px-golvet i körvyn (UI-09) gäller också toasten och dess knappar
      const sizes = await page.$$eval('#toast, #toast *', els => els.filter(e => e.textContent.trim())
        .map(e => parseFloat(getComputedStyle(e).fontSize)));
      assert.ok(sizes.every(f => f >= 16), `textstorlekar i toasten ${sizes}`);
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
  it('pennläget: rader, brytare, × med Ångra, karusellval och Värden-ramens rubrik', async () => {
    const { ctx, page, errors } = await newPage(browser, { w: 360, h: 780 });
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.click('#open-settings');
    await waitScreen(page, 'settings');
    await page.click('#set-view');
    await page.click('#cu-preview');
    await waitScreen(page, 'drive');
    await page.waitForFunction(() => document.getElementById('drive').classList.contains('editing'));
    const rows = () => page.$$eval('#d-edchips .ed-row', rs => rs.map(r => r.textContent.trim()));
    assert.equal((await rows()).length, 7);

    // Brytaren för Höjdprofil visar och döljer delen direkt
    const hojd = () => page.evaluate(() => !document.getElementById('d-gradewrap').hidden);
    const was = await hojd();
    await page.click('#d-edchips [data-toggle=hojd]');
    await page.waitForFunction(w => !document.getElementById('d-gradewrap').hidden !== w, was);
    assert.ok(await page.evaluate(() => document.getElementById('drive').classList.contains('editing')));

    // × tar bort Nästa mål, Ångra lägger tillbaka det
    const nasta = async () => (await rows()).find(r => r.startsWith('Nästa'));
    const before = await nasta();
    await page.click('#drive .ed-tools [data-remove=nasta]');
    await page.waitForFunction(() => !document.getElementById('toast').hidden);
    assert.notEqual(await nasta(), before);
    await page.click('#toast .toast-act');
    await page.waitForFunction(b => [...document.querySelectorAll('#d-edchips .ed-row')]
      .some(r => r.textContent.trim() === b), before);

    // Karusellen: välj Karta, raden Liten karta följer med
    await page.click('#drive .ed-tools [data-part=instr]');
    await page.click('#d-edfields .ed-card[data-opt=karta]');
    await page.waitForFunction(() => [...document.querySelectorAll('#d-edchips .ed-row')]
      .some(r => r.textContent.includes('Ingår i kartan')));

    // Värden-ramen har sin rubrikrad med ⇄ och × på 44×44
    const tools = await page.evaluate(() => {
      const t = document.querySelector('#d-obdrow .ed-tools');
      return t && { text: t.textContent, btns: [...t.querySelectorAll('button')].map(b => {
        const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)];
      }) };
    });
    assert.ok(tools && tools.text.includes('Värden'), JSON.stringify(tools));
    assert.ok(tools.btns.length >= 2 && tools.btns.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(tools));

    // Texten i pennläget håller golvet på 16 px
    const small = await page.$$eval('#d-edfields .ed-card small, #drive .ed-name',
      els => els.map(e => parseFloat(getComputedStyle(e).fontSize)));
    assert.ok(small.length && small.every(f => f >= 16), String(small));
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('UI-31: Värden i förhandsvisningen utan dosa, med en OBD-ruta och med sparad dosa', async () => {
    const { ctx, page, errors } = await newPage(browser, { w: 360, h: 780 });
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.click('#open-settings');
    await waitScreen(page, 'settings');
    await page.click('#set-view');
    await page.click('#cu-preview');
    await waitScreen(page, 'drive');
    await page.waitForFunction(() => document.getElementById('drive').classList.contains('editing'));
    const state = () => page.evaluate(() => {
      const row = document.getElementById('d-obdrow');
      return {
        cells: [...row.querySelectorAll('.obd-cell:not(.ed-plus)')].map(c => ({
          label: c.querySelector('span').textContent.trim(), value: c.querySelector('b').textContent.trim(),
          dim: c.classList.contains('needs-obd') })),
        need: !document.getElementById('d-obdneed').hidden,
        line: document.getElementById('d-obdline').textContent.trim(),
      };
    });
    // Utan dosa: rutor med fält som fungerar utan dosa, inga påhittade OBD-värden
    let st = await state();
    assert.deepEqual(st.cells.map(c => c.label), ['Snitt', 'Tid', 'Lutn.']);
    assert.ok(st.cells.every(c => !c.dim && c.value !== '–'), JSON.stringify(st));
    assert.equal(st.need, false);
    assert.equal(st.line, '');

    // Lägg till Gas: rutan dämpas, visar – och raden säger 'kräver OBD-dosa'; panelen säger detsamma
    await page.click('#d-obdrow [data-slot=add]');
    await page.waitForFunction(() => !document.getElementById('d-edsheet').hidden);
    assert.match(await page.textContent('#d-edfields [data-field=gas]'), /kräver OBD-dosa/);
    await page.click('#d-edfields [data-field=gas]');
    await page.waitForFunction(() => !document.getElementById('d-obdneed').hidden);
    st = await state();
    assert.deepEqual(st.cells.map(c => c.label), ['Snitt', 'Tid', 'Lutn.', 'Gas']);
    assert.deepEqual(st.cells.map(c => c.dim), [false, false, false, true]);
    assert.equal(st.cells[3].value, '–');
    assert.ok((await page.$$eval('#d-edchips .ed-row', rs => rs.map(r => r.textContent)))
      .some(t => t.includes('kräver OBD-dosa')));
    // Raderna får inte klippa etiketterna med fyra rutor
    const clipped = await page.$$eval('#d-obdrow .obd-cell > span', els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent));
    assert.deepEqual(clipped, []);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('UI-31: med sparad dosa visar förhandsvisningen OBD-värdena som förut', async () => {
    const { ctx, page, errors } = await newPage(browser, { w: 390, h: 844 });
    await page.addInitScript(() => localStorage.setItem('bromsfri.obd', JSON.stringify({ name: 'Vgate iCar', auto: true })));
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.click('#open-settings');
    await waitScreen(page, 'settings');
    await page.click('#set-view');
    await page.click('#cu-preview');
    await waitScreen(page, 'drive');
    await page.waitForFunction(() => !document.getElementById('d-obdrow').hidden);
    const st = await page.evaluate(() => ({
      need: !document.getElementById('d-obdneed').hidden,
      dim: document.querySelectorAll('#d-obdrow .needs-obd').length,
      line: document.getElementById('d-obdline').textContent,
    }));
    assert.equal(st.need, false);
    assert.equal(st.dim, 0);
    assert.match(st.line, /gas .*rpm/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('B-05: Vad kostar farten? fylls i, följer vald fart och visar inga bilsiffror för lastbil', async () => {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.click('#open-settings');
    await waitScreen(page, 'settings');
    await page.click('#set-go-vehicle');
    await waitScreen(page, 'settings-vehicle');
    const rows = () => page.$$eval('#set-speedcost li', ls => ls.map(l => l.textContent));
    let r = await rows();
    assert.equal(r.length, 2);
    assert.ok(r.every(t => t.includes('110 → ')), JSON.stringify(r));
    await page.click('#set-speedcost-kmh [aria-checked]:has-text("90 km/h")');
    r = await rows();
    assert.ok(r.every(t => t.startsWith('90 → ')), JSON.stringify(r));
    await page.click('#set-vehicle [data-v=lastbil]');
    await page.waitForFunction(() => !document.getElementById('set-truck').hidden);
    const st = await page.evaluate(() => ({
      rows: document.querySelectorAll('#set-speedcost li').length,
      pills: !document.getElementById('set-speedcost-kmh').hidden,
      src: document.getElementById('set-speedcost-src').textContent,
    }));
    assert.equal(st.rows, 0);
    assert.equal(st.pills, false);
    assert.doesNotMatch(st.src, /bensinbil/);
    assert.match(st.src, /lastbilen/);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('Det här sades: sparad körning visar repliker med m:ss, körvyns rad dold i demo (B-03)', async () => {
    const { ctx, page, errors } = await newPage(browser);
    await page.goto(BASE);
    await waitScreen(page, 'home');
    await page.evaluate(async () => {
      const { DriveLog, makeLogStore } = await import('/js/logbook.js');
      const store = makeLogStore(localStorage);
      for (const id of store.list().map(e => e.id)) store.remove(id);
      const log = new DriveLog({ kind: 'drive', dest: { name: 'Hamnen' } }, Date.now() - 3600e3);
      log.event(1000, 'say', { text: 'Kör försiktigt. Bromsen används alltid vid behov.' });
      log.event(1075, 'say', { text: 'Släpp gasen' });
      store.save(log);
    });
    await page.reload();
    await waitScreen(page, 'home');
    await page.click('#trips .pick >> nth=0');
    await waitScreen(page, 'summary');
    assert.equal(await page.isVisible('#sum-said'), true);
    const said = await page.$$eval('#sum-said-list li', els => els.map(e => e.querySelector('.said-at').textContent));
    assert.deepEqual(said, ['0:00', '1:15']);
    await page.goto(BASE + '?demo=drive&mode=approach&instr=ring');
    await waitScreen(page, 'drive');
    assert.equal(await page.isVisible('#d-said'), false);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  it('Mina körningar: Hem → körning → radera två gånger → tillbaka till Hem (UI-36)', async () => {
    const { ctx, page, errors } = await newPage(browser);
    const seed = kinds => page.evaluate(async kinds => {
      const { DriveLog, makeLogStore } = await import('/js/logbook.js');
      const store = makeLogStore(localStorage);
      for (const id of store.list().map(e => e.id)) store.remove(id);
      kinds.forEach(([kind, name], i) => store.save(new DriveLog({ kind, dest: name ? { name } : undefined }, Date.now() - (i + 1) * 3600e3)));
    }, kinds);
    const rows = () => page.$$eval('#trips .pick', els => els.map(e => e.firstChild.textContent));
    await page.goto(BASE);
    await waitScreen(page, 'home');
    // Bara ett rullprov: ingen rubrik och ingen lös "Alla körningar"-rad
    await seed([['calibration']]);
    await page.reload();
    await waitScreen(page, 'home');
    assert.equal(await page.isVisible('#trips-title'), false);
    assert.deepEqual(await rows(), []);
    await seed([['drive', 'Hamnen'], ['drive', 'Torget'], ['calibration']]);
    await page.reload();
    await waitScreen(page, 'home');
    await page.waitForFunction(() => document.querySelectorAll('#trips .pick').length === 3);
    assert.deepEqual(await rows(), ['Hamnen', 'Torget', 'Alla körningar']);
    await page.click('#trips .pick >> nth=0');
    await waitScreen(page, 'summary');
    const vis = id => page.isVisible('#' + id);
    assert.equal(await vis('sum-dev'), true);
    assert.equal(await vis('sum-delete'), true);
    assert.equal(await vis('sum-share-never'), false);
    await page.click('#sum-delete');
    await page.click('#sum-delete');
    await waitScreen(page, 'home');
    assert.deepEqual(await rows(), ['Torget', 'Alla körningar']);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  it('UI-44: ⋯ → Ta bort ger Borttagen · Ångra ovanför Hems knappar, Ångra lägger tillbaka; stjärnan på Senaste flyttar fokus', async () => {
    const { ctx, page, errors } = await newPage(browser);
    await ctx.addInitScript(() => {
      if (localStorage.getItem('bromsfri.favorites')) return;
      localStorage.setItem('bromsfri.favorites', JSON.stringify([
        { name: 'Storgatan 1, Östersund', lat: 63.17, lon: 14.64, label: 'Hem' },
        { name: 'Drottninggatan 12, Stockholm', lat: 59.33, lon: 18.06 },
      ]));
      localStorage.setItem('bromsfri.recents', JSON.stringify([{ name: 'Torget, Brunflo', lat: 63.07, lon: 14.82 }]));
    });
    await page.goto(BASE);
    await waitScreen(page, 'home');
    const favs = () => page.$$eval('#favorites .pick', els => els.map(e => e.firstChild.textContent));
    assert.deepEqual(await favs(), ['Hem', 'Drottninggatan 12']);
    await page.click('#favorites li:first-child .more');
    await page.waitForFunction(() => document.getElementById('place-sheet').open);
    await page.click('#ps-del');
    await page.waitForFunction(() => !document.getElementById('toast').hidden);
    assert.match(await page.textContent('#toast'), /Borttagen/);
    const [t, a] = await page.evaluate(() => [document.getElementById('toast'), document.querySelector('#home > .actions')]
      .map(e => e.getBoundingClientRect().toJSON()));
    assert.ok(t.bottom <= a.top + 0.5, `toasten ${JSON.stringify(t)} ska ligga ovanför Hems knappar ${JSON.stringify(a)}`);
    assert.deepEqual(await favs(), ['Drottninggatan 12']);
    await page.click('#toast .toast-act');
    assert.deepEqual(await favs(), ['Hem', 'Drottninggatan 12']);
    await page.click('#recents li .star');
    assert.deepEqual(await favs(), ['Hem', 'Drottninggatan 12', 'Torget']);
    assert.equal(await page.evaluate(() => document.activeElement?.closest('#favorites') ? 'fav' : document.activeElement?.tagName), 'fav');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
