// OBD-kortet under Inställningar → OBD-dosa. Inga sidoeffekter vid import (UI-33).
// Anslutningen (obdLink) och körningens OBD-data ligger kvar i app.js och kommer in via ctx.
import { bleSupported } from '../obd.js';

let ctx = null;

const PROTOCOLS = {
  1: 'SAE J1850 PWM', 2: 'SAE J1850 VPW', 3: 'ISO 9141-2', 4: 'ISO 14230-4 (KWP)', 5: 'ISO 14230-4 (KWP, snabb)',
  6: 'CAN 11 bit, 500 kbit/s', 7: 'CAN 29 bit, 500 kbit/s', 8: 'CAN 11 bit, 250 kbit/s', 9: 'CAN 29 bit, 250 kbit/s', A: 'SAE J1939',
};
export const protocolName = p => (p ? PROTOCOLS[p.replace(/^A(?=.)/, '').toUpperCase()] || p : '–');
const PEDAL_NAME = { 0x5a: 'gaspedal (relativ)', 0x49: 'gaspedal', 0x45: 'gasspjäll (relativt)', 0x11: 'gasspjäll' };

/** UI-32: vad kortet visar. ble = Web Bluetooth finns, saved = sparad dosa, state = obdLink.state. */
export function obdCardMode({ ble, saved, state }) {
  if (!ble) return 'unsupported';
  const busy = state === 'connecting' || state === 'testing';
  return state === 'connected' ? 'on' : busy ? 'busy' : saved ? 'saved' : 'new';
}

/** Sidans enter. Gör ingenting före init. */
export function enter() { renderCard(); }

/** OBD-kortet under Inställningar → OBD-dosa (och statusraden på huvudsidan). Gör ingenting före init. */
export function renderCard() {
  if (!ctx) return;
  const { $, esc, store, obdLink, obd } = ctx;
  ctx.renderObdRow();
  if (!$('obd-card')) return;
  const saved = store.obd;
  const st = obdLink.state;
  const info = obdLink.session?.info;
  const cm = obdCardMode({ ble: bleSupported(), saved, state: st });
  // UI-32: utan Web Bluetooth (alla iPhone) går ingen dosa att ansluta: bara en neutral rad
  $('obd-card').classList.toggle('unsupported', cm === 'unsupported');
  if (cm === 'unsupported') {
    $('obd-card').classList.remove('off');
    $('obd-dot').className = 'obd-dot';
    $('obd-title').textContent = 'Kräver Chrome på Android';
    $('obd-sub').textContent = 'Safari och andra webbläsare på iPhone saknar Bluetooth för webbsidor. Utan dosa används GPS.';
    for (const id of ['obd-steps', 'obd-test', 'obd-live', 'obd-auto-row', 'obd-connect', 'obd-retest', 'obd-disconnect', 'obd-hint']) $(id).hidden = true;
    $('obd-forget').hidden = !saved;
    return;
  }
  const busy = cm === 'busy';
  const on = cm === 'on';
  $('obd-hint').hidden = false;
  $('obd-card').classList.toggle('off', cm === 'new');
  $('obd-dot').className = 'obd-dot ' + (on ? 'on' : busy || st === 'lost' ? 'busy' : '');
  const name = saved?.name || obdLink.device?.name || 'OBD-dosa';
  // B-02: 'lost' före första anslutningen = dosan har ingen ström än (tändningen av), inte tappad
  const waiting = st === 'lost' && !obdLink.wasConnected;
  $('obd-title').textContent = on ? `${name} · ansluten`
    : busy ? `${name} · ${st === 'testing' ? 'testar vad bilen redovisar…' : 'ansluter…'}`
    : waiting ? `${name} · väntar på tändningen`
    : st === 'lost' ? `${name} · tappad, försöker igen`
    : saved ? `${name} · inte ansluten` : 'Ingen dosa ansluten';
  $('obd-sub').textContent = on ? rateText()
    : waiting ? 'Ansluter av sig själv när tändningen slås på.'
    : obdLink.error && !busy ? obdLink.error
    : saved && st === 'off' && saved.auto && !saved.manualOff && obd.known ? 'Ansluter av sig själv när tändningen slås på.'
    : saved ? 'Slå på tändningen och tryck på Anslut.'
    : 'Med en OBD-dosa (Bluetooth 4.0/BLE) läser appen gaspedalen, farten och varvtalet direkt från bilen. Utan dosa används GPS som förut.';
  $('obd-steps').hidden = !!saved || on || busy;

  const test = $('obd-test');
  test.hidden = !info && !busy;
  if (!test.hidden) {
    const sup = info?.supported || new Set();
    const has = pid => sup.has(pid);
    const rows = busy && !info?.supported?.size ? [['…', obd.step === 'protokoll' ? 'Letar bilens protokoll' : 'Startar dosan', '']] : [
      ['yes', 'Dosa', info?.version || '–'],
      ['yes', 'Protokoll', protocolName(info?.protocol)],
      [has(0x0d) ? 'yes' : 'no', 'Fart', has(0x0d) ? 'finns' : 'saknas, GPS används'],
      [has(0x0c) ? 'yes' : 'no', 'Varvtal', has(0x0c) ? 'finns' : 'saknas'],
      [info?.pedalPid != null ? 'yes' : 'no', 'Gaspedal', info?.pedalPid != null ? PEDAL_NAME[info.pedalPid] : 'saknas, GPS används'],
      [has(0x5e) || has(0x10) ? 'yes' : 'no', 'Bränsle', has(0x5e) ? 'bränsleflöde' : has(0x10) ? 'räknas ur luftflödet' : 'saknas'],
      [has(0x03) ? 'yes' : 'no', 'Avstängt bränsle', has(0x03) ? 'syns' : 'syns inte, motorbroms uppskattas'],
    ];
    test.innerHTML = rows.map(([m, k, v]) => `<li><span class="mark ${m}">${m === 'yes' ? '✓' : m === 'no' ? '–' : '…'}</span><span>${esc(k)}</span><span class="v">${esc(v)}</span></li>`).join('');
  }
  $('obd-live').hidden = !on;
  $('obd-auto-row').hidden = !saved;
  $('obd-auto').checked = !!saved?.auto;
  $('obd-connect').hidden = on || busy;
  $('obd-connect').textContent = saved ? 'Anslut' : 'Anslut OBD-dosa';
  $('obd-retest').hidden = !on;
  $('obd-disconnect').hidden = !on && st !== 'lost';
  $('obd-forget').hidden = !saved;
  $('obd-hint').textContent = 'Fungerar i Chrome på Android. Dosan ska inte parkopplas i telefonens Bluetooth-inställningar.';
  if (on) renderLive();
}

