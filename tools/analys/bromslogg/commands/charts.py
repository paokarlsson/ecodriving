"""Diagram: plot (valfria kolumner), compare (samma sträcka), routes (vilka delar väg), map (spår), around (kring händelser)."""
from __future__ import annotations

import numpy as np
import pandas as pd
from matplotlib.collections import LineCollection
from matplotlib.colors import Normalize

from .. import derive, metrics, style
from ..cli import arg, command, parse_span
from ..frame import state_runs
from ..geo import angle_diff, bearing, path_length, project_onto, to_xy


def _too_many(ctx, runs):
    if len(runs) > style.MAX_SERIES:
        ctx.out.note(f'! {len(runs)} körningar valda; diagrammet visar de {style.MAX_SERIES} första (fler färger går inte att skilja åt).')
    return runs[:style.MAX_SERIES]


# ---- plot ----------------------------------------------------------------

@command('plot', 'valfria kolumner mot tid eller sträcka, en ruta per kolumn', 'Diagram', runs='*', args=[
    arg('-y', required=True, metavar='A,B+C', help='kolumner: komma = ny ruta, plus = samma ruta (t.ex. vKmh+limit,pedal,fuelLh)'),
    arg('-x', default='t', choices=['t', 'min', 'dist'], help='x-axel: t (s), min, eller dist (km körd sträcka)'),
    arg('--span', metavar='A:B', help='bara x mellan A och B'),
    arg('--events', metavar='TYPER', help='markera händelser, t.ex. release,reached (bara med en körning)'),
    arg('--strip', action='store_true', help='lägg till en remsa med körläget (bara med en körning)'),
])
def cmd_plot(ctx):
    """Ritar valfria kolumner. Varje storhet får en egen ruta med gemensam x-axel (aldrig två y-axlar).

    Kolumner: allt i frame (vKmh, pedal, fuelLh, a, grade, state …), vibrationer (rough, roughMid),
    gear, och andra tabeller med prefix (obd.rpm, slow.oilC, gps.acc, motion.vert). Se `columns`.

    Exempel:
      plot 4 -y vKmh+limit,pedal,fuelLh --strip --events release,reached
      plot 3 9 -x dist -y vKmh,fuelL
      plot 4 -y motion.vert,rough --span 500:560
    """
    runs = _too_many(ctx, ctx.runs)
    groups = [g.split('+') for g in ctx.args.y.split(',')]
    x0, x1 = parse_span(ctx.args.span)
    single = len(runs) == 1
    strip = ctx.args.strip and single
    fig, axes = style.panels(len(groups) + (1 if strip else 0), ratios=[1] * len(groups) + ([0.55] if strip else []))
    xa = ctx.args.x
    stats = []
    for ax, names in zip(axes, groups):
        k = 0
        for ri, r in enumerate(runs):
            for name in names:
                t, v, label = derive.resolve(r, name)
                x = derive.x_of(r, t, xa)
                m = np.ones(len(x), bool)
                if x0 is not None:
                    m &= x >= x0
                if x1 is not None:
                    m &= x <= x1
                x, v, tm = x[m], np.asarray(v)[m], np.asarray(t, dtype=float)[m]
                if v.dtype == object:
                    raise SystemExit(f'{name} är text och kan inte ritas som linje (använd --strip för körläget).')
                color = style.SERIES[(ri if not single else k) % style.MAX_SERIES]
                lab = r.label if not single else name
                dense = len(x) > 5000
                # Inget streck över hål i loggen (långsamma OBD-värden kommer glest: de får 3 min)
                hole = 180 if name.startswith('slow.') else 10
                ax.plot(*style.broken(x, v, hole, by=tm), color=color, label=lab, linewidth=0.7 if dense else 1.3)
                k += 1
                fin = np.isfinite(v.astype(float))
                if fin.any():
                    stats.append({'nr': r.index, 'kolumn': name, 'n': int(fin.sum()), 'min': float(np.nanmin(v)),
                                  'median': float(np.nanmedian(v)), 'medel': float(np.nanmean(v)), 'max': float(np.nanmax(v))})
        ax.set_title(' · '.join(derive.resolve(runs[0], n)[2] for n in names))
        if single:
            style.legend(ax, ncol=4)
    if strip:
        r = runs[0]
        sr = state_runs(r.frame)
        xs0, xs1 = derive.x_of(r, sr.t0.values, xa), derive.x_of(r, sr.t1.values, xa)
        style.state_strip(axes[-1], xs0, xs1 - xs0, sr.state.values)
        axes[-1].set_title('körläge')
    if ctx.args.events and single:
        r = runs[0]
        e = r.events[r.events.type.isin(ctx.args.events.split(','))]
        ex = derive.x_of(r, e.t.values, xa)
        for x, typ in zip(ex, e.type):
            if (x0 is None or x >= x0) and (x1 is None or x <= x1):
                for ax in axes[:len(groups)]:
                    ax.axvline(x, color=style.INK2, linewidth=0.7, alpha=0.6, zorder=1)
                axes[0].annotate(typ, (x, 1), xycoords=('data', 'axes fraction'), xytext=(2, -2), textcoords='offset points',
                                 rotation=90, va='top', ha='left', fontsize=7, color=style.INK2)
    if x0 is not None or x1 is not None:
        axes[-1].set_xlim(x0, x1)
    axes[-1].set_xlabel(derive.X_LABEL[xa])
    style.title(fig, runs[0].label if single else f'{len(runs)} körningar', legend_ax=None if single else axes[0])
    ctx.out.table(pd.DataFrame(stats), 'Det som ritades')
    ctx.out.fig(fig)


