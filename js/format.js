// Bromsfri körning – formatering av texter i gränssnittet (ren, testbar).

/** Avstånd som "40 m", "150 m", "1,2 km", "12 km"; tom text för saknat värde. */
export function fmtDist(m) {
  if (m == null || !Number.isFinite(m)) return '';
  if (m >= 1000) return (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace('.', ',') + ' km';
  if (m >= 100) return Math.round(m / 10) * 10 + ' m';
  return Math.max(0, Math.round(m / 5) * 5) + ' m';
}

/** Raden under en sökträff: "Gata · 1,2 km". Inget avstånd under 50 m. */
export function searchMeta(kind, distance) {
  const d = distance != null && Number.isFinite(distance) && distance >= 50 ? fmtDist(distance) : null;
  return [kind, d].filter(Boolean).join(' · ');
}

/** Texten i träfflistan när sökningen misslyckas. */
export function searchErrorText(err) {
  if (err?.code === 'key' || err?.code === 'quota') return err.message;
  return 'Ingen kontakt med söktjänsten';
}

/** Under denna fart (m/s, ca 7 km/h) är tid meningslös: sträckan visas i stället. */
export const MIN_TIME_V = 2;

/**
 * Tid till en punkt på nuvarande fart: "8 s". Står bilen nästan still eller
 * är tiden över 99 s blir det sträckan i stället ("250 m"). Avrundas uppåt
 * som släppljuset.
 */
export function fmtTimeTo(dist, v) {
  if (dist == null || !Number.isFinite(dist)) return '';
  const d = Math.max(0, dist);
  if (!(v >= MIN_TIME_V)) return fmtDist(d);
  const t = Math.ceil(d / v);
  return t > 99 ? fmtDist(d) : `${t} s`;
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/** Text för bromsbrickan och rösten. b = null | { reason: 'sen'|'backe'|'forFort', overKmh? } */
export function brakeText(b) {
  if (!b) return '';
  if (b.reason === 'backe') return 'Nedförsbacke – broms kan behövas';
  if (b.reason === 'forFort') return b.overKmh > 0 ? `${b.overKmh} km/h för fort för rullning` : 'För fort för rullning';
  return 'Sent – broms kan behövas'; // 'sen' och okänt skäl
}

/**
 * Texten i instruktionen i lägena Släpp om och Rullar: big är det största,
 * label vad det gäller och note raden under. Övriga lägen ger null.
 * In: { mode, distToRelease, distToTarget, v, fresh, late, targetKmh, targetLabel }
 * fresh = 'Släpp nu' visas; late = ingen reaktion efter 3 s, label blir 'sent – släpp nu' (UI-18)
 * (broms kan behövas visas i en egen bricka, se brakeText)
 */
export function instrText(o) {
  if (o.mode === 'approach') return { big: fmtTimeTo(o.distToRelease, o.v), label: 'till släpp', note: '' };
  if (o.mode === 'coasting') {
    if (o.fresh) {
      const note = o.targetLabel ? cap(o.targetLabel) + (o.targetKmh != null ? ` ${o.targetKmh}` : '') : '';
      return { big: 'SLÄPP', label: o.late ? 'sent – släpp nu' : '', note };
    }
    return {
      big: o.targetKmh != null ? `→ ${o.targetKmh} km/h` : 'Rullar',
      label: o.targetLabel ? `${o.targetLabel} om ${fmtDist(Math.max(0, o.distToTarget ?? 0))}` : `${fmtDist(o.distToTarget)} kvar`,
      note: '',
    };
  }
  return null;
}

/** 'known' | 'loading' | 'missing': vet appen vad som finns framför vid s (m)? */
export function roadDataAt(roadData, s) {
  if (!roadData) return 'known';
  if (roadData.failed) return 'missing';
  if (roadData.readyS != null && s >= roadData.readyS) return 'loading';
  return 'known';
}

/** Notisraden i Fri väg (UI-20). Trafikljuset går först om det kommer före nästa mål. */
export function freeRoadNote({ state, signalDist = null, distToNext = null, nextText = '' }) {
  if (signalDist != null && (distToNext == null || signalDist < distToNext)) {
    return `Trafikljus om ${fmtDist(signalDist)} – räknas som grönt`;
  }
  if (state !== 'known') return 'Bara kurvor kända här';
  return nextText;
}

/** Brickan när vägdata för hela rutten har hämtats klart (UI-20). Säg inte klar om något saknas. */
export function roadDataDoneText(p) {
  if (p?.roadData?.failed) return { text: 'Vägdata saknas – bara kurvor', ok: false };
  if ((p?.osmStats?.failed || 0) > 0) return { text: 'Vägdata saknas för delar av rutten', ok: false };
  return { text: 'Vägdata klar', ok: true };
}

/** Raden i ruttöversikten för trafikljus, som räknas som gröna (UI-20). */
export function signalCountText(n) {
  return `${n} trafikljus (räknas som ${n > 1 ? 'gröna' : 'grönt'})`;
}

/** UI-25: felet när rutten inte kunde hämtas, på vanlig svenska (statuskoden går till loggen). */
export function routeErrorText(err) {
  switch (err?.code) {
    case 'network': return 'Ingen täckning, eller så går rutttjänsten inte att nå. Kontrollera nätet och försök igen.';
    case 'server': return 'Rutttjänsten fungerar inte just nu. Försök igen om en stund.';
    case 'route': case 'key': case 'quota': return err.message;
  }
  if (err?.message === 'Kunde inte hämta position') return 'Kunde inte hitta din position. Gå gärna utomhus eller vänta en stund och försök igen.';
  if (err?.message === 'Platsbehörighet nekades') return 'Appen får inte använda din position. Tillåt plats i webbläsarens inställningar och försök igen.';
  return 'Rutten kunde inte hämtas. Försök igen.';
}

/** UI-25: checklistan i kartytan medan översikten laddar. stage: 'position' | 'route' | 'roaddata'. */
export function overviewSteps(stage, progress = null) {
  const order = ['position', 'route', 'roaddata'];
  const at = Math.max(0, order.indexOf(stage));
  const labels = { position: 'Position', route: 'Rutt', roaddata: 'Vägdata' };
  return order.map((k, i) => ({
    key: k, label: labels[k],
    state: i < at ? 'done' : i === at ? 'active' : 'todo',
    detail: k === 'roaddata' && i === at && progress?.total ? `${progress.n}/${progress.total}` : '',
  }));
}
