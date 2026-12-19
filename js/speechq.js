// Kö för talade meddelanden (UI-39). Ren logik utan webbläsar-API:er, testbar i node.
// En släpp-signal avbryts aldrig av annat; info som kommer under den väntar och sägs efteråt.

export const PRIO = { info: 1, release: 2 };

/**
 * Lägger ett meddelande i kön.
 * state = { cur: {text, prio} | null, queue: [{text, prio}] } (högst ett väntande).
 * Returnerar { state, action: 'speak'|'interrupt'|'queue', item }.
 */
export function enqueue(state, item) {
  const cur = state.cur;
  if (!cur) return { state: { cur: item, queue: [] }, action: 'speak', item };
  if (item.prio > cur.prio || (item.prio === PRIO.release && cur.prio === PRIO.release)) {
    // Ny släpp-signal: bara den nyaste gäller, och väntande info kastas (föråldrad).
    return { state: { cur: item, queue: state.queue.filter(q => q.prio >= item.prio && q.prio > PRIO.info) }, action: 'interrupt', item };
  }
  if (cur.prio === PRIO.release) return { state: { cur, queue: [item] }, action: 'queue', item }; // info under släpp: vänta, bara den senaste
  return { state: { cur: item, queue: [] }, action: 'interrupt', item }; // info ersätter info (nyast gäller)
}

/** Anropas när ett yttrande är slut. Ger nästa att säga, eller null. */
export function done(state) {
  const [nxt = null, ...rest] = state.queue;
  return { state: { cur: nxt, queue: rest }, item: nxt };
}

/** Status för svensk röst ur en röstlista: 'found', 'missing' eller 'unknown' (inga röster laddade än). */
export function swedishVoice(voices, gaveUp = false) {
  if (!voices || !voices.length) return gaveUp ? 'missing' : 'unknown';
  return voices.some(v => (v.lang || '').toLowerCase().replace('_', '-').startsWith('sv')) ? 'found' : 'missing';
}

export const voiceStatusText = st =>
  st === 'found' ? 'Svensk röst: hittad'
    : st === 'missing' ? 'Svensk röst: saknas – telefonens standardröst används'
      : st === 'unsupported' ? 'Röst stöds inte – bara ton'
        : 'Svensk röst: söker…';

/** Så länge väntar vi på röstlistan innan en tom lista räknas som "saknas" (UI-39). */
export const VOICE_WAIT_MS = 2000;

/** Behöver ljudet låsas upp? (iOS ger 'interrupted' efter ett samtal.) */
export const audioBlocked = state => state === 'suspended' || state === 'interrupted';
