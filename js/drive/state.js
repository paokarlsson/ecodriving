// UI-33: körningens tillstånd (driveSession) och körvyns UI-tillstånd (driveUi).
// Ren modul utan DOM. Objekten skapas en gång i app.js och byts aldrig ut;
// nollställningen när en körning startar/slutar sker fält för fält i app.js.

/** Fält som hör till en körning: motor, sensorer, logg, signaler och simulering. */
export const SESSION_KEYS = Object.freeze([
  'engine', 'baseModel', 'liveAdj', 'log', 'logSavedAt', 'raw', 'meter', 'lastObs', 'obsWall', 'tracker',
  'curveLog', 'sim', 'free', 'saving', 'coast', 'coastStart', 'coastFound', 'coastUsed',
  'fuelModel', 'fuelL', 'fuelKnown', 'fuelNow', 'fuelCutKnown', 'ebrakeM',
  'elev', 'elevT', 'elevKmh', 'elevGrade', 'altTrail', 'trail', 'gtrail', 'stops',
  'rerouting', 'lastReroute', 'rerouteTries', 'gpsState', 'gpsWall', 'gpsStart',
  'obdOther', 'obdPrevT', 'obdUsed', 'signalLog', 'reactions', 'pedalHist', 'gasHist', 'gasLearnT',
  'accRatios', 'accWarned', 'speedHist', 'graph', 'cue', 'cueClock', 'lastReleaseT', 'badge', 'compass',
  'spoken', 'spokenT0', 'spokenPending',
]);

/** Fält som hör till körvyn: förhandsvisning, pennläge, helskärm, låsningar, senaste vy och ljud av. */
export const UI_KEYS = Object.freeze([
  'preview', 'previewPlan', 'previewProfile', 'editing', 'focus', 'locks', 'lastView', 'view', 'truck',
  'blockSub', 'gfieldKey', 'instrH', 'showMap', 'bigLayout', 'brakeTxt', 'muted',
]);

/** Samma startvärden som det tidigare gemensamma drive-objektet. */
export function createDriveSession() {
  return {
    engine: null, stops: [], compass: null,
    rerouting: false, lastReroute: 0, rerouteTries: 0, trail: [], coastStart: null, cue: null, lastObs: null,
  };
}

/** muted lever vidare mellan körningar. */
export function createDriveUi() {
  return { muted: false };
}
