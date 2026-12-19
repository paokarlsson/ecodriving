// Inställningars undersidor: Fordon, Ljud, Körstil, Avancerat och tema. Inga sidoeffekter vid import (UI-33).
import { curveWord, resetStyle, isStyleDefault } from '../settingsummary.js';
import { describeModel } from '../calibration.js';
import { unlockAudio, sounds, speak, PRIO, voiceStatus, onVoices } from '../audio.js';
import { voiceStatusText, VOICE_WAIT_MS } from '../speechq.js';
import { releaseMessage } from '../drive.js';
import { isTruck, VEHICLE_KINDS, VEHICLE_NAMES, THEMES, TRUCK } from '../profiles.js';
import { FuelModel } from '../fuelmodel.js';
import { choiceGroup, confirmButton } from '../ui/components.js';
import { SPEED_COST, speedCost, speedCostText, speedCostSource, speedCostShown } from '../speedcost.js';

let ctx = null;
/** Vald fart i "Vad kostar farten?" (B-05). */
let costKmh = SPEED_COST.defaultKmh;

/** Ljud. Gör ingenting före init. */
export function enterSound() {
  if (!ctx) return;
  ctx.$('set-voice').checked = ctx.store.settings.voice;
  renderVoiceStatus();
}

/** Visar om telefonen har en svensk röst (UI-39). */
let voiceRetry = 0;
function renderVoiceStatus() {
  if (!ctx) return;
  const st = voiceStatus();
  ctx.$('set-voice-status').textContent = voiceStatusText(st);
  // Utan voiceschanged (t.ex. inga röster installerade) frågar vi igen när väntetiden gått,
  // så att texten blir "saknas" i stället för "söker…" för alltid.
  if (st === 'unknown' && !voiceRetry) {
    voiceRetry = setTimeout(() => { voiceRetry = 0; renderVoiceStatus(); }, VOICE_WAIT_MS + 100);
  }
}

/** Testfrasen är samma som under körning: "Släpp gasen, kurva 25". */
export const TEST_PHRASE = releaseMessage({ target: { kind: 'curve', v: 25 / 3.6 } });

/** Körstil. Gör ingenting före init. */
export function enterStyle() {
  if (!ctx) return;
  const s = ctx.store.settings;
  bindRange('set-margin', 'marginS', v => `${v.toFixed(1).replace('.', ',')} s`, s);
  bindGForce(s, 'set-alat', 'aLat');
  bindRange('set-giveway', 'giveWayKmh', v => `${v} km/h`, s);
  bindRange('set-rb', 'roundaboutKmh', v => `${v} km/h`, s);
  ctx.$('set-style-reset').disabled = isStyleDefault(s);
}

/** Avancerat. Gör ingenting före init. */
export function enterAdv() {
  if (!ctx) return;
  renderCoastShow();
  const p = ctx.profile();
  ctx.$('set-coast-title').textContent = isTruck(p) ? 'Lastbilens rullning' : p.vehicle.kind === 'ovriga' ? 'Fordonets rullning' : 'Bilens rullning';
}

/** Komfort i kurvor visas i g men sparas som m/s². */
function bindGForce(s, id, key) {
  const { $, store } = ctx;
  const input = $(id), out = $(id + '-out');
  const label = g => `${g.toFixed(2).replace('.', ',')} g · ${curveWord(g)}`;
  const g0 = s[key] / 9.81;
  input.value = g0.toFixed(2);
  out.textContent = label(g0);
  input.oninput = () => {
    const g = Number(input.value);
    out.textContent = label(g);
    store.settings = { ...store.settings, [key]: Math.round(g * 9.81 * 100) / 100 };
    $('set-style-reset').disabled = false;
  };
}

function bindRange(id, key, fmt, s) {
  const { $, store } = ctx;
  const input = $(id), out = $(id + '-out');
  input.value = s[key];
  out.textContent = fmt(Number(s[key]));
  input.oninput = () => {
    const v = Number(input.value);
    out.textContent = fmt(v);
    store.settings = { ...store.settings, [key]: v };
    $('set-style-reset').disabled = false;
  };
}

function renderCoastShow() {
  const { $, model, coastStats } = ctx;
  const m = model(), st = coastStats();
  const fmt = x => x.toFixed(3).replace('.', ',');
  const learned = st.segments
    ? `Inlärt av ${st.segments} rullningar.`
    : 'Inga inlärda rullningar ännu – typvärden används.';
  $('set-coast-show').textContent = `${learned} ${describeModel(m)}.`;
  $('set-coast-show').title = `A = ${fmt(m.A)} m/s², C = ${m.C.toFixed(5).replace('.', ',')} 1/m`;
}

