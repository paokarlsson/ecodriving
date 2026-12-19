import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  responseLines, responseError, pidBytes, supportedFrom, decodePid, PedalTracker,
  fuelRate, ElmSession, ObdPoller, engineBraking, decodeOther, pidName, CruiseDetector,
  shouldAutoConnect, retryDelay, ObdLink,
} from '../js/obd.js';
import { DriveEngine } from '../js/drive.js';
import { buildRoute } from '../js/route.js';
import { demoData } from '../js/demo.js';
import { DEFAULT_MODEL } from '../js/physics.js';
import { CoastLearner } from '../js/coastlearn.js';

test('svarsrader utan eko, prompt och statusrader', () => {
  assert.deepEqual(responseLines('SEARCHING...\r41 0D 3C\r\r>'), ['410D3C']);
  assert.deepEqual(responseLines('NO DATA\r\r>'), ['NO DATA']);
  assert.equal(responseError(['NO DATA']), 'NO DATA');
  assert.equal(responseError(['UNABLE TO CONNECT']), 'UNABLE TO CONNECT');
  assert.equal(responseError(['410D3C']), null);
});

test('mätvärden avkodas', () => {
  assert.equal(decodePid(0x0d, pidBytes(['410D3C'], 0x0d)), 60);
  assert.equal(decodePid(0x0c, pidBytes(['410C1AF8'], 0x0c)), 1726);
  assert.equal(Math.round(decodePid(0x49, pidBytes(['414926'], 0x49))), 15);
  assert.equal(decodePid(0x10, pidBytes(['411001F4'], 0x10)), 5);
  assert.equal(decodePid(0x5e, pidBytes(['415E0064'], 0x5e)), 5);
  assert.equal(decodePid(0x03, pidBytes(['41030400'], 0x03)), 4);
  assert.equal(pidBytes(['410C1AF8'], 0x0d), null, 'fel pid');
  // Två styrdon svarar: det första används
  assert.equal(decodePid(0x0d, pidBytes(['410D3C', '410D3D'], 0x0d)), 60);
});

test('stödda pid ur bitmasken, flera styrdon slås ihop', () => {
  const sup = supportedFrom(['4100BE1FA813', '410080000001'], 0x00);
  for (const p of [0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0c, 0x0d, 0x10, 0x11, 0x20]) assert.ok(sup.has(p), `pid ${p.toString(16)}`);
  assert.ok(!sup.has(0x02));
  assert.ok(sup.has(0x20));
});

test('pedalen: viloläget lärs in och släppt har hysteres', () => {
  const p = new PedalTracker({ pid: 0x49 });
  p.update(15.7);                // foten borta
  assert.equal(p.released, true);
  assert.equal(Math.round(p.pct), 0);
  p.update(30);                  // gas
  assert.equal(p.released, false);
  p.update(17.5);                // mellan gränserna: fortfarande gas
  assert.equal(p.released, false);
  p.update(15.9);
  assert.equal(p.released, true);
  const rel = new PedalTracker({ pid: 0x5a });
  rel.update(0);
  assert.equal(rel.released, true);
  rel.update(25);
  assert.ok(rel.pct > 50 && !rel.released);
});

test('bränsle: flöde, luftflöde för bensin, avstängt', () => {
  assert.equal(fuelRate({ fuelLh: 4 }), 4);
  assert.ok(Math.abs(fuelRate({ maf: 5 }) - 1.64) < 0.01);
  assert.equal(fuelRate({ maf: 5, fuelType: 4 }), null, 'diesel: luftflödet räcker inte');
  assert.equal(fuelRate({ maf: 5, fuelCut: true }), 0);
  assert.ok(engineBraking({ released: true, rpm: 1800, kmh: 60 }));
  assert.ok(!engineBraking({ released: false, rpm: 1800, kmh: 60 }));
});

