// UI-19: körlägena i färgsystemet. Ett läge per körskärm (data-state på #drive),
// som ring, block, tidslinje, karta och släppvyer tar färgen från.
// Ren logik, testas i Node.

export const STATES = Object.freeze(['fri', 'snart', 'slapp', 'rulla', 'paus', 'framme']);

/** Körläget i färgsystemet. ins: {mode, urgent} från instruction(). */
export function driveState(ins) {
  switch (ins?.mode) {
    case 'approach': return 'snart';
    case 'coasting': return ins.urgent ? 'slapp' : 'rulla';
    case 'paused': return 'paus';
    case 'arrived': return 'framme';
    default: return 'fri';   // free, okänt och null
  }
}

/** CSS-variabeln för ett läge (används av canvas-vyerna). Paus och framme är neutrala. */
export function modeToColor(state) {
  return {
    fri: '--state-fri', snart: '--state-snart', slapp: '--state-slapp', rulla: '--state-rulla', over: '--state-over',
  }[state] || '--muted';
}
