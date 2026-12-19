import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUE, newCue, resolveCue, cuePhase, shouldRepeat, cueBadge, cueFresh } from '../js/releasecue.js';
import { DRIVE } from '../js/drive.js';

test('cuePhase: Släpp nu, sent och tak ca 8 s', () => {
  const c = newCue(0);
  assert.equal(cuePhase(c, 0), 'release');
  assert.equal(cuePhase(c, 2999), 'release');
  assert.equal(cuePhase(c, 3000), 'late');
  assert.equal(cuePhase(c, 7999), 'late');
  assert.equal(cuePhase(c, 8000), 'missed');
  assert.equal(cuePhase(c, 12000), null);
  assert.equal(cuePhase(null, 0), null);
  assert.equal(cuePhase(newCue(0, 'late'), 1e9), 'late');
});

test('resolveCue: kvitto eller missad, sedan inget', () => {
  const ok = resolveCue(newCue(0), true, 1000);
  assert.equal(cuePhase(ok, 1000), 'ack');
  assert.equal(cuePhase(ok, 4999), 'ack');
  assert.equal(cuePhase(ok, 5000), null);
  const miss = resolveCue(newCue(0), false, 1000);
  assert.equal(cuePhase(miss, 1000), 'missed');
  assert.equal(cuePhase(miss, 1000 + CUE.missMs), null);
  assert.equal(resolveCue(ok, false, 2000), ok);
  assert.equal(resolveCue(null, true, 0), null);
});

test('shouldRepeat: en gång efter 3 s utan reaktion', () => {
  const c = newCue(0);
  assert.equal(shouldRepeat(c, 2999), false);
  assert.equal(shouldRepeat(c, 3000), true);
  assert.equal(shouldRepeat(c, 7999), true);
  assert.equal(shouldRepeat(c, 8000), false);
  assert.equal(shouldRepeat({ ...c, repeated: true }, 4000), false);
  assert.equal(shouldRepeat(resolveCue(c, true, 1000), 4000), false);
  assert.equal(shouldRepeat(newCue(0, 'release'), 4000), false);
  assert.equal(shouldRepeat(null, 4000), false);
});

test('cueBadge: kvittots text', () => {
  assert.deepEqual(cueBadge('ack', {}), { text: '✓ Rullar', cls: '' });
  assert.deepEqual(cueBadge('ack', { byPedal: true, afterS: 0.6 }), { text: '✓ Gas släppt efter 0,6 s', cls: '' });
  assert.deepEqual(cueBadge('ack', { byPedal: true, afterS: 2.4 }), { text: 'Gas släppt efter 2,4 s', cls: 'late' });
  assert.deepEqual(cueBadge('missed'), { text: 'Gasen släpptes inte', cls: 'muted' });
  assert.equal(cueBadge('release'), null);
  assert.equal(cueBadge(null), null);
});

test('cueFresh: Släpp nu i release och late', () => {
  assert.equal(cueFresh('release'), true);
  assert.equal(cueFresh('late'), true);
  for (const p of ['ack', 'missed', null]) assert.equal(cueFresh(p), false);
});

test('motorns uppföljningsfönster slutar vid signalens tak (ca 8 s), inte vid 5,5 s', () => {
  const marginS = 1.5; // standardinställningen
  assert.ok(Math.abs((marginS + DRIVE.followWindow) * 1000 - CUE.maxMs) <= 500);
  // Släpp efter 6 s räknas fortfarande som följd: signalen väntar då ännu
  const c = newCue(0);
  assert.equal(cuePhase(c, 6000), 'late');
  assert.equal(cuePhase(resolveCue(c, true, 6000), 6100), 'ack');
});
