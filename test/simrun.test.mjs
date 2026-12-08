import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planFromData, SimRun, envelopeRelease } from '../js/simrun.js';

const dir = new URL('../data/rutter/ostersund/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir)));

test('rutterna kring Östersund har gränser, mål och höjd', () => {
  assert.ok(index.length >= 6);
  for (const r of index) {
    const plan = planFromData(JSON.parse(readFileSync(new URL(`${r.id}.json`, dir))));
    assert.ok(plan.route.hasEle, `${r.id}: höjd`);
    assert.ok(plan.limits.coverage > 0.7, `${r.id}: gräns på ${plan.limits.coverage}`);
    assert.ok(plan.targets.length >= 3, `${r.id}: mål`);
  }
});

test('simulerade körningar kommer fram med båda sätten', () => {
  for (const id of ['stortorget-sjukhuset', 'odenskog-torvalla']) {
    const plan = planFromData(JSON.parse(readFileSync(new URL(`${id}.json`, dir))));
    for (const strategy of ['signal', 'kurva']) {
      const s = new SimRun(plan, { strategy, seed: 3 }).run();
      assert.ok(s.arrived, `${id} ${strategy}`);
      assert.ok(s.signals > 0, `${id} ${strategy}: signaler`);
      assert.ok(s.timeS < 900, `${id} ${strategy}: ${s.timeS} s`);
    }
  }
});

test('kurvsättet släpper bara där kurvan sjunker och farten nått den', () => {
  const plan = planFromData(JSON.parse(readFileSync(new URL('stortorget-brunflo.json', dir))));
  const env = plan.envelope;
  // På taket: ingen signal
  const atCap = i => env.V[i] >= env.cap[i] - 1e-9;
  const flat = env.V.findIndex((v, i) => i > 20 && i + 40 < env.n && atCap(i) && atCap(i + 20) && atCap(i + 40));
  assert.ok(flat > 0, 'en sträcka på taket');
  assert.equal(envelopeRelease(plan, flat * env.step, env.V[flat] - 0.5), null);
  // Där kurvan sjunker och farten ligger på den: signal mot kurvans lägsta punkt
  const dip = env.V.findIndex((v, i) => i > 5 && v < env.cap[i] - 3 && env.V[i + 1] < v);
  const tg = envelopeRelease(plan, dip * env.step, env.V[dip] + 0.2, 0);
  assert.ok(tg && tg.s > dip * env.step, 'mål framför bilen');
  assert.ok(tg.v <= env.V[dip] + 1e-6);
});
