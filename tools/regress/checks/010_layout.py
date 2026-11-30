"""tools/regress checks: layout."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- layout ---
    overlaps(1440, 900),
    overlaps(1024, 700),
    overlaps(1920, 1080),
    overlaps(390, 844),
    overlaps(844, 390),
    overlaps(960, 600),
    overlaps(1280, 720),
    # round 23: tablets in portrait, the data hub and the province panel leave History and the season calendar no room
    overlaps(768, 1024),
    overlaps(820, 1180),
]
