"""Läser körloggar från Bromsfri körning till tabeller (pandas).

En logg (JSON, ev. gzip) blir ett Run-objekt med tabellerna

    samples   en rad per sekund (GPS-takt), appens egna kolumner
    frame     samples + härledda kolumner (sträcka, acceleration, läge, bränsle …)
    obd       rådata från bilen, ca 4 Hz
    slow      övriga OBD-värden (olja, lambda, spänning …), brett format
    motion    accelerometer och gyro, ca 60 Hz
    gps       rådata från GPS
    compass   kompasskurs
    events    händelser (rullningar, släpp, kurvor, pauser …)

Tid: alla tabeller har kolumnen t = sekunder sedan loggens första mätpunkt
(loggens klocka, som är GPS-positionernas tidsstämplar). Rådatan har sin egen
nollpunkt i filen; den räknas om här (Run.raw_offset). Motion, kompass och
OBD stämplas med telefonens klocka och GPS med positionens tidsstämpel, så
mellan dem kan det skilja någon sekund – kommandot `lag` mäter det.
"""
from __future__ import annotations

import gzip
import json
import os
import re
from collections import Counter
from functools import cached_property
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
TZ = ZoneInfo(os.environ.get('BROMSFRI_TZ', 'Europe/Stockholm'))
G = 9.81

RAW_NUMERIC = ('motion', 'gps', 'compass', 'obd', 'obdx')


def default_log_dir() -> Path:
    """Var loggarna ligger: $BROMSFRI_LOGGAR, annars ../bromsfri-loggar bredvid repot."""
    env = os.environ.get('BROMSFRI_LOGGAR')
    if env:
        return Path(env)
    return REPO.parent / 'bromsfri-loggar'


def pid_names() -> dict[int, str]:
    """Namnen på övriga OBD-värden, lästa ur appens egen tabell (js/obd.js)."""
    try:
        txt = (REPO / 'js' / 'obd.js').read_text(encoding='utf-8')
    except OSError:
        return {}
    return {int(m[1], 16): m[2] for m in re.finditer(r"0x([0-9a-f]{2}):\s*\['(\w+)'", txt)}


def _read_json(path: Path) -> dict:
    raw = Path(path).read_bytes()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    return json.loads(raw)


def _numeric_table(tab: dict | None) -> pd.DataFrame:
    fields = (tab or {}).get('fields') or []
    rows = (tab or {}).get('rows') or []
    if not rows:
        return pd.DataFrame(columns=fields, dtype=float)
    n = len(fields)
    if any(len(r) != n for r in rows):
        rows = [list(r) + [None] * (n - len(r)) if len(r) < n else r[:n] for r in rows]
    return pd.DataFrame(np.array(rows, dtype=float), columns=fields)


