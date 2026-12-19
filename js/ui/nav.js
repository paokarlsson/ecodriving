// Navigering. Skärmstacken följer webbläsarens historik (router.js), så att
// bakåtgesten går en skärm bakåt i stället för att lämna appen (UI-03).
// Inga sidoeffekter vid import (UI-33).
import { popAction, newGen } from '../router.js';

const stack = [];
let gen = newGen();
let ctx = null;
let current = null;   // skärmen som visas nu (för leave)
const hstate = () => ({ app: 1, gen, depth: stack.length - 1 });

/** Posten i screens kan vara en enter-funktion eller { enter, leave } (ren). */
export function hooks(entry) {
  if (typeof entry === 'function') return { enter: entry, leave: null };
  return { enter: entry?.enter || null, leave: entry?.leave || null };
}

/** Visar skärmen id (gemensamt för show och bakåt). Skärmen som lämnas får leave först. */
function render(id) {
  if (current && current !== id) hooks(ctx.screens[current]).leave?.(id);
  current = id;
  ctx.beforeRender(id);
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
  hooks(ctx.screens[id]).enter?.();
}
export function show(id, { replace = false } = {}) {
  const first = !stack.length;
  if (replace && stack.length) stack[stack.length - 1] = id;
  else if (stack[stack.length - 1] !== id) stack.push(id);
  else replace = true;  // samma skärm: ingen ny historikpost
  (first || replace ? history.replaceState : history.pushState).call(history, hstate(), '');
  window.scrollTo(0, 0);
  render(id);
}
/** Nollställ stacken (efter onboarding/körning): gamla historikposter blir inaktuella. */
export function resetTo(id) { gen = newGen(); stack.length = 0; show(id); }
/** Appens egna tillbaka-knappar går via historiken så att stack och historik följs åt. */
export function back() {
  if (stack.length <= 1) return;
  if (history.state?.app === 1 && history.state.gen === gen) history.back();
  else popTo(stack.length - 2);
}
function popTo(depth) {
  stack.length = Math.max(1, depth + 1);
  render(stack[stack.length - 1]);
}
/** Antal skärmar i stacken. */
export const depth = () => stack.length;

/**
 * ctx: { screens: { id: enter | { enter, leave } }, beforeRender(id), guarded(), onGuard() } från app.js.
 * leave(nyttId) anropas på skärmen som lämnas, före beforeRender.
 * Binder bakåtgesten (popstate) och knapparna med data-back.
 */
export function init(c) {
  ctx = c;
  window.addEventListener('popstate', e => {
    const a = popAction(e.state, { gen, depth: stack.length - 1, guarded: ctx.guarded() });
    if (a.type === 'skip') history.back();
    else if (a.type === 'guard') {
      history.pushState(hstate(), '');
      ctx.onGuard();
    } else if (a.type === 'pop') popTo(a.to);
  });
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', back));
}