/** En låtsasdosa som svarar som en ELM327 med CAN. */
function fakeElm({ pedal = 0x26, sup = '4100BE1FA813', sup40 = '414000800000', maf = '411001F4' } = {}) {
  let handler = () => {};
  const sent = [];
  const reply = {
    ATZ: 'ELM327 v2.3', ATE0: 'OK', ATL0: 'OK', ATS0: 'OK', ATH0: 'OK', ATAT1: 'OK', ATSP0: 'OK',
    ATI: 'ELM327 v2.3', ATDPN: 'A6', '0100': 'SEARCHING...\r' + sup, '0120': '412000000001', '0140': sup40,
    '010D': '410D3C', '010C': '410C1AF8', '0103': '41030200', '0110': maf,
    '0104': '410480', '0105': '41057B', '0106': '410690', '0101': '410100076500',
  };
  const t = {
    sent,
    set pedal(v) { pedal = v; },
    async write(text) {
      const cmd = text.trim();
      sent.push(cmd);
      let r = reply[cmd];
      if (cmd === '0149') r = '4149' + pedal.toString(16).toUpperCase().padStart(2, '0');
      setTimeout(() => handler((r ?? 'NO DATA') + '\r\r>'), 1);
    },
    onText(cb) { handler = cb; },
  };
  return t;
}

test('dosan startas och bilens stöd läses', async () => {
  const tr = fakeElm({ sup: '4100BE1FA813', sup40: '414000800000' });
  const s = new ElmSession(tr);
  const info = await s.init();
  assert.equal(info.version, 'ELM327 v2.3');
  assert.equal(info.protocol, 'A6');
  assert.ok(info.supported.has(0x0d) && info.supported.has(0x0c));
  assert.equal(info.pedalPid, 0x49, 'pedal D finns (bit för 0x49 i 0140-svaret)');
  assert.equal(await s.read(0x0d), 60);
});

test('slingan ger mätvärden med pedalen', async () => {
  const tr = fakeElm({ sup40: '414000800000' });
  const s = new ElmSession(tr);
  await s.init();
  const samples = [];
  let now = 1000;
  const poller = new ObdPoller(s, x => { samples.push(x); if (samples.length >= 3) poller.stop(); }, { now: () => (now += 100) });
  await poller.loop();
  assert.equal(samples.length, 3);
  assert.equal(samples[0].kmh, 60);
  assert.equal(samples[0].rpm, 1726);
  assert.equal(samples[0].released, true);
  assert.equal(samples[0].fuelCut, false);
  assert.ok(samples[0].fuelRate > 1.6, 'beräknat ur luftflödet');
});

test('dosan som inte når bilen ger ett begripligt fel', async () => {
  const tr = fakeElm({ sup: 'UNABLE TO CONNECT' });
  await assert.rejects(new ElmSession(tr).init(), /tändningen/);
});

function engineAtSignal() {
  const r = buildRoute(demoData().coords);
  const target = { id: 1, s: 1300, v: 0, kind: 'traffic_signals' };
  const eng = new DriveEngine(r, [target, { id: 2, s: r.length, v: 0, kind: 'end' }], DEFAULT_MODEL, { marginS: 1 });
  let t = 0, y = 0, ev = [];
  // Kör norrut i 20 m/s tills släpp-signalen kommer
  while (!ev.some(e => e.type === 'release') && y < 1300) {
    const [lat, lon] = r.proj.toLL(0, y);
    eng.pedal(t, false);
    ev = eng.update({ t, lat, lon, speed: 20, accuracy: 5 }).events;
    t += 1; y += 20;
  }
  assert.ok(ev.some(e => e.type === 'release'), 'signal');
  return { r, eng, t: t - 1, y: y - 20 };
}

test('pedalen avgör när gasen släpptes efter signalen', () => {
  const { eng, t } = engineAtSignal();
  assert.deepEqual(eng.pedal(t + 0.4, false), []);
  const ev = eng.pedal(t + 0.7, true);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, 'follow');
  assert.equal(ev[0].byPedal, true);
  assert.ok(Math.abs(ev[0].afterS - 0.7) < 1e-9);
  assert.equal(eng.stats.followed, 1);
});

test('med pedalen räknas inte en fartminskning som släppt gas', () => {
  const { r, eng, t, y } = engineAtSignal();
  // Farten sjunker (t.ex. uppför) men pedalen är nedtryckt
  let follows = [];
  for (let k = 1; k <= 3; k++) {
    eng.pedal(t + k - 0.5, false);
    const [lat, lon] = r.proj.toLL(0, y + 18 * k);
    follows.push(...eng.update({ t: t + k, lat, lon, speed: 20 - 2 * k, accuracy: 5 }).events.filter(e => e.type === 'follow'));
  }
  assert.equal(follows.length, 0);
  // Gas igen efter släppt avbryter rullningen
  eng.pedal(t + 3.5, true);
  assert.ok(eng.coast);
  eng.pedal(t + 4, false);
  const [lat, lon] = r.proj.toLL(0, y + 70);
  const out = eng.update({ t: t + 4.2, lat, lon, speed: 14, accuracy: 5 });
  assert.notEqual(out.view.mode, 'coasting');
});

