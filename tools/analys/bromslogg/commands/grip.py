"""Väggrepp: skid (hjulspinn, låsning och sladd i sidled).

Bilen har ingen givare för sladd, men tre signaler i loggen säger något om greppet:

- Hjulfarten (OBD, drivhjulen) mot bilens verkliga fart (GPS-dopplern). Spinner hjulen
  under gas ligger hjulfarten över; låser de under inbromsning ligger den under.
- Gyrot kring lodlinjen (hur fort bilen vrider sig) mot GPS-kursen (hur fort färdriktningen
  vrider sig). Skillnaden, summerad över tiden, är sladdvinkeln: hur snett bilen står mot
  färdriktningen. Den är osäkrare, eftersom GPS-kursen släpar och brusar.
- Telefonens vridning kring de andra axlarna avslöjar när telefonen hanteras; då är gyrot
  inte bilens.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .. import derive, frame as fr, style
from ..cli import arg, command
from .quality import phone_moves

FS = 20.0                 # Hz, gemensamt tidsnät
WHEEL_MIN_KMH = 10.0      # under detta släpar bilens hastighetsgivare (står still men visar fart)
SIDE_MIN_KMH = 25.0       # under detta är GPS-kursen för osäker för sladdvinkeln
SHAKE_MAX = 15.0          # grader/s kring telefonens andra axlar: mer = telefonen hanteras
GPS_ACC_MAX = 15.0        # m


def _on(ts, x, tu, gap: float):
    """x(ts) interpolerat till tu; NaN över hål längre än gap s."""
    ts, x = np.asarray(ts, float), np.asarray(x, float)
    ok = np.isfinite(ts) & np.isfinite(x)
    ts, x = ts[ok], x[ok]
    if len(ts) < 2:
        return np.full(len(tu), np.nan)
    o = np.argsort(ts, kind='stable')
    ts, x = ts[o], x[o]
    y = np.interp(tu, ts, x, left=np.nan, right=np.nan)
    i = np.clip(np.searchsorted(ts, tu), 1, len(ts) - 1)
    y[(ts[i] - ts[i - 1]) > gap] = np.nan
    return y


def _mean(x, s: float):
    n = max(1, int(round(s * FS)))
    return pd.Series(x).rolling(n, center=True, min_periods=max(1, n // 2)).mean().values


def _median(x, s: float):
    n = max(1, int(round(s * FS)))
    return pd.Series(x).rolling(n, center=True, min_periods=max(1, n // 3)).median().values


def _shift(x, s: float):
    """x flyttad s sekunder senare (NaN i kanten)."""
    k = int(round(s * FS))
    y = np.full(len(x), np.nan)
    if k > 0:
        y[k:] = x[:-k]
    elif k < 0:
        y[:k] = x[-k:]
    else:
        y[:] = x
    return y


def _corr(a, b) -> float:
    ok = np.isfinite(a) & np.isfinite(b)
    if ok.sum() < 50 or np.std(a[ok]) == 0 or np.std(b[ok]) == 0:
        return np.nan
    return float(np.corrcoef(a[ok], b[ok])[0, 1])


def _best_lag(ref, x, lags) -> float:
    """Förskjutningen av x (s) som bäst följer ref."""
    cs = [_corr(ref, _shift(x, lag)) for lag in lags]
    if not np.isfinite(cs).any():
        return 0.0
    return float(lags[int(np.nanargmax(cs))])


MOTION = ['gx', 'gy', 'gz', 'alpha', 'beta', 'gamma']


def motion_axes(run, tu, course):
    """Telefonens rörelsedata i bilens axlar, på tidsnätet tu.

    Ger None om det saknas gyro eller om gyrot inte följer GPS-kursen (course, grader/s), annars
    {U: rådatan per kolumn, u: lodlinjen (enhetsvektor i telefonens axlar), Sh: kraften i
    horisontalplanet (m/s², utan tyngdkraft), yaw: vridningen kring lodlinjen (grader/s, samma
    tecken som GPS-kursen), corr: hur väl den följer GPS-kursen, axes: vald axelordning}.

    Lodlinjen tas ur accelerationen med tyngdkraft, medianen över 30 s: webbläsarens värden utan
    tyngdkraft filtreras och följer inte långvarig acceleration. Webbläsare anger gyrots axlar i
    olika ordning; den ordning som bäst följer GPS-kursen väljs.
    """
    m = run.motion
    if m.empty or any(c not in m for c in MOTION) or m.gx.isna().all() or not np.isfinite(course).any():
        return None
    U = {c: _on(m.t, m[c], tu, 0.3) for c in MOTION}
    Gi = np.column_stack([U['gx'], U['gy'], U['gz']])
    Gl = np.column_stack([_median(Gi[:, i], 30) for i in range(3)])
    u = Gl / np.linalg.norm(Gl, axis=1, keepdims=True)
    S = Gi - Gl
    Sh = S - (S * u).sum(1, keepdims=True) * u
    lags = np.arange(-1.0, 1.01, 0.25)
    best = None
    for name, (a, b, c) in (('standard', ('beta', 'gamma', 'alpha')), ('xyz', ('alpha', 'beta', 'gamma'))):
        w = U[a] * u[:, 0] + U[b] * u[:, 1] + U[c] * u[:, 2]          # grader/s kring lodlinjen
        ws = _mean(w, 1.0)
        lag = _best_lag(np.abs(course), np.abs(ws), lags)
        cc = _corr(course, _shift(ws, lag))
        if np.isfinite(cc) and (best is None or abs(cc) > abs(best[0])):
            best = (cc, w, name)
    if best is None or abs(best[0]) < 0.5:
        return None
    cc, w, name = best
    return {'U': U, 'u': u, 'Sh': Sh, 'yaw': w * np.sign(cc), 'corr': abs(cc), 'axes': name}


def grip_signals(run) -> pd.DataFrame:
    """Hjulfart, bilens fart, gas, vridning och sladdvinkel på ett jämnt tidsnät (20 Hz).

    Kolumner: t, vCar och vWheel (m/s), slip = vWheel − vCar (m/s), pedal (%), cruise, rpm,
    yaw (grader/s, samma tecken som GPS-kursen), heading (färdriktning, grader medurs från norr),
    course (grader/s), beta (grader, sladdvinkel, + = bilen vriden medurs mot färdriktningen),
    shake (grader/s kring telefonens andra axlar), gpsAcc (m), lat, lon.
    """
    o, g = run.obd, run.gps
    if o.empty or g.empty or 'kmh' not in o or 'speed' not in g:
        return pd.DataFrame()
    t0 = max(0.0, float(o.t.min()), float(g.t.min()))
    t1 = min(float(o.t.max()), float(g.t.max()))
    if t1 - t0 < 30:
        return pd.DataFrame()
    tu = np.arange(t0, t1, 1 / FS)
    d = pd.DataFrame({'t': tu})
    d['vWheel'] = _on(o.t, o.kmh / 3.6 * fr.speed_scale(run), tu, 1.5)
    v_gps = _on(g.t, g.speed, tu, 2.5)
    # GPS-farten stämplas lite annorlunda än OBD: flytta den dit accelerationerna stämmer bäst
    lags = np.arange(-1.0, 1.01, 0.25)
    dw = np.gradient(_mean(d.vWheel.values, 1.0), 1 / FS)
    dg = np.gradient(_mean(v_gps, 1.0), 1 / FS)
    lag_v = _best_lag(dw, dg, lags)
    d['vCar'] = _shift(_mean(v_gps, 1.0), lag_v)
    d['slip'] = d.vWheel - d.vCar
    for c in ('pedal', 'cruise', 'rpm'):
        d[c] = _on(o.t, o[c], tu, 1.5) if c in o else np.nan
    d['gpsAcc'] = _shift(_on(g.t, g.acc, tu, 2.5), lag_v) if 'acc' in g else np.nan
    # GPS-farten är för låg medan positionen låser in sig: släpp de första 10 s efter start och efter hål
    gt = np.sort(g.t.dropna().values)
    starts = gt[np.r_[True, np.diff(gt) > 3.0]]
    settle = np.zeros(len(tu), dtype=bool)
    for s0 in starts:
        settle |= (tu >= s0 - 1) & (tu < s0 + 10)
    d['gpsSettling'] = _shift(settle.astype(float), lag_v) > 0
    d['lat'] = _on(g.t, g.lat, tu, 2.5)
    d['lon'] = _on(g.t, g.lon, tu, 2.5)

    # Färdriktningens vridning ur GPS-kursen
    gg = g[np.isfinite(g.heading) & (g.speed > 4)] if 'heading' in g else g.iloc[:0]
    chi = _on(gg.t, np.unwrap(np.radians(gg.heading.values)), tu, 2.5) if len(gg) > 10 else np.full(len(tu), np.nan)
    chi = _shift(chi, lag_v)
    d['heading'] = np.degrees(chi)                # färdriktning, grader medurs från norr (utan hopp vid 360)
    course = np.gradient(_mean(chi, 1.0), 1 / FS)
    d['course'] = np.degrees(course)
    d['yaw'] = np.nan
    d['beta'] = np.nan
    d['shake'] = np.nan

    mo = motion_axes(run, tu, d.course.values)
    if mo is None:
        return d
    U, w, cc = mo['U'], mo['yaw'], mo['corr']
    lag_w = _best_lag(np.abs(d.course.values), np.abs(_mean(w, 1.0)), lags)
    yaw = _shift(w, lag_w)
    d['yaw'] = yaw
    rot = np.sqrt(U['alpha'] ** 2 + U['beta'] ** 2 + U['gamma'] ** 2)
    other = np.sqrt(np.clip(rot ** 2 - w ** 2, 0, None))
    d['shake'] = pd.Series(_shift(other, lag_w)).rolling(int(2 * FS), center=True, min_periods=1).max().values

    # Sladdvinkel = bilens riktning (gyrot summerat) − färdriktningen (GPS-kursen).
    # GPS-kursen är utjämnad i telefonen: gyrots riktning får samma utjämning och fördröjning.
    psi = np.cumsum(np.radians(np.nan_to_num(yaw))) / FS
    best = None
    for tau in (0.25, 0.5, 0.75, 1.0):
        pf = pd.Series(psi).ewm(alpha=1 / (1 + tau * FS), adjust=False).mean().values
        for lag in np.arange(-1.0, 0.51, 0.25):
            e = _shift(pf, lag) - chi
            e = e - _median(e, 12)
            ok = np.isfinite(e) & (d.vCar.values > 7)
            if ok.sum() < 200:
                continue
            s = np.percentile(np.abs(e[ok]), 99)
            if best is None or s < best[0]:
                best = (s, e)
    if best is not None:
        beta = np.degrees(best[1])
        bad = ~(d.vCar.values * 3.6 >= SIDE_MIN_KMH) | (d.shake.values > SHAKE_MAX) | ~(d.gpsAcc.values <= GPS_ACC_MAX)
        bad |= ~np.isfinite(d.yaw.values)
        beta[bad] = np.nan
        mv = phone_moves(run)
        for tm in (mv.t if len(mv) else []):
            beta[np.abs(tu - tm) < 20] = np.nan
        d['beta'] = beta
    return d


def _episodes(mask, t, min_s: float, join: float = 0.5):
    idx = np.flatnonzero(mask)
    if not len(idx):
        return []
    eps, s, p = [], idx[0], idx[0]
    for i in idx[1:]:
        if t[i] - t[p] > join:
            eps.append((s, p))
            s = i
        p = i
    eps.append((s, p))
    return [(a, b) for a, b in eps if t[b] - t[a] + 1 / FS >= min_s]


def skid_events(run, d: pd.DataFrame | None = None, slip_min: float = 1.0, beta_min: float = 5.0) -> pd.DataFrame:
    """Hjulspinn, låsning och sladd i sidled i en körning, en rad per händelse.

    spinn:   hjulen minst slip_min m/s fortare än bilen, med gas (pedal eller farthållare).
    låsning: hjulen minst slip_min m/s långsammare än bilen, utan gas.
    sidled:  sladdvinkeln över beta_min grader i minst 0,5 s (osäker om inte hjulen slirar samtidigt).
    """
    d = grip_signals(run) if d is None else d
    if d.empty:
        return pd.DataFrame()
    t = d.t.values
    slip = d.slip.values
    wheel_ok = (d.vWheel.values * 3.6 >= WHEEL_MIN_KMH) & np.isfinite(slip) & ~(d.gpsAcc.values > 25)
    wheel_ok &= ~d.gpsSettling.values.astype(bool)
    gas = (np.nan_to_num(d.pedal.values) > 5) | (np.nan_to_num(d.cruise.values) == 1)
    gas_near = pd.Series(gas.astype(float)).rolling(int(2 * FS), center=True, min_periods=1).max().values > 0
    rows = []

    def ctx_row(a, b, i, typ):
        lo, hi = max(0, a - int(FS)), min(len(t), b + int(FS) + 1)
        bta = d.beta.values[lo:hi]
        return {'nr': run.index, 'klocka': run.clock(t[i]).strftime('%H:%M:%S'), 't': t[i], 'typ': typ,
                'sek': t[b] - t[a] + 1 / FS, 'bilKmh': d.vCar.values[i] * 3.6, 'hjulKmh': d.vWheel.values[i] * 3.6,
                'gasMax': float(np.nanmax(d.pedal.values[lo:hi])) if np.isfinite(d.pedal.values[lo:hi]).any() else np.nan,
                'varvMax': float(np.nanmax(d.rpm.values[lo:hi])) if np.isfinite(d.rpm.values[lo:hi]).any() else np.nan,
                'svängGradS': float(np.nanmax(np.abs(_mean(d.yaw.values, 0.5)[lo:hi]))) if np.isfinite(d.yaw.values[lo:hi]).any() else np.nan,
                'sladdGrader': float(bta[np.nanargmax(np.abs(bta))]) if np.isfinite(bta).any() else np.nan,
                'lat': d.lat.values[i], 'lon': d.lon.values[i]}

    for sign, typ, cond in ((1, 'spinn', gas_near), (-1, 'låsning', ~gas_near)):
        for a, b in _episodes(wheel_ok & cond & (sign * slip > slip_min), t, 0.3, join=2.5):
            i = a + int(np.nanargmax(sign * slip[a:b + 1]))
            row = ctx_row(a, b, i, typ)
            v_car = max(d.vCar.values[i], 1.0)
            row.update({'skillnadKmh': sign * slip[i] * 3.6, 'slirPct': 100 * sign * slip[i] / v_car,
                        'slirMeter': float(np.nansum(np.clip(sign * slip[a:b + 1], 0, None)) / FS)})
            rows.append(row)
    beta = d.beta.values
    if np.isfinite(beta).any():
        for a, b in _episodes(np.nan_to_num(np.abs(beta)) > beta_min, t, 0.5):
            i = a + int(np.nanargmax(np.abs(beta[a:b + 1])))
            row = ctx_row(a, b, i, 'sidled')
            row['sladdGrader'] = float(beta[i])
            rows.append(row)
    if not rows:
        return pd.DataFrame()
    ev = pd.DataFrame(rows).sort_values('t').reset_index(drop=True)
    # Säkerhet: hjulhändelser är tydliga när skillnaden är stor eller varar; sidled bara med samtidig slirning
    wheel = ev[ev.typ != 'sidled']
    conf = []
    for _, e in ev.iterrows():
        if e.typ == 'sidled':
            near = (np.abs(wheel.t - e.t) < 2).any() if len(wheel) else False
            conf.append('trolig (hjulen slirade)' if near else 'osäker')
        else:
            conf.append('tydlig' if (e.skillnadKmh >= 7 or e.sek >= 0.8) else 'svag')
    ev['säkerhet'] = conf
    return ev


COLS = ['nr', 'klocka', 'typ', 'säkerhet', 'sek', 'bilKmh', 'hjulKmh', 'skillnadKmh', 'slirPct', 'slirMeter',
        'gasMax', 'varvMax', 'svängGradS', 'sladdGrader', 'gata']


@command('skid', 'hjulspinn, låsning och sladd i sidled: var och hur mycket', 'Bilen', runs='*', args=[
    arg('--slir', type=float, default=1.0, help='minsta skillnad hjul ↔ bil (m/s) för spinn/låsning (standard 1,0 = 3,6 km/h)'),
    arg('--sladd', type=float, default=5.0, help='minsta sladdvinkel (grader) för sladd i sidled (standard 5)'),
    arg('--osäkra', action='store_true', help='visa även osäkra sladdar i sidled (sladdvinkeln utan slirande hjul)'),
    arg('--diagram', type=int, default=6, help='antal händelser i diagrammet (standard 6)')])
def cmd_skid(ctx):
    """Hjulfart (OBD) mot bilens fart (GPS) avslöjar spinn och låsning; gyrot mot GPS-kursen ger sladdvinkeln.

    skillnadKmh = hur mycket fortare (spinn) eller långsammare (låsning) hjulen gick än bilen, i toppen.
    slirPct = samma sak i procent av bilens fart. slirMeter = hur långt hjulen rullade utöver (spinn) eller
    under (låsning) bilens väg under händelsen. sladdGrader = hur snett bilen stod mot färdriktningen
    (+ = samma håll som svängen). svängGradS = bilens vridning (grader/s) under händelsen.
    """
    sigs, evs, rows = {}, [], []
    for r in ctx.runs:
        d = grip_signals(r)
        if d.empty:
            continue
        sigs[r.index] = d
        ev = skid_events(r, d, ctx.args.slir, ctx.args.sladd)
        hard = _episodes((np.nan_to_num(d.pedal.values) > 60) & (d.vCar.values * 3.6 < 80), d.t.values, 0.5, join=2.0)
        n_spin = int((ev.typ == 'spinn').sum()) if len(ev) else 0
        rows.append({'nr': r.index, 'start': r.label.split(' · ')[-1], 'kraftigGas': len(hard), 'spinn': n_spin,
                     'spinnSek': float(ev[ev.typ == 'spinn'].sek.sum()) if n_spin else 0.0,
                     'spinnMaxKmh': float(ev[ev.typ == 'spinn'].skillnadKmh.max()) if n_spin else np.nan,
                     'låsningar': int((ev.typ == 'låsning').sum()) if len(ev) else 0,
                     'sidledTroliga': int((ev.säkerhet == 'trolig (hjulen slirade)').sum()) if len(ev) else 0,
                     'sidledOsäkra': int((ev.säkerhet == 'osäker').sum()) if len(ev) else 0,
                     'gyroOk': bool(np.isfinite(d.beta.values).any())})
        if len(ev):
            evs.append(ev)
    if not rows:
        ctx.out.note('Inga körningar med både OBD-fart och GPS-fart.')
        return
    ctx.out.table(pd.DataFrame(rows), 'Väggrepp per körning')
    ctx.out.note('kraftigGas = tillfällen med mer än 60 % gas under 80 km/h (där spinn kan uppstå).')
    if not evs:
        ctx.out.note('\nInga händelser över trösklarna.')
        return
    ev = pd.concat(evs, ignore_index=True)
    ev['gata'] = derive.street_names(ev.lat.values, ev.lon.values)
    show = ev if ctx.args.osäkra else ev[ev.säkerhet != 'osäker']
    wheel = show[show.typ != 'sidled'].sort_values('skillnadKmh', ascending=False)
    if len(wheel):
        ctx.out.table(wheel[[c for c in COLS if c in wheel]], 'Hjulspinn och låsning (störst först)')
    side = show[show.typ == 'sidled']
    if len(side):
        ctx.out.table(side[[c for c in COLS if c in side and c not in ('skillnadKmh', 'slirPct', 'slirMeter')]],
                      'Sladd i sidled')
    n_unsure = int((ev.säkerhet == 'osäker').sum())
    if n_unsure and not ctx.args.osäkra:
        ctx.out.note(f'\n{n_unsure} osäkra sladdar i sidled visas inte (sladdvinkeln utan att hjulen slirade). '
                     'Visa dem med --osäkra.')
    ctx.out.note('\nAtt tänka på: bilen har ingen sladdgivare. Spinn och låsning syns säkert när skillnaden är över\n'
                 'några km/h; under 10 km/h visar bilens hastighetsgivare fart fast bilen står, så där räknas inget.\n'
                 'Sladdvinkeln bygger på GPS-kursen, som släpar och brusar: vinklar under 5–10 grader är inte säkra.\n'
                 'Har bilen antispinn eller ESP tar den ner spinnet fort, så verkligt spinn kan vara kort.')
    if len(wheel):
        _chart(ctx, wheel.head(max(1, ctx.args.diagram)), sigs)


def _chart(ctx, ev: pd.DataFrame, sigs: dict):
    """Ett fönster per händelse: hjulfart mot bilens fart överst, gas under."""
    import matplotlib.pyplot as plt
    style.apply()
    n = len(ev)
    cols = min(3, n)
    rows = int(np.ceil(n / cols))
    fig, axes = plt.subplots(rows * 2, cols, figsize=(11, 3.9 * rows + 0.6), sharex='col', squeeze=False,
                             gridspec_kw={'height_ratios': [3, 1.1] * rows})
    for k in range(n, rows * cols):
        rr, cc = divmod(k, cols)
        axes[rr * 2, cc].set_visible(False)
        axes[rr * 2 + 1, cc].set_visible(False)
    first = None
    for k, (_, e) in enumerate(ev.iterrows()):
        rr, cc = divmod(k, cols)
        ax, axg = axes[rr * 2, cc], axes[rr * 2 + 1, cc]
        d = sigs[e.nr]
        m = (d.t > e.t - 8) & (d.t < e.t + 8)
        x = d.t[m].values - e.t
        vw, vc = d.vWheel[m].values * 3.6, d.vCar[m].values * 3.6
        ax.plot(x, vc, color=style.SERIES[0], linewidth=1.8, label='bilens fart (GPS)')
        ax.plot(x, vw, color=style.SERIES[1], linewidth=1.8, label='hjulens fart (bilen)')
        ax.fill_between(x, vc, vw, where=np.abs(vw - vc) * (1 / 3.6) > ctx.args.slir, color=style.SERIES[1], alpha=0.18, linewidth=0)
        sign = '+' if e.typ == 'spinn' else '−'
        ax.set_title(f'körning {e.nr} · {e.klocka} · {e.typ} {sign}{e.skillnadKmh:.0f} km/h', fontsize=9)
        ax.set_ylabel('km/h' if cc == 0 else '')
        plt.setp(ax.get_xticklabels(), visible=False)
        axg.fill_between(x, 0, np.nan_to_num(d.pedal[m].values), color=style.NEUTRAL, linewidth=0, step='mid')
        axg.set_ylim(0, 105)
        axg.set_yticks([0, 50, 100])
        axg.set_ylabel('gas %' if cc == 0 else '')
        axg.set_xlabel('sekunder från toppen' if rr == rows - 1 else '')
        first = first or ax
    style.title(fig, 'Hjulspinn och låsning: hjulens fart mot bilens',
                'hjulens fart ur bilens hastighetsgivare (OBD), bilens fart ur GPS · ytan = slirning', legend_ax=first, ncol=2)
    ctx.out.fig(fig)
