# Refreshing the data

Every periodic update is one command:

```sh
uv run python -m pipeline refresh --check     # what the weekly check sees, with the command for each newer source
uv run python -m pipeline refresh <id>        # check → download → parse → diff → rebuild → unit tests → what to commit
```

The weekly workflow (`.github/workflows/freshness.yml`, `tools/freshness_check.py`) runs the same checks every Monday
and opens or updates one issue, "Data freshness: N sources have newer releases". The issue names the exact
`pipeline refresh <id>` command for every newer source. Nothing is ever committed automatically.

**What is new on the built streets is NOT part of the weekly run yet: it is off until the owner turns it on.** `python3 -m pipeline street news` lists
what came since each built street was last looked at (KartaView photos, changes of the map, large works); it only reports. New Mapillary photos need the
key of a person, so they are seen only when the command runs on a computer that has one. To turn it on, paste this step into
`.github/workflows/freshness.yml` before "Check the links":

```yaml
      - name: What is new on the built streets
        # Reports only. Mapillary needs a key and is left out here (the list says so); KartaView, OpenStreetMap and the list of works need none.
        if: always()
        continue-on-error: true
        run: python3 -m pipeline street news >> "$GITHUB_STEP_SUMMARY"
```

## What a run does

1. **Check.** It runs the source's weekly check. If nothing is newer it stops (`--force` downloads and diffs anyway).
2. **Download** into `data/interim/refresh/<id>/` (gitignored). `data/raw` and `data/stats` are not touched yet.
3. **Parse** the new release into a table and read ours the same way.
4. **Diff** them and print a change summary: new periods (years, months, seasons), periods gone, new and removed units
   (provinces, communes, storms, routes), changed values (largest relative change first), and for a new period the
   biggest moves against the previous one.
5. **Stop with numbered manual steps** when the change needs a code edit: a new period label, a new resolution, a
   new year's weights, a scanned table. It never guesses. The staged files wait in `data/interim/refresh/<id>/`.
6. Otherwise it **installs** the files (each `data/raw/<source>/` file gets its manifest entry: url, retrieved, sha256,
   bytes). It then **rebuilds exactly the affected builders** in `pipeline/build/__init__.py` order and **runs the
   unit tests**.
7. It **says what to commit**: the changed tracked files, a commit message, and the lines in code and docs that still
   name the old vintage.

| Flag | Use |
|---|---|
| `--dry-run` | Stop after the change summary and the rebuild plan. |
| `--force` | Download and diff even when the check sees nothing newer (also when the check itself cannot reach the source). |
| `--file PATH` | Use a file, or a folder of files, downloaded by hand: for a source that blocks foreign or automated clients, or a page export. |
| `--install` | Copy what the last run staged into place (after doing its manual steps). |
| `--build-only` | Rebuild the affected builders, run the tests and list what to commit (after manual code edits). |

Exit status: 0 done or nothing new, 1 error (nothing installed), 2 tests failed, 3 manual steps needed.

