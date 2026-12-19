// UI-43: textnivå ur rotens teckenstorlek ('' = normal, 'l' ≈150 %, 'xl' ≈200 %).
// Media queries i em räknas från standardstorleken och ser inte html{font-size:200%},
// så körvyns regler för stor text hänger på attributet data-text på <html>.

/** Textnivå för rotens teckenstorlek i px. NaN och 0 räknas som standard. */
export function textTier(rootPx, base = 16) {
  const s = (Number(rootPx) || base) / base;
  return s >= 1.75 ? 'xl' : s >= 1.3 ? 'l' : '';
}

/** Sätter data-text="l|xl" på <html> (eller tar bort det). Skriver bara vid ändring. */
export function applyTextTier(doc = globalThis.document) {
  if (!doc) return '';
  const de = doc.documentElement;
  const view = doc.defaultView || globalThis;
  const t = textTier(parseFloat(view.getComputedStyle(de).fontSize));
  if (t) { if (de.dataset.text !== t) de.dataset.text = t; } else if (de.dataset.text) delete de.dataset.text;
  return t;
}
