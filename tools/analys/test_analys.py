"""Test av analysverktyget mot påhittade loggar.

Loggarna byggs här, av en enkel simulerad bil på en påhittad väg. Inga riktiga
körningar används: de innehåller positioner och hör inte hemma i repot.

    python3 -m unittest discover -s tools/analys -p 'test_*.py'
"""
from __future__ import annotations

import contextlib
import io
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bromslogg import cli, derive, load  # noqa: E402
from bromslogg.commands import car, city, fuel, grip, quality, vibration  # noqa: E402

A, C, G = 0.30, 2.4e-4, 9.81          # bilens sanna rullmodell
WHEEL = 1.95                           # hjulets omkrets (m)
OFFSET = 2.0                           # rådatans klocka går 2 s före loggens
LAT0, LON0 = 60.0, 15.0                # en påhittad plats
TANK_L = 50.0


def _path(s: float):
    """Vägen: 2,5 km rakt norrut, en högerkurva med 60 m radie, sedan österut. Ger x, y, kurs (grader), krökning."""
    straight, r = 2500.0, 60.0
    arc = r * math.pi / 2
    if s <= straight:
        return 0.0, s, 0.0, 0.0
    if s <= straight + arc:
        th = (s - straight) / r
        return r * (1 - math.cos(th)), straight + r * math.sin(th), math.degrees(th), 1 / r
    return r + (s - straight - arc), straight + r, 90.0, 0.0


def _height(s: float) -> float:
    return 300.0 + 6.0 * math.sin(s / 350.0)


