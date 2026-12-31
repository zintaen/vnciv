"""tools/regress checks: no entity passes through or stands inside another one (owner 2026-12-25; the table of all kinds and
the tolerances: web/js/core/rules/solid.js, the measuring: web/dev/probe3d.js). At the ten places of check 284 and at others
drawn over the provinces (REGRESS_SEED=n: others again): what stands there, then the street by itself with a city's crowd
(?busy=1), dogs, chickens and buffaloes put there, then the player who walks, rides and flies into things, then a train at a
level crossing where the scene has one. Pairs that came within 1 m are counted: a zero with nobody near is a failure."""
import importlib.util
import json
import os
import random
import re
from pathlib import Path

from regress.common import *  # noqa: F401,F403

_spec = importlib.util.spec_from_file_location("regress.checks._places_for_contacts", Path(__file__).with_name("284_physics_places.py"))
_P = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_P)
_CITIES = sorted(c["id"] for c in json.loads((Path(__file__).parents[3] / "web/data/game/manifest.json").read_text())["cities"])


def _random(n):
    r = random.Random(int(os.environ.get("REGRESS_SEED", "1")))
    return [(c, "drawn at random", r.randint(-4000, 4000), r.randint(-4000, 4000)) for c in r.sample(_CITIES, n)]


# The measured street and the faults of its data, by name: what, where (m), within r m, why. They are printed with the check, counted apart, and
# one that is no longer met fails it (take it off the list). To be mended in the street's file, not here.
STREET = ("hcm", "the measured street Tôn Thất Thiệp", 490, 19)
DATA = [
    dict(what="building+thing", x=400, y=69, r=1.5, why="the A-sign aboard@15.36 (399.57, 69.07) reaches into the wall of building 4045"),
    dict(what="building+post", x=501, y=99, r=1.5, why="solid 84 (501.15, 99.14, r 0.375) stands in the edge of buildings 4054/4055"),
    dict(what="building+post", x=504, y=100, r=1.5, why="solid 85 (504.27, 100.44, r 0.375) stands in building 4055"),
    dict(what="building+post", x=512, y=103, r=1.5, why="solid 88 (512.23, 102.86, r 0.275) stands in building 4057"),
    dict(what="post+post", x=541, y=119, r=1.5, why="the post solid 68 (540.74, 118.67) stands 0.18 m in solid 95 (540.45, 118.67)"),
]
def _least(what):
    return 0 if re.search("village|random", what) else 5  # near misses the street must show before its zero counts


_SEED = int(os.environ.get("REGRESS_SEED", "1"))

# (the first count is the street left to itself: in a village and at a place drawn at random nobody may be about, and then the player's own ways are what is counted)
CHECKS = [
    dict(name=f"nothing passes through anything, {what} ({city} {x}, {y}): what stands, what moves, and the player into things",
         url=f"?busy=1#game={city}", ready="!!window.__app", init=_P._init(city, x, y),
         steps=[("save", "ready", PHYS_READY), ("wait", 1500, "the player's first view after the load"),
                ("save", "at", "Math.max(Math.abs(__game.px), Math.abs(__game.py)) > __game.C.half_m || __game.world.water(__game.px, __game.py) != null ? import('./dev/probe3d.js').then((m) => m.seek()) : [0, 0]"),
                ("js", f"import('./dev/probe3d.js').then((m) => m.know({json.dumps(DATA if (city, x, y) == (STREET[0], *STREET[2:]) else [])}))"),
                ("save", "s", "import('./dev/probe3d.js').then((m) => m.still(120))"),
                ("save", "proof", "import('./dev/probe3d.js').then(async (m) => JSON.stringify(await m.proof()))"),
                ("save", "m", f"import('./dev/probe3d.js').then((m) => m.moving({{ calm: 90, least: {_least(what)}, tries: 14, seed: {_SEED + 2} }}))"),
                ("save", "known", "import('./dev/probe3d.js').then((m) => m.knownSeen())"),
                ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         note="".join(f"known fault of the data: {d['what']} at {d['x']}, {d['y']}: {d['why']}\n     " for d in DATA).rstrip() if (city, x, y) == (STREET[0], *STREET[2:]) else None,
         expect=f"S.known.length === {len(DATA) if (city, x, y) == (STREET[0], *STREET[2:]) else 0} && {"S.proof === '[1,0,1]'" if (city, x, y) == (STREET[0], *STREET[2:]) else "true"} && " "S.s.n === 0 && [S.m.street, S.m.walk, S.m.drive, S.m.fly, S.m.rail].every((p) => Object.keys(p.pairs).length === 0) && Object.keys(S.m.camera.inside).length === 0 && !S.m.jumps.unexpected && !S.m.camera.cuts && (S.m.into.none || [S.m.walk, S.m.drive, S.m.fly].every((p) => Object.values(p.near).reduce((a, b) => a + b, 0) >= 5)) && (S.m.crossing?.min == null || S.m.seen.rail > 0) " " ? (S.m.into.none ? `NOT RUN: a part was not driven: ${JSON.stringify(S.m.into.none)}` : " f"Object.values(S.m.street.near).reduce((a, b) => a + b, 0) >= {_least(what)} || `NOT RUN: the street showed ${{Object.values(S.m.street.near).reduce((a, b) => a + b, 0)}} near misses in ${{S.m.calm}} s, {_least(what)} are asked`)" " : (console.log(JSON.stringify([S.s, S.m, S.known])), false)")
    for city, what, x, y in [STREET] + _P.PLACES + _random(4)
]
