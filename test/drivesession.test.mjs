// UI-33: driveSession (körningen) och driveUi (körvyn) hålls isär.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SESSION_KEYS, UI_KEYS, createDriveSession, createDriveUi } from '../js/drive/state.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('SESSION_KEYS och UI_KEYS har inga gemensamma nycklar', () => {
  assert.deepEqual(SESSION_KEYS.filter(k => UI_KEYS.includes(k)), []);
  assert.equal(new Set(SESSION_KEYS).size, SESSION_KEYS.length);
  assert.equal(new Set(UI_KEYS).size, UI_KEYS.length);
});

test('en ny driveSession bär inte med sig UI-flaggor och tvärtom', () => {
  const s = createDriveSession(), u = createDriveUi();
  for (const k of Object.keys(s)) assert.ok(SESSION_KEYS.includes(k), `okänt sessionsfält ${k}`);
  for (const k of Object.keys(u)) assert.ok(UI_KEYS.includes(k), `okänt UI-fält ${k}`);
  for (const k of ['preview', 'previewPlan', 'editing', 'focus', 'locks', 'muted', 'lastView']) assert.ok(!(k in s), k);
  for (const k of ['engine', 'log', 'cue', 'sim', 'free', 'stops']) assert.ok(!(k in u), k);
  assert.equal(s.engine, null);
  assert.equal(u.muted, false);
});

test('fabrikerna ger nya objekt varje gång', () => {
  const a = createDriveSession(), b = createDriveSession();
  assert.notEqual(a, b);
  assert.notEqual(a.stops, b.stops);
  assert.notEqual(a.trail, b.trail);
  assert.notEqual(createDriveUi(), createDriveUi());
});

test('koden använder bara fälten i tabellen och inget gammalt drive.x', () => {
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p);
    }
  })(path.join(root, 'js'));
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const rel = path.relative(root, f);
    assert.equal(src.match(/\bdrive\.(?!js\b)[A-Za-z]/g), null, `${rel}: drive.x kvar`);
    for (const [, k] of src.matchAll(/\bdriveSession\.([A-Za-z_]\w*)/g)) assert.ok(SESSION_KEYS.includes(k), `${rel}: driveSession.${k}`);
    for (const [, k] of src.matchAll(/\bdriveUi\.([A-Za-z_]\w*)/g)) assert.ok(UI_KEYS.includes(k), `${rel}: driveUi.${k}`);
  }
});