class Run:
    """En körlogg."""

    def __init__(self, path: str | Path, index: int | None = None):
        self.path = Path(path)
        self.index = index
        d = _read_json(self.path)
        self.d = d
        self.id: str = d.get('id') or self.path.stem
        self.kind: str = d.get('kind') or 'drive'
        self.variant = d.get('variant')
        self.started = pd.Timestamp(d['startedAt']) if d.get('startedAt') else pd.NaT
        self.ended = pd.Timestamp(d['endedAt']) if d.get('endedAt') else pd.NaT
        self.dest = d.get('dest') or None
        self.settings = d.get('settings') or {}
        self.model = d.get('model') or {}
        self.route = d.get('route') or {}
        self.stats = d.get('stats') or {}
        self.raw = d.get('raw') or {}
        self.events_raw: list[dict] = d.get('events') or []

    # ---- namn ----------------------------------------------------------
    @property
    def local_start(self):
        return self.started.tz_convert(TZ) if self.started is not pd.NaT else pd.NaT

    @property
    def dest_short(self) -> str:
        if not self.dest or not self.dest.get('name'):
            return 'utan rutt' if self.kind == 'free' else self.kind
        return self.dest['name'].split(',')[0]

    @property
    def label(self) -> str:
        """Kort namn för diagram och tabeller: '3 · 9/12 20:32 Storgatan'."""
        ls = self.local_start
        when = f'{ls.day}/{ls.month} {ls:%H:%M}' if ls is not pd.NaT else '?'
        pre = f'{self.index} · ' if self.index else ''
        return f'{pre}{when} {self.dest_short}'

    def __repr__(self):
        return f'<Run {self.label}>'

    # ---- tabeller ------------------------------------------------------
    @cached_property
    def samples(self) -> pd.DataFrame:
        tab = self.d.get('samples') or {}
        fields = tab.get('fields') or []
        n = len(fields)
        rows = [list(r) + [None] * (n - len(r)) for r in tab.get('rows') or []]
        df = pd.DataFrame(rows, columns=fields)
        for c in df.columns:
            if c not in ('mode', 'other'):
                df[c] = pd.to_numeric(df[c], errors='coerce')
        return df

    @cached_property
    def raw_offset(self) -> float:
        """Rådatans tid vid loggens t = 0 (s). Hittas genom att samma GPS-position finns i båda."""
        gps = _numeric_table(self.raw.get('gps'))
        s = self.samples
        if gps.empty or s.empty or 'lat' not in s:
            return 0.0
        by_pos: dict[tuple, list[float]] = {}
        for t, la, lo in zip(gps.t, gps.lat, gps.lon):
            if np.isfinite(la):
                by_pos.setdefault((round(la, 6), round(lo, 6)), []).append(t)
        votes: Counter = Counter()
        for t, la, lo in zip(s.t, s.lat, s.lon):
            if not np.isfinite(la):
                continue
            for tr in by_pos.get((round(la, 6), round(lo, 6)), ()):
                votes[round(tr - t, 1)] += 1
        if not votes:
            return float(gps.t.iloc[0] - s.t.iloc[0])
        return float(votes.most_common(1)[0][0])

    def _raw(self, name: str) -> pd.DataFrame:
        df = _numeric_table(self.raw.get(name))
        if not df.empty:
            df.insert(1, 't_raw', df['t'])
            df['t'] = df['t'] - self.raw_offset
        return df

    @cached_property
    def motion(self) -> pd.DataFrame:
        """ax, ay, az = acceleration utan tyngdkraft (m/s²); gx, gy, gz = med tyngdkraft;
        alpha, beta, gamma = gyrots rotationshastighet (grader/s)."""
        return self._raw('motion')

    @cached_property
    def gps(self) -> pd.DataFrame:
        return self._raw('gps')

    @cached_property
    def compass(self) -> pd.DataFrame:
        return self._raw('compass')

    @cached_property
    def obd(self) -> pd.DataFrame:
        return self._raw('obd')

    @cached_property
    def obdx(self) -> pd.DataFrame:
        df = self._raw('obdx')
        if not df.empty:
            names = pid_names()
            df['name'] = [names.get(int(p), f'pid{int(p)}') for p in df.pid]
        return df

    @cached_property
    def slow(self) -> pd.DataFrame:
        """Övriga OBD-värden i brett format: en rad per avläsning, en kolumn per värde."""
        x = self.obdx
        if not x.empty and x['value'].notna().any():
            x = x[x['value'].notna()]
            w = x.pivot_table(index='t', columns='name', values='value', aggfunc='last').reset_index()
            w.columns.name = None
            return w
        # Loggar utan rådata: värdena finns i samples.other
        s = self.samples
        if 'other' not in s or s.other.isna().all():
            return pd.DataFrame(columns=['t'])
        recs = [{'t': t, **o} for t, o in zip(s.t, s.other) if isinstance(o, dict)]
        return pd.DataFrame(recs)

    def slow_at(self, names: list[str] | None = None) -> pd.DataFrame:
        """Övriga OBD-värden på samples tidsaxel (senast lästa värde, högst 3 min gammalt)."""
        w = self.slow
        out = pd.DataFrame({'t': self.samples.t})
        for c in (names or [c for c in w.columns if c != 't']):
            if c not in w:
                out[c] = np.nan
                continue
            col = w[['t', c]].dropna()
            if col.empty or not np.issubdtype(col[c].dtype, np.number):
                out[c] = np.nan
                continue
            i = np.searchsorted(col.t.values, out.t.values, side='right') - 1
            v = np.where(i >= 0, col[c].values[np.clip(i, 0, None)], np.nan)
            age = out.t.values - col.t.values[np.clip(i, 0, None)]
            out[c] = np.where((i >= 0) & (age <= 180), v, np.nan)
        return out

    @cached_property
    def events(self) -> pd.DataFrame:
        flat = [{k: v for k, v in e.items() if not isinstance(v, (dict, list))} for e in self.events_raw]
        df = pd.DataFrame(flat)
        if df.empty:
            return pd.DataFrame(columns=['t', 'type'])
        return df

    def ev(self, type_: str) -> pd.DataFrame:
        """Händelser av en typ, utan tomma kolumner."""
        e = self.events
        e = e[e.type == type_]
        return e.dropna(axis=1, how='all').reset_index(drop=True)

    @cached_property
    def elevation_profile(self) -> pd.DataFrame:
        """Höjdprofilen efter körningen (utjämnad): m (körd sträcka), h, sd, lat, lon."""
        prof = None
        for e in self.events_raw:
            if e.get('type') == 'elevation' and e.get('profile'):
                prof = e['profile']
        if not prof:
            return pd.DataFrame(columns=['m', 'h', 'sd', 'lat', 'lon'])
        rows = [list(p) + [None] * (5 - len(p)) for p in prof]
        return pd.DataFrame(np.array(rows, dtype=float), columns=['m', 'h', 'sd', 'lat', 'lon'])

    @cached_property
    def api(self) -> list[dict]:
        return self.raw.get('api') or []

    # ---- tid -----------------------------------------------------------
    @cached_property
    def epoch0(self) -> float:
        """Unix-tid (s) vid loggens t = 0."""
        guess = self.started.timestamp() + self.raw_offset if self.started is not pd.NaT else np.nan
        st = self.stats.get('startT')
        if st and (not np.isfinite(guess) or abs(st - guess) < 5):
            return float(st)
        return float(guess)

    def clock(self, t):
        """Lokal klocktid för t (s sedan start)."""
        return pd.to_datetime(self.epoch0 + np.asarray(t, dtype=float), unit='s', utc=True).tz_convert(TZ)

    @property
    def duration(self) -> float:
        s = self.samples
        return float(s.t.iloc[-1] - s.t.iloc[0]) if len(s) > 1 else 0.0

    @property
    def usable(self) -> bool:
        """Har loggen nog med mätpunkter för analys?"""
        return len(self.samples) >= 60

    @property
    def has_obd(self) -> bool:
        return not self.obd.empty or ('obdKmh' in self.samples and self.samples.obdKmh.notna().any())

    # ---- härlett -------------------------------------------------------
    @cached_property
    def frame(self) -> pd.DataFrame:
        from .frame import build_frame
        return build_frame(self)

    def at(self, table: pd.DataFrame, cols: list[str], t=None) -> pd.DataFrame:
        """Kolumner ur en annan tabell, interpolerade till t (standard: samples.t)."""
        t = self.samples.t.values if t is None else np.asarray(t, dtype=float)
        out = pd.DataFrame({'t': t})
        for c in cols:
            ok = table[c].notna() & table['t'].notna()
            out[c] = np.interp(t, table.t[ok], table[c][ok], left=np.nan, right=np.nan) if ok.sum() > 1 else np.nan
        return out


