"""Kommandoraden: registret över kommandon, utskrift av tabeller och sparade diagram."""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from . import load

COMMANDS: dict[str, dict] = {}
GROUPS = ['Överblick', 'Diagram', 'Bränsle och energi', 'Appens råd och modell', 'Bilen', 'Telefonen och mätningen',
          'Föraren', 'Platser', 'Övrigt']


def command(name: str, help: str, group: str = 'Övrigt', runs: str = '*', args: list | None = None, logs: bool = True):
    """Registrerar ett kommando. runs: '*' = valfritt antal körningar, '1' = en, '' = alla (inget val).

    logs=False för kommandon som inte läser några loggar.
    """
    def deco(fn):
        COMMANDS[name] = {'fn': fn, 'help': help, 'group': group, 'runs': runs, 'args': args or [], 'logs': logs}
        return fn
    return deco


def arg(*flags, **kw):
    return (flags, kw)


# ---- utskrift ------------------------------------------------------------

def fmt_num(x) -> str:
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return '–'
    if isinstance(x, (bool, np.bool_)):
        return 'ja' if x else 'nej'
    if isinstance(x, (int, np.integer)):
        return str(int(x))
    if isinstance(x, (float, np.floating)):
        a = abs(x)
        if a == 0:
            return '0'
        if a >= 1000:
            return f'{x:.0f}'
        if a >= 100:
            return f'{x:.0f}'
        if a >= 10:
            return f'{x:.1f}'
        if a >= 1:
            return f'{x:.2f}'
        if a >= 0.01:
            return f'{x:.3f}'
        return f'{x:.2e}'
    return str(x)


def _fmt_cell(col: str, v) -> str:
    if isinstance(v, str):
        return v
    if col.lower().startswith(('lat', 'lon')) and isinstance(v, (float, np.floating)) and math.isfinite(v):
        return f'{v:.5f}'
    return fmt_num(v)


def fmt_table(df: pd.DataFrame, max_rows: int = 60) -> str:
    if df is None or len(df) == 0:
        return '(inga rader)'
    cut = len(df) > max_rows
    d = df.head(max_rows) if cut else df
    cols = [str(c) for c in d.columns]
    cells = [[_fmt_cell(c, v) for c, v in zip(cols, row)] for row in d.itertuples(index=False)]
    numeric = [all(not isinstance(v, str) for v in d[c]) for c in d.columns]
    widths = [max(len(cols[i]), *(len(r[i]) for r in cells)) for i in range(len(cols))]
    def line(vals):
        return '  '.join(v.rjust(w) if numeric[i] else v.ljust(w) for i, (v, w) in enumerate(zip(vals, widths))).rstrip()
    out = [line(cols), line(['-' * w for w in widths])] + [line(r) for r in cells]
    if cut:
        out.append(f'… {len(df) - max_rows} rader till (visa fler med --rader N, eller spara allt med --csv FIL)')
    return '\n'.join(out)


class Out:
    """Samlar ett kommandos resultat: tabeller som text (eller CSV/JSON) och diagram som PNG."""

    def __init__(self, args, name: str, runs):
        self.args = args
        self.name = name
        self.dir = Path(args.ut)
        self.max_rows = args.rader
        self.tables: list[tuple[str, pd.DataFrame]] = []
        self.files: list[Path] = []
        tag = '-'.join(str(r.index) for r in runs[:8]) if runs else ''
        self.stem = name + (f'-{tag}' if tag else '')
        self.json = bool(args.json)

    def head(self, text: str):
        if not self.json:
            print(f'\n== {text} ==')

    def note(self, text: str):
        if not self.json:
            print(text)

    def table(self, df: pd.DataFrame, title: str | None = None, max_rows: int | None = None):
        self.tables.append((title or self.name, df))
        if self.json:
            return
        if title:
            self.head(title)
        print(fmt_table(df, max_rows or self.max_rows))

    def fig(self, fig, suffix: str = '') -> Path:
        import matplotlib.pyplot as plt
        self.dir.mkdir(parents=True, exist_ok=True)
        p = self.dir / f'{self.stem}{"-" + suffix if suffix else ""}.png'
        fig.savefig(p, bbox_inches='tight')
        plt.close(fig)
        self.files.append(p)
        if not self.json:
            print(f'Diagram: {p}')
        return p

    def file(self, path: Path, what: str = 'Fil'):
        self.files.append(path)
        if not self.json:
            print(f'{what}: {path}')

    def path(self, suffix: str) -> Path:
        self.dir.mkdir(parents=True, exist_ok=True)
        return self.dir / f'{self.stem}{suffix}'

    def close(self):
        if self.args.csv and self.tables:
            base = Path(self.args.csv)
            for i, (title, df) in enumerate(self.tables):
                p = base if i == 0 else base.with_name(f'{base.stem}-{i + 1}{base.suffix or ".csv"}')
                p.parent.mkdir(parents=True, exist_ok=True)
                df.to_csv(p, index=False)
                print(f'CSV ({title}): {p}')
        if self.json:
            payload = {'tables': {t: json.loads(df.to_json(orient='records', date_format='iso', force_ascii=False))
                                  for t, df in self.tables},
                       'files': [str(p) for p in self.files]}
            print(json.dumps(payload, ensure_ascii=False, indent=1))


