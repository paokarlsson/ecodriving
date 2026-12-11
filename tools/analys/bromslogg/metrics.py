"""Nyckeltal per körning. `list` visar ett urval, `trend` kan rita vilket som helst.

Andra moduler lägger till egna nyckeltal med @provider (t.ex. förarens
mjukhet eller bilens spänning), så att allt hamnar i samma tabell.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import sig
from .frame import STATES, speed_scale, state_runs
from .geo import light_label, sun_elevation

PROVIDERS: list = []


def provider(fn):
    PROVIDERS.append(fn)
    return fn


def _first(x):
    x = pd.Series(x).dropna()
    return x.iloc[0] if len(x) else np.nan


def _last(x):
    x = pd.Series(x).dropna()
    return x.iloc[-1] if len(x) else np.nan


def stops(f: pd.DataFrame, min_s: float = 2.0) -> pd.DataFrame:
    """Stopp: sammanhängande stillastående i minst min_s sekunder."""
    sr = state_runs(f)
    st = sr[(sr.state == 'stilla') & (sr.t1 - sr.t0 >= min_s)].copy()
    st['durS'] = st.t1 - st.t0
    return st.reset_index(drop=True)


def base_metrics(run) -> dict:
    f = run.frame
    st = run.stats
    o = st.get('obd') or {}
    ev = run.events

    def n_ev(typ: str, **where) -> int:
        """Antal händelser av en typ, ev. med krav på fält (reason='gps')."""
        hit = ev.type == typ
        for k, v in where.items():
            if k not in ev:
                return 0
            hit &= ev[k] == v
        return int(hit.sum())

    m: dict = {
        'nr': run.index, 'start': f'{run.local_start.day}/{run.local_start.month} {run.local_start:%H:%M}',
        'typ': run.kind, 'mål': run.dest_short,
    }
    if f.empty:
        return m
    dist = float(f.dist.iloc[-1])
    dur = run.duration
    moving = f.state != 'stilla'
    m.update({
        'km': dist / 1000, 'min': dur / 60,
        'snittKmh': dist / dur * 3.6 if dur > 0 else np.nan,
        'rullsnittKmh': float(f.vKmh[moving].mean()) if moving.any() else np.nan,
        'maxKmh': float(f.vKmh.max()),
        'stopp': len(stops(f)),
    })
    fuel = float(f.fuelL.iloc[-1])
    has_fuel = fuel > 0.005
    m.update({
        'bränsleL': fuel if has_fuel else np.nan,
        'l100': fuel / dist * 1e5 if has_fuel and dist > 500 else np.nan,
        'sparatL': o.get('fuelSavedL'), 'sparatSignalL': o.get('fuelSavedSignalL'),
        'signaler': st.get('signals'), 'följda': st.get('followed'), 'sena': st.get('late'),
        'reaktS': o.get('reactMedianS'),
        'A': run.model.get('A'), 'C': run.model.get('C'),
        'Aefter': (st.get('modelAfter') or {}).get('A'), 'Cefter': (st.get('modelAfter') or {}).get('C'),
        'rullHittade': st.get('coastFound'), 'rullAnvända': st.get('coastUsed'),
        'kurvor': n_ev('curve'), 'kurvorGiltiga': n_ev('curve', valid=True),
        'pauserGps': n_ev('pause', reason='gps'), 'pauserUrRutt': n_ev('pause', reason='offroute'),
        'omräkningar': n_ev('reroute'),
        'gränsTäckning': run.route.get('limitCoverage'),
    })
    tot = float(f.dt.sum()) or 1.0
    for s in STATES:
        m[f'{s}Pct'] = float(f.dt[f.state == s].sum() / tot * 100)
    m['bromsKJt'] = float(f.eBrake.sum())                      # J/kg = kJ per ton
    m['bromsKJtKm'] = m['bromsKJt'] / (dist / 1000) if dist > 500 else np.nan
    gps = run.gps
    acc = gps.acc if not gps.empty else f.acc
    m['gpsAccMed'] = float(acc.median()) if acc.notna().any() else np.nan
    m['gpsAccP90'] = float(acc.quantile(0.9)) if acc.notna().any() else np.nan
    m['obdHz'] = sig.rate_stats(run.obd.t)['hz'] if not run.obd.empty else np.nan
    m['motionHz'] = sig.rate_stats(run.motion.t)['hz'] if not run.motion.empty else np.nan
    m['fartSkala'] = speed_scale(run)
    sl = run.slow
    for col, key in (('ambientC', 'ute'), ('coolantC', 'kyl'), ('oilC', 'olja'), ('baroKpa', 'baro'), ('moduleV', 'volt')):
        if col in sl and sl[col].notna().any():
            v = sl[col].dropna()
            if key == 'ute':
                m['uteMinC'] = float(v.min())          # första värdet är ofta uppvärmt av motorrummet
            elif key in ('kyl', 'olja'):
                m[f'{key}StartC'], m[f'{key}SlutC'] = float(v.iloc[0]), float(v.iloc[-1])
            else:
                m[f'{key}Med'] = float(v.median())
    lat, lon = _first(f.lat), _first(f.lon)
    if np.isfinite(lat) and np.isfinite(run.epoch0):
        mid = run.epoch0 + dur / 2
        m['solGrader'] = sun_elevation(mid, lat, lon)
        m['ljus'] = light_label(m['solGrader'])
    m['timme'] = run.local_start.hour + run.local_start.minute / 60
    return m


def all_metrics(run) -> dict:
    m = base_metrics(run)
    if not run.usable:
        return m
    for p in PROVIDERS:
        try:
            m.update(p(run) or {})
        except Exception as e:  # ett nyckeltal som inte går att räkna ska inte stoppa de andra
            m[f'fel:{p.__name__}'] = str(e)[:60]
    return m


def table(runs, full: bool = False) -> pd.DataFrame:
    return pd.DataFrame([all_metrics(r) if full else base_metrics(r) for r in runs])
