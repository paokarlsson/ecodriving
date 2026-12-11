"""Övrigt: anomalies (udda ögonblick utan hypotes), sonify (körningen som ljud)."""
from __future__ import annotations

import wave

import numpy as np
import pandas as pd

from .. import derive, sig, style
from ..cli import arg, command, parse_span
from ..frame import G

# Signaler som granskas, med en förklaring som skrivs ut. "Givet" betyder att det
# väntade värdet först räknas ur andra kolumner (median per klass över alla körningar),
# så att bara det oväntade blir kvar.
SIGNALS = {
    'a': 'acceleration längs vägen (m/s²)',
    'jerk': 'ryck (m/s³)',
    'sida': 'sidokraft (m/s²)',
    'skak': 'lodrät skakning, givet farten (m/s²)',
    'gupp': 'enstaka stöt (m/s²)',
    'flöde': 'bränsleflöde, givet fart och acceleration (l/h)',
    'varv': 'varvtal, givet fart och acceleration (varv/min)',
    'pedal': 'pedalens ändring per sekund (procentenheter)',
    'gps': 'GPS-noggrannhet (m)',
    'gpsfart': 'GPS-fart minus bilens fart (km/h)',
    'volt': 'spänning (V)',
    'lambda': 'kortvarig bränslekorrigering (%)',
    'tändning': 'tändläge, givet lasten (°)',
}


def _binned_resid(df: pd.DataFrame, y: str, by: list[tuple[str, float]]) -> np.ndarray:
    """y minus medianen av y i samma klass (klasserna: kolumn avrundad till steg)."""
    keys = [np.round(df[c].values / step) for c, step in by]
    k = pd.Series(list(zip(*keys))) if len(keys) > 1 else pd.Series(keys[0])
    med = df[y].groupby(k.values).transform('median')
    n = df[y].groupby(k.values).transform('count')
    return np.where(n >= 8, df[y].values - med.values, np.nan)


def score(x) -> np.ndarray:
    """Avvikelse från medianen i robusta standardavvikelser.

    Spridningen tas som det största av MAD-måttet och bredden på de mittersta 95 %
    (delat med 3,92). För en normalfördelning är de lika; för en signal med tunga
    svansar ger det andra en större spridning, så att den inte dränker alla andra.
    """
    x = np.asarray(x, dtype=float)
    fin = np.isfinite(x)
    if fin.sum() < 30:
        return np.full(len(x), np.nan)
    med = np.median(x[fin])
    lo, hi = np.percentile(x[fin], [2.5, 97.5])
    scale = max(sig.mad(x), (hi - lo) / 3.92)
    if not scale > 0:
        scale = float(np.std(x[fin]))
    if not scale > 0:
        return np.full(len(x), np.nan)
    return (x - med) / scale


def feature_table(runs) -> pd.DataFrame:
    parts = []
    for r in runs:
        f = r.frame
        if f.empty:
            continue
        vib = derive.vib_table(r)
        sl = r.slow_at(['moduleV', 'stft1Pct', 'timingDeg', 'loadPct'])
        d = pd.DataFrame({
            'nr': r.index, 't': f.t.values, 'lat': f.lat.values, 'lon': f.lon.values, 'vKmh': f.vKmh.values,
            'state': f.state.values, 'gapp': f.gap.values,
            'a': f.a.values, 'jerk': f.jerk.values, 'sida': f.side.values * G,
            '_rough': vib.rough.values, 'gupp': vib.bump.values,
            '_fuel': f.fuelLh.values, '_rpm': f.rpm.values,
            'pedal': np.append(np.diff(f.pedal.values), 0.0) / np.maximum(f.dt.values, 0.5),
            'gps': f.acc.values,
            'gpsfart': f.kmh.values - f.obdKmh.values,
            'volt': sl.moduleV.values, 'lambda': sl.stft1Pct.values, '_timing': sl.timingDeg.values, '_load': sl.loadPct.values,
        })
        parts.append(d)
    a = pd.concat(parts, ignore_index=True)
    mov = a.vKmh > 5
    a['skak'] = np.where(mov, _binned_resid(a, '_rough', [('vKmh', 10)]), np.nan)
    a['gupp'] = np.where(mov, a.gupp, np.nan)
    a['flöde'] = _binned_resid(a, '_fuel', [('vKmh', 10), ('a', 0.25)])
    a['varv'] = np.where(a.vKmh > 15, _binned_resid(a, '_rpm', [('vKmh', 10), ('a', 0.25)]), np.nan)
    a['tändning'] = _binned_resid(a, '_timing', [('_load', 10)])
    a['gpsfart'] = np.where(mov, a.gpsfart, np.nan)
    return a


