"""A street of nothing but tests: small, invented, and by today's rules without a fault. files() -> {path under the area's folder: text}. A bad contribution is this one with one thing
wrong, so that the check names that thing and no other. It is never written into web/data."""
import json

from pipeline.street import colours, dated, plan, proof, rules
from pipeline.street.measure.metres import FRAME

AREA, SLUG, DAY, PHOTO = "hcm-68-78", "duong-so-25", "2025-08-21", "123456789012345"


def data(**kw):
    s = next(s for c in plan.clusters() if c["id"] == AREA for s in c["stretches"] if s["name"] and 40 < s["m"] < 300)
    seen = dict(src="read", date=DAY, photo=PHOTO, conf=.9, newest=dict(photo=PHOTO, date=DAY))
    wall = dict(kind="wall", storeys=1, mat="render", age="worn", seen="photo", top=2.2, **seen)
    D = dict(id=SLUG, name=s["name"], axis=[s["ends"][0], *s["via"], s["ends"][1]], length=s["m"], day=DAY, stretches=[s["id"]], frame=FRAME, rules=rules.version(), sources=["mapillary", "osm"], inferred=0,
             kerbs=[dict(seen, a0=0, a1=s["m"], left=4., right=-4., err=.3)],
             fronts=[dict(wall, side="left", a0=0, a1=s["m"], o=6.), dict(wall, side="right", a0=0, a1=s["m"], o=-6.)],
             trees=[dict(seen, a=12., o=4.8, sp="unknown", d=.2, h=5.)], colours=dict(way=colours.WAY, photos={PHOTO: dict(gain=[1., 1., 1.], by=["asphalt"])}), looked=dict(photos=DAY, osm=DAY))
    D |= kw
    D["asof"] = dated.asof(D)
    D["complete"] = {}
    from pipeline.street.check import pick
    for k, r in rules.KINDS.items():
        n = len([x for p in r["in"] for x in pick(D, p)])
        D["complete"][k] = dict(state="counted", first=n, second=n, final=n) if n else dict(state="none")
    return D


def files(D=None, **more):
    from pipeline.street import reread
    D = D or data()
    t = json.dumps(D, ensure_ascii=False)
    said = {q["q"]: q["true"] if "true" in q else "" for q in reread.sample(D)}
    F = {f"{SLUG}.json": t, f"proof/{SLUG}-plan.svg": proof.plan(json.loads(t)), "claim.json": json.dumps(dict(cluster=AREA, since=DAY)), "reread.json": json.dumps({SLUG: dict(answers=said)}),
         "built.json": json.dumps({SLUG: dict(sha=dated.seal(t), kinds={}, missing={}, extra={})})}
    return F | more
