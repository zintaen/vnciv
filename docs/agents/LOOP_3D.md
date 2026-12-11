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

## Gates this loop added (keep them green)
- `130_roleplay`, medians of 5:
  - on the desktop profile (`--desktop`: 1440×900, no touch, no throttle; the 3D is desktop-only, owner
    2026-12-08): memory B ≤ 3072 MB and GPU ≤ 2048 MB, for direct entry and for map→A1 (`--from-map 4588,7227,6
    --switches 0 --no-streets`);
  - churn ratchets (desktop, re-based 2026-12-08 at the measured mean × 1.10): 570 for direct entry, 570 for the map
    path; CI judges head against main measured the same way (tools/ci_memory.py).
- `261_desktop3d`: a phone has no 🎮 and a `#game=` link says "3D mode is for computers" without building a world.
- `210_camera3d`:
  - in hn, dn, hcm and hue, near crowns (within 15 m) cover ≤ 10% of the first view, and the start is on a sidewalk;
  - in hn, the lake is in frame.
- `220_country3d`: walk out over the country layer with 0 WebGL errors.
- `validate_world`: every must-be-zero count stays 0, and the caps hold.

## Backlog in priority order (owner reports, 2026-12-01)
1. **Camera can't orbit 360°.** Drag yaw is free, but walking or driving swings the camera back behind the player
   (mode.js, the walk and car branches), and pitch is clamped to 0.08–1.35 rad. Orbit must be free and persistent:
   re-centre only on an explicit action or after an idle delay, never while dragging. Add keyboard orbit (Q/E), and
   check touch.
2. **Parking.**
   - A car parked on the sidewalk clips into a row of parked motorbikes.
   - Riders sit on parked bikes.
   - Bodies interpenetrate.

   Parking rows need slots sized from catalog bodies, with no overlap, and riders only on moving vehicles. Gate it in
   `validate_world`.
3. **A parked motorbike inside a tree trunk.** Parked vehicles, stalls and clutter must not intersect trunks, poles,
   walls or each other. Extend the contact rules.
4. **The bare winter bàng reads as a dead five-prong stick.** Multi-order curved pagoda boughs, Murray-tapered
   lateral forks, apical twigs, and golden-angle tier stagger were added in `tools/blender/vnkit_c_foliage.py`
   (`tree_bang`, pack `trees` rebuilt); keep an eye on winter bare-crown readability in the next visual sweep.
5. hn lake start: confirm the start-search time is ≤ 30 ms and entry time is within +50 ms of main.
6. Every new texture or pack must state its GPU cost (desktop budget 2048 MB since 2026-12-08).
7. Art waves, tracked in BACKLOG.md:
   - W2: resolved (walkers, flora, vessels, detail/draw, detail/tiles read from catalog).
   - W3 (resolved in PR #181): `tree_bach_dan` LOD0–3 + impostor, `midrise` LOD1–3, `trees2/3` LOD2–3 + impostors; `house_cap4` stays LOD0–1 (672 tris).
   - W4 (11 multi-order `vnkit_c_foliage.py` trees + cross-card impostors), W5 (Trim Sheet PBR, interior mapping `nhaong`/`midrise`, 40 `lm/*` landmarks), W6 (MakeHuman, hair cards, Cycles bakes, KTX2, GPU instanced skinning): resolved in PR #181.

## Handoff from the previous loop session
See the "loop3d" section of [BACKLOG.md](BACKLOG.md).
