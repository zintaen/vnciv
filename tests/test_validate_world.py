"""The role-play's realism validator (tools/validate_world.mjs) over every scene of the local archive and the country
layer: what must never happen is 0; what is left to the mapped data (a house by the tracks of a train street, stilt
houses over water, towers on their podiums mapped as two buildings, a few sim vehicles where the road graph runs
against a mapped wall) stays under a cap at today's count. Skipped without the local archives (web/dev/, built by
pipeline/build/game_city.py and game_country.py)."""
import json
import os
import pathlib
import shutil
import subprocess
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
ZERO = ["bRoad", "props.road", "props.building", "props.water", "spawn.wOnRoad", "spawn.wInBuilding", "spawn.wInWater",
        "spawn.boatDry", "spawn.pInBuilding", "spawn.pedOverlap", "spawn.boatOverlap", "spawn.trainOffRail",
        "spawn.trainOverlap", "spawn.ferryDry", "spawn.pedAgainstSignal", "sim.overlap", "sim.wrongWay", "sim.redRun",
        "feet.low", "feet.high", "occupied"]  # 0 in every scene (occupied: two things on one piece of ground, world/place.js occupancy)
        # (feet: no foot or wheel > 3 cm under or > 10 cm over the drawn surface)
CAP = {  # totals over the 65 scenes: data left as mapped (2026-11-30 counts, a little headroom)
    "bRail": 40, "bWater": 200, "bB": 900, "spawn.vInBuilding": 220, "spawn.ftInBuilding": 60,
    "spawn.vInWater": 230,  # (sim roads over a mapped water polygon without a bridge tag: causeways, coarse lagoons)
}


def get(s, key):
    head, *rest = key.split(".")
    if head in ("spawn", "sim"):
        return s.get(head, {}).get("counts", {}).get(rest[0], 0)
    if head == "props":
        return s["props"][rest[0]]
    if head == "feet":
        return s.get("feet", {}).get(rest[0], 0)
    return s[head]["n"]


