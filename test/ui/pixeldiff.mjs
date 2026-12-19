// Pixeljämförelse för test/ui/visual.spec.mjs. Funktionen är självständig (inga
// referenser utanför kroppen), så att den kan skickas in i sidan som text.

/**
 * Jämför två RGBA-buffertar lika stora (w x h). En pixel räknas som avvikande
 * om någon kanal skiljer mer än tol. mask: grå bakgrund, röda avvikelser.
 * Utöver andelen i hela bilden räknas avvikelserna per ruta om block x block
 * pixlar; worst är rutan med störst andel ({x, y, w, h, count, ratio}), så att
 * en liten kontroll som flyttas eller försvinner (till exempel ✕) märks fast
 * den är en liten del av hela bilden.
 */
export function pixelDiff(a, b, w, h, { tol = 16, block = 32 } = {}) {
  if (a.length !== b.length || a.length !== w * h * 4) return { ratio: 1, count: w * h, sizeMismatch: true, mask: null, worst: null };
  const mask = new Uint8ClampedArray(a.length);
  const bw = Math.ceil(w / block), bh = Math.ceil(h / block);
  const blocks = new Uint32Array(bw * bh);
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    const bad = Math.abs(a[i] - b[i]) > tol || Math.abs(a[i + 1] - b[i + 1]) > tol
      || Math.abs(a[i + 2] - b[i + 2]) > tol || Math.abs(a[i + 3] - b[i + 3]) > tol;
    if (bad) {
      count++; mask[i] = 255; mask[i + 3] = 255;
      const p = i >> 2;
      blocks[Math.floor(Math.floor(p / w) / block) * bw + Math.floor((p % w) / block)]++;
    } else { mask[i] = mask[i + 1] = mask[i + 2] = a[i + 1] >> 2; mask[i + 3] = 255; }
  }
  let worst = null;
  for (let k = 0; k < blocks.length; k++) {
    if (!blocks[k]) continue;
    const x = (k % bw) * block, y = Math.floor(k / bw) * block;
    const cw = Math.min(block, w - x), ch = Math.min(block, h - y);
    const ratio = blocks[k] / (cw * ch);
    if (!worst || ratio > worst.ratio) worst = { x, y, w: cw, h: ch, count: blocks[k], ratio };
  }
  return { ratio: count / (w * h), count, sizeMismatch: false, mask, worst };
}

/** Högsta tillåtna andel avvikande pixlar i hela bilden (0,5 %). */
export const MAX_RATIO = 0.005;

/** Högsta tillåtna andel avvikande pixlar i en ruta om 32 x 32 (10 %). */
export const MAX_BLOCK_RATIO = 0.1;
