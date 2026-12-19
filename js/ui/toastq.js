// Kö för toasten (UI-15). Ren logik utan DOM; app.js står för DOM och timers.
export const DEFAULT_MS = 4000;
export const MAX_QUEUE = 3;

/**
 * Både den gamla signaturen (msg, isErr, ms, action) och den nya (msg, { err, ms, action }).
 * action = { label, fn } eller { label, onClick }. Fel ligger kvar tills de trycks bort (sticky), utom med
 * sticky: false för fel som appen själv försöker igen med eller går förbi (då försvinner de efter ms).
 */
export function normalize(msg, a, ms, action) {
  const o = (a && typeof a === 'object') ? a : { err: !!a, ms, action };
  const act = o.action ? { label: o.action.label, fn: o.action.fn || o.action.onClick } : null;
  const err = !!o.err;
  return { msg: String(msg), err, action: act, ms: o.ms ?? DEFAULT_MS, sticky: o.sticky ?? err };
}

/** state = { cur, queue }. Returnerar nytt state och om det som visas ska ritas om (changed). */
export function push(state, item) {
  const { cur, queue } = state;
  if (!cur || cur.msg === item.msg) return { cur: item, queue: queue.filter(x => x.msg !== item.msg), changed: true };
  const q = queue.filter(x => x.msg !== item.msg);
  // Info går före ett kvarliggande fel; felet kommer tillbaka efteråt.
  if (cur.sticky && !item.sticky) return { cur: item, queue: trim([cur, ...q]), changed: true };
  q.push(item);
  return { cur, queue: trim(q), changed: false };
}

/** Högst MAX_QUEUE väntar; äldsta info släpps först, fel sist. */
function trim(q) {
  while (q.length > MAX_QUEUE) {
    const i = q.findIndex(x => !x.sticky);
    q.splice(i < 0 ? 0 : i, 1);
  }
  return q;
}

/** Timern för cur gick ut eller cur trycktes bort: visa nästa. */
export function next(state) {
  const [cur = null, ...queue] = state.queue;
  return { cur, queue, changed: true };
}

/** Vid skärmbyte: släpp Ångra-toaster (åtgärd utan fel), både den som visas och de som väntar. */
export function dropScreenScoped(state) {
  const keep = x => !(x.action && !x.err);
  const queue = state.queue.filter(keep);
  return (state.cur && !keep(state.cur)) ? next({ queue }) : { cur: state.cur, queue, changed: false };
}

/**
 * Nederkant (px från botten) så att toasten ligger ovanför skärmens .actions när de syns.
 * null: lägg toasten överst, för .actions finns men ligger nedanför skärmen, och toasten nertill skulle
 * täcka knappar mitt i innehållet (t.ex. Starta simulering på Hem i liggande läge).
 */
export function toastBottom({ viewportH, actionsTop = null, base = 18, gap = 8, minTop = 72 }) {
  if (actionsTop == null || actionsTop < minTop) return base;
  if (actionsTop >= viewportH) return null;
  return Math.max(base, Math.round(viewportH - actionsTop + gap));
}