@unittest.skipIf(os.environ.get("SKIP_VALIDATE_WORLD"), "CI runs it in its own job")
@unittest.skipUnless(shutil.which("node") and list((ROOT / "web/dev/game").glob("*.pmtiles")), "node or the local scene archive missing")
class ValidateWorld(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # the country layer, the street tiles and each scene are processes of their own, as many at a time as there are cores (4 at most), the long ones first; what each finds is printed as it ends
        cities = json.loads((ROOT / "web/data/game/manifest.json").read_text())["cities"]
        jobs = [["--only-country"]] if list((ROOT / "web/dev/country").glob("*.pmtiles")) else []
        jobs += [["--only-streets"]] + [["--scenes", c["id"]] for c in cities]
        end = time.monotonic() + 3000

        def run(d, n, job):
            out, name = pathlib.Path(d) / f"{n}.json", job[-1].removeprefix("--only-")
            t0 = time.monotonic()
            try:
                p = subprocess.run(["node", "tools/validate_world.mjs", *job, "--json", str(out)], cwd=ROOT, capture_output=True, text=True, timeout=max(1, end - t0))
                said, ok = p.stderr, p.returncode == 0
            except subprocess.TimeoutExpired as e:
                said, ok = (e.stderr or b"").decode(errors="replace") + "\nnot ended in time", False
            res = json.loads(out.read_text()) if ok else {}
            worst = [f"{k}: {get(s, k)} {json.dumps((s.get(k.split('.')[0]) or {}).get('worst'))[:600]}" for s in res.get("scenes", []) for k in ZERO if get(s, k)] + [json.dumps((res.get(k) or {}).get("worst")) for k in ("country", "streets") if res.get(k)]
            print(f"{name} ({time.monotonic() - t0:.0f} s): {said[-3000:].strip()}", *worst, sep="\n  ", flush=True)
            return name, ok, res

        with tempfile.TemporaryDirectory() as d, ThreadPoolExecutor(min(4, os.cpu_count() or 1)) as pool:
            done = list(pool.map(run, [d] * len(jobs), range(len(jobs)), jobs))
        failed = [name for name, ok, _ in done if not ok]
        assert not failed, f"not ended: {failed}"
        cls.res = {"scenes": [s for *_, r in done for s in r["scenes"]]}
        for k in ("country", "streets"):
            cls.res[k] = next((r[k] for *_, r in done if r.get(k)), None)

    def test_never(self):
        bad = [(s["id"], k, get(s, k)) for s in self.res["scenes"] for k in ZERO if get(s, k)]
        self.assertEqual(bad, [])

    def test_data_caps(self):
        for k, cap in CAP.items():
            with self.subTest(k):
                self.assertLessEqual(sum(get(s, k) for s in self.res["scenes"]), cap)

    def test_people_and_boats_exist(self):
        self.assertGreater(sum(get(s, "spawn.walkers") for s in self.res["scenes"]), 100000)
        self.assertGreater(sum(get(s, "spawn.boats") for s in self.res["scenes"]), 3000)
        self.assertGreater(sum(get(s, "spawn.crossers") for s in self.res["scenes"]), 1000)
        self.assertGreater(sum(get(s, "spawn.trainCars") for s in self.res["scenes"]), 5000)

    def test_country(self):
        c = self.res.get("country")
        if not c:
            self.skipTest("no local country archive")
        self.assertGreater(c["houses"], 10_000_000)
        self.assertEqual((c["road"], c["rail"], c["ride"]), (0, 0, 0))

    def test_country_life(self):
        """divworld: the regional life and the sea's vessels break no core/rules.js rule (0 each); diverse and present."""
        life = (self.res.get("country") or {}).get("life")
        if not life:
            self.skipTest("no local country archive")
        rules = ["offCarriageway", "offBuildings", "landOnLand", "vesselOnWater", "inSeason", "laneOk", "groundContact"]
        self.assertEqual({k: life[k] for k in rules}, dict.fromkeys(rules, 0), life.get("worst"))
        self.assertGreater(life["kinds"], 80)
        self.assertGreater(life["sea"], 100)
        # (no "structure": the ponds are painted ground, and the salt pans, all that is left of it, stand from January to July; this looks at 15 December. countrylife.test.mjs holds them)
        for d in ("building", "flora", "animal", "person", "vehicle", "vessel"):
            self.assertGreater(life["byDomain"].get(d, 0), 0, d)

    def test_streets(self):
        # C14 street tiles (blocks of 3 × 3, the default hash sample + each scene's east-edge block): nothing drawn on
        # a carriageway, nothing on a carriageway; what the data maps stays under caps (OSM buildings over tracks, a
        # few hundred mapped overlaps, stilt houses and buildings in mapped water, sim edges through mapped walls)
        st = self.res.get("streets")
        if not st:
            self.skipTest("no local street archive")
        self.assertGreater(st["tiles"], 1000)
        self.assertEqual((st["bRoad"], st["pRoad"], st["pWater"]), (0, 0, 0))  # (pWater: each tile's own square's water, detail/tiles.js ownRings)
        self.assertGreater(st.get("feet", 0), 10_000)  # street furniture and the centre tiles' sim agents on the drawn street layer
        self.assertEqual((st["feetLow"], st["feetHigh"]), (0, 0))
        for k, cap in {"dryOnWater": 230, "wetOnLand": 20}.items():  # (of 1.5 million points of the ground, by the game's own rule against the map's water: 176 and 0 on 28 December; what is left are banks of a metre or two)
            with self.subTest(k):
                self.assertLessEqual(st["drawn"][k], cap, st["drawn"]["worst"][:3])
        print(f"\n    houses over water: {st['bWater']}, and {st.get('bWaterUnder', 0)} with under 2 m2 over it (not counted)")
        for k, cap in {"bRail": 30, "bWater": 120, "bB": 400, "pBuilding": 10, "vInBuilding": 40, "vInWater": 50}.items():
            with self.subTest(k):
                self.assertLessEqual(st[k], cap)
        # osmfull: core/rules.js over the tiles' things (OSM and illustrative): every thing's nature known, the rest
        # under small caps (mapped things the fit squeezes: a pole where the drawn street reaches it)
        if "rules" in st:  # (core/rules.js check over thingProbe: violations by rule)
            self.assertEqual(st["rules"].get("natureKnown", 0), 0)
            for k, cap in {"offCarriageway": 10, "offBuildings": 10, "onSidewalk": 10, "landOnLand": 40}.items():
                with self.subTest(k):
                    self.assertLessEqual(st["rules"].get(k, 0), cap)
        # roads meet across every scene square's edge (the scene's frame, logic.js frameOf, then stitched): no gap over
        # 0.5 m where a street road of the class continues; a few scene roads have none (class change, fitted away)
        sm = st["seams"]
        self.assertGreater(sm["matched"], 4000)
        self.assertLessEqual(sm["max"], 0.5)
        self.assertLessEqual(sm["unmatched"] + sm["paired"], 120)
        self.assertGreater(sm["kerbs"]["n"], 150)  # (the scenes in true metres: kerb to kerb)
        print(f"    road ends without a width: {sm['kerbs']['noWidth']}; buildings on rail named apart: {st.get('bRailNamed')}")
        self.assertEqual([e for e in sm["kerbs"]["noWidth"] if e[-1] != "both"], [])
        print(f"    kerb steps over 0.3 m at scene edges: {len(sm['kerbs']['over'])}: {sm['kerbs']['over']}")
        self.assertLessEqual(sm["kerbs"]["max"], 0.3)


if __name__ == "__main__":
    unittest.main()
