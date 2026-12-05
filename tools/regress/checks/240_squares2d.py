"""tools/regress checks: the scene squares' real buildings in 2D (ext/world: the street tiles' footprints with the veil)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # owner 2026-12-04: inside the squares the veil hid the illustrative city blocks and only the real streets were drawn,
    # so the real centre read as bare streets inside a ring of blocks. Every square in the scene list, sprites mode, s 40:
    # the footprints cover ≥ 90 % of its built area (web/dev/squares2d.js: the 100 m cells of the square's core holding a
    # footprint, covered where the footprints change the drawn pixel). Squares with no footprint in their street tiles
    # (Hoàng Sa: no tiles under foreign occupation; Trường Sa) have no built area and are listed, not failed.
    dict(name="squares 2D: every scene square's built area is covered by its real building footprints (sprites, s 40)",
         steps=[("js", "Date.now = () => Date.parse('2026-06-15T03:00:00Z'); __app.emit?.('clock')"),
                ("js", "import('./dev/squares2d.js').then(async (m) => { window.__SQ = await m.all({ s: 40 }); })"),
                ("until", "!!window.__SQ", 1500000)],
         expect="__SQ.filter((r) => r.built >= 20).length >= 60 && __SQ.every((r) => !(r.built >= 20) || r.cover >= 0.9)"
                " || (console.log(JSON.stringify(__SQ.filter((r) => !(r.cover >= 0.9)))), false)"),
]
