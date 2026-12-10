"""tools/regress checks: layout."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- layout ---
    overlaps(1440, 900),
    overlaps(1024, 700),
    overlaps(1920, 1080),
    overlaps(960, 600),
    overlaps(1280, 720),
]
