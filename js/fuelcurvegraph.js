// B-04: ritar kurvan fart (km/h) mot förbrukning (l/100 km) på en canvas.
// Punkterna kommer från fuelCurve() i js/fuelcurve.js. Färger ur temat (tok).
import { tok } from './theme.js';

/** Canvastypsnitt: minst 14 px, skalat efter telefonens textstorlek (som i speedgraph.js). */
const rootScale = () => { try { return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16; } catch { return 1; } };
const canvasFont = (w, px) => `${w} ${Math.round(Math.max(14, px) * rootScale())}px Jost, system-ui, sans-serif`;

/** pts: [{kmh, l100}] i stigande fart. */
export function drawFuelCurve(canvas, pts) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || !pts?.length) return;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const fg = tok('--fg'), muted = tok('--muted'), line = tok('--line'), accent = tok('--accent');
  const font = canvasFont(400, 14);
  g.font = font;
  const xMax = Math.ceil((pts[pts.length - 1].kmh + 10) / 20) * 20;
  const yMax = Math.max(5, Math.ceil(Math.max(...pts.map(p => p.l100)) / 5) * 5);
  // Skalsiffror på en rad under x-axeln, enheten 'km/h' på en egen rad under dem (högerställd),
  // så att ingen skalsiffra behöver hoppas över på smala skärmar.
  const lh = Math.round(18 * rootScale());
  const padL = Math.ceil(g.measureText('40').width) + 10;
  const padR = Math.max(10, Math.ceil(g.measureText(String(xMax)).width / 2) + 2);
  const padT = 26, padB = 4 + lh + lh;
  const pw = w - padL - padR, ph = h - padT - padB;
  const X = kmh => padL + kmh / xMax * pw, Y = l => padT + ph - l / yMax * ph;
  // rutnät och skalor
  g.strokeStyle = line; g.lineWidth = 1; g.fillStyle = muted;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let l = 0; l <= yMax; l += 5) {
    g.beginPath(); g.moveTo(padL, Y(l)); g.lineTo(w - padR, Y(l)); g.stroke();
    g.fillText(String(l), padL - 6, Y(l));
  }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (let k = 0; k <= xMax; k += 20) {
    g.beginPath(); g.moveTo(X(k), padT); g.lineTo(X(k), padT + ph); g.stroke();
    if (k > 0) g.fillText(String(k), X(k), padT + ph + 4);
  }
  // axeletiketter
  g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = fg;
  g.fillText('l/100 km', 2, 2);
  g.textAlign = 'right'; g.textBaseline = 'top';
  g.fillText('km/h', w - 2, padT + ph + 4 + lh);
  // kurvan
  g.strokeStyle = accent; g.lineWidth = 3; g.lineJoin = 'round';
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(X(p.kmh), Y(p.l100)) : g.moveTo(X(p.kmh), Y(p.l100))));
  g.stroke();
  g.fillStyle = accent;
  for (const p of pts) { g.beginPath(); g.arc(X(p.kmh), Y(p.l100), 4, 0, Math.PI * 2); g.fill(); }
}