# ---- routes / compare ----------------------------------------------------

def _track(run, min_step: float = 8.0):
    """Körningens spår glesat till ca min_step meter: lat, lon, dist, heading (frame-index följer med)."""
    f = run.frame
    ok = f.lat.notna() & (f.acc.fillna(99) <= 30)
    f = f[ok]
    if len(f) < 5:
        return f.iloc[:0]
    keep = [0]
    d = f.dist.values
    for i in range(1, len(f)):
        if d[i] - d[keep[-1]] >= min_step:
            keep.append(i)
    return f.iloc[keep]


def overlap(a, b, lat0, lon0, tol_m: float = 35.0):
    """Hur stor del av a:s sträcka som går på b:s spår: (samma håll, motsatt håll), andelar 0–1."""
    ta, tb = _track(a), _track(b)
    if len(ta) < 5 or len(tb) < 5:
        return 0.0, 0.0
    ax, ay = to_xy(ta.lat.values, ta.lon.values, lat0, lon0)
    bx, by = to_xy(tb.lat.values, tb.lon.values, lat0, lon0)
    pos, cross = project_onto(bx, by, ax, ay)
    hb = bearing(bx, by)
    along_b = path_length(bx, by)
    ha = bearing(ax, ay)
    hb_at = hb[np.clip(np.searchsorted(along_b, pos), 0, len(hb) - 1)]
    near = cross <= tol_m
    dd = angle_diff(ha, hb_at)
    w = np.gradient(ta.dist.values)
    tot = w.sum() or 1.0
    return float(w[near & (dd < 60)].sum() / tot), float(w[near & (dd > 120)].sum() / tot)


