"""Film: skidfilm (hjulspinn och sladd i fågelvy, som MP4).

Bilen ritas uppifrån på kartans vägar. Vägen bilen tar räknas ur bilens fart och GPS-kursen och
förankras i GPS-positionerna; bilen vrids efter färdriktningen plus den uppmätta sladdvinkeln.
Bredvid visas hjulens fart mot bilens, gasen och sladdvinkeln med en markör som följer filmen.
"""
from __future__ import annotations

import shutil

import numpy as np
import pandas as pd

from .. import derive, style
from ..cli import arg, command
from ..geo import to_xy
from . import grip

CAR_L, CAR_W = 4.4, 1.8              # m
WHEEL_L, WHEEL_W = 0.65, 0.24        # m
ROAD_W = {'trunk': 10.0, 'primary': 9.0, 'secondary': 8.0, 'tertiary': 7.5, 'unclassified': 6.0, 'residential': 6.0,
          'living_street': 5.0, 'service': 4.0, 'trunk_link': 6.0, 'primary_link': 6.0, 'secondary_link': 6.0,
          'tertiary_link': 6.0}
GROUND = '#f4f4f1'
ROAD = '#ffffff'
ROAD_EDGE = '#cfcfca'
CAR = '#3a3a3a'
MARK = '#2b2b2b'


def _sv(x: float, decimals: int | None = None) -> str:
    """Tal med decimalkomma."""
    t = f'{x:.{decimals}f}' if decimals is not None else f'{x:g}'
    return t.replace('.', ',')


def _rot(pts, ang_deg):
    """Vrider punkter (bilens axlar: x åt höger, y framåt) till kartans (x österut, y norrut) med kursen ang (medurs från norr)."""
    a = np.radians(ang_deg)
    c, s = np.cos(a), np.sin(a)
    x, y = pts[:, 0], pts[:, 1]
    return np.column_stack([x * c + y * s, -x * s + y * c])


def _rect(cx, cy, length, width):
    return np.array([[cx - width / 2, cy - length / 2], [cx + width / 2, cy - length / 2],
                     [cx + width / 2, cy + length / 2], [cx - width / 2, cy + length / 2]])


