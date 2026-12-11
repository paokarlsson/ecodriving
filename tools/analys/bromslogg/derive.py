"""Härledda tabeller som flera kommandon delar: vibrationer per sekund, växel, kolumnuppslag."""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import sig

FLEET: list = []          # alla användbara körningar (sätts av kommandoraden); växlarna hittas i alla tillsammans
VIB_FS = 60.0
VIB_BANDS = {'roughLow': (0.5, 3.0), 'roughMid': (3.0, 12.0), 'roughHigh': (12.0, 30.0)}


def _cache(run) -> dict:
    if not hasattr(run, '_derived'):
        run._derived = {}
    return run._derived


# ---- rullmodellen --------------------------------------------------------

def coast_points(runs) -> pd.DataFrame:
    """Appens rullningar (händelsen coast) från flera körningar, med medelfart och vikt."""
    parts = []
    for r in runs:
        e = r.ev('coast')
        if e.empty:
            continue
        e = e.copy()
        e.insert(0, 'nr', r.index)
        # Andel av rullningen med bränslet avstängt (händelsen loggas när rullningen slutar)
        sm = r.samples
        if 'fuelCut' in sm and sm.fuelCut.notna().any() and 'durS' in e:
            st, cut = sm.t.values, (sm.fuelCut.values == 1)
            known = sm.fuelCut.notna().values
            share = []
            for t1, dur in zip(e.t.values, e.durS.values):
                m = (st >= t1 - (dur if np.isfinite(dur) else 0)) & (st <= t1) & known
                share.append(float(cut[m].mean() * 100) if m.sum() >= 2 else np.nan)
            e['cutPct'] = share
        else:
            e['cutPct'] = np.nan
        parts.append(e)
    if not parts:
        return pd.DataFrame()
    d = pd.concat(parts, ignore_index=True)
    d['midKmh'] = (d.fromKmh + d.toKmh) / 2
    d['v2'] = (d.midKmh / 3.6) ** 2
    d['w'] = np.minimum(d.points.fillna(0), 3)           # en rullning väger högst som 3 punkter (som i appen)
    return d


def fit_model(points: pd.DataFrame) -> dict | None:
    """Minstakvadrat meanA = A + C·v² över godkända rullningar. None om de är för få."""
    if points.empty or 'accepted' not in points:
        return None
    d = points[(points.accepted == True) & points.meanA.notna() & (points.w > 0)]  # noqa: E712
    if len(d) < 8:
        return None
    w, x, y = d.w.values, d.v2.values, d.meanA.values
    mx, my = np.average(x, weights=w), np.average(y, weights=w)
    varx = np.average((x - mx) ** 2, weights=w)
    C = float(np.average((x - mx) * (y - my), weights=w) / varx) if varx > 1e-9 else 0.0
    C = min(max(C, 0.0), 0.0015)
    A = float(my - C * mx)
    resid = y - (A + C * x)
    return {'A': A, 'C': C, 'n': int(len(d)), 'rms': float(np.sqrt(np.average(resid ** 2, weights=w))),
            'kmhMin': float(d.midKmh.min()), 'kmhMax': float(d.midKmh.max()),
            'source': f'egen anpassning av {len(d)} godkända rullningar i alla körningar'}


_FLEET_MODEL: dict = {}


def model_for(run) -> dict:
    """Rullmodellen som analysen räknar med: en gemensam för alla körningar (så att de går att jämföra),
    anpassad till alla godkända rullningar. Finns för få rullningar används körningens egen modell."""
    key = tuple(r.id for r in FLEET)
    if FLEET and key not in _FLEET_MODEL:
        _FLEET_MODEL.clear()
        _FLEET_MODEL[key] = fit_model(coast_points(FLEET))
    m = _FLEET_MODEL.get(key) if FLEET else None
    if m:
        return m
    return {'A': float(run.model.get('A') or 0.2), 'C': float(run.model.get('C') or 0.00025),
            'source': f'körningens egen modell ({run.model.get("source", "typvärden")})'}


# ---- vibrationer ---------------------------------------------------------