@command('anomalies', 'udda ögonblick utan hypotes: det som avviker mest från allt annat i loggarna', 'Övrigt', runs='*', args=[
    arg('--topp', type=int, default=25, metavar='N', help='så många ögonblick visas (standard 25)'),
    arg('--signal', metavar='NAMN', help='bara dessa signaler, kommaseparerat (se listan nedan)'),
    arg('--utan', metavar='NAMN', help='hoppa över dessa signaler, kommaseparerat'),
    arg('--z', type=float, default=6.0, help='lägsta avvikelse som räknas, i robusta standardavvikelser (standard 6)'),
])
def cmd_anomalies(ctx):
    """Letar efter sekunder där någon signal ligger långt från det vanliga, utan att veta vad som söks.

    Varje signal jämförs med sin egen fördelning över ALLA körningar (median och robust spridning), inte bara de valda.
    För några signaler räknas först det väntade värdet bort: skakning givet farten, bränsleflöde och varvtal givet
    fart och acceleration, tändläge givet lasten. Sekunder intill varandra slås ihop till ett ögonblick.
    Spridningen mäts robust och brett (se score i koden), så en signal med tunga svansar inte dränker de andra.

    Signaler: a, jerk, sida, skak, gupp, flöde, varv, pedal, gps, gpsfart, volt, lambda, tändning.
    Titta närmare på ett ögonblick med t.ex. `plot NR -y vKmh,pedal,fuelLh,rpm --span T0:T1 --strip`.
    """
    fleet = derive.FLEET
    a = feature_table(fleet)
    names = list(SIGNALS)
    if ctx.args.signal:
        names = [n for n in ctx.args.signal.split(',') if n in SIGNALS]
    if ctx.args.utan:
        names = [n for n in names if n not in ctx.args.utan.split(',')]
    if not names:
        raise SystemExit('Inga giltiga signaler. Välj bland: ' + ', '.join(SIGNALS))
    z = pd.DataFrame({n: score(a[n].values) for n in names})
    absz = z.abs()
    a['z'] = absz.max(axis=1)
    a['signal'] = absz.idxmax(axis=1).where(a.z.notna(), '')
    a['värde'] = [a[s].values[i] if s else np.nan for i, s in enumerate(a.signal)]
    a['zTecken'] = [z[s].values[i] if s else np.nan for i, s in enumerate(a.signal)]
    chosen = {r.index for r in ctx.runs}
    hit = a[(a.z >= ctx.args.z) & a.nr.isin(chosen)].copy()
    summary = pd.DataFrame([{'signal': n, 'betyder': SIGNALS[n], 'sekunderÖverGränsen': int((absz[n][a.nr.isin(chosen)] >= ctx.args.z).sum()),
                             'median': float(np.nanmedian(a[n].astype(float))),
                             'p2': float(np.nanpercentile(a[n].astype(float), 2.5)), 'p97': float(np.nanpercentile(a[n].astype(float), 97.5))} for n in names])
    if hit.empty:
        ctx.out.note(f'Inget över {ctx.args.z:g} robusta standardavvikelser.')
        ctx.out.table(summary, 'Signalerna')
        return
    # Slå ihop intilliggande sekunder (samma körning, högst 3 s emellan) till ögonblick
    hit = hit.sort_values(['nr', 't'])
    grp = ((hit.nr != hit.nr.shift()) | (hit.t.diff() > 3)).cumsum()
    by_run = {r.index: r for r in fleet}
    rows = []
    for _, g in hit.groupby(grp):
        top = g.loc[g.z.idxmax()]
        r = by_run[int(top.nr)]
        others = sorted(set(g.signal) - {top.signal})
        rows.append({'nr': int(top.nr), 't0': float(g.t.min()), 't1': float(g.t.max()), 'klocka': r.clock(top.t).strftime('%H:%M:%S'),
                     'signal': top.signal, 'värde': float(top.värde), 'z': float(top.zTecken),
                     'ävenAvvikande': ','.join(others), 'fartKmh': float(top.vKmh), 'läge': top.state,
                     'lat': float(top.lat), 'lon': float(top.lon)})
    ep = pd.DataFrame(rows)
    ep['_abs'] = ep.z.abs()
    ep = ep.sort_values('_abs', ascending=False).drop(columns='_abs').reset_index(drop=True)
    shown = ep.head(ctx.args.topp).copy()
    shown['väg'] = derive.street_names(shown.lat.values, shown.lon.values)
    ctx.out.table(shown, f'De {len(shown)} mest avvikande ögonblicken (av {len(ep)})', max_rows=max(ctx.args.topp, ctx.out.max_rows))
    summary['ögonblick'] = [int((ep.signal == n).sum()) for n in names]
    ctx.out.table(summary.sort_values('ögonblick', ascending=False), 'Per signal')
    # Platser där det avviker i mer än en körning
    ep['ruta'] = (np.round(ep.lat / 0.0009).astype('Int64').astype(str) + ',' + np.round(ep.lon / 0.002).astype('Int64').astype(str))
    rep = ep[ep.lat.notna()].groupby(['ruta', 'signal']).agg(körningar=('nr', 'nunique'), ögonblick=('nr', 'size'), zMax=('z', lambda s: float(s.abs().max())),
                                                         lat=('lat', 'mean'), lon=('lon', 'mean')).reset_index()
    rep = rep[rep.körningar >= 2].sort_values(['körningar', 'zMax'], ascending=False).drop(columns='ruta')
    if len(rep):
        rep['väg'] = derive.street_names(rep.lat.values, rep.lon.values)
        ctx.out.table(rep, 'Samma plats, samma signal, i flera körningar (ca 100 m rutor)')

    # Tidslinje: en rad per körning, ett märke per ögonblick, en lodrät lane per signal-familj
    style.apply()
    import matplotlib.pyplot as plt
    sel = [r for r in ctx.runs if (ep.nr == r.index).any()]
    if not sel:
        return
    sigs = [n for n in names if (ep.signal == n).any()][:style.MAX_SERIES]
    fig, ax = plt.subplots(figsize=(11, 0.55 * len(sel) + 1.9))
    for row, r in enumerate(sel):
        ax.plot([0, r.duration / 60], [row, row], color=style.GRID, linewidth=5, solid_capstyle='butt', zorder=1)
    for k, n in enumerate(sigs):
        e = ep[ep.signal == n]
        ys = [next(i for i, r in enumerate(sel) if r.index == nr) for nr in e.nr]
        off = (k - (len(sigs) - 1) / 2) * 0.09
        ax.plot(e.t0 / 60, np.array(ys) + off, 'o', markersize=5.5, color=style.SERIES[k], markeredgecolor=style.SURFACE,
                markeredgewidth=0.7, linestyle='none', label=n, zorder=3)
    ax.set_yticks(range(len(sel)))
    ax.set_yticklabels([r.label for r in sel])
    ax.set_ylim(len(sel) - 0.5, -0.5)
    ax.set_xlabel('tid in i körningen (min)')
    ax.grid(axis='y', visible=False)
    style.title(fig, 'Avvikande ögonblick', f'minst {ctx.args.z:g} robusta standardavvikelser · färg = vilken signal', legend_ax=ax, ncol=8)
    ctx.out.fig(fig)


