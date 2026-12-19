// Ljudsignaler (Web Audio) och röst (Web Speech API).
import { enqueue, done, PRIO, swedishVoice, audioBlocked, VOICE_WAIT_MS } from './speechq.js';

export { PRIO };

let ctx = null;
let stateFn = null;

/** Låser upp ljudet; måste anropas från en knapptryckning (särskilt iOS). */
export function unlockAudio() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (stateFn) ctx.onstatechange = stateFn;
    }
    if (audioBlocked(ctx.state)) ctx.resume();
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance('');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  } catch { /* inget ljud tillgängligt */ }
}

function tone(freq, start, dur, gain = 0.35, type = 'sine') {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t0 = ctx.currentTime + start;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.02);
  g.gain.setValueAtTime(gain, t0 + dur - 0.05);
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export const sounds = {
  /** Släpp gasen: två fallande toner. */
  release() { tone(880, 0, 0.18); tone(660, 0.22, 0.28); },
  /** Pausad (dålig GPS / utanför rutten): låg, lång ton. */
  pause() { tone(220, 0, 0.6, 0.3, 'triangle'); },
  /** Igång igen. */
  resume() { tone(440, 0, 0.12); tone(660, 0.15, 0.12); },
  /** Varning (nedförsbacke). */
  warn() { tone(520, 0, 0.15, 0.3, 'square'); tone(520, 0.25, 0.15, 0.3, 'square'); },
  /** Klart. */
  done() { tone(523, 0, 0.15); tone(659, 0.17, 0.15); tone(784, 0.34, 0.3); },
};

/** AudioContexts läge ('running', 'suspended', 'interrupted' …), eller 'none' innan ljudet låsts upp. */
export function audioState() { return ctx ? ctx.state : 'none'; }
/** Har webbläsaren stängt av ljudet (till exempel iOS efter ett samtal)? Utan AudioContext: nej. */
export function audioNeedsUnlock() { return !!ctx && audioBlocked(ctx.state); }
/** Anropar fn när AudioContexts läge ändras. */
export function onAudioState(fn) {
  stateFn = fn;
  if (ctx) ctx.onstatechange = fn;
}

let svVoice = null;
let voicesFn = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices();
  svVoice = vs.find(v => v.lang && v.lang.toLowerCase().replace('_', '-').startsWith('sv')) || null;
  if (voicesFn) voicesFn();
  return svVoice;
}
/** Anropar fn när röstlistan laddats eller ändrats (Chrome laddar rösterna sent). */
export function onVoices(fn) { voicesFn = fn; }
const loadedAt = Date.now();
/**
 * 'found', 'missing', 'unknown' (söker fortfarande) eller 'unsupported' (ingen talsyntes alls).
 * En tom röstlista räknas som 'missing' när VOICE_WAIT_MS gått utan att rösterna kommit.
 */
export function voiceStatus() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return 'unsupported';
  return swedishVoice(speechSynthesis.getVoices(), Date.now() - loadedAt >= VOICE_WAIT_MS);
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

let q = { cur: null, queue: [] };
function utter(item) {
  const u = new SpeechSynthesisUtterance(item.text);
  u.lang = 'sv-SE';
  if (svVoice || pickVoice()) u.voice = svVoice;
  u.rate = 1.05;
  // Vakten stoppar onerror från ett yttrande som avbrutits med cancel().
  const fin = () => {
    if (q.cur !== item) return;
    const r = done(q);
    q = r.state;
    if (r.item) utter(r.item);
  };
  u.onend = fin;
  u.onerror = fin;
  speechSynthesis.speak(u);
}

/**
 * Säger text. En släpp-signal (PRIO.release) avbryts aldrig av info (Pausad, Ny rutt, Framme);
 * sådan info väntar och sägs efteråt (bara den senaste). Se js/speechq.js.
 */
export function speak(text, prio = PRIO.info) {
  if (!('speechSynthesis' in window)) return;
  try {
    // Skydd om onend aldrig kom (vissa Android): kön är inte fast när rösten tystnat.
    if (q.cur && !speechSynthesis.speaking && !speechSynthesis.pending) q = { cur: null, queue: [] };
    const r = enqueue(q, { text, prio });
    q = r.state;
    if (r.action === 'interrupt') { speechSynthesis.cancel(); utter(r.item); }
    else if (r.action === 'speak') utter(r.item);
  } catch { /* röst stöds inte */ }
}
