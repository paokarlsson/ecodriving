"""Föraren: driver (pedalens smårörelser, mjukhet, åksjukedos, hur förutsägbar körningen är)."""
from __future__ import annotations

import zlib

import numpy as np
import pandas as pd

from .. import metrics, sig, style
from ..cli import arg, command
from ..frame import G


def _bandpass(x: np.ndarray, short: int, long: int) -> np.ndarray:
    """Enkel bandpass på 1 Hz-data: kort medel minus långt medel."""
    s = pd.Series(x)
    return (s.rolling(short, center=True, min_periods=1).mean() - s.rolling(long, center=True, min_periods=1).mean()).values


def pedal_stats(run) -> dict:
    """Fotens arbete, ur gaspedalens rådata (ca 4 Hz). Bara när föraren själv gasar (inte farthållaren)."""
    o = run.obd
    if o.empty or o.pedalRaw.notna().sum() < 50:
        return {}
    p = o.pedalRaw.values.astype(float)
    t = o.t.values
    lo = np.nanpercentile(p, 1)
    own = np.isfinite(p) & (p > lo + 1.0) & ~(o.cruise.values == 1)
    dt = np.clip(np.append(np.diff(t), 0.25), 0, 1.0)
    secs = float(dt[own].sum())
    if secs < 30:
        return {'fotMin': secs / 60}
    dp = np.append(np.diff(p), 0.0)
    step = own & np.append(own[1:], False) & (dt < 1.0)
    travel = float(np.abs(dp[step]).sum())
    # Vändningar: riktningen byter efter minst 1 procentenhets rörelse (små darr räknas inte)
    rev, anchor, direction = 0, None, 0
    for v, ok in zip(p, own):
        if not ok:
            anchor, direction = None, 0
            continue
        if anchor is None:
            anchor = v
            continue
        d = v - anchor
        if abs(d) >= 1.0:
            nd = 1 if d > 0 else -1
            if direction and nd != direction:
                rev += 1
            direction, anchor = nd, v
        elif direction and (v - anchor) * direction > 0:
            anchor = v
    hp = p - pd.Series(p).rolling(13, center=True, min_periods=3).median().values      # ca 3 s
    return {
        'fotMin': secs / 60,
        'pedalVägMin': travel / secs * 60,            # procentenheter pedalrörelse per minut
        'pedalVändMin': rev / secs * 60,              # byten av riktning per minut
        'pedalDarr': float(np.nanstd(hp[own])),       # snabba småändringar (procentenheter)
        'pedalMedian': float(np.nanmedian(p[own]) - lo),
    }


def smooth_stats(run) -> dict:
    f = run.frame
    mov = (f.v.values > 3) & ~f.gap.values
    if mov.sum() < 60:
        return {}
    a, j, v = f.a.values, f.jerk.values, f.v.values
    side = f.side.values * G if f.side.notna().sum() > 30 else np.full(len(f), np.nan)
    # Åksjukedos: de långsamma svängningarna (ca 0,1–0,5 Hz) längs och tvärs bilen, summerade över tiden.
    # Samma tanke som MSDV i ISO 2631, men på sekunddata: jämför körningar, läs inte talet som absolut.
    lon_lf = _bandpass(a, 2, 10)
    lat_lf = _bandpass(np.nan_to_num(side), 2, 10)
    dose = float(np.sqrt(np.sum((lon_lf[mov] ** 2 + lat_lf[mov] ** 2) * f.dt.values[mov])))
    minutes = float(f.dt.values[mov].sum()) / 60
    fast = mov & (f.vKmh.values > 30)
    dev = f.vKmh.values - pd.Series(f.vKmh.values).rolling(31, center=True, min_periods=5).mean().values
    # Förutsägbarhet: hur mycket farten ändras på 5 s, och hur mycket av det som en rak
    # fortsättning (fart + 5 s × nuvarande acceleration) inte fångar.
    h = 5
    ok = mov[:-h] & mov[h:] & ((f.t.values[h:] - f.t.values[:-h]) < h + 1.5)
    d5 = (v[h:] - v[:-h])[ok] * 3.6
    lin = (v[h:] - (v[:-h] + h * a[:-h]))[ok] * 3.6
    # Hoptryckbarhet: fart (0,5 km/h) och pedal (1 %) som steg per sekund, packade med zlib
    q = np.round(np.nan_to_num(f.vKmh.values[mov]) * 2).astype(np.int16)
    pq = np.round(np.nan_to_num(f.pedal.values[mov])).astype(np.int16)
    blob = np.diff(q).astype(np.int8).tobytes() + np.diff(pq).astype(np.int8).tobytes()
    bits = len(zlib.compress(blob, 9)) * 8 / max(1, mov.sum())
    return {
        'accRms': float(np.sqrt(np.mean(a[mov] ** 2))),
        'ryckRms': float(np.sqrt(np.mean(j[mov] ** 2))),
        'gasP95': float(np.percentile(a[mov], 95)), 'bromsP95': float(-np.percentile(a[mov], 5)),
        'sidP95': float(np.nanpercentile(np.abs(side[mov]), 95)) if np.isfinite(side[mov]).sum() > 30 else np.nan,
        'fartVågKmh': float(np.nanstd(dev[fast])) if fast.sum() > 60 else np.nan,
        'åksjukedos': dose, 'åksjukePerMin': dose / np.sqrt(minutes) if minutes > 1 else np.nan,
        'ändring5sKmh': float(np.sqrt(np.mean(d5 ** 2))) if len(d5) > 30 else np.nan,
        'överraskning5sKmh': float(np.sqrt(np.mean(lin ** 2))) if len(lin) > 30 else np.nan,
        'bitarPerS': float(bits),
    }


