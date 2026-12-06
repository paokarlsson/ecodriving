// Val för en automatisk delning av anonym användardata och GPS-data, som
// görs under Inställningar → Integritet (appen frågar inte vid start).
// Varje val sparas med tid och textversion, så att det går att visa vad
// användaren svarade på. Inget skickas ännu: servern kopplas på senare och
// ska bara läsa valen härifrån. Körloggar som användaren själv skickar
// (efter en körning eller under Exportera data) går via upload.js.

/** Höj när texterna i samtyckesskärmarna ändras, så att frågan ställs igen. */
export const CONSENT_VERSION = 1;

export const GPS_LEVELS = Object.freeze({
  nej: { title: 'Dela inte', text: 'Inget GPS-spår lämnar telefonen.' },
  vag: { title: 'Bara vägdata', text: 'Kurvor, backar och var gasen släpps, samlat i kartrutor om 25 m. Inga tider och inga hela spår.' },
  spar: { title: 'Hela körspåret', text: 'Position varje sekund. De första och sista 500 m av varje resa tas bort.' },
});

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // utan 0/O och 1/I

/** Slumpat ID, t.ex. "K7F3-92QX". Ingen koppling till person eller telefon. */
export function newAnonId(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 8; i++) s += ID_CHARS[Math.floor(rand() * ID_CHARS.length)];
  return s.slice(0, 4) + '-' + s.slice(4);
}

/** Sparat samtycke med standardvärden: inget delas förrän användaren sagt ja. */
export function readConsent(saved) {
  const c = saved || {};
  return {
    data: c.data ? { on: !!c.data.on, at: c.data.at ?? null, version: c.data.version ?? null } : null,
    gps: c.gps ? { level: GPS_LEVELS[c.gps.level] ? c.gps.level : 'nej', at: c.gps.at ?? null, version: c.gps.version ?? null } : null,
    anonId: typeof c.anonId === 'string' && c.anonId ? c.anonId : null,
  };
}

/** Ska samtyckesskärmarna visas? Ja om något val saknas eller texten har ändrats. */
export function needsConsent(saved) {
  const c = readConsent(saved);
  return !c.data || !c.gps || c.data.version !== CONSENT_VERSION || c.gps.version !== CONSENT_VERSION;
}

export function setDataConsent(saved, on, now = Date.now()) {
  const c = readConsent(saved);
  return { ...c, data: { on: !!on, at: now, version: CONSENT_VERSION }, anonId: c.anonId || newAnonId() };
}

export function setGpsConsent(saved, level, now = Date.now()) {
  const c = readConsent(saved);
  return { ...c, gps: { level: GPS_LEVELS[level] ? level : 'nej', at: now, version: CONSENT_VERSION }, anonId: c.anonId || newAnonId() };
}

export function changeAnonId(saved) {
  return { ...readConsent(saved), anonId: newAnonId() };
}

/** Text till raden i Integritet. */
export function dataSummary(saved) {
  const c = readConsent(saved);
  return c.data?.on ? 'Delas · statistik om signaler och körvyn' : 'Delas inte';
}
export function gpsSummary(saved) {
  const c = readConsent(saved);
  return GPS_LEVELS[c.gps?.level || 'nej'].title;
}