# ---- sonify --------------------------------------------------------------

@command('sonify', 'körningen som ljud: motorn som ton, gasen som styrka, bromsen som brus', 'Övrigt', runs='1', args=[
    arg('--fart', type=float, default=20.0, metavar='X', help='hur många gånger snabbare än verkligheten (standard 20)'),
    arg('--span', metavar='A:B', help='bara tiden A–B s'),
])
def cmd_sonify(ctx):
    """Skriver en WAV-fil att lyssna på. Örat hittar mönster som inte syns i diagram.

    Tonen följer varvtalet (en oktav under tändfrekvensen), styrkan följer gaspedalen och lasten,
    rullning och motorbroms blir ett svagt sus som följer farten, och skattad bromsning blir ett kort brus.
    Stopp är tysta. Med --fart 20 blir en halvtimmes körning en och en halv minut.
    """
    r = ctx.run
    f = r.frame
    a, b = parse_span(ctx.args.span)
    t0 = a if a is not None else float(f.t.iloc[0])
    t1 = b if b is not None else float(f.t.iloc[-1])
    if t1 - t0 < 10:
        raise SystemExit('För kort avsnitt.')
    sr = 22050
    n = int((t1 - t0) / ctx.args.fart * sr)
    tt = t0 + np.arange(n) / sr * ctx.args.fart                      # loggens tid för varje ljudprov
    o = r.obd
    if len(o) and o.rpm.notna().sum() > 10:
        rpm = np.interp(tt, o.t.values, o.rpm.interpolate().bfill().values)
        ped = np.interp(tt, o.t.values, o.pedal.interpolate().bfill().fillna(0).values)
    else:
        rpm = np.interp(tt, f.t.values, np.nan_to_num(f.vKmh.values) * 30 + 800)
        ped = np.interp(tt, f.t.values, np.nan_to_num(f.pedal.values))
    v = np.interp(tt, f.t.values, f.vKmh.values)
    idx = np.clip(np.searchsorted(f.t.values, tt) - 1, 0, len(f) - 1)
    state = f.state.values[idx]
    load = np.interp(tt, f.t.values, pd.Series(f.load.values).interpolate().bfill().fillna(30).values)
    freq = np.clip(rpm, 500, 7000) / 60.0                             # fyrcylindrig: tändfrekvens = 2 × varv/s, tonen en oktav under
    phase = 2 * np.pi * np.cumsum(freq) / sr
    tone = 0.6 * np.sin(phase) + 0.25 * np.sin(2 * phase) + 0.15 * np.sin(3 * phase)
    gas = state == 'gas'
    amp = np.where(gas, 0.25 + 0.75 * np.clip(np.maximum(ped, load * 0.6) / 60, 0, 1), 0.10)
    amp = np.where(state == 'stilla', 0.03, amp)
    rng = np.random.default_rng(0)
    noise = rng.standard_normal(n)
    hiss = pd.Series(noise).rolling(8, min_periods=1).mean().values * 2.0
    wind = np.where(np.isin(state, ['rullar', 'motorbroms']), 0.10 * np.clip(v / 90, 0, 1), 0.0)
    brake = np.where(state == 'broms', 0.45, 0.0)
    k = max(1, int(sr * 0.01))
    smooth = lambda x: pd.Series(x).rolling(k, min_periods=1).mean().values    # noqa: E731  (mjuka övergångar, inga knäppar)
    y = smooth(amp) * tone + smooth(wind) * hiss + smooth(brake) * noise * 0.5
    y = y / max(1e-9, np.abs(y).max()) * 0.85
    path = ctx.out.path('.wav')
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((y * 32767).astype('<i2').tobytes())
    ctx.out.file(path, 'Ljud')
    ctx.out.note(f'{(t1 - t0) / 60:.1f} min körning blev {n / sr:.0f} s ljud ({ctx.args.fart:g} gånger snabbare).')
    sr_ = pd.Series(state).value_counts(normalize=True) * 100
    ctx.out.table(pd.DataFrame({'läge': sr_.index, 'andelAvLjudetPct': sr_.values,
                                'hörsSom': [{'gas': 'ton, starkare med mer gas', 'rullar': 'svagt sus', 'motorbroms': 'svagt sus',
                                             'broms': 'brus', 'stilla': 'nästan tyst'}.get(s, 'svag ton') for s in sr_.index]}), 'Vad som hörs')