/** Fordon: byts med ett tryck. Lastbilen har vikt, släp och högsta fart. Gör ingenting före init. */
export function enterVehicle() {
  if (!ctx) return;
  const { $, profile, saveProfile, vehicleArt, pillGroup } = ctx;
  const p = profile();
  $('set-vehicle').innerHTML = VEHICLE_KINDS.map(k => `
    <button class="vrow" role="radio" aria-checked="${k === p.vehicle.kind}" data-v="${k}">
      <span>${VEHICLE_NAMES[k]}</span>${vehicleArt(k, 'art')}
      <span class="dot"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></span>
    </button>`).join('');
  const truck = isTruck(p);
  $('set-truck').hidden = !truck;
  renderSpeedCost();
  if (!truck) return;
  $('set-weight').value = p.vehicle.weightT;
  $('set-weight-out').textContent = `${String(p.vehicle.weightT).replace('.', ',')} t`;
  $('set-trailer').checked = p.vehicle.trailer;
  pillGroup($('set-maxkmh'), TRUCK.maxKmhChoices.map(k => [k, `${k} km/h`]), p.vehicle.maxKmh,
    k => { saveProfile({ ...profile(), vehicle: { ...profile().vehicle, maxKmh: k } }); }, enterVehicle);
}

/** B-05: vad det sparar att köra 10 km/h långsammare och kostar att köra 10 km/h fortare. */
function renderSpeedCost() {
  const { $, store, model, profile, pillGroup } = ctx;
  const p = profile();
  const max = isTruck(p) ? p.vehicle.maxKmh : null;
  const choices = SPEED_COST.choices.filter(k => max == null || k <= max);
  if (!choices.includes(costKmh)) costKmh = choices[choices.length - 1];
  pillGroup($('set-speedcost-kmh'), choices.map(k => [k, `${k} km/h`]), costKmh, k => { costKmh = k; }, renderSpeedCost);
  const r = speedCost(new FuelModel(store.fuelModel, model()), costKmh, { maxKmh: max });
  const shown = speedCostShown(r.learned, p.vehicle.kind);
  $('set-speedcost-kmh').hidden = !shown;
  const ul = $('set-speedcost');
  ul.textContent = '';
  ul.hidden = !shown;
  for (const t of shown ? speedCostText(r) : []) {
    const li = document.createElement('li');
    li.textContent = t;
    ul.append(li);
  }
  $('set-speedcost-src').textContent = speedCostSource(r.learned, p.vehicle.kind);
}

/** Temaväljaren (även på huvudsidan och när systemets tema ändras). Gör ingenting före init. */
export function renderThemeSettings() {
  if (!ctx) return;
  choiceGroup(ctx.$('set-theme'), THEMES, ctx.store.theme,
    id => { ctx.store.theme = id; ctx.applyTheme(); }, { className: '' });
}

/**
 * ctx: { $, store, toast, profile, saveProfile, setVehicle, vehicleArt, pillGroup,
 * applyTheme, model, coastStats, coastKey } från app.js. Binder undersidornas lyssnare.
 */
export function init(c) {
  ctx = c;
  const { $, store, toast, profile, saveProfile, setVehicle, applyTheme, coastKey } = c;
  onVoices(renderVoiceStatus); // Chrome laddar rösterna sent

  $('set-style-reset').addEventListener('click', () => {
    const prev = store.settings;
    store.settings = resetStyle(prev);
    enterStyle();
    toast('Körstilen är återställd.', false, 5000, { label: 'Ångra', onClick: () => { store.settings = prev; enterStyle(); } });
  });
  $('set-voice').addEventListener('change', e => { store.settings = { ...store.settings, voice: e.target.checked }; });

  confirmButton($('set-coast-reset'), {
    confirmText: 'Tryck igen för att glömma',
    onConfirm: () => {
      const all = { ...(store.coastLearn || {}) };
      delete all[coastKey()];
      store.coastLearn = all;
      renderCoastShow();
      toast('De inlärda rullningarna är borttagna. Rullprovet gäller.');
    },
  });
  document.querySelectorAll('[data-test-sound]').forEach(b => b.addEventListener('click', () => {
    unlockAudio();
    sounds.release();
    if (store.settings.voice) setTimeout(() => speak(TEST_PHRASE, PRIO.release), 550);
  }));

  $('set-vehicle').addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (!b || b.dataset.v === profile().vehicle.kind) return;
    setVehicle(b.dataset.v);
    enterVehicle();
    $('set-vehicle').querySelector(`[data-v="${b.dataset.v}"]`)?.focus();
  });
  $('set-weight').addEventListener('input', e => {
    $('set-weight-out').textContent = `${String(Number(e.target.value)).replace('.', ',')} t`;
  });
  $('set-weight').addEventListener('change', e => {
    saveProfile({ ...profile(), vehicle: { ...profile().vehicle, weightT: Number(e.target.value) } });
  });
  $('set-trailer').addEventListener('change', e => {
    saveProfile({ ...profile(), vehicle: { ...profile().vehicle, trailer: e.target.checked } });
  });

}
