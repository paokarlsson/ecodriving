import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FuelModel } from '../js/fuelmodel.js';
import { SPEED_COST, l100, speedCost, speedCostText, speedCostSource, speedCostShown } from '../js/speedcost.js';

const fm = () => new FuelModel(null, { A: 0.2, C: 0.00025 });

test('B-05: l/100 km på plan väg växer med farten', () => {
  const m = fm();
  const a = l100(m, 100), b = l100(m, 110), c = l100(m, 120);
  for (const x of [a, b]) assert.ok(x > 5 && x < 10, `l/100 km: ${x}`);
  assert.ok(c > b && b > a, `${a} ${b} ${c}`);
});

test('B-05: 10 km/h långsammare sparar, 10 km/h fortare kostar', () => {
  const r = speedCost(fm(), 110);
  assert.equal(r.learned, false);
  assert.equal(r.lower.kmh, 100);
  assert.equal(r.higher.kmh, 120);
  assert.ok(r.lower.dL100 < 0);
  assert.ok(r.higher.dL100 > 0);
  assert.ok(Math.abs(r.lower.kr100 - r.lower.dL100 * SPEED_COST.priceKrL) < 1e-9);
  assert.ok(Math.abs(r.higher.kr100 - r.higher.dL100 * 18) < 1e-9);
  assert.ok(Math.abs(r.lower.min100 - 5.45) < 0.01, `${r.lower.min100}`);
  assert.ok(Math.abs(r.higher.min100 + 4.55) < 0.01, `${r.higher.min100}`);
});

test('B-05: lastbilens högsta fart tar bort raden för högre fart', () => {
  assert.equal(speedCost(fm(), 90, { maxKmh: 90 }).higher, null);
  assert.equal(speedCost(fm(), 90, { maxKmh: 80 }).higher, null);
  assert.ok(speedCost(fm(), 90, { maxKmh: 90 }).lower);
});

test('B-05: texten med decimalkomma och utan tydlig skillnad', () => {
  const lines = speedCostText(speedCost(fm(), 110));
  assert.equal(lines.length, 2);
  for (const s of ['sparar', 'l/100 km', 'kr']) assert.ok(lines[0].includes(s), lines[0]);
  assert.match(lines[0], /\d,\d/);
  assert.ok(lines[1].includes('kostar'), lines[1]);
  const flat = { holdLh: k => k * 0.07, level: () => ({ learned: true }) };
  const fl = speedCostText(speedCost(flat, 110));
  assert.equal(fl.length, 2);
  for (const l of fl) assert.ok(l.includes('ingen tydlig skillnad'), l);
});

test('B-05: källan', () => {
  assert.ok(speedCostSource(true).includes('OBD-dosan'));
  assert.ok(speedCostSource(false).includes('Typvärden'));
  for (const b of [true, false]) assert.ok(speedCostSource(b).includes('18 kr/l'));
});

test('B-05: lastbil och övriga utan inlärda värden får inga bilsiffror', () => {
  const truck = new FuelModel(null, { A: 0.1, C: 0.00012 });
  const r = speedCost(truck, 80, { maxKmh: 80 });
  assert.equal(r.learned, false);
  assert.equal(speedCostShown(r.learned, 'bil'), true);
  for (const kind of ['lastbil', 'ovriga']) {
    assert.equal(speedCostShown(r.learned, kind), false);
    const src = speedCostSource(r.learned, kind);
    assert.ok(!src.includes('bensinbil'), src);
    assert.ok(src.includes('OBD-dosan'), src);
    assert.ok(speedCostShown(true, kind));
    assert.doesNotMatch(speedCostSource(true, kind), /om bilen/);
  }
  assert.ok(speedCostSource(true, 'lastbil').includes('lastbilen'));
});
