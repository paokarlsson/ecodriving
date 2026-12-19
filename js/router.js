// Skärmarna följer webbläsarens historik (UI-03), så att Androids bakåtgest
// går en skärm bakåt i stället för att lämna appen. Ren beslutsfunktion;
// app.js sköter pushState/popstate.
//
// Varje historikpost: { app: 1, gen, depth }. gen byts när stacken nollställs,
// så poster från före en avslutad körning/onboarding blir "inaktuella".

/**
 * Vad ett popstate-event ska leda till.
 * skip = backa vidare (inaktuell eller framåtpost), none = inget,
 * guard = stanna kvar (körvyn/förhandsvisning), pop = gå till djupet `to`.
 */
export function popAction(state, { gen, depth, guarded }) {
  if (!state || state.app !== 1 || state.gen !== gen) return { type: 'skip' };
  if (state.depth >= depth) return state.depth > depth ? { type: 'skip' } : { type: 'none' };
  if (guarded) return { type: 'guard' };
  return { type: 'pop', to: state.depth };
}

/** Ny generation för historikposterna. */
export const newGen = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
