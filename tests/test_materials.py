"""Every part of a catalog entity names a material of physics.json, or it is counted here as missing; the count may only fall.
  python -m tests.test_materials   prints what is missing, by domain and by model
"""
import collections
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MISSING = {"parts": 2206, "whole": 5}  # parts without a material; entities of which no part is known at all


def read(p):
    return json.loads((ROOT / p).read_text(encoding="utf-8"))


def count():
    """→ [(entity, domain, parts, parts without a material or None: nothing is known of its parts, {why: parts})]"""
    D, kit, out = read("data/part_materials.json"), read("web/assets/game/kit.json")["assets"], []
    says, made = {**D["looks"], **D["evidence"]}, {i for ids in (v for k, v in read("data/model-makers.json")["before"].items() if k != "recipe") if isinstance(ids, list) for i in ids}  # (another tool made what is shown: the recipe's parts are not its)
    for f in sorted((ROOT / "web/data/catalog").glob("*.json")):
        L = json.loads(f.read_text(encoding="utf-8")).get("archetypes")
        for a in L if isinstance(L, list) else []:
            m, dom = (a.get("visual") or {}).get("model"), a["domain"]
            if dom in D["classes"] and not (dom == "person" and m):  # (a person with a model of its own is a scene: a loom, a kiln)
                out.append((a["id"], dom, 1, 0, {}))
            elif m in D["models"] and a["id"] not in made:
                bad = {k: n for k, n in D["models"][m].items() if not says.get(k)}
                out.append((a["id"], dom, sum(D["models"][m].values()), sum(bad.values()), bad))
            elif kit.get(m, {}).get("materials"):
                s = [v[3] if len(v) > 3 else "plain" for v in kit[m]["materials"].values()]; bad = collections.Counter(k for k in s if not D["surfaces"].get(k))
                out.append((a["id"], dom, len(s), sum(bad.values()), dict(bad)))
            else:
                out.append((a["id"], dom, 0, None, {}))
    return out


class Materials(unittest.TestCase):
    def test_every_name_is_known(self):
        D, known = read("data/part_materials.json"), set(read("web/data/game/physics.json")["materials"])
        for k in ("looks", "evidence", "surfaces", "classes"):
            self.assertEqual({v for v in D[k].values() if v} - known, set(), k)
        self.assertEqual({c for m in D["models"].values() for c in m} - {"#"} - set(D["looks"]) - set(D["evidence"]), set(), "a look nobody mapped")
        self.assertEqual({v[3] for a in read("web/assets/game/kit.json")["assets"].values() for v in a.get("materials", {}).values() if len(v) > 3} - set(D["surfaces"]), set(), "a surface nobody mapped")

    def test_what_is_missing_only_falls(self):
        r = count(); got = {"parts": sum(x[3] or 0 for x in r), "whole": sum(x[3] is None for x in r)}
        self.assertEqual(got, MISSING, "more: name the new parts' materials (python -m tests.test_materials lists them); fewer: write the new number here")


if __name__ == "__main__":
    R = count(); by = collections.defaultdict(lambda: [0, 0, 0, 0, 0]); why = collections.Counter()
    for _, dom, n, bad, w in R:
        t = by[dom]; t[0] += 1; t[1] += bad == 0; t[2] += bad is None; t[3] += n; t[4] += bad or 0; why.update(w)
    for dom, t in sorted(by.items()):
        print(f"{dom:10} {t[0]:4} entities, {t[1]:4} whole, {t[2]:3} unknown; {t[3]:6} parts, {t[4]:6} without a material")
    print("why:", dict(why.most_common())); print("unknown:", " ".join(x[0] for x in R if x[3] is None))
    for x in sorted((x for x in R if x[3]), key=lambda x: -x[3])[:20]:
        print(f"  {x[0]}: {x[3]} of {x[2]}")
