"""Härledda kolumner per sekund: sträcka, acceleration, lutning, bränsle, körläge, energi.

Allt bygger på loggens mätpunkter (en per sekund). Kolumnerna beskrivs i
COLUMNS längst ner (kommandot `columns` skriver ut dem).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .geo import project_onto, to_xy

G = 9.81
BRAKE_MARGIN = 0.3      # m/s² mer inbromsning än rullmodellen, två mätpunkter i rad = broms
                        # (samma gräns som appens rullinlärning använder för "bromsade mer än väntat")
STILL_MS = 0.6          # m/s: under detta står bilen still
STATES = ['gas', 'rullar', 'motorbroms', 'broms', 'stilla', 'okänd']

COPY = ['s', 'lat', 'lon', 'mode', 'limit', 'kmh', 'acc', 'alt', 'altFused', 'heading', 'g', 'side', 'lonG', 'rel',
        'coastAdj', 'pedal', 'pedalRaw', 'gas', 'rpm', 'obdKmh', 'fuelLh', 'maf', 'fuelCut', 'cruise', 'coolant',
        'load', 'fuelL100', 'gradeObd']


def _smooth(x: np.ndarray, n: int) -> np.ndarray:
    return pd.Series(x).rolling(n, center=True, min_periods=1).mean().values


def speed_scale(run) -> float:
    """GPS-fart / OBD-fart (medianen i jämn fart över 30 km/h). 1.0 om det inte går att mäta."""
    s = run.samples
    if 'obdKmh' not in s or s.obdKmh.notna().sum() < 30:
        return 1.0
    ok = (s.obdKmh > 30) & (s.kmh > 30) & (s.acc <= 15)
    # OBD-farten är i hela km/h och kommer lite efter: jämför bara där farten är jämn
    steady = s.kmh.diff().abs().rolling(5, center=True, min_periods=1).max() < 1.0
    ok &= steady
    if ok.sum() < 20:
        return 1.0
    return float(np.median(s.kmh[ok] / s.obdKmh[ok]))


def _height(run, f: pd.DataFrame) -> np.ndarray:
    """Höjd per mätpunkt: den utjämnade profilen efter körningen om den finns, annars altFused/GPS."""
    prof = run.elevation_profile
    ok = f.lat.notna()
    if len(prof) >= 5 and prof.lat.notna().all() and ok.sum() > 5:
        lat0, lon0 = prof.lat.mean(), prof.lon.mean()
        px, py = to_xy(prof.lat, prof.lon, lat0, lon0)
        x, y = to_xy(f.lat.values, f.lon.values, lat0, lon0)
        pos, cross = project_onto(px, py, x, y, window=40, max_jump_m=120)
        along = np.concatenate([[0], np.cumsum(np.hypot(np.diff(px), np.diff(py)))])
        h = np.interp(pos, along, prof.h.values)
        h[~np.isfinite(pos) | (cross > 150)] = np.nan
        if np.isfinite(h).mean() > 0.5:
            return pd.Series(h).interpolate(limit_direction='both').values
    for c in ('altFused', 'alt'):
        if c in f and f[c].notna().sum() > 5:
            return _smooth(f[c].interpolate(limit_direction='both').values, 15)
    return np.zeros(len(f))


def _grade(dist: np.ndarray, h: np.ndarray, window_m: float = 100.0) -> np.ndarray:
    """Lutning (andel, uppför positiv) ur höjden, utjämnad över ca window_m."""
    if len(dist) < 3 or dist[-1] - dist[0] < 50:
        return np.zeros(len(dist))
    step = 10.0
    grid = np.arange(dist[0], dist[-1] + step, step)
    # Sträckan står still när bilen står: ta bort dubbletter före interpolationen
    keep = np.concatenate([[True], np.diff(dist) > 0.05])
    hg = np.interp(grid, dist[keep], h[keep])
    hg = _smooth(hg, max(3, int(window_m / step) | 1))
    gr = np.gradient(hg, step)
    return np.clip(np.interp(dist, grid, gr), -0.2, 0.2)


def build_frame(run) -> pd.DataFrame:
    s = run.samples
    f = pd.DataFrame({'t': s.t.values})
    for c in COPY:
        f[c] = s[c].values if c in s else np.nan
    if f.empty:
        return f
    t = f.t.values
    med_dt = float(np.median(np.diff(t))) if len(t) > 1 else 1.0
    dt = np.append(np.diff(t), med_dt)
    f['dt'] = dt
    f['gap'] = dt > 3.0                        # hål i loggen efter den här mätpunkten (GPS borta)

    # ---- fart ----
    k = speed_scale(run)
    v_gps = f.kmh.values / 3.6
    v_obd = f.obdKmh.values / 3.6 * k
    bad = ~np.isfinite(v_gps) | (f.acc.values > 30)
    v = np.where(bad & np.isfinite(v_obd), v_obd, v_gps)
    v = pd.Series(v).interpolate(limit=3).fillna(0).values
    f['v'] = v
    f['vKmh'] = v * 3.6
    f['a'] = np.gradient(_smooth(v, 3), t) if len(t) > 2 else 0.0
    f['jerk'] = np.gradient(_smooth(f.a.values, 3), t) if len(t) > 2 else 0.0

    # ---- sträcka (hål i GPS fylls med bilens fart om den finns) ----
    step = (v + np.append(v[1:], v[-1])) / 2 * dt
    obd = run.obd
    if f.gap.any():
        if not obd.empty and obd.kmh.notna().sum() > 2:
            ot = obd.t.values
            ov = np.nan_to_num(obd.kmh.values) / 3.6 * k
            cum = np.concatenate([[0], np.cumsum((ov[1:] + ov[:-1]) / 2 * np.clip(np.diff(ot), 0, 5))])
            for i in np.flatnonzero(f.gap.values[:-1]):
                step[i] = np.interp(t[i + 1], ot, cum) - np.interp(t[i], ot, cum)
        else:
            step[f.gap.values] = np.minimum(step[f.gap.values], 3 * v[f.gap.values])
    f['dist'] = np.concatenate([[0], np.cumsum(step[:-1])])

    # ---- höjd och lutning ----
    f['h'] = _height(run, f)
    f['grade'] = _grade(f.dist.values, f.h.values)

    # ---- bränsle ----
    if not obd.empty and obd.fuelLh.notna().sum() > 2:
        o = obd[obd.fuelLh.notna()]
        ot = o.t.values
        inc = o.fuelLh.values[1:] * np.clip(np.diff(ot), 0, 2) / 3600     # samma regel som appen: högst 2 s per värde
        cum = np.concatenate([[0], np.cumsum(inc)])
        fuel = np.interp(t, ot, cum)
    else:
        lh = pd.Series(f.fuelLh.values).ffill(limit=5).fillna(0).values
        fuel = np.concatenate([[0], np.cumsum(lh[:-1] * np.minimum(dt[:-1], 5) / 3600)])
    f['fuelL'] = fuel
    f['fuelMl'] = np.append(np.diff(fuel), 0) * 1000

    # ---- rullmodellen och körläge ----
    from .derive import model_for
    mdl = model_for(run)
    A, C = mdl['A'], mdl['C']
    f.attrs['model'] = mdl
    f['coastDecel'] = A + C * v * v + G * f.grade.values          # väntad inbromsning med släppt gas (m/s²)
    have_gas = f.gas.notna()
    still = (f.obdKmh.fillna(f.vKmh) < 1) & (v < 1.5) if f.obdKmh.notna().any() else (v < STILL_MS)
    released = have_gas & (f.gas == 0) & ~(f.cruise == 1)
    hard = (-f.a.values > f.coastDecel.values + BRAKE_MARGIN) & (v > 2)
    hard2 = hard & (np.roll(hard, 1) | np.roll(hard, -1))          # två mätpunkter i rad
    state = np.full(len(f), 'okänd', dtype=object)
    state[(have_gas & ((f.gas == 1) | (f.cruise == 1))).values] = 'gas'
    state[(released & (f.fuelCut == 1)).values] = 'motorbroms'
    state[(released & ~(f.fuelCut == 1)).values] = 'rullar'
    state[(released.values & hard2)] = 'broms'
    if not have_gas.any():
        state[hard2] = 'broms'
    state[still.values if hasattr(still, 'values') else still] = 'stilla'
    f['state'] = state

    # ---- energi per kg bilmassa och intervall (J/kg) ----
    ds = step
    f['eAero'] = C * v * v * ds                                    # luftmotstånd
    f['eRoll'] = A * ds                                            # rullmotstånd och motorns friktion i växel (A)
    f['ePot'] = G * np.append(np.diff(f.h.values), 0)              # lägesenergi (+ uppför)
    f['eKin'] = np.append(np.diff(v * v / 2), 0)                   # rörelseenergi
    # Bromsenergi: den rörelseenergi som försvann, minus det rullmodellen själv hade tagit på samma sträcka.
    # Räknas på farten själv (inte den utjämnade accelerationen), så att korta hårda bromsningar inte krymper.
    lost = np.clip(-f.eKin.values - f.coastDecel.values * ds, 0, None)
    f['eBrake'] = np.where((f.state.values == 'broms') & ~f.gap.values, lost, 0.0)

    # ---- klocka ----
    f['clock'] = run.clock(t)
    return f


def state_runs(f: pd.DataFrame, col: str = 'state') -> pd.DataFrame:
    """Sammanhängande avsnitt med samma värde: i0, i1 (inkl.), t0, t1, dist0, dist1, värde."""
    if f.empty:
        return pd.DataFrame(columns=['i0', 'i1', 't0', 't1', 'dist0', 'dist1', col])
    v = f[col].values
    brk = np.flatnonzero(np.concatenate([[True], v[1:] != v[:-1]]))
    end = np.append(brk[1:] - 1, len(v) - 1)
    return pd.DataFrame({
        'i0': brk, 'i1': end, 't0': f.t.values[brk], 't1': (f.t.values + np.minimum(f.dt.values, 3.0))[end],
        'dist0': f.dist.values[brk], 'dist1': f.dist.values[end], col: v[brk],
    })


COLUMNS = {
    # samples (appens egna)
    't': ('s', 'sekunder sedan loggens första mätpunkt'),
    's': ('m', 'meter längs den aktuella rutten (börjar om vid ny rutt)'),
    'lat': ('°', 'latitud'), 'lon': ('°', 'longitud'),
    'kmh': ('km/h', 'GPS-fart'),
    'acc': ('m', 'GPS-noggrannhet'),
    'mode': ('', 'appens läge: free, approach, coasting, paused, arrived'),
    'limit': ('km/h', 'hastighetsgräns där bilen är'),
    'g': ('g', 'uppmätt sidokraft (storlek)'),
    'side': ('g', 'sidokraft med tecken, positiv = trycker åt höger'),
    'rel': ('m', 'meter kvar till släpp-signal'),
    'alt': ('m', 'GPS-höjd'),
    'pedal': ('%', 'gaspedal'),
    'pedalRaw': ('%', 'gaspedalgivarens värde'),
    'gas': ('0/1', '1 = gasen nedtryckt'),
    'rpm': ('varv/min', 'varvtal'),
    'obdKmh': ('km/h', 'fart enligt bilen (hela km/h)'),
    'heading': ('°', 'GPS-kurs'),
    'lonG': ('g', 'uppmätt kraft längs bilen, positiv = gas'),
    'coastAdj': ('m/s²', 'pågående justering av rullmodellen'),
    'fuelLh': ('l/h', 'bränsleflöde (ur luftflödet om bilen inte ger det)'),
    'maf': ('g/s', 'luftflöde'),
    'fuelCut': ('0/1', '1 = bränslet avstängt (motorbroms)'),
    'coolant': ('°C', 'kylvätska'),
    'load': ('%', 'motorlast'),
    'cruise': ('0/1', '1 = farthållaren drar'),
    'fuelL100': ('l/100 km', 'momentan förbrukning, utjämnad'),
    'altFused': ('m', 'höjd ur OBD-backen och GPS ihop, under körningen'),
    'gradeObd': ('%', 'backen som bilen känner den'),
    # härledda
    'dt': ('s', 'tid till nästa mätpunkt'),
    'gap': ('', 'sant om det är ett hål (över 3 s) efter mätpunkten'),
    'v': ('m/s', 'bästa fart: GPS, eller bilens fart × skalfaktor när GPS är dålig'),
    'vKmh': ('km/h', 'samma i km/h'),
    'a': ('m/s²', 'acceleration längs vägen (ur farten, utjämnad 3 s)'),
    'jerk': ('m/s³', 'ryck: accelerationens ändring'),
    'dist': ('m', 'körd sträcka sedan start (till skillnad från s börjar den aldrig om)'),
    'h': ('m', 'höjd: den utjämnade profilen efter körningen, annars altFused eller GPS'),
    'grade': ('andel', 'lutning ur h, utjämnad över ca 100 m, uppför positiv'),
    'fuelL': ('l', 'bränsle hittills (integrerat ur OBD-rådatan)'),
    'fuelMl': ('ml', 'bränsle till nästa mätpunkt'),
    'coastDecel': ('m/s²', 'väntad inbromsning med släppt gas: A + C·v² + g·lutning'),
    'state': ('', 'körläge: gas (även farthållare), rullar (gasen släppt, bränsle på), motorbroms (bränsle av), '
                  'broms (skattad: minst 0,3 m/s² mer inbromsning än rullmodellen), stilla, okänd'),
    'eAero': ('J/kg', 'energi till luftmotstånd under intervallet, per kg bil'),
    'eRoll': ('J/kg', 'energi till rullmotstånd och motorns friktion (A)'),
    'ePot': ('J/kg', 'ändring i lägesenergi'),
    'eKin': ('J/kg', 'ändring i rörelseenergi'),
    'eBrake': ('J/kg', 'energi som bromsarna tog (skattad: inbromsning utöver rullmodellen)'),
    'clock': ('', 'lokal klocktid'),
}
