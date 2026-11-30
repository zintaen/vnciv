"""tools/regress checks: motion (stream 'motion'): the role-play's locals face where they walk, their clip covers the ground (no."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- motion (stream "motion"): the role-play's locals face where they walk, their clip covers the ground (no
    # moonwalk, no foot slide), animals face the way they stroll; game/motion.test.mjs checks the position functions.
    # Over 0.3 s windows of a member moving > 0.3 m/s: its heading (the target) within 20° of where it goes and the drawn
    # (smoothed, turning) yaw within 30°, each in ≥ 96 % (a crowd's sidestep round another walker, world/place.js separate,
    # and turning round at a sidewalk's end are the rest), facing back ≤ 1 %; clip × timeScale / ground speed 10th–90th
    # percentile in 0.9–1.1 outside turns (turning, the stride shortens by design: chars.js Crowd); animals ≤ 2 % off
    # 35°. The probe steps the scene itself at 30 fps (world.tick + live.frame, no drawing: headless software GL draws
    # ~1 fps, and the role-play caps dt at 0.1 s) ---
]
