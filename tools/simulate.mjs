#!/usr/bin/env node
// Simulerar körningar på de sparade rutterna (data/rutter/ostersund) och
// jämför dagens släpp-signaler med bromsfria kurvan.
//
//   npm run simulate                       alla rutter, 10 körningar per sätt
//   npm run simulate -- --route stortorget-brunflo --seeds 20
//   npm run simulate -- --json             resultatet som JSON
import { readFileSync } from 'node:fs';
import { planFromData, SimRun } from '../js/simrun.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const dir = new URL('../data/rutter/ostersund/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir)));
const only = opt('route', null);
const seeds = Number(opt('seeds', 10));
const json = args.includes('--json');
const strategies = ['signal', 'kurva'];

const mean = (xs, k) => xs.reduce((a, x) => a + x[k], 0) / xs.length;
const results = [];
for (const r of index) {
  if (only && r.id !== only) continue;
  const data = JSON.parse(readFileSync(new URL(`${r.id}.json`, dir)));
  const plan = planFromData(data);
  const row = { id: r.id, name: r.name, km: +(plan.route.length / 1000).toFixed(1) };
  for (const st of strategies) {
    const runs = [];
    for (let seed = 1; seed <= seeds; seed++) runs.push(new SimRun(plan, { strategy: st, seed }).run());
    row[st] = {
      arrived: runs.filter(x => x.arrived).length,
      timeS: Math.round(mean(runs, 'timeS')),
      avgKmh: +mean(runs, 'avgKmh').toFixed(1),
      signals: +mean(runs, 'signals').toFixed(1),
      brakes: +mean(runs, 'brakes').toFixed(1),
      brakeKJperT: Math.round(mean(runs, 'brakeKJperT')),
      overEnvelopePct: +mean(runs, 'overEnvelopePct').toFixed(1),
      rollPct: +mean(runs, 'rollPct').toFixed(1),
    };
  }
  results.push(row);
}

if (json) {
  console.log(JSON.stringify({ seeds, results }, null, 1));
} else {
  const pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n);
  console.log(`Medel av ${seeds} körningar per rutt och sätt. Förare: RealCar (följer ca 85 % av signalerna, grönt vid trafikljusen).`);
  console.log(`Bromsenergi = rörelseenergi bromsarna tar, kJ per ton bil. Över kurvan = andel av sträckan över bromsfria kurvan.\n`);
  console.log(pad('Rutt', 34) + pad('Sätt', 8) + lpad('km', 6) + lpad('tid', 8) + lpad('km/h', 7) + lpad('signaler', 10) + lpad('broms', 7) + lpad('kJ/t', 7) + lpad('rullar', 8) + lpad('över', 7));
  for (const r of results) {
    for (const st of strategies) {
      const x = r[st];
      const t = `${Math.floor(x.timeS / 60)}:${String(x.timeS % 60).padStart(2, '0')}`;
      console.log(pad(st === 'signal' ? r.name : '', 34) + pad(st, 8) + lpad(st === 'signal' ? r.km : '', 6) + lpad(t, 8) + lpad(x.avgKmh, 7)
        + lpad(x.signals, 10) + lpad(x.brakes, 7) + lpad(x.brakeKJperT, 7) + lpad(`${x.rollPct} %`, 8) + lpad(`${x.overEnvelopePct} %`, 7)
        + (x.arrived < seeds ? `  (${x.arrived}/${seeds} framme)` : ''));
    }
  }
}
