// Kontrast enligt WCAG 2.x, och färgvariabler ur css/app.css (UI-08).

/** Relativ luminans för en färg som "#RRGGBB". */
export function luminance(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Kontrastförhållandet mellan två färger (1–21). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function block(cssText, selector) {
  const i = cssText.indexOf(`${selector} {`);
  if (i < 0) return '';
  return cssText.slice(i, cssText.indexOf('}', i));
}

/**
 * Färgvariablerna (--x: #hex) i ett block, ":root" eller ':root[data-theme="dark"]'.
 * Det mörka temat ärver de ljusa värden som inte sätts där.
 */
export function cssVars(cssText, selector = ':root') {
  const read = sel => {
    const out = {};
    for (const m of block(cssText, sel).matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)) out[m[1]] = m[2];
    return out;
  };
  return selector === ':root' ? read(':root') : { ...read(':root'), ...read(selector) };
}
