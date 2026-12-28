# Rules for every role

## Worktrees
- Never work in the main checkout. Each role works in its own worktree: `.worktrees/<role>` on branch `wt/<role>`, or
  `wt/<role>-<topic>` for a side branch. Link the untracked inputs, never commit them:
  `R=$(git rev-parse --path-format=absolute --git-common-dir)/..;
  for d in data/raw data/interim .venv web/dev/h3 web/dev/game web/dev/country web/dev/streets; do ln -s "$R/$d" "$d"; done`. `tests/test_repo_hygiene.py` fails on a committed symlink or an
  absolute home path.
- At start: `git status`, `git log origin/main..HEAD` and any `HANDOFF.patch` in the worktree show what the previous
  session left.
- After every merge of origin/main: `uv run python tools/store.py pull --web`. Lazy web binaries of 200 kB and more
  live on the CDN, not in git, and the merge deletes them from your tree.
- Delete only inside your own worktree. Never `git reset --hard`, `git clean` or `rm -rf` elsewhere. Back up untracked
  files before deleting anything.

## Ownership (to avoid two sessions editing the same file)
| Area | Owner |
|---|---|
| core/traffic.js, core/graph.js, core/rules/{kinematics,traffic,scale,distribution}.js, web/dev/probe2d.js, tools/sweep2d.py, 2D renderers' bug fixes | FIX, 2D |
| core/rules/{contact,conservation,time,domain}.js, tools/validate_world.mjs, tools/perf_heap.py, 3D systems' bug fixes | FIX, 3D |
| New features, ext manifests, catalog growth, art/diversity waves, ext/atlas25d | FEAT |

Editing another role's file needs a stated reason in the commit message, and the change must be small.
Findings outside your scope go into [BACKLOG.md](BACKLOG.md) under the owning role. It merges as a union, so appends
never conflict.

## Landing on main (each session lands its own work; nobody merges by hand)
The heavy gates run on CI (`.github/workflows/gates.yml`) on every pull request to main, as parallel jobs. Runners follow `vars.CI_RUNNER`: self-hosted macOS ARM64 (`["self-hosted","macOS","ARM64","vnciv"]`, 8 shards for `scope=all` or 4 shards for `2d`/`3d`), `ubuntu-x64` (`ubuntu-latest`), or `ubuntu-24.04-arm` (default fallback, 14 shards for `all` or 8 for `2d`/`3d`). Checks covered: unit tests clean and with the web/dev archives, every node test, i18n untranslated 0, `regen.py --check`, `build + smoke` (`smoke_built.py`), full `validate_world`, scoped regress shards balanced by each check's time (`tools/regress/timings.json` and `CHECK_SCOPE` in `tools/regress/runner.py`), and the desktop memory gate measured on the PR head against main's figures (`tools/ci_memory.py`; stored on each push to main by `memory-main.yml`, else measured in the run). A draft PR runs only the fast gates (unit, data, i18n, build + smoke, accuracy), plus the regress checks of each `tools/regress/checks/*.py` file it adds or changes (job `regress-draft`); the full regress, memory and `validate_world` run once it is marked ready and on every later push, and are skipped for a change to docs only (`tools/ci_changes.py --scope` returning `none`). Main is protected: a PR merges itself once the job `gates` is green and the branch is up to date with main. Nothing here depends on one machine's lock. A regress check that fails and then passes on its one retry is logged FLAKY.
`tools/regress/known_failures.txt` is currently empty (`0` entries, guarded by `tests/test_regress_known.py` against re-growing). A real bug goes to BACKLOG.md or is fixed directly, never deferred onto `known_failures.txt`. `REGRESS_SW_GL=1` runs regress on software GL (SwiftShader) on a machine with a GPU.
1. `git fetch && git merge origin/main`, then `uv run python tools/store.py pull --web` (and `pull --dev` if you keep
   local archives), then `uv run python tools/regen.py --check`.
2. Local quick checks only: `uv run python -m unittest discover -s tests`, `python3 tools/i18n/gen.py` (untranslated
   0), and the regress groups you touched (`uv run --with playwright python tools/regress.py <group>`). The full
   regress, perf_heap and full validate_world are CI's job; run them locally only to debug a red CI gate.
3. `git push -u origin HEAD`, then `gh pr create --base main --fill --draft` (the fast gates while you work). When
   the work is done and you report "ready: #N sha", mark it ready in the same step: `gh pr ready N` (the full gates
   start), then `gh pr merge --auto --merge` unless you were told to leave auto-merge off.
4. `gh pr checks --watch`. Red: fix on the branch and push (the run restarts). "Behind main" (another PR landed
   first): `gh pr update-branch`, which re-runs the gates. When it has merged, `gh run watch` the pages deploy on
   main, then open the live page at the spots you changed, in models mode as well as the default.
5. If anything visible breaks live, revert your own merge first (`git revert -m 1 <merge>`, through a PR like any
   change), then diagnose.

## New machine
1. `git clone https://github.com/zintaen/vnciv && cd vnciv && git config merge.ours.driver true`
2. `uv sync --all-groups` (Python deps; the h3 group has the pmtiles reader the archive tests use), Node 22,
   `uv run --with playwright playwright install chromium`.