def event_track(run, e, before: float, after: float, boost: float = 1.0) -> pd.DataFrame:
    """Bilens läge och värden kring händelsen e (rad ur grip.skid_events), 20 Hz.

    x, y (m från händelsens punkt, österut/norrut), course (färdriktning), carHeading (bilens nos),
    beta (sladdvinkel som ritas, gånger boost), betaOk, vCar, vWheel, pedal, slip.
    """
    d = grip.grip_signals(run)
    m = (d.t >= e.t - before - 2) & (d.t <= e.t + after + 2)
    w = d[m].reset_index(drop=True).copy()
    w['rel'] = w.t - e.t
    hd = pd.Series(w.heading).interpolate(limit_direction='both').values
    hd = pd.Series(hd).rolling(int(0.6 * grip.FS), center=True, min_periods=1).mean().values
    v = pd.Series(w.vCar).interpolate(limit_direction='both').fillna(0).values
    dt = 1 / grip.FS
    x = np.cumsum(v * np.sin(np.radians(hd))) * dt
    y = np.cumsum(v * np.cos(np.radians(hd))) * dt
    gx, gy = to_xy(w.lat.values, w.lon.values, e.lat, e.lon)
    # Förankra i GPS-positionerna med en långsam korrektion: formen kommer ur fart och kurs,
    # läget ur positionerna (6 s glidande median, så att GPS-bruset inte skakar bilen)
    ok = np.isfinite(gx) & np.isfinite(gy)
    if ok.sum() > 10:
        n = int(6 * grip.FS)
        for arr, gv in ((x, gx), (y, gy)):
            off = pd.Series(np.where(ok, gv - arr, np.nan)).rolling(n, center=True, min_periods=n // 4).median()
            arr += off.interpolate(limit_direction='both').fillna(np.nanmedian(gv[ok] - arr[ok])).values
    beta = w.beta.values
    w['betaOk'] = np.isfinite(beta)
    b = pd.Series(np.nan_to_num(beta)).rolling(int(0.3 * grip.FS), center=True, min_periods=1).mean().values
    w['beta'] = b * boost
    w['betaRaw'] = np.where(w.betaOk, b, np.nan)
    w['x'], w['y'], w['course'] = x, y, hd
    w['carHeading'] = hd + w.beta
    return w


def _roads(ax, lat0, lon0, radius: float, m_per_pt: float):
    """Kartans vägar kring (lat0, lon0) som breda band; ger namnen med en punkt var att skriva dem vid."""
    w, _ = derive.osm()
    if w.empty:
        return []
    x, y = to_xy(w.lat.values, w.lon.values, lat0, lon0)
    w = w.assign(x=x, y=y)
    near_ids = set(w.wid[np.hypot(w.x, w.y) < radius])
    labels = []
    groups = list(w[w.wid.isin(near_ids)].groupby('wid', sort=False))
    # Alla kanter först och sedan all vägyta, så att korsningarna blir hela
    for _, g in groups:
        width = ROAD_W.get(g.highway.iloc[0], 5.0)
        ax.plot(g.x, g.y, color=ROAD_EDGE, linewidth=(width + 0.8) / m_per_pt, solid_capstyle='round', zorder=1)
    for _, g in groups:
        width = ROAD_W.get(g.highway.iloc[0], 5.0)
        ax.plot(g.x, g.y, color=ROAD, linewidth=width / m_per_pt, solid_capstyle='round', zorder=2)
        if g.name.iloc[0]:
            labels.append((g.name.iloc[0], g.x.values, g.y.values))
    return labels


@command('skidfilm', 'film i fågelvy av hjulspinnen och sladdarna (MP4)', 'Bilen', runs='*', args=[
    arg('--antal', type=int, default=4, help='antal händelser, störst först (standard 4)'),
    arg('--fart', type=float, default=0.5, help='uppspelningsfart (standard 0,5 = halv fart)'),
    arg('--före', type=float, default=6.0, help='sekunder före toppen (standard 6)'),
    arg('--efter', type=float, default=5.0, help='sekunder efter toppen (standard 5)'),
    arg('--bredd', type=float, default=50.0, help='kartans bredd i meter (standard 50)'),
    arg('--förstärk', type=float, default=1.0, help='rita sladdvinkeln förstärkt så här många gånger (standard 1 = verklig)'),
    arg('--fps', type=int, default=25, help='bilder per sekund (standard 25)'),
    arg('--bilder', action='store_true', help='spara också en bild vid varje händelses topp')])
def cmd_skidfilm(ctx):
    """Hjulspinnen från `skid` som film: bilen uppifrån på kartans vägar, med däckspår som mörknar där
    hjulen slirar eller bilen står snett, och hjulens fart, gasen och sladdvinkeln bredvid.

    Bilens väg räknas ur farten och GPS-kursen och förankras i GPS-positionerna, så den kan ligga någon
    meter fel mot vägkanten. Sladdvinkeln ritas som den mättes (under 25 km/h går den inte att mäta, då
    står bilen rakt). --förstärk gör små vinklar synliga; filmen skriver då ut faktorn.
    """
    import matplotlib.pyplot as plt
    from matplotlib.animation import FFMpegWriter
    from matplotlib.collections import LineCollection
    from matplotlib.patches import Polygon, Wedge

    if not shutil.which('ffmpeg'):
        raise SystemExit('Filmen behöver ffmpeg (apt-get install ffmpeg).')
    evs = []
    for r in ctx.runs:
        ev = grip.skid_events(r)
        if len(ev):
            evs.append(ev.assign(run=[r] * len(ev)))
    if not evs:
        ctx.out.note('Inga hjulspinn eller låsningar att filma.')
        return
    ev = pd.concat(evs, ignore_index=True)
    side = ev[ev.typ == 'sidled']
    wheel = ev[(ev.typ != 'sidled') & (ev.säkerhet == 'tydlig')].sort_values('skillnadKmh', ascending=False).head(ctx.args.antal)
    if wheel.empty:
        ctx.out.note('Inga tydliga hjulspinn eller låsningar att filma.')
        return
    wheel = wheel.assign(gata=derive.street_names(wheel.lat.values, wheel.lon.values))
    a = ctx.args
    boost = a.förstärk
    fps = a.fps
    step = a.fart / fps                       # sekunder körning per bild

    style.apply()
    fig = plt.figure(figsize=(12.8, 7.2), dpi=100)
    ax = fig.add_axes([0.015, 0.035, 0.56, 0.80])
    side_axes = [fig.add_axes([0.63, 0.58, 0.35, 0.25]), fig.add_axes([0.63, 0.34, 0.35, 0.15]),
                 fig.add_axes([0.63, 0.08, 0.35, 0.18])]
    pts_per_m = ax.get_position().width * 12.8 * 72 / a.bredd
    m_per_pt = 1 / pts_per_m
    view_h = a.bredd * (ax.get_position().height * 7.2) / (ax.get_position().width * 12.8)

    path = ctx.out.path('.mp4')
    writer = FFMpegWriter(fps=fps, metadata={'title': 'Hjulspinn och sladd'}, bitrate=4000)
    n_frames = 0
    with writer.saving(fig, str(path), dpi=100):
        for k, (_, e) in enumerate(wheel.iterrows()):
            r = e.run
            w = event_track(r, e, a.före, a.efter, boost)
            s_near = side[(side.nr == e.nr) & (np.abs(side.t - e.t) < 2)]
            beta_txt = f' Bilen står {abs(s_near.sladdGrader.iloc[0]):.0f}° snett mot färdriktningen.' if len(s_near) else ''
            what = 'spinner' if e.typ == 'spinn' else 'låser'
            sign = 'fortare' if e.typ == 'spinn' else 'långsammare'
            when = r.clock(e.t).strftime('%d/%m %H:%M:%S').lstrip('0')
            place = f' · {e.gata}' if e.gata else ''

            # ---- titelkort ----
            fig.clf()
            fig.patch.set_facecolor(style.SURFACE)
            fig.text(0.06, 0.62, f'{k + 1} av {len(wheel)}', fontsize=16, color=style.INK2)
            fig.text(0.06, 0.52, f'Körning {e.nr} · {when}{place}', fontsize=26, fontweight='bold', color=style.INK)
            fig.text(0.06, 0.43, f'{e.gasMax:.0f} % gas i {e.bilKmh:.0f} km/h: hjulen {what} och går {e.skillnadKmh:.0f} km/h '
                                 f'{sign} än bilen i {_sv(e.sek, 1)} s.{beta_txt}', fontsize=15, color=style.INK)
            fig.text(0.06, 0.36, f'Uppspelning i {_sv(a.fart)} × verklig fart' + (f' · sladdvinkeln ritad {_sv(boost)} gånger större' if boost != 1 else ''),
                     fontsize=12, color=style.INK2)
            for _ in range(int(2.2 * fps)):
                writer.grab_frame()
                n_frames += 1

            # ---- karta och diagram ----
            fig.clf()
            ax = fig.add_axes([0.015, 0.035, 0.56, 0.80])
            side_axes = [fig.add_axes([0.63, 0.58, 0.35, 0.25]), fig.add_axes([0.63, 0.34, 0.35, 0.15]),
                         fig.add_axes([0.63, 0.08, 0.35, 0.18])]
            ax.set_facecolor(GROUND)
            ax.set_aspect('equal')
            ax.set_xticks([])
            ax.set_yticks([])
            ax.grid(False)
            for sp in ax.spines.values():
                sp.set_visible(True)
                sp.set_color(style.AXIS)
            labels = _roads(ax, e.lat, e.lon, 400, m_per_pt)
            name_texts = []
            for name, lx, ly in labels:
                name_texts.append((name, lx, ly, ax.text(0, 0, name, fontsize=8.5, color=style.INK2, ha='center', va='center',
                                                         zorder=3, clip_on=True,
                                                         bbox=dict(boxstyle='round,pad=0.15', fc=GROUND, ec='none', alpha=0.8))))
            # skala
            sb = ax.plot([], [], color=style.INK2, linewidth=2, zorder=9)[0]
            sbt = ax.text(0, 0, '10 m', fontsize=8, color=style.INK2, ha='center', va='bottom', zorder=9)
            # däckspår (bakhjulen) och bilen
            marks = [LineCollection([], linewidths=[], colors=[], zorder=4, capstyle='round') for _ in range(2)]
            for mc in marks:
                ax.add_collection(mc)
            body = Polygon(np.zeros((4, 2)), closed=True, fc=CAR, ec='white', lw=1.2, zorder=6)
            glass = Polygon(np.zeros((4, 2)), closed=True, fc='#a9c4dd', ec='none', zorder=7)
            wheels = [Polygon(np.zeros((4, 2)), closed=True, fc='#111111', ec='none', zorder=5) for _ in range(4)]
            for p in [body, glass, *wheels]:
                ax.add_patch(p)
            arrow_course = ax.annotate('', xy=(0, 0), xytext=(0, 0), zorder=8,
                                       arrowprops=dict(arrowstyle='-|>', color=style.SERIES[0], lw=2.2, mutation_scale=14))
            arrow_nose = ax.plot([], [], color=style.SERIES[1], lw=1.6, linestyle=(0, (3, 2)), zorder=8)[0]
            wedge = Wedge((0, 0), 6, 0, 0, fc=style.SERIES[1], alpha=0.25, ec='none', zorder=7.5)
            ax.add_patch(wedge)
            beta_lbl = ax.text(0, 0, '', fontsize=10, fontweight='bold', color=style.INK, zorder=9, ha='left', va='center',
                               bbox=dict(boxstyle='round,pad=0.2', fc='white', ec='none', alpha=0.85))
            ax.text(0.015, 0.985, f'Fågelvy · {a.bredd:.0f} m bred · norr uppåt', transform=ax.transAxes, fontsize=8.5,
                    color=style.INK2, va='top', zorder=10)
            ax.text(0.015, 0.015, 'däckspåren mörknar där hjulen slirar eller bilen står snett'
                    + ('' if boost == 1 else f' · sladdvinkeln ritad ×{_sv(boost)}'),
                    transform=ax.transAxes, fontsize=8, color=style.INK2, va='bottom', zorder=10)

            # sidodiagram: fart, gas, sladdvinkel
            rel = w.rel.values
            win = (rel >= -a.före) & (rel <= a.efter)
            axv, axg, axb = side_axes
            for axx in side_axes:
                axx.set_xlim(-a.före, a.efter)
            axv.plot(rel[win], w.vCar[win] * 3.6, color=style.SERIES[0], lw=1.2, alpha=0.25)
            axv.plot(rel[win], w.vWheel[win] * 3.6, color=style.SERIES[1], lw=1.2, alpha=0.25)
            lv_car = axv.plot([], [], color=style.SERIES[0], lw=2.0, label='bilens fart (GPS)')[0]
            lv_whl = axv.plot([], [], color=style.SERIES[1], lw=2.0, label='hjulens fart (bilen)')[0]
            axv.set_title('fart, km/h', fontsize=9.5)
            axv.legend(loc='upper left', fontsize=8, ncol=1)
            plt.setp(axv.get_xticklabels(), visible=False)
            axg.fill_between(rel[win], 0, np.nan_to_num(w.pedal[win]), color=style.NEUTRAL, alpha=0.35, linewidth=0)
            gas_now = axg.fill_between([], [], [], color=style.NEUTRAL)
            axg.set_ylim(0, 105)
            axg.set_yticks([0, 50, 100])
            axg.set_title('gas, %', fontsize=9.5)
            plt.setp(axg.get_xticklabels(), visible=False)
            bshow = w.betaRaw.values
            axb.plot(rel[win], bshow[win], color=style.SERIES[2], lw=1.2, alpha=0.25)
            lb = axb.plot([], [], color=style.SERIES[2], lw=2.0)[0]
            axb.axhline(0, color=style.AXIS, lw=0.8)
            lim = max(5.0, np.nanmax(np.abs(bshow[win])) * 1.25) if np.isfinite(bshow[win]).any() else 5.0
            axb.set_ylim(-lim, lim)
            axb.set_title('sladdvinkel, grader (tom under 25 km/h)', fontsize=9.5)
            axb.set_xlabel('sekunder från toppen')
            cursors = [axx.axvline(-a.före, color=style.INK, lw=1.0) for axx in side_axes]
            head = fig.text(0.015, 0.955, f'Körning {e.nr} · {when}{place}', fontsize=15, fontweight='bold', color=style.INK)
            status = fig.text(0.015, 0.895, '', fontsize=13, color=style.INK)
            fig.text(0.985, 0.955, f'{_sv(a.fart)} × fart', fontsize=11, color=style.INK2, ha='right')

            cx_s = pd.Series(w.x).rolling(int(1.5 * grip.FS), center=True, min_periods=1).mean().values
            cy_s = pd.Series(w.y).rolling(int(1.5 * grip.FS), center=True, min_periods=1).mean().values
            # bakhjulens spår och hur mörkt varje bit ska vara
            back = []
            for side_x in (-0.78, 0.78):
                pts = np.array([_rot(np.array([[side_x, -1.35]]), h)[0] for h in w.carHeading.values]) + np.column_stack([w.x, w.y])
                back.append(pts)
            slip_amt = np.clip(np.abs(np.nan_to_num(w.slip.values)) / 3.0, 0, 1)
            skew = np.clip(np.abs(np.nan_to_num(w.betaRaw.values)) / 8.0, 0, 1)
            dark = np.maximum(slip_amt * (np.abs(np.nan_to_num(w.slip.values)) > 1.0), skew)

            for tt in np.arange(-a.före, a.efter, step):
                i = int(np.clip(np.searchsorted(rel, tt), 1, len(rel) - 1))
                f = (tt - rel[i - 1]) / max(rel[i] - rel[i - 1], 1e-9)
                lerp = lambda col: (1 - f) * col[i - 1] + f * col[i]   # noqa: E731
                X, Y = lerp(w.x.values), lerp(w.y.values)
                H, C = lerp(w.carHeading.values), lerp(w.course.values)
                vc, vw = lerp(w.vCar.values) * 3.6, lerp(w.vWheel.values) * 3.6
                sl = vw - vc
                bt = lerp(np.nan_to_num(w.betaRaw.values))
                bok = bool(w.betaOk.values[i])
                ped = lerp(np.nan_to_num(w.pedal.values))
                # kamera
                cx, cy = lerp(cx_s), lerp(cy_s)
                ax.set_xlim(cx - a.bredd / 2, cx + a.bredd / 2)
                ax.set_ylim(cy - view_h / 2, cy + view_h / 2)
                for name, lx, ly, txt in name_texts:
                    inside = (np.abs(lx - cx) < a.bredd * 0.42) & (np.abs(ly - cy) < view_h * 0.42)
                    if inside.any():
                        j = np.flatnonzero(inside)[len(np.flatnonzero(inside)) // 2]
                        txt.set_position((lx[j], ly[j]))
                        txt.set_visible(True)
                    else:
                        txt.set_visible(False)
                x0 = cx + a.bredd / 2 - 16
                y0 = cy - view_h / 2 + 4
                sb.set_data([x0, x0 + 10], [y0, y0])
                sbt.set_position((x0 + 5, y0 + 0.6))
                # bil
                center = np.array([X, Y])
                body.set_xy(_rot(_rect(0, 0, CAR_L, CAR_W), H) + center)
                glass.set_xy(_rot(np.array([[-0.75, 0.55], [0.75, 0.55], [0.68, 1.15], [-0.68, 1.15]]), H) + center)
                spinning = abs(sl) > 1.0 * 3.6
                for q, (wx, wy) in enumerate([(-0.85, 1.35), (0.85, 1.35), (-0.85, -1.35), (0.85, -1.35)]):
                    wheels[q].set_xy(_rot(_rect(wx, wy, WHEEL_L, WHEEL_W), H) + center)
                    wheels[q].set_facecolor(style.SERIES[1] if (spinning and q < 2) else '#111111')
                # färdriktning och nos
                L = max(4.0, vc / 3.6 * 0.6)
                arrow_course.xy = (X + L * np.sin(np.radians(C)), Y + L * np.cos(np.radians(C)))
                arrow_course.set_position((X, Y))
                if bok and abs(bt) >= 1.0:
                    nose = 7.0
                    arrow_nose.set_data([X, X + nose * np.sin(np.radians(H))], [Y, Y + nose * np.cos(np.radians(H))])
                    a1, a2 = sorted([90 - C, 90 - H])
                    wedge.set_center((X, Y))
                    wedge.set_theta1(a1)
                    wedge.set_theta2(a2)
                    wedge.set_visible(True)
                    mid = np.radians((C + H) / 2)
                    beta_lbl.set_position((X + 7.5 * np.sin(mid), Y + 7.5 * np.cos(mid)))
                    beta_lbl.set_text(f'{abs(bt):.0f}°')
                    beta_lbl.set_visible(True)
                else:
                    arrow_nose.set_data([], [])
                    wedge.set_visible(False)
                    beta_lbl.set_visible(False)
                # däckspår fram till nu
                upto = int(np.searchsorted(rel, tt))
                lo = int(np.searchsorted(rel, -a.före))
                for mc, pts in zip(marks, back):
                    seg = np.stack([pts[lo:upto - 1], pts[lo + 1:upto]], axis=1) if upto - lo > 2 else np.zeros((0, 2, 2))
                    dk = dark[lo:upto - 1]
                    cols = [(0.17, 0.17, 0.17, 0.10 + 0.75 * q) for q in dk]
                    mc.set_segments(seg)
                    mc.set_color(cols)
                    mc.set_linewidth(list((0.3 + 0.35 * dk) * pts_per_m))
                # diagram
                now = rel <= tt
                sel = win & now
                lv_car.set_data(rel[sel], w.vCar.values[sel] * 3.6)
                lv_whl.set_data(rel[sel], w.vWheel.values[sel] * 3.6)
                lb.set_data(rel[sel], bshow[sel])
                gas_now.remove()
                gas_now = axg.fill_between(rel[sel], 0, np.nan_to_num(w.pedal.values[sel]), color=style.NEUTRAL, linewidth=0)
                for c in cursors:
                    c.set_xdata([tt, tt])
                txt = f'bil {vc:3.0f} km/h   hjul {vw:3.0f} km/h   gas {ped:3.0f} %'
                if sl > 3.6:
                    txt += f'   ·   hjulen spinner +{sl:.0f} km/h'
                elif sl < -3.6:
                    txt += f'   ·   hjulen låser {sl:.0f} km/h'
                if bok and abs(bt) >= 3:
                    txt += f'   ·   sladd {abs(bt):.0f}°'
                status.set_text(txt)
                writer.grab_frame()
                n_frames += 1
                if a.bilder and abs(tt) < step / 2:
                    fig.savefig(ctx.out.path(f'-{k + 1}.png'), dpi=100)
            for _ in range(int(0.6 * fps)):
                writer.grab_frame()
                n_frames += 1
    plt.close(fig)
    ctx.out.table(wheel[['nr', 'klocka', 'typ', 'sek', 'bilKmh', 'hjulKmh', 'skillnadKmh', 'gasMax', 'gata']], 'Händelser i filmen')
    ctx.out.note(f'{n_frames} bilder, {n_frames / fps:.0f} s film.')
    ctx.out.file(path, 'Film')
