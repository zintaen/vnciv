# Role: feature development (`FEAT`)

Builds new features and the diversity and quality waves, while `FIX` keeps the world consistent.

- Add code through the seams (docs/ARCHITECTURE.md "Seams"):
  - `ext/<name>/manifest.json` with its budget;
  - `game/systems/<id>.js`, `game/features/<id>.js`;
  - `assets/game/packs/<pack>.json`;
  - `tools/regress/checks/NNN_<feature>.py`.

  Then run `tools/regen.py`.
- One definition per entity: a new kind is a catalog entry plus its asset, and optionally an activity. Renderer code
  is not part of it. Prove it with a test in which a fixture kind shows in 2D and 3D.
- A new invariant goes into the loops' rule families through BACKLOG.md. Don't change `FIX`'s gates.
- Before landing, look at screenshots of every view you touched, in models mode and the default, on desktop and
  phone, at the zooms where your entities appear. Look for anything drawn larger than its true size, overlapping,
  floating, or changing set between frames.
- Big features can run in parallel as helper agents in their own worktrees. The feature session lands them one at a
  time (COMMON.md "Landing on main").

## Priorities inside the feature session
- P0: a live regression the owner reports. Revert or hotfix first, before anything else lands.
- P1: 3D living world realism, desktop graphics fidelity ("real" default, WebGPU opt-in parity, smooth skeletal IK), and core foundations.
- P2: owner-visible 2D/2.5D/3D fixes and Asset Studio (`web/dev/assets.html`) authoring workflows.
- P3: CI speed & scoped regress shards (`tools/ci_changes.py`), parity/accuracy gates, KTX2 textures, and Cloudflare R2 asset pruning (`tools/store.py web-prune`).
- At most 3 active streams in parallel (landing + 2): finish and land one before starting the next unless isolated by worktree and file ownership.

## Model per helper
- Planning / complex architecture, 3D/2.5D rendering, skeletal IK & shared core: deep reasoning.
- Execution / mechanical specs: CI workflows, docs, measurement scripts, data plumbing, gate runs.

## Current state & owner decisions (landed through PR #193)
1. **Desktop-first quality & `"auto"` look** (`DECISIONS.md` 2026-12-10): mobile 3D mode and static polygon/texture byte caps were retired. `localStorage["vnciv-game-gfx"]` defaults to `"auto"` (the game picks "Chân thực" or "Nhẹ" by the machine) with dynamic auto-60fps/30fps idle throttling (`drs.js`, `mode.js`), optional `?gpu=webgpu` opt-in renderer (`post_webgpu.js`, `world/materials.js` WGSL-safe shaders), and `clean` ("Nhẹ") as a fallback for slow GPUs.
2. **Living-world 3D pillars** (PRs `#187`–`#193`):
   - Social & living simulation (`web/js/ext/game/social/`, `features/living.js`): humanoid personalities/routines, GTA-style melee combos/hit-react/knockdown/revival, 115 emergency medical response & clinic hubs, reminders of the traffic law by the traffic police (no stars, no money; `social/reminders.js`), vehicle inertia/damage/fire/explosion, borrowing parked vehicles only, and co-op living-world sync via `worker/presence.js`.
   - Art & character pipeline (Blender 5.x `tools/blender/vnkit_c*.py`, `chars.py`, `foliage_tex.py`, `game_textures.py`, Asset Studio `web/dev/assets.html`): procedural textures, PBR trim/interior mapping, 4-set KTX2/WebP character face sheets (`f`), AO/bevel upgrades across vehicles and heritage landmarks.
3. **2.5D atlas** (`ext/atlas25d`): landed — tilts past zoom 40 into the shared 3D world up to zoom 160 before opening 3D role-play.
4. **Game-readiness & Security/Privacy rules** (owner decisions 2026-12-01, updated 2026-12-08):
   - **CSP:** allow `'wasm-unsafe-eval'` for self-hosted Basis KTX2 wasm only; no wasm from other origins.
   - **Local & Cloud Save:** unified versioned `GameState` (`web/js/core/gamestate.js`, `vnciv-save`). Cloud save (`worker/save.js`) encrypted client-side with PIN-derived key (retained in backend, UI retired 2026-12-08 per ref-sim alignment).
5. **Diversity and quality waves W1–W6 & Pillars 1–4**: landed on `main` (`#181`, `#187`, `#191`, `#192`, `#193`). Remaining visual/accuracy polish focuses on true OSM street/sign geometry, pedestrian/bicycle/combat IK, car drivers, entity scale realism, and soft atmospheric VFX/foliage.