test('rullningsinlärningen avbryts när pedalen trycks ned', () => {
  const cl = new CoastLearner(DEFAULT_MODEL);
  for (let k = 0; k < 6; k++) cl.addGps({ t: k, v: 25 - 0.4 * k, grade: 0, acc: 5, ok: true });
  assert.ok(cl.seg);
  const seg = cl.addGps({ t: 6, v: 22.6, grade: 0, acc: 5, ok: true, gas: true });
  assert.ok(seg);
  assert.equal(seg.end, 'gas');
});

test('övriga värden: avkodning, namn och hex för okända', () => {
  assert.equal(decodeOther(0x05, pidBytes(['41057B'], 0x05)), 83);           // 123 − 40 °C
  assert.equal(decodeOther(0x04, [0x80]), Math.round(128 * 100 / 255 * 1000) / 1000);
  assert.equal(decodeOther(0x06, [0x90]), 12.5);                              // bränsletrim
  assert.equal(decodeOther(0xa6, [0, 0x01, 0xe2, 0x40]), 12345.6);            // mätarställning km
  assert.equal(decodeOther(0x01, [0x00, 0x07, 0x65, 0x00]), '00076500');      // statusbitar som hex
  assert.equal(pidName(0x05), 'coolantC');
  assert.equal(pidName(0xc3), 'pidC3');
});

test('slingan läser kylvätska, last och resten av det bilen redovisar', async () => {
  const tr = fakeElm({ sup40: '414000800000' });
  const s = new ElmSession(tr);
  await s.init();
  const samples = [];
  let now = 1000;
  const poller = new ObdPoller(s, x => { samples.push(x); if (samples.length >= 40) poller.stop(); }, { now: () => (now += 100) });
  await poller.loop();
  const last = samples[samples.length - 1];
  assert.equal(last.coolant, 83);
  assert.ok(Math.abs(last.load - 50.2) < 0.1);
  assert.equal(last.other.stft1Pct, 12.5);
  assert.equal(last.other.monitorStatus, '00076500');
  const extras = samples.filter(x => x.extra).map(x => x.extra.name);
  assert.ok(extras.length >= 8 && extras.length <= 20, `övriga ${extras.length}`);
  // Pid som inte svarar hoppas över efter tre försök
  const tries = tr.sent.filter(c => c === '0107').length;
  assert.ok(tries <= 3, `0107 försökt ${tries} gånger`);
  // Pedalen läses fortfarande varje varv
  assert.equal(tr.sent.filter(c => c === '0149').length, 40);
});

test('farthållare: släppt pedal men bränsle som vid gaspådrag räknas som gas', () => {
  const c = new CruiseDetector();
  // Tomgång lärs när bilen står still
  for (let t = 0; t < 5; t++) c.update(t, { released: true, kmh: 0, fuelRate: 1.1, fuelCut: false });
  assert.ok(Math.abs(c.idle - 1.1) < 0.01);
  // Släpper gasen: luftflödet ligger kvar en sekund, sedan tomgång eller avstängt
  assert.equal(c.update(10, { released: true, kmh: 60, fuelRate: 3, fuelCut: false }), false);
  assert.equal(c.update(11, { released: true, kmh: 60, fuelRate: 1.1, fuelCut: false }), false);
  assert.equal(c.update(12, { released: true, kmh: 60, fuelRate: 0, fuelCut: true }), false);
  // Farthållaren drar: på efter några sekunder
  let on = null;
  for (let t = 20; t < 30; t += 0.25) {
    if (c.update(t, { released: true, kmh: 70, fuelRate: 5, fuelCut: false }) && on == null) on = t;
  }
  assert.ok(on != null && on - 20 >= 2.9 && on - 20 <= 3.5, `på efter ${on - 20} s`);
  // Pedalen nedtryckt: ingen farthållare (gasen syns ändå)
  assert.equal(c.update(31, { released: false, kmh: 70, fuelRate: 5, fuelCut: false }), false);
  // Farthållaren av (broms): bränslet stängs av eller går ner till tomgång
  for (let t = 40; t < 45; t++) c.update(t, { released: true, kmh: 70, fuelRate: 5, fuelCut: false });
  assert.equal(c.on, true);
  assert.equal(c.update(46, { released: true, kmh: 68, fuelRate: 0, fuelCut: true }), false);
  // Låg fart räknas inte
  for (let t = 50; t < 60; t++) c.update(t, { released: true, kmh: 15, fuelRate: 5, fuelCut: false });
  assert.equal(c.on, false);
});

