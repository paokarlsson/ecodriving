// Släppsignalens livscykel (UI-18): 'Släpp nu' står kvar tills föraren
// släpper (pedal eller GPS), upprepas en gång efter 3 s och kvitteras.
// Ren modul utan DOM och utan Date.now: tiden (ms) skickas in.

export const CUE = Object.freeze({ lateMs: 3000, maxMs: 8000, ackMs: 4000, missMs: 4000 });

/** Ny signal för målet id. now i ms; frozen = fast fas (testkrok/förhandsvisning). */
export const newCue = (now, frozen = null, id = null) => ({ id, t0: now, state: 'waiting', at: null, repeated: false, frozen });

/** Föraren släppte (pedal eller GPS) eller inte (fönstret gick ut). Påverkar bara en väntande signal. */
export function resolveCue(cue, followed, now) {
  if (!cue || cue.state !== 'waiting') return cue;
  return { ...cue, state: followed ? 'followed' : 'missed', at: now };
}

/** Fasen just nu: 'release' | 'late' | 'ack' | 'missed' | null */
export function cuePhase(cue, now) {
  if (!cue) return null;
  if (cue.frozen) return cue.frozen;
  if (cue.state === 'followed') return now - cue.at < CUE.ackMs ? 'ack' : null;
  if (cue.state === 'missed') return now - cue.at < CUE.missMs ? 'missed' : null;
  const dt = now - cue.t0;
  if (dt >= CUE.maxMs) return now - (cue.t0 + CUE.maxMs) < CUE.missMs ? 'missed' : null; // tak ca 8 s
  return dt >= CUE.lateMs ? 'late' : 'release';
}

/** Ljudet upprepas en gång, när 3 s har gått utan reaktion. */
export const shouldRepeat = (cue, now) => !!cue && !cue.frozen && cue.state === 'waiting' && !cue.repeated
  && now - cue.t0 >= CUE.lateMs && now - cue.t0 < CUE.maxMs;

/** Text och klass för kvittobrickan. o = follow-händelsen ({ byPedal, afterS }). */
export function cueBadge(phase, { byPedal, afterS } = {}) {
  if (phase === 'missed') return { text: 'Gasen släpptes inte', cls: 'muted' };
  if (phase !== 'ack') return null;
  if (byPedal && afterS != null) {
    const late = afterS > 2;
    return { text: `${late ? '' : '✓ '}Gas släppt efter ${afterS.toFixed(1).replace('.', ',')} s`, cls: late ? 'late' : '' };
  }
  return { text: '✓ Rullar', cls: '' };
}

/** 'Släpp nu' visas i faserna release och late. */
export const cueFresh = p => p === 'release' || p === 'late';