@command('routes', 'vilka körningar som delar väg (grupper att jämföra)', 'Diagram', runs='*')
def cmd_routes(ctx):
    """Parvis överlapp mellan körningarna: hur stor del av radens körning som går på kolumnens spår, åt samma håll.

    Grupperna längst ner är körningar som till minst 60 % delar väg åt samma håll – de går att lägga
    mot varandra med `compare`.
    """
    runs = ctx.runs
    f0 = pd.concat([r.frame[['lat', 'lon']] for r in runs]).dropna()
    lat0, lon0 = f0.lat.mean(), f0.lon.mean()
    n = len(runs)
    same = np.eye(n)
    opp = np.zeros((n, n))
    for i in range(n):
        for j in range(n):
            if i != j:
                same[i, j], opp[i, j] = overlap(runs[i], runs[j], lat0, lon0)
    df = pd.DataFrame((same * 100).round(0).astype(int), columns=[str(r.index) for r in runs])
    df.insert(0, 'körning', [r.label for r in runs])
    ctx.out.table(df, 'Andel (%) av radens sträcka som går på kolumnens spår, åt samma håll')
    df2 = pd.DataFrame((opp * 100).round(0).astype(int), columns=[str(r.index) for r in runs])
    df2.insert(0, 'körning', [r.label for r in runs])
    ctx.out.table(df2, 'Samma sak åt motsatt håll (tur och retur)')
    # Grupper: sammanhängande komponenter där överlappet är minst 60 % åt båda håll
    link = (same >= 0.6) & (same.T >= 0.6)
    seen, groups = set(), []
    for i in range(n):
        if i in seen:
            continue
        comp, stack = [], [i]
        while stack:
            k = stack.pop()
            if k in seen:
                continue
            seen.add(k)
            comp.append(k)
            stack += [j for j in range(n) if link[k, j] and j not in seen]
        if len(comp) > 1:
            groups.append(sorted(comp))
    if groups:
        rows = [{'körningar': ' '.join(str(runs[i].index) for i in g), 'mål': runs[g[0]].dest_short,
                 'km': float(np.mean([runs[i].frame.dist.iloc[-1] for i in g]) / 1000),
                 'jämför med': 'compare ' + ' '.join(str(runs[i].index) for i in g)} for g in groups]
        ctx.out.table(pd.DataFrame(rows), 'Grupper som delar väg åt samma håll')
    else:
        ctx.out.note('\nInga körningar delar minst 60 % av vägen åt samma håll.')


def align(ref, runs, tol_m: float = 35.0):
    """Lägger körningar på referensens sträcka. Ger {run: frame med kolumnen pos (m längs referensen)}."""
    tr = _track(ref, 5.0)
    lat0, lon0 = tr.lat.mean(), tr.lon.mean()
    rx, ry = to_xy(tr.lat.values, tr.lon.values, lat0, lon0)
    hb = bearing(rx, ry)
    along = path_length(rx, ry)
    out = {}
    for r in runs:
        f = r.frame.copy()
        x, y = to_xy(f.lat.values, f.lon.values, lat0, lon0)
        pos, cross = project_onto(rx, ry, x, y)
        hd = bearing(pd.Series(x).interpolate().bfill().values, pd.Series(y).interpolate().bfill().values)
        hb_at = hb[np.clip(np.searchsorted(along, np.nan_to_num(pos)), 0, len(hb) - 1)]
        moving = f.v.values > 2
        okdir = ~moving | (angle_diff(hd, hb_at) < 70)
        f['pos'] = np.where((cross <= tol_m) & okdir, pos, np.nan)
        out[r] = f
    return out, along[-1]


def _broken(x, y, max_dx: float):
    """y med NaN där x hoppar mer än max_dx (så att linjen inte dras över ett hål)."""
    y = np.asarray(y, dtype=float).copy()
    jump = np.abs(np.diff(x)) > max_dx
    y[1:][jump] = np.nan
    return y


def _on_stretch(f, p0, p1):
    """Raderna mellan första gången körningen når p0 och sista gången den är före p1."""
    ok = f.pos.notna() & (f.pos >= p0) & (f.pos <= p1)
    if not ok.any():
        return f.iloc[:0]
    i0, i1 = np.flatnonzero(ok.values)[[0, -1]]
    return f.iloc[i0:i1 + 1]


