import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { DriveLog } from '../js/logbook.js';
import { withoutGps, keyFor, recordSent, sentLabel, readShared, sendLog, listShared, deleteShared, newSecret } from '../js/upload.js';

function sampleLog() {
  const l = new DriveLog({ kind: 'drive', dest: { name: 'Storgatan 1, Östersund', lat: 63.17, lon: 14.64 }, settings: { vehicle: { name: 'Min bil', massKg: 1500 } } }, 1_700_000_000_000);
  for (let t = 0; t < 20; t++) l.sample(1000 + t, { s: t * 20, lat: 63.1 + t * 1e-4, lon: 14.6, kmh: 72, acc: 4, mode: 'free', limit: 70, heading: 90, alt: 300 + t, pedal: 12 });
  l.event(1005, 'reroute', { lat: 63.1, lon: 14.6, heading: 80, tries: 1 });
  l.event(1006, 'horizon', { lat: 63.1, lon: 14.6, heading: 80, name: 'Rådhusgatan', lengthM: 400 });
  l.event(1007, 'coast', { s: 140, durS: 9, fromKmh: 70, toKmh: 50, meanA: -0.4 });
  l.event(1019, 'elevation', { distM: 400, profile: [[0, 300, 2, 63.1, 14.6], [20, 301, 2, 63.1001, 14.6]] });
  l.finish({ signals: 2 });
  const json = l.toJSON({ full: true });
  json.raw = {
    gps: { fields: ['t', 'lat', 'lon', 'alt', 'acc', 'altAcc', 'speed', 'heading'], rows: [[0, 63.1, 14.6, 300, 4, 3, 20, 90]] },
    motion: { fields: ['t', 'ax'], rows: [[0, 0.1]] },
    compass: { fields: ['t', 'heading'], rows: [[0, 91]] },
    obd: { fields: ['t', 'kmh'], rows: [[0, 72]] },
    api: [{ kind: 'route', data: { coordinates: [[14.6, 63.1, 300]] } }],
  };
  return json;
}

test('utan GPS: inga koordinater, kurs, resmål, vägnamn eller kartdata', () => {
  const src = sampleLog();
  const out = withoutGps(src);
  const text = JSON.stringify(out);
  assert.ok(!/63\.1|14\.6|Rådhusgatan|Storgatan|Min bil/.test(text), text.slice(0, 400));
  assert.equal(out.dest, null);
  assert.equal(out.gps, false);
  const f = out.samples.fields;
  for (const row of out.samples.rows) {
    assert.equal(row[f.indexOf('lat')], null);
    assert.equal(row[f.indexOf('lon')], null);
    assert.equal(row[f.indexOf('heading')], null);
  }
  assert.equal(out.raw.api, undefined);
  assert.equal(out.raw.compass, undefined);
  assert.deepEqual(out.raw.gps.rows[0], [0, null, null, 300, 4, 3, 20, null]);
  assert.deepEqual(out.events.find(e => e.type === 'elevation').profile, [[0, 300, 2], [20, 301, 2]]);
  // Det kalibreringen behöver är kvar
  assert.equal(out.samples.rows[3][f.indexOf('kmh')], 72);
  assert.equal(out.samples.rows[3][f.indexOf('alt')], 303);
  assert.equal(out.samples.rows[3][f.indexOf('pedal')], 12);
  assert.deepEqual(out.raw.motion, src.raw.motion);
  assert.deepEqual(out.raw.obd, src.raw.obd);
  assert.equal(out.events.find(e => e.type === 'coast').meanA, -0.4);
  assert.equal(out.events.find(e => e.type === 'reroute').tries, 1);
  assert.equal(out.settings.vehicle.massKg, 1500);
  // Originalet ändras inte
  assert.equal(src.dest.lat, 63.17);
  assert.equal(src.raw.api.length, 1);
});

