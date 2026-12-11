"""Telefonen som seismometer: spectrogram, vibration (vägens ojämnhet, gupp), wheel (hjulets omkrets)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import derive, metrics, sig, style
from ..cli import arg, command, parse_span

FS = derive.VIB_FS


def motion_signal(run, name: str):
    """En signal ur rörelsedatan på jämnt tidsnät (60 Hz): vert, mag, ax, ay, az, rot, alpha, beta, gamma."""
    t, v, label = derive.resolve(run, name if '.' in name else f'motion.{name}')
    tu, xu = sig.uniform(t, v, FS, max_gap=0.15)
    return tu, xu, label


# ---- spectrogram ---------------------------------------------------------

@command('spectrogram', 'frekvensinnehållet över tid i accelerometern, med hjul- och motorvarv inritade', 'Telefonen och mätningen', runs='1', args=[
    arg('--signal', default='vert', help='vert (lodrät, standard), mag, ax, ay, az, rot, alpha, beta, gamma'),
    arg('--span', metavar='A:B', help='bara tiden A–B s'),
    arg('--omkrets', type=float, default=None, metavar='M', help='hjulets omkrets i meter (ritar hjulvarvet; se `wheel`)'),
    arg('--fönster', type=float, default=4.0, metavar='S', help='fönsterlängd i sekunder (standard 4: upplösning 0,25 Hz)'),
])
def cmd_spectrogram(ctx):
    """Spektrogram 0–30 Hz (telefonen mäter ca 60 gånger per sekund). Ljus = svagt, mörkt = starkt (dB).

    Streckade linjer: motorns varvtal (varv/min ÷ 60) och, med --omkrets, hjulets varvtal (fart ÷ omkrets).
    Toner över 30 Hz syns vikta: 35 Hz hamnar på 25 Hz. Undre rutan visar farten.
    """
    r = ctx.run
    tu, xu, label = motion_signal(r, ctx.args.signal)
    if len(xu) < 600:
        raise SystemExit('För lite rörelsedata i körningen.')
    nper = int(ctx.args.fönster * FS)
    f, tt, P = sig.stft(xu, FS, nper=nper, step=nper // 4)
    tt = tt + tu[0]
    a, b = parse_span(ctx.args.span)
    keep = np.ones(len(tt), bool)
    if a is not None:
        keep &= tt >= a
    if b is not None:
        keep &= tt <= b
    tt, P = tt[keep], P[:, keep]
    db = 10 * np.log10(np.maximum(P, 1e-12))
    fig, axes = style.panels(2, ratios=[3, 1], height=1.5)
    ax = axes[0]
    lo, hi = np.nanpercentile(db[f > 0.5], [20, 99.5])
    im = ax.pcolormesh(tt, f, db, cmap=style.SEQ, vmin=lo, vmax=hi, shading='auto', rasterized=True)
    ax.grid(False)
    fr = r.frame
    o = r.obd
    kw = dict(linewidth=0.9, linestyle=(0, (4, 3)))
    if len(o) and o.rpm.notna().any():
        rpm = np.interp(tt, o.t, o.rpm.interpolate().bfill())
        ax.plot(tt, sig.fold(rpm / 60, FS), color=style.ORANGE, label='motorns varv (vikt över 30 Hz)', **kw)
    if ctx.args.omkrets:
        v = np.interp(tt, fr.t, fr.v)
        ax.plot(tt, sig.fold(v / ctx.args.omkrets, FS), color=style.INK, label=f'hjulets varv (omkrets {ctx.args.omkrets:.2f} m)', **kw)
    ax.set_ylim(0, FS / 2)
    ax.set_title(f'{label}: frekvens (Hz) över tid')
    axes[1].plot(fr.t, fr.vKmh, color=style.BLUE)
    axes[1].set_title('fart (km/h)')
    axes[1].set_xlabel('tid (s)')
    if len(tt):
        axes[1].set_xlim(tt[0], tt[-1])
    lines = ax.get_legend_handles_labels()[1]
    sub = f'fönster {ctx.args.fönster:g} s · färg: effekt i dB, {lo:.0f} (ljust) till {hi:.0f} (mörkt)'
    if len(lines) == 1:
        sub += f' · streckad linje: {lines[0]}'
    style.title(fig, f'Spektrogram: {r.label}', sub, legend_ax=ax)
    ctx.out.fig(fig, ctx.args.signal)
    # Starkaste tonerna i medelspektrumet, som text
    mean = np.nanmean(P, axis=1)
    base = pd.Series(mean).rolling(21, center=True, min_periods=5).median().values
    prom = mean / np.maximum(base, 1e-15)
    rows = []
    for i in range(3, len(f) - 3):
        if f[i] >= 0.5 and prom[i] == prom[i - 3:i + 4].max() and prom[i] > 2.0:
            rows.append({'Hz': f[i], 'gångerÖverGrunden': prom[i], 'dB': 10 * np.log10(mean[i])})
    df = pd.DataFrame(rows).sort_values('gångerÖverGrunden', ascending=False).head(10) if rows else pd.DataFrame()
    ctx.out.table(df, 'Starkaste fasta tonerna i medelspektrumet (smala toppar)')


# ---- vibration -----------------------------------------------------------

def bumps(run, k: float = 8.0) -> pd.DataFrame:
    """Enstaka stötar: lodräta utslag minst k gånger större än det vanliga under körningen."""
    v = derive.vib_table(run)
    f = run.frame
    b = v.bump.values
    moving = f.v.values > 3
    if np.isfinite(b[moving]).sum() < 30:
        return pd.DataFrame()
    thr = np.nanmedian(b[moving]) + k * sig.mad(b[moving])
    hit = np.flatnonzero((b > thr) & moving)
    rows, last = [], -99
    for i in hit:
        if f.t.values[i] - last > 3:
            rows.append({'nr': run.index, 't': float(f.t.values[i]), 'klocka': run.clock(f.t.values[i]).strftime('%H:%M:%S'),
                         'utslagMs2': float(b[i]), 'fartKmh': float(f.vKmh.values[i]),
                         'lat': float(f.lat.values[i]), 'lon': float(f.lon.values[i])})
        last = f.t.values[i]
    return pd.DataFrame(rows)


@command('vibration', 'vägens ojämnhet ur skakningarna, per fart och per plats, och enstaka gupp', 'Telefonen och mätningen', runs='*', args=[
    arg('--topp', type=int, default=12, metavar='N', help='så många av de skakigaste avsnitten visas'),
])
def cmd_vibration(ctx):
    """Lodrät skakning per sekund (effektivvärde, m/s²) i tre band: låg 0,5–3 Hz (karossen gungar),
    mellan 3–12 Hz (ojämn väg, hjul) och hög 12–30 Hz (grov yta, motor).

    Skakningen växer med farten, så jämför inom samma fartklass. Kolumnerna rough, roughLow, roughMid,
    roughHigh och bump går att rita med `plot` och `map --color rough`.
    """
    rows, parts, bump_parts = [], [], []
    for r in ctx.runs:
        v = derive.vib_table(r)
        if v.rough.notna().sum() < 30:
            continue
        f = r.frame
        d = pd.DataFrame({'nr': r.index, 't': f.t, 'vKmh': f.vKmh, 'dist': f.dist, 'lat': f.lat, 'lon': f.lon, 'state': f.state,
                          'rough': v.rough, 'roughLow': v.roughLow, 'roughMid': v.roughMid, 'roughHigh': v.roughHigh, 'rpm': f.rpm})
        parts.append(d)
        row = {'nr': r.index, 'start': r.label.split(' · ')[-1], 'stillaMs2': float(d.rough[d.state == 'stilla'].median())}
        for lo in (30, 50, 70):
            m = (d.vKmh >= lo) & (d.vKmh < lo + 20)
            row[f'{lo}–{lo + 20} km/h'] = float(d.rough[m].median()) if m.sum() >= 20 else np.nan
        b = bumps(r)
        bump_parts.append(b)
        row['gupp'] = len(b)
        rows.append(row)
    if not rows:
        ctx.out.note('Ingen användbar rörelsedata i valda körningar.')
        return
    ctx.out.table(pd.DataFrame(rows), 'Skakning (median, m/s²) per fartklass och körning')
    d = pd.concat(parts, ignore_index=True)
    mv = d[d.vKmh > 10].copy()
    mv['fartklass'] = (mv.vKmh // 10 * 10).astype(int)
    by_v = mv.groupby('fartklass').agg(sekunder=('rough', 'size'), låg=('roughLow', 'median'), mellan=('roughMid', 'median'),
                                       hög=('roughHigh', 'median'), totalt=('rough', 'median')).reset_index()
    ctx.out.table(by_v[by_v.sekunder >= 20], 'Skakning mot fart (alla valda körningar)')
    # Skakigaste avsnitten: 100 m-bitar jämförda med det vanliga vid samma fart
    ref = by_v.set_index('fartklass').totalt
    mv['kvot'] = mv.rough / mv.fartklass.map(ref)
    mv['bit'] = (mv.dist // 100).astype(int)
    seg = mv.groupby(['nr', 'bit']).agg(kvot=('kvot', 'median'), skakning=('rough', 'median'), fartKmh=('vKmh', 'median'),
                                        lat=('lat', 'median'), lon=('lon', 'median'), sekunder=('kvot', 'size')).reset_index()
    seg = seg[seg.sekunder >= 3].sort_values('kvot', ascending=False).head(ctx.args.topp)
    seg['km'] = seg.bit / 10
    ctx.out.table(seg[['nr', 'km', 'kvot', 'skakning', 'fartKmh', 'lat', 'lon']],
                  'Skakigaste 100-metersbitarna (kvot = gånger det vanliga vid samma fart)')
    bp = [b for b in bump_parts if len(b)]
    if bp:
        ctx.out.table(pd.concat(bp, ignore_index=True).sort_values('utslagMs2', ascending=False), 'Enstaka stötar (gupp, gropar, kanter)', max_rows=15)
    fig, axes = style.panels(1, height=3.0)
    ax = axes[0]
    ok = by_v[by_v.sekunder >= 20]
    for k, (c, lab) in enumerate((('låg', 'låg 0,5–3 Hz'), ('mellan', 'mellan 3–12 Hz'), ('hög', 'hög 12–30 Hz'))):
        ax.plot(ok.fartklass + 5, ok[c], color=style.SERIES[k], marker='o', markersize=5, markeredgecolor=style.SURFACE, markeredgewidth=1.2, label=lab)
    ax.set_xlabel('fart (km/h)')
    ax.set_title('lodrät skakning (m/s², median) per band')
    style.title(fig, 'Skakning mot fart', f'{len(rows)} körningar', legend_ax=ax)
    ctx.out.fig(fig)


# ---- wheel ---------------------------------------------------------------

def wheel_scan(run, signal: str = 'vert', circs=None):
    """Hur starkt spektrumet är vid fart ÷ omkrets för en rad tänkbara omkretsar.

    Fönster på 8 s i jämn fart (över 40 km/h, farten ändras under 2 km/h i fönstret). För varje omkrets:
    medianen över fönstren av effekten vid hjulvarvets frekvens delad med fönstrets grundnivå.
    """
    circs = np.arange(1.60, 2.40, 0.004) if circs is None else circs
    tu, xu, _ = motion_signal(run, signal)
    if len(xu) < 4000:
        return circs, None, 0
    nper = 512
    f, tt, P = sig.stft(xu, FS, nper=nper, step=nper // 2)
    tt = tt + tu[0]
    fr = run.frame
    k = derive.model_for(run)  # noqa: F841  (bara för att modellen ska finnas i cachen)
    o = run.obd
    if len(o) and o.kmh.notna().sum() > 50:                      # bilens fart är jämnare än GPS för detta
        from ..frame import speed_scale
        sc = speed_scale(run)
        vt, vv = o.t.values, o.kmh.interpolate().bfill().values / 3.6 * sc
    else:
        vt, vv = fr.t.values, fr.v.values
    half = nper / FS / 2
    rows = []
    for j, tc in enumerate(tt):
        w = (vt >= tc - half) & (vt <= tc + half)
        if w.sum() < 5 or not np.isfinite(P[:, j]).all():
            continue
        v = vv[w]
        if v.mean() < 40 / 3.6 or v.max() - v.min() > 2 / 3.6:
            continue
        rows.append((j, v.mean()))
    if len(rows) < 8:
        return circs, None, len(rows)
    df = f[1] - f[0]
    score = np.zeros((len(rows), len(circs)))
    for i, (j, v) in enumerate(rows):
        p = P[:, j]
        base = np.median(p[(f > 2) & (f < 28)])
        idx = np.clip(np.round((v / circs) / df).astype(int), 1, len(f) - 2)
        score[i] = np.maximum.reduce([p[idx - 1], p[idx], p[idx + 1]]) / base
    return circs, np.median(score, axis=0), len(rows)


@command('wheel', 'hjulets omkrets ur vibrationerna (en ton som följer farten)', 'Telefonen och mätningen', runs='*', args=[
    arg('--signal', default='vert', help='vilken signal (standard vert; pröva mag eller rot)'),
])
def cmd_wheel(ctx):
    """Ett hjul som inte är helt runt eller balanserat ger en ton vid fart ÷ omkrets. Kommandot prövar
    omkretsar 1,60–2,40 m och ser var spektrumet i jämn fart är starkast jämfört med grundnivån.

    En tydlig topp (minst ca 3 gånger grundnivån och klart över de andra omkretsarna) är en mätning av
    omkretsen; utan tydlig topp går hjulen för jämnt, eller så dämpar telefonens fäste tonen.
    """
    rows = []
    curves = []
    for r in ctx.runs:
        circs, sc, n = wheel_scan(r, ctx.args.signal)
        if sc is None:
            rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'fönster': n, 'omkretsM': np.nan, 'styrka': np.nan, 'överResten': np.nan, 'tydlig': False})
            continue
        i = int(np.argmax(sc))
        rest = np.median(sc)
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'fönster': n, 'omkretsM': float(circs[i]), 'styrka': float(sc[i]),
                     'överResten': float(sc[i] / rest), 'tydlig': bool(sc[i] > 3 and sc[i] / rest > 2)})
        curves.append((r, circs, sc))
    df = pd.DataFrame(rows)
    ctx.out.table(df, 'Starkaste hjulton per körning (styrka = gånger grundnivån)')
    clear = df[df.tydlig]
    if len(clear) >= 2:
        ctx.out.note(f'\nTydlig topp i {len(clear)} körningar: omkrets median {clear.omkretsM.median():.3f} m '
                     f'(spridning {clear.omkretsM.std():.3f}). Rita med `spectrogram N --omkrets {clear.omkretsM.median():.2f}`.')
    else:
        ctx.out.note('\nIngen tydlig hjulton i flera körningar: omkretsen går inte att läsa ur de här loggarna.')
    if curves:
        fig, axes = style.panels(1, height=3.0)
        for k, (r, circs, sc) in enumerate(curves[:style.MAX_SERIES]):
            axes[0].plot(circs, sc, color=style.SERIES[k], label=r.label, linewidth=1.0)
        axes[0].set_xlabel('prövad omkrets (m)')
        axes[0].set_title('spektrumets styrka vid fart ÷ omkrets (gånger grundnivån)')
        style.title(fig, 'Sökning efter hjulets ton', legend_ax=axes[0])
        ctx.out.fig(fig)


@metrics.provider
def vib_metrics(run) -> dict:
    v = derive.vib_table(run)
    f = run.frame
    m = (f.vKmh >= 50) & (f.vKmh < 70)
    return {'skakning50till70': float(v.rough[m.values].median()) if m.sum() >= 20 and v.rough.notna().any() else np.nan,
            'gupp': len(bumps(run))}
