"""tools/regress checks: share."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- share ---
    dict(name="share image file name and saved caption", url="?lang=en#state=HCM&lens=density",
         steps=[("wait", 1500), ("click", "#btn-more"), ("click", "#btn-share"), ("download", "#share-pop [data-act=image]")],
         expect="window.__dl==='vietnam-density-tp-ho-chi-minh.png' && document.querySelector('.sp-status').textContent.includes(window.__dl)"),
]
