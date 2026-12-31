"""street state: how far every stretch of clusters.json is -> web/data/game/measured/state.json, for the progress map.
none, map (no 360-degree photos along it: roads, outlines and heights from the map, the rest inferred; never finished),
inferred (more than half is concluded, not seen), measured, again (checked by older rules), approved."""
import json

from . import dated, rules
from .check import DATA, ITEMS, NOTES, ROOT


def one(text, ok, version):
    D = json.loads(text)
    T = [t for k in ITEMS for t in D.get(k, [])]
    sha = dated.seal(text)
    st = "inferred" if D.get("inferred", 0) > .5 else "again" if not rules.stands(D.get("rules"), version) else "approved" if sha in ok else "measured"
    return dict(state=st, street=D["id"], inferred=D.get("inferred", 0), newest=max((t["date"] for t in T if t.get("date")), default=None), items=len(T), sha=sha), D.get("stretches", [])


def main(a):
    d = ROOT / DATA
    f = d / "approved.json"
    ok = {x["sha"] for x in json.loads(f.read_text())} if f.exists() else set()  # (written by the owner alone)
    from .plan import clusters
    flat = {s["id"] for c in clusters() for s in c["stretches"] if not rules.measurable(s)}
    out = {s: dict(state="map") for s in flat}
    for f in sorted(d.glob("*-*-*/*.json")):
        if f.name not in NOTES:
            r, S = one(f.read_text(), ok, rules.version())
            out.update({s: {"cluster": f.parent.name, **r, **({"state": "map"} if s in flat else {})} for s in S})
    d.mkdir(parents=True, exist_ok=True)
    (d / "state.json").write_text("{\n" + ",\n".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False)}" for k, v in sorted(out.items())) + "\n}\n")
    n = [v["street"] for v in out.values() if v["state"] == "again"]
    print(f"{len(out)} stretches" + (f"; to be checked again: {', '.join(sorted(set(n)))}" if n else ""))
    return 0