test('slingan: med farthållaren räknas gasen inte som släppt', async () => {
  // Pedal D i viloläge (0 %), högt luftflöde: farthållaren drar
  const tr = fakeElm({ sup40: '414000800000', maf: '411007D0' });
  const s = new ElmSession(tr);
  await s.init();
  const samples = [];
  let now = 1000;
  const poller = new ObdPoller(s, x => { samples.push(x); if (samples.length >= 60) poller.stop(); }, { now: () => (now += 100) });
  await poller.loop();
  const last = samples[samples.length - 1];
  assert.equal(last.pedalReleased, true);
  assert.equal(last.cruise, true);
  assert.equal(last.released, false);
  assert.equal(samples[0].cruise, false, 'inte direkt');
});

test('värden som slutat svara prövas igen efter en stund', async () => {
  const tr = fakeElm({ sup40: '414000800000' });
  const s = new ElmSession(tr);
  await s.init();
  let now = 1000;
  const poller = new ObdPoller(s, () => {}, { now: () => now });
  poller.prio = []; poller.rest = [0x07];
  for (let i = 0; i < 3; i++) await poller.readOther(now);
  assert.equal(poller.nextOther(now + 1000), null, 'hoppas över');
  assert.equal(poller.nextOther(now + 31000), 0x07, 'prövas igen efter 30 s');
  await poller.readOther(now + 31000);
  assert.equal(poller.nextOther(now + 61000 + 1000), null, 'nästa väntan är längre');
  assert.equal(poller.nextOther(now + 31000 + 60000), 0x07);
});

// ---------- B-02: ansluter av sig själv ----------

test('shouldAutoConnect: bara med sparad dosa, getDevices, synlig app och utan pågående försök', () => {
  const ok = { saved: { id: 'x', auto: true }, ble: true, getDevices: true, state: 'off', visible: true };
  assert.equal(shouldAutoConnect(ok), true);
  assert.equal(shouldAutoConnect({ ...ok, saved: { id: 'x', auto: false } }), false);
  assert.equal(shouldAutoConnect({ ...ok, saved: { id: 'x', auto: true, manualOff: true } }), false);
  assert.equal(shouldAutoConnect({ ...ok, saved: { auto: true } }), false);
  assert.equal(shouldAutoConnect({ ...ok, saved: null }), false);
  assert.equal(shouldAutoConnect({ ...ok, ble: false }), false);
  assert.equal(shouldAutoConnect({ ...ok, getDevices: false }), false);
  for (const state of ['connected', 'lost', 'connecting', 'testing']) assert.equal(shouldAutoConnect({ ...ok, state }), false, state);
  assert.equal(shouldAutoConnect({ ...ok, visible: false }), false);
  assert.equal(shouldAutoConnect({ ...ok, sim: true }), false);
});

test('retryDelay: 2, 4, 8, sedan var 10:e s', () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(retryDelay), [2000, 4000, 8000, 10000, 10000]);
});

function fakeDevice(watch = () => Promise.resolve()) {
  const ls = {};
  return {
    ls,
    addEventListener(t, f) { (ls[t] ||= []).push(f); },
    removeEventListener(t, f) { ls[t] = (ls[t] || []).filter(g => g !== f); },
    emit(t) { for (const f of [...(ls[t] || [])]) f(); },
    watchAdvertisements: watch,
  };
}

test('ObdLink.watchPower: en annons när dosan är tappad ansluter direkt', () => {
  const dev = fakeDevice();
  const link = new ObdLink();
  let calls = 0;
  link.device = dev; link.wanted = true; link.state = 'lost'; link.retry = 3;
  link.open = () => { calls++; return Promise.resolve(); };
  link.watchPower();
  link.watchPower(); // en lyssnare, inte två
  assert.equal(dev.ls.advertisementreceived.length, 1);
  dev.emit('advertisementreceived');
  assert.equal(calls, 1);
  assert.equal(link.retry, 0);
  link.state = 'connecting';
  dev.emit('advertisementreceived');
  assert.equal(calls, 1);
  const ac = link.adAbort;
  link.unwatchPower();
  assert.equal(ac.signal.aborted, true);
  assert.equal(dev.ls.advertisementreceived.length, 0);
  assert.equal(link.adAbort, null);
});

