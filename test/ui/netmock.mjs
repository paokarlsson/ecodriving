// Mockat nät för skärmbilder och UI-tester: geokodning, rutt, höjd och Overpass
// besvaras ur fixturen test/fixtures/ost-brunflo.json. Ingen Playwright här,
// så att mockResponse kan enhetstestas med npm test.
import { readFileSync } from 'node:fs';
import { BACKEND_URL } from '../../js/backend.js';
import { DIRECTIONS, GEOCODE, AUTOCOMPLETE } from '../../js/api.js';
import { OVERPASS_ENDPOINTS } from '../../js/osm.js';

export const FIXTURE = JSON.parse(readFileSync(new URL('../fixtures/ost-brunflo.json', import.meta.url), 'utf8'));

const BACKEND_HOST = new URL(BACKEND_URL).hostname;
const OVERPASS_HOSTS = new Set(OVERPASS_ENDPOINTS.map(u => new URL(u).hostname));

function overpassElements(coords) {
  const [lon, lat] = coords[Math.min(60, coords.length - 1)];
  return [
    { type: 'node', id: 1, lat, lon, tags: { highway: 'traffic_signals' } },
    { type: 'way', id: 2, tags: { highway: 'primary', maxspeed: '50' }, geometry: coords.slice(0, 121).map(([lon, lat]) => ({ lat, lon })) },
  ];
}

/** Svar för en extern URL: {status, json}, eller null (= avbryt anropet). localhost hanteras inte. */
export function mockResponse(url, method = 'GET', fix = FIXTURE) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.hostname === BACKEND_HOST) {
    if (u.pathname.includes(GEOCODE) || u.pathname.includes(AUTOCOMPLETE)) {
      const [lon, lat] = fix.coords[fix.coords.length - 1];
      return { status: 200, json: { features: [
        { geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { label: 'Brunflo, Östersund, Sverige', name: 'Brunflo', layer: 'locality' } },
        { geometry: { type: 'Point', coordinates: [lon - 0.002, lat + 0.001] }, properties: { label: 'Brunflovägen, Östersund, Sverige', name: 'Brunflovägen', layer: 'street' } },
      ] } };
    }
    if (u.pathname.includes(DIRECTIONS) && method === 'POST') {
      return { status: 200, json: { features: [{ geometry: { type: 'LineString', coordinates: fix.coords }, properties: { summary: { distance: fix.distance, duration: fix.duration } } }] } };
    }
    return null;
  }
  if (u.hostname === 'api.open-meteo.com' && u.pathname === '/v1/elevation') {
    const n = (u.searchParams.get('latitude') || '').split(',').filter(Boolean).length;
    return { status: 200, json: { elevation: Array(n).fill(300) } };
  }
  if (OVERPASS_HOSTS.has(u.hostname)) return { status: 200, json: { elements: overpassElements(fix.coords) } };
  return null;
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/** Installerar mocken i en Playwright-kontext och sätter positionen till ruttens start. */
export async function installNetMock(ctx, fix = FIXTURE) {
  await ctx.route('**/*', r => {
    const req = r.request();
    const url = req.url();
    if (new URL(url).hostname === 'localhost') return r.continue();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const m = mockResponse(url, req.method(), fix);
    return m ? r.fulfill({ status: m.status, contentType: 'application/json', headers: CORS, body: JSON.stringify(m.json) }) : r.abort();
  });
  await ctx.grantPermissions(['geolocation']);
  await ctx.setGeolocation({ latitude: fix.coords[0][1], longitude: fix.coords[0][0], accuracy: 10 });
}
