"""Headless Blender mesh & rig audit/review gate for Atlas role-play assets.

Integrates the offline Scenario Blender Expert scripts (bx_audit, bx_review, bx_rig)
into Atlas's headless Blender 5.x workflow.

Usage:
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/audit_kit.py -- \\
      [--pack trees] [--assets tree_bang,tree_sao] \\
      [--chars man,woman,aodai] \\
      [--review-dir /abs/out/dir] \\
      [--json /abs/report.json] \\
      [--strict]
"""
import argparse
import gzip
import json
import math
import os
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
SKILLS = ROOT / ".agents/skills"

for rel in (
    "scenario-blender-expert/scripts",
    "scenario-blender-rigging/scripts",
):
    p = str(SKILLS / rel)
    if p not in sys.path:
        sys.path.insert(0, p)

if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import bmesh  # noqa: E402
import bpy  # noqa: E402
import bx_audit  # noqa: E402
import bx_review  # noqa: E402
import bx_rig  # noqa: E402

PLANT_RE = re.compile(
    r"^(tree_|palm_|bamboo_|banyan_|blossom_tree|mangrove_|cay_|forest_|plantation_|"
    r"crop_|rice_|tea_bush|coffee_|rubber_tree|sugarcane|banana_|seagrass|water_hyacinth|cover_)"
)


def _split_csv(vals):
    out = []
    for v in vals or []:
        for part in v.split(","):
            part = part.strip()
            if part and part not in out:
                out.append(part)
    return out


def _load_script(fname, tail):
    path = HERE / fname
    src = path.read_text(encoding="utf-8").rstrip()
    if not src.endswith(tail):
        raise SystemExit(f"audit_kit: {fname} no longer ends with {tail}")
    ns = {"__file__": str(path), "__name__": "audit_kit_loader"}
    exec(compile(src[: -len(tail)], str(path), "exec"), ns)  # noqa: S102
    return ns


def _tri_cap(name, pack):
    if pack in ("trees", "cover", "props"):
        return 3000
    if name == "cay_da":
        return 12000
    if re.match(r"^(non_la|quat|long_den)$", name):
        return 1500
    if re.match(r"^veh_(underbone|scooter|xeom|xichlo|bagac)$", name):
        return 5000
    if re.match(r"^(veh_|boat_|cable_|train_|metro_)", name) or pack in (
        "vehicles",
        "vehicles2",
        "vehicles3",
        "vehicles4",
        "boats",
        "boats2",
        "ships",
        "culture-rail",
    ):
        return 6000
    if pack.startswith("lma-"):
        return 40000
    if pack in (
        "nhaong",
        "midrise",
        "regional",
        "trees2",
        "trees3",
        "culture-village",
        "culture-street",
        "culture-home",
        "culture-water",
    ):
        return 12000
    return 9000


def _collect_kit_specs(want_packs, want_assets):
    """Collect (ns, fn, name, pack, kw) from vnkit.py first, then auxiliary builders if needed."""
    loaders = [("vnkit.py", "main()")]
    found = []
    seen = set()

    def scan(fname, tail):
        ns = _load_script(fname, tail)
        for fn, name, pack, kw in ns["REG"]:
            if name in seen:
                continue
            if (want_packs and pack in want_packs) or (want_assets and name in want_assets):
                found.append((ns, fn, name, pack, kw))
                seen.add(name)

    for fname, tail in loaders:
        scan(fname, tail)

    missing_assets = set(want_assets) - seen
    missing_packs = {p for p in want_packs if not any(x[3] == p for x in found)}
    if missing_assets or missing_packs:
        for fname, tail in (("vnkit_v.py", "build()"), ("vnkit_n.py", "build()"), ("vnkit_d.py", "build()")):
            if (HERE / fname).exists():
                scan(fname, tail)
    return found