3. `python3 tools/store.py pull --web` (the large web binaries, about 860 MB). That is enough for the app and the regress
   suite (which checks nothing while one of them is missing): `python -m pipeline serve` and the regress server relay a tile archive missing from web/dev/ from the tiles
   CDN, by range, as the live site reads it.
4. Optional, for offline work and for the tests that read the archive files themselves (validate_world, the
   game_city/country/streets archive tests, which skip without them): `python3 tools/store.py pull --dev` puts the
   archives in web/dev/{h3,game,country,streets} (about 1.2 GB from the tiles CDN, hash-checked). A local copy is always
   preferred.
5. Only to rebuild data (pipeline builders, the game archives): put the R2 keys in `~/.config/vnciv/r2.env` (the
   owner's) and run `uv run python tools/store.py pull` (data/raw, data/interim and the Blender sources from the
   private store). No gate needs them.
6. Check: `uv run python -m unittest discover -s tests` ends OK, and `REGRESS_FILES=010 uv run --with playwright
   python tools/regress.py` passes (one checks file; `REGRESS_FILES` takes file-name prefixes, comma-separated).

## Heavy runs
On one machine, regress, perf_heap, full validate_world, sweeps, Blender and big builds run one at a time across its
sessions:
`sh tools/heavy.sh <command…>`. Up to three run at a time (first come first served, a quarter of the memory free, nice -n 10). A measurement of time or fps runs alone: `HEAVY_ALONE=1 sh tools/heavy.sh <command…>` waits until nothing else runs or waits, and for load ≤ 12.
Iterate on local regress checks with the GPU (the default); use `REGRESS_SW_GL=1` only for one final confirmation
(software GL is 5–10x slower).
`STUTTER=1` makes regress draw with the real graphics chip, also headless (superhero3d 50 s, 282 6 min). It may be used for checks of
places, bodies and rules (282_physics3d, 285, superhero3d, 290, 291, 298), not where the picture is compared; the freeze still runs them without it.
Ports: feature 8780–8784, FIX 2D 8785–8789, FIX 3D 8790–8794, temporary checks 8795–8799. Stop your servers when done.

## Runtime & platform limits (never relax without asking the owner)
- 3D role-play & desktop performance: memory B ≤ 3 GB (3072 MB) and GPU ≤ 2 GB (2048 MB) on the desktop profile
  (`tools/perf_heap.py`: 1440×900, no throttle), medians of 5, direct entry and map→A1; V8's "global consumed"
  churn ratchet (no worse than main) on the desktop measurement.
- 3D role-play downloads, first visit, cold cache (`tools/perf_entry.py`): ≤ 80 MB until the first view is ready, ≤ 120 MB
  in all, 60 s after landing on a street (owner 2026-12-24).
- Lazy loading & platform limits: role-play phases load in order (first/late/landmarks/levels/people); every static
  file under Cloudflare Workers' 25 MiB hard cap (`tests/test_payload_budget.py`, `tests/test_repo_budget.py`); no `.blend`
  files or symlinks tracked in git. Static size/polygon budget caps were retired in 2026-12-10 (`DECISIONS.md`) in favour of runtime budgets.
- Large binaries of 200 kB or more go to the `.gitignore` CDN block, then `tools/store.py web-scan` (and `tools/store.py web-prune` when cleaning orphaned/stale CDN assets). The owner runs `web-push` and `web-verify` (including `-y --prune` when removing deprecated assets) before anything that needs it can land.

## Rules that every change keeps
- One definition per entity: a catalog archetype plus one model source feeds 2D, 2.5D and 3D. Renderers hold no kind
  lists and no copies of rules.
- World invariants live in core/rules/<family>.js, collected by core/rules.js. A fixed class of bug becomes a rule or
  a regress check, which is then a gate for everyone.
- Randomness is seeded, bounded and physically plausible. Sizes: true metres in 3D; in 2D the symbol size law with
  `|Δlog size| ≤ |Δlog scale|`. Buildings and structures are never drawn larger than their true size.
- Nothing passes through anything (owner, 2026-12-25, hard rule). No entity passes through or stands inside another one:
  people, animals, vehicles, trains, boats, buildings, trunks, street things, the hero in flight, the camera. Excepted are
  fluids and the like (water, smoke, dust, rain, light); soft things (leaves, grass, cloth) bend aside. The table of all kinds
  against all kinds, the shapes and the tolerances are `web/js/core/rules/solid.js`. A new kind gets its class there first
  (`solid.test.mjs` fails without it), and stands on free ground (world/place.js occupancy). Things that recover by
  running time back keep to it as well.
- The player moves freely (owner, 2026-12-01). The character or vehicle the player controls may cross grass, parks
  and sidewalks, with no road-only limit. It must never pass through another entity or a solid. NPC traffic and
  people still follow the rules: vehicles on carriageways, people on walkable ground.
- Every finding needs a reproduction. Fix the root cause. No style nits.
- i18n through `t()`, with untranslated 0. Present-first: no history features. One visible opener per feature.
- Public repo: no personal paths, emails, tokens or account IDs in commits. Tokens are read only from
  `~/.config/vnciv/*` or the environment, and never printed.
- An upload to R2, a revert of someone else's work, or anything outward-facing that the permission system refuses
  goes to the owner as step-by-step commands. Never route it through another agent.

How to report, ask, order work and keep the progress page: [RULES.md](RULES.md).