test('en nyckel per ID, och tidigare ID:n finns kvar', () => {
  let n = 0;
  const secret = () => `k${++n}`;
  let r = keyFor(null, 'AAAA-1111', secret);
  assert.equal(r.key, 'k1');
  r = keyFor(r.shared, 'AAAA-1111', secret);
  assert.equal(r.key, 'k1');
  r = keyFor(r.shared, 'BBBB-2222', secret);
  assert.equal(r.key, 'k2');
  assert.deepEqual(r.shared.ids.map(x => x.anonId), ['AAAA-1111', 'BBBB-2222']);
  assert.match(newSecret(), /^[0-9a-f]{64}$/);
});

test('skickade loggar: en rad per variant', () => {
  let s = recordSent(null, { logId: 'drive-1', gps: true, at: 1, bytes: 10, anonId: 'A' });
  s = recordSent(s, { logId: 'drive-1', gps: true, at: 2, bytes: 11, anonId: 'A' });
  assert.equal(readShared(s).sent.length, 1);
  assert.equal(sentLabel(s, 'drive-1'), 'med GPS');
  s = recordSent(s, { logId: 'drive-1', gps: false, at: 3, bytes: 5, anonId: 'A' });
  assert.equal(sentLabel(s, 'drive-1'), 'med GPS och utan GPS');
  assert.equal(sentLabel(s, 'drive-2'), null);
});

function fakeServer() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init });
    if (init.method === 'PUT') return Response.json({ ok: true });
    if (init.method === 'DELETE') return Response.json({ ok: true, deleted: 2 });
    return Response.json({ logs: [{ name: 'drive-1.gps.json.gz', bytes: 100, gps: true }] });
  };
  return { calls, fetchImpl };
}

test('sendLog: gzippad logg, med eller utan GPS, till rätt adress', async () => {
  const { calls, fetchImpl } = fakeServer();
  const json = sampleLog();
  await sendLog({ json, gps: false, anonId: 'K7F3-92QX', key: 'abc', logId: 'drive-1', fetchImpl, base: 'https://w' });
  await sendLog({ json, gps: true, anonId: 'K7F3-92QX', key: 'abc', logId: 'drive-1', fetchImpl, base: 'https://w' });
  assert.equal(calls[0].url, 'https://w/logs/bromsfri/K7F3-92QX/drive-1?gps=0');
  assert.equal(calls[1].url, 'https://w/logs/bromsfri/K7F3-92QX/drive-1?gps=1');
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].headers['X-Delete-Key'], 'abc');
  const sentNoGps = JSON.parse(gunzipSync(calls[0].body).toString());
  const sentGps = JSON.parse(gunzipSync(calls[1].body).toString());
  assert.equal(sentNoGps.gps, false);
  assert.equal(sentNoGps.dest, null);
  assert.equal(sentGps.gps, true);
  assert.equal(sentGps.dest.lat, 63.17);
  assert.equal(sentGps.raw.api.length, 1);
});

test('fel från servern blir begripliga meddelanden', async () => {
  const fetchImpl = async () => Response.json({ error: 'slow down' }, { status: 429 });
  await assert.rejects(sendLog({ json: sampleLog(), gps: true, anonId: 'A', key: 'k', logId: 'x', fetchImpl }), /inte emot fler loggar/);
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(sendLog({ json: sampleLog(), gps: true, anonId: 'A', key: 'k', logId: 'x', fetchImpl: offline }), /Kunde inte nå servern/);
});

test('lista och ta bort gäller alla ID:n telefonen har använt', async () => {
  const { calls, fetchImpl } = fakeServer();
  const shared = { ids: [{ anonId: 'AAAA-1111', key: 'k1' }, { anonId: 'BBBB-2222', key: 'k2' }], sent: [] };
  const list = await listShared(shared, { fetchImpl, base: 'https://w' });
  assert.deepEqual(list.map(l => l.anonId), ['AAAA-1111', 'BBBB-2222']);
  assert.equal(await deleteShared(shared, { fetchImpl, base: 'https://w' }), 4);
  const dels = calls.filter(c => c.method === 'DELETE');
  assert.deepEqual(dels.map(c => [c.url, c.headers['X-Delete-Key']]), [['https://w/logs/bromsfri/AAAA-1111', 'k1'], ['https://w/logs/bromsfri/BBBB-2222', 'k2']]);
});
