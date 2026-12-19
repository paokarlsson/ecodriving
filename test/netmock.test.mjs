import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockResponse, FIXTURE } from './ui/netmock.mjs';
import { ORS_BASE, DIRECTIONS, GEOCODE, AUTOCOMPLETE } from '../js/api.js';
import { OVERPASS_ENDPOINTS } from '../js/osm.js';

test('geokodning, både hel och delvis, ger träffar med label', () => {
  for (const path of [GEOCODE, AUTOCOMPLETE]) {
    const m = mockResponse(`${ORS_BASE}${path}?text=Brunflo`, 'GET');
    assert.equal(m.status, 200);
    assert.ok(m.json.features.length > 0);
    assert.match(m.json.features[0].properties.label, /Brunflo/);
  }
});

test('rutten är fixturens', () => {
  const m = mockResponse(ORS_BASE + DIRECTIONS, 'POST');
  assert.equal(m.json.features[0].geometry.coordinates.length, FIXTURE.coords.length);
  assert.equal(m.json.features[0].properties.summary.distance, FIXTURE.distance);
});

test('höjd: ett värde per latitud', () => {
  const m = mockResponse('https://api.open-meteo.com/v1/elevation?latitude=63.1,63.2,63.3&longitude=14.1,14.2,14.3');
  assert.equal(m.json.elevation.length, 3);
});

test('Overpass svarar med element', () => {
  for (const ep of OVERPASS_ENDPOINTS) {
    const m = mockResponse(ep, 'POST');
    assert.ok(Array.isArray(m.json.elements) && m.json.elements.length > 0);
  }
});

test('okänd värd och localhost besvaras inte', () => {
  assert.equal(mockResponse('https://example.com/x'), null);
  assert.equal(mockResponse('http://localhost:8765/index.html'), null);
  assert.equal(mockResponse('inte en url'), null);
});
