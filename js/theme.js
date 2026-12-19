// Canvasfärger läses ur CSS-variablerna (UI-35). Reservvärdena är det ljusa temat
// och ska stämma med :root i css/app.css (test/tokens.test.mjs kontrollerar det).
// Hex-värden i JS finns bara här.

/** Måltyp → färgvariabel (kartans prickar och teckenförklaring). */
export const KIND_VAR = {
  traffic_signals: '--kind-signals', stop: '--kind-stop', give_way: '--kind-give-way',
  roundabout: '--kind-roundabout', curve: '--kind-curve', limit: '--kind-limit', end: '--kind-end',
};

export const LIGHT = {
  '--bg': '#F4EDE1', '--surface': '#E7D9C2', '--fg': '#241C14', '--muted': '#5B4A38', '--line': '#CDBB9C',
  '--accent': '#9C3B1B', '--route': '#5B4A38', '--route-done': '#CDBB9C', '--release': '#C4562F', '--danger': '#9C3B1B',
  '--zone-green': '#4F5D36', '--state-fri': '#4F5D36', '--state-snart': '#8A6410', '--state-slapp': '#C4562F',
  '--state-rulla': '#2E353B', '--state-over': '#C4562F', '--c-paper': '#F4EDE1',
  '--sign-bg': '#F4EDE1', '--sign-ring': '#C4562F', '--sign-ink': '#241C14', '--sign-yellow': '#D6A029',
  '--kind-signals': '#8A8278', '--kind-stop': '#C4562F', '--kind-give-way': '#D6A029', '--kind-roundabout': '#8C5A36',
  '--kind-curve': '#4F5D36', '--kind-limit': '#5B4A38', '--kind-end': '#CDBB9C',
};

/** Läser variabler ur dokumentets beräknade stil (läses om vid varje ritning). */
export function domGetter() {
  try {
    const cs = getComputedStyle(document.documentElement);
    return n => cs.getPropertyValue(n).trim();
  } catch { return () => ''; }
}

/** Färgen för en variabel; get = namn → värde (DOM i webbläsaren, cssVars i test). */
export function tok(name, get = domGetter()) {
  return get(name) || LIGHT[name] || '#888';
}

/** Rotens teckenstorlek / 16 (telefonens textstorlek, UI-43); 1 utan DOM. */
export const rootScale = () => { try { return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16; } catch { return 1; } };
/** Canvastypsnitt som följer textstorleken (UI-43), utan golv: vid 100 % exakt px. */
export const scaledFont = (w, px) => `${w} ${Math.round(px * rootScale())}px Jost, system-ui, sans-serif`;

/** Färgen för en måltyp; okänd typ får --muted. */
export const kindColor = (kind, get) => tok(KIND_VAR[kind] || '--muted', get);
