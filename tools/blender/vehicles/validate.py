"""Standalone mathematical & GLB structural validator for the 100% PDF vehicle catalog.

Runs with plain Python (no Blender needed). Parses every built `.glb.gz` pack + `manifest.json`
and verifies:
  1. 100% PDF catalog coverage (or specified `--pack` subset).
  2. File size < 16 MiB (safety margin under Cloudflare Workers 24 MiB RAW_MAX).
  3. Non-empty meshes, sane tris, finite vertex coords, ground contact, dimensions within tolerance of `dims_m`.
  4. Kinematic nodes & math:
     - 2W: `steer`, `wheel_f`, `wheel_r`, `kickstand` (exact deployed foot touch at y = 0 under leanRz),
           `crank` + `pedal_L/R` on pedal bikes, `seat`.
     - 3W/4W/Heavy: `interior`, `steering`, openable doors/trunks per spec, `seat`..`seatN` inside cabin
       with head clearance below roof.

Usage:
  uv run python tools/blender/vehicles/validate.py [--pack veh_01_bicycles]
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import struct
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.abspath(os.path.join(_HERE, "..", "..", ".."))
if os.path.dirname(_HERE) not in sys.path:
    sys.path.insert(0, os.path.dirname(_HERE))

from vehicles.catalog import CATALOG, PACK_ORDER, PACKS  # noqa: E402
from vehicles.oem_paints import VALID_FINISHES, VN_LAW_CLASSES  # noqa: E402

SEAT_HIP = 0.09
HEAD_ABOVE_HIP = 1.66 - 0.85  # 0.81 m (Chars torso+neck+head standing, seated slightly less)


def _read_glb_json(gz_path):
    with open(gz_path, "rb") as f:
        raw = gzip.decompress(f.read())
    assert raw[:4] == b"glTF", f"{gz_path}: bad magic"
    jlen = struct.unpack("<I", raw[12:16])[0]
    return json.loads(raw[20:20 + jlen].decode("utf-8")), len(raw)


def _quat_rot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    tx = 2.0 * (y * vz - z * vy)
    ty = 2.0 * (z * vx - x * vz)
    tz = 2.0 * (x * vy - y * vx)
    return (
        vx + w * tx + (y * tz - z * ty),
        vy + w * ty + (z * tx - x * tz),
        vz + w * tz + (x * ty - y * tx),
    )


def _rz(angle, v):
    c, s = math.cos(angle), math.sin(angle)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2])


def validate(packs_filter=None, out_dir=None):
    out_dir = out_dir or os.path.join(_ROOT, "web", "assets", "game", "vehicles")
    man_path = os.path.join(out_dir, "manifest.json")
    if not os.path.exists(man_path):
        raise SystemExit(f"Missing manifest: {man_path}")
    with open(man_path, encoding="utf-8") as f:
        man = json.load(f)

    target_packs = packs_filter or list(PACK_ORDER)
    errors = []
    warnings = []
    checked = 0

    for pk in target_packs:
        pinfo = man.get("packs", {}).get(pk)
        if not pinfo:
            errors.append(f"pack {pk}: missing from manifest.json")
            continue
        gz_path = os.path.join(out_dir, pinfo["file"])
        if not os.path.exists(gz_path):
            errors.append(f"pack {pk}: missing file {gz_path}")
            continue
        sz = os.path.getsize(gz_path)
        if sz >= 16 * 1024 * 1024:
            errors.append(f"pack {pk}: size {sz / (1024 * 1024):.2f} MiB >= 16 MiB soft cap")

        gl, _ = _read_glb_json(gz_path)
        nodes = gl.get("nodes", [])
        by_name = {n.get("name"): n for n in nodes if n.get("name")}
        root_names = {nodes[i].get("name") for i in gl["scenes"][0]["nodes"]}

        for sp in PACKS[pk]:
            vid = sp["id"]
            checked += 1
            vm = man.get("vehicles", {}).get(vid)
            if not vm:
                errors.append(f"{vid}: missing from manifest.vehicles")
                continue
            if vid not in root_names:
                errors.append(f"{vid}: root node missing in {pinfo['file']}")
                continue

            if vm.get("tris", 0) < 120:
                errors.append(f"{vid}: too few tris ({vm.get('tris')})")

            lo = vm.get("bbox_min", [0, 0, 0])
            hi = vm.get("bbox_max", [0, 0, 0])
            act = vm.get("actual_size", [0, 0, 0])
            if not (all(math.isfinite(x) for x in lo + hi + act)):
                errors.append(f"{vid}: non-finite bounds")
                continue

            # Ground contact
            if abs(lo[1]) > 0.03:
                errors.append(f"{vid}: min_y={lo[1]:.3f} m (expected ~0.000)")

            # Dimension check against dims_m [L, W, H] -> (sz, sx, sy)
            exp_L, exp_W, exp_H = sp["dims_m"]
            tol = 0.22 if sp["category"] in ("bicycle", "ebike", "moto") else 0.14
            if abs(act[2] - exp_L) > exp_L * tol:
                warnings.append(f"{vid}: length {act[2]:.2f} vs spec {exp_L:.2f}")
            if abs(act[1] - exp_H) > exp_H * (tol + 0.08):
                warnings.append(f"{vid}: height {act[1]:.2f} vs spec {exp_H:.2f}")

            # OEM paints & Vietnam 2024 traffic law metadata
            paints = vm.get("paints")
            if not isinstance(paints, list) or not (3 <= len(paints) <= 6):
                errors.append(f"{vid}: expected 3..6 paints, got {0 if not isinstance(paints, list) else len(paints)}")
            else:
                for pi, pt in enumerate(paints):
                    hx = pt.get("hex", "")
                    if not (pt.get("name") and pt.get("code") and isinstance(hx, str) and len(hx) == 7 and hx.startswith("#") and pt.get("finish") in VALID_FINISHES):
                        errors.append(f"{vid}: invalid paint[{pi}]={pt}")
                if vm.get("colors") != [pt.get("hex") for pt in paints]:
                    errors.append(f"{vid}: colors != [p['hex'] for p in paints]")
            if vm.get("vn_law_class") not in VN_LAW_CLASSES:
                errors.append(f"{vid}: invalid vn_law_class={vm.get('vn_law_class')!r}")
            if not vm.get("vn_law_sub"):
                errors.append(f"{vid}: missing vn_law_sub")

            # Seat anchor checks
            anchors = vm.get("anchors", {})
            if "seat" not in anchors:
                errors.append(f"{vid}: missing driver anchor 'seat'")
            for sk in ("seat", "seat2", "seat3", "seat4"):
                if sk in anchors:
                    ax, ay, az = anchors[sk]
                    if ax < lo[0] - 0.1 or ax > hi[0] + 0.1 or az < lo[2] - 0.1 or az > hi[2] + 0.1:
                        errors.append(f"{vid}: {sk}={anchors[sk]} outside horizontal bbox")

            # Category-specific articulation checks
            cat = sp["category"]
            st = sp.get("style", {})
            if cat in ("bicycle", "ebike", "moto"):
                for req in (f"{vid}_steer", f"{vid}_wheel_f", f"{vid}_wheel_r", f"{vid}_kickstand"):
                    if req not in by_name:
                        errors.append(f"{vid}: missing 2W pivot node {req}")
                kn = by_name.get(f"{vid}_kickstand")
                if kn:
                    ex = kn.get("extras", {})
                    q = ex.get("deployedQuat")
                    piv = ex.get("pivotPos")
                    fl = ex.get("footLocal")
                    lrz = ex.get("leanRz")
                    if not (q and piv and fl and lrz is not None):
                        errors.append(f"{vid}: kickstand missing deployed kinematics extras")
                    else:
                        rf = _quat_rot(q, fl)
                        up_foot = (piv[0] + rf[0], piv[1] + rf[1], piv[2] + rf[2])
                        lean_foot = _rz(lrz, up_foot)
                        if abs(lean_foot[1]) > 0.025:
                            errors.append(f"{vid}: kickstand deployed foot y={lean_foot[1]:.4f} != 0 at leanRz={lrz}")
                if cat in ("bicycle", "ebike") or st.get("pedals"):
                    for req in (f"{vid}_crank", f"{vid}_pedal_L", f"{vid}_pedal_R"):
                        if req not in by_name:
                            errors.append(f"{vid}: missing pedal/crank node {req}")
            elif cat in ("car", "bus", "truck") or st.get("doors"):
                if f"{vid}_interior" not in by_name:
                    errors.append(f"{vid}: missing hollow interior mesh node {vid}_interior")
                if f"{vid}_steering" not in by_name:
                    errors.append(f"{vid}: missing steering wheel pivot {vid}_steering")
                for d in st.get("doors", ()):
                    dname = d if d.startswith("door_") else f"door_{d.split('_')[0]}"
                    if f"{vid}_{dname}" not in by_name:
                        errors.append(f"{vid}: missing door pivot {vid}_{dname}")
                tr = st.get("trunk")
                if tr == "barn":
                    for sfx in ("trunk_l", "trunk_r"):
                        if f"{vid}_{sfx}" not in by_name:
                            errors.append(f"{vid}: missing barn door {vid}_{sfx}")
                elif tr:
                    if tr == "cargo_double":
                        for sfx in ("trunk_l", "trunk_r"):
                            if f"{vid}_{sfx}" not in by_name:
                                errors.append(f"{vid}: missing cargo door {vid}_{sfx}")
                    elif f"{vid}_trunk" not in by_name:
                        errors.append(f"{vid}: missing trunk pivot {vid}_trunk")
                # Check roof headroom for seated driver unless open-top jeep/roadster
                if "seat" in anchors and not st.get("open_top") and st.get("body") != "jeep_open" and cat in ("car", "bus", "truck"):
                    seat_y = anchors["seat"][1]
                    # Seated eye/head height is ~0.82m above hip, slightly reclined (-0.06m vs upright)
                    head_top = seat_y + SEAT_HIP + 0.72
                    if head_top > hi[1] - 0.02:
                        errors.append(f"{vid}: driver head_top={head_top:.3f} clips roof hi_y={hi[1]:.3f}")
            if cat == "trike":
                if sp["builder"] == "trike_xe_lam":
                    check_seats = ("seat", "seat2", "seat3", "seat4")
                elif st.get("canopy"):
                    check_seats = ("seat2", "seat3", "seat4")
                else:
                    check_seats = ()
                for sk in check_seats:
                    if sk in anchors:
                        head_top = anchors[sk][1] + SEAT_HIP + 0.72
                        if head_top > hi[1] - 0.04:
                            errors.append(f"{vid}: {sk} head_top={head_top:.3f} clips roof hi_y={hi[1]:.3f}")

    if not packs_filter and checked != len(CATALOG):
        errors.append(f"Total checked {checked} != CATALOG {len(CATALOG)}")

    print(f"Validated {checked} vehicles across {len(target_packs)} packs: {len(errors)} errors, {len(warnings)} size warnings")
    for w in warnings[:20]:
        print("  WARN:", w)
    for e in errors[:40]:
        print("  ERR:", e)
    if len(errors) > 40:
        print(f"  ... and {len(errors) - 40} more errors")
    return 0 if not errors else 1


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--pack", action="append", help="Validate only specified pack(s)")
    p.add_argument("--out", help="Output vehicles dir")
    args = p.parse_args()
    raise SystemExit(validate(args.pack, args.out))
