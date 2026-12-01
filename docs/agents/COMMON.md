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
| core/traffic.js, core/graph.js, core/rules/{kinematics,traffic,scale,distribution}.js, web/dev/probe2d.js, tools/sweep2d.py, 2D renderers' bug fixes | loop2d |
| core/rules/{contact,conservation,time,domain}.js, tools/validate_world.mjs, tools/perf_heap.py, 3D systems' bug fixes | loop3d |
| New features, ext manifests, catalog growth, art/diversity waves, ext/atlas25d | feature |

Editing another role's file needs a stated reason in the commit message, and the change must be small.
Findings outside your scope go into [BACKLOG.md](BACKLOG.md) under the owning role. It merges as a union, so appends
never conflict.

## Landing on main (each session lands its own work)
1. `git fetch && git merge origin/main`, then `tools/store.py pull --web`, then `uv run python tools/regen.py --check`.
2. Gates on that exact tip:
   - Clean clone, no data: `uv run python -m unittest discover -s tests`. Then the same with data linked, including
     `tests.test_validate_world`.
   - `python3 tools/i18n/gen.py` must end with untranslated 0.
   - `node tools/validate_world.mjs` (full).
   - `uv run --with playwright python tools/regress.py`: the full run, with the rules-2D checks in sprites and models
     mode (`?twofive=1`).
   - `tools/perf_heap.py` (the memory gate below).
   - `tools/build.py` and `tools/smoke_built.py`.
   - Tree scan: `for c in $(git log --format=%h origin/main..HEAD); do git ls-tree -r $c | grep '^120000'; done`
     must print nothing.
3. `git push origin HEAD:main`, fast-forward only. If it's rejected, main moved: go back to 1. If the new main
   commits touch none of your files, the unit tests plus your own regress groups are enough on the re-run.
4. `gh run watch` until test, build and deploy are green. Then open the live page at the spots you changed, in models
   mode as well as the default.
5. If anything visible breaks live, revert your own merge first (`git revert -m 1 <merge>`), then diagnose.

## Heavy runs
Regress, perf_heap, full validate_world, sweeps, Blender and big builds run one at a time across all sessions:
`sh tools/heavy.sh <command…>`. It waits for the shared lock and for load ≤ 12, and runs the command with nice -n 10.
Ports: feature 8780–8784, loop2d 8785–8789, loop3d 8790–8794, temporary checks 8795–8799. Stop your servers when done.

## Budgets (owner decisions; never raise one without asking the owner)
- Phone memory: true JS peak + held ArrayBuffers + DOM ≤ 300 MB, and GPU ≤ 100 MB, as medians of 5 on every path
  (direct entry, map→A1, 2.5D steps). V8's "global consumed" is only a churn ratchet: no worse than main.
- Eager payload: first paint and startup caps on source gzip, unchanged. Lazy features are capped on the built wire
  size (`budget.built` in each manifest, `tests/test_payload_built.py`).
- Repo binaries ≤ 18 MB tracked. A new or rebaked binary of 200 kB or more goes to the .gitignore CDN block, then
  `tools/store.py web-scan`. The owner runs `web-push` and `web-verify` before anything that needs it can land.

## Rules that every change keeps
- One definition per entity: a catalog archetype plus one model source feeds 2D, 2.5D and 3D. Renderers hold no kind
  lists and no copies of rules.
- World invariants live in core/rules/<family>.js, collected by core/rules.js. A fixed class of bug becomes a rule or
  a regress check, which is then a gate for everyone.
- Randomness is seeded, bounded and physically plausible. Sizes: true metres in 3D; in 2D the symbol size law with
  `|Δlog size| ≤ |Δlog scale|`. Buildings and structures are never drawn larger than their true size.
- The player moves freely (owner, 2026-12-01). The character or vehicle the player controls may cross grass, parks
  and sidewalks, with no road-only limit. It must never pass through another entity or a solid. NPC traffic and
  people still follow the rules: vehicles on carriageways, people on walkable ground.
- Every finding needs a reproduction. Fix the root cause. No style nits.
- i18n through `t()`, with untranslated 0. Present-first: no history features. One visible opener per feature.
- Public repo: no personal paths, emails, tokens or account IDs in commits. Tokens are read only from
  `~/.config/vnciv/*` or the environment, and never printed.
- An upload to R2, a revert of someone else's work, or anything outward-facing that the permission system refuses
  goes to the owner as step-by-step commands. Never route it through another agent.
