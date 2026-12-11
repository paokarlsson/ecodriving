"""Geometri: plan projektion, projektion på ett spår, solhöjd."""
from __future__ import annotations

import math

import numpy as np

R_EARTH = 6371000.0


def to_xy(lat, lon, lat0=None, lon0=None):
    """Lat/lon → meter i ett lokalt plan (öst, norr)."""
    lat = np.asarray(lat, dtype=float)
    lon = np.asarray(lon, dtype=float)
    if lat0 is None:
        lat0 = np.nanmean(lat)
    if lon0 is None:
        lon0 = np.nanmean(lon)
    x = np.radians(lon - lon0) * R_EARTH * math.cos(math.radians(lat0))
    y = np.radians(lat - lat0) * R_EARTH
    return x, y


def path_length(x, y):
    """Sträcka längs ett spår (m), en per punkt."""
    d = np.hypot(np.diff(x), np.diff(y))
    return np.concatenate([[0.0], np.cumsum(np.nan_to_num(d))])


def bearing(x, y):
    """Riktning (grader, 0 = norr) för varje punkt på ett spår."""
    dx = np.gradient(x)
    dy = np.gradient(y)
    return np.degrees(np.arctan2(dx, dy)) % 360


def angle_diff(a, b):
    """Minsta skillnad mellan två riktningar (grader, 0–180)."""
    return np.abs((np.asarray(a) - np.asarray(b) + 180) % 360 - 180)


def project_onto(track_x, track_y, px, py, window: int = 60, max_jump_m: float = 80.0):
    """Projicerar punkter på ett spår.

    Ger (pos, cross): sträcka längs spåret (m) och avstånd från det (m) för
    varje punkt. Punkterna antas komma i körordning: sökningen börjar nära
    förra träffen och går över hela spåret först när den tappar det.
    """
    tx = np.asarray(track_x, dtype=float)
    ty = np.asarray(track_y, dtype=float)
    dist = path_length(tx, ty)
    ax, ay = tx[:-1], ty[:-1]
    bx, by = tx[1:], ty[1:]
    ux, uy = bx - ax, by - ay
    seg2 = np.maximum(ux * ux + uy * uy, 1e-9)
    n = len(px)
    pos = np.full(n, np.nan)
    cross = np.full(n, np.nan)
    last = None

    def best(i0, i1, x, y):
        f = np.clip(((x - ax[i0:i1]) * ux[i0:i1] + (y - ay[i0:i1]) * uy[i0:i1]) / seg2[i0:i1], 0, 1)
        d = np.hypot(ax[i0:i1] + f * ux[i0:i1] - x, ay[i0:i1] + f * uy[i0:i1] - y)
        k = int(np.argmin(d))
        return i0 + k, f[k], d[k]

    for i in range(n):
        x, y = px[i], py[i]
        if not (np.isfinite(x) and np.isfinite(y)) or len(ax) == 0:
            continue
        hit = None
        if last is not None:
            i0, i1 = max(0, last - 5), min(len(ax), last + window)
            hit = best(i0, i1, x, y)
            if hit[2] > max_jump_m:
                hit = None
        if hit is None:
            hit = best(0, len(ax), x, y)
        k, f, d = hit
        last = k
        pos[i] = dist[k] + f * math.sqrt(seg2[k])
        cross[i] = d
    return pos, cross


def sun_elevation(epoch_s: float, lat: float, lon: float) -> float:
    """Solens höjd över horisonten (grader). Enkel formel, fel under en grad."""
    d = epoch_s / 86400.0 - 10957.5          # dagar sedan J2000.0
    g = math.radians((357.529 + 0.98560028 * d) % 360)
    q = (280.459 + 0.98564736 * d) % 360
    L = math.radians((q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g)) % 360)
    e = math.radians(23.439 - 0.00000036 * d)
    ra = math.atan2(math.cos(e) * math.sin(L), math.cos(L))
    dec = math.asin(math.sin(e) * math.sin(L))
    gmst = (18.697374558 + 24.06570982441908 * d) % 24
    ha = math.radians((gmst * 15 + lon) % 360) - ra
    la = math.radians(lat)
    return math.degrees(math.asin(math.sin(la) * math.sin(dec) + math.cos(la) * math.cos(dec) * math.cos(ha)))


def light_label(elev_deg: float) -> str:
    """Dagsljus, skymning eller mörker efter solhöjden."""
    if not np.isfinite(elev_deg):
        return '?'
    if elev_deg > 0:
        return 'dagsljus'
    if elev_deg > -6:
        return 'skymning'
    return 'mörker'