def _render_review(ob, out_dir):
    try:
        sheet = bx_review.review(
            [ob],
            str(out_dir),
            views=("front", "right", "threequarter", "top"),
            modes=("silhouette", "matcap", "wire"),
            res=480,
        )
        return {"sheet": sheet, "fallback": False}
    except Exception as exc:  # pragma: no cover - defensive fallback for Blender minor deltas
        # Fallback: single clean EEVEE 3/4 still if Workbench review hits a driver snag
        sc = bpy.context.scene
        sc.render.engine = "BLENDER_EEVEE"
        sc.render.resolution_x = sc.render.resolution_y = 512
        cam = bpy.data.objects.new("AK_cam", bpy.data.cameras.new("AK_cam"))
        sc.collection.objects.link(cam)
        sc.camera = cam
        from mathutils import Vector

        bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        lo = Vector([min(v[i] for v in bb) for i in range(3)])
        hi = Vector([max(v[i] for v in bb) for i in range(3)])
        ctr, span = (lo + hi) / 2, max((hi - lo).length, 1.0)
        d = Vector((-0.7, -1.0, 0.45)).normalized()
        cam.location = ctr + d * (span * 1.45)
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        os.makedirs(out_dir, exist_ok=True)
        out_png = str(Path(out_dir) / "fallback_3q.png")
        sc.render.filepath = out_png
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam)
        return {"sheet": out_png, "fallback": True, "error": str(exc)}


def _check_exported_tris(rec):
    """Count zero-area exported triangles and invalid normals from Asset.build() output."""
    loops = rec.get("loops", [])
    zero_tris = 0
    bad_normals = 0
    for _, nrm, _ in loops:
        if len(nrm) != 3 or not all(math.isfinite(c) for c in nrm):
            bad_normals += 1
        else:
            nl = math.sqrt(nrm[0] * nrm[0] + nrm[1] * nrm[1] + nrm[2] * nrm[2])
            if nl < 0.5:
                bad_normals += 1
    for i0, i1, i2 in rec.get("tris", []):
        p0, p1, p2 = loops[i0][0], loops[i1][0], loops[i2][0]
        ax, ay, az = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        bx, by, bz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
        cx = ay * bz - az * by
        cy = az * bx - ax * bz
        cz = ax * by - ay * bx
        area = 0.5 * math.sqrt(cx * cx + cy * cy + cz * cz)
        if not math.isfinite(area) or area < 1e-12:
            zero_tris += 1
    return zero_tris, bad_normals


