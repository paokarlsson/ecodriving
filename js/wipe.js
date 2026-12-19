// Radera allt i telefonen (UI-10): vilka localStorage-nycklar som tas bort och
// frågan som visas. Ren modul utan sidoeffekter; app.js gör själva raderingen.

/** Raderingsnycklarna för det som har skickats till utvecklaren sparas, så att det går att ta bort det från servern efteråt. */
export const KEEP_KEYS = ['bromsfri.shared'];

/** Nycklar som Radera allt tar bort: allt med prefixet utom raderingsnycklarna (om något har delats). */
export function keysToWipe(keys, { keepShared = true } = {}) {
  return keys.filter(k => k.startsWith('bromsfri.') && !(keepShared && KEEP_KEYS.includes(k)));
}

export const WIPE_QUESTION = 'Radera körningar och rådata (GPS-spår och sensordata), inlärd rullning, favoriter och inställningar från telefonen? Det går inte att ångra.';