def make_log(seed: int, start_iso: str, scale: float = 1.0, refuel: bool = False, level0: float = 60.0) -> dict:
    rng = np.random.default_rng(seed)
    dt = 0.25
    # Körplanen: (läge, målfart km/h eller sekunder)
    plan = [('still', 6), ('acc', 70), ('cruise', 45), ('coastcut', 42), ('pedal', 25), ('coast', 12), ('brake', 0), ('light', 22),
            ('acc', 52), ('pedal', 35), ('coastcut', 31), ('pedal', 15), ('coastcut', 24), ('pedal', 12), ('coast', 10), ('brake', 0), ('still', 8),
            ('acc', 62), ('cruise', 30), ('coastcut', 38), ('pedal', 14), ('coastcut', 27), ('brake', 0), ('still', 12)]
    t = s = v = 0.0
    fuel = brake_e = 0.0
    rows, obd, events = [], [], []
    stop_pos = None
    coasts = []
    step_i = 0
    phase_t0, phase_v0 = 0.0, 0.0
    mode, arg = plan[0]
    level = level0
    while step_i < len(plan):
        mode, arg = plan[step_i]
        grade = (_height(s + 5) - _height(s - 5)) / 10
        decel = A + C * v * v + G * grade
        target = arg * scale / 3.6
        pedal, cruise, cut, gas = 0.0, 0, 0, 0
        done = False
        if mode in ('still', 'light'):
            a = 0.0
            v = 0.0
            done = t - phase_t0 >= arg
        elif mode == 'acc':
            a = 1.1
            pedal, gas = 45.0, 1
            done = v >= target
        elif mode in ('cruise', 'pedal'):
            a = 0.0
            gas = 1
            cruise = 1 if mode == 'cruise' else 0
            pedal = 0.0 if cruise else 12.0 + 6 * decel + rng.normal(0, 0.4)
            done = t - phase_t0 >= arg
        elif mode in ('coast', 'coastcut'):
            a = -decel if mode == 'coastcut' else -(decel - 0.15)        # med bränslet på drar motorn lite
            cut = 1 if mode == 'coastcut' else 0
            done = (v <= target) if mode == 'coastcut' else (t - phase_t0 >= arg)
        else:                                                           # brake
            a = -2.2
            done = v <= 0.3
        if mode in ('still', 'light') or gas == 0:
            lh = 0.0 if cut else 0.9
        else:
            lh = 0.9 + 0.5 * max(0.0, a + decel) * v
        kmh = v * 3.6
        ratio = 100 if kmh < 20 else 60 if kmh < 35 else 40 if kmh < 55 else 30
        rpm = max(800.0, ratio * kmh)
        x, y, hd, curv = _path(s)
        lat = LAT0 + y / 111320.0
        lon = LON0 + x / (111320.0 * math.cos(math.radians(LAT0)))
        side = v * v * curv
        if refuel and mode == 'light' and t - phase_t0 > 10:
            level = level0 + 35.0
        rec = dict(t=t, s=s, v=v, a=a, lat=lat, lon=lon, hd=hd, side=side, pedal=max(0.0, pedal), cruise=cruise, cut=cut, gas=gas,
                   lh=lh, rpm=rpm, grade=grade, mode=mode, level=level - fuel / TANK_L * 100)
        rows.append(rec)
        fuel += lh * dt / 3600
        if mode == 'brake':
            brake_e += (-a - decel) * v * dt                           # J per kg som bromsarna tar
        if done:
            if mode in ('coast', 'coastcut'):
                coasts.append((phase_t0, t, phase_v0, v, mode))
            if mode == 'light':
                stop_pos = (lat, lon)
            step_i += 1
            phase_t0, phase_v0 = t + dt, v
        v = max(0.0, v + a * dt)
        s += v * dt
        t += dt
    n = len(rows)
    sec = rows[::4]                                                    # en mätpunkt per sekund

    def r6(x):
        return round(x, 6)

    fields = ['t', 's', 'lat', 'lon', 'kmh', 'acc', 'mode', 'limit', 'g', 'side', 'rel', 'alt', 'pedal', 'rpm', 'obdKmh', 'heading', 'lonG',
              'coastAdj', 'pedalRaw', 'gas', 'fuelLh', 'maf', 'fuelCut', 'coolant', 'load', 'cruise', 'fuelL100', 'altFused', 'gradeObd', 'other']
    samples = []
    for q in sec:
        kmh = q['v'] * 3.6
        app_mode = 'coasting' if q['mode'] in ('coast', 'coastcut') else 'approach' if q['mode'] == 'pedal' else 'free'
        samples.append([q['t'], round(q['s'], 1), r6(q['lat']), r6(q['lon']), round(kmh + rng.normal(0, 0.15), 2) if kmh > 0 else 0.0, 4, app_mode, 70,
                        round(abs(q['side']) / G, 3), round(q['side'] / G, 3), None, round(_height(q['s']) + 30, 1), round(q['pedal'], 1),
                        round(q['rpm']), round(kmh), round(q['hd'], 1), round(q['a'] / G, 3), 0, round(q['pedal'] * 0.4 + 4, 2), q['gas'],
                        round(q['lh'], 2), round(q['lh'] * 745 * 14.7 / 3600 / 14.7, 2), q['cut'], round(min(82, 38 + q['t'] * 0.12)),
                        round(20 + q['pedal']), q['cruise'], None, round(_height(q['s']), 1), round(q['grade'] * 100, 2), None])
    gps = [[q['t'] + OFFSET, r6(q['lat']), r6(q['lon']), round(_height(q['s']) + 30, 1), 4, 6, round(q['v'], 2), round(q['hd'], 1), q['t'] + OFFSET + 0.2] for q in sec]
    obd = [[q['t'] + OFFSET + 0.1, round(q['v'] * 3.6), round(q['rpm'], 1), round(q['pedal'], 2), round(q['pedal'] * 0.4 + 4, 2),
            round(q['lh'] * 745 / 3600, 2), round(q['lh'], 3), q['cut'], 0 if q['gas'] else 1, None, q['cruise']] for q in rows]
    # Rörelsesensorer, 60 gånger per sekund: telefonen ligger plant (tyngdkraften längs z)
    tm = np.arange(0, rows[-1]['t'], 1 / 60)
    tv = np.array([q['t'] for q in rows])
    vv = np.interp(tm, tv, [q['v'] for q in rows])
    aa = np.interp(tm, tv, [q['a'] for q in rows])
    ss = np.interp(tm, tv, [q['side'] for q in rows])
    turns = np.cumsum(vv / WHEEL) / 60
    az = rng.normal(0, 1, len(tm)) * (0.03 + 0.012 * vv) + 0.25 * np.sin(2 * np.pi * turns) * (vv > 3)
    yaw = np.degrees(np.where(vv > 0.5, ss / np.maximum(vv, 0.5), 0.0))      # bilens vridning (grader/s), kring z = alpha
    motion = [[round(float(a_), 4) for a_ in (t_ + OFFSET, ax_, ay_, az_, ax_, ay_, az_ + G, w_ + 0.2 * g1, 0.2 * g2, 0.2 * g3)]
              for t_, ax_, ay_, az_, w_, g1, g2, g3 in zip(tm, aa, ss, az, yaw, *rng.normal(0, 1, (3, len(tm))))]
    compass = [[q['t'] + OFFSET, (q['hd'] + 20) % 360] for q in rows[::2]]
    pid = {name: p for p, name in load.pid_names().items()}
    obdx = []
    for q in sec[::5]:
        slow = {'coolantC': min(82, 38 + q['t'] * 0.12), 'ambientC': -4.0, 'baroKpa': 97.0, 'moduleV': 14.1, 'fuelLevelPct': q['level'],
                'runTimeS': 120 + q['t'], 'clearedDistKm': 1000 + q['s'] / 1000, 'oilC': min(85, 30 + q['t'] * 0.1), 'stft1Pct': 0.5,
                'ltft1Pct': 2.0, 'loadPct': 20 + q['pedal'], 'timingDeg': 12.0, 'warmups': 9}
        for name, val in slow.items():
            if name in pid:
                obdx.append([q['t'] + OFFSET + 0.2, pid[name], round(val, 2), None, None, None, None])
    # Händelser
    for k, (c0, c1, v0, v1, kind) in enumerate(coasts):
        vm = (v0 + v1) / 2
        target_s = round(float(np.interp(c1, tv, [q['s'] for q in rows])))
        events.append({'t': c0, 'type': 'release', 's': float(np.interp(c0, tv, [q['s'] for q in rows])), 'kmh': v0 * 3.6, 'kind': 'curve',
                       'targetS': target_s, 'targetKmh': v1 * 3.6, 'late': False, 'brakeNeeded': False})
        events.append({'t': c0 + 0.5, 'type': 'follow', 'followed': True, 'kind': 'curve', 'targetS': target_s, 'afterS': 0.5, 'byPedal': True})
        events.append({'t': c1, 'type': 'reached', 's': float(target_s), 'kmh': v1 * 3.6 + 1.0, 'kind': 'curve', 'targetS': target_s,
                       'targetKmh': v1 * 3.6})
        ok = kind == 'coastcut'
        events.append({'t': c1, 'type': 'coast', 's': float(target_s), 'durS': c1 - c0, 'fromKmh': v0 * 3.6, 'toKmh': v1 * 3.6, 'end': 'gas',
                       'points': 3, 'meanA': A + C * vm * vm + rng.normal(0, 0.01) - (0 if ok else 0.15), 'resid': rng.normal(0, 0.01),
                       'accepted': ok, 'reason': None if ok else 'för liten fartminskning', 'learned': ok, 'fromSignal': True, 'pedalOk': True})
        events.append({'t': c0 + 3, 'type': 'liveCoast', 'dA': 0.01, 'measured': A + C * vm * vm, 'predicted': A + C * vm * vm - 0.02})
        events.append({'t': c1, 'type': 'saved', 'distM': vm * (c1 - c0), 'v0Kmh': round(v0 * 3.6), 'usedL': 0.0, 'altL': 0.004,
                       'savedL': 0.004, 'signal': True, 'kind': None, 'reason': 'coast', 'grade': 0.0})
    bend_t = float(np.interp(2500 + 47, [q['s'] for q in rows], tv))
    events.append({'t': bend_t, 'type': 'curve', 's': 2547, 'dir': 'right', 'radiusM': 60.0, 'radiusMeasM': 63.0, 'accPeakG': 0.1,
                   'plannedKmh': 50.0, 'maxKmh': 40.0, 'plannedG': 0.34, 'peakG': 0.21, 'gyroTurnDeg': 88.0, 'routeTurnDeg': 90.0,
                   'valid': True, 'reason': None, 'ask': False})
    events.append({'t': 2.0, 'type': 'pause', 's': 0.0, 'kmh': 0, 'reason': 'gps', 'acc': 40.0})
    events.append({'t': 4.0, 'type': 'resume', 's': 0.0, 'kmh': 0})
    prof = [[m, round(_height(m), 2), 0.5, r6(LAT0 + _path(m)[1] / 111320.0), r6(LON0 + _path(m)[0] / (111320.0 * math.cos(math.radians(LAT0))))]
            for m in range(0, int(rows[-1]['s']) + 30, 30)]
    events.append({'t': rows[-1]['t'], 'type': 'elevation', 'distM': rows[-1]['s'], 'points': len(prof), 'cells': 3, 'knownBefore': 0,
                   'mapCells': 3, 'biasEnd': 0.0, 'gpsGradeRms': 0.01, 'demOffsetM': -30.0, 'demGradeRms': 0.01, 'profile': prof})
    events.append({'t': rows[-1]['t'], 'type': 'arrived', 's': rows[-1]['s']})
    events.sort(key=lambda e: e['t'])
    way = {'type': 'way', 'id': 1, 'tags': {'highway': 'secondary', 'name': 'Testvägen', 'maxspeed': '70'},
           'geometry': [{'lat': LAT0 + m / 111320.0, 'lon': LON0} for m in range(0, 2501, 50)]}
    node = {'type': 'node', 'id': str(100 + seed), 'lat': str(stop_pos[0]), 'lon': str(stop_pos[1]), 'tags': {'highway': 'traffic_signals'}}
    import datetime as dtm
    start = dtm.datetime.fromisoformat(start_iso.replace('Z', '+00:00'))
    epoch = start.timestamp()
    return {
        'app': 'bromsfri-korning', 'version': 1, 'id': f'test{seed}', 'variant': 'full', 'kind': 'drive',
        'startedAt': start_iso, 'endedAt': (start + dtm.timedelta(seconds=rows[-1]['t'])).isoformat().replace('+00:00', 'Z'),
        'dest': {'name': 'Testmålet, Ingenstans', 'lat': prof[-1][3], 'lon': prof[-1][4]},
        'settings': {'marginS': 1.5, 'voice': True, 'aLat': 3.34, 'vehicle': {'kind': 'bil', 'weightT': None}},
        'model': {'A': 0.25, 'C': 3.0e-4, 'coastSegments': 5, 'source': 'learned'},
        'route': {'lengthM': round(rows[-1]['s']), 'limitCoverage': 80.0, 'osm': {}, 'warnings': [], 'targets': [], 'curves': []},
        'raw': {'motion': {'fields': ['t', 'ax', 'ay', 'az', 'gx', 'gy', 'gz', 'alpha', 'beta', 'gamma'], 'rows': motion},
                'gps': {'fields': ['t', 'lat', 'lon', 'alt', 'acc', 'altAcc', 'speed', 'heading', 'rx'], 'rows': gps},
                'compass': {'fields': ['t', 'heading'], 'rows': compass},
                'obd': {'fields': ['t', 'kmh', 'rpm', 'pedal', 'pedalRaw', 'maf', 'fuelLh', 'fuelCut', 'released', 'fuelLhCar', 'cruise'], 'rows': obd},
                'obdx': {'fields': ['t', 'pid', 'value', 'A', 'B', 'C', 'D'], 'rows': obdx},
                'api': [{'kind': 'osm', 'at': start_iso, 'data': {'stats': {'cells': 3, 'failed': 0, 'error': None}, 'elements': [way, node]}}]},
        'stats': {'signals': len(coasts), 'followed': len(coasts), 'late': 0, 'distance': rows[-1]['s'], 'startT': epoch + OFFSET,
                  'endT': epoch + OFFSET + rows[-1]['t'], 'curves': 1, 'coastFound': len(coasts), 'coastUsed': sum(c[4] == 'coastcut' for c in coasts),
                  'obd': {'reactMedianS': 0.5, 'fuelL': fuel, 'fuelPer100': fuel / rows[-1]['s'] * 1e5, 'fuelSavedL': 0.004 * len(coasts),
                          'fuelSavedSignalL': 0.004 * len(coasts)},
                  'modelAfter': {'A': 0.28, 'C': 2.6e-4, 'source': 'learned'}},
        'events': events,
        'samples': {'fields': fields, 'rows': samples},
        '_truth': {'fuelL': fuel, 'distM': rows[-1]['s'], 'n': n, 'brakeJkg': brake_e},
    }