class Ctx:
    def __init__(self, args, name: str, spec: dict):
        self.args = args
        self.all_runs = load.load_all(args.loggar) if spec['logs'] else []
        if spec['logs'] and not self.all_runs:
            raise SystemExit(
                f'Hittade inga loggar i {args.loggar or load.default_log_dir()}.\n'
                'Lägg loggarna (.json eller .json.gz) där, eller peka ut mappen med --loggar MAPP '
                'eller miljövariabeln BROMSFRI_LOGGAR.')
        sel = getattr(args, 'runs', None)
        if not spec['logs']:
            self.runs = []
        elif spec['runs'] == '':
            self.runs = [r for r in self.all_runs if r.usable]
        else:
            self.runs = load.select(self.all_runs, sel)
            if spec['runs'] == '1' and len(self.runs) != 1:
                raise SystemExit(f'`{name}` tar en körning. Välj en med dess nummer (se `list`).')
        from . import derive
        derive.FLEET = [r for r in self.all_runs if r.usable]
        self.out = Out(args, name, self.runs if spec['runs'] else [])

    @property
    def run(self):
        return self.runs[0]


def parse_span(text: str | None):
    """'120:300' → (120, 300); '120:' → (120, None)."""
    if not text:
        return None, None
    m = re.fullmatch(r'\s*(-?[\d.]*)\s*[:,]\s*(-?[\d.]*)\s*', text)
    if not m:
        raise SystemExit(f'Kunde inte tolka intervallet "{text}". Skriv t.ex. 120:300.')
    return (float(m[1]) if m[1] else None, float(m[2]) if m[2] else None)


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument('--loggar', metavar='MAPP', default=None,
                        help='mappen med loggar (standard: $BROMSFRI_LOGGAR, annars ../bromsfri-loggar bredvid repot)')
    common.add_argument('--ut', metavar='MAPP', default=os.environ.get('BROMSFRI_UT', str(load.HERE.parent / 'ut')),
                        help='mappen för diagram och filer (standard: tools/analys/ut, som inte checkas in)')
    common.add_argument('--csv', metavar='FIL', help='spara tabellen/tabellerna som CSV')
    common.add_argument('--json', action='store_true', help='skriv resultatet som JSON i stället för text')
    common.add_argument('--rader', type=int, default=40, metavar='N', help='högst så många rader per tabell (standard 40)')

    by_group: dict[str, list[str]] = {}
    for n, c in COMMANDS.items():
        by_group.setdefault(c['group'], []).append(n)
    lines = []
    for g in GROUPS:
        if g in by_group:
            lines.append(f'{g}:')
            lines += [f'  {n:<12} {COMMANDS[n]["help"]}' for n in by_group[g]]
    p = argparse.ArgumentParser(
        prog='analys.py', formatter_class=argparse.RawDescriptionHelpFormatter,
        description='Analys av körloggar från Bromsfri körning.',
        epilog='\n'.join(lines) + '\n\nKörningar väljs med nummer (se `list`), intervall (3-5), del av namn, eller alla.\n'
               'Mer: tools/analys/README.md och kommandot `ideas`.')
    sub = p.add_subparsers(dest='cmd', metavar='KOMMANDO')
    for n, c in COMMANDS.items():
        sp = sub.add_parser(n, help=c['help'], parents=[common], description=c['fn'].__doc__ or c['help'],
                            formatter_class=argparse.RawDescriptionHelpFormatter)
        if c['runs'] == '*':
            sp.add_argument('runs', nargs='*', metavar='KÖRNING', help='nummer, intervall, del av namn eller alla (standard: alla)')
        elif c['runs'] == '1':
            sp.add_argument('runs', nargs=1, metavar='KÖRNING', help='körningens nummer (se `list`)')
        for flags, kw in c['args']:
            sp.add_argument(*flags, **kw)
    return p


def main(argv: list[str] | None = None) -> int:
    from . import commands  # noqa: F401  (registrerar kommandona)
    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.cmd:
        parser.print_help()
        return 0
    spec = COMMANDS[args.cmd]
    pd.set_option('display.width', 250)
    ctx = Ctx(args, args.cmd, spec)
    try:
        spec['fn'](ctx)
        ctx.out.close()
        sys.stdout.flush()
    except BrokenPipeError:              # t.ex. `... | head`: resten av utskriften behövs inte
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
    return 0


if __name__ == '__main__':
    sys.exit(main())