@command('compare', 'körningar på samma sträcka lagda mot varandra', 'Diagram', runs='*', args=[
    arg('-y', default='vKmh,pedal', metavar='A,B', help='kolumner ur frame att rita mot position (standard vKmh,pedal)'),
    arg('--ref', type=int, metavar='NR', help='referenskörning som de andra läggs på (standard: den första)'),
    arg('--span', metavar='A:B', help='bara position A–B km längs referensen'),
])
def cmd_compare(ctx):
    """Lägger körningar på samma väg mot varandra, ordnade efter position längs referenskörningens spår.

    Rutorna visar valda kolumner, bränsle sedan sträckans början och tidsskillnad mot referensen.
    Tabellen gäller den gemensamma sträckan. Hitta jämförbara körningar med `routes`.
    """
    runs = _too_many(ctx, ctx.runs)
    if len(runs) < 2:
        raise SystemExit('`compare` behöver minst två körningar på samma väg (se `routes`).')
    ref = next((r for r in runs if r.index == ctx.args.ref), runs[0]) if ctx.args.ref else runs[0]
    al, total = align(ref, runs)
    spans = []
    for r, f in al.items():
        p = f.pos.dropna()
        if len(p) < 30:
            raise SystemExit(f'Körning {r.index} går inte på samma väg som {ref.index}. Se `routes`.')
        spans.append((p.quantile(0.01), p.quantile(0.99)))
    p0, p1 = max(s[0] for s in spans), min(s[1] for s in spans)
    a, b = parse_span(ctx.args.span)
    if a is not None:
        p0 = max(p0, a * 1000)
    if b is not None:
        p1 = min(p1, b * 1000)
    if p1 - p0 < 300:
        raise SystemExit('Körningarna har mindre än 300 m gemensam väg åt samma håll. Se `routes`.')
    ys = ctx.args.y.split(',')
    fig, axes = style.panels(len(ys) + 2)
    grid = np.arange(p0, p1, 10.0)
    rows = []
    ref_time = None
    cut = {r: _on_stretch(f, p0, p1) for r, f in al.items()}
    order = [ref] + [r for r in runs if r is not ref]
    for r in order:
        f = cut[r]
        col = style.SERIES[runs.index(r)]
        g = f[f.pos.notna()]
        km = g.pos.values / 1000
        for ax, y in zip(axes, ys):
            if y in g:
                yv = g[y].values
            else:                                           # vibrationer, växel, rådata med prefix: läggs på sekundtabellens tid
                ty, vy, _ = derive.resolve(r, y)
                vy = np.asarray(vy)
                yv = vy if vy.dtype == object else np.interp(g.t.values, np.asarray(ty, float), vy.astype(float), left=np.nan, right=np.nan)
            if yv.dtype == object:
                raise SystemExit(f'{y} är text och kan inte ritas som linje.')
            ax.plot(km, _broken(km, yv, 0.15), color=col, label=r.label)
        fuel = (g.fuelL.values - f.fuelL.values[0]) * 1000
        axes[len(ys)].plot(km, _broken(km, fuel, 0.15), color=col, label=r.label)
        # tid vid varje position: första gången körningen passerar den
        pos_mono = np.maximum.accumulate(g.pos.values)
        keep = np.concatenate([[True], np.diff(pos_mono) > 0])
        tt = np.interp(grid, pos_mono[keep], (g.t.values - f.t.values[0])[keep], left=np.nan, right=np.nan)
        tt[grid > p1 - 60] = np.nan                       # väntan vid målet hör inte till jämförelsen
        if r is ref:
            ref_time = tt
        axes[len(ys) + 1].plot(grid / 1000, tt - ref_time, color=col, label=r.label)
        dist = float(f.dist.iloc[-1] - f.dist.iloc[0])
        dur = float(f.t.iloc[-1] - f.t.iloc[0])
        fuel_l = float(f.fuelL.iloc[-1] - f.fuelL.iloc[0])
        tot = f.dt.sum() or 1.0
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'km': dist / 1000, 'min': dur / 60,
                     'snittKmh': dist / dur * 3.6 if dur else np.nan, 'bränsleMl': fuel_l * 1000,
                     'l100': fuel_l / dist * 1e5 if dist > 0 and fuel_l > 0 else np.nan,
                     'stopp': len(metrics.stops(f)), 'bromsKJt': float(f.eBrake.sum()),
                     'gasPct': float(f.dt[f.state == 'gas'].sum() / tot * 100),
                     'släpptPct': float(f.dt[f.state.isin(['rullar', 'motorbroms'])].sum() / tot * 100),
                     'kylStartC': float(f.coolant.dropna().iloc[0]) if f.coolant.notna().any() else np.nan})
    from ..frame import COLUMNS
    for ax, y in zip(axes, ys):
        u = COLUMNS.get(y, ('', ''))[0]
        ax.set_title((f'{y} ({u})' if u else y) if y in COLUMNS else derive.resolve(ref, y)[2])
    axes[len(ys)].set_title('bränsle sedan sträckans början (ml)')
    axes[len(ys) + 1].set_title(f'tid efter körning {ref.index} vid samma plats (s; över noll = senare)')
    axes[-1].set_xlabel(f'position längs körning {ref.index} (km)')
    axes[-1].set_xlim(p0 / 1000, p1 / 1000)
    style.title(fig, f'Samma sträcka: {(p1 - p0) / 1000:.1f} km gemensam väg', legend_ax=axes[0])
    ctx.out.table(pd.DataFrame(rows), f'Den gemensamma sträckan ({p0 / 1000:.2f}–{p1 / 1000:.2f} km längs körning {ref.index})')
    ctx.out.fig(fig)


