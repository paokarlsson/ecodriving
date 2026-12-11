"""Appens råd och modell: advice (släpp-signalerna), coast (rullningar), model (A och C), curves."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import derive, metrics, style
from ..cli import command


# ---- advice --------------------------------------------------------------

def advice_table(run) -> pd.DataFrame:
    """En rad per släpp-signal: vad appen sa, vad föraren gjorde och hur det gick vid målet."""
    ev = run.events_raw
    f = run.frame
    rows = []
    rel = [e for e in ev if e.get('type') == 'release']
    for k, e in enumerate(rel):
        t0 = e['t']
        t_next = rel[k + 1]['t'] if k + 1 < len(rel) else np.inf
        key = e.get('targetS')
        fol = next((x for x in ev if x.get('type') == 'follow' and t0 <= x['t'] < t_next and x.get('targetS') == key), None)
        rea = next((x for x in ev if x.get('type') == 'reached' and t0 <= x['t'] < t_next + 120 and x.get('targetS') == key), None)
        row = {'nr': run.index, 't': t0, 'klocka': run.clock(t0).strftime('%H:%M:%S'), 'mål': e.get('kind'),
               'fartKmh': e.get('kmh'), 'målKmh': e.get('targetKmh'),
               'tillMåletM': (key - e['s']) if key is not None and e.get('s') is not None else np.nan,
               'sen': bool(e.get('late')), 'bromsBehövs': bool(e.get('brakeNeeded')),
               'följd': bool(fol.get('followed')) if fol else False,
               'reaktS': fol.get('afterS') if fol else np.nan}
        if rea:
            t1 = rea['t']
            seg = f[(f.t >= t0) & (f.t <= t1)]
            row.update({'framKmh': rea.get('kmh'), 'överMålKmh': rea.get('kmh') - rea.get('targetKmh'),
                        'tidS': t1 - t0,
                        'gasIgenS': float(seg.dt[(seg.state == 'gas') & (seg.t > t0 + 3)].sum()),
                        'bromsKJt': float(seg.eBrake.sum()),
                        'bränsleMl': float(seg.fuelMl.sum())})
        else:
            row.update({'framKmh': np.nan, 'överMålKmh': np.nan, 'tidS': np.nan, 'gasIgenS': np.nan, 'bromsKJt': np.nan, 'bränsleMl': np.nan})
        rows.append(row)
    return pd.DataFrame(rows)


@command('advice', 'släpp-signalerna: följdes de, och hur gick det vid målet?', 'Appens råd och modell', runs='*')
def cmd_advice(ctx):
    """Varje släpp-signal från release till reached.

    överMålKmh = farten när bilen nådde målet minus den planerade (över noll = kom fram för fort).
    gasIgenS = sekunder med gas mellan signalen och målet (föraren litade inte på rullningen, eller
    signalen kom för tidigt). bromsKJt = skattad bromsenergi på vägen (kJ per ton).
    Rader utan framKmh nådde aldrig målet enligt appen (ny rutt, ändrat mål eller körningen tog slut).
    """
    parts = [advice_table(r) for r in ctx.runs]
    parts = [p for p in parts if len(p)]
    if not parts:
        ctx.out.note('Inga släpp-signaler i valda körningar.')
        return
    df = pd.concat(parts, ignore_index=True)
    summ = []
    for nr, g in df.groupby('nr'):
        done = g[g.framKmh.notna()]
        summ.append({'nr': nr, 'signaler': len(g), 'följda%': g.följd.mean() * 100, 'sena': int(g.sen.sum()),
                     'reaktMedianS': g.reaktS.median(), 'nåddeMålet': len(done),
                     'överMålMedian': done.överMålKmh.median(), 'förFort(>5)': int((done.överMålKmh > 5).sum()),
                     'förSakta(<-5)': int((done.överMålKmh < -5).sum()),
                     'gasIgen': int((done.gasIgenS > 2).sum()), 'bromsade': int((done.bromsKJt > 2).sum())})
    ctx.out.table(pd.DataFrame(summ), 'Släpp-signalerna per körning')
    by_kind = df.groupby('mål').agg(signaler=('t', 'size'), följda=('följd', 'mean'), reaktMedianS=('reaktS', 'median'),
                                    överMålMedian=('överMålKmh', 'median'), gasIgenMedelS=('gasIgenS', 'mean')).reset_index()
    by_kind['följda'] *= 100
    ctx.out.table(by_kind.rename(columns={'följda': 'följda%'}), 'Per typ av mål')
    ctx.out.table(df, 'Alla signaler')
    done = df[df.framKmh.notna()]
    if len(done) >= 3:
        style.apply()
        import matplotlib.pyplot as plt
        fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4))
        a1.scatter(done.målKmh, done.framKmh, s=34, color=style.BLUE, edgecolor=style.SURFACE, linewidth=1.2, zorder=3)
        lim = [0, max(done.målKmh.max(), done.framKmh.max()) * 1.08]
        a1.plot(lim, lim, color=style.INK2, linewidth=1.1, linestyle=(0, (5, 3.5)))
        a1.annotate('fram i exakt planerad fart', (lim[1], lim[1]), xytext=(-4, -10), textcoords='offset points', ha='right', fontsize=8, color=style.INK2)
        a1.set_xlabel('planerad fart vid målet (km/h)'); a1.set_ylabel('faktisk fart vid målet (km/h)')
        a1.set_title('planerat mot faktiskt')
        r = df.reaktS.dropna()
        if len(r):
            a2.hist(r, bins=np.arange(0, max(4.01, r.max() + 0.5), 0.25), color=style.BLUE, edgecolor=style.SURFACE, linewidth=1.5)
            style.refline(a2, x=float(r.median()), label=f'median {r.median():.2f} s')
        a2.set_xlabel('sekunder från signal till släppt gas'); a2.set_ylabel('antal signaler'); a2.set_title('reaktionstid')
        style.title(fig, 'Släpp-signalerna', f'{len(df)} signaler i {df.nr.nunique()} körningar, {len(done)} nådde målet')
        ctx.out.fig(fig)


# ---- coast ---------------------------------------------------------------

@command('coast', 'rullningarna: godkända och avvisade, uppmätt mot förutsagt', 'Appens råd och modell', runs='*')
def cmd_coast(ctx):
    """Appens rullningar (händelsen coast) och justeringarna under rullning (liveCoast).

    meanA = uppmätt inbromsning med backen borträknad (m/s²). resid = uppmätt minus modellen som gällde då.
    cutPct = andel av rullningen med bränslet avstängt (motorbroms).
    """
    pts = derive.coast_points(ctx.runs)
    if pts.empty:
        ctx.out.note('Inga rullningar i valda körningar.')
        return
    pts['skäl'] = pts.reason.fillna('godkänd') if 'reason' in pts else 'godkänd'
    why = pts.groupby('skäl').agg(antal=('t', 'size'), medelSek=('durS', 'mean'), medelFrånKmh=('fromKmh', 'mean')).reset_index().sort_values('antal', ascending=False)
    ctx.out.table(why, f'{len(pts)} rullningar: godkända och varför resten avvisades')
    per = pts.groupby('nr').agg(rullningar=('t', 'size'), godkända=('accepted', 'sum'), lärda=('learned', 'sum'),
                                efterSignal=('fromSignal', 'sum'), residMedian=('resid', 'median'), meanAMedian=('meanA', 'median')).reset_index()
    ctx.out.table(per, 'Per körning')
    live = [r.ev('liveCoast').assign(nr=r.index) for r in ctx.runs if len(r.ev('liveCoast'))]
    if live:
        lv = pd.concat(live, ignore_index=True)
        ctx.out.note(f'\nJustering under rullning (liveCoast): {len(lv)} st. Uppmätt − förutsagt: median {np.median(lv.measured - lv.predicted):+.3f} m/s², '
                     f'spridning (MAD) {np.median(np.abs((lv.measured - lv.predicted) - np.median(lv.measured - lv.predicted))) * 1.4826:.3f}.')
    # Två sorters rullning: med bränslet avstängt (motorbroms) och med bränslet på (tomgångsvarv drar lite)
    both = pts[pts.meanA.notna() & pts.cutPct.notna() & (pts.midKmh >= 30)].copy()
    if len(both) >= 6:
        both['sort'] = np.where(both.cutPct >= 70, 'bränsle av (minst 70 % av tiden)', np.where(both.cutPct <= 30, 'bränsle på (högst 30 %)', 'blandat'))
        g = both.groupby('sort')
        kinds = pd.DataFrame({'antal': g.size(), 'godkända': g.accepted.sum(), 'medelfartKmh': g.midKmh.mean(),
                              'meanAMedian': g.meanA.median(), 'residMedian': g.resid.median()}).reset_index()
        ctx.out.table(kinds, 'Rullning med och utan bränsle (från 30 km/h): bromsar motorn olika mycket?')
    cols = [c for c in ['nr', 't', 's', 'durS', 'fromKmh', 'toKmh', 'end', 'points', 'meanA', 'resid', 'cutPct', 'accepted', 'skäl', 'fromSignal'] if c in pts]
    ctx.out.table(pts[cols], 'Alla rullningar')
    fit = derive.fit_model(pts)
    style.apply()
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(11, 4.4))
    ok = pts[(pts.accepted == True) & pts.meanA.notna()]  # noqa: E712
    no = pts[(pts.accepted != True) & pts.meanA.notna()]  # noqa: E712
    ax.scatter(no.midKmh, no.meanA, s=26, facecolor=style.SURFACE, edgecolor=style.NEUTRAL, linewidth=1.3, label=f'avvisade ({len(no)})', zorder=2)
    ax.scatter(ok.midKmh, ok.meanA, s=34, color=style.BLUE, edgecolor=style.SURFACE, linewidth=1.2, label=f'godkända ({len(ok)})', zorder=3)
    v = np.linspace(25, 115, 50)
    if fit:
        ax.plot(v, fit['A'] + fit['C'] * (v / 3.6) ** 2, color=style.ORANGE, label=f'egen anpassning: A {fit["A"]:.3f}, C {fit["C"]:.2e}')
    last = ctx.runs[-1]
    ma = last.stats.get('modelAfter') or last.model
    if ma.get('A'):
        ax.plot(v, ma['A'] + ma['C'] * (v / 3.6) ** 2, color=style.AQUA, label=f'appens modell efter körning {last.index}: A {ma["A"]:.3f}, C {ma["C"]:.2e}')
    ax.set_ylim(-0.2, max(1.2, float(ok.meanA.max()) * 1.1 if len(ok) else 1.2))
    ax.set_xlabel('medelfart under rullningen (km/h)')
    ax.set_ylabel('inbromsning, backen borträknad (m/s²)')
    style.title(fig, 'Rullningar: inbromsning mot fart', legend_ax=ax, ncol=2)
    ctx.out.fig(fig)


# ---- model ---------------------------------------------------------------

@command('model', 'rullmodellen körning för körning, och en egen anpassning av alla rullningar', 'Appens råd och modell', runs='*')
def cmd_model(ctx):
    """A och C före och efter varje körning, och vad de betyder i inbromsning vid 50, 70 och 90 km/h.

    A och C var för sig hoppar eftersom de byter av mot varandra när farterna är lika;
    inbromsningen vid en given fart är stabilare och säger mer.
    """
    rows = []
    dec = lambda m, kmh: m['A'] + m['C'] * (kmh / 3.6) ** 2 if m and m.get('A') is not None else np.nan
    for r in ctx.runs:
        ma = r.stats.get('modelAfter') or {}
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'A': r.model.get('A'), 'C': r.model.get('C'),
                     'Aefter': ma.get('A'), 'Cefter': ma.get('C'),
                     'a50': dec(r.model, 50), 'a70': dec(r.model, 70), 'a90': dec(r.model, 90),
                     'a70efter': dec(ma, 70), 'rullHittade': r.stats.get('coastFound'), 'rullAnvända': r.stats.get('coastUsed'),
                     'källa': r.model.get('source', '')})
    df = pd.DataFrame(rows)
    ctx.out.table(df, 'Appens modell per körning (a50/a70/a90 = inbromsning i m/s² vid den farten, plan väg)')
    fit = derive.fit_model(derive.coast_points(ctx.runs))
    if fit:
        ctx.out.note(f'\nEgen anpassning av {fit["n"]} godkända rullningar ({fit["kmhMin"]:.0f}–{fit["kmhMax"]:.0f} km/h): '
                     f'A {fit["A"]:.3f}, C {fit["C"]:.2e}, spridning {fit["rms"]:.3f} m/s². '
                     f'Ger {dec(fit, 50):.3f} / {dec(fit, 70):.3f} / {dec(fit, 90):.3f} m/s² vid 50 / 70 / 90 km/h.')
        ctx.out.note('Den anpassningen (utan appens typvärden som startpunkt) är modellen som övriga kommandon räknar med.')
    fig, axes = style.panels(1, height=3.0)
    ax = axes[0]
    x = np.arange(len(df))
    for k, (col, lab) in enumerate((('a50', '50 km/h'), ('a70', '70 km/h'), ('a90', '90 km/h'))):
        ax.plot(x, df[col], color=style.SERIES[k], marker='o', markersize=5, markeredgecolor=style.SURFACE, markeredgewidth=1.2, label=lab)
    if fit:
        style.refline(ax, y=dec(fit, 70), label=f'egen anpassning vid 70 km/h: {dec(fit, 70):.2f}')
    ax.set_xticks(x)
    ax.set_xticklabels([f'{n}\n{s.split(" ")[0]}' for n, s in zip(df.nr, df.start)], fontsize=8)
    ax.set_title('förutsagd inbromsning med släppt gas (m/s²), modellen före varje körning')
    style.title(fig, 'Rullmodellen över körningarna', legend_ax=ax)
    ctx.out.fig(fig)


# ---- curves --------------------------------------------------------------

@command('curves', 'kurvorna: kartans radie mot uppmätt, planerad sidkraft mot verklig', 'Appens råd och modell', runs='*')
def cmd_curves(ctx):
    """Appens kurvhändelser. plannedG är sidkraften appen planerade för, peakG den som mättes.

    Sist: förarens egen sidkraft i giltiga kurvor, som underlag för inställningen aLat.
    """
    parts = [r.ev('curve').assign(nr=r.index) for r in ctx.runs if len(r.ev('curve'))]
    if not parts:
        ctx.out.note('Inga kurvor i valda körningar.')
        return
    df = pd.concat(parts, ignore_index=True)
    df['skäl'] = df.reason.fillna('giltig') if 'reason' in df else 'giltig'
    df['radieKvot'] = df.radiusMeasM / df.radiusM
    df['fartKvot'] = df.maxKmh / df.plannedKmh
    ctx.out.table(df.groupby('skäl').agg(antal=('t', 'size'), radieKvotMedian=('radieKvot', 'median'),
                                         svängKvot=('gyroTurnDeg', lambda g: float(np.median(g / df.loc[g.index, 'routeTurnDeg'])))).reset_index(),
                  f'{len(df)} kurvor (svängKvot = gyrots sväng / kartans sväng)')
    cols = [c for c in ['nr', 't', 's', 'dir', 'radiusM', 'radiusMeasM', 'plannedKmh', 'maxKmh', 'plannedG', 'peakG', 'accPeakG',
                        'gyroTurnDeg', 'routeTurnDeg', 'valid', 'skäl'] if c in df]
    ctx.out.table(df[cols], 'Alla kurvor')
    ok = df[df.valid == True]  # noqa: E712
    a_set = next((r.settings.get('aLat') for r in ctx.runs if r.settings.get('aLat')), None)
    if len(ok) >= 3:
        g = ok.peakG * 9.81
        ctx.out.note(f'\nFörarens sidkraft i {len(ok)} giltiga kurvor: median {g.median():.2f} m/s², högst {g.max():.2f} m/s² '
                     f'(inställningen aLat är {a_set} m/s²). Farten var i median {ok.fartKvot.median():.2f} × den planerade.')
    style.apply()
    import matplotlib.pyplot as plt
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4.2))
    for sub, face, lab in ((df[df.valid != True], style.SURFACE, 'ogiltiga'), (ok, style.BLUE, 'giltiga')):  # noqa: E712
        edge = style.NEUTRAL if face == style.SURFACE else style.SURFACE
        a1.scatter(sub.radiusM, sub.radiusMeasM, s=34, facecolor=face, edgecolor=edge, linewidth=1.3, label=f'{lab} ({len(sub)})', zorder=3)
        a2.scatter(sub.plannedG, sub.peakG, s=34, facecolor=face, edgecolor=edge, linewidth=1.3, label=f'{lab} ({len(sub)})', zorder=3)
    lim = float(np.nanpercentile(pd.concat([df.radiusM, df.radiusMeasM]), 95)) * 1.1
    a1.plot([0, lim], [0, lim], color=style.INK2, linewidth=1.1, linestyle=(0, (5, 3.5)))
    a1.set_xlim(0, lim); a1.set_ylim(0, lim)
    a1.set_xlabel('kartans radie (m)'); a1.set_ylabel('uppmätt radie (m)'); a1.set_title('radie: karta mot mätning')
    lim2 = float(max(df.plannedG.max(), df.peakG.max())) * 1.1
    a2.plot([0, lim2], [0, lim2], color=style.INK2, linewidth=1.1, linestyle=(0, (5, 3.5)))
    a2.set_xlabel('planerad sidkraft (g)'); a2.set_ylabel('uppmätt högsta sidkraft (g)'); a2.set_title('sidkraft: planerad mot verklig')
    style.legend(a1)
    style.title(fig, 'Kurvorna', f'{len(df)} kurvor, {len(ok)} giltiga · streckat = lika')
    ctx.out.fig(fig)


@metrics.provider
def coach_metrics(run) -> dict:
    a = advice_table(run)
    out = {}
    if len(a):
        done = a[a.framKmh.notna()]
        out.update({'följdaPct': float(a.följd.mean() * 100), 'överMålMedian': float(done.överMålKmh.median()) if len(done) else np.nan,
                    'gasIgenAndel': float((done.gasIgenS > 2).mean() * 100) if len(done) else np.nan})
    c = run.ev('coast')
    if len(c) and 'accepted' in c:
        out['rullGodkändPct'] = float((c.accepted == True).mean() * 100)  # noqa: E712
        if 'resid' in c:
            out['rullResidMedian'] = float(c.resid.median())
    return out