def vib_table(run) -> pd.DataFrame:
    """Vibrationer per sekund ur accelerometern, på samples tidsaxel.

    rough = effektivvärdet (m/s²) av den lodräta accelerationen 0,5–30 Hz i ett
    fönster på 2 s; roughLow/Mid/High = samma i banden 0,5–3 (karossen gungar),
    3–12 (hjulen, ojämn väg) och 12–30 Hz (grov yta, motor). bump = största
    lodräta utslaget under sekunden. Tyngdkraftens riktning tas ur telefonen
    själv, så det spelar ingen roll hur den sitter.
    """
    c = _cache(run)
    if 'vib' in c:
        return c['vib']
    t_s = run.samples.t.values
    out = pd.DataFrame({'t': t_s})
    for k in ['rough', *VIB_BANDS, 'bump']:
        out[k] = np.nan
    m = run.motion
    if len(m) > 600 and m.gx.notna().any() and m.ax.notna().any():
        vert = sig.vertical_accel(m)
        tu, xu = sig.uniform(m.t.values, vert, VIB_FS, max_gap=0.15)
        n = int(2 * VIB_FS)
        step = int(VIB_FS)
        if len(xu) >= n:
            idx = np.arange(0, len(xu) - n + 1, step)
            frames = np.stack([xu[i:i + n] for i in idx])
            ok = np.isfinite(frames).all(axis=1)
            fr = np.where(np.isfinite(frames), frames, 0.0)
            fr = fr - fr.mean(axis=1, keepdims=True)
            spec = np.abs(np.fft.rfft(fr, axis=1)) ** 2 * 2 / n ** 2       # bidrag till medelkvadraten per frekvens
            freq = np.fft.rfftfreq(n, 1 / VIB_FS)
            tc = tu[idx] + 1.0
            # Telefonens egen takt i fönstret: under 45 Hz går det höga bandet inte att lita på
            native = np.histogram(m.t.values, bins=np.append(tu[idx], tu[idx[-1]] + 2.0))[0] / 1.0
            native = pd.Series(native).rolling(2, min_periods=1).mean().values
            cols = {}
            for name, (lo, hi) in VIB_BANDS.items():
                v = np.sqrt(spec[:, (freq >= lo) & (freq < hi)].sum(axis=1))
                v[~ok] = np.nan
                if name == 'roughHigh':
                    v[native < 45] = np.nan
                cols[name] = v
            tot = np.sqrt(spec[:, (freq >= 0.5)].sum(axis=1))
            tot[~ok] = np.nan
            cols['rough'] = tot
            mid = frames[:, n // 4: 3 * n // 4]
            peak = np.where(np.isfinite(mid), np.abs(mid), -1.0).max(axis=1)
            cols['bump'] = np.where(ok & (peak >= 0), peak, np.nan)
            for k, v in cols.items():
                good = np.isfinite(v)
                if good.sum() > 1:
                    val = np.interp(t_s, tc[good], v[good], left=np.nan, right=np.nan)
                    # inte över hål i rådatan
                    near = np.abs(tc[good][np.clip(np.searchsorted(tc[good], t_s), 0, good.sum() - 1)] - t_s) < 2.5
                    out[k] = np.where(near, val, np.nan)
    c['vib'] = out
    return out


# ---- växlar --------------------------------------------------------------

def _ratio(run) -> pd.DataFrame:
    o = run.obd
    if o.empty or o.rpm.notna().sum() < 50:
        return pd.DataFrame(columns=['t', 'kmh', 'rpm', 'ratio'])
    ok = (o.kmh >= 12) & (o.rpm > 900)
    d = o.loc[ok, ['t', 'kmh', 'rpm', 'pedal', 'fuelLh', 'released']].copy()
    d['ratio'] = d.rpm / d.kmh                      # varv/min per km/h: högt = låg växel
    return d


def gear_peaks(runs) -> list[float]:
    """Utväxlingar (varv/min per km/h) som bilen faktiskt använder, lägsta växeln först."""
    parts = [np.log(_ratio(r).ratio.values) for r in runs if not _ratio(r).empty]
    if not parts:
        return []
    x = np.concatenate(parts)
    edges = np.arange(np.log(12), np.log(200), 0.015)
    h, _ = np.histogram(x, bins=edges)
    hs = np.convolve(h, [0.25, 0.5, 0.25], mode='same')
    centers = (edges[:-1] + edges[1:]) / 2
    floor = max(8, 0.008 * len(x))
    peaks = []
    for i in range(2, len(hs) - 2):
        if hs[i] >= floor and hs[i] == hs[i - 2:i + 3].max():
            if peaks and centers[i] - peaks[-1][0] < 0.10:            # samma topp
                if hs[i] > peaks[-1][1]:
                    peaks[-1] = (centers[i], hs[i])
                continue
            peaks.append((centers[i], hs[i]))
    out = []
    for c, _ in peaks:                                # finjustera: medianen av punkterna runt toppen
        near = x[np.abs(x - c) < 0.04]
        out.append(float(np.exp(np.median(near))) if len(near) else float(np.exp(c)))
    return sorted(out, reverse=True)


def gear_table(run, peaks: list[float] | None = None) -> pd.DataFrame:
    """OBD-raderna i fart med kolumnen gear (1 = lägsta växeln som setts, NaN = mellan växlar/frikopplat)."""
    c = _cache(run)
    if peaks is None:
        if 'gear' in c:
            return c['gear']
        peaks = gear_peaks(FLEET or [run])
    d = _ratio(run)
    d['gear'] = np.nan
    if len(d) and peaks:
        lr = np.log(d.ratio.values)[:, None]
        lp = np.log(np.array(peaks))[None, :]
        k = np.argmin(np.abs(lr - lp), axis=1)
        off = np.abs(lr[:, 0] - lp[0, k])
        d['gear'] = np.where(off < 0.06, k + 1.0, np.nan)
    c['gear'] = d
    return d


# ---- kolumnuppslag -------------------------------------------------------

def resolve(run, name: str):
    """Slår upp en kolumn efter namn. Ger (t, värden, rubrik).

    vKmh, pedal …        ur frame (en rad per sekund)
    rough, roughMid …    vibrationer per sekund
    gear, ratio          växel/utväxlingsläge och utväxling i varv/min per km/h (OBD-takt)
    obd.rpm, gps.acc, compass.heading, slow.oilC, motion.az
    motion.vert / motion.mag / motion.rot   lodrät acceleration, accelerationens storlek, rotationshastighet
    """
    from .frame import COLUMNS
    f = run.frame
    if name in f.columns:
        unit = COLUMNS.get(name, ('', ''))[0]
        return f.t.values, f[name].values, f'{name} ({unit})' if unit else name
    if name in ('rough', 'bump', *VIB_BANDS):
        v = vib_table(run)
        return v.t.values, v[name].values, f'{name} (m/s²)'
    if name in ('gear', 'ratio'):
        g = gear_table(run)
        return g.t.values, g[name].values, 'växel/utväxlingsläge' if name == 'gear' else 'utväxling (varv/min per km/h)'
    if '.' in name:
        tab, col = name.split('.', 1)
        if tab == 'motion':
            m = run.motion
            if col == 'vert':
                return m.t.values, sig.vertical_accel(m), 'lodrät acceleration (m/s²)'
            if col == 'mag':
                return m.t.values, np.sqrt(m.ax ** 2 + m.ay ** 2 + m.az ** 2).values, 'acceleration, storlek (m/s²)'
            if col == 'rot':
                return m.t.values, np.sqrt(m.alpha ** 2 + m.beta ** 2 + m.gamma ** 2).values, 'rotation (°/s)'
        if tab in ('obd', 'gps', 'motion', 'compass', 'slow', 'obdx'):
            df = getattr(run, tab)
            if col in df.columns:
                ok = df[col].notna()
                return df.t.values[ok], df[col].values[ok], name
            raise SystemExit(f'Kolumnen {col} finns inte i {tab} för körning {run.index}. Finns: {", ".join(map(str, df.columns))}')
    raise SystemExit(f'Okänd kolumn "{name}". Kör `columns` för att se vilka som finns.')


def x_of(run, t, axis: str):
    """t → vald x-axel: 't' (s), 'min', eller 'dist' (km körd sträcka)."""
    t = np.asarray(t, dtype=float)
    if axis == 't':
        return t
    if axis == 'min':
        return t / 60
    if axis == 'dist':
        f = run.frame
        return np.interp(t, f.t.values, f.dist.values) / 1000
    raise SystemExit(f'Okänd x-axel "{axis}". Välj t, min eller dist.')


X_LABEL = {'t': 'tid (s)', 'min': 'tid (min)', 'dist': 'körd sträcka (km)'}


# ---- kartdata som följde med loggarna (OpenStreetMap) -----------------------

_OSM_CACHE: dict = {}
OSM_KIND = {'traffic_signals': 'trafikljus', 'give_way': 'väjning', 'stop': 'stopplikt', 'crossing': 'övergång'}


def _as_dict(x):
    if isinstance(x, dict):
        return x
    if isinstance(x, str):
        import ast
        try:
            return ast.literal_eval(x)
        except (ValueError, SyntaxError):
            return {}
    return {}


def osm(runs=None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Vägar och skyltar ur kartsvaren som sparats i loggarna.

    Ger (hörn, noder): hörn = varje punkt på varje väg med vägens namn, nummer,
    typ, gräns och id (wid, punkterna i ordning längs vägen); noder = trafikljus, väjningar och stopplikter (kind på svenska).
    """
    runs = list(runs if runs is not None else FLEET)
    key = tuple(str(r.path) for r in runs)
    if key in _OSM_CACHE:
        return _OSM_CACHE[key]
    ways, nodes, seen_w, seen_n = [], [], set(), set()
    for r in runs:
        for a in r.api:
            if a.get('kind') != 'osm':
                continue
            for e in (a.get('data') or {}).get('elements') or []:
                tags = _as_dict(e.get('tags'))
                if e.get('type') == 'way' and e.get('id') not in seen_w:
                    seen_w.add(e.get('id'))
                    name = tags.get('name') or tags.get('ref') or ''
                    try:
                        limit = float(tags.get('maxspeed'))
                    except (TypeError, ValueError):
                        limit = np.nan
                    for p in e.get('geometry') or []:
                        ways.append((float(p['lat']), float(p['lon']), name, tags.get('ref') or '', tags.get('highway') or '',
                                     limit, tags.get('junction') or '', e.get('id')))
                elif e.get('type') == 'node' and e.get('id') not in seen_n:
                    seen_n.add(e.get('id'))
                    kind = OSM_KIND.get(tags.get('highway'), tags.get('highway') or '')
                    if kind:
                        nodes.append((str(e.get('id')), float(e['lat']), float(e['lon']), kind))
    w = pd.DataFrame(ways, columns=['lat', 'lon', 'name', 'ref', 'highway', 'limit', 'junction', 'wid'])
    n = pd.DataFrame(nodes, columns=['id', 'lat', 'lon', 'kind'])
    _OSM_CACHE[key] = (w, n)
    return w, n


def nearest(lat, lon, table: pd.DataFrame, max_m: float):
    """Index i table (kolumner lat, lon) för närmaste punkt inom max_m, annars -1. Ger (index, avstånd)."""
    lat, lon = np.atleast_1d(np.asarray(lat, float)), np.atleast_1d(np.asarray(lon, float))
    idx = np.full(len(lat), -1)
    dist = np.full(len(lat), np.nan)
    if table.empty:
        return idx, dist
    k = np.cos(np.radians(np.nanmean(table.lat.values)))
    tx, ty = table.lon.values * k * 111320.0, table.lat.values * 111320.0
    for i, (la, lo) in enumerate(zip(lat, lon)):
        if not np.isfinite(la):
            continue
        d2 = (tx - lo * k * 111320.0) ** 2 + (ty - la * 111320.0) ** 2
        j = int(np.argmin(d2))
        if d2[j] <= max_m ** 2:
            idx[i], dist[i] = j, float(np.sqrt(d2[j]))
    return idx, dist


def street_names(lat, lon, runs=None, max_m: float = 60.0) -> list[str]:
    """Vägens namn (eller nummer) vid varje punkt, '' om ingen väg i kartdatan ligger nära."""
    w, _ = osm(runs)
    w = w[w.name != '']
    idx, _ = nearest(lat, lon, w.reset_index(drop=True), max_m)
    names = w.name.values
    return [names[i] if i >= 0 else '' for i in idx]
