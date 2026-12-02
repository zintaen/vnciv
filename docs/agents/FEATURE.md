# Role: feature development (`feature`)

Builds new features and the diversity and quality waves, while the two loop sessions keep the world consistent.

- Add code through the seams (docs/ARCHITECTURE.md "Seams"):
  - `ext/<name>/manifest.json` with its budget;
  - `game/systems/<id>.js`, `game/features/<id>.js`;
  - `assets/game/packs/<pack>.json`;
  - `tools/regress/checks/NNN_<feature>.py`.

  Then run `tools/regen.py`.
- One definition per entity: a new kind is a catalog entry plus its asset, and optionally an activity. Renderer code
  is not part of it. Prove it with a test in which a fixture kind shows in 2D and 3D.
- A new invariant goes into the loops' rule families through BACKLOG.md. Don't change their gates.
- Before landing, look at screenshots of every view you touched, in models mode and the default, on desktop and
  phone, at the zooms where your entities appear. Look for anything drawn larger than its true size, overlapping,
  floating, or changing set between frames.
- Big features can run in parallel as helper agents in their own worktrees. The feature session lands them one at a
  time (COMMON.md "Landing on main").

## Priorities inside the feature session
- P0: a live regression the owner reports. Revert or hotfix first, before anything else lands.
- P1: the 2.5D atlas. P2: owner-visible 2D/3D fixes that aren't loop work (e.g. the city view on real communes).
- P3: foundations (types, CI tests, parity gate, accuracy gate, KTX2). P4: big refactors that touch shared files
  (GameState wiring into mode.js). These wait until P1 and the loops' mode.js work have landed.
- Heavy-run order across the session's helpers: landing > P1 > P2 > P3 > P4. At most 3 active streams at a time (landing + 2): finish and land one before starting the next (owner, 2026-12-01: fast and finished beats many in parallel on one machine).

## Model per helper
- Opus: design, debugging, 3D/2.5D rendering, anything that touches shared core or needs judgement.
- Sonnet: mechanical work with clear specs: CI workflows, docs, measurement scripts, data plumbing, gate runs.
- Haiku: lookups and file surveys.

## Current plan (owner decisions)
1. **2.5D atlas** (`wt/atlas25d`).
   - The map stays flat up to zoom 40, then tilts into a plan-oblique view of the shared 3D world, up to zoom 160,
     before A1.
   - The 2D figures stay a constant on-screen size across the band.
   - The world shows only where tiles have loaded.
   - The memory gate is in COMMON.md.
2. **Game-readiness.** The plan follows the architecture review (a local document, written for the owner). The
   likely order:
   - (a) character controller and camera;
   - (b) separating game state from rendering, with the core moving to TypeScript;
   - (c) asset pipeline and animated characters;
   - (d) content authoring for quests, NPCs and dialogue.
   Owner decisions (2026-12-01):
   - **CSP:** allow `wasm-unsafe-eval` for self-hosted wasm only, so KTX2 texture compression (the basis transcoder
     on our own CDN) can be turned on. No wasm from other origins.
   - **Cloud save now** (not file export first). The rules:
     - The save is a versioned GameState with migrations.
     - It is encrypted on the device with a key derived from the player's PIN, and the Worker stores only ciphertext.
     - Personal data (age, gender, appearance details) is never readable server-side.
     - Deleting the account deletes the save.
   - Cloud save details (owner, 2026-12-01). The opt-in box on the sign-in forms is **off by default**: explicit
     consent, per Decree 13. The raw PIN never leaves the device. The client sends only a value derived from it (a
     slow KDF with a per-account salt plus the server pepper), and the save key is derived on a separate path. The
     6-digit PIN space stays a known limit, and the privacy notes must say so plainly. Branch `wt/f4-state`:
     708dc37 (core, new files), 0076225 (wiring, to rebase after T1 and loop3d land).
3. **Diversity and quality waves** W1–W6 in BACKLOG.md, coordinated with the loops that own the files.
