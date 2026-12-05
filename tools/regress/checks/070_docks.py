"""tools/regress checks: docks and framing."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- docks and framing ---
    dict(name="advisor dock: the Map button beside the dock, esc returns to the exact home camera",
         steps=[("settle",), ("js", f"window.__c0={CAM}"), ("js", "location.hash='#advisor=economy'"), ("until", "__app.mode==='advisor' && !!document.querySelector('.adv-dock')", 20000), ("wait", 300), ("until", STILL, 20000),
                ("js", "window.__pill=document.getElementById('lens-dock').getBoundingClientRect().left>=document.querySelector('.adv-dock').getBoundingClientRect().right"),
                ("key", "Escape"), ("wait", 1000), ("settle",)],
         expect=f"window.__pill && __app.mode==null && {CAM}===window.__c0"),
]
