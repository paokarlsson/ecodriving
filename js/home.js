// Hemskärmen (UI-27): när kortet "Prova en simulerad körning" visas och vilken
// testväg det startar. Ren modul utan sidoeffekter; app.js ritar.

/** Kortet "Prova en simulerad körning" visas bara på en helt tom hemskärm. */
export function showTryCard({ favorites = [], recents = [], drivenOnce = false } = {}) {
  return !drivenOnce && !favorites.length && !recents.length;
}

/** Kortaste simuleringsrutten (minst km, vid lika: minst min). null om listan är tom/ogiltig. */
export function shortestSimRoute(index) {
  if (!Array.isArray(index) || !index.length) return null;
  return index.filter(r => r && Number.isFinite(r.km))
    .sort((a, b) => a.km - b.km || (a.min ?? 0) - (b.min ?? 0))[0] ?? null;
}