test('ObdLink.watchPower: annons under pågående anslutning ignoreras', () => {
  const dev = fakeDevice();
  const link = new ObdLink();
  let calls = 0;
  link.device = dev; link.wanted = true; link.state = 'connecting';
  link.open = () => { calls++; return Promise.resolve(); };
  link.watchPower();
  dev.emit('advertisementreceived');
  assert.equal(calls, 0);
  link.unwatchPower();
});

test('ObdLink.watchPower: utan eller med avvisat watchAdvertisements gäller de vanliga försöken', async () => {
  const link = new ObdLink();
  link.device = { addEventListener() {}, removeEventListener() {} };
  assert.doesNotThrow(() => link.watchPower());
  assert.equal(link.adAbort, null);
  const dev = fakeDevice(() => Promise.reject(new Error('stöds inte')));
  link.device = dev;
  link.watchPower();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(link.adAbort, null);
  assert.equal(dev.ls.advertisementreceived.length, 0);
  link.disconnect();
});

test('ObdLink: annonser under ett pågående försök startar inget nytt (riktiga open)', async () => {
  const dev = fakeDevice();
  let n = 0;
  dev.gatt = { connect: () => (++n === 1 ? Promise.reject(new Error('Bluetooth Device is no longer in range.')) : new Promise(() => {})) };
  const link = new ObdLink();
  await link.connect(dev).catch(() => {});
  assert.equal(link.state, 'lost');
  assert.equal(link.wasConnected, false);
  assert.equal(n, 1);
  dev.emit('advertisementreceived'); // direkt efter misslyckat försök: väntar retryDelay(0)
  assert.equal(n, 1);
  link.openedAt = 0;
  dev.emit('advertisementreceived');
  dev.emit('advertisementreceived');
  dev.emit('advertisementreceived');
  await new Promise(r => setTimeout(r, 0));
  assert.equal(n, 2);
  assert.ok(link.opening);
  link.disconnect();
});

/** En BLE-dosa med GATT runt fakeElm, så att det riktiga bleTransport och init körs. */
function gattDevice(elm = fakeElm()) {
  const dev = fakeDevice();
  const ch = {
    properties: { notify: true, write: true },
    ls: [],
    addEventListener(t, f) { this.ls.push(f); },
    async startNotifications() {},
    buf: '',
    async writeValue(bytes) {
      this.buf += new TextDecoder().decode(bytes);
      if (!this.buf.includes('\r')) return;
      const cmd = this.buf; this.buf = '';
      await elm.write(cmd);
    },
  };
  elm.onText(text => { const value = new TextEncoder().encode(text); for (const f of ch.ls) f({ target: { value } }); });
  dev.disconnects = 0;
  dev.gatt = {
    connected: false,
    async connect() { this.connected = true; return { getPrimaryServices: async () => [{ uuid: 'fff0', getCharacteristics: async () => [ch] }] }; },
    disconnect() { this.connected = false; dev.disconnects++; },
  };
  return dev;
}

test('ObdLink: kopplas dosan från under ett pågående försök släpps den i stället för att börja läsa', async () => {
  const dev = gattDevice();
  const states = [];
  const link = new ObdLink({ onState: s => states.push(s) });
  const p = link.connect(dev);
  link.disconnect(); // t.ex. appen hamnar i bakgrunden medan dosan startas
  await p;
  const seen = { state: link.state, poller: link.poller, was: link.wasConnected, gatt: dev.gatt.connected };
  link.disconnect(); // stoppar en lässlinga som ändå startat, så att ett fel inte hänger testet
  assert.deepEqual(seen, { state: 'off', poller: null, was: false, gatt: false });
  assert.ok(!states.includes('connected'));
});

test('ObdLink: utan frånkoppling ansluter samma låtsasdosa som vanligt', async () => {
  const dev = gattDevice();
  const link = new ObdLink();
  await link.connect(dev);
  const seen = { state: link.state, was: link.wasConnected };
  link.disconnect();
  assert.deepEqual(seen, { state: 'connected', was: true });
  assert.equal(link.state, 'off');
});
