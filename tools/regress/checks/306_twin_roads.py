"""tools/regress checks: what the page knows of the roads, its traffic knows too. The traffic drives in a worker on a road graph of its own; a mark the page writes
on its graph and does not send (a lane shut by a wall, 2026-12-29) never reaches a vehicle. The page's own messages go to a second worker, and each road and
junction of the two graphs is laid side by side (web/dev/simtwin.js)."""
import importlib.util
from pathlib import Path

from regress.common import *  # noqa: F401,F403

_spec = importlib.util.spec_from_file_location("regress.checks._places_for_twin", Path(__file__).with_name("284_physics_places.py"))
_P = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_P)

# keeps what each worker is told, from before the page loads
REC = """(() => { const T = globalThis.__told = new Map(), post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m, ...r) { if (m && m.key !== undefined && ['open', 'signs', 'step', 'close'].includes(m.type)) { const o = T.get(m.key) || T.set(m.key, {}).get(m.key); if (m.type === 'close') T.delete(m.key); else o[m.type] = m.type === 'step' ? m : structuredClone(m); if (m.type === 'open' && !m.tile) T.scene = m; } return post.call(this, m, ...r); }; })();"""

MEMO = {"edges.winds", "nodes.merge"}  # (what the traffic works out and keeps for itself while it drives)

CHECKS = [
    dict(name=f"the traffic knows the page's roads, {what} (hcm {x}, {y}): two graphs side by side",
         url="?busy=1#game=hcm", ready="!!window.__app", init=_P._init("hcm", x, y) + REC,
         steps=[("save", "ready", PHYS_READY), *([("until", f"[...__told.values()].filter((m) => m.open?.tile && m.step).length >= {tiles}", 900000)] if tiles else []),  # (the street tiles' own traffic: the physics can be ready before them)
                ("wait", 8000, "the walls come near and the lanes in them are shut"),
                ("save", "r", "import('./dev/simtwin.js').then((m) => m.compare(__told))")],
         expect="(() => { const M = " + str(sorted(MEMO)).replace("'", '"') + ", own = S.r.filter((q) => q.differ), T = S.r.filter((q) => q.told != null); return own.length === 1 && own[0].n > 100 && "
                f"own[0].shut >= {shut} && own.concat(T).every((q) => !Object.keys(q.differ || {{}}).some((k) => !M.includes(k))) && T.length >= {tiles} && T.every((q) => q.told === q.walls); }})() || (console.log(JSON.stringify(S.r).slice(0, 3000)), false)")
    for what, x, y, shut, tiles in [("the measured street, with its shut lanes", 490, 19, 1, 0), ("among the street tiles", -2400, -600, 0, 3)]
]
