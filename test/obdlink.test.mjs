import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ObdLink, OBD, withTimeout } from '../js/obd.js';

// Kortare tider i testerna
const saved = { ...OBD };
function fast() {
  Object.assign(OBD, { gattTimeout: 60, setupTimeout: 30, initTimeout: 3000, staleMs: 300, deadMs: 300, retryMaxMs: 40, cmdTimeout: 100, searchTimeout: 200 });
}
function restore() { Object.assign(OBD, saved); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(cond, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('väntade för länge'); await sleep(5); }
}

/** En ELM327-dosa i minnet. car.on = false: bilen svarar inte (tändningen av). */
function fakeElm(car) {
  let handler = () => {};
  const reply = cmd => {
    if (cmd.startsWith('AT')) return cmd === 'ATI' ? 'ELM327 v1.5' : cmd === 'ATDPN' ? 'A6' : 'OK';
    if (!car.on) return 'NO DATA';
    return { '0100': '4100BE1FA813', '0120': '412000000001', '0140': '414000800000', '010D': '410D3C', '010C': '410C1AF8', '0149': '414926', '0103': '41030200', '0110': '411001F4' }[cmd] ?? 'NO DATA';
  };
  return {
    closed: false,
    async write(text) {
      if (this.closed) throw new Error('frånkopplad');
      const cmd = text.trim();
      if (car.mute) return; // dosan tar emot men svarar aldrig
      setTimeout(() => handler(reply(cmd) + '\r\r>'), 1);
    },
    onText(cb) { handler = cb; },
    close() { this.closed = true; },
  };
}

function fakeDevice() {
  const ls = new Set();
  return { id: 'dosa', name: 'OBDII', addEventListener: (_, f) => ls.add(f), removeEventListener: (_, f) => ls.delete(f), fire() { for (const f of ls) f(); } };
}

function link(transport) {
  const states = [];
  const samples = [];
  const l = new ObdLink({ transport, onState: s => states.push(s), onSample: s => samples.push(s), watchMs: 20 });
  return { l, states, samples };
}

test('withTimeout avbryter det som hänger', async () => {
  let aborted = false;
  await assert.rejects(withTimeout(new Promise(() => {}), 20, 'hängde', () => { aborted = true; }), /hängde/);
  assert.ok(aborted);
  assert.equal(await withTimeout(Promise.resolve(5), 20, 'x'), 5);
});

test('Bluetooth som hänger ger nytt försök, och dosan ansluts när den svarar', async () => {
  fast();
  try {
    const car = { on: true };
    let calls = 0;
    // Första anslutningen hänger för alltid, sedan går det
    const { l, states, samples } = link(async () => (++calls === 1 ? new Promise(() => {}) : fakeElm(car)));
    l.connect(fakeDevice()).catch(() => {});
    await until(() => l.state === 'connected');
    assert.equal(calls, 2);
    assert.ok(states.includes('lost'));
    await until(() => samples.length >= 3);
    assert.equal(samples[0].kmh, 60);
    l.disconnect();
    assert.equal(l.state, 'off');
  } finally { restore(); }
});

test('bara ett försök i taget, även om anslut trycks flera gånger', async () => {
  fast();
  try {
    let calls = 0;
    const car = { on: true };
    const { l } = link(async () => { calls++; await sleep(20); return fakeElm(car); });
    const dev = fakeDevice();
    await Promise.all([l.connect(dev), l.connect(dev), l.connect(dev)]);
    assert.equal(calls, 1);
    assert.equal(l.state, 'connected');
    l.wake();
    assert.equal(calls, 1, 'ansluten: wake gör inget nytt försök');
    l.disconnect();
  } finally { restore(); }
});

test('tändningen av: bara tomma svar ger ny anslutning, och den kommer tillbaka när bilen startar', async () => {
  fast();
  try {
    const car = { on: true };
    let calls = 0;
    const { l, states } = link(async () => { calls++; return fakeElm(car); });
    await l.connect(fakeDevice());
    car.on = false;
    await until(() => states.includes('lost'));
    assert.match(l.error, /tändningen/i);
    await sleep(100);
    assert.notEqual(l.state, 'connected', 'ansluter inte så länge bilen är av');
    car.on = true;
    await until(() => l.state === 'connected');
    assert.ok(calls >= 3, `försök ${calls}`);
    l.disconnect();
  } finally { restore(); }
});

test('dosan som slutar svara helt, eller tappar Bluetooth, ansluts igen', async () => {
  fast();
  try {
    const car = { on: true };
    const dev = fakeDevice();
    const { l, states } = link(async () => fakeElm(car));
    await l.connect(dev);
    car.mute = true;
    await until(() => states.includes('lost'));
    car.mute = false;
    await until(() => l.state === 'connected');
    const n = states.filter(s => s === 'lost').length;
    dev.fire();                                   // Bluetooth bröts
    await until(() => states.filter(s => s === 'lost').length > n);
    await until(() => l.state === 'connected');
    l.disconnect();
    dev.fire();                                   // efter frånkoppling: inga nya försök
    await sleep(80);
    assert.equal(l.state, 'off');
  } finally { restore(); }
});
