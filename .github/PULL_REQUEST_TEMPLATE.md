## What and why

<!-- What changes, which issue it closes (Closes #…), and the feature's home in the UI. -->

## Sources

<!-- New or changed data: source URL, publisher, licence, date downloaded, coverage. "None" if no data changed. -->

## Checklist ([docs/CONTRIBUTING.md](https://github.com/zintaen/vnciv/blob/main/docs/CONTRIBUTING.md))

- [ ] New data sources registered in `pipeline/sources_<name>.py` (URL, licence, used for); selection rules published in the data file
- [ ] New code in new files; shared files only minimally edited
- [ ] `uv run python -m unittest discover -s tests` passes; new invariants have a test
- [ ] `node --input-type=module --check` on changed JS; touched modules' `*.test.mjs` pass
- [ ] `python3 tools/i18n/gen.py` ends with "untranslated 0" and the regenerated dictionaries are committed
- [ ] `node tools/i18n/check_dups.mjs` exits 0
- [ ] UI structure kept: no new top-bar button or floating panel; overlays register with `app.layout`
- [ ] Every commit is signed off (`git commit -s`): your own work or an allowed source, under this project's licences ("Your sign-off")
- [ ] No personal data, keys or account ids in code, data or logs
- [ ] Screenshots below: Vietnamese and English, desktop (1440×900), no console errors

## Screenshots

| | Desktop |
|---|---|
| vi | |
| en | |
