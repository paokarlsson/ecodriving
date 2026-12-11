"""Bilen: carlife (bilens liv mellan loggarna), health (motorns värden), gears, mass, weather."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import derive, metrics, style
from ..cli import arg, command
from ..geo import light_label, sun_elevation
from .fuel import fuel_type, pooled


def _fl(sl: pd.DataFrame, col: str):
    """Första och sista värdet i en slow-kolumn, med tider: (t0, v0, t1, v1) eller NaN."""
    if col not in sl or sl[col].notna().sum() == 0:
        return np.nan, np.nan, np.nan, np.nan
    d = sl[['t', col]].dropna()
    return float(d.t.iloc[0]), float(d[col].iloc[0]), float(d.t.iloc[-1]), float(d[col].iloc[-1])


# ---- carlife -------------------------------------------------------------

def refuel(run, min_step: float = 8.0) -> dict:
    """Tanknivån i början och slutet (median av upp till fem avläsningar: givaren skvalpar flera procent)
    och en eventuell tankning: ett steg uppåt på minst min_step % som består."""
    sl = run.slow
    out = {'start': np.nan, 'end': np.nan, 'added': 0.0, 't': np.nan, 'fuelAfterL': np.nan}
    if 'fuelLevelPct' not in sl or sl.fuelLevelPct.notna().sum() < 3:
        return out
    lv = sl[['t', 'fuelLevelPct']].dropna().reset_index(drop=True)
    x = lv.fuelLevelPct.values
    n = min(5, len(x))
    out['start'], out['end'] = float(np.median(x[:n])), float(np.median(x[-n:]))
    best, where = 0.0, None
    for i in range(2, len(x) - 1):
        step = np.median(x[i:i + 6]) - np.median(x[max(0, i - 6):i])
        if step > best:
            best, where = step, i
    if where is not None and best >= min_step:
        f = run.frame
        t = float(lv.t.iloc[where])
        out.update({'added': float(best), 't': t, 'start': float(np.median(x[:min(5, where)])),
                    'afterLevel': float(np.median(x[where:where + 5])),
                    'fuelAfterL': float(f.fuelL.iloc[-1] - np.interp(t, f.t, f.fuelL))})
    return out


def carlife_row(run) -> dict:
    sl = run.slow
    f = run.frame
    row = {'nr': run.index, 'start': run.label.split(' · ')[-1]}
    t0, r0, _, _ = _fl(sl, 'runTimeS')
    row['motorIgångFöreS'] = r0 - t0 if np.isfinite(r0) else np.nan          # motorn gick så länge innan loggen började
    if 'runTimeS' in sl:
        rt = sl[['t', 'runTimeS']].dropna()
        row['motorstarter'] = int((rt.runTimeS.diff() < -5).sum())           # gångtiden började om = motorn startades om
    _, w0, _, w1 = _fl(sl, 'warmups')
    row['uppvärmningar'] = w1
    _, d0, _, d1 = _fl(sl, 'clearedDistKm')
    row['mätareStart'], row['mätareSlut'] = d0, d1
    row['mätareKm'] = d1 - d0
    row['gpsKm'] = float(f.dist.iloc[-1] / 1000) if len(f) else np.nan
    lv = refuel(run)
    row.update({'tankStart%': lv['start'], 'tankSlut%': lv['end'], 'tankat%': lv['added'], 'tankadVidS': lv['t']})
    row['bränsleEfterTankL'] = lv['fuelAfterL']
    row['bränsleL'] = float(f.fuelL.iloc[-1]) if len(f) else np.nan
    if 'ambientC' in sl and sl.ambientC.notna().any():
        a = sl.ambientC.dropna()
        row['uteFörstC'], row['uteMinC'] = float(a.iloc[0]), float(a.min())
    if 'moduleV' in sl and sl.moduleV.notna().any():
        row['voltMin'], row['voltMedian'] = float(sl.moduleV.min()), float(sl.moduleV.median())
    return row


@command('carlife', 'bilens liv: körda km utan appen, tankning, tomgång före start, omstarter', 'Bilen', runs='*')
def cmd_carlife(ctx):
    """Vad bilens egna räknare berättar, också om tiden mellan loggarna.

    mätare = bilens räknare för körd sträcka sedan felkoderna nollställdes (hela km). kmUtanLogg = hur långt
    bilen gått sedan förra loggen slutade. motorIgångFöreS = hur länge motorn gått när loggen började.
    tankat% = bränslenivån hoppade upp under körningen. Tankens storlek skattas ur nivå och förbrukat bränsle.
    """
    df = pd.DataFrame([carlife_row(r) for r in ctx.runs])
    if 'mätareStart' in df:
        df.insert(df.columns.get_loc('mätareKm') + 1, 'kmUtanLogg', df.mätareStart - df.mätareSlut.shift(1))
    ctx.out.table(df, 'Bilens liv per körning')
    notes = []
    if 'kmUtanLogg' in df and df.kmUtanLogg.notna().any():
        tot_log = df.mätareKm.sum()
        gap = df.kmUtanLogg.dropna()
        notes.append(f'Mellan loggarna har bilen gått {gap.sum():.0f} km utan logg (mot {tot_log:.0f} km med logg), '
                     f'dvs. {gap.sum() / (gap.sum() + tot_log) * 100:.0f} % av körningen syns inte i appen. '
                     'Räknaren visar hela km, så varje lucka är osäker på ±1 km.')
    if 'motorIgångFöreS' in df and df.motorIgångFöreS.notna().any():
        pre = df.motorIgångFöreS.dropna()
        notes.append(f'Motorn hade i median gått {pre.median() / 60:.1f} min när loggen började (mellan {pre.min():.0f} och {pre.max():.0f} s).')
    # Tankens storlek: från nivån efter senaste tankningen till sista nivån, mot allt bränsle däremellan
    rows = df.to_dict('records')
    if 'tankStart%' in df and df['tankStart%'].notna().any():
        anchor = used = None
        per_km = df.bränsleL.sum() / max(df.gpsKm.sum(), 1e-9)
        for i, (r, run) in enumerate(zip(rows, ctx.runs)):
            if not np.isfinite(r['tankSlut%']):
                continue
            gap = r.get('kmUtanLogg', np.nan)
            if r['tankat%'] > 0:
                anchor, used = refuel(run)['afterLevel'], r['bränsleEfterTankL']
                notes.append(f'Körning {r["nr"]}: tankning vid t ≈ {r["tankadVidS"]:.0f} s ({run.clock(r["tankadVidS"]):%H:%M}), nivån gick upp {r["tankat%"]:.0f} %.')
            elif anchor is None:
                anchor, used = r['tankStart%'], r['bränsleL']
            else:
                used += r['bränsleL'] + (gap * per_km if np.isfinite(gap) and gap > 0 else 0)
            last_level = r['tankSlut%']
        if anchor is not None and anchor - last_level >= 5:
            tank = used / ((anchor - last_level) / 100)
            notes.append(f'Tankens storlek, grovt: {tank:.0f} l ({used:.1f} l förbrukat medan nivån föll från {anchor:.0f} till {last_level:.0f} %). '
                         'Givaren skvalpar flera procent och mätaren är sällan rak, så räkna med ±25 %.')
    if 'uteFörstC' in df:
        soak = (df.uteFörstC - df.uteMinC).dropna()
        if len(soak) and soak.max() >= 2:
            notes.append(f'Utetermometern visar upp till {soak.max():.0f} °C för varmt i början (uppvärmd av motorrummet): använd uteMinC.')
    for n in notes:
        ctx.out.note('· ' + n)


# ---- health --------------------------------------------------------------

HEALTH = ['stft1Pct', 'ltft1Pct', 'lambda1', 'coolantC', 'oilC', 'catB1S1C', 'moduleV', 'timingDeg', 'mapKpa', 'baroKpa',
          'absLoadPct', 'evapPurgePct', 'egrErrPct', 'o2s2V']


@command('health', 'motorns värden per körning: bränslekorrigering, lambda, temperaturer, spänning', 'Bilen', runs='*', args=[
    arg('--värden', metavar='A,B', help='vilka värden (standard: ett urval; se `columns --tabell slow`)'),
    arg('--varm', type=float, default=70, metavar='C', help='räkna bara med varm motor över den här kylvätsketemperaturen'),
])
def cmd_health(ctx):
    """Medianen av de långsamma OBD-värdena per körning, med varm motor, så att körningarna går att jämföra.

    Bränslekorrigering (stft/ltft) nära 0 % och lambda nära 1 är normalt; en långtidskorrigering som
    drar iväg åt ett håll är värd att följa. Diagrammet visar median och spann per körning.
    """
    names = ctx.args.värden.split(',') if ctx.args.värden else HEALTH
    rows = {}
    spans = {}
    for r in ctx.runs:
        sl = r.slow
        if len(sl) == 0:
            continue
        cool = r.slow_at(['coolantC'])
        cool_at = np.interp(sl.t, cool.t, cool.coolantC.ffill().bfill()) if cool.coolantC.notna().any() else np.full(len(sl), np.nan)
        warm = cool_at >= ctx.args.varm
        row = {'nr': r.index, 'start': r.label.split(' · ')[-1], 'varmAndel%': float(np.mean(warm) * 100)}
        for n in names:
            if n in sl and sl[n].notna().any():
                use = sl[n][warm] if n not in ('coolantC', 'oilC', 'catB1S1C', 'baroKpa') and warm.any() else sl[n]
                v = use.dropna()
                if len(v):
                    row[n] = float(v.median())
                    spans[(r.index, n)] = (float(v.min()), float(v.max()))
        rows[r.index] = row
    df = pd.DataFrame(rows.values())
    have = [n for n in names if n in df]
    if not have:
        ctx.out.note('Inga sådana värden i valda körningar.')
        return
    ctx.out.table(df[['nr', 'start', 'varmAndel%'] + have], f'Median per körning (varm motor ≥ {ctx.args.varm:.0f} °C där det spelar roll)')
    fig, axes = style.grid(len(have), cols=3, cell_h=2.3)
    x = np.arange(len(df))
    for ax, n in zip(axes, have):
        lo = [spans.get((nr, n), (np.nan, np.nan))[0] for nr in df.nr]
        hi = [spans.get((nr, n), (np.nan, np.nan))[1] for nr in df.nr]
        ax.vlines(x, lo, hi, color=style.NEUTRAL, linewidth=2)
        ax.plot(x, df[n], 'o', color=style.BLUE, markersize=6, markeredgecolor=style.SURFACE, markeredgewidth=1.2, linestyle='none')
        ax.set_title(n)
        ax.set_xticks(x)
        ax.set_xticklabels(df.nr.astype(str), fontsize=8)
    style.title(fig, 'Motorns värden per körning', 'punkt = median, streck = lägsta till högsta · x = körningens nummer')
    ctx.out.fig(fig)


# ---- gears ---------------------------------------------------------------

def lock_share(d: pd.DataFrame, win: int = 12) -> tuple[float, float]:
    """Följer varvtalet farten? I fönster på ca 3 s där farten ändras minst 6 %: varvtalets relativa
    ändring delad med fartens. En låst växel ger 1, en steglös låda som håller varvet ger 0.
    Ger (medianen, andelen fönster mellan 0,8 och 1,2)."""
    es = []
    for _, g in d.groupby('nr'):
        g = g[(g.kmh >= 15) & (g.rpm > 900)]
        if len(g) <= win:
            continue
        t, v, n = g.t.values, np.log(g.kmh.values), np.log(g.rpm.values)
        dv, dn, dtt = v[win:] - v[:-win], n[win:] - n[:-win], t[win:] - t[:-win]
        ok = (np.abs(dv) > 0.06) & (dtt < 5)
        es.append(dn[ok] / dv[ok])
    if not es or sum(map(len, es)) < 30:
        return np.nan, np.nan
    e = np.concatenate(es)
    return float(np.median(e)), float(((e > 0.8) & (e < 1.2)).mean())


@command('gears', 'växlarna ur varvtal och fart: utväxling, tid och bränsle per växel, växlingsvarv', 'Bilen', runs='*')
def cmd_gears(ctx):
    """Varvtal delat med fart samlas kring ett värde per växel. Numreringen utgår från den lägsta växel som setts.

    Punkter som inte ligger på någon växel (frikopplat, slirande koppling, mitt i en växling) lämnas utan växel.
    """
    peaks = derive.gear_peaks(ctx.runs)
    if not peaks:
        ctx.out.note('Inget varvtal i valda körningar.')
        return
    parts = [derive.gear_table(r, peaks).assign(nr=r.index) for r in ctx.runs]
    d = pd.concat(parts, ignore_index=True)
    med_e, locked = lock_share(d)
    stepped = np.isfinite(locked) and locked >= 0.5
    if stepped:
        ctx.out.note(f'Stegad växellåda: i {locked * 100:.0f} % av fartändringarna följer varvtalet farten (kvot {med_e:.2f}).')
    else:
        ctx.out.note(f'Troligen steglös låda (CVT) eller automat som slirar: bara i {locked * 100:.0f} % av fartändringarna följer '
                     f'varvtalet farten (median {med_e:.2f}; en låst växel ger 1). "Växlarna" nedan är då bara de utväxlingar '
                     'som bilen oftast ligger på, t.ex. vid de vanligaste farterna.')
    dt = float(np.median(np.diff(d.t.values)[np.diff(d.t.values) > 0])) if len(d) > 2 else 0.26
    tot = len(d)
    rows = []
    for k, p in enumerate(peaks, 1):
        g = d[d.gear == k]
        rows.append({'läge': k, 'varvPerKmh': p, 'kmhVid2000': 2000 / p, 'tid%': len(g) / tot * 100, 'sekunder': len(g) * dt,
                     'fartP5': g.kmh.quantile(0.05), 'fartMedian': g.kmh.median(), 'fartP95': g.kmh.quantile(0.95),
                     'varvMedian': g.rpm.median(), 'l/h': g.fuelLh.median()})
    none = d[d.gear.isna()]
    rows.append({'läge': 0, 'varvPerKmh': np.nan, 'kmhVid2000': np.nan, 'tid%': len(none) / tot * 100, 'sekunder': len(none) * dt,
                 'fartP5': none.kmh.quantile(0.05), 'fartMedian': none.kmh.median(), 'fartP95': none.kmh.quantile(0.95),
                 'varvMedian': none.rpm.median(), 'l/h': none.fuelLh.median()})
    ctx.out.table(pd.DataFrame(rows), ('Växlar' if stepped else 'Vanliga utväxlingar') + ' (0 = ingen av dem: frikopplat, mellanläge eller växling)')
    fast = d[(d.kmh >= 50) & (d.pedal.fillna(0) > 3)]
    if len(fast) > 50:
        ctx.out.note(f'\nLägsta utväxlingen (högsta växeln) i fart: {fast.ratio.quantile(0.03):.1f} varv/min per km/h, '
                     f'dvs. {2000 / fast.ratio.quantile(0.03):.0f} km/h vid 2000 varv. Vanligaste varvtalet med gas över 50 km/h: '
                     f'{(fast.rpm // 50 * 50).mode().iloc[0]:.0f}–{(fast.rpm // 50 * 50).mode().iloc[0] + 50:.0f} varv/min.')
    # Växlingar: läget före och efter ett kort avbrott (bara meningsfullt för en stegad låda)
    sh = []
    for nr, g in d.groupby('nr'):
        g = g[g.gear.notna()]
        prev = g.shift(1)
        ch = (g.gear != prev.gear) & prev.gear.notna() & ((g.t - prev.t) < 6)
        for a_, b_ in zip(prev[ch].itertuples(), g[ch].itertuples()):
            sh.append({'nr': nr, 't': b_.t, 'från': int(a_.gear), 'till': int(b_.gear), 'varvFöre': a_.rpm, 'varvEfter': b_.rpm, 'kmh': b_.kmh})
    sh = pd.DataFrame(sh)
    if len(sh) and stepped:
        sh['växling'] = sh['från'].astype(str) + '→' + sh['till'].astype(str)
        agg = sh.groupby('växling').agg(antal=('t', 'size'), varvFöreMedian=('varvFöre', 'median'), varvEfterMedian=('varvEfter', 'median'),
                                        kmhMedian=('kmh', 'median')).reset_index()
        ctx.out.table(agg[agg.antal >= 2], 'Växlingar (minst två av samma slag)')
    style.apply()
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(11, 4.6))
    on = d[d.gear.notna()]
    ax.scatter(none.kmh, none.rpm, s=4, color=style.NEUTRAL, linewidth=0, label='mellan lägena')
    ax.scatter(on.kmh, on.rpm, s=4, color=style.BLUE, linewidth=0, label='på en växel' if stepped else 'på en vanlig utväxling')
    vmax = float(d.kmh.max())
    for k, p in enumerate(peaks, 1):
        xe = min(vmax, 4200 / p)
        ax.plot([0, xe], [0, xe * p], color=style.INK2, linewidth=0.8)
        ax.annotate(str(k), (xe, xe * p), xytext=(3, 3), textcoords='offset points', fontsize=9, fontweight='bold', color=style.INK)
    ax.set_xlim(0, vmax * 1.04)
    ax.set_ylim(600, min(4500, float(d.rpm.max()) * 1.05))
    ax.set_xlabel('fart enligt bilen (km/h)'); ax.set_ylabel('varvtal (varv/min)')
    style.title(fig, 'Varvtal mot fart', (f'{len(peaks)} växlar hittade' if stepped else f'troligen steglös låda: {len(peaks)} vanliga utväxlingar')
                + ' · linjerna är utväxlingarna, siffran lägets nummer', legend_ax=ax)
    ctx.out.fig(fig)


# ---- mass ----------------------------------------------------------------

def mass_fit(run, lhv: float, eta: float) -> dict | None:
    """Bränsleflöde mot effektbehov per kg: lutningen är massa / verkningsgrad."""
    f = run.frame
    need = (f.a + f.coastDecel) * f.v                       # W per kg: acceleration + rullning + luft + backe
    ok = (f.state == 'gas') & (f.v > 6) & f.fuelLh.notna() & (f.coolant.fillna(0) >= 60) & (need > 0.5) & (f.a.abs() < 2.5)
    if ok.sum() < 60:
        return None
    x = need[ok].values
    y = f.fuelLh[ok].values / 3600 * lhv                    # W bränsleeffekt
    # Robust rät linje: två varv minstakvadrat, där punkter långt från linjen tas bort inför andra varvet
    keep = np.ones(len(x), bool)
    for _ in range(2):
        k, m0 = np.polyfit(x[keep], y[keep], 1)
        res = y - (k * x + m0)
        keep = np.abs(res) < 2.5 * np.std(res[keep])
    r2 = 1 - np.var(res[keep]) / np.var(y[keep])
    return {'nr': run.index, 'start': run.label.split(' · ')[-1], 'sekunder': int(keep.sum()), 'massaGenomEta': k,
            'tomgångsdelLh': m0 / lhv * 3600, 'r2': r2, f'massaKg(η={eta:.2f})': k * eta}


@command('mass', 'väg bilen: bränsleeffekt mot effektbehov ger massa / verkningsgrad', 'Bilen', runs='*', args=[
    arg('--eta', type=float, default=0.34, metavar='η', help='antagen verkningsgrad för det extra bränslet (standard 0,34)'),
])
def cmd_mass(ctx):
    """Med gas och varm motor: bränsleeffekten (W) mot (acceleration + rullmotstånd + luft + backe) · fart (W/kg).

    Linjens lutning är bilens massa delad med motorns verkningsgrad för det extra bränslet. Verkningsgraden
    är okänd, så massan i kg är bara rätt om antagandet (--eta) stämmer. Kvoten mellan körningar säger mer:
    samma bil och motor men olika last ger olika lutning.
    """
    _, lhv = fuel_type(ctx.runs)
    rows = [m for m in (mass_fit(r, lhv, ctx.args.eta) for r in ctx.runs) if m]
    if not rows:
        ctx.out.note('För lite data med gas och varm motor.')
        return
    df = pd.DataFrame(rows)
    df['motMedian%'] = (df.massaGenomEta / df.massaGenomEta.median() - 1) * 100
    ctx.out.table(df, 'Massa / verkningsgrad per körning')
    ctx.out.note(f'\nmotMedian% visar hur mycket tyngre (+) eller lättare (−) bilen verkar jämfört med mediankörningen. '
                 f'Spridningen mellan körningarna är {df["motMedian%"].std():.0f} %: skillnader under det är brus.')


# ---- weather -------------------------------------------------------------

def wind_table(runs) -> pd.DataFrame:
    """Godkända rullningars avvikelse från flottans modell, grupperad på färdriktning (N, Ö, S, V)."""
    pts = derive.coast_points(runs)
    if pts.empty:
        return pd.DataFrame()
    mdl = derive.fit_model(derive.coast_points(derive.FLEET)) or {}
    if not mdl:
        return pd.DataFrame()
    by = {r.index: r for r in runs}
    rows = []
    for p in pts[(pts.accepted == True) & pts.meanA.notna()].itertuples():  # noqa: E712
        f = by[p.nr].frame
        mid = p.t - (p.durS or 0) / 2
        i = int(np.clip(np.searchsorted(f.t.values, mid), 0, len(f) - 1))
        hd = f.heading.values[max(0, i - 3): i + 4]
        hd = hd[np.isfinite(hd)]
        if not len(hd):
            continue
        ang = np.degrees(np.arctan2(np.sin(np.radians(hd)).mean(), np.cos(np.radians(hd)).mean())) % 360
        rows.append({'nr': p.nr, 'riktning': 'NÖSV'[int(((ang + 45) % 360) // 90)],
                     'resid': p.meanA - (mdl['A'] + mdl['C'] * (p.midKmh / 3.6) ** 2), 'kmh': p.midKmh})
    if not rows:
        return pd.DataFrame()
    d = pd.DataFrame(rows)
    g = d.groupby(['nr', 'riktning'])
    out = pd.DataFrame({'rullningar': g.size(), 'residMedel': g.resid.mean(), 'medelKmh': g.kmh.mean()}).reset_index()
    out['riktning'] = out.riktning.map({'N': 'norrut', 'Ö': 'österut', 'S': 'söderut', 'V': 'västerut'})
    return out


@command('weather', 'väder och ljus per körning: temperatur, lufttryck, solhöjd, mot rullmotståndet', 'Bilen', runs='*')
def cmd_weather(ctx):
    """Bilen som väderstation. uteMinC = lägsta utetemperaturen (den första är ofta uppvärmd av motorn).

    havstryckKpa = lufttrycket omräknat till havsnivå med GPS-höjden (givaren har hela kPa).
    rullMedelA = medelinbromsningen i körningens godkända rullningar, backen borträknad: stiger den
    med kyla, snö eller motvind?
    """
    rows = []
    pts = derive.coast_points(ctx.runs)
    for r in ctx.runs:
        f = r.frame
        sl = r.slow
        row = {'nr': r.index, 'start': r.label.split(' · ')[-1]}
        lat, lon = f.lat.dropna().iloc[0], f.lon.dropna().iloc[0]
        el = sun_elevation(r.epoch0 + r.duration / 2, lat, lon)
        row.update({'solGrader': el, 'ljus': light_label(el)})
        if 'ambientC' in sl and sl.ambientC.notna().any():
            row.update({'uteMinC': float(sl.ambientC.min()), 'uteFörstC': float(sl.ambientC.dropna().iloc[0])})
        alt = float(f.alt.median()) if f.alt.notna().any() else np.nan
        row['höjdM'] = alt
        if 'baroKpa' in sl and sl.baroKpa.notna().any():
            b = float(sl.baroKpa.median())
            row.update({'baroKpa': b, 'havstryckKpa': b * np.exp(alt / 8000) if np.isfinite(alt) else np.nan})
        if len(pts):
            p = pts[(pts.nr == r.index) & (pts.accepted == True) & pts.meanA.notna()]  # noqa: E712
            row.update({'rullningar': len(p), 'rullMedelA': float(p.meanA.mean()) if len(p) else np.nan,
                        'rullMedelKmh': float(p.midKmh.mean()) if len(p) else np.nan})
        row['A'], row['C'] = r.model.get('A'), r.model.get('C')
        rows.append(row)
    df = pd.DataFrame(rows)
    ctx.out.table(df, 'Väder och ljus per körning')
    wind = wind_table(ctx.runs)
    if len(wind):
        ctx.out.table(wind, 'Vindtecken: rullningarnas avvikelse från den gemensamma modellen, per färdriktning')
        ctx.out.note('residMedel > 0 = bilen bromsades mer än modellen väntar (motvind, uppför som höjddatan missar, tyngre väglag).\n'
                     'Motvind syns som plus åt ett håll och minus åt det motsatta i samma körning eller samma dag.')
    if 'uteMinC' in df and 'rullMedelA' in df and df[['uteMinC', 'rullMedelA']].dropna().shape[0] >= 4:
        d = df[['uteMinC', 'rullMedelA']].dropna()
        ctx.out.note(f'\nSamband utetemperatur ↔ rullmotstånd i {len(d)} körningar: korrelation {np.corrcoef(d.uteMinC, d.rullMedelA)[0, 1]:+.2f} '
                     '(få körningar: ett uppslag, inget resultat).')


@metrics.provider
def car_metrics(run) -> dict:
    c = carlife_row(run)
    out = {k: c.get(k, np.nan) for k in ('motorIgångFöreS', 'motorstarter', 'mätareKm', 'tankSlut%', 'voltMin')}
    g = derive.gear_table(run)
    if len(g):
        out['varvMedian'] = float(g.rpm.median())
        out['utväxlingMedian'] = float(g.ratio.median())
    return out