# ---- map -----------------------------------------------------------------

@command('map', 'spåret på en karta, färgat efter en kolumn', 'Diagram', runs='*', args=[
    arg('--color', default=None, metavar='KOL', help='kolumn att färga efter (vKmh, grade, fuelL100, rough, state …); standard: körning'),
    arg('--events', metavar='TYPER', help='markera händelser med position, t.ex. release,curve'),
])
def cmd_map(ctx):
    """Ritar spåren i ett lokalt plan (meter). Utan bakgrundskarta: norr är uppåt, start = ring, slut = fyrkant.

    --color state färgar efter körläge; tal färgas ljust→mörkt, och kolumner med tecken (grade, a) blått↔rött.
    """
    runs = _too_many(ctx, ctx.runs)
    color = ctx.args.color
    f0 = pd.concat([r.frame[['lat', 'lon']] for r in runs]).dropna()
    lat0, lon0 = f0.lat.mean(), f0.lon.mean()
    style.apply()
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(10, 9))
    ax.set_aspect('equal')
    mappable = None
    vals_all = []
    if color and color != 'state':
        for r in runs:
            t, v, _ = derive.resolve(r, color)
            vals_all.append(np.interp(r.frame.t.values, t, np.asarray(v, dtype=float), left=np.nan, right=np.nan))
        allv = np.concatenate(vals_all)
        lo, hi = np.nanpercentile(allv, [2, 98])
        signed = lo < 0 < hi and color in ('grade', 'a', 'jerk', 'side', 'lonG', 'gradeObd')
        if signed:
            lim = max(abs(lo), abs(hi))
            norm, cmap = Normalize(-lim, lim), style.DIV
        else:
            norm, cmap = Normalize(lo, hi), style.SEQ
    for ri, r in enumerate(runs):
        f = r.frame
        ok = f.lat.notna()
        x, y = to_xy(f.lat.values, f.lon.values, lat0, lon0)
        pts = np.column_stack([x, y])
        segs = np.stack([pts[:-1], pts[1:]], axis=1)
        good = ok.values[:-1] & ok.values[1:] & ~f.gap.values[:-1]
        if color == 'state':
            cols = [style.STATE_COLORS.get(s, style.NEUTRAL) for s in f.state.values[:-1]]
            lc = LineCollection(segs[good], colors=np.array(cols, dtype=object)[good].tolist(), linewidths=2.2, capstyle='round')
        elif color:
            lc = LineCollection(segs[good], cmap=cmap, norm=norm, linewidths=2.4, capstyle='round')
            lc.set_array(vals_all[ri][:-1][good])
            mappable = lc
        else:
            lc = LineCollection(segs[good], colors=style.SERIES[ri], linewidths=1.8, capstyle='round', label=r.label)
        ax.add_collection(lc)
        xi = np.flatnonzero(ok.values)
        if len(xi):
            ax.plot(x[xi[0]], y[xi[0]], 'o', markersize=8, markerfacecolor=style.SURFACE, markeredgecolor=style.INK, markeredgewidth=1.4, zorder=5)
            ax.plot(x[xi[-1]], y[xi[-1]], 's', markersize=7, markerfacecolor=style.INK, markeredgecolor=style.SURFACE, markeredgewidth=1.2, zorder=5)
            if len(runs) > 1:
                ax.annotate(str(r.index), (x[xi[-1]], y[xi[-1]]), xytext=(6, 6), textcoords='offset points', fontsize=8, color=style.INK)
        if ctx.args.events:
            e = r.events[r.events.type.isin(ctx.args.events.split(','))]
            ex = np.interp(e.t.values, f.t.values, pd.Series(x).interpolate().values)
            ey = np.interp(e.t.values, f.t.values, pd.Series(y).interpolate().values)
            ax.plot(ex, ey, 'o', markersize=5, color=style.INK, markeredgecolor=style.SURFACE, markeredgewidth=1, zorder=6, linestyle='none')
            for xx, yy, typ in zip(ex, ey, e.type):
                ax.annotate(typ, (xx, yy), xytext=(5, 4), textcoords='offset points', fontsize=7, color=style.INK2)
    ax.autoscale()
    ax.margins(0.05)
    ax.set_xlabel('meter österut')
    ax.set_ylabel('meter norrut')
    if color == 'state':
        from matplotlib.lines import Line2D
        ax.legend(handles=[Line2D([0], [0], color=style.STATE_COLORS[s], lw=3, label=s) for s in style.STATE_ORDER], loc='best')
    elif mappable is not None:
        style.colorbar(fig, mappable, ax, derive.resolve(runs[0], color)[2])
    else:
        style.legend(ax)
    sub = 'ring = start, fyrkant = slut' + (f' · färg: {color}' if color else '')
    ax.set_title((runs[0].label if len(runs) == 1 else f'{len(runs)} körningar') + f'\n{sub}', fontsize=10)
    fig.tight_layout()
    ctx.out.fig(fig, color or 'spår')
    rows = [{'nr': r.index, 'körning': r.label, 'km': float(r.frame.dist.iloc[-1] / 1000),
             'lat0': float(r.frame.lat.dropna().iloc[0]), 'lon0': float(r.frame.lon.dropna().iloc[0]),
             'lat1': float(r.frame.lat.dropna().iloc[-1]), 'lon1': float(r.frame.lon.dropna().iloc[-1])} for r in runs]
    ctx.out.table(pd.DataFrame(rows), 'Spåren')