def find_logs(log_dir: str | Path | None = None) -> list[Path]:
    d = Path(log_dir) if log_dir else default_log_dir()
    if d.is_file():
        return [d]
    if not d.is_dir():
        return []
    return sorted(p for p in d.iterdir() if p.name.endswith(('.json', '.json.gz')) and not p.name.startswith('.'))


def load_all(log_dir: str | Path | None = None) -> list[Run]:
    """Alla loggar i mappen, äldst först, numrerade från 1."""
    runs = []
    for p in find_logs(log_dir):
        try:
            r = Run(p)
        except (ValueError, KeyError, OSError) as e:
            print(f'! kunde inte läsa {p.name}: {e}')
            continue
        if r.d.get('app') not in (None, 'bromsfri-korning') and 'samples' not in r.d:
            continue
        runs.append(r)
    runs.sort(key=lambda r: (r.started if r.started is not pd.NaT else pd.Timestamp(0, tz='UTC'), r.id))
    for i, r in enumerate(runs, 1):
        r.index = i
    return runs


def select(runs: list[Run], selectors: list[str] | None, usable_only: bool = True) -> list[Run]:
    """Väljer körningar: nummer (3), intervall (3-5), del av id/mål/filnamn, eller alla.

    Utan val, eller med 'alla', ges alla körningar som har nog med data
    (minst en minut); korta loggar måste pekas ut med nummer.
    """
    if not selectors or any(s.lower() in ('alla', 'all') for s in selectors):
        return [r for r in runs if r.usable or not usable_only]
    out: list[Run] = []
    for sel in selectors:
        hit: list[Run] = []
        m = re.fullmatch(r'(\d+)-(\d+)', sel)
        if sel.isdigit():
            hit = [r for r in runs if r.index == int(sel)]
        elif m:
            hit = [r for r in runs if int(m[1]) <= r.index <= int(m[2])]
        else:
            low = sel.lower()
            hit = [r for r in runs if low in r.id.lower() or low in r.path.name.lower()
                   or low in (r.dest or {}).get('name', '').lower()]
        if not hit:
            raise SystemExit(f'Ingen körning matchar "{sel}". Kör `list` för att se vilka som finns.')
        out += [r for r in hit if r not in out]
    return out
