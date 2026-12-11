"""Diagrammens utseende: en palett, tunna linjer, tyst rutnät.

Färgerna är valda så att de går att skilja åt även för färgblinda:
kategorier i fast ordning (SERIES), mängd i en nyans ljus→mörk (SEQ), plus
och minus i blått↔rött med grå mitt (DIV). Aldrig två y-axlar i samma
diagram – olika storheter får var sin ruta med gemensam x-axel.
"""
from __future__ import annotations

import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402

INK = '#191919'
INK2 = '#666666'
GRID = '#e7e7e7'
AXIS = '#c2c2c2'
SURFACE = '#ffffff'
NEUTRAL = '#c2c2c2'

# Kategorier, alltid i den här ordningen (aldrig fler än åtta serier i ett diagram)
SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
BLUE, ORANGE, AQUA = SERIES[0], SERIES[1], SERIES[2]

SEQ = LinearSegmentedColormap.from_list(
    'bromsfri_seq', ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'])
DIV = LinearSegmentedColormap.from_list(
    'bromsfri_div', ['#0f4a96', '#338ced', '#9dc8f7', '#efefef', '#f6b1b1', '#ec4647', '#9e1b1f'])
SEQ.set_bad('#f4f4f4')
DIV.set_bad('#f4f4f4')

# Körlägen. Blått, orange och aqua går att skilja åt parvis; rullar och
# motorbroms delar nyans (båda är "gasen släppt") och skiljs åt av raden.
STATE_COLORS = {'gas': BLUE, 'rullar': AQUA, 'motorbroms': '#008a6e', 'broms': ORANGE, 'stilla': NEUTRAL, 'okänd': '#e7e7e7'}
STATE_ORDER = ['gas', 'rullar', 'motorbroms', 'broms', 'stilla']

MAX_SERIES = len(SERIES)


def apply():
    plt.rcParams.update({
        'figure.facecolor': SURFACE, 'axes.facecolor': SURFACE, 'savefig.facecolor': SURFACE,
        'figure.dpi': 130, 'savefig.dpi': 130,
        'font.family': 'sans-serif', 'font.sans-serif': ['DejaVu Sans', 'Arial', 'Helvetica'], 'font.size': 9,
        'text.color': INK, 'axes.labelcolor': INK2, 'xtick.color': INK2, 'ytick.color': INK2,
        'axes.edgecolor': AXIS, 'axes.linewidth': 0.8,
        'axes.spines.top': False, 'axes.spines.right': False,
        'axes.grid': True, 'axes.axisbelow': True, 'grid.color': GRID, 'grid.linewidth': 0.7,
        'xtick.major.size': 0, 'ytick.major.size': 0,
        'lines.linewidth': 1.3, 'lines.solid_capstyle': 'round', 'lines.solid_joinstyle': 'round',
        'axes.titlesize': 10, 'axes.titleweight': 'bold', 'axes.titlelocation': 'left', 'axes.titlepad': 6,
        'axes.labelsize': 9, 'legend.frameon': False, 'legend.fontsize': 8.5,
        'axes.prop_cycle': plt.cycler(color=SERIES),
    })


def panels(n: int, width: float = 11.0, height: float = 2.0, sharex: bool = True, ratios=None):
    """n rutor under varandra med gemensam x-axel."""
    apply()
    ratios = ratios or [1] * n
    fig, axes = plt.subplots(n, 1, figsize=(width, max(2.6, height * sum(ratios) + 0.9)), sharex=sharex,
                             gridspec_kw={'height_ratios': ratios}, squeeze=False)
    return fig, list(axes[:, 0])


def grid(n: int, cols: int = 3, width: float = 11.0, cell_h: float = 3.0, **kw):
    """n rutor i ett rutnät. Ger (fig, lista med axlar); överblivna rutor göms."""
    apply()
    cols = min(cols, n)
    rows = int(np.ceil(n / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(width, cell_h * rows + 0.6), squeeze=False, **kw)
    flat = list(axes.ravel())
    for ax in flat[n:]:
        ax.set_visible(False)
    return fig, flat[:n]


def broken(x, y, max_dx: float, by=None):
    """x och y med ett uppehåll (NaN) inlagt där `by` (eller x) hoppar mer än max_dx, så att linjen inte dras över ett hål."""
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    ref = x if by is None else np.asarray(by, dtype=float)
    j = np.flatnonzero(np.abs(np.diff(ref)) > max_dx) + 1
    if not len(j):
        return x, y
    return np.insert(x, j, np.nan), np.insert(y, j, np.nan)


def legend(ax, **kw):
    """Förklaring bara när det finns minst två serier."""
    h, lab = ax.get_legend_handles_labels()
    if len(h) >= 2:
        kw.setdefault('loc', 'best')
        ax.legend(h, lab, **kw)


def refline(ax, y=None, x=None, label: str | None = None):
    """Referenslinje (gräns, mål, medel): streckad, i sekundär textfärg, med namn i änden."""
    kw = dict(color=INK2, linewidth=1.1, linestyle=(0, (5, 3.5)), zorder=2.5)
    if y is not None:
        ax.axhline(y, **kw)
        if label:
            ax.annotate(label, xy=(1, y), xycoords=('axes fraction', 'data'), xytext=(-3, 3),
                        textcoords='offset points', ha='right', va='bottom', fontsize=8, color=INK2)
    if x is not None:
        ax.axvline(x, **kw)
        if label:
            ax.annotate(label, xy=(x, 1), xycoords=('data', 'axes fraction'), xytext=(3, -3),
                        textcoords='offset points', ha='left', va='top', fontsize=8, color=INK2)


def state_strip(ax, x, dx, state):
    """Körläget som en remsa med en rad per läge (raden bär identiteten, inte bara färgen)."""
    x = np.asarray(x, dtype=float)
    dx = np.asarray(dx, dtype=float)
    for row, name in enumerate(STATE_ORDER):
        m = np.asarray(state) == name
        if m.any():
            ax.bar(x[m], 0.72, width=np.maximum(dx[m], 1e-9), bottom=row - 0.36, align='edge',
                   color=STATE_COLORS[name], linewidth=0)
    ax.set_yticks(range(len(STATE_ORDER)))
    ax.set_yticklabels(STATE_ORDER)
    ax.set_ylim(len(STATE_ORDER) - 0.5, -0.5)
    ax.grid(axis='y', visible=False)


def title(fig, text: str, sub: str | None = None, legend_ax=None, ncol: int = 3):
    """Lägger ut rutorna och sätter rubrik, underrubrik och (om legend_ax ges) en gemensam förklaring överst."""
    fig.tight_layout()
    vis = [a for a in fig.axes if a.get_visible()]
    h = fig.get_figheight()
    top = max(a.get_position().y1 for a in vis)
    left = min(a.get_position().x0 for a in vis)
    y = top + 0.34 / h
    if legend_ax is not None:
        hd, lab = legend_ax.get_legend_handles_labels()
        if len(hd) >= 2:
            n = min(ncol, len(hd))
            fig.legend(hd, lab, loc='lower left', bbox_to_anchor=(left - 0.005, y - 0.04 / h), ncol=n, fontsize=8.5,
                       handlelength=1.6, columnspacing=1.4, borderaxespad=0)
            y += (0.21 * int(np.ceil(len(hd) / n)) + 0.06) / h
    if sub:
        fig.text(left, y, sub, ha='left', va='bottom', fontsize=8.5, color=INK2)
        y += 0.21 / h
    fig.text(left, y, text, ha='left', va='bottom', fontsize=12, fontweight='bold', color=INK)


def colorbar(fig, mappable, ax, label: str):
    cb = fig.colorbar(mappable, ax=ax, shrink=0.8, pad=0.015, aspect=30)
    cb.set_label(label, color=INK2)
    cb.outline.set_visible(False)
    cb.ax.tick_params(length=0, colors=INK2)
    return cb


def bar_labels(ax, bars, fmt='{:.1f}', horizontal=False):
    """Ett värde vid varje stapels spets (bara för få staplar)."""
    for b in bars:
        v = b.get_width() if horizontal else b.get_height()
        if not np.isfinite(v):
            continue
        if horizontal:
            ax.annotate(fmt.format(v), (v, b.get_y() + b.get_height() / 2), xytext=(4, 0),
                        textcoords='offset points', va='center', ha='left', fontsize=8, color=INK)
        else:
            ax.annotate(fmt.format(v), (b.get_x() + b.get_width() / 2, v), xytext=(0, 3),
                        textcoords='offset points', va='bottom', ha='center', fontsize=8, color=INK)