def _non_planar_ngons(ob, tol=0.005):
    """Count >4-gon faces whose vertices deviate from their face plane by more than `tol` m."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.normal_update()
    bad = 0
    for f in bm.faces:
        if len(f.verts) <= 4:
            continue
        ctr = f.calc_center_median()
        nrm = f.normal
        if max(abs((v.co - ctr).dot(nrm)) for v in f.verts) > tol:
            bad += 1
    bm.free()
    return bad


def audit_kit(want_packs, want_assets, review_dir=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    specs = _collect_kit_specs(want_packs, want_assets)
    if not specs:
        raise SystemExit(f"audit_kit: no matching kit assets for packs={want_packs} assets={want_assets}")

    col = bpy.data.collections.new("audit_kit")
    bpy.context.scene.collection.children.link(col)
    results = []

    for ns, fn, name, pack, kw in specs:
        asset_obj = ns["Asset"](name, pack, **kw)
        fn(asset_obj)
        rec = asset_obj.build(col)
        ob = col.objects[name]

        mesh_rep = bx_audit.audit(ob, evaluated=False)
        zero_tris, bad_normals = _check_exported_tris(rec)
        non_planar_ngons = _non_planar_ngons(ob)
        tris = rec.get("tri_count", len(rec["tris"]))
        verts = len(rec.get("loops", []))
        size = rec["size"]
        mn = rec["min"]
        attrs = rec.get("attrs", {})
        has_col = "Col" in ob.data.color_attributes
        is_plant = bool(PLANT_RE.match(name))
        has_wind = "_WIND" in attrs
        has_uv = "TEXCOORD_0" in attrs or bool(ob.data.uv_layers)
        cap = _tri_cap(name, pack)
        finite = all(math.isfinite(x) for x in (*size, *mn))
        grounded = -0.15 <= mn[1] <= 0.15

        # Static kit meshes intentionally use planar seg-gon end caps (lathe/sweep) that
        # Asset.build() triangulates via calc_loop_triangles(); raw_ngons is informational,
        # while non-planar ngons and exported triangles enforce strict checks.
        errors = []
        if non_planar_ngons > 0:
            errors.append(f"non_planar_ngons={non_planar_ngons}")
        if mesh_rep["zero_area_faces"] > 0:
            errors.append(f"zero_area_faces={mesh_rep['zero_area_faces']}")
        if zero_tris > 0:
            errors.append(f"degenerate_export_tris={zero_tris}")
        if bad_normals > 0:
            errors.append(f"bad_normals={bad_normals}")
        if mesh_rep["loose_verts"] > 0:
            errors.append(f"loose_verts={mesh_rep['loose_verts']}")
        if mesh_rep["loose_edges"] > 0:
            errors.append(f"loose_edges={mesh_rep['loose_edges']}")
        if tris > cap:
            errors.append(f"tris={tris}>{cap}")
        if not has_col:
            errors.append("missing_Col_attribute")
        if not finite:
            errors.append("non_finite_bounds")
        if not grounded:
            errors.append(f"min_y={mn[1]}_not_grounded")
        if is_plant and not has_wind:
            errors.append("plant_missing_WIND")

        entry = {
            "kind": "kit",
            "name": name,
            "pack": pack,
            "verts_mesh": mesh_rep["verts"],
            "verts_loops": verts,
            "faces": mesh_rep["faces"],
            "tris": tris,
            "tri_cap": cap,
            "size": size,
            "min": mn,
            "has_col": has_col,
            "is_plant": is_plant,
            "has_wind": has_wind,
            "has_uv": has_uv,
            "grounded": grounded,
            "raw_ngons": mesh_rep["ngons"],
            "non_planar_ngons": non_planar_ngons,
            "zero_area_faces": mesh_rep["zero_area_faces"],
            "zero_area_tris": zero_tris,
            "degenerate_export_tris": zero_tris,
            "bad_normals": bad_normals,
            "loose_verts": mesh_rep["loose_verts"],
            "loose_edges": mesh_rep["loose_edges"],
            "duplicate_verts": mesh_rep["duplicate_verts"],
            "flipped_faces": mesh_rep["flipped_faces"],
            "non_manifold_edges": mesh_rep["non_manifold_edges"],
            "boundary_loops_count": len(mesh_rep["boundary_loops"]),
            "errors": errors,
            "ok": not errors,
        }

        if review_dir:
            entry["review"] = _render_review(ob, Path(review_dir) / name)

        results.append(entry)

    return results


def audit_chars(char_ids):
    chars_dir = ROOT / "web/assets/game/chars"
    results = []

    for cid in char_ids:
        gz_path = chars_dir / f"people-{cid}.glb.gz"
        if not gz_path.exists():
            raise SystemExit(f"audit_kit: character archive not found: {gz_path}")

        bpy.ops.wm.read_factory_settings(use_empty=True)
        with tempfile.TemporaryDirectory() as td:
            glb_path = Path(td) / f"people-{cid}.glb"
            glb_path.write_bytes(gzip.decompress(gz_path.read_bytes()))
            bpy.ops.import_scene.gltf(filepath=str(glb_path))

        arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
        if not arms:
            raise SystemExit(f"audit_kit: no armature found in {gz_path.name}")
        arm = arms[0]
        skinned_meshes = [
            o
            for o in bpy.data.objects
            if o.type == "MESH"
            and (
                any(m.type == "ARMATURE" for m in o.modifiers)
                or len(o.vertex_groups) > 0
            )
        ]
        if not skinned_meshes:
            raise SystemExit(f"audit_kit: no skinned mesh found in {gz_path.name}")

        # Prefer the LOD0 char node matching cid if multiple exist
        target_mesh = next(
            (o for o in skinned_meshes if o.name == cid or cid in o.name.lower()),
            skinned_meshes[0],
        )

        mesh_rep = bx_audit.audit(target_mesh, evaluated=False)
        rig_rep = bx_rig.weight_report(target_mesh, arm, expect_inside=True)

        errors = []
        if rig_rep["unweighted"] > 0:
            errors.append(f"unweighted={rig_rep['unweighted']}")
        if rig_rep["over4"] > 0:
            errors.append(f"over4={rig_rep['over4']}")
        if mesh_rep["zero_area_faces"] > 0:
            errors.append(f"zero_area_faces={mesh_rep['zero_area_faces']}")
        if mesh_rep["ngons"] > 0:
            errors.append(f"ngons={mesh_rep['ngons']}")
        if mesh_rep["loose_verts"] > 0:
            errors.append(f"loose_verts={mesh_rep['loose_verts']}")

        results.append(
            {
                "kind": "char",
                "id": cid,
                "object": target_mesh.name,
                "armature": arm.name,
                "bones": len(arm.data.bones),
                "verts": mesh_rep["verts"],
                "tris": mesh_rep["tris_equivalent"],
                "ngons": mesh_rep["ngons"],
                "zero_area_faces": mesh_rep["zero_area_faces"],
                "loose_verts": mesh_rep["loose_verts"],
                "loose_edges": mesh_rep["loose_edges"],
                "unweighted": rig_rep["unweighted"],
                "over_4_influences": rig_rep["over4"],
                "max_influences": rig_rep["max_influences"],
                "sum_dev": rig_rep["sum_dev"],
                "empty_major": rig_rep["empty_major"],
                "mirror_err": rig_rep["mirror_err"],
                "mirror_pairs_sampled": rig_rep["mirror_pairs_sampled"],
                "errors": errors,
                "ok": not errors,
            }
        )

    return results


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Headless Blender audit/review for Atlas kit & characters")
    ap.add_argument("--pack", action="append", help="Pack name(s), comma-separated or repeatable")
    ap.add_argument("--assets", action="append", help="Kit asset id(s), comma-separated or repeatable")
    ap.add_argument("--chars", action="append", help="Character id(s), comma-separated or repeatable")
    ap.add_argument("--review-dir", help="Optional output directory for bx_review contact sheets")
    ap.add_argument("--json", help="Optional output JSON report path")
    ap.add_argument("--strict", action="store_true", help="Exit non-zero if any hard check fails")
    args = ap.parse_args(argv)

    want_packs = _split_csv(args.pack)
    want_assets = _split_csv(args.assets)
    want_chars = _split_csv(args.chars)

    if not (want_packs or want_assets or want_chars):
        ap.error("Specify at least one of --pack, --assets, or --chars")

    report = {"kit": [], "chars": [], "ok": True}
    if want_packs or want_assets:
        report["kit"] = audit_kit(want_packs, want_assets, review_dir=args.review_dir)
    if want_chars:
        report["chars"] = audit_chars(want_chars)

    failures = [x for x in report["kit"] + report["chars"] if not x["ok"]]
    report["ok"] = len(failures) == 0

    for item in report["kit"]:
        status = "PASS" if item["ok"] else "FAIL"
        print(
            f"[KIT {status}] {item['pack']}/{item['name']}: tris={item['tris']}/{item['tri_cap']} "
            f"size={item['size']} min_y={item['min'][1]} zero={item['zero_area_faces']} "
            f"exp_zero={item['degenerate_export_tris']} raw_ngons={item['raw_ngons']} "
            f"non_planar={item['non_planar_ngons']} loose=({item['loose_verts']},{item['loose_edges']}) "
            f"errors={item['errors']}"
        )
    for item in report["chars"]:
        status = "PASS" if item["ok"] else "FAIL"
        print(
            f"[CHAR {status}] {item['id']} ({item['object']}): verts={item['verts']} tris={item['tris']} "
            f"bones={item['bones']} unweighted={item['unweighted']} over4={item['over_4_influences']} "
            f"max_inf={item['max_influences']} sym_err={item['mirror_err']} errors={item['errors']}"
        )

    if args.json:
        jp = Path(args.json)
        jp.parent.mkdir(parents=True, exist_ok=True)
        jp.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    summary = {
        "kit_count": len(report["kit"]),
        "chars_count": len(report["chars"]),
        "failures": len(failures),
        "ok": report["ok"],
    }
    print("AUDIT_SUMMARY", json.dumps(summary))

    if args.strict and not report["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
