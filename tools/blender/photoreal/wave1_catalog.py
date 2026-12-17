"""Mapping and 6-view cropping orchestrator for Wave-1 hero vehicles."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
_ROOT = _HERE.parent.parent.parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

# (catalog vid, refs_index key, pack id, category)
WAVE1_HERO_VEHICLES: list[tuple[str, str, str, str]] = [
    ("car_mazda_3", "car_mazda3", "veh_08a_cars_mitsu_suz_maz", "car"),
    ("yamaha_exciter", "moto_exciter155", "veh_04b_moto_yamaha_suzuki", "2w"),
    ("car_vinfast_vf3", "car_vf3", "veh_06_cars_vn", "car"),
    ("car_hyundai_i10", "car_i10", "veh_09a_cars_hyundai", "car"),
    ("car_toyota_vios", "car_vios", "veh_07_cars_toyota_honda", "car"),
    ("car_vinfast_vfe34", "car_vfe34", "veh_06_cars_vn", "car"),
    ("car_toyota_fortuner", "car_fortuner", "veh_07_cars_toyota_honda", "car"),
    ("car_vinfast_vf8", "car_vf8", "veh_06_cars_vn", "car"),
    ("car_mitsu_xpander", "car_xpander", "veh_08a_cars_mitsu_suz_maz", "car"),
    ("car_ford_ranger", "car_ranger", "veh_10_cars_usa", "car"),
    ("moto_cub_81", "moto_cub81", "veh_03_moto_baocap_misc", "2w"),
    ("honda_wave_alpha", "moto_wave_alpha", "veh_04a_moto_honda", "2w"),
    ("yamaha_sirius", "moto_sirius", "veh_04b_moto_yamaha_suzuki", "2w"),
    ("honda_vision", "moto_vision", "veh_04a_moto_honda", "2w"),
    ("honda_sh", "moto_sh160i", "veh_04a_moto_honda", "2w"),
    ("moto_vespa_sprint", "moto_vespa_sprint", "veh_03_moto_baocap_misc", "2w"),
    ("moto_vinfast_klara_s", "moto_klara_s", "veh_03_moto_baocap_misc", "2w"),
    ("trike_xe_lam_lambretta", "trike_xelam", "veh_05_trikes", "heavy3w"),
    ("trike_ba_gac", "trike_bagac", "veh_05_trikes", "heavy3w"),
    ("bus_vinfast_eb10", "bus_vinbus_thaco", "veh_14_heavy_bus_truck", "heavy3w"),
    ("truck_hino_300", "truck_hino_isuzu", "veh_14_heavy_bus_truck", "heavy3w"),
]


WAVE1_POC_IDS = {"car_mazda_3", "yamaha_exciter"}

_LAYOUT_A = {
    "front": (0.0, 0.0, 1 / 3, 0.42),
    "rear": (1 / 3, 0.0, 2 / 3, 0.42),
    "left": (2 / 3, 0.0, 1.0, 0.42),
    "right": (0.0, 0.50, 1 / 3, 0.92),
    "top": (1 / 3, 0.50, 2 / 3, 0.92),
    "bottom": (2 / 3, 0.50, 1.0, 0.92),
}

_LAYOUT_B = {
    "front": (0.0, 0.0, 1 / 3, 0.43),
    "rear": (1 / 3, 0.0, 2 / 3, 0.43),
    "top": (2 / 3, 0.0, 1.0, 0.43),
    "left": (0.0, 0.50, 1 / 3, 0.93),
    "right": (1 / 3, 0.50, 2 / 3, 0.93),
    "bottom": (2 / 3, 0.50, 1.0, 0.93),
}

VEHICLE_SHEET_LAYOUTS: dict[str, dict[str, tuple]] = {
    "car_vinfast_vf3": {
        "front": (0.0, 0.02, 1 / 3, 0.450),
        "rear": (1 / 3, 0.02, 2 / 3, 0.450),
        "left": (2 / 3, 0.02, 1.0, 0.450),
        "right": (0.0, 0.485, 1 / 3, 0.895),
        "top": (1 / 3, 0.485, 2 / 3, 0.895),
        "bottom": (2 / 3, 0.485, 1.0, 0.895),
    },
    "car_hyundai_i10": {
        "front": (0.0, 0.02, 1 / 3, 0.457),
        "rear": (1 / 3, 0.02, 2 / 3, 0.457),
        "left": (2 / 3, 0.02, 1.0, 0.457),
        "right": (0.0, 0.495, 1 / 3, 0.885),
        "top": (1 / 3, 0.495, 2 / 3, 0.885),
        "bottom": (2 / 3, 0.495, 1.0, 0.885),
    },
    "yamaha_sirius": {
        "front": (0.0, 0.02, 1 / 3, 0.445),
        "rear": (1 / 3, 0.02, 2 / 3, 0.445),
        "left": (2 / 3, 0.02, 1.0, 0.445),
        "right": (0.0, 0.505, 1 / 3, 0.935),
        "top": (1 / 3, 0.505, 2 / 3, 0.935),
        "bottom": (2 / 3, 0.505, 1.0, 0.935),
    },
    "trike_ba_gac": {
        "front": (0.0, 0.02, 1 / 3, 0.446),
        "rear": (1 / 3, 0.02, 2 / 3, 0.446),
        "left": (2 / 3, 0.02, 1.0, 0.446),
        "right": (0.0, 0.485, 1 / 3, 0.894),
        "top": (1 / 3, 0.485, 2 / 3, 0.894),
        "bottom": (2 / 3, 0.485, 1.0, 0.894),
    },
    "trike_xe_lam_lambretta": {
        "front": (0.0, 0.02, 1 / 3, 0.448),
        "rear": (1 / 3, 0.02, 2 / 3, 0.448),
        "left": (2 / 3, 0.02, 1.0, 0.448),
        "right": (0.0, 0.480, 1 / 3, 0.951),
        "top": (1 / 3, 0.480, 2 / 3, 0.951, 90),
        "bottom": (2 / 3, 0.480, 1.0, 0.951, 90),
    },
    "car_vinfast_vfe34": {
        "front": (0.0, 0.02, 1 / 3, 0.474),
        "rear": (1 / 3, 0.02, 2 / 3, 0.474),
        "top": (2 / 3, 0.02, 1.0, 0.474),
        "left": (0.0, 0.510, 1 / 3, 0.869),
        "right": (1 / 3, 0.510, 2 / 3, 0.869),
        "bottom": (2 / 3, 0.510, 1.0, 0.869),
    },
    "car_toyota_fortuner": {
        "front": (0.0, 0.02, 1 / 3, 0.472),
        "rear": (1 / 3, 0.02, 2 / 3, 0.472),
        "top": (2 / 3, 0.02, 1.0, 0.472),
        "left": (0.0, 0.505, 1 / 3, 0.888),
        "right": (1 / 3, 0.505, 2 / 3, 0.888),
        "bottom": (2 / 3, 0.505, 1.0, 0.888),
    },
    "honda_vision": {
        "front": (0.0, 0.02, 1 / 3, 0.479),
        "rear": (1 / 3, 0.02, 2 / 3, 0.479),
        "top": (2 / 3, 0.02, 1.0, 0.479),
        "left": (0.0, 0.510, 1 / 3, 0.934),
        "right": (1 / 3, 0.510, 2 / 3, 0.934),
        "bottom": (2 / 3, 0.510, 1.0, 0.934),
    },
    "honda_sh": {
        "front": (0.0, 0.02, 1 / 3, 0.476),
        "rear": (1 / 3, 0.02, 2 / 3, 0.476),
        "top": (2 / 3, 0.02, 1.0, 0.476),
        "left": (0.0, 0.510, 1 / 3, 0.922),
        "right": (1 / 3, 0.510, 2 / 3, 0.922),
        "bottom": (2 / 3, 0.510, 1.0, 0.922),
    },
    "car_toyota_vios": {
        "front": (0.0, 0.11, 1 / 3, 0.526),
        "rear": (1 / 3, 0.11, 2 / 3, 0.526),
        "top": (2 / 3, 0.11, 1.0, 0.526),
        "left": (0.0, 0.560, 1 / 3, 0.872),
        "right": (1 / 3, 0.560, 2 / 3, 0.872),
        "bottom": (2 / 3, 0.560, 1.0, 0.872),
    },
    "car_vinfast_vf8": {
        "left": (0.0, 0.02, 0.396, 0.435),
        "front": (0.396, 0.02, 0.604, 0.435),
        "right": (0.604, 0.02, 1.0, 0.435),
        "top": (0.0, 0.475, 0.396, 0.873),
        "rear": (0.396, 0.475, 0.604, 0.873),
        "bottom": (0.604, 0.475, 1.0, 0.873),
    },
    "car_mitsu_xpander": {
        "front": (0.0, 0.02, 0.268, 0.448),
        "left": (0.268, 0.02, 0.693, 0.448),
        "top": (0.693, 0.02, 1.0, 0.448),
        "rear": (0.0, 0.480, 0.268, 0.893),
        "right": (0.268, 0.480, 0.693, 0.893),
        "bottom": (0.693, 0.480, 1.0, 0.893),
    },
    "car_ford_ranger": {
        "front": (0.0, 0.02, 0.283, 0.463),
        "left": (0.283, 0.02, 0.718, 0.463),
        "rear": (0.718, 0.02, 1.0, 0.463),
        "right": (0.0, 0.500, 0.342, 0.861),
        "top": (0.342, 0.500, 0.665, 0.861),
        "bottom": (0.665, 0.500, 1.0, 0.861),
    },
    "moto_cub_81": {
        "left": (0.0, 0.02, 0.370, 0.471),
        "front": (0.370, 0.02, 0.630, 0.471),
        "right": (0.630, 0.02, 1.0, 0.471),
        "rear": (0.0, 0.505, 0.340, 0.941),
        "top": (0.340, 0.505, 0.661, 0.941),
        "bottom": (0.661, 0.505, 1.0, 0.941),
    },
    "honda_wave_alpha": {
        "left": (0.0, 0.02, 0.364, 0.518),
        "front": (0.364, 0.02, 0.505, 0.518),
        "rear": (0.505, 0.02, 0.650, 0.518),
        "right": (0.650, 0.02, 1.0, 0.518),
        "top": (0.0, 0.560, 0.500, 0.915),
        "bottom": (0.500, 0.560, 1.0, 0.915),
    },
    "moto_vespa_sprint": {
        "left": (0.0, 0.02, 0.345, 0.461),
        "right": (0.345, 0.02, 0.692, 0.461),
        "front": (0.692, 0.02, 1.0, 0.461),
        "rear": (0.0, 0.495, 0.320, 0.942),
        "top": (0.320, 0.495, 0.673, 0.942),
        "bottom": (0.673, 0.495, 1.0, 0.942),
    },
    "moto_vinfast_klara_s": {
        "front": (0.0, 0.02, 0.292, 0.465),
        "left": (0.292, 0.02, 0.653, 0.465),
        "right": (0.653, 0.02, 1.0, 0.465),
        "rear": (0.0, 0.500, 0.292, 0.926),
        "top": (0.292, 0.500, 0.653, 0.926),
        "bottom": (0.653, 0.500, 1.0, 0.926),
    },
    "bus_vinfast_eb10": {
        "top": (0.0, 0.02, 0.52, 0.359),
        "front": (0.52, 0.02, 0.74, 0.359),
        "rear": (0.74, 0.02, 1.0, 0.359),
        "left": (0.0, 0.395, 0.50, 0.680),
        "right": (0.50, 0.395, 1.0, 0.680),
        "bottom": (0.24, 0.712, 0.76, 0.942),
    },
    "truck_hino_300": {
        "left": (0.0, 0.02, 0.398, 0.459),
        "right": (0.398, 0.02, 0.780, 0.459),
        "front": (0.780, 0.02, 1.0, 0.459),
        "top": (0.0, 0.495, 0.398, 0.905),
        "bottom": (0.398, 0.495, 0.780, 0.905),
        "rear": (0.780, 0.495, 1.0, 0.905),
    },
}

VEHICLE_INSET_PX: dict[str, int] = {"yamaha_sirius": 10, "car_toyota_vios": 4, "car_mitsu_xpander": 4}
LIGHT_PAINT_IDS = {
    "car_toyota_vios",
    "car_hyundai_i10",
    "car_toyota_fortuner",
    "car_mitsu_xpander",
    "honda_vision",
    "honda_sh",
    "truck_hino_300",
}


def prepare_wave1_inputs(refs_index_path: Path, base_dir: Path, force: bool = False) -> Path:
    import crop_6view as c6

    refs = json.loads(refs_index_path.read_text(encoding="utf-8"))
    inputs_root = base_dir / "inputs"
    raw_root = base_dir / "raw"
    jobs = []

    for vid, ref_key, pack_id, cat in WAVE1_HERO_VEHICLES:
        sheet = refs.get(ref_key)
        if not sheet:
            print(f"[wave1] WARN missing ref_key={ref_key} for {vid}")
            continue
        sheet_p = Path(sheet)
        if not sheet_p.exists():
            print(f"[wave1] WARN missing sheet file {sheet_p}")
            continue
        in_dir = inputs_root / vid
        has_all = all((in_dir / f"{v}.png").exists() for v in ("front", "rear", "left", "right", "top", "bottom"))
        if (force and vid not in WAVE1_POC_IDS) or not has_all:
            print(f"[wave1] cropping {vid} from {sheet_p.name}...", flush=True)
            layout = VEHICLE_SHEET_LAYOUTS.get(vid)
            if layout:
                c6.crop_custom6(
                    sheet_p,
                    in_dir,
                    layout,
                    size=1024,
                    inset_px=VEHICLE_INSET_PX.get(vid, 6),
                    thresh=24,
                    soft=10,
                    adaptive=(vid in LIGHT_PAINT_IDS),
                )
            else:
                c6.crop_grid6(sheet_p, in_dir, size=1024)
        hero = in_dir / "hero_34.png"
        src_img = hero if hero.exists() else (in_dir / "left.png")
        out_raw = raw_root / vid
        jobs.append({"id": vid, "pack": pack_id, "kind": cat, "image": str(src_img), "out_dir": str(out_raw)})

    jobs_path = base_dir / "wave1_hy3d_jobs.json"
    jobs_path.write_text(json.dumps(jobs, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[wave1] wrote {len(jobs)} jobs -> {jobs_path}")
    return jobs_path


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--refs-index", required=True, type=Path, help="Path to vehicle_refs/refs_index.json")
    ap.add_argument("--base-dir", default=_ROOT / "data/interim/photoreal_3d", type=Path)
    ap.add_argument("--force", action="store_true", help="Re-crop all non-PoC Wave-1 inputs using VEHICLE_SHEET_LAYOUTS")
    args = ap.parse_args()
    prepare_wave1_inputs(args.refs_index, args.base_dir, force=args.force)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
