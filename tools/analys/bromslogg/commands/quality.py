"""Telefonen och mätningen: quality (takt, hål, GPS, kartdata), lag (klockor och fart), phone (hur telefonen sitter)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import metrics, sig, style
from ..cli import command
from ..frame import speed_scale
from ..geo import angle_diff


# ---- quality -------------------------------------------------------------

def osm_problems(run) -> list[str]:
    out = []
    seen = set()
    for e in run.events_raw:
        osm = (e.get('route') or {}).get('osm') if isinstance(e.get('route'), dict) else None
        for src in (osm, e if e.get('type') == 'network' else None):
            if src and (src.get('failed') or src.get('error')):
                msg = f'{src.get("failed", 0)} misslyckade hämtningar: {str(src.get("error"))[:60]}'
                if msg not in seen:
                    seen.add(msg)
                    out.append(f't={e.get("t")}: {msg}')
        if e.get('type') == 'rerouteFailed':
            out.append(f't={e.get("t")}: ny rutt misslyckades ({e.get("error")})')
        if e.get('type') == 'obd' and e.get('state') == 'lost':
            out.append(f't={e.get("t")}: OBD tappad ({e.get("error")})')
        if e.get('type') == 'sensorMismatch':
            out.append(f't={e.get("t")}: accelerometer och gyro stämmer inte (kvot {e.get("accOverGyro")})')
    for w in run.route.get('warnings') or []:
        out.append(f'ruttvarning: {str(w)[:80]}')
    return out


def quality_row(run) -> dict:
    f = run.frame
    g = run.gps
    row = {'nr': run.index, 'start': run.label.split(' · ')[-1]}
    if not g.empty:
        rs = sig.rate_stats(g.t)
        row.update({'gpsHz': rs['hz'], 'gpsHål': rs['holes'], 'gpsLängstaHålS': rs['dtMax'],
                    'accMedianM': float(g.acc.median()), 'accP90M': float(g.acc.quantile(0.9)),
                    'acc>15m%': float((g.acc > 15).mean() * 100)})
    for name in ('obd', 'motion', 'compass'):
        t = getattr(run, name)
        if not t.empty:
            rs = sig.rate_stats(t.t)
            row.update({f'{name}Hz': rs['hz'], f'{name}Hål': rs['holes'], f'{name}LängstaHålS': rs['dtMax']})
    ev = run.events
    p = ev[ev.type == 'pause'] if len(ev) else ev
    row['pauserGps'] = int((p.reason == 'gps').sum()) if len(p) and 'reason' in p else 0
    row['pauserUrRutt'] = int((p.reason == 'offroute').sum()) if len(p) and 'reason' in p else 0
    row['pausadS'] = float(f.dt[f['mode'] == 'paused'].sum())
    row['omräkningar'] = int((ev.type == 'reroute').sum()) if len(ev) else 0
    row['gränsTäckning%'] = (run.route.get('limitCoverage') or np.nan) * 100
    row['fartSkala'] = speed_scale(run)
    el = run.stats.get('elevation') or {}
    row['höjdkartaOffsetM'] = el.get('demOffsetM')
    row['gpsLutningRms%'] = (el.get('gpsGradeRms') or np.nan) * 100
    row['problem'] = len(osm_problems(run))
    return row


@command('quality', 'mätningens kvalitet: takt, hål, GPS-noggrannhet, pauser, kartdata', 'Telefonen och mätningen', runs='*')
def cmd_quality(ctx):
    """En rad per körning med hur bra varje källa var, och en lista över fel som appen själv loggade.

    fartSkala = GPS-fart / bilens fart vid jämn fart. höjdkartaOffsetM = skillnaden mellan höjdkartan och GPS-höjden.
    Med en enda körning ritas också noggrannhet, takt och läge över tid.
    """
    df = pd.DataFrame([quality_row(r) for r in ctx.runs])
    first = [c for c in ['nr', 'start', 'gpsHz', 'gpsHål', 'gpsLängstaHålS', 'accMedianM', 'accP90M', 'acc>15m%', 'pauserGps', 'pauserUrRutt',
                         'pausadS', 'omräkningar', 'gränsTäckning%', 'problem'] if c in df]
    ctx.out.table(df[first], 'GPS, pauser och rutt')
    second = [c for c in ['nr', 'obdHz', 'obdHål', 'obdLängstaHålS', 'motionHz', 'motionHål', 'motionLängstaHålS', 'compassHz', 'compassHål',
                          'fartSkala', 'höjdkartaOffsetM', 'gpsLutningRms%'] if c in df]
    ctx.out.table(df[second], 'OBD, rörelsesensorer och höjd')
    probs = [{'nr': r.index, 'problem': p} for r in ctx.runs for p in osm_problems(r)]
    if probs:
        ctx.out.table(pd.DataFrame(probs), 'Fel som appen loggade', max_rows=60)
    if len(ctx.runs) == 1:
        r = ctx.run
        f = r.frame
        fig, axes = style.panels(4, height=1.6)
        g = r.gps if not r.gps.empty else f
        axes[0].plot(*style.broken(g.t, g.acc, 10), color=style.BLUE)
        style.refline(axes[0], y=15, label='15 m: sämre avbryter rullinlärningen')
        axes[0].set_title('GPS-noggrannhet (m)')
        for k, name in enumerate(('gps', 'obd', 'motion')):
            t = getattr(r, name)
            if len(t) > 20:
                sec = np.floor(t.t.values / 10) * 10
                cnt = pd.Series(sec).value_counts().sort_index() / 10
                axes[1].plot(*style.broken(cnt.index, cnt.values / cnt.median(), 25), color=style.SERIES[k], label=f'{name} (median {cnt.median():.1f} Hz)')
        axes[1].set_title('samplingstakt per 10 s, delad med sin median (1 = som vanligt)')
        style.legend(axes[1], ncol=3)
        axes[2].plot(*style.broken(f.t, f.vKmh, 10), color=style.BLUE, label='GPS')
        if f.obdKmh.notna().any():
            axes[2].plot(*style.broken(f.t, f.obdKmh, 10), color=style.ORANGE, label='bilen')
        axes[2].set_title('fart (km/h)')
        style.legend(axes[2], ncol=2)
        modes = ['free', 'approach', 'coasting', 'paused', 'arrived']
        for row, m in enumerate(modes):
            mm = (f['mode'] == m).values
            axes[3].bar(f.t.values[mm], 0.7, width=np.minimum(f.dt.values[mm], 3.0), bottom=row - 0.35, align='edge',
                        color=style.ORANGE if m == 'paused' else style.BLUE, linewidth=0)
        axes[3].set_yticks(range(len(modes)))
        axes[3].set_yticklabels(modes)
        axes[3].set_ylim(len(modes) - 0.5, -0.5)
        axes[3].grid(axis='y', visible=False)
        axes[3].set_title('appens läge')
        axes[3].set_xlabel('tid (s)')
        style.title(fig, f'Mätningens kvalitet: {r.label}')
        ctx.out.fig(fig)


# ---- lag -----------------------------------------------------------------

def lag_row(run) -> dict:
    """Tidsförskjutningar mellan källorna. Positivt = den andra källan kommer efter den första."""
    row = {'nr': run.index, 'start': run.label.split(' · ')[-1], 'fartSkala': speed_scale(run)}
    g, o = run.gps, run.obd
    if len(g) > 100 and len(o) > 100 and g.speed.notna().sum() > 100:
        k = row['fartSkala']
        gv = g.speed.values * 3.6
        ov = o.kmh.values * k
        lag, cc = sig.xcorr_lag(g.t.values, gv, o.t.values, ov)
        row.update({'obdEfterGpsS': lag, 'korr': cc})
        half = (g.t.max() + g.t.min()) / 2
        l1, _ = sig.xcorr_lag(g.t.values[g.t <= half], gv[g.t <= half], o.t.values[o.t <= half], ov[o.t <= half])
        l2, _ = sig.xcorr_lag(g.t.values[g.t > half], gv[g.t > half], o.t.values[o.t > half], ov[o.t > half])
        row.update({'förstaHalvanS': l1, 'andraHalvanS': l2, 'driftS': (l2 - l1) if np.isfinite(l1) and np.isfinite(l2) else np.nan})
        # skillnad i nivå när farten är jämn
        ou = np.interp(g.t.values, o.t.values, np.nan_to_num(o.kmh.values))
        steady = (np.abs(np.gradient(gv)) < 0.3) & (gv > 30) & (g.acc.values <= 15)
        if steady.sum() > 30:
            row['gpsMinusBilKmh'] = float(np.median(gv[steady] - ou[steady]))
    c = run.compass
    if len(c) > 100 and len(g) > 100:
        ok = (g.speed > 8) & g.heading.notna()
        if ok.sum() > 30:
            ch = np.interp(g.t[ok].values, c.t.values, np.unwrap(np.radians(c.heading.values)))
            d = (np.degrees(ch) - g.heading[ok].values + 180) % 360 - 180
            row['kompassMinusKursGrader'] = float(np.median(d))
            row['kompassSpridning'] = sig.mad(d)
    return row


def latency_row(run) -> dict:
    """Varje kanals fördröjning mot accelerometern (s, positivt = senare), mätt på samma händelser.

    Accelerometern är referens: den är snabbast (hårdvara, stämplas när webbläsaren lämnar värdet).
    Längsled: accelerometerns kraft framåt mot ändringen i OBD-farten, GPS-dopplerfarten och farten ur
    GPS-positionerna. Sidled: gyrot mot GPS-kursen och mot riktningen mellan GPS-positionerna (gyrot
    kommer i samma telefonhändelse som accelerometern). OBD-farten mäts också per slingvarv: farten är
    andra frågan i varvet. I äldre loggar stämplades varvet när alla frågor var besvarade, så långa varv gav
    äldre fart; nyare stämplas direkt efter pedal, fart och varvtal.
    """
    from . import grip
    from ..geo import to_xy
    FS = grip.FS
    row = {'nr': run.index}
    m, g, o = run.motion, run.gps, run.obd
    # Nyare loggar: när varje GPS-position kom fram till appen (rx), på samma tidsaxel som t
    if 'rx' in g and g.rx.notna().sum() >= 10:
        row['gpsAnkomstS'] = float(np.nanmedian(g.rx - g.t_raw))
    if m.empty or g.empty or o.empty or 'gx' not in m or 'speed' not in g or 'kmh' not in o:
        return row
    t0 = max(0.0, m.t.min(), g.t.min(), o.t.min())
    t1 = min(m.t.max(), g.t.max(), o.t.max())
    if t1 - t0 < 120:
        return row
    tu = np.arange(t0, t1, 1 / FS)
    mean = grip._mean
    vg = grip._on(g.t, g.speed, tu, 2.5)
    moving = vg > 3
    gg = g[np.isfinite(g.heading) & (g.speed > 4)] if 'heading' in g else g.iloc[:0]
    chi = grip._on(gg.t, np.unwrap(np.radians(gg.heading.values)), tu, 2.5) if len(gg) > 10 else np.full(len(tu), np.nan)
    course = np.degrees(np.gradient(mean(chi, 1.0), 1 / FS))
    mo = grip.motion_axes(run, tu, course)
    if mo is None:
        return row
    Shs = np.column_stack([mean(mo['Sh'][:, i], 1.0) for i in range(3)])
    d_g = np.gradient(mean(vg, 1.0), 1 / FS)
    # Framåtaxeln: den riktning i horisontalplanet som bäst följer GPS-fartens ändring (riktningen
    # påverkas knappt av fördröjningen, så den letas på ett grovt nät)
    ok0 = np.isfinite(Shs).all(1) & moving
    best = None
    for lag in np.arange(-1.5, 0.01, 0.25):
        dd = grip._shift(d_g, lag)
        ok = ok0 & np.isfinite(dd)
        if ok.sum() < 300:
            continue
        f, *_ = np.linalg.lstsq(Shs[ok], dd[ok], rcond=None)
        c = np.corrcoef(Shs[ok] @ f, dd[ok])[0, 1]
        if best is None or c > best[0]:
            best = (c, f)
    if best is None:
        return row
    alon = np.where(moving, Shs @ best[1], np.nan)

    def lag_of(x, ref=alon):
        return sig.lag_on_grid(ref, np.where(moving, x, np.nan), FS)

    k = o.kmh.values / 3.6 * speed_scale(run)
    ot = o.t.values
    dt = np.r_[np.nan, np.diff(ot)]
    cycles = {'obdFartS': np.isfinite(dt), 'obdKortVarvS': (dt > 0.14) & (dt < 0.22), 'obdLångtVarvS': (dt >= 0.29) & (dt < 0.40)}
    for name, sel in cycles.items():
        if sel.sum() < 200:
            continue
        v = grip._on(ot[sel], k[sel], tu, 2.0)
        lag, c = lag_of(np.gradient(mean(v, 1.0), 1 / FS))
        row[name] = lag
        if name == 'obdFartS':
            row['obdKorr'] = c
    ok = (dt > 0.05) & (dt < 1.0)
    row['obdVarvS'] = float(np.median(dt[ok])) if ok.any() else np.nan
    row['gpsFartS'], row['gpsFartKorr'] = lag_of(d_g)
    x, y = to_xy(g.lat.values, g.lon.values)
    gt = g.t.values
    gdt = np.diff(gt)
    mid = (gt[1:] + gt[:-1]) / 2
    step = np.hypot(np.diff(x), np.diff(y))
    okp = (gdt > 0.5) & (gdt < 1.6)
    if okp.sum() > 100:
        vpos = grip._on(mid[okp], step[okp] / gdt[okp], tu, 2.5)
        row['gpsPositionS'], _ = lag_of(np.gradient(mean(vpos, 1.0), 1 / FS))
    yaw = np.where(moving, mean(mo['yaw'], 1.0), np.nan)
    row['gpsKursS'], row['gpsKursKorr'] = lag_of(course, yaw)
    okb = okp & (step / np.where(gdt > 0, gdt, np.nan) > 4)
    if okb.sum() > 100:
        brg = np.unwrap(np.arctan2(np.diff(x)[okb], np.diff(y)[okb]))
        cpos = np.degrees(np.gradient(mean(grip._on(mid[okb], brg, tu, 2.5), 1.0), 1 / FS))
        row['gpsPosKursS'], _ = lag_of(cpos, yaw)
    return row


LATENCY_COLS = ['nr', 'obdFartS', 'obdKortVarvS', 'obdLångtVarvS', 'obdVarvS', 'gpsFartS', 'gpsPositionS', 'gpsKursS',
                'gpsPosKursS', 'gpsAnkomstS', 'obdKorr', 'gpsFartKorr', 'gpsKursKorr']


@command('lag', 'klockor och fart: hur mycket OBD, GPS och kompass skiljer sig, och varje kanals fördröjning', 'Telefonen och mätningen', runs='*')
def cmd_lag(ctx):
    """GPS-farten mot bilens fart: skalfaktor, nivåskillnad och tidsförskjutning (korskorrelation av fartändringarna).

    obdEfterGpsS är på rådatans tidsaxlar: GPS stämplas med positionens tid, OBD med telefonens klocka när svaret
    kom. Positivt betyder att bilens fart syns senare än GPS-farten. driftS = skillnaden mellan körningens två halvor.
    kompassMinusKurs = hur telefonen är vriden mot färdriktningen (plus missvisning).
    """
    df = pd.DataFrame([lag_row(r) for r in ctx.runs])
    ctx.out.table(df, 'Tidsförskjutning och skala')
    if 'obdEfterGpsS' in df and df.obdEfterGpsS.notna().any():
        ctx.out.note(f'\nMedian: bilens fart kommer {df.obdEfterGpsS.median():+.2f} s efter GPS-farten; GPS/bil = {df.fartSkala.median():.3f}.')
    lat = pd.DataFrame([latency_row(r) for r in ctx.runs])
    lat = lat[[c for c in LATENCY_COLS if c in lat]]
    if lat.shape[1] > 1:
        ctx.out.table(lat, 'Fördröjning mot accelerometern (s, positivt = senare)')
        med = lat.drop(columns='nr').median()
        ctx.out.note(
            'obdFart = bilens fart, obdKortVarv/obdLångtVarv = samma i varv med 3 respektive 5 frågor (farten väntar\n'
            'längre på stämpeln i långa varv), obdVarv = slingans tid per varv. gpsFart = dopplerfarten, gpsPosition =\n'
            'farten ur positionerna, gpsKurs och gpsPosKurs = kursen mot gyrot. GPS mäts mot positionens egen tidsstämpel;\n'
            'gpsAnkomst = hur långt efter den stämpeln positionen nådde appen (bara i loggar som sparar det, rx).\n'
            'Hela GPS-fördröjningen i appen är gpsPosition + gpsAnkomst.')
        parts = [f'{n} {med[c]:+.2f} s' for c, n in (('obdFartS', 'OBD-fart'), ('gpsFartS', 'GPS-fart'), ('gpsPositionS', 'GPS-position'),
                                                        ('gpsKursS', 'GPS-kurs'), ('gpsAnkomstS', 'GPS-ankomst')) if c in med and np.isfinite(med[c])]
        if parts:
            ctx.out.note('Median: ' + ', '.join(parts) + '.')


# ---- phone ---------------------------------------------------------------

def phone_table(run, win: float = 5.0) -> pd.DataFrame:
    """Per fönster (win s): tyngdkraftens riktning i telefonens axlar, takt och rotation."""
    m = run.motion
    if len(m) < 300 or m.gx.isna().all():
        return pd.DataFrame()
    gx, gy, gz = sig.gravity(m)
    b = np.floor(m.t.values / win).astype(int)
    d = pd.DataFrame({'b': b, 'gx': gx, 'gy': gy, 'gz': gz,
                      'rot': np.sqrt(m.alpha ** 2 + m.beta ** 2 + m.gamma ** 2).values,
                      'lin': np.sqrt(m.ax ** 2 + m.ay ** 2 + m.az ** 2).values})
    g = d.groupby('b').agg(gx=('gx', 'median'), gy=('gy', 'median'), gz=('gz', 'median'), rot=('rot', 'median'),
                           rotMax=('rot', 'max'), lin=('lin', 'median'), n=('gx', 'size')).reset_index()
    g['t'] = g.b * win
    g['hz'] = g.n / win
    norm = np.sqrt(g.gx ** 2 + g.gy ** 2 + g.gz ** 2).replace(0, np.nan)
    u = np.column_stack([g.gx / norm, g.gy / norm, g.gz / norm])
    # vinkel mellan fönstrets riktning och riktningen två fönster tidigare
    ang = np.full(len(g), np.nan)
    if len(g) > 2:
        dot = np.clip((u[2:] * u[:-2]).sum(axis=1), -1, 1)
        ang[2:] = np.degrees(np.arccos(dot))
    g['vridningGrader'] = ang
    g['lutningGrader'] = np.degrees(np.arccos(np.clip(u[:, 2], -1, 1)))       # 0 = ligger plant med skärmen upp
    return g


def phone_moves(run, min_deg: float = 10.0) -> pd.DataFrame:
    """Tillfällen då telefonen fick ett nytt läge som bestod.

    Tyngdkraftens riktning 20 s före jämförs med 20 s efter (med 5 s emellan). Kurvor och gupp stör
    riktningen en kort stund men den kommer tillbaka; en flyttad telefon stannar i sitt nya läge.
    """
    g = phone_table(run)
    if len(g) < 12:
        return pd.DataFrame()
    norm = np.sqrt(g.gx ** 2 + g.gy ** 2 + g.gz ** 2).replace(0, np.nan)
    u = pd.DataFrame({'x': g.gx / norm, 'y': g.gy / norm, 'z': g.gz / norm})
    before = u.rolling(4, min_periods=3).median().shift(2)            # fönstren i-5 … i-2
    after = u[::-1].rolling(4, min_periods=3).median()[::-1].shift(-2)  # fönstren i+2 … i+5
    nb = np.sqrt((before ** 2).sum(axis=1)).replace(0, np.nan)
    na = np.sqrt((after ** 2).sum(axis=1)).replace(0, np.nan)
    dot = ((before * after).sum(axis=1, min_count=3) / (nb * na)).clip(-1, 1)
    ang = np.degrees(np.arccos(dot)).values
    # hål i rådatan (appen i bakgrunden) räknas inte som en flytt i sig, men läget kan vara nytt efteråt
    rows, last = [], -99.0
    order = np.argsort(-np.nan_to_num(ang))
    picked = []
    for i in order:
        if not np.isfinite(ang[i]) or ang[i] < min_deg:
            break
        if all(abs(g.t.values[i] - g.t.values[j]) > 30 for j in picked):
            picked.append(i)
    for i in sorted(picked):
        t = float(g.t.values[i])
        rows.append({'nr': run.index, 't': t, 'klocka': run.clock(t).strftime('%H:%M:%S'), 'vridningGrader': float(ang[i]),
                     'fartKmh': float(np.interp(t, run.frame.t, run.frame.vKmh))})
    return pd.DataFrame(rows)


@command('phone', 'telefonen: hur den sitter, när den flyttas, när sensorerna tappar takt', 'Telefonen och mätningen', runs='*')
def cmd_phone(ctx):
    """Telefonens läge ur tyngdkraftens riktning (acceleration med minus utan tyngdkraft).

    flyttad = riktningen ändrades minst 10° och det nya läget bestod i minst 20 s (telefonen togs ur
    hållaren, vreds eller föll). låg takt = sensorerna gav under 45 Hz (strömsparläge, skärmen släckt, värme).
    """
    rows, moves = [], []
    for r in ctx.runs:
        g = phone_table(r)
        if g.empty:
            continue
        mv = phone_moves(r)
        moves.append(mv)
        views = r.ev('view')
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'lutningMedian': float(g.lutningGrader.median()),
                     'flyttad': len(mv), 'flyttadIFart': int((mv.fartKmh > 10).sum()) if len(mv) else 0,
                     'taktMedianHz': float(g.hz.median()), 'lågTaktS': float((g.hz < 45).sum() * 5),
                     'vilobrusMs2': float(g.lin.median()), 'vybyten': len(views)})
    if not rows:
        ctx.out.note('Ingen rörelsedata i valda körningar.')
        return
    ctx.out.table(pd.DataFrame(rows), 'Telefonen per körning (lutning: 0° = plant med skärmen upp, 90° = står upp)')
    mv = pd.concat([m for m in moves if len(m)], ignore_index=True) if any(len(m) for m in moves) else pd.DataFrame()
    if len(mv):
        ctx.out.table(mv, 'När telefonen fick ett nytt läge')
    if len(ctx.runs) == 1:
        r = ctx.run
        g = phone_table(r)
        fig, axes = style.panels(3, height=1.8)
        for k, c in enumerate(('gx', 'gy', 'gz')):
            axes[0].plot(*style.broken(g.t, g[c], 15), color=style.SERIES[k], label=c[1])
        axes[0].set_title('tyngdkraften i telefonens axlar (m/s²): en stabil hållare ger raka linjer')
        style.legend(axes[0], ncol=3)
        axes[1].plot(*style.broken(g.t, g.hz, 15), color=style.BLUE)
        style.refline(axes[1], y=45, label='45 Hz')
        axes[1].set_title('rörelsesensorernas takt (Hz)')
        axes[2].plot(*style.broken(g.t, g.rotMax, 15), color=style.BLUE)
        axes[2].set_title('största rotationshastighet per 5 s (°/s)')
        axes[2].set_xlabel('tid (s)')
        style.title(fig, f'Telefonen: {r.label}')
        ctx.out.fig(fig)


@metrics.provider
def quality_metrics(run) -> dict:
    out = {}
    mv = phone_moves(run)
    g = phone_table(run)
    if not g.empty:
        out.update({'telefonFlyttad': len(mv), 'lågTaktS': float((g.hz < 45).sum() * 5)})
    lr = lag_row(run)
    out['obdEfterGpsS'] = lr.get('obdEfterGpsS', np.nan)
    return out