# ---- around --------------------------------------------------------------

def _transform(name: str):
    """'abs:jerk' → (jerk, funktion, etikett). Stöd: abs (belopp), d (ändring per sekund)."""
    if ':' in name and name.split(':', 1)[0] in ('abs', 'd'):
        op, col = name.split(':', 1)
        return col, op
    return name, None


def event_windows(runs, typ: str, cols: list[str], before: float, after: float, where: dict | None = None, step: float = 0.5):
    """Samma kolumner i ett fönster kring varje händelse. Ger (nät, {kolumn: matris händelse × tid}, händelsetabell)."""
    grid = np.arange(-before, after + step / 2, step)
    mats = {c: [] for c in cols}
    meta = []
    for r in runs:
        if typ.startswith('state:'):
            sr = state_runs(r.frame)
            ev = pd.DataFrame({'t': sr.t0[sr.state == typ.split(':', 1)[1]].values})
        else:
            ev = r.ev(typ)
        for k, v in (where or {}).items():
            if k not in ev:
                ev = ev.iloc[0:0]
                break
            ev = ev[ev[k].astype(str) == v]
        if ev.empty:
            continue
        series = {}
        for c in cols:
            col, op = _transform(c)
            t, v, _ = derive.resolve(r, col)
            t, v = np.asarray(t, float), np.asarray(v, float)
            if op == 'd':
                v = np.gradient(v, t)
            elif op == 'abs':
                v = np.abs(v)
            fin = np.isfinite(v)
            series[c] = (t[fin], v[fin])
        for t0 in ev.t.values:
            if t0 - before < r.frame.t.iloc[0] or t0 + after > r.frame.t.iloc[-1]:
                continue                                    # hela fönstret ska finnas
            for c in cols:
                t, v = series[c]
                if len(t) < 2:
                    mats[c].append(np.full(len(grid), np.nan))
                    continue
                y = np.interp(t0 + grid, t, v)
                j = np.clip(np.searchsorted(t, t0 + grid), 1, len(t) - 1)
                far = np.minimum(np.abs(t[j] - (t0 + grid)), np.abs(t[j - 1] - (t0 + grid))) > 2.5
                y[far] = np.nan
                mats[c].append(y)
            meta.append({'nr': r.index, 't': float(t0)})
    return grid, {c: np.array(m) for c, m in mats.items()}, pd.DataFrame(meta)


