# Contributing

Read [ARCHITECTURE.md](ARCHITECTURE.md) and the relevant parts of [DATA_CONTRACTS.md](DATA_CONTRACTS.md) first.
`pipeline/build/places.py` + `web/js/ext/layers/places.js` are a compact example of a builder and a map layer.

## Accuracy and sourcing (most important)

- Every number and every place comes from a file actually downloaded. Never type data from memory, invent
  coordinates or interpolate missing years. If a dataset can't be found, leave the feature out or mark it unavailable.
- Register every source in `pipeline/sources_<stream>.py`: `id, title, publisher, homepage, license, description,
  used_for, files=[(url, filename)]`. It then appears in 📊 Số liệu › Nguồn.
- Publish every selection rule as text in the data file. Every lens/layer states its year, unit and caveats.
- Licences: CC BY / ODbL need attribution ("© OpenStreetMap contributors"; ODbL-derived data stays ODbL);
  CC BY-NC is labelled non-commercial; nothing whose licence forbids reuse (IUCN range polygons, AIS,
  eBird). Google Maps, Street View and Earth may be looked at, not copied: [STREET_RULES.md](STREET_RULES.md) part 7. Photos: CC0, PD, CC BY, CC BY-SA only, author + licence shown.
- Illustrative motion or estimates are labelled as illustrative (legend, tooltip, Map panel).
- Culture: respectful, sourced descriptions; no caricature, no stereotypes, no ethnic labels on a person, no
  sensitive attributes on personas. Sensitive species only at region level.
- No personal data in data files, logs or the repo (no names, emails, account or project ids, secrets).
- Live feeds needing a key: write the fetch script and report the steps; the owner registers keys.

## Your sign-off

Once BUILD is open to people from outside the project (`python3 -m pipeline catalogue --open`, on the owner's word), only measured streets are taken from them at first; models open later, kind by kind, when the owner has approved the sample models (a kind is taken out of `WAIT` in `pipeline/model_gate.py`).

No contract to sign: end every commit with `Signed-off-by: Name <e-mail>` (`git commit -s` writes it). An agent adds it only
after the person it works for has read this and said yes. The name may be the one you use on GitHub, the address its private
one; both stay public in the history. With it you confirm the [Developer Certificate of Origin](../DCO), and that:

1. it is your own work, or comes only from sources this page and [STREET_RULES.md](STREET_RULES.md) part 7 allow; a tool or an AI
   model that helped has terms that let its output be given under the licence below, everywhere in the world;
2. it goes out under the licence of what it joins: code, models, textures, sounds and texts MIT ([LICENSE](../LICENSE)); data
   the licence `web/data/data-licences.json` names for the file ([LICENSE-DATA.md](../LICENSE-DATA.md)): measured streets and
   everything else derived from OpenStreetMap ODbL 1.0, and what is yours in them also under CC BY-SA 4.0;
3. no photo or cut of one, no picture, cut or 3D mesh of Google's; what you saw in Google Maps, Street View or Earth you measured and built yourself, and the data names it (`google_look`, with the picture's date);
4. no private person can be recognised in it: no face, number plate, name, phone number or address of one.

## Isolation

- New code goes in new files: `pipeline/sources_<s>.py`, `pipeline/build/ext_<s>*.py` (with `build()`),
  `web/data/<s>*.json`, `web/js/ext/<s>/index.js` (`install(app)`) + `web/js/ext/<s>/manifest.json` (`order`, `late`), `tests/test_<s>.py`, `web/js/i18n/vi-<s>.js`, `tools/i18n/vi-data-<s>.json`,
  `tools/regress/checks/<NNN>_<s>.py`. ARCHITECTURE "Seams" lists what each one feeds.
- Shared files (`main.js`, `app/**`, `ui/**`, `index.html`, `style.css`, `ext/index.js`, `tools/regen.py`): minimal edits,
  re-read right before editing. Use the app API (`registerStaticLayer`, `app.ui.addMapToggle`, `app.loadData`,
  `app.layout.add`, `app.motion.register`) instead of editing the shell.
- Lenses: append to `lenses.json` from your own builder; never change other lenses.
- Rebuild only your builders: `uv run python -m pipeline build <yours>`. Never a bare `build` or `build world`.
  If you rebuild `lenses`, rerun every `ext_*` builder, then `disasters indicators catalog`.
- Big downloads go to `data/raw/big/` (gitignored); tiles and keys are never committed.

## Generated files

