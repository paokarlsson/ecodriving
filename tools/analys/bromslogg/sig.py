"""Signalhjälp: jämn sampling, spektrogram, tidsförskjutning, robusta mått."""
from __future__ import annotations

import numpy as np
import pandas as pd


def uniform(t, x, fs: float, t0: float | None = None, t1: float | None = None, max_gap: float = 0.5):
    """Lägger x(t) på ett jämnt tidsnät med fs Hz. Hål längre än max_gap s blir NaN.

    Ger (tu, xu).
    """
    t = np.asarray(t, dtype=float)
    x = np.asarray(x, dtype=float)
    ok = np.isfinite(t) & np.isfinite(x)
    t, x = t[ok], x[ok]
    if len(t) < 2:
        return np.array([]), np.array([])
    order = np.argsort(t, kind='stable')
    t, x = t[order], x[order]
    t0 = t[0] if t0 is None else t0
    t1 = t[-1] if t1 is None else t1
    tu = np.arange(t0, t1, 1.0 / fs)
    xu = np.interp(tu, t, x, left=np.nan, right=np.nan)
    i = np.clip(np.searchsorted(t, tu), 1, len(t) - 1)
    xu[(t[i] - t[i - 1]) > max_gap] = np.nan
    return tu, xu


def stft(x, fs: float, nper: int = 256, step: int | None = None):
    """Spektrogram med Hann-fönster. Ger (f, t, P) där P[f, t] är effekt (amplitud² per fönster).

    Fönster med NaN blir NaN.
    """
    x = np.asarray(x, dtype=float)
    step = step or nper // 4
    if len(x) < nper:
        return np.array([]), np.array([]), np.zeros((0, 0))
    idx = np.arange(0, len(x) - nper + 1, step)
    win = np.hanning(nper)
    frames = np.stack([x[i:i + nper] for i in idx])
    bad = ~np.isfinite(frames).all(axis=1)
    frames = np.where(np.isfinite(frames), frames, 0.0)
    frames = (frames - frames.mean(axis=1, keepdims=True)) * win
    spec = np.abs(np.fft.rfft(frames, axis=1)) ** 2 / (win ** 2).sum()
    spec[bad] = np.nan
    f = np.fft.rfftfreq(nper, 1.0 / fs)
    t = (idx + nper / 2) / fs
    return f, t, spec.T


def fold(freq, fs: float):
    """Var en frekvens över halva samplingsfrekvensen hamnar i spektrumet (vikning)."""
    freq = np.asarray(freq, dtype=float)
    return np.abs(freq - fs * np.round(freq / fs))


def xcorr_lag(t1, x1, t2, x2, max_lag: float = 5.0, fs: float = 10.0):
    """Hur många sekunder x2 kommer efter x1 (positivt = x2 är sen), och korrelationen där.

    Båda läggs på ett gemensamt nät, skillnaderna (inte nivåerna) jämförs.
    """
    a0, a1 = max(np.nanmin(t1), np.nanmin(t2)), min(np.nanmax(t1), np.nanmax(t2))
    if not np.isfinite(a0) or a1 - a0 < 4 * max_lag:
        return np.nan, np.nan
    tu, a = uniform(t1, x1, fs, a0, a1, max_gap=3)
    _, b = uniform(t2, x2, fs, a0, a1, max_gap=3)
    n = min(len(a), len(b))
    a, b = np.gradient(a[:n]), np.gradient(b[:n])
    w = int(fs)                                  # 1 s utjämning: båda signalerna är hackiga
    a = pd.Series(a).rolling(w, center=True, min_periods=1).mean().values
    b = pd.Series(b).rolling(w, center=True, min_periods=1).mean().values
    m = int(max_lag * fs)
    lags = np.arange(-m, m + 1)
    cc = np.full(len(lags), np.nan)
    for j, L in enumerate(lags):
        if L >= 0:
            u, v = a[:n - L], b[L:]
        else:
            u, v = a[-L:], b[:n + L]
        ok = np.isfinite(u) & np.isfinite(v)
        if ok.sum() > 50 and u[ok].std() > 0 and v[ok].std() > 0:
            cc[j] = np.corrcoef(u[ok], v[ok])[0, 1]
    if not np.isfinite(cc).any():
        return np.nan, np.nan
    j = int(np.nanargmax(cc))
    lag = lags[j] / fs
    if 0 < j < len(cc) - 1 and np.isfinite(cc[j - 1]) and np.isfinite(cc[j + 1]):
        den = cc[j - 1] - 2 * cc[j] + cc[j + 1]
        if den < 0:
            lag += 0.5 * (cc[j - 1] - cc[j + 1]) / den / fs
    return float(lag), float(cc[j])