function rateText() {
  const rate = ctx.obd.last?.rate;
  return rate ? `${rate.toFixed(1).replace('.', ',')} avläsningar per sekund` : 'Läser…';
}

/** Livevärdena i kortet. Gör ingenting före init. */
export function renderLive() {
  if (!ctx) return;
  const { $, esc, obd } = ctx;
  const s = obd.last;
  if (!s || $('obd-live').hidden) return;
  $('obd-sub').textContent = rateText();
  $('obd-kmh').textContent = s.kmh != null ? `${Math.round(s.kmh)} km/h` : '–';
  $('obd-rpm').textContent = s.rpm != null ? `${Math.round(s.rpm).toLocaleString('sv-SE')} rpm` : '–';
  $('obd-pedal').textContent = s.pedal != null ? `${Math.round(s.pedal)} %` : '–';
  const bar = $('obd-pedalbar');
  bar.style.width = `${s.pedal ?? 0}%`;
  bar.className = s.released ? 'released' : '';
  $('obd-coolant').textContent = s.coolant != null ? `${Math.round(s.coolant)} °C` : '–';
  $('obd-load').textContent = s.load != null ? `${Math.round(s.load)} %` : '–';
  const other = Object.entries(s.other || {}).filter(([k]) => k !== 'coolantC' && k !== 'loadPct').sort(([a], [b]) => a.localeCompare(b));
  $('obd-other-n').textContent = other.length ? `(${other.length} värden)` : '(läses…)';
  if ($('obd-other-box').open) {
    $('obd-other').innerHTML = other.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === 'number' ? v.toLocaleString('sv-SE', { maximumFractionDigits: 2 }) : v)}</dd>`).join('');
  }
}

/** ctx: { $, esc, store, obdLink, obd, pickAndConnectObd, clearObdManualOff, renderObdRow } */
export function init(c) {
  ctx = c;
  const { $, store, obdLink, obd } = c;
  $('obd-connect').addEventListener('click', () => {
    if (obdLink.device && store.obd && obdLink.device.id === store.obd.id) {
      obd.step = null;
      c.clearObdManualOff();
      obdLink.connect(obdLink.device).catch(() => renderCard());
    } else c.pickAndConnectObd();
  });
  $('obd-retest').addEventListener('click', () => {
    const dev = obdLink.device;
    obdLink.disconnect();
    obd.step = null;
    if (dev) obdLink.connect(dev).catch(() => renderCard());
  });
  // Koppla från stoppar den automatiska anslutningen tills föraren ansluter själv igen (B-02)
  $('obd-disconnect').addEventListener('click', () => {
    if (store.obd) store.obd = { ...store.obd, manualOff: true };
    obdLink.disconnect();
  });
  $('obd-forget').addEventListener('click', async () => {
    const dev = obdLink.device;
    obdLink.disconnect();
    try { await dev?.forget?.(); } catch { /* stöds inte */ }
    store.obd = null;
    obd.last = null;
    obdLink.session = null;
    obdLink.error = null;
    renderCard();
  });
  $('obd-auto').addEventListener('change', e => {
    if (store.obd) store.obd = { ...store.obd, auto: e.target.checked };
  });
}