`ext/list.js`, `i18n/vi.js`, `vi-more.js`, `vi-data.js`, `vi-data-more.js`, `sources.json`, `data-licences.json`, the
entity catalog's domain files and `index.json`, the schema tables in DATA_CONTRACTS, CHANGELOG and ROADMAP's merge table are
generated: edit their sources, never them. They are committed with `merge=ours` (`.gitattributes`; once per clone:
`git config merge.ours.driver true`, else git shows an ordinary conflict). After every merge: `uv run python
tools/regen.py`, then commit; CI runs `tools/regen.py --check` and fails on a stale one. CHANGELOG.md and ROADMAP's
merge table are the exception: a PR never regenerates or commits them (every PR rewriting them from its own history
made them conflict in almost every PR). The owner, or a session the owner asks, refreshes both now and then with
`python3 tools/changelog.py` on a fresh `origin/main`, in a PR that touches only those two files.
Large lazy binaries (≥ 200 kB) are listed in `data/web-assets.json` (`tools/store.py web-scan`; `web-prune` cleans unreferenced entries); CI and a fresh clone
restore them with `python3 tools/store.py pull --web`; only the owner uploads (`web-push` / `web-verify`).

## Release number

`yyyy.mm.N` (e.g. `2026.12.5`, `2027.01.6`): year, two-digit month, then N, which goes up by one with every release and
never resets. Set it in `RELEASE` (`web/js/app/version.js`) and `version` (`pyproject.toml`), run `uv lock`, and tag the
merge commit `v<number>`. The site shows it in the credits line, in Help and in the 3D settings. N started at 5, after
v0.2.0, v0.3.0, v0.3.1 and v0.3.2.

## Release day, and the way back

Files first, code last. A merge to main is tested and built and puts nothing online: main collects for the next version. The version's tag deploys (`pages.yml`: test → build → Cloudflare, then GitHub Pages; 25 to 35 minutes,
an estimate of 2026-12-28: the unit tests alone take about 17. Put the measured time here after the release). Until Cloudflare's step ends, visitors have the old release whole.
1. Release number set (above) and `docs/releases/<number>.md` written: what is new, what to know, for players, in plain Vietnamese; every R row of [agents/DEEP_CHECKS.md](agents/DEEP_CHECKS.md) done on this commit.
2. The public store holds every file the commit names. Owner: `uv run python tools/store.py web-push --dry-run` says "0 to upload" (else `web-push`),
   then `web-verify`. Archives: `uv run python tools/tiles_upload.py <kind> --check` ends in OK for `--game`, `--country`, `--streets`, `--far`
   and none (h3). Just after an upload the store may answer a range with the whole file: wait a minute, check again.
   An archive over 512 MB is never kept at the edge (measured 2026-12-28 on streets, 591 MB: `cf-cache-status: BYPASS`), so there it can come back at any time.
3. Note what is live, for the way back: `npx wrangler@4.169.0 deployments list` (the newest version id) and the last release's tag.
4. Mark the PR ready, let the job `gates` go green, merge. Then the owner tags the merge commit `v<number>` and pushes the tag: that is the release. `gh run watch` the tag's run "Deploy to GitHub Pages" to its end.
5. `curl -s https://atlasvn.online/sw.js | grep "const BUILD"` shows the merge commit's first 7 characters.
6. Publish the notes: `gh release create v<number> --verify-tag --latest --title <number> --notes-file docs/releases/<number>.md`.
7. Look as a new visitor (private window) at `/` and `/travel`, then as an old one (a browser that had the last release open): `/travel`
   loads itself once more and runs; the map offers "Bản mới — tải lại".

Something players meet is broken: go back first, look for the cause after.
- Fastest (a minute, owner): `npx wrangler@4.169.0 rollback <version id of step 3>`. It brings back the page and the Worker together. It
  does not undo a D1 migration, and Cloudflare refuses it across a Durable Object migration (`wrangler.jsonc` "migrations"): such a
  release can only be mended forward. GitHub Pages, the spare host, keeps the new build. (It reads the vehicles' models
  from the tile store, tools/spare_host.py: it stands in for the Worker, not for all of Cloudflare.)
- Or build the last release anew (as long as step 4's run): `gh workflow run pages.yml --ref v<last number>`. Both hosts get it. (Tags up to
  v2026.12.7 carry the old workflow, which does the same.)
- Then `git revert -m 1 <merge>` through a PR, or the next version has the fault again.
- Check step 5 again: the old commit. Its worker file differs, so browsers take it as an update.

