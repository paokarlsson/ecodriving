// Skicka en körlogg till utvecklaren, för kalibrering. Bara när användaren
// trycker på knappen, en logg i taget, med eller utan GPS. Servern är samma
// Worker som The Driver använder (apps-backend, src/logs.js).
//
// Varje anonymt ID får en hemlig nyckel som bara finns i telefonen. Servern
// sparar ett hashvärde av den vid första loggen, och sedan kan bara samma
// nyckel lägga till, lista eller ta bort det ID:ts loggar.

export const BACKEND_URL = 'https://the-driver-voice.passanger-voice.workers.dev';
const APP = 'bromsfri';

// Kolumner och nycklar som pekar ut var bilen har varit. Kursen tas också
// bort: kurs och fart varje sekund räcker för att rita upp spåret.
const GPS_COLUMNS = new Set(['lat', 'lon', 'heading']);
const GPS_KEYS = new Set(['lat', 'lon', 'heading', 'name']);

/**
 * Loggen utan position: koordinater, kurs, resmål, vägnamn, kompassen och
 * API-svaren (rutten och vägdatan) tas bort. Fart, höjd, sträcka längs
 * rutten, sensorer och OBD är kvar, eftersom kalibreringen behöver dem.
 */
export function withoutGps(log) {
  const walk = v => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v.fields) && Array.isArray(v.rows)) {
      const idx = v.fields.map((f, i) => (GPS_COLUMNS.has(f) ? i : -1)).filter(i => i >= 0);
      const rows = v.rows.map(r => (Array.isArray(r) ? r.map((x, i) => (idx.includes(i) ? null : x)) : r));
      return { ...v, rows };
    }
    const out = {};
    for (const [k, x] of Object.entries(v)) if (!GPS_KEYS.has(k)) out[k] = walk(x);
    return out;
  };
  const out = walk(log);
  out.dest = null;
  // Höjdprofilen: [m, höjd, osäkerhet, lat, lon] → de tre första
  out.events = (out.events || []).map(e => (e.type === 'elevation' && Array.isArray(e.profile) ? { ...e, profile: e.profile.map(p => p.slice(0, 3)) } : e));
  if (out.raw) {
    const { api, compass, ...rest } = out.raw;
    out.raw = rest;
  }
  out.gps = false;
  return out;
}

/** Slumpad hemlig nyckel, 64 hextecken. */
export function newSecret(cryptoImpl = globalThis.crypto) {
  const b = new Uint8Array(32);
  cryptoImpl.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

/** Det sparade om delade loggar, med standardvärden. */
export function readShared(saved) {
  const s = saved || {};
  return {
    ids: Array.isArray(s.ids) ? s.ids.filter(x => x && x.anonId && x.key) : [],
    sent: Array.isArray(s.sent) ? s.sent : [],
  };
}

/** Nyckeln till ett ID; en ny skapas första gången ID:t används. */
export function keyFor(saved, anonId, secret = newSecret) {
  const s = readShared(saved);
  const hit = s.ids.find(x => x.anonId === anonId);
  if (hit) return { shared: s, key: hit.key };
  const key = secret();
  return { shared: { ...s, ids: [...s.ids, { anonId, key }] }, key };
}

/** Lägger till en skickad logg (en ny sändning av samma logg och variant ersätter den gamla). */
export function recordSent(saved, entry) {
  const s = readShared(saved);
  const sent = s.sent.filter(x => !(x.logId === entry.logId && x.gps === entry.gps && x.anonId === entry.anonId));
  return { ...s, sent: [...sent, entry] };
}

/** Hur loggen är skickad, till raden i listan: "med GPS", "utan GPS" eller null. */
export function sentLabel(saved, logId) {
  const kinds = new Set(readShared(saved).sent.filter(x => x.logId === logId).map(x => x.gps));
  if (!kinds.size) return null;
  return [kinds.has(true) && 'med GPS', kinds.has(false) && 'utan GPS'].filter(Boolean).join(' och ');
}

/** gzip när webbläsaren kan (en timmes logg med rådata krymper till ungefär en femtedel). */
export async function compress(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') return bytes;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return bytes; }
}

const MESSAGES = {
  401: 'Servern kände inte igen nyckeln.',
  403: 'ID:t hör till en annan nyckel. Byt ID under Integritet och försök igen.',
  413: 'Loggen är för stor för att skickas.',
  429: 'Servern tar inte emot fler loggar just nu. Försök igen senare.',
};

async function request(path, { method = 'GET', key, body, fetchImpl = fetch, base = BACKEND_URL }) {
  let res;
  try {
    res = await fetchImpl(`${base}${path}`, { method, headers: { 'X-Delete-Key': key }, body });
  } catch {
    throw new Error('Kunde inte nå servern. Kontrollera täckningen och försök igen.');
  }
  if (!res.ok) {
    const detail = await res.json().then(j => j.error).catch(() => '');
    throw new Error(MESSAGES[res.status] || `Servern svarade ${res.status}${detail ? `: ${detail}` : ''}.`);
  }
  return res.json();
}

/**
 * Skickar en logg. json = loggen med rådata (log.toJSON({full: true}) och raw).
 * Returnerar {bytes} som skickades.
 */
export async function sendLog({ json, gps, anonId, key, logId, fetchImpl, base }) {
  const body = await compress(JSON.stringify(gps ? { ...json, gps: true } : withoutGps(json)));
  const path = `/logs/${APP}/${encodeURIComponent(anonId)}/${encodeURIComponent(logId)}?gps=${gps ? 1 : 0}`;
  await request(path, { method: 'PUT', key, body, fetchImpl, base });
  return { bytes: body.length };
}

/** Allt servern har från telefonens ID:n (även tidigare ID:n). */
export async function listShared(saved, { fetchImpl, base } = {}) {
  const out = [];
  for (const { anonId, key } of readShared(saved).ids) {
    const res = await request(`/logs/${APP}/${encodeURIComponent(anonId)}`, { key, fetchImpl, base });
    out.push(...(res.logs || []).map(l => ({ anonId, ...l })));
  }
  return out;
}

/** Tar bort allt från telefonens ID:n. Returnerar antalet borttagna loggar. */
export async function deleteShared(saved, { fetchImpl, base } = {}) {
  let n = 0;
  for (const { anonId, key } of readShared(saved).ids) {
    const res = await request(`/logs/${APP}/${encodeURIComponent(anonId)}`, { method: 'DELETE', key, fetchImpl, base });
    n += res.deleted || 0;
  }
  return n;
}
