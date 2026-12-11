"""Verktyg för att analysera körloggar från Bromsfri körning.

    from bromslogg import load_all
    runs = load_all()            # alla loggar i loggmappen, äldst först
    f = runs[3].frame            # en rad per sekund med härledda kolumner
"""
from .load import Run, default_log_dir, load_all, select  # noqa: F401