def lag_on_grid(ref, x, fs: float, max_lag: float = 2.5, min_n: int = 200):
    """Hur många sekunder x kommer efter ref (positivt = x är sen), och korrelationen där.

    Båda ligger redan på samma jämna nät med fs Hz. Toppen förfinas med en parabel, så att
    svaret blir finare än ett steg i nätet.
    """
    ref, x = np.asarray(ref, float), np.asarray(x, float)
    m = int(round(max_lag * fs))
    lags = np.arange(-m, m + 1)
    n = len(ref)
    cc = np.full(len(lags), np.nan)
    for j, L in enumerate(lags):
        u, v = (ref[:n - L], x[L:]) if L >= 0 else (ref[-L:], x[:n + L])
        ok = np.isfinite(u) & np.isfinite(v)
        if ok.sum() > min_n and u[ok].std() > 0 and v[ok].std() > 0:
            cc[j] = np.corrcoef(u[ok], v[ok])[0, 1]
    if not np.isfinite(cc).any():
        return np.nan, np.nan
    j = int(np.nanargmax(cc))
    if j in (0, len(cc) - 1):
        return np.nan, float(cc[j])                 # toppen ligger i kanten: ingen säker fördröjning
    lag = float(lags[j])
    if np.isfinite(cc[j - 1]) and np.isfinite(cc[j + 1]):
        den = cc[j - 1] - 2 * cc[j] + cc[j + 1]
        if den < 0:
            lag += 0.5 * (cc[j - 1] - cc[j + 1]) / den
    return lag / fs, float(cc[j])


def mad(x) -> float:
    x = np.asarray(x, dtype=float)
    x = x[np.isfinite(x)]
    if len(x) == 0:
        return np.nan
    return float(np.median(np.abs(x - np.median(x))) * 1.4826)


def robust_z(x):
    """Avvikelse från medianen i robusta standardavvikelser."""
    x = np.asarray(x, dtype=float)
    med = np.nanmedian(x)
    s = mad(x)
    if not np.isfinite(s) or s == 0:
        s = np.nanstd(x) or 1.0
    return (x - med) / s


def rate_stats(t) -> dict:
    """Samplingstakt och hål för en tidskolumn."""
    t = np.asarray(t, dtype=float)
    t = t[np.isfinite(t)]
    if len(t) < 3:
        return {'n': len(t), 'hz': np.nan, 'dtMed': np.nan, 'dtP99': np.nan, 'dtMax': np.nan, 'holes': 0}
    dt = np.diff(t)
    med = float(np.median(dt))
    return {'n': len(t), 'hz': 1 / med if med > 0 else np.nan, 'dtMed': med,
            'dtP99': float(np.percentile(dt, 99)), 'dtMax': float(dt.max()),
            'holes': int((dt > max(5 * med, 1.0)).sum())}


def gravity(motion: pd.DataFrame):
    """Tyngdkraftens riktning i telefonens axlar (m/s²): acceleration med tyngdkraft minus utan."""
    return (motion.gx - motion.ax).values, (motion.gy - motion.ay).values, (motion.gz - motion.az).values


def vertical_accel(motion: pd.DataFrame) -> np.ndarray:
    """Accelerationen längs lodlinjen (m/s², utan tyngdkraft), oavsett hur telefonen sitter."""
    gx, gy, gz = gravity(motion)
    # Tyngdkraftens riktning ändras långsamt: jämna ut över ca 2 s
    n = 121
    sm = lambda v: pd.Series(v).rolling(n, center=True, min_periods=1).mean().values
    gx, gy, gz = sm(gx), sm(gy), sm(gz)
    norm = np.sqrt(gx * gx + gy * gy + gz * gz)
    norm[norm == 0] = np.nan
    return (motion.ax.values * gx + motion.ay.values * gy + motion.az.values * gz) / norm
