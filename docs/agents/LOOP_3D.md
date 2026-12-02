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
   - (b) Visual realism: the first view and a walk in hn, dn, hcm, hue and at least one rural scene, on desktop and
     phone, in both look tiers.
   - (c) Perf and memory: the memory gate in COMMON.md, triangles per frame, and frame time.
   - (d) Code review of the 3D systems (game/systems, features, stream, life3d) for hard-coded kinds and copies of
     rules.
3. Reproduce each finding, fix the root cause, make it a rule or a regress check, land it, and report to the owner in
   Vietnamese.
4. Health: as in LOOP_2D.md.

## Gates this loop added (keep them green)
- `130_roleplay`, medians of 5:
  - memory B ≤ 300 MB and GPU ≤ 100 MB, for direct entry and for map→A1 (`--from-map 4588,7227,6 --switches 0
    --rides 0 --no-streets`);
  - churn ratchets: 250 for direct entry, 430 for the map path.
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
4. **The bare winter bàng reads as a dead five-prong stick.** It needs a believable bare-branch model, a sparse
   canopy of red leaves, or it keeps its leaves.
5. hn lake start: confirm the start-search time is ≤ 30 ms on the phone profile and entry time is within +50 ms of
   main.
6. GPU on direct entry sits at 96/100 MB, which is a watch item. Every new texture or pack must state its GPU cost.
7. Art waves, tracked in BACKLOG.md:
   - W2: walker, tree and boat kind lists to the catalog;
   - W3: missing LOD levels;
   - W4: trees, W5: facades, W6: characters.

## Handoff from the previous loop session
See the "loop3d" section of [BACKLOG.md](BACKLOG.md).