@command('around', 'vad händer kring en sorts händelse? medel av valfria kolumner före och efter', 'Diagram', runs='*', args=[
    arg('-e', '--händelse', required=True, metavar='TYP', help='händelsetyp (release, follow, curve, reached …) eller state:LÄGE (t.ex. state:broms)'),
    arg('-y', required=True, metavar='A,B', help='kolumner, en ruta var. Prefix abs: ger beloppet, d: ändringen per sekund (t.ex. pedal,abs:jerk,d:pedal)'),
    arg('--före', type=float, default=10.0, metavar='S', help='sekunder före händelsen (standard 10)'),
    arg('--efter', type=float, default=20.0, metavar='S', help='sekunder efter händelsen (standard 20)'),
    arg('--where', metavar='FÄLT=VÄRDE', help='bara händelser där fältet har värdet (t.ex. kind=curve)'),
])
def cmd_around(ctx):
    """Lägger alla händelser av en typ på varandra, med händelsen i tiden 0, och visar medianen av varje kolumn.

    Svarar på frågor som: blir gasen ryckigare efter att rösten sagt "släpp"? Hur ser farten ut före en bromsning?
    Tunna grå linjer = enskilda händelser, blå linje = medianen, band = mittersta hälften.
    Tabellen jämför medelvärdet före och efter händelsen.

    Exempel:
      around -e release -y pedal,abs:jerk,vKmh
      around -e state:broms -y vKmh,pedal,grade --före 20 --efter 10
    """
    cols = ctx.args.y.split(',')
    where = dict(kv.split('=', 1) for kv in ctx.args.where.split(',')) if ctx.args.where else None
    grid, mats, meta = event_windows(ctx.runs, ctx.args.händelse, cols, ctx.args.före, ctx.args.efter, where)
    if meta.empty:
        ctx.out.note(f'Inga händelser av typen {ctx.args.händelse} med helt fönster i de valda körningarna.')
        return
    fig, axes = style.panels(len(cols), height=1.9)
    rows = []
    pre, post = grid < 0, grid > 0
    for ax, c in zip(axes, cols):
        m = mats[c]
        for y in m[:80]:
            ax.plot(grid, y, color=style.NEUTRAL, linewidth=0.5, alpha=0.6, zorder=1)
        with np.errstate(all='ignore'):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', RuntimeWarning)
                med = np.nanmedian(m, axis=0)
                q1, q3 = np.nanpercentile(m, [25, 75], axis=0)
                a, b = np.nanmean(m[:, pre], axis=1), np.nanmean(m[:, post], axis=1)
        ax.fill_between(grid, q1, q3, color=style.BLUE, alpha=0.18, linewidth=0, zorder=2)
        ax.plot(grid, med, color=style.BLUE, linewidth=1.8, zorder=3)
        style.refline(ax, x=0)
        col, op = _transform(c)
        label = derive.resolve(ctx.runs[0], col)[2]
        ax.set_title({'abs': 'belopp av ', 'd': 'ändring per sekund av '}.get(op, '') + label)
        lo, hi = np.nanpercentile(m, [1, 99])
        if np.isfinite(lo) and hi > lo:
            ax.set_ylim(lo - 0.05 * (hi - lo), hi + 0.05 * (hi - lo))
        d = b - a
        d = d[np.isfinite(d)]
        rows.append({'kolumn': c, 'händelser': int(len(d)), 'föreMedel': float(np.nanmean(a)), 'efterMedel': float(np.nanmean(b)),
                     'skillnadMedian': float(np.median(d)) if len(d) else np.nan,
                     'andelÖkarPct': float((d > 0).mean() * 100) if len(d) else np.nan})
    axes[-1].set_xlabel('sekunder från händelsen')
    style.title(fig, f'Kring händelsen {ctx.args.händelse}', f'{len(meta)} händelser i {meta.nr.nunique()} körningar · blå = median, band = mittersta hälften')
    ctx.out.fig(fig, ctx.args.händelse.replace(':', '-'))
    ctx.out.table(pd.DataFrame(rows), f'Före ({ctx.args.före:g} s) mot efter ({ctx.args.efter:g} s)')
    ctx.out.note('andelÖkarPct = andel händelser där medelvärdet är högre efter än före (50 % = ingen effekt).')
