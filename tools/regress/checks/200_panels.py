"""tools/regress checks: panels."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- panels ---
    dict(name="deep-linked province panel (phone) has the ethnic section", url="?lang=en#state=LCA", vp=(390, 844), phone=True,
         expect="!!document.querySelector('#city-panel .soc-ethnic') && /Kinh/.test(document.querySelector('#city-panel .soc-ethnic').innerText)"),
]
