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
  CC BY-NC is labelled non-commercial; nothing whose licence forbids reuse (IUCN range polygons, AIS, Street View,
  eBird). Photos: CC0, PD, CC BY, CC BY-SA only, author + licence shown.
- Illustrative motion or estimates are labelled as illustrative (legend, tooltip, Map panel).
- Culture: respectful, sourced descriptions; no caricature, no stereotypes, no ethnic labels on a person, no
  sensitive attributes on personas. Sensitive species only at region level.
- No personal data in data files, logs or the repo (no names, emails, account or project ids, secrets).
- Live feeds needing a key: write the fetch script and report the steps; the owner registers keys.

## Isolation

- New code goes in new files: `pipeline/sources_<s>.py`, `pipeline/build/ext_<s>*.py` (with `build()`),
  `web/data/<s>*.json`, `web/js/ext/<s>/index.js` (`install(app)`), `tests/test_<s>.py`, `web/js/i18n/vi-<s>.js`,
  `tools/i18n/vi-data-<s>.json`.
- Shared files (`main.js`, `app/**`, `ui/**`, `index.html`, `style.css`, `ext/index.js`, `i18n/vi.js`): minimal edits,
  re-read right before editing. Use the app API (`registerStaticLayer`, `app.ui.addMapToggle`, `app.loadData`,
  `app.layout.add`, `app.motion.register`) instead of editing the shell.
- Lenses: append to `lenses.json` from your own builder; never change other lenses.
- Rebuild only your builders: `uv run python -m pipeline build <yours>`. Never a bare `build` or `build world`.
  If you rebuild `lenses`, rerun every `ext_*` builder, then `disasters indicators catalog`.
- Big downloads go to `data/raw/big/` (gitignored); tiles and keys are never committed.

## Streams, worktrees and merges

1. One stream = one worktree `.worktrees/<name>` on branch `wt/<name>` from `origin/main`. Commit there; never push.
2. A stream verifies its own scope (below) and reports: files, sources (URL, licence, date, coverage), rules, gaps,
   and what the merger must wire.
3. The merger merges branches one at a time, in dependency order (see ROADMAP), resolves wiring, then runs the full
   regress once (`uv run --with playwright python tools/regress.py`).
4. Before pushing, run the CI steps on a fresh `git clone` (no `data/raw`, no `data/interim`); tests that need raw data
   must skip there. Commit the regenerated `vi-data.js`.
5. Push, then watch the Actions run (test → build → deploy) to green.

## i18n

- Vietnamese is the default, English with `?lang=en`. Every visible string through `t()` with its translation in your
  `vi-<stream>.js`. Natural Vietnamese with diacritics; place names unchanged.
- Data strings shown in the UI: `tools/i18n/vi-data-<stream>.json`, then `python3 tools/i18n/gen.py` must end
  "untranslated 0". `node tools/i18n/check_dups.mjs` must exit 0 (two files may not translate a key differently).
- Numbers via `web/js/format.js`; escape data in `innerHTML` with `esc()`; colours as hex.

## Verification checklist

- [ ] `uv run python -m unittest discover -s tests` passes; new invariants tested in `tests/test_<stream>.py`
- [ ] Node tests for touched modules (`*.test.mjs`); `node --input-type=module --check` on changed JS
- [ ] `python3 tools/i18n/gen.py` → untranslated 0; `node tools/i18n/check_dups.mjs`; `tools/check_format.mjs` vi/en
- [ ] New JSON < ~1.5 MB gzipped (`gzip -c f | wc -c`); budgets in ARCHITECTURE measured on a 4×-throttled phone
- [ ] Browser: `uv run --with playwright python tools/shot.py URL OUT.png W H "JS"`, vi + en, 1440×900 and 390×844,
      no console errors; 0 rAF when idle/unfocused
- [ ] UI budget respected; the feature's home named in the report
- [ ] At merge: `tools/regress.py` (incl. overlap and idle checks), `tools/build.py` + `tools/smoke_built.py`,
      Lighthouse mobile not lower

## Audits

Run audit → fix rounds after a development phase (currently paused, see DECISIONS).

- Enumerate the surface, hunt, then **reproduce** every finding: a command, a screenshot, a JS expression via
  `tools/shot.py`, or a failing assert. A finding without a reproduction is not a bug.
- Fix the **root cause** (trace a wrong number to the raw file and fix the parser/builder), then re-verify.
- Stay in your scope; report out-of-scope bugs with their repro.
- No style nits, no padding. Zero real bugs is a valid result.
- Report: numbered bugs with severity (high/med/low), repro, root cause, fix, how verified; plus areas checked clean.
- Stop rule: a round with no high/medium bugs and fewer than 5 low ones may end the loop.
