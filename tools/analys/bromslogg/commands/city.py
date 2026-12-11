"""Platser: stops (varje stopp, trafikljus och väjningar), places (var går tid, bränsle och bromsenergi förlorad)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import derive, metrics, style
from ..cli import arg, command
from ..geo import to_xy


def _pos(f: pd.DataFrame):
    lat = f.lat.ffill().bfill().values
    lon = f.lon.ffill().bfill().values
    return lat, lon


def stop_table(runs, min_s: float = 3.0) -> pd.DataFrame:
    """Varje stopp: var, hur länge, vid vad (trafikljus, väjning, stopplikt), och vad det kostade."""
    _, nodes = derive.osm()
    rows = []
    for r in runs:
        f = r.frame
        if f.empty:
            continue
        lat, lon = _pos(f)
        end_t = float(f.t.iloc[-1])
        st = metrics.stops(f, min_s)
        for s in st.itertuples():
            i0, i1 = int(s.i0), int(s.i1)
            # Hål i loggen (appen i bakgrunden) räknas inte som väntan
            wait = float(np.minimum(f.dt.values[i0:i1 + 1], 3.0).sum())
            hole = float(s.durS) - wait
            before = (f.t.values >= s.t0 - 30) & (f.t.values < s.t0)
            b15 = (f.t.values >= s.t0 - 16) & (f.t.values < s.t0 - 13)
            idx, dist = derive.nearest([lat[i0]], [lon[i0]], nodes, 45.0)
            if idx[0] >= 0:
                kind, node = nodes.kind.values[idx[0]], nodes.id.values[idx[0]]
            elif s.t0 < 8:
                kind, node = 'start', ''
            elif s.t1 > end_t - 8:
                kind, node = 'mål', ''
            else:
                kind, node = 'annat', ''
            j = min(i1 + 1, len(f) - 1)
            rows.append({
                'nr': r.index, 't': float(s.t0), 'klocka': r.clock(s.t0).strftime('%H:%M:%S'), 'väntanS': wait, 'hålS': hole,
                'vid': kind, 'väg': '', 'tomgångMl': float((f.fuelL.values[j] - f.fuelL.values[i0]) * 1000),
                'fart15sFöreKmh': float(np.nanmean(f.vKmh.values[b15])) if b15.any() else np.nan,
                'bromsKJtFöre': float(f.eBrake.values[before].sum()),
                'lat': float(lat[i0]), 'lon': float(lon[i0]), 'nod': node,
            })
    df = pd.DataFrame(rows)
    if len(df):
        df['väg'] = derive.street_names(df.lat.values, df.lon.values)
    return df


def node_passes(runs, stops_df: pd.DataFrame, radius: float = 30.0) -> pd.DataFrame:
    """Per trafikljus/väjning/stopplikt: hur många gånger bilen passerat och hur ofta den fick stanna."""
    _, nodes = derive.osm()
    if nodes.empty:
        return pd.DataFrame()
    rows = []
    for n in nodes.itertuples():
        passes, slow = 0, []
        for r in runs:
            f = r.frame
            ok = f.lat.notna().values
            if not ok.any():
                continue
            x, y = to_xy(f.lat.values[ok], f.lon.values[ok], n.lat, n.lon)
            near = np.hypot(x, y) < radius
            if not near.any():
                continue
            t = f.t.values[ok][near]
            v = f.vKmh.values[ok][near]
            brk = np.flatnonzero(np.diff(t) > 60)
            for seg_t, seg_v in zip(np.split(t, brk + 1), np.split(v, brk + 1)):
                passes += 1
                slow.append(float(np.nanmin(seg_v)))
        if not passes:
            continue
        mine = stops_df[stops_df.nod == n.id] if len(stops_df) else stops_df
        rows.append({'vid': n.kind, 'väg': '', 'passager': passes, 'stopp': len(mine),
                     'stoppAndelPct': 100.0 * min(len(mine), passes) / passes,
                     'väntanMedianS': float(mine.väntanS.median()) if len(mine) else np.nan,
                     'väntanSummaS': float(mine.väntanS.sum()) if len(mine) else 0.0,
                     'lägstaFartMedianKmh': float(np.median(slow)), 'lat': n.lat, 'lon': n.lon})
    df = pd.DataFrame(rows)
    if len(df):
        df['väg'] = derive.street_names(df.lat.values, df.lon.values)
        df = df.sort_values(['passager', 'stopp'], ascending=False).reset_index(drop=True)
    return df


@command('stops', 'varje stopp: var, hur länge, vid vad, och hur ofta trafikljusen var röda', 'Platser', runs='*', args=[
    arg('--minst', type=float, default=3.0, metavar='S', help='kortaste stopp som räknas (standard 3 s)'),
])
def cmd_stops(ctx):
    """Listar stoppen och sorterar dem efter vad bilen stod vid (kartdatan som följde med loggarna).

    vid: trafikljus, väjning, stopplikt (inom 45 m från skylten), start, mål eller annat (kö, parkering, vänstersväng …).
    hålS är tid då loggen saknar data (appen i bakgrunden); den räknas inte som väntan.
    Andra tabellen visar varje trafikljus och väjning: passager, hur ofta det blev stopp, och lägsta farten.
    Stadens rytm: jämför stoppAndelPct mellan trafikljus längs samma gata; en grön våg syns som låg andel i följd.
    """
    df = stop_table(ctx.runs, ctx.args.minst)
    if df.empty:
        ctx.out.note('Inga stopp i de valda körningarna.')
        return
    ctx.out.table(df.drop(columns=['nod']), 'Stoppen')
    g = df.groupby('vid')
    summ = pd.DataFrame({'antal': g.size(), 'väntanMedianS': g.väntanS.median(), 'väntanSummaMin': g.väntanS.sum() / 60,
                         'tomgångMl': g.tomgångMl.sum(), 'bromsKJtFöre': g.bromsKJtFöre.sum()}).reset_index()
    summ = summ.sort_values('väntanSummaMin', ascending=False)
    ctx.out.table(summ, 'Stopp per sorts plats')
    km = sum(float(r.frame.dist.iloc[-1]) for r in ctx.runs) / 1000
    way = df[~df.vid.isin(['start', 'mål'])]
    ctx.out.note(f'Längs vägen: {len(way)} stopp på {km:.0f} km ({len(way) / max(km, 0.1) * 10:.1f} per mil), '
                 f'{way.väntanS.sum() / 60:.1f} min väntan och {way.tomgångMl.sum():.0f} ml på tomgång.')
    nodes = node_passes(ctx.runs, df)
    if len(nodes):
        ctx.out.table(nodes, 'Trafikljus, väjningar och stopplikter som passerats')

    style.apply()
    import matplotlib.pyplot as plt
    kinds = [k for k in ['trafikljus', 'väjning', 'stopplikt', 'annat', 'mål', 'start'] if (df.vid == k).any()]
    fig, ax = plt.subplots(figsize=(9, 0.55 * len(kinds) + 1.6))
    rng = np.random.default_rng(1)
    for i, k in enumerate(kinds):
        w = df.väntanS[df.vid == k].values
        ax.plot(np.maximum(w, 1), i + rng.uniform(-0.18, 0.18, len(w)), 'o', markersize=6, color=style.BLUE,
                markeredgecolor=style.SURFACE, markeredgewidth=0.8, alpha=0.9, linestyle='none')
        ax.plot([np.median(w)] * 2, [i - 0.32, i + 0.32], color=style.INK, linewidth=1.6)
    ax.set_yticks(range(len(kinds)))
    ax.set_yticklabels([f'{k} ({(df.vid == k).sum()})' for k in kinds])
    ax.set_ylim(len(kinds) - 0.5, -0.5)
    ax.set_xscale('log')
    ax.set_xlabel('väntan (s, logaritmisk skala)')
    ax.grid(axis='y', visible=False)
    style.title(fig, 'Stoppens längd per sorts plats', 'en punkt per stopp · strecket = median')
    ctx.out.fig(fig)


# ---- places --------------------------------------------------------------

MEASURES = {
    'broms': ('bromsKJt', 'bromsenergi (kJ per ton)'),
    'stopp': ('stillaS', 'stillastående (s)'),
    'tomgång': ('tomgångMl', 'bränsle på tomgång (ml)'),
    'bränsle': ('bränsleMl', 'bränsle (ml)'),
    'tid': ('tidS', 'tid (s)'),
    'skak': ('skak', 'lodrät skakning (m/s², median)'),
}


def place_table(runs, cell: float) -> tuple[pd.DataFrame, tuple[float, float]]:
    pos = pd.concat([r.frame[['lat', 'lon']] for r in runs]).dropna()
    lat0, lon0 = float(pos.lat.mean()), float(pos.lon.mean())
    parts = []
    for r in runs:
        f = r.frame
        ok = f.lat.notna().values
        if ok.sum() < 5:
            continue
        x, y = to_xy(f.lat.values, f.lon.values, lat0, lon0)
        vib = derive.vib_table(r)
        dt = np.minimum(f.dt.values, 3.0)
        still = f.state.values == 'stilla'
        d = pd.DataFrame({
            'cx': np.floor(x / cell), 'cy': np.floor(y / cell), 'nr': r.index, 't': f.t.values, 'lat': f.lat.values, 'lon': f.lon.values,
            'tidS': dt, 'stillaS': np.where(still, dt, 0.0), 'bromsKJt': f.eBrake.values, 'bränsleMl': f.fuelMl.values,
            'tomgångMl': np.where(still, f.fuelMl.values, 0.0), 'm': np.append(np.diff(f.dist.values), 0.0),
            'v': f.vKmh.values, 'skak': vib.rough.values if 'rough' in vib else np.nan,
        })[ok]
        # En passage = bilen kommer in i rutan (eller tillbaka efter minst en minut)
        key = d.cx.astype(int).astype(str) + ',' + d.cy.astype(int).astype(str)
        new = (key != key.shift()) | (d.t.diff() > 60)
        d['pass'] = new.astype(int)
        parts.append(d)
    if not parts:
        return pd.DataFrame(), (lat0, lon0)
    a = pd.concat(parts)
    g = a.groupby(['cx', 'cy'])
    t = g.agg(passager=('pass', 'sum'), körningar=('nr', 'nunique'), tidS=('tidS', 'sum'), stillaS=('stillaS', 'sum'),
              bromsKJt=('bromsKJt', 'sum'), bränsleMl=('bränsleMl', 'sum'), tomgångMl=('tomgångMl', 'sum'), m=('m', 'sum'),
              fartKmh=('v', 'mean'), skak=('skak', 'median'), lat=('lat', 'mean'), lon=('lon', 'mean')).reset_index()
    t['l100'] = np.where(t.m > cell * 0.5, t.bränsleMl / t.m.clip(lower=1) * 100, np.nan)
    return t, (lat0, lon0)


@command('places', 'förlustkarta: rutor där bromsenergi, väntan och bränsle går åt, över alla körningar', 'Platser', runs='*', args=[
    arg('--efter', choices=list(MEASURES), default='broms', help='vad rutorna rangordnas och färgas efter (standard: broms)'),
    arg('--ruta', type=float, default=150.0, metavar='M', help='rutans sida i meter (standard 150)'),
    arg('--topp', type=int, default=15, metavar='N', help='så många rutor i tabellen'),
    arg('--perpassage', action='store_true', help='rangordna efter värdet per passage i stället för summan'),
    arg('--minst', type=int, default=1, metavar='N', help='bara rutor med minst N passager'),
])
def cmd_places(ctx):
    """Delar in kartan i rutor och lägger ihop allt som hänt i varje ruta, över de valda körningarna.

    broms = skattad bromsenergi (kJ per ton bil), stopp = sekunder stillastående, tomgång = bränsle som gick åt stilla,
    bränsle = allt bränsle, tid = all tid, skak = vägens ojämnhet. Vägnamnet kommer ur kartdatan i loggarna.
    Kartan visar spåren i grått och rutorna färgade ljust→mörkt; siffrorna är rangen i tabellen.

    Exempel:
      places                      var bromsas det mest?
      places --efter stopp        var står bilen still?
      places --efter skak --minst 3 --perpassage     de skakigaste rutorna som passerats minst tre gånger
    """
    cell = ctx.args.ruta
    t, (lat0, lon0) = place_table(ctx.runs, cell)
    if t.empty:
        ctx.out.note('Inga positioner i de valda körningarna.')
        return
    col, label = MEASURES[ctx.args.efter]
    t = t[t.passager >= ctx.args.minst].copy()
    per = ctx.args.perpassage and ctx.args.efter != 'skak'
    t['rang'] = t[col] / t.passager if per else t[col]
    t = t[np.isfinite(t.rang)].sort_values('rang', ascending=False).reset_index(drop=True)
    top = t.head(ctx.args.topp).copy()
    top.insert(0, 'plats', np.arange(1, len(top) + 1))
    top['väg'] = derive.street_names(top.lat.values, top.lon.values)
    show = top[['plats', 'väg', 'passager', 'körningar', 'tidS', 'stillaS', 'bromsKJt', 'bränsleMl', 'tomgångMl', 'l100',
                'fartKmh', 'skak', 'lat', 'lon']]
    what = label + (' per passage' if per else '')
    ctx.out.table(show, f'Rutor ({cell:g} m) med mest {what}')
    tot = float(t[col].sum()) if ctx.args.efter != 'skak' else np.nan
    if np.isfinite(tot) and tot > 0:
        share = float(top[col].sum()) / tot * 100
        ctx.out.note(f'De {len(top)} rutorna står för {share:.0f} % av summan ({len(t)} rutor har passerats).')

    style.apply()
    import matplotlib.pyplot as plt
    from matplotlib.collections import PatchCollection
    from matplotlib.colors import Normalize
    from matplotlib.patches import Rectangle
    fig, ax = plt.subplots(figsize=(10, 9))
    ax.set_aspect('equal')
    for r in ctx.runs:
        f = r.frame
        x, y = to_xy(f.lat.values, f.lon.values, lat0, lon0)
        x[f.gap.values] = np.nan
        ax.plot(x, y, color=style.NEUTRAL, linewidth=1.0, zorder=1)
    pos = t[t.rang > 0]
    if len(pos):
        hi = float(np.nanpercentile(pos.rang, 97))
        norm = Normalize(0, hi if hi > 0 else 1)
        pc = PatchCollection([Rectangle((cx * cell, cy * cell), cell, cell) for cx, cy in zip(pos.cx, pos.cy)],
                             cmap=style.SEQ, norm=norm, edgecolor=style.SURFACE, linewidth=0.6, zorder=2)
        pc.set_array(pos.rang.values)
        ax.add_collection(pc)
        style.colorbar(fig, pc, ax, what)
    for p in top.itertuples():
        ax.annotate(str(p.plats), ((p.cx + 0.5) * cell, (p.cy + 1) * cell), xytext=(0, 2), textcoords='offset points',
                    ha='center', va='bottom', fontsize=8, fontweight='bold', color=style.INK, zorder=4)
    ax.autoscale()
    ax.margins(0.05)
    ax.set_xlabel('meter österut')
    ax.set_ylabel('meter norrut')
    ax.set_title(f'Förlustkarta: {what}\n{len(ctx.runs)} körningar · rutor {cell:g} m · siffran = platsens rang i tabellen', fontsize=10)
    fig.tight_layout()
    ctx.out.fig(fig, ctx.args.efter)
