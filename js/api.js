// Externa tjänster: OpenRouteService (HeiGIT) och Open-Meteo Elevation.
// OpenRouteService nås via utvecklarens server (apps-backend, src/ors.js),
// som har nyckeln och skickar anropen vidare till api.heigit.org utan att
// spara något. Ingen användare behöver en egen nyckel.
import { BACKEND_URL } from './backend.js';

export const ORS_BASE = `${BACKEND_URL}/ors/bromsfri`;
export const DIRECTIONS = '/openrouteservice/v2/directions/driving-car/geojson';
export const GEOCODE = '/pelias/v1/search';
export const AUTOCOMPLETE = '/pelias/v1/autocomplete';
import { haversine } from './geo.js';

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function mapError(status) {
  if (status === 401 || status === 403) return new ApiError('key', 'Rutttjänsten tar inte emot anrop just nu');
  if (status === 429) return new ApiError('quota', 'Rutttjänsten har för många anrop just nu. Vänta en stund, eller försök i morgon om dagens kvot är slut.');
  if (status === 404) return new ApiError('route', 'Ingen rutt hittades');
  return new ApiError('server', `Tjänsten svarade med fel ${status}`);
}

async function call(url, opts) {
  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError('network', 'Ingen täckning eller tjänsten går inte att nå');
  }
  if (!res.ok) {
    let detail = '';
    try { const j = await res.json(); detail = j?.error?.message || j?.error || ''; } catch { /* tomt svar */ }
    const err = mapError(res.status);
    if (detail && err.code === 'route') err.message += `: ${detail}`;
    throw err;
  }
  return res.json();
}

/**
 * Rutt med höjd. from/to = {lat, lon}. Med from.heading (grader, 0 = norr)
 * börjar rutten i den riktningen, så att en ny rutt under körning inte vänder
 * bilen; hittar tjänsten ingen sådan rutt görs ett nytt försök utan riktning.
 * Returnerar GeoJSON-featurens koordinater [[lon, lat, ele]] och sammanfattning.
 */
export async function getRoute(from, to, { signal } = {}) {
  const heading = from.heading != null && Number.isFinite(from.heading) ? from.heading : null;
  const body = {
    coordinates: [[from.lon, from.lat], [to.lon, to.lat]],
    elevation: true,
    instructions: false,
    units: 'm',
  };
  const opts = b => ({
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/geo+json, application/json',
    },
    body: JSON.stringify(b),
  });
  let json;
  if (heading != null) {
    try {
      json = await call(ORS_BASE + DIRECTIONS, opts({ ...body, bearings: [[Math.round(heading), 45], []] }));
    } catch (e) {
      if (!(e instanceof ApiError) || (e.code !== 'route' && e.code !== 'server')) throw e;
    }
  }
  json ??= await call(ORS_BASE + DIRECTIONS, opts(body));
  const f = json.features && json.features[0];
  if (!f) throw new ApiError('route', 'Ingen rutt hittades');
  return {
    coords: f.geometry.coordinates,
    distance: f.properties?.summary?.distance ?? null,
    duration: f.properties?.summary?.duration ?? null,
  };
}

/** Svensk benämning av Pelias-lagren. */
const LAYER = {
  address: 'Adress', street: 'Gata', venue: 'Plats', locality: 'Ort', localadmin: 'Ort',
  borough: 'Område', neighbourhood: 'Område', macrohood: 'Område', county: 'Kommun',
  region: 'Län', postalcode: 'Postnummer', country: 'Land', coarse: 'Område',
};

/**
 * Adressökning i Sverige. Med partial = true används Pelias autocomplete, som
 * klarar början av ord (för sök medan man skriver). Returnerar
 * [{name, lat, lon, kind, distance (m) | null}], närmast fokus först bland
 * lika bra träffar (Pelias egen ordning behålls annars).
 */
export async function geocode(text, focus = null, { signal, partial = false, size = 10 } = {}) {
  const p = new URLSearchParams({ text, 'boundary.country': 'SE' });
  if (!partial) p.set('size', String(size));   // autocomplete tar inte size
  if (focus) { p.set('focus.point.lat', focus.lat.toFixed(4)); p.set('focus.point.lon', focus.lon.toFixed(4)); }
  const json = await call(`${ORS_BASE}${partial ? AUTOCOMPLETE : GEOCODE}?${p}`, { signal });
  return (json.features || []).slice(0, size).map(f => {
    const lat = f.geometry.coordinates[1], lon = f.geometry.coordinates[0];
    const label = f.properties?.label || f.properties?.name || 'Okänd plats';
    return {
      name: label.replace(/, Sverige$/, ''),
      lat, lon,
      kind: LAYER[f.properties?.layer] || null,
      distance: focus ? haversine(focus.lat, focus.lon, lat, lon) : null,
    };
  });
}

/** Höjd för godtyckliga punkter (gratis, ingen nyckel). points = [[lat, lon]]. */
export async function elevations(points, { signal } = {}) {
  const out = [];
  for (let i = 0; i < points.length; i += 100) {
    const part = points.slice(i, i + 100);
    const lat = part.map(p => p[0].toFixed(5)).join(',');
    const lon = part.map(p => p[1].toFixed(5)).join(',');
    const json = await call(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`, { signal });
    out.push(...json.elevation);
  }
  return out;
}
