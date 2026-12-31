"""Headless Blender mesh & rig audit/review gate for Atlas role-play assets.

Integrates the offline Scenario Blender Expert scripts (bx_audit, bx_review, bx_rig)
into Atlas's headless Blender 5.x workflow.

Usage:
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/audit_kit.py -- \\
      [--pack trees] [--assets tree_bang,tree_sao] \\
      [--chars man,woman,aodai] \\
      [--vehicles-chars [scooter,sedan]] \\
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
import struct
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
import surface_audit  # noqa: E402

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
    if pack == "trees":
        return 4200  # (bent sprays instead of big crossed cards)
    if pack in ("cover", "props"):
        return 3000
    if name == "cay_da":
        return 12000
    if re.match(r"^(non_la|quat|long_den)$", name):
        return 1500
    if pack in ("animals", "animals2", "wild") or name.startswith("wild_"):
        return 3500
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
        return 8500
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
    packs = json.loads((ROOT / "web/assets/game/kit.json").read_text(encoding="utf-8"))["packs"]
    missing_packs = {p for p in want_packs if not any(x[3] == p for x in found) or set(packs.get(p, {}).get("assets", ())) - seen}  # (a pack two builders fill)
    if missing_assets or missing_packs:
        for fname, tail in (("vnkit_v.py", "build()"), ("vnkit_n.py", "build()"), ("vnkit_d.py", "build()")):
            if (HERE / fname).exists():
                scan(fname, tail)

    missing_assets = set(want_assets) - seen
    missing_packs = {p for p in want_packs if not any(x[3] == p for x in found)}
    if (missing_assets or missing_packs) and (HERE / "vnkit_lm.py").exists():
        ns = _load_script("vnkit_lm.py", "build()")
        mods = [HERE / f for f in sorted(os.listdir(HERE)) if f.startswith("lm_") and f.endswith(".py")]
        if (HERE / "lm").is_dir():
            mods += [HERE / "lm" / f for f in sorted(os.listdir(HERE / "lm")) if f.endswith(".py")]
        for f in mods:
            exec(compile(f.read_text(encoding="utf-8"), f.name, "exec"), ns)  # noqa: S102
        for fn, name, scene, key, kw in ns["LMREG"]:
            pack = kw["pack"]
            split_pack = f"{pack}-{name.removeprefix('lma_')}"
            if name in seen:
                continue
            matched_pack = pack if (want_packs and pack in want_packs) else (split_pack if (want_packs and split_pack in want_packs) else None)
            if matched_pack or (want_assets and name in want_assets):
                found.append((ns, fn, name, matched_pack or split_pack, {**kw, "_lm": (scene, key)}))
                seen.add(name)
    return found


def _render_review(objs, out_dir):
    objs = list(objs) if isinstance(objs, (list, tuple)) else [objs]
    try:
        sheet = bx_review.review(
            objs,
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

        bb = [ob.matrix_world @ Vector(c) for ob in objs for c in ob.bound_box]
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


def _surface(rec):
    """(m2 of faces seen that lie over another one in the same plane: they flicker; parts 25 cm or more from everything
    that stands on the ground: they float). The mesh checks above cannot see either: every part is sound by itself."""
    import numpy as np

    pos = np.array([p for p, _, _ in rec["loops"]], float)
    tris = np.array([t for pr in rec["primitives"] for t in pr["tris"]] if rec.get("primitives") else rec["tris"])
    look = [tuple(round(c * 12) for c in rec["loops"][t[0]][2][:3]) for t in tris]
    P = pos[tris]
    return round(sum(f[2] for f in surface_audit.fights(P, look)[0]), 2), [q for q in surface_audit.loose(P) if q[3] >= 0.25]


def audit_kit(want_packs, want_assets, review_dir=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    specs = _collect_kit_specs(want_packs, want_assets)
    if not specs:
        raise SystemExit(f"audit_kit: no matching kit assets for packs={want_packs} assets={want_assets}")

    col = bpy.data.collections.new("audit_kit")
    bpy.context.scene.collection.children.link(col)
    results = []

    for ns, fn, name, pack, kw in specs:
        if "_lm" in kw:
            scene, key = kw["_lm"]
            L = {"x": kw["at"][0], "y": kw["at"][1], "id": None} if kw.get("at") else ns["row"](scene, key)
            asset_obj = ns["LmAsset"](name, pack, ao_r=kw["ao_r"], note=kw["note"])
            asset_obj.front, asset_obj.place, asset_obj.deck = 0.0, None, None
            asset_obj.hide, asset_obj.rail, asset_obj.site, asset_obj.trees = [], None, None, []
            fn(asset_obj, L)
        else:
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
        is_watercraft = name.startswith(("boat_", "ship_")) or name in (
            "fish_cages",
            "fish_pond",
            "shrimp_pond",
            "lagoon_stakes",
            "lotus_pond",
            "water_hyacinth",
            "seagrass_tuft",
            "reef_coral_patch",
        )
        if not kw.get("ground", True):
            grounded = True
        elif pack.startswith("lma-") or name.startswith("lma_"):
            grounded = -20.0 <= mn[1] <= 0.15
        elif is_watercraft:
            grounded = -10.0 <= mn[1] <= 0.15
        else:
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
        flicker, floating = _surface(rec) if name.startswith("lma_") else (0.0, [])
        if flicker > 0.5:
            errors.append(f"faces_in_one_plane={flicker}m2")
        if floating:
            errors.append(f"floating_parts={len(floating)}")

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
            "flicker_m2": flicker,
            "floating_parts": floating,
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


def _prep_glb_for_blender_import(raw_glb: bytes) -> bytes:
    """Validate _LAMP accessors and strip normalized UBYTE SCALAR custom attributes before Blender's glTF import
    (Blender 5.3 io_scene_gltf2 throws TypeError when loading normalized UNSIGNED_BYTE SCALAR into INT attributes)."""
    if len(raw_glb) < 20 or raw_glb[:4] != b"glTF":
        return raw_glb
    l0, ctype = struct.unpack_from("<II", raw_glb, 12)
    if ctype != 0x4E4F534A:
        return raw_glb
    doc = json.loads(raw_glb[20:20 + l0])
    accs = doc.get("accessors", [])
    bad_attrs = set()
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            for name, idx in list(attrs.items()):
                acc = accs[idx]
                if name == "_LAMP":
                    if acc.get("componentType") != 5121 or not acc.get("normalized") or acc.get("type") != "SCALAR":
                        raise SystemExit(f"audit_kit: invalid _LAMP accessor on {mesh.get('name')}: {acc}")
                if name.startswith("_") and acc.get("componentType") == 5121 and acc.get("normalized") and acc.get("type") == "SCALAR":
                    bad_attrs.add((id(attrs), name))
                    del attrs[name]
    if not bad_attrs:
        return raw_glb
    js = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    rest = raw_glb[20 + l0:]
    return struct.pack("<IIII", 0x46546C67, 2, 20 + len(js) + len(rest), len(js)) + b"JSON" + js + rest


def audit_chars(char_ids=None):
    chars_dir = ROOT / "web/assets/game/chars"
    if not char_ids:
        char_ids = list(json.loads((chars_dir / "chars.json").read_text(encoding="utf-8"))["characters"].keys())
    results = []

    for cid in char_ids:
        gz_path = chars_dir / f"people-{cid}.glb.gz"
        if not gz_path.exists():
            raise SystemExit(f"audit_kit: character archive not found: {gz_path}")

        bpy.ops.wm.read_factory_settings(use_empty=True)
        with tempfile.TemporaryDirectory() as td:
            glb_path = Path(td) / f"people-{cid}.glb"
            glb_path.write_bytes(_prep_glb_for_blender_import(gzip.decompress(gz_path.read_bytes())))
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


def audit_vehicles_chars(vehicle_ids=None, review_dir=None, tri_cap=18000):
    """Audit the 6 player-drivable vehicles in web/assets/game/chars/vehicles.glb.gz."""
    gz_path = ROOT / "web/assets/game/chars/vehicles.glb.gz"
    if not gz_path.exists():
        raise SystemExit(f"audit_kit: vehicles archive not found: {gz_path}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    with tempfile.TemporaryDirectory() as td:
        glb_path = Path(td) / "vehicles.glb"
        glb_path.write_bytes(_prep_glb_for_blender_import(gzip.decompress(gz_path.read_bytes())))
        bpy.ops.import_scene.gltf(filepath=str(glb_path))

    roots = {
        o.name: o
        for o in bpy.data.objects
        if o.parent is None and any(c.type == "MESH" for c in o.children_recursive)
    }
    want = list(vehicle_ids) if vehicle_ids else sorted(roots)
    missing = [v for v in want if v not in roots]
    if missing:
        raise SystemExit(f"audit_kit: vehicle(s) not found in {gz_path.name}: {missing}")

    results = []
    for vid in want:
        root = roots[vid]
        meshes = [o for o in root.children_recursive if o.type == "MESH"]
        verts = tris = ngons = non_planar = zero_area = loose_v = loose_e = flipped = 0
        all_v = []
        for m in meshes:
            rep = bx_audit.audit(m, evaluated=False)
            verts += rep["verts"]
            tris += rep["tris_equivalent"]
            ngons += rep["ngons"]
            non_planar += _non_planar_ngons(m)
            zero_area += rep["zero_area_faces"]
            loose_v += rep["loose_verts"]
            loose_e += rep["loose_edges"]
            flipped += rep["flipped_faces"]
            mw = m.matrix_world
            all_v.extend(mw @ v.co for v in m.data.vertices)

        # import_scene.gltf maps glTF (x, y, z) -> Blender (x, -z, y)
        lo_bl = [min(v[i] for v in all_v) for i in range(3)]
        hi_bl = [max(v[i] for v in all_v) for i in range(3)]
        size = [round(hi_bl[0] - lo_bl[0], 4), round(hi_bl[2] - lo_bl[2], 4), round(hi_bl[1] - lo_bl[1], 4)]
        min_y = round(lo_bl[2], 4)
        finite = all(math.isfinite(x) for x in (*size, min_y))
        wf = next((o for o in root.children_recursive if o.name.endswith(("wheel_f", "wheel_fl"))), None)
        wr = next((o for o in root.children_recursive if o.name.endswith(("wheel_r", "wheel_rl"))), None)
        has_wheels = any("_wheel_" in o.name for o in root.children_recursive)
        grounded = (-0.15 <= min_y <= 0.15) if has_wheels else (-0.6 <= min_y <= 0.05)
        oriented_plus_z = size[2] >= size[0]
        if wf and wr:
            # In Blender Z-up, glTF +Z corresponds to -Y (wf_y < wr_y means front wheel has greater glTF +Z)
            oriented_plus_z = oriented_plus_z and (wf.matrix_world.translation.y < wr.matrix_world.translation.y)

        errors = []
        if non_planar > 0:
            errors.append(f"non_planar_ngons={non_planar}")
        if ngons > 0:
            errors.append(f"ngons={ngons}")
        if zero_area > 0:
            errors.append(f"zero_area_faces={zero_area}")
        if loose_v > 0:
            errors.append(f"loose_verts={loose_v}")
        if loose_e > 0:
            errors.append(f"loose_edges={loose_e}")
        if tris > tri_cap:
            errors.append(f"tris={tris}>{tri_cap}")
        if not finite:
            errors.append("non_finite_bounds")
        if not grounded:
            errors.append(f"min_y={min_y}_not_grounded")
        if not oriented_plus_z:
            errors.append("not_oriented_plus_z")

        entry = {
            "kind": "vehicles_chars",
            "id": vid,
            "meshes": len(meshes),
            "verts": verts,
            "tris": tris,
            "tri_cap": tri_cap,
            "size": size,
            "min_y": min_y,
            "grounded": grounded,
            "oriented_plus_z": oriented_plus_z,
            "ngons": ngons,
            "non_planar_ngons": non_planar,
            "zero_area_faces": zero_area,
            "loose_verts": loose_v,
            "loose_edges": loose_e,
            "flipped_faces": flipped,
            "errors": errors,
            "ok": not errors,
        }
        if review_dir:
            entry["review"] = _render_review(meshes, Path(review_dir) / f"chars_vehicle_{vid}")
        results.append(entry)

    return results


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Headless Blender audit/review for Atlas kit & characters")
    ap.add_argument("--pack", action="append", help="Pack name(s), comma-separated or repeatable")
    ap.add_argument("--assets", action="append", help="Kit asset id(s), comma-separated or repeatable")
    ap.add_argument("--chars", action="append", help="Character id(s), comma-separated or repeatable (or 'all')")
    ap.add_argument("--vehicles-chars", nargs="*", help="Audit player-drivable vehicles in chars/vehicles.glb.gz (all if empty)")
    ap.add_argument("--review-dir", help="Optional output directory for bx_review contact sheets")
    ap.add_argument("--json", help="Optional output JSON report path")
    ap.add_argument("--strict", action="store_true", help="Exit non-zero if any hard check fails")
    args = ap.parse_args(argv)

    want_packs = _split_csv(args.pack)
    want_assets = _split_csv(args.assets)
    want_chars = _split_csv(args.chars)
    want_veh_chars = _split_csv(args.vehicles_chars) if args.vehicles_chars is not None else None
    if want_chars == ["all"]:
        want_chars = list(json.loads((ROOT / "web/assets/game/chars/chars.json").read_text(encoding="utf-8"))["characters"].keys())
        if want_veh_chars is None:
            want_veh_chars = []

    if not (want_packs or want_assets or want_chars or want_veh_chars is not None):
        ap.error("Specify at least one of --pack, --assets, --chars, or --vehicles-chars")

    report = {"kit": [], "chars": [], "vehicles_chars": [], "ok": True}
    if want_packs or want_assets:
        report["kit"] = audit_kit(want_packs, want_assets, review_dir=args.review_dir)
    if want_chars:
        report["chars"] = audit_chars(want_chars)
    if want_veh_chars is not None:
        report["vehicles_chars"] = audit_vehicles_chars(want_veh_chars or None, review_dir=args.review_dir)

    failures = [x for x in report["kit"] + report["chars"] + report["vehicles_chars"] if not x["ok"]]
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
    for item in report["vehicles_chars"]:
        status = "PASS" if item["ok"] else "FAIL"
        print(
            f"[VEH_CHAR {status}] {item['id']}: meshes={item['meshes']} tris={item['tris']}/{item['tri_cap']} "
            f"size={item['size']} min_y={item['min_y']} +z={item['oriented_plus_z']} "
            f"zero={item['zero_area_faces']} ngons={item['ngons']} loose=({item['loose_verts']},{item['loose_edges']}) "
            f"errors={item['errors']}"
        )

    if args.json:
        jp = Path(args.json)
        jp.parent.mkdir(parents=True, exist_ok=True)
        jp.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    summary = {
        "kit_count": len(report["kit"]),
        "chars_count": len(report["chars"]),
        "vehicles_chars_count": len(report["vehicles_chars"]),
        "failures": len(failures),
        "ok": report["ok"],
    }
    print("AUDIT_SUMMARY", json.dumps(summary))

    if args.strict and not report["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
