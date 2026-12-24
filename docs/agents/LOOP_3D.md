# Role: continuous 3D audit loop (`loop3d`)

Goal (owner): the entities living in the role-play world are consistent and plausible. Randomness follows basic
physics and maths. The system stays easy to extend, and no entity is designed twice. The loop runs continuously and
audits the latest origin/main.

Worktree `.worktrees/loop3d`, branch `wt/loop3d`, ports 8790–8794. You land your own fixes (COMMON.md).

## A round
1. Merge origin/main, then `store.py pull --web`.
2. Auditors:
   - (a) Invariants: `tools/validate_world.mjs` over all scenes, street tiles and the country layer, for simulated
     minutes.
   - (b) Visual realism: the first view and a walk in hn, dn, hcm, hue and at least one rural scene, on desktop, in
     both look tiers.
   - (c) Perf and memory: the memory gate in COMMON.md, triangles per frame, and frame time.
   - (d) Code review of the 3D systems (game/systems, features, stream, life3d) for hard-coded kinds and copies of
     rules.
3. Reproduce each finding, fix the root cause, make it a rule or a regress check, land it, and report to the owner in
   Vietnamese.
4. Health: as in LOOP_2D.md.

## Gates & checks this loop maintains (keep them green)
- `130_roleplay`, medians of 5:
  - on the desktop profile (`--desktop`: 1440×900, no touch, no throttle; the 3D is desktop-only, owner
    2026-12-08): memory B ≤ 3072 MB and GPU ≤ 2048 MB, for direct entry and for map→A1 (`--from-map 4588,7227,6
    --switches 0 --no-streets`);
  - churn ratchets (desktop, re-based 2026-12-08 at the measured mean × 1.10): 570 for direct entry, 570 for the map
    path; CI judges head against main measured the same way (`tools/ci_memory.py`).
- `261_desktop3d`: desktop entry via 🎮 / `#game=` and scene switching without WebGL/buffer errors (mobile 3D mode retired 2026-12-10 per `DECISIONS.md`).
- `210_camera3d`:
  - in hn, dn, hcm and hue, near crowns (within 15 m) cover ≤ 10% of the first view, and the start is on a sidewalk;
  - in hn, the lake is in frame.
- `220_country3d`: walk out over the country layer with 0 WebGL errors.
- `270_signals3d` – `276_perf_quality_webgpu`: traffic signals & street-name plates, seamless streaming, living-world social/combat/EMS/pursuit/IK mechanics (`272_living3d`), release pillars (`275_release_pillars`), default `"real"` quality / auto-60fps / WebGPU node parity (`276_perf_quality_webgpu`), and what crashes, wind and passers-by do to vehicles, props, clothes and animals (`278_crash3d`).
- `230_accuracy` (`tools/accuracy.py --gate`): roads ≤ 3 m mean offset vs OSM, landmarks ≤ 2 m / ≤ 5°.
- `validate_world`: every must-be-zero count stays 0, and the caps hold.

## Current baseline & focus (post PR #193)
- **Resolved items**: camera free orbit, parking occupancy & sidewalk separation, bare winter bàng branching, W2–W6 art waves, `known_failures.txt` cleared (`0` entries), living-world 3D hubs/combat/vehicle physics/EMS/pursuit/WebGPU opt-in (`#187`–`#193`), legacy `'s'` low-res character texture tier retired.
- **Active focus**: only start `loop3d` rounds when explicitly requested by the owner (`AGENTS.md`); current manual owner priorities are entity/world realism (car drivers, true bicycle pedaling IK, natural walking/combat animations, wanted clearing on hospital revive, exact 1 m OSM streets + QCVN 41:2019 signs, real-world vehicle/tree/building proportions, and volumetric-style clouds/smoke/foliage).

## Handoff from the previous loop session
See the "loop3d" section of [BACKLOG.md](BACKLOG.md).
