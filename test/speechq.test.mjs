import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRIO, enqueue, done, swedishVoice, voiceStatusText, audioBlocked } from '../js/speechq.js';
import { releaseMessage } from '../js/drive.js';

const empty = { cur: null, queue: [] };
const rel = text => ({ text, prio: PRIO.release });
const info = text => ({ text, prio: PRIO.info });

test('tom kö: sägs direkt', () => {
  const r = enqueue(empty, info('Ny rutt'));
  assert.equal(r.action, 'speak');
  assert.equal(r.state.cur.text, 'Ny rutt');
});

test('info under släpp-signal väntar; bara den senaste sägs efteråt', () => {
  let s = enqueue(empty, rel('Släpp gasen, kurva 25')).state;
  let r = enqueue(s, info('Pausad'));
  assert.equal(r.action, 'queue');
  assert.equal(r.state.cur.text, 'Släpp gasen, kurva 25');
  r = enqueue(r.state, info('Framme'));
  assert.equal(r.action, 'queue');
  const d = done(r.state);
  assert.equal(d.item.text, 'Framme');
  assert.equal(d.state.cur.text, 'Framme');
  assert.equal(done(d.state).item, null);
});

test('släpp-signal avbryter info och äldre släpp-signal', () => {
  assert.equal(enqueue(enqueue(empty, info('Pausad')).state, rel('Släpp gasen')).action, 'interrupt');
  const r = enqueue(enqueue(empty, rel('Släpp gasen, kurva 25')).state, rel('Släpp gasen, rondell'));
  assert.equal(r.action, 'interrupt');
  assert.equal(r.state.cur.text, 'Släpp gasen, rondell');
});

test('info avbryter info', () => {
  const r = enqueue(enqueue(empty, info('Kör försiktigt')).state, info('Ny rutt'));
  assert.equal(r.action, 'interrupt');
  assert.equal(r.state.cur.text, 'Ny rutt');
});

test('väntande info kastas när en ny släpp-signal kommer', () => {
  let s = enqueue(empty, rel('Släpp gasen, kurva 25')).state;
  s = enqueue(s, info('Pausad')).state;
  const r = enqueue(s, rel('Släpp gasen, rondell'));
  assert.deepEqual(r.state.queue, []);
  assert.equal(done(r.state).item, null);
});

test('done på tom kö', () => {
  const d = done(empty);
  assert.equal(d.item, null);
  assert.equal(d.state.cur, null);
});

test('svensk röst', () => {
  assert.equal(swedishVoice([]), 'unknown');
  assert.equal(swedishVoice(null), 'unknown');
  assert.equal(swedishVoice([{ lang: 'en-US' }]), 'missing');
  assert.equal(swedishVoice([{ lang: 'en-US' }, { lang: 'sv-SE' }]), 'found');
  assert.equal(swedishVoice([{ lang: 'sv_SE' }]), 'found');
  assert.equal(voiceStatusText('found'), 'Svensk röst: hittad');
  assert.equal(voiceStatusText('missing'), 'Svensk röst: saknas – telefonens standardröst används');
  assert.equal(voiceStatusText('unknown'), 'Svensk röst: söker…');
  // Tom lista efter väntetiden: saknas, inte "söker…" för alltid.
  assert.equal(swedishVoice([], true), 'missing');
  assert.equal(swedishVoice([{ lang: 'sv-SE' }], true), 'found');
  assert.equal(voiceStatusText('unsupported'), 'Röst stöds inte – bara ton');
});

test('testfrasen i Inställningar är "Släpp gasen, kurva 25"', async () => {
  const { TEST_PHRASE } = await import('../js/screens/prefs.js');
  assert.equal(TEST_PHRASE, 'Släpp gasen, kurva 25');
});

test('avstängt ljud', () => {
  assert.equal(audioBlocked('suspended'), true);
  assert.equal(audioBlocked('interrupted'), true);
  assert.equal(audioBlocked('running'), false);
  assert.equal(audioBlocked('closed'), false);
});

test('testfrasen är samma som under körning', () => {
  assert.equal(releaseMessage({ target: { kind: 'curve', v: 25 / 3.6 } }), 'Släpp gasen, kurva 25');
});

test('Ljud och röst har statusrad för svensk röst', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="set-voice-status"[^>]*aria-live="polite"/);
});