**The rebuild plan.** Each source lists the builders that read it. The plan adds everything downstream of them and
ends with `catalog` (sources.json records each file's retrieved date). `pack` runs by itself whenever lenses.json is
written. The downstream rules:

- `stats` → cities, citizens, districts, lenses, indicators.
- `cities` → districts, places, trade, ext_motion.
- `lenses` rewrites lenses.json from scratch and writes `_storms`. So every `ext_*` builder that appends to
  lenses.json or reads `_storms` runs again after it (found by reading the builders' code), then disasters and indicators.
- `disasters` → ext_seasons, indicators.
- `trade` → ext_motion.
- `ext_env` → ext_living, indicators.

Run a refresh only when no other work is rebuilding `web/data`.

## Sources

| id | Published | Command | Automatic? |
|---|---|---|---|
| `nso_monthly_2026` | Early the following month (the October 2026 workbook was uploaded in November 2026). Province GRDP came with the September report, not October's: expect it in quarter-end reports. | `uv run python -m pipeline refresh nso_monthly_2026` | Download, parse and diff are automatic; a new month needs label edits |
| `nso_yearbook` | Mid-year after the reference year (the 2025 edition was uploaded in July 2026; the 2024 edition in January 2026) | `uv run python -m pipeline refresh nso_yearbook` | Detects and downloads; parsing is manual |
| `worldbank_fx` | When the World Bank's WDI adds the year (2025 was still empty in the 2026-11-11 update) | `uv run python -m pipeline refresh worldbank_fx` | Yes |
| `ibtracs` | The CSV is regenerated often (last modified 2026-11-26); new storms appear as PROVISIONAL | `uv run python -m pipeline refresh ibtracs` | Yes |
| `hansen_gfc` | Once a year (v1.13 covers losses to 2025) | `uv run python -m pipeline refresh hansen_gfc` | Detects; manual |
| `wikipedia_air_routes` | Any edit to the 44 airport articles | `uv run python -m pipeline refresh wikipedia_air_routes` | Yes |
| `nso_dvhc` | When the Standing Committee changes a unit (2026: in force 30 April and 20 September) | `uv run python -m pipeline refresh nso_dvhc` | Download and diff; a change needs its resolution |
| `sapnhap_bando_official` | No schedule; not in the weekly check | `uv run python -m pipeline refresh sapnhap_bando_official` | Download and diff; a change needs text edits |
| `customs_province_trade` | December issue in January (2025: 7 January 2026; 2024: 10 January 2025) | `uv run python -m pipeline refresh customs_province_trade` | Detects, downloads, parses and diffs; a new year needs code edits |
| `pci` | May (PCI 2025 data: 14 May 2026; PCI 2024: 6 May 2025) | `uv run python -m pipeline refresh pci` | Detects, downloads, parses and diffs the sub-indices; the composite needs the new report's weights |
| `natural_earth` | Rare (pinned v5.1.2) | `uv run python -m pipeline refresh natural_earth` | Detects; manual |
| `worldpop` | New releases are named R<year>A (pinned R2025A) | `uv run python -m pipeline refresh worldpop` | Detects; manual |

OpenStreetMap layers are live and are not versioned. To re-query them, delete the cached answer in `data/raw/osm_*/`,
run `uv run python -m pipeline fetch`, then rebuild that layer's builder.

The role-play street tiles read a newer Geofabrik extract this way (each step's output is the next one's input):

1. `uv run python -m pipeline.build.h3grid fetch` (the extract into `data/raw/big/h3_osm_vietnam/`), then point
   `game_city.PBF` / `OSM_DATE` at it.
2. `uv run --group h3 python -m pipeline.build.osm_full ingest` (~7 min): the full-tag store
   `data/interim/osmfull/osm.sqlite`; then `… osm_full coverage` for `data/interim/osm_coverage.json`.
   Then `uv run --group h3 python tools/accuracy.py --extract` (commit `data/accuracy-extract.json`), `--publish` (owner:
   the tiles CDN) and `tools/store.py push`: the accuracy gate's extract (`data/interim/osmfull/accuracy.sqlite`, what CI reads). Rebuild it too when a scene moves or a landmark model or
   catalog entry is added (the gate says so when the extract lacks one).
3. Delete `data/interim/osmfull/streets/` (the builder's first-pass caches) and run
   `uv run --group h3 python -m pipeline.build.game_streets`. Google Open Buildings (`game_google_buildings`) changes
   only with a new version: `… osm_full fetch_google` re-streams the tiles that are not in `data/raw/big/game_google_buildings/`.
   Mapillary traffic-sign detections (`mapillary_points`, optional, ODbL 1.0): `… osm_full fetch_mapillary`
   reads the client token from `~/.config/vnciv/mapillary_token` (chmod 600) or `$MAPILLARY_TOKEN` (never printed or
   committed; no token: skipped with a message). Default `--scope nationwide` intersects z8 `mly1_public` coverage with
   Vietnam OSM tiles and fetches only covered z14 `mly_map_feature_traffic_sign` tiles (`--workers 6`, `--rps 10.0`,
   decodes points into JSON in `data/raw/big/mapillary_points/z14_*.json` without saving raw `.mvt` tiles); city/province
   Graph API scopes (`--scope urban|scene|province|all --cities hn,dn,hcm`) remain available too. Reruns resume only
   missing tiles. Then run `uv run --group h3 python -m pipeline.build.mapillary_signs` to write the separate,
   publicly downloadable ODbL 1.0 layer (`web/data/game/mapillary-signs.json` index + gzipped spatial GeoJSON shards in
   `web/data/game/mapillary-signs/*.geojson.gz`, displayed alongside OSM in 3D scenes and street tiles) and
   `uv run python tools/regen.py` to refresh `sources.json`, `data-licences.json`, and i18n.

### NSO monthly report (`nso_monthly_2026`: lenses growth_2026, industry_jobs_2026)

- **Check:** NSO's media library (`/wp-json/wp/v2/media?search=Bieu-thang`), for the newest `…Bieu-thang-M.YYYY.xlsx`.
  The November report is due in early December.
- **Automatic:** downloads the workbook. Reads sheet `…LĐCN…` (the industrial-employment index) as
  `pipeline/nso/se2026.py` does: column 2 of the non-empty cells of each province row, all 34 provinces. It writes
  `industrial_employment_index_<Mon><YYYY>.csv` (staged) and diffs it against the CSVs in `data/stats/p34_2026/`.
- **It stops (never guesses)** in three cases:
  - The sheet header does not state the date 1/M/YYYY.
  - Fewer than 34 provinces match.
  - The month is new. A new month always needs edits: the period is part of field names, file names and lens text.
- **Manual steps (printed by the command):**
  1. `pipeline/build/stats.py`: point `industry_jobs_2026` at the new file and change its year label.
  2. `pipeline/build/lenses.py`: the lens year and description.
  3. `pipeline/build/catalog.py`: the `nso_monthly_2026` files. The weekly check reads these URLs, so it keeps flagging
     the month until they are updated.
  4. `data/stats/SOURCES.md` §2.
  5. Translations.
  6. Then `--install` and `--build-only`.
- **Gotchas:**
  - The GRDP sheet (`3.TDT GRDP`) came with the September report and not October's (GRDP is quarterly), so expect it in
    the March, June, September and December reports. Its columns change with the quarter, so it is not parsed automatically: read its header and add rows to `se2026.py` SPECS.
  - December's report (published early January) gives full-year growth. Replacing `growth_9m2026` is a contract
    change (docs/DATA_CONTRACTS.md and the web/js readers).
  - Monthly values are estimates ("Ước tính"). Keep `(est.)` in the year label.

### NSO Statistical Yearbook (`nso_yearbook`)

- **Check:** the media library, for full-yearbook PDFs (`NG-TOAN-QUOC-…`, `NG-TONG-CUC-…`, `Nien-giam-…`). The file
  name changes every year, so a hit is a lead: open it and confirm it is the full national yearbook, not an abridged
  or provincial one.
- **Automatic:** downloads the PDF to the stage.
- **Manual:** parse it as `data/stats/SOURCES.md` §1 describes:
  1. `ext.py` (text).
  2. `dump.py` (the first appendix page).
  3. `emit.py` with `spec63` / `spec34` (page numbers and year labels move between editions).
  4. `derive2025.py`, `series.py`, `backfill.py`.
  5. `cross.py`: every summable table must match the national row within 0.1%.
- **Gotchas:**
  - **63 vs 34 levels.** Since the 2025 edition, Part I covers the 63 former provinces and the appendix the 34 new
    ones. Some indicators exist only at 34 (HDI, FDI, doctors). Never sum or split across levels by hand.
  - **Preliminary vs final.** "Sơ bộ" = prel, "Ước tính" = est. When the next edition makes a preliminary year final,
    that is a changed value: update the status column too.
  - **Definition breaks** need a `series[].note`: add it to `BREAKS` in `pipeline/build/indicators.py`. Past breaks:
    poverty standards, ICLS19 labour from 2021, HDI PPPs, the population revision to the 2019 census, urban population
    after the ward rearrangement.
  - Known NSO errors stay fixed in code: for example, the appendix rice tables swap the Gia Lai and Khánh Hòa rows
    (`derive2025.py`).

### World Bank exchange rate (`worldbank_fx`)

- **Check:** the API's most recent non-empty `PA.NUS.FCRF` year for VNM.
- **Automatic:** downloads `…?format=json&date=2010:<this year>` and diffs every year. It writes `data/stats/wb_fx.json`
  and `data/raw/wb_fx.json`, then rebuilds stats onwards plus ext_themes and indicators. `stats.FX_YEAR` is 2025: the
  2025 rate is used as soon as it exists.
- **Check afterwards:** text that says "2024 rate" or "the 2025 rate is not yet published". The command lists these
  lines: `lenses.py` descriptions, `catalog.py`, README "Gold" row. Translate the changed strings.
- **Gotcha:** the World Bank also revises past years. These show as changed values, and every money series
  moves with them.

### IBTrACS (`ibtracs`)

- **Check:** the CSV's `Last-Modified` against our retrieved date.
- **Automatic:** downloads the Western Pacific CSV (~115 MB) and diffs storms since 1980 with a fix in the map window:
  new storms, new seasons, and track-type changes (PROVISIONAL → main). It then rebuilds:
  - lenses (typhoon counts and `_storms`) and the lens-reading `ext_*` builders;
  - disasters, ext_seasons, indicators;
  - catalog.
- **Gotcha:** provisional storms are labelled by the build (`provisional_seasons`). The README sentence "the 2025–2026
  seasons are still provisional" is listed among the old-vintage lines: update it when that set changes.

### Hansen Global Forest Change (`hansen_gfc`)

- **Check:** HEAD on the next release's tile URL (`GFC-<year+1>-v1.<n+1>`).
- **Manual** (the data is read as remote windows by `ext_env.py`):
  1. Set `GFC` in `pipeline/sources_env.py`, and `YEARS` and the "2001–<year>" texts in `ext_env.py`.
  2. `rm data/raw/hansen_gfc/*.tif`.
  3. `--build-only`.
- **Gotcha:** the producers warn that methods change between versions. Compare national loss per year before and
  after, and say so in the lens note if earlier years moved.

### Wikipedia air routes (`wikipedia_air_routes`)

- **Check:** the current revision id of each of the 44 articles against `air_routes.json` `articles`.
- **Automatic:** re-downloads the current revision of every article (paced, retrying on HTTP 429) and diffs every table
  row (airline → destination, flags, notes). After install it fetches the link lookups and IATA codes again (stages 2
  and 3 of `pipeline/sources_fresh2.py`), then rebuilds trade → ext_motion → catalog.
- **Check afterwards:**
  - Rows added or removed by an edit may be vandalism or a future route: `airtables.status` drops "begins …" and
    "ended" notes by date.
  - The `catalog.py` VINTAGE date ("Current revisions, 28 November 2026") and the README "November 2026" are listed
    as old-vintage lines.
  - README route counts.

### NSO administrative-unit register (`nso_dvhc`)

- **Check:** today's register (SOAP POST) against the units on the map. The NSO server is sometimes unreachable from
  abroad, so the check can say "error". If it does, download from a Vietnamese connection and pass `--file
  DanhMucPhuongXa_YYYY-MM-DD.xml`.
- **Automatic:** downloads today's register and diffs it against the register of `ext_communes.NSO_DATE` (code → type,
  name, province).
- **Any change stops for manual steps:**
  1. Find the resolution behind each change and add its text as evidence (`nq_wards_2026` in
     `pipeline/sources_communes388.py`).
  2. Add a `RESOLUTIONS` entry in `ext_communes.py` and set `NSO_DATE`.
  3. Update the catalog VINTAGE and the README communes row (the counts and the date).
  4. Then `--install` and `--build-only`.
- **Gotcha:** a unit added or removed (not only retyped) needs a new outline, which `vn_wards_gis` does not have. Stop
  and decide before going on.

### Official commune statistics (`sapnhap_bando_official`)

- **Not in the weekly check** (35 POST requests). Run it when the map announces an update, or every few months.
- **Automatic:** replays each POST that `data/raw/sapnhap_bando_official/manifest.json` records. The URL's `#…` part is
  the form body (`ma=diaphanhanhchinhcaptinh_sn.<id>` per province, `ma=0` for the full list). It then diffs area,
  population and resolution per unit.
- **Manual** (the province table `bangbieu_vn_provinces.xlsx` is the page's "Xuất Excel" export, saved by hand):
  1. If province totals moved, export the table again.
  2. Update `AS_OF` and the "retrieved 28 November 2026" texts in `communestats.py`, the catalog VINTAGE and
     docs/DATA_CONTRACTS.md.
  3. Then `--install` and `--build-only`.
- **Gotcha:** the build checks every value against the outline and WorldPop, and stops if a province's sum ratio leaves
  1 ± 0.2. Read the message; never loosen a check to pass.

### Customs exports by province (`customs_province_trade`)

- **Check:** from January of the following year, HEAD on every day folder of January and February
  (`TONG_CUC/<Y+1>/<m>/<d>/<Y>-t12-4(vn-sb).pdf`), one request at a time (parallel probes get HTTP 503).
- **Automatic:** downloads the PDF and parses the 12-month export column with `ext_depth_indicators.ROW` (needs pypdf:
  `uv run --with pypdf python -m pipeline refresh customs_province_trade`). It checks the title, year and USD unit and
  that there are 34 province rows, then diffs as a new year.
- **Manual:**
  1. Add the year to `CUS_FILES` and move the exports lens to it (year and description).
  2. The national-total check needs NSO's yearbook export figure for that year. Until the yearbook is out, the lens
     note must say the check is pending.
  3. Then `--install`, `… ext_depth_indicators parse`, and `--build-only`.
- **Gotcha:** the December issue is preliminary. Customs revises it later: a revised issue is a changed value.

### Provincial Competitiveness Index (`pci`)

- **Check:** the "Du lieu PCI <year>.xlsx" links on pcivietnam.vn's home page.
- **Automatic:** downloads the data workbook and the report. It reads sheet `PCI` (nine sub-indices, 34 provinces, the
  same column layout as 2025, otherwise it stops) and diffs it as a new year.
- **Manual:** VCCI publishes no composite.
  1. Take the weights and rank-group cut-offs from the new report and cite their pages.
  2. Write `pipeline/nso/pci<year>.py` like `pci2025.py`: it must reproduce every published rank group.
  3. Update `stats.py`, the `lenses.py` text and the `BREAKS["pci"]` note (indicators.py) (a method change is a definition
     break).
  4. Then `--build-only`.

### Natural Earth, WorldPop (`natural_earth`, `worldpop`)

- Both are pinned in `pipeline/sources.py` and feed `world`, which every builder reads. The command detects a new
  release and prints the steps: change the pin, `pipeline fetch`, then a full rebuild, run only when nothing else is
  rebuilding.

## Stale sources

The atlas shows the present. A theme (lens) whose latest data year is more than `max_age_years` (5) before the
current year, Vietnam time, is hidden from the Map panel, the search, the command palette and 📊 Số liệu, and a
`#lens=` link to it opens the map at the default (`pipeline/freshness.json`; each lens's `data_year` is written by
`pipeline/build/indicators.py`; the client rule is `app/provenance.js stale()`). Terrain and climate normals never
age (`timeless`: elevation, slope, low_lying, rainfall, temperature, hot_month, cold_month). A newer edition of the
source brings a theme back: refresh it, rebuild its builder and `indicators`, then regenerate this table
(`uv run python -m tests.test_presentdata table`; `tests/test_presentdata.py` fails when it is out of step, e.g. on
1 January when another theme turns stale).

| Lens | Name | Data year | Source |
|---|---|---|---|
| `ethnic_largest` | Largest ethnic group | 2019 | nso_census2019 |
| `ethnic_minority` | Ethnic minorities | 2019 | nso_census2019 |
| `disaster_deaths` | Storm & flood deaths | 2010 | desinventar_vnm |

## Before committing (every source)

- **Definition breaks.** A series whose definition, base or unit changes gets a note (`BREAKS` in `indicators.py` →
  `indicators.json` `indicators[].note`). Never join two definitions silently.
- **63 vs 34.** The former provinces and the 2025 provinces are different units: keep each value at its own level
  (`levels["63"]` / `levels["34"]`).
- **Preliminary vs final.** Carry the source's status into the year label or status column. A final figure replacing
  a preliminary one is a changed value, not a new year.
- **Vietnamese.** Every new or changed user-visible string (lens names, descriptions, notes) needs its translation in
  `tools/i18n/vi-data-*.json`. Then run `python3 tools/i18n/gen.py`, which must end "untranslated 0", and
  `node tools/i18n/check_dups.mjs`.
- **README counts** (lenses, communes, routes, storm seasons) and `docs/DATA_CONTRACTS.md` when a file's shape changes.
- **Review `git diff web/data`** against the change summary. A refresh changes only what its source feeds.
- `data/raw` is not committed. `sources.json` records each file's URL and retrieved date.

## Backups and artifact store

`data/raw` (the downloads), the slow-to-redo part of `data/interim` (not `country/` or `h3/`, which the builders
rebuild) and the Blender sources (`tools/blender/**/*.blend`) are not in git. `tools/store.py` backs them up to the
private R2 bucket `vnciv-raw` (never the public `vnciv-tiles`). `data/MANIFEST.json` (committed, ~400 kB, one line
per file) lists every file by source: sha256, bytes, mtime, retrieved date, licence. Objects are stored once per
content (`objects/<sha[:2]>/<sha>`), so a rename or a re-download of the same bytes costs nothing; text is gzipped.

- **After a refresh or a new source**: `uv run python tools/store.py push`, then commit `data/MANIFEST.json` with the
  rebuilt data. Push rescans first (only changed files are re-hashed) and uploads only what the bucket lacks. An
  interrupted push resumes where it stopped.
- **Fresh machine**: `npx wrangler@4.169.0 login` (or the R2 keys below), then
  `uv run python tools/store.py pull` (everything, ~4.8 GB) or `pull <source-id> ...` / `pull data/raw/<folder>/`.
  `pull ... --to DIR` restores somewhere else. Every file is checked against its sha256.
- **Check**: `tools/store.py status` (changes since the manifest, MB per source, what the bucket lacks, bucket size
  against the 10 GB free tier) and `tools/store.py verify [source]` (re-hashes local files).
- **Growth**: each push saves the manifest as a snapshot. A source's vintages are its distinct file sets across
  snapshots. `tools/store.py gc --keep N [--dry-run]` deletes the objects that neither the current manifest nor the
  newest 1+N vintages of any source use (default N = 2). Run it when `status` shows the bucket past ~8 GB.
- **Transport**: wrangler by default (one `r2 bulk put` per batch; files over 300 MiB are split into 256 MiB parts).
  The S3 API is faster for pulls and needs no Node: create the keys once.
  1. Cloudflare dashboard → R2 → Manage R2 API tokens (right side of the R2 overview) → Create API token.
  2. Name `vnciv-raw local`, Permissions **Object Read & Write**, Specify bucket(s) → **Apply to specific buckets
     only** → `vnciv-raw`, TTL as you like → Create. The page shows the Access Key ID, the Secret Access Key and the
     account's S3 endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`; the secret is shown only once.
  3. In a terminal: `mkdir -p ~/.config/vnciv && touch ~/.config/vnciv/r2.env && chmod 600 ~/.config/vnciv/r2.env`,
     then open the file in an editor and write three lines: `R2_ACCOUNT_ID=…`, `R2_ACCESS_KEY_ID=…`,
     `R2_SECRET_ACCESS_KEY=…` (never in the repo, never in a shell history).
  4. `uv run python tools/store.py status` must print the bucket line without starting wrangler (no "npm notice").

### Public tiles & CDN lifecycle (`vnciv-tiles`)

`vnciv-tiles` (`https://tiles.atlasvn.online/`) serves content-addressed lazy web assets (`data/web-assets.json`),
PMTiles archives (`web/data/h3.json`, `web/data/game/*.json`), and the OSM accuracy extract
(`data/accuracy-extract.json`). With S3 credentials (`CLOUDFLARE_ACCOUNT_ID` or `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY` in env or `~/.config/vnciv/r2.env`):

- **Incremental upload**: `uv run python tools/store.py web-push [--dry-run]` checks which `assets/*` already match by
  size and uploads only missing or changed blobs (`--force` re-uploads all), then verify with `web-verify`.
- **Audit**: `uv run python tools/store.py cdn-status` summarizes live, `origin/main`-kept, and unused blobs by scope
  (`assets`, `pmtiles`, `osm`).
- **Prune old blobs**: `uv run python tools/store.py cdn-gc` (dry-run by default; add `--apply`, optional `--scope` /
  `--min-age-days` / `--no-keep-ref`) removes orphaned blobs while keeping every manifest entry and `origin/main` ref.
- **Targeted delete**: `uv run python tools/store.py cdn-delete <key ...> [--apply] [--force]` deletes explicit keys
  (refusing live/kept keys unless `--force`).

## Road signs and markings (QCVN 41)

The table changes only with a new edition: `tools/signs41/extract/README.txt` (from the gazette's pages to faces.json),
then `tools/signs41/table.py`, `tools/signs41/check.py PAGES URL` and `tests/test_signs.py`. After a refresh of the
Mapillary signs run `uv run python tools/signs41/counts.py`.