Until a week after a release: no `tools/store.py cdn-gc --apply` or `cdn-delete` without `--keep-ref v<last number>`: the way back, tabs still open and
old workers' copies read the last release's files.

## Streams, worktrees and merges

1. One stream = one worktree `.worktrees/<name>` on branch `wt/<name>` from `origin/main`. Commit there.
2. A stream verifies its own scope (below) and reports: files, sources (URL, licence, date, coverage), rules, gaps,
   and what the merger must wire.
3. Landing is a pull request with auto-merge (docs/agents/COMMON.md "Landing on main"): push the branch,
   `gh pr create --base main --fill --draft`, then `gh pr ready` once done, `gh pr merge --auto --merge`, `gh pr checks --watch`. The gates
   (`.github/workflows/gates.yml`: unit tests clean and with the web/dev archives, node tests, i18n, regen, build +
   smoke, validate_world, the regress suite in shards, the memory gate against main) run on a fresh runner
   with no `data/raw` or `data/interim`, so tests that need raw data must skip there. Main merges the PR when the job
   `gates` is green and the branch is up to date (`gh pr update-branch` when behind).
4. Commit the regenerated `vi-data.js`.
5. After the merge, watch the pages run on main (test → build) to green.

Ops rules (seams): each stream merges `origin/main` at least daily; its brief declares the modules it owns; the merge
queue rejects an edit to a core file (world loop, systems registry, rules index, `ext/index.js`, `tools/regen.py`)
without a stated reason in the commit message. The tree scan for symlinks and absolute paths is a CI check
(`tests/test_repo_hygiene.py`).

## i18n

- Vietnamese is the default, English with `?lang=en`. Every visible string through `t()` with its translation in your
  `vi-<stream>.js`. Natural Vietnamese with diacritics; place names unchanged.
- A new dictionary is its own `web/js/i18n/vi-<stream>.js`; `python3 tools/i18n/gen.py` adds it to vi-more.js and vi.js.
- Data strings shown in the UI: `tools/i18n/vi-data-<stream>.json`, then `python3 tools/i18n/gen.py` must end
  "untranslated 0" (CI fails its own step otherwise). `node tools/i18n/check_dups.mjs` must exit 0 (two files may not translate a key differently).
- Numbers via `web/js/format.js`; escape data in `innerHTML` with `esc()`; colours as hex.

## Verification checklist

- [ ] `uv run python -m unittest discover -s tests` passes; new invariants tested in `tests/test_<stream>.py`
- [ ] Node tests for touched modules (`*.test.mjs`); `node --input-type=module --check` on changed JS
- [ ] `python3 tools/i18n/gen.py` → untranslated 0; `node tools/i18n/check_dups.mjs`; `tools/check_format.mjs` vi/en
- [ ] Type & lint checks pass (`npx --yes -p typescript@7.0.2 tsc -p tsconfig.check.json`) and desktop runtime budgets hold (`perf_heap.py --desktop --budget 3072 --gpu-budget 2048`)
- [ ] Browser: `uv run --with playwright python tools/shot.py URL OUT.png W H "JS"`, vi + en, 1440×900,
      no console errors; 0 rAF when idle/unfocused
- [ ] UI structure respected (`app.layout`, one opener per feature); the feature's home named in the report
- [ ] Role-play memory (`tools/perf_heap.py --runs 5 --budget 3072 --gpu-budget 2048`, direct and
      `--from-map 4588,7227,6`, medians of 5): memory B (true JS peak + ArrayBuffers held + DOM side) ≤ 3072 MB and
      GPU ≤ 2048 MB on the desktop profile; churn (c), V8's full-GC trigger
      (ArrayBuffer bytes allocated since the last full GC, not held memory), no worse than its ratchet.
- [ ] At merge: CI's gates (regress incl. overlap and idle checks, build + smoke, memory)

## Audits

Run audit → fix rounds after a development phase (currently paused, see DECISIONS).

- Enumerate the surface, hunt, then **reproduce** every finding: a command, a screenshot, a JS expression via
  `tools/shot.py`, or a failing assert. A finding without a reproduction is not a bug.
- Fix the **root cause** (trace a wrong number to the raw file and fix the parser/builder), then re-verify.
- Stay in your scope; report out-of-scope bugs with their repro.
- No style nits, no padding. Zero real bugs is a valid result.
- Report: numbered bugs with severity (high/med/low), repro, root cause, fix, how verified; plus areas checked clean.
- Stop rule: a round with no high/medium bugs and fewer than 5 low ones may end the loop.
