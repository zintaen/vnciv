"""Blender headless batch builder for all 20 PDF vehicle packs.

Usage:
  blender --background --python tools/blender/vehicles/build_all.py
  blender --background --python tools/blender/vehicles/build_all.py -- --pack veh_01_bicycles --pack veh_05_trikes
"""
from __future__ import annotations

import fcntl
import json
import os
import sys
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.abspath(os.path.join(_HERE, "..", "..", ".."))
if os.path.dirname(_HERE) not in sys.path:
    sys.path.insert(0, os.path.dirname(_HERE))

from vehicles.catalog import BY_ID, PACK_ORDER, PACKS  # noqa: E402
from vehicles.core import build_pack  # noqa: E402


def _builder_for(builder_name):
    if builder_name.startswith(("bicycle_", "moped_", "scooter_", "underbone_", "moto_")):
        from vehicles.builders_2w import build_2w
        return build_2w
    if builder_name.startswith("trike_"):
        from vehicles.builders_3w import build_3w
        return build_3w
    if builder_name == "car_monocoque":
        from vehicles.builders_cars import build_car
        return build_car
    if builder_name.startswith(("bus_", "truck_")):
        from vehicles.builders_heavy import build_heavy
        return build_heavy
    raise ValueError(f"Unknown vehicle builder: {builder_name}")


def _dispatch_pack(pack_name, specs, out_dir):
    def _build_one(B, sp):
        fn = _builder_for(sp["builder"])
        return fn(B, sp)

    return build_pack(pack_name, specs, _build_one, out_dir)


def _update_manifest(out_dir, pack_results, full_reset=False):
    os.makedirs(out_dir, exist_ok=True)
    lock_path = os.path.join(out_dir, ".manifest.lock")
    man_path = os.path.join(out_dir, "manifest.json")
    with open(lock_path, "w") as lf:
        fcntl.flock(lf, fcntl.LOCK_EX)
        if not full_reset and os.path.exists(man_path):
            with open(man_path, encoding="utf-8") as f:
                man = json.load(f)
        else:
            man = {"version": 1, "pack_order": [], "packs": {}, "vehicles": {}}
        packs = man.setdefault("packs", {})
        vehs = man.setdefault("vehicles", {})
        for pk, res in pack_results.items():
            packs[pk] = {
                "file": res["file"],
                "count": res["count"],
                "bytes": res["bytes"],
                "glb_bytes": res["glb_bytes"],
            }
            for vid, vmeta in res["vehicles"].items():
                sp = BY_ID.get(vid)
                if sp:
                    vmeta["paints"] = sp["paints"]
                    vmeta["colors"] = sp["colors"]
                    vmeta["vn_law_class"] = sp["vn_law_class"]
                    vmeta["vn_law_sub"] = sp["vn_law_sub"]
                    vmeta["ref_sheet"] = sp["ref_sheet"]
                    vmeta["ref_exact"] = sp["ref_exact"]
                vehs[vid] = vmeta
        man["pack_order"] = [p for p in PACK_ORDER if p in packs]
        man["total_vehicles"] = len(vehs)
        man["total_bytes"] = sum(p["bytes"] for p in packs.values())
        tmp = man_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(man, f, indent=1, ensure_ascii=False)
        os.replace(tmp, man_path)
    print(f"manifest.json updated: {man['total_vehicles']} vehicles across {len(packs)} packs ({man['total_bytes'] / (1024 * 1024):.2f} MiB)")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    sel_packs = []
    out_dir = os.path.join(_ROOT, "web", "assets", "game", "vehicles")
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--pack" and i + 1 < len(argv):
            sel_packs.extend(p.strip() for p in argv[i + 1].split(",") if p.strip())
            i += 2
        elif a == "--out" and i + 1 < len(argv):
            out_dir = argv[i + 1]
            i += 2
        else:
            i += 1

    target_packs = sel_packs or list(PACK_ORDER)
    for p in target_packs:
        if p not in PACKS:
            raise SystemExit(f"Unknown pack: {p}")

    t0 = time.monotonic()
    results = {}
    for p in target_packs:
        t1 = time.monotonic()
        results[p] = _dispatch_pack(p, PACKS[p], out_dir)
        print(f"  finished {p} in {time.monotonic() - t1:.1f}s")
    _update_manifest(out_dir, results, full_reset=(not sel_packs))
    print(f"ALL DONE in {time.monotonic() - t0:.1f}s")


if __name__ == "__main__":
    main()
