#!/usr/bin/env python3
"""Analys av körloggar från Bromsfri körning. Se README.md i samma mapp.

    python3 tools/analys/analys.py list
    python3 tools/analys/analys.py plot 4 -y vKmh,pedal,fuelLh
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bromslogg.cli import main  # noqa: E402

if __name__ == '__main__':
    sys.exit(main())
