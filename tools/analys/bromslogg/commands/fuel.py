"""Bränsle och energi: states, fuelmap, steady, cold, energy, ghost."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import metrics, style
from ..cli import arg, command
from ..frame import G, STATES, state_runs

LHV = {1: ('bensin', 32.0e6), 4: ('diesel', 35.9e6)}       # J per liter


def pooled(runs, cols=None) -> pd.DataFrame:
    """Alla körningars frame i en tabell, med kolumnen nr."""
    parts = []
    for r in runs:
        f = r.frame if cols is None else r.frame[[c for c in cols if c in r.frame]]
        f = f.copy()
        f.insert(0, 'nr', r.index)
        parts.append(f)
    return pd.concat(parts, ignore_index=True)


# ---- states --------------------------------------------------------------

@command('states', 'andel av tid, sträcka och bränsle per körläge', 'Bränsle och energi', runs='*')
def cmd_states(ctx):
    """Hur körningen fördelar sig på gas, rullning (bränsle på), motorbroms (bränsle av), broms och stillastående.

    Broms är skattad: gasen släppt och bilen bromsar minst 0,8 m/s² mer än rullmodellen säger.
    Farthållaren räknas som gas.
    """
    rows, shares = [], []
    for r in ctx.runs:
        f = r.frame
        tot_t, tot_d, tot_f = f.dt.sum(), f.dist.iloc[-1], f.fuelMl.sum()
        ds = np.append(np.diff(f.dist.values), 0)
        share = {}
        for s in STATES:
            m = (f.state == s).values
            if not m.any():
                continue
            rows.append({'nr': r.index, 'läge': s, 'tid%': f.dt[m].sum() / tot_t * 100, 'sträcka%': ds[m].sum() / tot_d * 100 if tot_d else np.nan,
                         'bränsle%': f.fuelMl[m].sum() / tot_f * 100 if tot_f else np.nan, 'bränsleMl': f.fuelMl[m].sum(),
                         'l/h': f.fuelMl[m].sum() / f.dt[m].sum() * 3.6 if f.dt[m].sum() else np.nan,
                         'avsnitt': int((state_runs(f).state == s).sum())})
            share[s] = f.dt[m].sum() / tot_t * 100
        shares.append(share)
        cr = float(f.dt[f.cruise == 1].sum() / tot_t * 100)
        rows.append({'nr': r.index, 'läge': '(varav farthållare)', 'tid%': cr, 'sträcka%': np.nan, 'bränsle%': np.nan,
                     'bränsleMl': f.fuelMl[f.cruise == 1].sum(), 'l/h': np.nan, 'avsnitt': 0})
    ctx.out.table(pd.DataFrame(rows), 'Körlägen per körning', max_rows=200)
    style.apply()
    import matplotlib.pyplot as plt
    n = len(ctx.runs)
    fig, ax = plt.subplots(figsize=(11, 0.42 * n + 1.5))
    y = np.arange(n)
    left = np.zeros(n)
    for s in style.STATE_ORDER:
        w = np.array([sh.get(s, 0) for sh in shares])
        ax.barh(y, np.maximum(w - 0.35, 0), left=left, height=0.5, color=style.STATE_COLORS[s], label=s)   # 0,35 % luft mellan delarna
        for yi, (l, wi) in enumerate(zip(left, w)):
            if wi >= 6:
                ink = '#0b0b0b' if s in ('stilla',) else '#ffffff'
                ax.text(l + 0.8, yi, f'{wi:.0f}%', va='center', ha='left', fontsize=8, color=ink)
        left += w
    ax.set_yticks(y)
    ax.set_yticklabels([r.label for r in ctx.runs])
    ax.invert_yaxis()
    ax.set_xlim(0, 100)
    ax.set_xlabel('andel av tiden (%)')
    ax.grid(axis='y', visible=False)
    style.title(fig, 'Körlägen: andel av tiden', legend_ax=ax, ncol=5)
    ctx.out.fig(fig)


# ---- fuelmap -------------------------------------------------------------

def _binned(df, xcol, ycol, vcol, xb, yb, min_n=4):
    """Median av vcol i rutor av (xcol, ycol). Ger (matris[y, x], antal)."""
    xi = np.digitize(df[xcol], xb) - 1
    yi = np.digitize(df[ycol], yb) - 1
    med = np.full((len(yb) - 1, len(xb) - 1), np.nan)
    cnt = np.zeros_like(med)
    ok = (xi >= 0) & (xi < len(xb) - 1) & (yi >= 0) & (yi < len(yb) - 1) & df[vcol].notna().values
    g = pd.DataFrame({'x': xi[ok], 'y': yi[ok], 'v': df[vcol].values[ok]}).groupby(['y', 'x']).v.agg(['median', 'size'])
    for (yy, xx), row in g.iterrows():
        cnt[yy, xx] = row['size']
        if row['size'] >= min_n:
            med[yy, xx] = row['median']
    return med, cnt


def steady(df: pd.DataFrame) -> pd.DataFrame:
    """Jämn fart på nästan plan väg med gas (eller farthållare)."""
    return df[(df.a.abs() < 0.15) & (df.grade.abs() < 0.015) & (df.state == 'gas') & (df.vKmh >= 15) & df.fuelLh.notna()]


@command('fuelmap', 'bränsleflödet som karta över fart och acceleration, och kurvan vid jämn fart', 'Bränsle och energi', runs='*', args=[
    arg('--varm', action='store_true', help='bara varm motor (kylvätska minst 70 °C)'),
])
def cmd_fuelmap(ctx):
    """Bilens egen bränslekarta ur OBD-värdena, från alla valda körningar tillsammans.

    Vänster: flöde (l/h) per fart och acceleration. Höger: per varvtal och motorlast.
    Tabellen: förbrukning vid jämn fart på plan väg (|a| < 0,15 m/s², lutning under 1,5 %).
    """
    df = pooled(ctx.runs)
    df = df[df.fuelLh.notna() & (df.state != 'stilla')]
    if ctx.args.varm:
        df = df[df.coolant >= 70]
    if len(df) < 200:
        raise SystemExit('För lite bränsledata i valda körningar.')
    vb, ab = np.arange(0, 121, 10), np.arange(-1.5, 1.51, 0.25)
    m1, _ = _binned(df, 'vKmh', 'a', 'fuelLh', vb, ab)
    rb, lb = np.arange(750, 3751, 250), np.arange(0, 101, 10)
    m2, _ = _binned(df, 'rpm', 'load', 'fuelLh', rb, lb)
    style.apply()
    import matplotlib.pyplot as plt
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4.4))
    vmax = np.nanpercentile(np.concatenate([m1.ravel(), m2.ravel()]), 97)
    im = a1.pcolormesh(vb, ab, m1, cmap=style.SEQ, vmin=0, vmax=vmax, edgecolors=style.SURFACE, linewidth=0.8)
    a1.set_xlabel('fart (km/h)'); a1.set_ylabel('acceleration (m/s²)'); a1.set_title('flöde per fart och acceleration')
    a2.pcolormesh(rb, lb, m2, cmap=style.SEQ, vmin=0, vmax=vmax, edgecolors=style.SURFACE, linewidth=0.8)
    a2.set_xlabel('varvtal (varv/min)'); a2.set_ylabel('motorlast (%)'); a2.set_title('flöde per varvtal och last')
    for a in (a1, a2):
        a.grid(False)
    style.title(fig, 'Bränsleflöde (l/h, median per ruta)',
                f'{len(ctx.runs)} körningar, {len(df)} sekunder i rörelse' + (' · bara varm motor' if ctx.args.varm else '') + ' · tomma rutor har under 4 mätpunkter')
    style.colorbar(fig, im, [a1, a2], 'l/h')
    ctx.out.fig(fig)
    st = steady(df)
    st = st.assign(bin=(st.vKmh // 10 * 10).astype(int))
    g = st.groupby('bin').agg(sekunder=('fuelLh', 'size'), lh=('fuelLh', 'median'), rpm=('rpm', 'median'), last=('load', 'median'))
    g = g[g.sekunder >= 8].reset_index().rename(columns={'bin': 'kmh från'})
    g['l100'] = g.lh / (g['kmh från'] + 5) * 100
    ctx.out.table(g[['kmh från', 'sekunder', 'lh', 'l100', 'rpm', 'last']], 'Jämn fart, lutning under 1,5 % (rå median per 10 km/h)')
    ctx.out.note('Rå median: backarna är inte borträknade, och låga farter körs oftare uppför. För plan väg, se `steady`.')
    idle = pooled(ctx.runs)
    idle = idle[(idle.state == 'stilla') & idle.fuelLh.notna() & (idle.fuelLh > 0.2)]
    if len(idle) >= 10:
        ctx.out.note(f'\nTomgång stillastående: median {idle.fuelLh.median():.2f} l/h ({len(idle)} s).')


# ---- steady --------------------------------------------------------------

SPEED_EDGES = np.arange(5, 156, 10)        # fartklasser kring jämna tiotal: 35–45 km/h är klassen "40"
SPEED_MID = (SPEED_EDGES[:-1] + SPEED_EDGES[1:]) / 2


def _height(f: pd.DataFrame, source: str) -> np.ndarray:
    """Höjd att räkna stigning ur. 'gps' = GPS-höjden, utjämnad med median över 11 s. 'profil' = appens profil.

    Appens profil bygger delvis på bränsleflödet (backen som bilen känner den), så den kan inte
    användas för att räkna bort backarnas bränsle: då förklarar bränslet sig självt.
    """
    if source == 'profil':
        return f.h.values
    return pd.Series(f.alt.values).rolling(11, center=True, min_periods=4).median().values


def gas_windows(runs, chunk: float = 30.0, warm: float = 60.0, height: str = 'gps'):
    """Sammanhängande körning med gas (eller farthållare), delad i bitar om högst chunk sekunder.

    Per bit: tid, tid × fart, tid × fart³, stigning (m), farthöjd (m, ändringen i v²/2g) och bränsle (ml).
    Ger (tabell, tid per fartklass i timmar [bit, klass]).
    """
    rows, tb = [], []
    nb = len(SPEED_EDGES) - 1
    for r in runs:
        f = r.frame
        if f.empty or f.fuelL.iloc[-1] <= 0.005:
            continue
        n, t, v = len(f), f.t.values, f.v.values
        alt = _height(f, height)
        ok = (f.state.values == 'gas') & ~f.gap.values & (f.vKmh.values >= 5) & np.isfinite(alt)
        if warm > 0:
            ok &= np.nan_to_num(f.coolant.values, nan=-99.0) >= warm
        i = 0
        while i < n:
            if not ok[i]:
                i += 1
                continue
            j = i
            while j + 1 < n and ok[j + 1] and t[j + 1] - t[i] < chunk:
                j += 1
            if t[j] - t[i] >= 8:
                dt = np.diff(t[i:j + 1])
                vm = (v[i:j] + v[i + 1:j + 1]) / 2
                row = np.zeros(nb)
                np.add.at(row, np.clip(np.digitize(vm * 3.6, SPEED_EDGES) - 1, 0, nb - 1), dt / 3600)
                tb.append(row)
                rows.append({'nr': r.index, 't0': float(t[i]), 'dur': float(t[j] - t[i]), 'T': dt.sum() / 3600,
                             'V1': (dt * vm).sum() / 3600, 'V3': (dt * vm ** 3).sum() / 3600,
                             'dh': float(alt[j] - alt[i]), 'dk': float((v[j] ** 2 - v[i] ** 2) / 2 / G),
                             'ml': float((f.fuelL.values[j] - f.fuelL.values[i]) * 1000)})
            i = j + 1
    return pd.DataFrame(rows), (np.array(tb) if tb else np.zeros((0, nb)))


def fit_speed_curve(w: pd.DataFrame, idx=None) -> np.ndarray:
    """Bokföring av bränslet: ml = c0·tid + c1·∫v dt + c3·∫v³ dt + kH·stigning + kK·farthöjd.

    De tre första termerna är vad farten själv drar på plan väg (tomgång och friktion, rullmotstånd,
    luftmotstånd). Ger [c0, c1, c3, kH, kK] i ml per timme, ml per (m/s · h), ml per ((m/s)³ · h) och ml per meter.
    Varje bit vägs så att långa och korta bitar får lika stort relativt fel.
    """
    X = w[['T', 'V1', 'V3', 'dh', 'dk']].values
    y = w.ml.values
    wt = 1 / np.sqrt(w.dur.values)
    if idx is not None:
        X, y, wt = X[idx], y[idx], wt[idx]
    return np.linalg.lstsq(X * wt[:, None], y * wt, rcond=None)[0]


def curve_lh(c, kmh):
    """Flödet (l/h) i jämn fart på plan väg enligt kurvan."""
    v = np.asarray(kmh, dtype=float) / 3.6
    return (c[0] + c[1] * v + c[2] * v ** 3) / 1000


def steady_stretches(runs, warm: float = 60.0, span: float = 5.0, min_s: float = 20.0, height: str = 'gps') -> pd.DataFrame:
    """Sträckor där farten håller sig inom span km/h i minst min_s sekunder, med gas hela vägen."""
    rows = []
    for r in runs:
        f = r.frame
        if f.empty or f.fuelL.iloc[-1] <= 0.005:
            continue
        n, t, kmh, v = len(f), f.t.values, f.vKmh.values, f.v.values
        alt = _height(f, height)
        ok = (f.state.values == 'gas') & ~f.gap.values & (kmh >= 15) & np.isfinite(alt)
        if warm > 0:
            ok &= np.nan_to_num(f.coolant.values, nan=-99.0) >= warm
        i = 0
        while i < n:
            if not ok[i]:
                i += 1
                continue
            j, lo, hi = i, kmh[i], kmh[i]
            while j + 1 < n and ok[j + 1]:
                lo2, hi2 = min(lo, kmh[j + 1]), max(hi, kmh[j + 1])
                if hi2 - lo2 > span:
                    break
                lo, hi, j = lo2, hi2, j + 1
            m = f.dist.values[j] - f.dist.values[i]
            if t[j] - t[i] >= min_s and m > 50:
                rows.append({'nr': r.index, 't0': float(t[i]), 'dur': float(t[j] - t[i]), 'm': float(m),
                             'kmh': float(m / (t[j] - t[i]) * 3.6), 'ml': float((f.fuelL.values[j] - f.fuelL.values[i]) * 1000),
                             'dh': float(alt[j] - alt[i]), 'dk': float((v[j] ** 2 - v[i] ** 2) / 2 / G),
                             'cruise': float(np.mean(f.cruise.values[i:j + 1] == 1))})
            i = j + 1
    d = pd.DataFrame(rows)
    if len(d):
        d['cls'] = (np.round(d.kmh / 10) * 10).astype(int)
    return d


@command('steady', 'förbrukning per fart på plan väg, med backar och fartökning borträknade', 'Bränsle och energi', runs='*', args=[
    arg('--varm', type=float, default=60.0, metavar='C', help='bara när kylvätskan är minst så varm (standard 60; 0 = allt)'),
    arg('--höjd', choices=['gps', 'profil'], default='gps', help='höjdkälla för stigningen (standard gps; appens profil bygger delvis på bränslet)'),
    arg('--bit', type=float, default=30.0, metavar='S', help='längsta bit i bokföringen, sekunder (standard 30)'),
    arg('--spann', type=float, default=5.0, metavar='KMH', help='hur mycket farten får variera i en sträcka med jämn fart (standard 5)'),
])
def cmd_steady(ctx):
    """Vad bilen drar i jämn fart på plan väg, per fart. Två oberoende sätt att räkna, som ska ge samma svar.

    1. Bokföring av all körning med gas. Varje bit om högst 30 s har ett bränsle, en tid i varje fart, en
       stigning och en fartökning. En anpassning delar bränslet mellan farten själv (tomgång och friktion,
       rullmotstånd, luftmotstånd), stigningen (ml per meter) och fartökningen (ml per meter farthöjd, v²/2g).
       Det som blir kvar för farten själv är kurvan: l100 med ett spann (l100Låg–l100Hög) som täcker 90 %
       av anpassningarna när bitarna dras om slumpvis. friKlassL100 är samma bokföring utan kurvform.
    2. Sträckor med jämn fart (farten inom 5 km/h i minst 20 s). Bränsle delat med sträcka, per fartklass,
       minus stigningens och fartökningens del: jämnL100. jämnRåL100 är samma tal utan avdrag.

    Stigningen tas ur GPS-höjden. Appens höjdprofil bygger delvis på bränsleflödet och duger inte här.
    Fartklassen 60 betyder 55–65 km/h. underlag säger hur mycket data talet vilar på.
    """
    a = ctx.args
    w, tb = gas_windows(ctx.runs, a.bit, a.varm, a.höjd)
    if len(w) < 12:
        raise SystemExit('För lite körning med gas och varm motor (pröva --varm 0).')
    c = fit_speed_curve(w)
    k_h, k_k = float(c[3]), float(c[4])
    rng = np.random.default_rng(0)
    boot = np.array([fit_speed_curve(w, rng.integers(0, len(w), len(w))) for _ in range(400)])
    sec = tb.sum(axis=0) * 3600
    # samma bokföring utan kurvform: ett flöde per fartklass
    have = sec > 0
    wt = 1 / np.sqrt(w.dur.values)
    free = np.linalg.lstsq(tb[:, have] * wt[:, None], (w.ml.values - k_h * w.dh.values - k_k * w.dk.values) * wt, rcond=None)[0]
    free_lh = np.full(len(sec), np.nan)
    free_lh[have] = free / 1000
    st = steady_stretches(ctx.runs, a.varm, a.spann, 20.0, a.höjd)
    rows = []
    for k, mid in enumerate(SPEED_MID):
        if sec[k] < 30:
            continue
        lh = float(curve_lh(c, mid))
        bl = curve_lh(boot.T, mid) / mid * 100
        row = {'kmh': int(mid), 'gasSek': float(sec[k]), 'l100': lh / mid * 100, 'l100Låg': float(np.percentile(bl, 5)),
               'l100Hög': float(np.percentile(bl, 95)), 'lh': lh,
               'friKlassL100': float(free_lh[k] / mid * 100) if sec[k] >= 200 and free_lh[k] > 0 else np.nan}
        g = st[st.cls == int(mid)] if len(st) else st
        km = float(g.m.sum()) / 1000 if len(g) else 0.0
        if km >= 0.5:
            raw = g.ml.sum() / g.m.sum() * 100
            row.update({'jämnL100': float((g.ml.sum() - k_h * g.dh.sum() - k_k * g.dk.sum()) / g.m.sum() * 100), 'jämnRåL100': float(raw),
                        'jämnKm': km, 'stigningM': float(g.dh.sum()), 'körningar': int(g.nr.nunique())})
        else:
            row.update({'jämnL100': np.nan, 'jämnRåL100': np.nan, 'jämnKm': km, 'stigningM': np.nan, 'körningar': 0})
        row['underlag'] = 'gott' if sec[k] >= 300 and km >= 3 else 'tunt' if sec[k] >= 100 else 'mycket tunt'
        rows.append(row)
    if not rows:
        raise SystemExit('Ingen fartklass har minst 30 s körning med gas.')
    df = pd.DataFrame(rows)
    ctx.out.table(df, 'Förbrukning i jämn fart på plan väg')
    name, lhv = fuel_type(ctx.runs)
    cool = f'kylvätska minst {a.varm:g} °C' if a.varm > 0 else 'alla motortemperaturer'
    ctx.out.note(f'\nUnderlag: {len(w)} bitar med gas ({w.dur.sum() / 60:.0f} min, {cool}) ur {w.nr.nunique()} körningar, '
                 f'och {len(st)} sträckor med jämn fart ({(st.m.sum() / 1000 if len(st) else 0):.0f} km).')
    ctx.out.note(f'En meter stigning kostar {k_h:.2f} ml, dvs. {k_h:.1f} l/100 km extra per procent lutning. '
                 f'Det motsvarar massa ÷ verkningsgrad = {k_h * 1e-3 * lhv / G:.0f} kg ({name}).')
    ke = lambda v0, v1: ((v1 / 3.6) ** 2 - (v0 / 3.6) ** 2) / 2 / G * k_k        # noqa: E731
    ctx.out.note(f'Fartökning kostar {k_k:.2f} ml per meter farthöjd: 0 till 50 km/h är {ke(0, 50):.0f} ml, 50 till 80 är {ke(50, 80):.0f} ml, '
                 f'utöver vad farten själv drar under tiden.')
    good = df[df.underlag != 'mycket tunt']
    if len(good) >= 3:
        grid = np.arange(good.kmh.min(), good.kmh.max() + 0.5, 1.0)
        best = grid[np.argmin(curve_lh(c, grid) / grid)]
        if good.kmh.min() < best < good.kmh.max():
            ctx.out.note(f'Lägst förbrukning per km enligt kurvan: kring {best:.0f} km/h.')
        else:
            ctx.out.note(f'Kurvan har sitt lägsta värde i kanten av det uppmätta området ({best:.0f} km/h): var den vänder går inte att säga.')
    if len(st):
        per = st.groupby(['cls', 'nr']).apply(lambda g: pd.Series({
            'km': g.m.sum() / 1000, 'jämnRåL100': g.ml.sum() / g.m.sum() * 100,
            'jämnL100': (g.ml.sum() - k_h * g.dh.sum() - k_k * g.dk.sum()) / g.m.sum() * 100,
            'stigningM': g.dh.sum(), 'farthållarePct': np.average(g.cruise, weights=g.m) * 100}), include_groups=False).reset_index()
        per = per[per.km >= 0.5].rename(columns={'cls': 'kmh'})
        if len(per):
            ctx.out.table(per, 'Jämn fart per körning (minst 0,5 km): så mycket skiljer det mellan dagar')
    ctx.out.note('Att tänka på: bränslet räknas ur luftflödet om bilen inte ger flödet själv, vinden är okänd, och allt gäller de här\n'
                 'körningarnas väder och däck. Tal med tunt underlag flyttar sig när fler körningar läggs till.')

    fig, axes = style.panels(2, ratios=[3, 1.1], height=1.45, sharex=True)
    ax = axes[0]
    lo_k, hi_k = df.kmh.min() - 5, df.kmh.max() + 5
    grid = np.linspace(lo_k, hi_k, 120)
    bg = np.array([curve_lh(b, grid) / grid * 100 for b in boot])
    ax.fill_between(grid, np.percentile(bg, 5, axis=0), np.percentile(bg, 95, axis=0), color=style.BLUE, alpha=0.16, linewidth=0)
    ax.plot(grid, curve_lh(c, grid) / grid * 100, color=style.BLUE, linewidth=1.8, label='kurva ur all körning med gas')
    d2 = df[df.jämnL100.notna()]
    ax.plot(d2.kmh, d2.jämnL100, 'o', markersize=8, color=style.ORANGE, markeredgecolor=style.SURFACE, markeredgewidth=1.4,
            linestyle='none', label='uppmätt i jämn fart, backarna borträknade', zorder=4)
    for x, yv in zip(d2.kmh, d2.jämnL100):
        ax.annotate(f'{yv:.1f}'.replace('.', ','), (x, yv), xytext=(0, 9), textcoords='offset points', ha='center', fontsize=8, color=style.INK)
    solid = df[df.underlag != 'mycket tunt']
    top = float(np.nanmax([(solid if len(solid) else df).l100Hög.max(), d2.jämnL100.max() if len(d2) else 0]))
    ax.set_ylim(0, top * 1.25)
    ax.set_xlim(lo_k, hi_k)
    ax.set_title('l/100 km på plan väg')
    axes[1].bar(df.kmh, df.gasSek / 60, width=8.2, color=style.BLUE, linewidth=0)
    axes[1].set_title('underlag: minuter med gas per fartklass')
    axes[1].set_xlabel('fart (km/h)')
    axes[1].set_xticks(df.kmh)
    style.title(fig, 'Förbrukning i jämn fart på plan väg',
                f'{w.nr.nunique()} körningar · {cool} · stigning ur {"GPS-höjden" if a.höjd == "gps" else "appens profil"} · band = 90 % av omdragningarna',
                legend_ax=ax, ncol=2)
    ctx.out.fig(fig)


# ---- cold ----------------------------------------------------------------

@command('cold', 'vad kall motor kostar: flöde mot kylvätskans temperatur', 'Bränsle och energi', runs='*', args=[
    arg('--varm', type=float, default=70, metavar='C', help='gräns för varm motor (°C, standard 70)'),
])
def cmd_cold(ctx):
    """Jämför bränsleflödet med vad varm motor drar vid samma fart och acceleration.

    Referensen är medianflödet per ruta (10 km/h × 0,25 m/s²) med varm motor, från alla valda körningar.
    Överskottet är uppmätt minus referens, summerat över de sekunder där referens finns.
    """
    warm_c = ctx.args.varm
    df = pooled(ctx.runs)
    df = df[df.fuelLh.notna() & df.coolant.notna() & (df.state != 'stilla')].copy()
    vb, ab = np.arange(0, 131, 10), np.arange(-2, 2.01, 0.25)
    ref, _ = _binned(df[df.coolant >= warm_c], 'vKmh', 'a', 'fuelLh', vb, ab, min_n=5)
    xi = np.clip(np.digitize(df.vKmh, vb) - 1, 0, len(vb) - 2)
    yi = np.clip(np.digitize(df.a, ab) - 1, 0, len(ab) - 2)
    df['ref'] = ref[yi, xi]
    df = df[df.ref.notna()]
    df['overMl'] = (df.fuelLh - df.ref) * df.dt / 3.6
    df['tempBin'] = (df.coolant // 10 * 10).astype(int)
    g = df.groupby('tempBin').agg(sekunder=('dt', 'sum'), uppmättLh=('fuelLh', 'mean'), varmRefLh=('ref', 'mean'), överMl=('overMl', 'sum')).reset_index()
    g['kvot'] = g.uppmättLh / g.varmRefLh
    ctx.out.table(g.rename(columns={'tempBin': 'kylvätska från °C'}), 'Flöde mot temperatur, alla valda körningar (i rörelse)')
    rows = []
    for r in ctx.runs:
        d = df[df.nr == r.index]
        f = r.frame
        c = f.coolant.dropna()
        if d.empty or c.empty:
            continue
        cold = d[d.coolant < warm_c]
        t_warm = f.t[f.coolant >= warm_c].min() if (f.coolant >= warm_c).any() else np.nan
        idle_cold = f[(f.state == 'stilla') & (f.coolant < warm_c)]
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'kylStartC': float(c.iloc[0]), 'kylSlutC': float(c.iloc[-1]),
                     'minTillVarm': t_warm / 60 if np.isfinite(t_warm) else np.nan,
                     'kallaSek': float(cold.dt.sum()), 'överMl': float(cold.overMl.sum()),
                     'över%': float(cold.overMl.sum() / (cold.ref * cold.dt / 3.6).sum() * 100) if len(cold) else np.nan,
                     'andelAvKörningen%': float(cold.overMl.sum() / max(f.fuelMl.sum(), 1e-9) * 100),
                     'tomgångKallMl': float(idle_cold.fuelMl.sum())})
    ctx.out.table(pd.DataFrame(rows), f'Kallkörningens överskott per körning (under {warm_c:.0f} °C, jämfört med varm motor)')
    runs = ctx.runs[:style.MAX_SERIES]
    fig, axes = style.panels(2, height=2.4, sharex=False)
    for i, r in enumerate(runs):
        f = r.frame
        axes[0].plot(*style.broken(f.t / 60, f.coolant, 10 / 60), color=style.SERIES[i], label=r.label)
    style.refline(axes[0], y=warm_c, label=f'varm: {warm_c:.0f} °C')
    axes[0].set_title('kylvätska (°C) mot tid (min)')
    axes[1].bar(g.tempBin + 5, g.kvot, width=7, color=style.BLUE)
    style.refline(axes[1], y=1.0, label='som varm motor')
    axes[1].set_title('uppmätt flöde / varm referens, per kylvätsketemperatur (°C)')
    style.title(fig, 'Kall motor', legend_ax=axes[0])
    ctx.out.fig(fig)


# ---- energy --------------------------------------------------------------

def fuel_type(runs):
    for r in runs:
        sl = r.slow
        if 'fuelType' in sl and sl.fuelType.notna().any():
            return LHV.get(int(sl.fuelType.dropna().iloc[0]), LHV[1])
    return LHV[1]


def run_mass(run, arg_mass):
    if arg_mass:
        return float(arg_mass), 'angiven'
    w = (run.settings.get('vehicle') or {}).get('weightT')
    if w:
        return float(w) * 1000, 'ur appens inställning'
    return 1500.0, 'antagen (ange med --massa)'


@command('energy', 'energibudget: vart tog bränslet vägen?', 'Bränsle och energi', runs='*', args=[
    arg('--massa', type=float, metavar='KG', help='bilens massa med förare (standard: appens inställning, annars 1500)'),
])
def cmd_energy(ctx):
    """Bränslets energi fördelad på luftmotstånd, rullmotstånd, bromsar, höjd, tomgång och motorns förluster.

    Luft och rull räknas med rullmodellen (C·v² och A). A är mätt med släppt gas i växel och innehåller
    därför också motorns friktion. Broms är inbromsning utöver rullmodellen. Resten av bränslets energi
    blir "motor och drivlina" (värme). Allt utom bränslet skalar med massan, som oftast är antagen:
    se andelarna som en bild, inte som mätvärden.
    """
    name, lhv = fuel_type(ctx.runs)
    parts = ['luft', 'rull+friktion (A)', 'broms', 'höjd', 'tomgång stilla', 'motor och drivlina']
    rows, shares = [], []
    note = None
    for r in ctx.runs:
        f = r.frame
        m, note = run_mass(r, ctx.args.massa)
        fuel_j = f.fuelL.iloc[-1] * lhv
        if fuel_j <= 0:
            continue
        aero, roll, brake = f.eAero.sum() * m, f.eRoll.sum() * m, f.eBrake.sum() * m
        pot = max(0.0, (f.h.iloc[-1] - f.h.iloc[0]) * G * m)
        idle = f.fuelMl[f.state == 'stilla'].sum() / 1000 * lhv
        wheel = aero + roll + brake + pot
        rest = fuel_j - idle - wheel
        e = [aero, roll, brake, pot, idle, rest]
        kwh = [x / 3.6e6 for x in e]
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'bränsleL': f.fuelL.iloc[-1], 'bränsleKWh': fuel_j / 3.6e6,
                     **{f'{p} kWh': k for p, k in zip(parts, kwh)},
                     'verkningsgrad%': wheel / (fuel_j - idle) * 100 if fuel_j > idle else np.nan,
                     'höjdskillnadM': f.h.iloc[-1] - f.h.iloc[0]})
        shares.append((r, [max(x, 0) / fuel_j * 100 for x in e]))
    if not rows:
        raise SystemExit('Inget bränsle i valda körningar (ingen OBD?).')
    ctx.out.note(f'Bränsle: {name}, {lhv / 3.6e6:.1f} kWh per liter. Massa: {m:.0f} kg ({note}).')
    ctx.out.table(pd.DataFrame(rows), 'Energibudget per körning')
    style.apply()
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(11, 0.42 * len(shares) + 1.6))
    y = np.arange(len(shares))
    left = np.zeros(len(shares))
    colors = style.SERIES[:5] + [style.NEUTRAL]
    for k, p in enumerate(parts):
        w = np.array([s[1][k] for s in shares])
        ax.barh(y, np.maximum(w - 0.35, 0), left=left, height=0.5, color=colors[k], label=p)
        for yi, (l, wi) in enumerate(zip(left, w)):
            if wi >= 5:
                ink = '#0b0b0b' if k in (3, 5) else '#ffffff'
                ax.text(l + 0.8, yi, f'{wi:.0f}%', va='center', ha='left', fontsize=8, color=ink)
        left += w
    ax.set_yticks(y)
    ax.set_yticklabels([s[0].label for s in shares])
    ax.invert_yaxis()
    ax.set_xlim(0, 100)
    ax.set_xlabel('andel av bränslets energi (%)')
    ax.grid(axis='y', visible=False)
    style.title(fig, 'Vart tog bränslet vägen?', f'{name} · massa {m:.0f} kg ({note}) · A innehåller motorns friktion', legend_ax=ax, ncol=6)
    ctx.out.fig(fig)


# ---- ghost ---------------------------------------------------------------

def brake_episodes(f: pd.DataFrame, min_kjt: float = 2.0) -> pd.DataFrame:
    """Inbromsningar: avsnitt med broms, ihopslagna om de ligger inom 3 s från varandra."""
    sr = state_runs(f)
    b = sr[sr.state == 'broms']
    eps = []
    for row in b.itertuples():
        if eps and row.t0 - eps[-1]['t1'] <= 3:
            eps[-1].update(i1=row.i1, t1=row.t1)
        else:
            eps.append({'i0': row.i0, 'i1': row.i1, 't0': row.t0, 't1': row.t1})
    out = []
    for e in eps:
        seg = f.iloc[e['i0']:e['i1'] + 1]
        kjt = float(seg.eBrake.sum())
        if kjt >= min_kjt:
            i_end = min(e['i1'] + 1, len(f) - 1)
            out.append({**e, 'kJt': kjt, 'v0': float(f.v.iloc[e['i0']]), 'v1': float(f.v.iloc[i_end]), 'dist1': float(f.dist.iloc[i_end]), 'i_end': i_end})
    return pd.DataFrame(out)


def ghost_coast(f: pd.DataFrame, i_end: int, model: dict, max_back_m: float = 3000.0):
    """Rullar baklänges från en inbromsnings slut: var hade gasen behövt släppas för att nå samma fart
    på samma plats utan broms? Ger dict eller None (nedförsbacke där rullning inte räcker)."""
    A, C = float(model.get('A') or 0.2), float(model.get('C') or 0.00025)
    d = f.dist.values
    keep = np.concatenate([[True], np.diff(d) > 0.05])
    dk, vk, gk, tk, fk = d[keep], f.v.values[keep], f.grade.values[keep], f.t.values[keep], f.fuelL.values[keep]
    s = float(d[i_end])
    v2 = float(f.v.values[i_end]) ** 2
    t_ghost = 0.0
    step = 5.0
    s_min = max(dk[0], s - max_back_m)
    while s > s_min:
        v = np.sqrt(max(v2, 0.01))
        a = A + C * v * v + G * float(np.interp(s - step / 2, dk, gk))
        if a <= 0.02:
            return None
        nv2 = v2 + 2 * a * step
        t_ghost += step / ((v + np.sqrt(nv2)) / 2)
        s -= step
        v2 = nv2
        if np.sqrt(v2) >= float(np.interp(s, dk, vk)):
            t_rel = float(np.interp(s, dk, tk))
            return {'releaseDist': s, 'releaseT': t_rel, 'releaseKmh': float(np.sqrt(v2) * 3.6),
                    'ghostS': t_ghost, 'actualS': float(f.t.values[i_end] - t_rel),
                    'fuelMl': float((f.fuelL.values[i_end] - np.interp(s, dk, fk)) * 1000)}
    return None


@command('ghost', 'spöket: vad hade sparats om varje inbromsning varit en rullning?', 'Bränsle och energi', runs='*', args=[
    arg('--minst', type=float, default=5.0, metavar='KJT', help='minsta inbromsning att räkna (kJ per ton, standard 5)'),
])
def cmd_ghost(ctx):
    """För varje inbromsning: var hade gasen behövt släppas för att rulla ner till samma fart på samma plats?

    Sparat bränsle = det som faktiskt gick åt mellan den punkten och inbromsningens slut (rullningen antas
    ske med avstängt bränsle, som motorbroms). Tidskostnaden är hur mycket längre rullningen tar.
    Det är en övre gräns: trafik, sikt och bakomvarande gör att allt inte går att rulla bort.
    """
    rows, summary = [], []
    for r in ctx.runs:
        f = r.frame
        eps = brake_episodes(f, ctx.args.minst)
        saved = lost = 0.0
        n_ok = 0
        for e in eps.itertuples():
            g = ghost_coast(f, e.i_end, r.model)
            row = {'nr': r.index, 't': e.t0, 'klocka': r.clock(e.t0).strftime('%H:%M:%S'), 'frånKmh': e.v0 * 3.6, 'tillKmh': e.v1 * 3.6,
                   'bromsKJt': e.kJt, 'lat': float(f.lat.iloc[e.i0]), 'lon': float(f.lon.iloc[e.i0])}
            if g is None:
                row.update({'släppFöreM': np.nan, 'sparatMl': np.nan, 'tidS': np.nan, 'not': 'nedför: rullning räcker inte'})
            else:
                row.update({'släppFöreM': e.dist1 - g['releaseDist'], 'sparatMl': g['fuelMl'], 'tidS': g['ghostS'] - g['actualS'], 'not': ''})
                saved += max(g['fuelMl'], 0)
                lost += g['ghostS'] - g['actualS']
                n_ok += 1
            rows.append(row)
        tot = f.fuelMl.sum()
        summary.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'inbromsningar': len(eps), 'räknade': n_ok,
                        'bromsKJt': float(eps.kJt.sum()) if len(eps) else 0.0, 'sparatMl': saved,
                        'andel%': saved / tot * 100 if tot else np.nan, 'tidS': lost})
    ctx.out.table(pd.DataFrame(summary), 'Spöket per körning (övre gräns)')
    df = pd.DataFrame(rows)
    if len(df):
        ctx.out.table(df.sort_values('sparatMl', ascending=False, na_position='last'), 'Inbromsningarna, störst möjlig besparing först')
    if len(ctx.runs) == 1 and len(df):
        r = ctx.run
        f = r.frame
        fig, axes = style.panels(1, height=3.2)
        ax = axes[0]
        ax.plot(f.dist / 1000, f.vKmh, color=style.BLUE, label='körningen')
        first = True
        for e in brake_episodes(f, ctx.args.minst).itertuples():
            g = ghost_coast(f, e.i_end, r.model)
            if g is None:
                continue
            xs = np.array([g['releaseDist'], e.dist1]) / 1000
            ax.plot(xs, [g['releaseKmh'], e.v1 * 3.6], color=style.ORANGE, linestyle=(0, (4, 2)), label='spöket rullar' if first else None)
            first = False
        ax.set_title('fart (km/h)')
        ax.set_xlabel('körd sträcka (km)')
        style.title(fig, f'Spöket: {r.label}', 'streckat = rullning som når samma fart på samma plats utan broms', legend_ax=ax)
        ctx.out.fig(fig)


@metrics.provider
def fuel_metrics(run) -> dict:
    f = run.frame
    if f.fuelL.iloc[-1] <= 0.005:
        return {}
    st = steady(f)
    out = {'farthållarePct': float(f.dt[f.cruise == 1].sum() / f.dt.sum() * 100),
           'tomgångMl': float(f.fuelMl[f.state == 'stilla'].sum())}
    for lo in (50, 70):
        s = st[(st.vKmh >= lo) & (st.vKmh < lo + 10) & (st.coolant >= 60)]
        out[f'jämn{lo}L100'] = float((s.fuelLh / s.vKmh * 100).median()) if len(s) >= 15 else np.nan
    return out