# Varje kommando ska gå att köra utan fel. {N} byts mot en körnings nummer.
COMMANDS = """
list
list --allt
info 1
columns
events
events 1 --typ coast
trend -y l100,bromsKJtKm,pedalVändMin
relate -y l100 --minst 2
ideas spöket
plot 1 -y vKmh+limit,pedal,fuelLh --strip --events release,reached
plot 1 2 -x dist -y vKmh,fuelL,rough,gear,obd.rpm,slow.oilC,motion.vert
routes
compare 1 2 -y vKmh,pedal,roughMid
map 1 --color vKmh
map 1 2
map 1 --color state --events release
around -e release -y pedal,abs:jerk,d:vKmh
around -e state:broms -y vKmh --före 8 --efter 4
states
fuelmap
steady --varm 0
cold
energy --massa 1400
ghost
advice
coast
model
curves
quality
quality 1
lag
phone
phone 1
carlife
health
gears
mass
weather
spectrogram 1 --omkrets 1.95
vibration
wheel
driver
driver --per ljus
stops
places
places --efter stopp --perpassage
anomalies
skid
skid --osäkra --slir 0.5
skidfilm
sonify 1 --fart 40
""".strip().splitlines()


class AnalysTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = Path(cls.tmp.name)
        cls.logs = cls.dir / 'loggar'
        cls.logs.mkdir()
        cls.truth = []
        for i, (seed, start, scale, refuel) in enumerate([(1, '2026-01-10T08:00:00Z', 1.0, False), (2, '2026-01-11T15:30:00Z', 0.93, True)]):
            log = make_log(seed, start, scale, refuel)
            cls.truth.append(log.pop('_truth'))
            (cls.logs / f'test-{i + 1}.json').write_text(json.dumps(log), encoding='utf-8')
        cls.runs = load.load_all(cls.logs)
        derive.FLEET = [r for r in cls.runs if r.usable]

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def run_cmd(self, line: str) -> str:
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = cli.main(line.split() + ['--loggar', str(self.logs), '--ut', str(self.dir / 'ut')])
        self.assertEqual(code, 0, line)
        return buf.getvalue()

    def test_loader(self):
        self.assertEqual([r.index for r in self.runs], [1, 2])
        r = self.runs[0]
        self.assertTrue(r.usable)
        self.assertAlmostEqual(r.raw_offset, OFFSET, places=1)
        self.assertAlmostEqual(float(r.obd.t.iloc[0]), 0.1, places=1)          # rådatan ligger på loggens tidsaxel
        self.assertIn('fuelLevelPct', r.slow.columns)

    def test_frame(self):
        for r, truth in zip(self.runs, self.truth):
            f = r.frame
            self.assertAlmostEqual(float(f.fuelL.iloc[-1]), truth['fuelL'], delta=truth['fuelL'] * 0.02)
            self.assertAlmostEqual(float(f.dist.iloc[-1]), truth['distM'], delta=truth['distM'] * 0.02)
            states = set(f.state)
            for s in ('gas', 'rullar', 'motorbroms', 'broms', 'stilla'):
                self.assertIn(s, states)
            self.assertLess(abs(float(f.grade.abs().max())), 0.05)

    def test_fleet_model(self):
        m = derive.fit_model(derive.coast_points(self.runs))
        self.assertIsNotNone(m)
        self.assertAlmostEqual(m['A'], A, delta=0.05)
        self.assertAlmostEqual(m['C'], C, delta=1.2e-4)

    def test_braking_is_found_where_the_car_brakes(self):
        f = self.runs[0].frame
        hard = f[(f.a < -1.2) & (f.v > 3)]                                   # a är utjämnad över 3 s
        self.assertGreater(len(hard), 5)
        self.assertGreater((hard.state == 'broms').mean(), 0.8)
        calm = f[(f.state == 'broms') & (f.a > -0.5)]
        self.assertLess(len(calm), 4)                                        # rullning ska inte räknas som broms
        truth = self.truth[0]['brakeJkg']
        self.assertAlmostEqual(float(f.eBrake.sum()), truth, delta=truth * 0.25)

    def test_steady_speed_on_flat_road(self):
        # Den simulerade bilen drar 0,9 + 0,5·(A·v + C·v³) l/h på plan väg, och 0,5·g/3,6 ml per meter stigning.
        w, _ = fuel.gas_windows(self.runs, warm=0)
        c = fuel.fit_speed_curve(w)
        for kmh in (40, 50, 60):
            v = kmh / 3.6
            truth = 0.9 + 0.5 * (A * v + C * v ** 3)
            self.assertAlmostEqual(float(fuel.curve_lh(c, kmh)), truth, delta=truth * 0.06, msg=f'{kmh} km/h')
        self.assertAlmostEqual(c[3], 0.5 * G / 3.6, delta=0.25)          # stigning, ml per meter
        self.assertAlmostEqual(c[4], 0.5 * G / 3.6, delta=0.25)          # fartökning, ml per meter farthöjd
        st = fuel.steady_stretches(self.runs, warm=0)
        self.assertGreater(len(st), 4)

    def test_skid(self):
        # Ren körning: inget spinn, ingen låsning och ingen sladd, inte ens i kurvan
        for r in self.runs:
            d = grip.grip_signals(r)
            self.assertTrue(np.isfinite(d.beta).any(), 'gyrot ska kännas igen')
            ev = grip.skid_events(r, d)
            self.assertEqual(len(ev), 0, ev.to_string() if len(ev) else '')
        # Lägg in ett spinn (+10 km/h i 1,5 s med full gas) och en låsning (−6 km/h i 0,6 s i början av en inbromsning)
        log = make_log(1, '2026-01-10T08:00:00Z')
        log.pop('_truth')
        obd = log['raw']['obd']['rows']
        t_spin = next(o[0] for o in obd if o[1] >= 35 and o[3] > 40)
        t_lock = next(o[0] for i, o in enumerate(obd) if i > 4 and obd[i - 4][1] - o[1] >= 6 and o[3] == 0)
        for o in obd:
            if t_spin <= o[0] < t_spin + 1.5:
                o[1] += 10
                o[3] = 100.0
            if t_lock <= o[0] < t_lock + 0.6:
                o[1] -= 6
        path = self.dir / 'slir.json'
        path.write_text(json.dumps(log), encoding='utf-8')
        ev = grip.skid_events(load.Run(path, 9))
        spin, lock = ev[ev.typ == 'spinn'], ev[ev.typ == 'låsning']
        self.assertEqual(len(spin), 1, ev.to_string())
        self.assertEqual(len(lock), 1, ev.to_string())
        self.assertAlmostEqual(float(spin.skillnadKmh.iloc[0]), 10, delta=2.5)
        self.assertAlmostEqual(float(spin.sek.iloc[0]), 1.5, delta=0.6)
        self.assertAlmostEqual(float(lock.skillnadKmh.iloc[0]), 6, delta=2.5)
        self.assertEqual((ev.typ == 'sidled').sum(), 0)

    def test_latency(self):
        # Simuleringen: GPS utan fördröjning, OBD stämplad 0,1 s efter. Simuleringens tidssteg flyttar alla
        # kanaler lika mycket mot accelerometern, så OBD jämförs med GPS.
        for r in self.runs:
            row = quality.latency_row(r)
            self.assertLess(abs(row['gpsFartS']), 0.15, row)
            self.assertLess(abs(row['gpsKursS']), 0.15, row)
            self.assertAlmostEqual(row['obdFartS'] - row['gpsFartS'], 0.1, delta=0.06, msg=row)
            self.assertAlmostEqual(row['gpsAnkomstS'], 0.2, delta=0.01, msg=row)   # positionen når appen 0,2 s sent

    def test_stop_at_traffic_light(self):
        st = city.stop_table(self.runs)
        self.assertIn('trafikljus', set(st.vid))
        light = st[st.vid == 'trafikljus']
        self.assertEqual(len(light), 2)                                       # ett per körning
        self.assertTrue((light.väntanS.between(18, 26)).all())
        self.assertEqual(set(light.väg), {'Testvägen'})

    def test_refuel(self):
        self.assertEqual(car.refuel(self.runs[0])['added'], 0)
        hit = car.refuel(self.runs[1])
        self.assertAlmostEqual(hit['added'], 35, delta=3)
        self.assertTrue(np.isfinite(hit['t']))

    def test_wheel(self):
        best = [vibration.wheel_scan(r) for r in self.runs]
        found = [b for b in best if b is not None]
        self.assertTrue(found)

    def test_gears(self):
        peaks = derive.gear_peaks(self.runs)
        self.assertTrue(any(abs(p - 30) < 2 for p in peaks), peaks)

    def test_every_command_runs(self):
        for line in COMMANDS:
            with self.subTest(line=line):
                out = self.run_cmd(line)
                self.assertTrue(out.strip(), line)
        self.assertTrue(list((self.dir / 'ut').glob('*.png')))
        self.assertTrue(list((self.dir / 'ut').glob('*.wav')))

    def test_json_output(self):
        d = json.loads(self.run_cmd('list --json'))
        rows = next(iter(d['tables'].values()))
        self.assertEqual([r['nr'] for r in rows], [1, 2])


if __name__ == '__main__':
    unittest.main()