@metrics.provider
def driver_metrics(run) -> dict:
    return {**pedal_stats(run), **smooth_stats(run)}


@command('driver', 'förarens stil: pedalens småarbete, mjukhet, åksjukedos, förutsägbarhet', 'Föraren', runs='*', args=[
    arg('--per', choices=['körning', 'ljus', 'mål'], default='körning', help='gruppera raderna (standard: en rad per körning)'),
])
def cmd_driver(ctx):
    """Mått på hur bilen körs, oberoende av appens råd.

    pedalVägMin    hur många procentenheter gaspedalen rör sig per minut när föraren själv gasar
    pedalVändMin   byten av riktning per minut (minst 1 procentenhets rörelse)
    pedalDarr      snabba småändringar i pedalen (standardavvikelse, procentenheter)
    accRms/ryckRms effektivvärde av acceleration (m/s²) och ryck (m/s³) i rörelse
    gasP95/bromsP95/sidP95  de 5 % hårdaste ögonblicken (m/s²)
    fartVågKmh     hur mycket farten pendlar kring sitt 30-sekundersmedel över 30 km/h
    åksjukedos     de långsamma svängningarna (0,1–0,5 Hz) summerade; PerMin = oberoende av körningens längd
    ändring5sKmh   hur mycket farten ändras på 5 s; överraskning5sKmh = den del en rak fortsättning missar
    bitarPerS      hur många bitar per sekund som behövs för att beskriva fart och pedal (lågt = jämn körning)

    Diagrammet visar alla sekunder i ett kraftdiagram: sidokraft mot kraft längs bilen.
    Samma nyckeltal finns i `trend`, t.ex. `trend -y pedalVändMin,ryckRms` för att se en inlärningskurva.
    """
    rows = []
    for r in ctx.runs:
        m = metrics.base_metrics(r)
        rows.append({'nr': r.index, 'start': m['start'], 'mål': m['mål'], 'ljus': m.get('ljus', ''),
                     'farthållarePct': np.nan, **driver_metrics(r)})
        f = r.frame
        tot = float(f.dt.sum()) or 1.0
        rows[-1]['farthållarePct'] = float(f.dt[f.cruise == 1].sum() / tot * 100)
    df = pd.DataFrame(rows)
    if ctx.args.per != 'körning' and len(df):
        num = [c for c in df.columns if c not in ('nr', 'start', 'mål', 'ljus')]
        g = df.groupby(ctx.args.per)
        df = g[num].mean().reset_index()
        df.insert(1, 'körningar', g.size().values)
    ctx.out.table(df, 'Förarens stil per ' + ctx.args.per)

    # Kraftdiagram (g-g): var i planet längs/tvärs tillbringas tiden?
    lon, lat = [], []
    for r in ctx.runs:
        f = r.frame
        mov = (f.v.values > 3) & f.side.notna().values
        lon.append(f.a.values[mov])
        lat.append(f.side.values[mov] * G)
    lon, lat = np.concatenate(lon), np.concatenate(lat)
    if len(lon) < 100:
        ctx.out.note('För lite sidokraftsdata för kraftdiagrammet.')
        return
    style.apply()
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(6.6, 6.0))
    lim = max(2.0, float(np.ceil(np.percentile(np.abs(np.concatenate([lon, lat])), 99.8) * 2) / 2))
    hb = ax.hexbin(lat, lon, gridsize=45, extent=(-lim, lim, -lim, lim), bins='log', cmap=style.SEQ, mincnt=1, linewidths=0)
    for rad in (1.0, 2.0, 3.0):
        if rad <= lim:
            th = np.linspace(0, 2 * np.pi, 200)
            ax.plot(rad * np.cos(th), rad * np.sin(th), color=style.INK2, linewidth=0.7, linestyle=(0, (4, 3)))
            ax.annotate(f'{rad:g} m/s²', (rad * 0.71, rad * 0.71), xytext=(2, 2), textcoords='offset points', fontsize=7.5, color=style.INK2)
    ax.set_xlim(-lim, lim)
    ax.set_ylim(-lim, lim)
    ax.set_aspect('equal')
    ax.set_xlabel('sidokraft (m/s²): vänster ←  → höger')
    ax.set_ylabel('längs bilen (m/s²): broms ↓  ↑ gas')
    ax.set_title('tid per ruta (mörkare = mer)')
    style.colorbar(fig, hb, ax, 'sekunder (logaritmisk skala)')
    style.title(fig, 'Kraftdiagram', f'{len(ctx.runs)} körningar · {len(lon)} sekunder i rörelse')
    ctx.out.fig(fig)
    ctx.out.note(f'Hälften av tiden ligger den sammanlagda kraften under {np.median(np.hypot(lon, lat)):.2f} m/s², '
                 f'95 % under {np.percentile(np.hypot(lon, lat), 95):.2f} m/s².')
