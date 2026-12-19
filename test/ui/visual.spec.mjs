// Visuell jämförelse av körvyn (ring, fem lägen) mot test/ui/baseline/: npm run test:ui.
// UPDATE_BASELINE=1 skriver om baslinjen. Avvikelser hamnar i test/ui/out/.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadPw, startServer, newPage, ROOT } from './helpers.mjs';
import { pixelDiff, MAX_RATIO, MAX_BLOCK_RATIO } from './pixeldiff.mjs';
import { DEMO_MODES } from '../../js/demohook.js';

const PORT = Number(process.env.PORT || 8765);
const BASE = `http://localhost:${PORT}/`;
const BASELINE = ROOT + 'test/ui/baseline/';
const OUT = ROOT + 'test/ui/out/';
const UPDATE = process.env.UPDATE_BASELINE === '1';
const SIZES = [[390, 844], [844, 390]];
const THEMES = ['light', 'dark'];
let server, browser;

const STILL = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';

/** Jämför två PNG i webbläsaren (canvas). Returnerar {ratio, sizeMismatch, diff (dataURL eller null)}. */
async function compare(page, expected, actual) {
  return page.evaluate(async ({ a, b, src }) => {
    const load = d => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + d; });
    const [A, B] = await Promise.all([load(a), load(b)]);
    const pixels = img => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, c.width, c.height);
    };
    const pa = pixels(A), pb = pixels(B);
    if (pa.width !== pb.width || pa.height !== pb.height) return { ratio: 1, sizeMismatch: true, diff: null, worst: null };
    const f = (0, eval)('(' + src + ')');
    const res = f(pa.data, pb.data, pa.width, pa.height);
    let diff = null;
    if (res.count > 0) {
      const c = document.createElement('canvas');
      c.width = pa.width; c.height = pa.height;
      c.getContext('2d').putImageData(new ImageData(res.mask, pa.width, pa.height), 0, 0);
      diff = c.toDataURL('image/png');
    }
    return { ratio: res.ratio, sizeMismatch: res.sizeMismatch, diff, worst: res.worst };
  }, { a: expected.toString('base64'), b: actual.toString('base64'), src: pixelDiff.toString() });
}

describe('Visuell jämförelse av körvyn', () => {
  before(async () => {
    server = await startServer(PORT);
    const { chromium } = await loadPw();
    browser = await chromium.launch();
  });
  after(async () => {
    await browser?.close();
    server?.kill();
  });

  for (const [w, h] of SIZES) {
    for (const theme of THEMES) {
      for (const mode of DEMO_MODES) {
        const name = `${w}x${h}-${theme}-${mode}`;
        it(name, async t => {
          const { ctx, page, errors } = await newPage(browser, { w, h, theme });
          await page.goto(`${BASE}?demo=drive&instr=ring&mode=${mode}&theme=${theme}`);
          await page.waitForFunction(() => document.querySelector('section.screen:not([hidden])')?.id === 'drive', null, { timeout: 10000 });
          await page.addStyleTag({ content: STILL });
          await page.evaluate(() => document.fonts.ready);
          await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
          await page.waitForTimeout(300);
          const actual = await page.screenshot();
          // Sidfelen före jämförelsen: init-skriptet når inte sessionStorage på about:blank.
          const appErrors = [...errors];
          const file = BASELINE + name + '.png';
          try {
            if (UPDATE) {
              mkdirSync(BASELINE, { recursive: true });
              writeFileSync(file, actual);
            } else if (!existsSync(file)) {
              mkdirSync(OUT, { recursive: true });
              writeFileSync(OUT + name + '.actual.png', actual);
              t.skip('baslinje saknas');
            } else {
              const expected = readFileSync(file);
              await page.goto('about:blank');
              const res = await compare(page, expected, actual);
              const blockBad = res.worst && res.worst.ratio > MAX_BLOCK_RATIO;
              if (res.sizeMismatch || res.ratio > MAX_RATIO || blockBad) {
                mkdirSync(OUT, { recursive: true });
                writeFileSync(OUT + name + '.actual.png', actual);
                writeFileSync(OUT + name + '.expected.png', expected);
                if (res.diff) writeFileSync(OUT + name + '.diff.png', Buffer.from(res.diff.split(',')[1], 'base64'));
                const pct = (r, d) => (r * 100).toFixed(d).replace('.', ',') + ' %';
                const wr = res.worst;
                assert.fail(res.sizeMismatch
                  ? `${name}: bilden har en annan storlek än baslinjen`
                  : res.ratio > MAX_RATIO
                    ? `${name}: ${pct(res.ratio, 2)} av pixlarna skiljer (högst ${pct(MAX_RATIO, 1)})`
                    : `${name}: ${pct(wr.ratio, 1)} av pixlarna skiljer i rutan x ${wr.x}–${wr.x + wr.w}, y ${wr.y}–${wr.y + wr.h} (${wr.count} px, högst ${pct(MAX_BLOCK_RATIO, 0)} per ruta)`);
              }
            }
            assert.deepEqual(appErrors, []);
          } finally {
            await ctx.close();
          }
        });
      }
    }
  }
});
