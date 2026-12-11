"""Överblick: list, info, columns, events, trend, relate, ideas."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import load, metrics, sig, style
from ..cli import arg, command
from ..frame import COLUMNS

LIST_COLS = ['nr', 'start', 'mål', 'km', 'min', 'snittKmh', 'stopp', 'l100', 'sparatL', 'signaler', 'följda',
             'reaktS', 'A', 'C', 'gasPct', 'rullarPct', 'motorbromsPct', 'bromsPct', 'stillaPct', 'uteMinC',
             'kylStartC', 'ljus']


@command('list', 'en rad per körning: sträcka, förbrukning, råd, modell, väder', 'Överblick', runs='*', args=[
    arg('--allt', action='store_true', help='alla nyckeltal (även förarens, bilens och mätningens), ett per rad'),
    arg('--kol', metavar='A,B', help='bara de här kolumnerna'),
])
def cmd_list(ctx):
    """En rad per körning. Numret längst till vänster används för att välja körning i andra kommandon.

    Utan val visas alla loggar, även de som är för korta för analys (under en minut).
    """
    runs = ctx.runs if ctx.args.runs else ctx.all_runs
    if ctx.args.allt:
        df = metrics.table(runs, full=True)
        wide = df.set_index('nr').T.reset_index().rename(columns={'index': 'nyckeltal'})
        wide.columns = [str(c) for c in wide.columns]
        ctx.out.table(wide, 'Alla nyckeltal (en kolumn per körning)', max_rows=400)
        return
    df = metrics.table(runs)
    cols = ctx.args.kol.split(',') if ctx.args.kol else [c for c in LIST_COLS if c in df]
    missing = [c for c in cols if c not in df]
    if missing:
        raise SystemExit(f'Okända kolumner: {", ".join(missing)}. Finns: {", ".join(df.columns)}')
    ctx.out.table(df[cols], f'{len(df)} körningar', max_rows=200)
    short = [r for r in runs if not r.usable]
    if short:
        ctx.out.note(f'\nFör korta för analys (under en minut): {", ".join(str(r.index) for r in short)}. '
                     'De hoppas över när inget val anges.')


@command('info', 'en loggs innehåll: tabeller, takt, hål, händelser', 'Överblick', runs='1')
def cmd_info(ctx):
    """Vad en logg innehåller: varje tabells rader, tidsspann, takt och hål, och hur många händelser av varje typ."""
    r = ctx.run
    o = ctx.out
    o.head(r.label)
    o.note(f'id {r.id} · fil {r.path.name} · variant {r.variant}')
    o.note(f'start {r.local_start:%Y-%m-%d %H:%M:%S} · längd {r.duration / 60:.1f} min · rådatans nollpunkt {r.raw_offset:+.1f} s')
    o.note(f'mål: {(r.dest or {}).get("name", "–")}')
    o.note(f'modell före: A {r.model.get("A"):.3f}, C {r.model.get("C"):.2e} ({r.model.get("source")})')
    rows = []
    for name in ('samples', 'gps', 'obd', 'obdx', 'motion', 'compass'):
        t = getattr(r, name)
        rs = sig.rate_stats(t.t) if len(t) else {'n': 0}
        rows.append({'tabell': name, 'rader': rs.get('n', 0), 'kolumner': len(t.columns),
                     't0': float(t.t.min()) if len(t) else np.nan, 't1': float(t.t.max()) if len(t) else np.nan,
                     'Hz': rs.get('hz', np.nan), 'dtP99': rs.get('dtP99', np.nan), 'dtMax': rs.get('dtMax', np.nan),
                     'hål': rs.get('holes', 0)})
    o.table(pd.DataFrame(rows), 'Tabeller')
    s = r.samples
    cov = pd.DataFrame({'kolumn': [c for c in s.columns if c != 'other'],
                        'täckning%': [float(s[c].notna().mean() * 100) for c in s.columns if c != 'other']})
    o.table(cov[cov['täckning%'] < 99.5], 'Kolumner i samples som inte är fyllda hela vägen')
    sl = r.slow
    if len(sl.columns) > 1:
        info = pd.DataFrame([{'värde': c, 'avläsningar': int(sl[c].notna().sum()),
                              'första': sl[c].dropna().iloc[0] if sl[c].notna().any() else np.nan,
                              'sista': sl[c].dropna().iloc[-1] if sl[c].notna().any() else np.nan}
                             for c in sl.columns if c != 't'])
        o.table(info, 'Övriga OBD-värden (tabellen slow)', max_rows=80)
    ev = r.events
    if len(ev):
        o.table(ev.type.value_counts().rename_axis('händelse').reset_index(name='antal'), 'Händelser')
    api = pd.Series([a.get('kind') for a in r.api]).value_counts()
    if len(api):
        o.note('\nAPI-svar i rådatan: ' + ', '.join(f'{k} ×{v}' for k, v in api.items()))


@command('columns', 'ordlista: alla kolumner, enheter och vad de betyder', 'Överblick', runs='*', args=[
    arg('--tabell', metavar='NAMN', help='bara en tabell: frame, obd, gps, motion, compass, slow, events'),
])
def cmd_columns(ctx):
    """Alla kolumner som går att använda i `plot`, `map`, `trend` m.fl.

    I `plot -y` skrivs kolumner i frame som de är (vKmh, pedal) och andra tabeller med prefix
    (obd.rpm, slow.oilC, motion.vert, gps.acc).
    """
    r = ctx.runs[0]
    only = ctx.args.tabell
    o = ctx.out
    if not only or only == 'frame':
        df = pd.DataFrame([{'kolumn': k, 'enhet': u, 'betydelse': d} for k, (u, d) in COLUMNS.items()])
        o.table(df, 'frame (en rad per sekund; skrivs utan prefix)', max_rows=200)
    raw_doc = {
        'obd': 'bilens värden ca 4 Hz: t, kmh, rpm, pedal, pedalRaw, maf, fuelLh, fuelCut, released, fuelLhCar, cruise',
        'gps': 'rå GPS: t, lat, lon, alt, acc (m), altAcc, speed (m/s), heading',
        'motion': 'ca 60 Hz: ax, ay, az (m/s², utan tyngdkraft), gx, gy, gz (med tyngdkraft), alpha, beta, gamma (gyro, °/s); '
                  'härledda: motion.vert (lodrät acceleration), motion.mag (storlek), motion.rot (rotationshastighet)',
        'compass': 'kompass: t, heading',
    }
    for name, doc in raw_doc.items():
        if not only or only == name:
            o.head(f'{name} (prefix {name}.)')
            o.note(doc)
    if not only or only == 'slow':
        names = sorted({c for run in ctx.runs for c in run.slow.columns if c != 't'})
        o.head('slow (övriga OBD-värden, prefix slow.)')
        o.note(', '.join(names) if names else '(inga)')
    if not only or only == 'events':
        rows = []
        for typ in sorted({t for run in ctx.runs for t in run.events.type.unique()} if ctx.runs else []):
            fields = sorted({c for run in ctx.runs for c in run.ev(typ).columns if c not in ('t', 'type')})
            rows.append({'händelse': typ, 'fält': ', '.join(fields)})
        o.table(pd.DataFrame(rows), 'events (händelsetyper och deras fält)', max_rows=100)
    if not only:
        df = metrics.table([r], full=True)
        o.head('Nyckeltal per körning (för `list --kol` och `trend -y`)')
        o.note(', '.join(c for c in df.columns if not c.startswith('fel:')))


@command('events', 'händelser: antal per typ, eller en typ som tabell', 'Överblick', runs='*', args=[
    arg('--typ', metavar='TYP', help='en eller flera typer, t.ex. coast eller release,follow'),
    arg('--where', metavar='UTTRYCK', help='filter i pandas-syntax, t.ex. "accepted == False"'),
])
def cmd_events(ctx):
    """Händelserna i loggarna. Utan --typ: antal per typ och körning. Med --typ: varje händelse som en rad."""
    if not ctx.args.typ:
        counts = {r.index: r.events.type.value_counts() for r in ctx.runs}
        df = pd.DataFrame(counts).fillna(0).astype(int)
        df.insert(0, 'händelse', df.index)
        df.columns = [str(c) for c in df.columns]
        ctx.out.table(df.reset_index(drop=True), 'Antal händelser per körning (kolumn = körningens nummer)', max_rows=100)
        return
    types = ctx.args.typ.split(',')
    parts = []
    for r in ctx.runs:
        e = r.events[r.events.type.isin(types)].dropna(axis=1, how='all').copy()
        if e.empty:
            continue
        e.insert(0, 'nr', r.index)
        e.insert(2, 'klocka', [c.strftime('%H:%M:%S') for c in r.clock(e.t.values)])
        parts.append(e)
    if not parts:
        ctx.out.note('Inga sådana händelser.')
        return
    df = pd.concat(parts, ignore_index=True)
    if len(types) == 1:
        df = df.drop(columns=['type'])
    if ctx.args.where:
        df = df.query(ctx.args.where)
    ctx.out.table(df, f'{len(df)} händelser ({", ".join(types)})')


@command('trend', 'nyckeltal över körningarna i tidsordning (t.ex. lärkurva)', 'Överblick', runs='*', args=[
    arg('-y', required=True, metavar='A,B', help='nyckeltal, ett per ruta (se `columns` eller `list --allt`)'),
])
def cmd_trend(ctx):
    """Ritar valfria nyckeltal körning för körning, i tidsordning. Ett nyckeltal per ruta."""
    df = metrics.table(ctx.runs, full=True)
    ys = ctx.args.y.split(',')
    missing = [y for y in ys if y not in df]
    if missing:
        raise SystemExit(f'Okända nyckeltal: {", ".join(missing)}.\nFinns: {", ".join(c for c in df.columns if not c.startswith("fel:"))}')
    ctx.out.table(df[['nr', 'start', 'mål'] + ys], 'Nyckeltal per körning')
    fig, axes = style.panels(len(ys), height=1.9)
    x = np.arange(len(df))
    for ax, y in zip(axes, ys):
        v = pd.to_numeric(df[y], errors='coerce')
        ax.plot(x, v, color=style.BLUE, marker='o', markersize=5, markeredgecolor=style.SURFACE, markeredgewidth=1.2)
        ax.set_title(y)
        if v.notna().sum() >= 2:
            style.refline(ax, y=float(v.median()), label=f'median {float(v.median()):.3g}')
    axes[-1].set_xticks(x)
    axes[-1].set_xticklabels([f'{n}\n{s}' for n, s in zip(df.nr, df.start)], fontsize=8)
    style.title(fig, 'Nyckeltal över körningarna', 'körningarna i tidsordning')
    ctx.out.fig(fig)


@command('relate', 'vad hänger ihop med ett nyckeltal? rangkorrelation mot alla andra nyckeltal', 'Överblick', runs='*', args=[
    arg('-y', required=True, metavar='NYCKELTAL', help='nyckeltalet att förklara, t.ex. l100'),
    arg('--topp', type=int, default=15, metavar='N', help='så många samband visas (standard 15)'),
    arg('--minst', type=int, default=5, metavar='N', help='minst så många körningar med båda värdena (standard 5)'),
])
def cmd_relate(ctx):
    """Jämför ett nyckeltal med alla andra, körning för körning, och rangordnar sambanden.

    rho = Spearmans rangkorrelation (−1 till +1): tål enstaka extrema körningar och kräver inget rakt samband.
    Med få körningar blir höga värden vanliga av en slump: slumpAndelPct visar hur ofta en omkastad
    ordning ger ett minst lika starkt samband. Läs listan som uppslag att titta närmare på, inte som resultat.
    Diagrammet visar de sex starkaste sambanden; siffran vid punkten är körningens nummer.
    """
    df = metrics.table(ctx.runs, full=True)
    y = ctx.args.y
    if y not in df:
        raise SystemExit(f'Okänt nyckeltal: {y}.\nFinns: {", ".join(c for c in df.columns if not c.startswith("fel:"))}')
    target = pd.to_numeric(df[y], errors='coerce')
    rng = np.random.default_rng(0)
    rows = []
    for c in df.columns:
        if c in (y, 'nr') or c.startswith('fel:'):
            continue
        x = pd.to_numeric(df[c], errors='coerce')
        ok = x.notna() & target.notna()
        if ok.sum() < ctx.args.minst or x[ok].nunique() < 3 or target[ok].nunique() < 3:
            continue
        rx, ry = x[ok].rank().values, target[ok].rank().values
        rho = float(np.corrcoef(rx, ry)[0, 1])
        perm = np.array([abs(np.corrcoef(rng.permutation(rx), ry)[0, 1]) for _ in range(400)])
        rows.append({'nyckeltal': c, 'rho': rho, 'körningar': int(ok.sum()), 'slumpAndelPct': float((perm >= abs(rho) - 1e-12).mean() * 100)})
    if not rows:
        ctx.out.note('För få körningar med värden för att jämföra.')
        return
    res = pd.DataFrame(rows)
    res = res.reindex(res.rho.abs().sort_values(ascending=False).index).reset_index(drop=True)
    ctx.out.table(res.head(ctx.args.topp), f'Starkaste sambanden med {y} ({len(res)} nyckeltal jämförda)')
    ctx.out.note(f'Med {len(res)} jämförelser väntas ungefär {len(res) * 0.05:.0f} hamna under 5 % av ren slump.')
    top = res.head(6)
    fig, axes = style.grid(len(top), cols=3, cell_h=2.9)
    for ax, t in zip(axes, top.itertuples()):
        x = pd.to_numeric(df[t.nyckeltal], errors='coerce')
        ax.plot(x, target, 'o', markersize=6, color=style.BLUE, markeredgecolor=style.SURFACE, markeredgewidth=1, linestyle='none')
        for xi, yi, nr in zip(x, target, df.nr):
            if np.isfinite(xi) and np.isfinite(yi):
                ax.annotate(str(nr), (xi, yi), xytext=(4, 4), textcoords='offset points', fontsize=7.5, color=style.INK2)
        ax.set_xlabel(t.nyckeltal)
        ax.set_ylabel(y)
        ax.set_title(f'rho {t.rho:+.2f}')
    style.title(fig, f'Vad hänger ihop med {y}?', f'{len(df)} körningar · siffran = körningens nummer · få körningar: uppslag, inte resultat')
    ctx.out.fig(fig, y)


@command('ideas', 'idékatalogen: vad som går att undersöka och med vilket kommando', 'Överblick', runs='', logs=False, args=[
    arg('ord', nargs='*', help='visa bara avsnitt som innehåller orden'),
])
def cmd_ideas(ctx):
    """Skriver ut IDEER.md: alla uppslag, vilket kommando som tar upp dem och vad som återstår."""
    text = (load.HERE.parent / 'IDEER.md').read_text(encoding='utf-8')
    words = [w.lower() for w in ctx.args.ord]
    if not words:
        print(text)
        return
    blocks = text.split('\n## ')
    hits = 0
    for b in blocks[1:]:
        b = b.split('\n# ')[0].split('\n---')[0]            # nästa områdes rubrik hör inte till avsnittet
        if all(w in b.lower() for w in words):
            print('## ' + b.rstrip() + '\n')
            hits += 1
    if not hits:
        print(f'Inget avsnitt innehåller {" och ".join(words)}. Kör `ideas` utan ord för hela katalogen.')
