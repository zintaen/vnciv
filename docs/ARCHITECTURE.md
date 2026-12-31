# Architecture

vnciv is a living atlas of Vietnam built only from public, cited data, plus a role-play mode that turns the same
data into a self-guided cultural trip across the country. Two products, one world:

- **2D atlas** = the all-round atlas: breadth and accuracy of sourced data, alive at every zoom.
- **Role-play (Nhập vai)** = 3D exploration & living-world simulation across Vietnam (`web/js/ext/game/`): walk, cycle, drive motorbikes/cars/boats, experience NPC routines, traffic, police pursuit, 115 emergency medical revival, combat/stun/knockdown, weather. Playing together (presence, co-op, tag, the leaderboard), chat and accounts ship switched off (owner 2026-12-26, Decree 147/2024): one switch, `ext/game/online.js`, for the page and the Worker; their code and checks stay (`?online=1` on localhost; regress 296). The older travel-leg/passport/quest/journal/sound/cloud-save extras from December 2026 were archived in git as tag `archive/game3d-extras-2026-12` before the living-world pillars (`#187`–`#193`) landed on `main`.

Shapes of every file and API are in [DATA_CONTRACTS.md](DATA_CONTRACTS.md); this page is the map, not the reference.

## The stack, top to bottom

```
sources (open data, licences recorded)
  └─ pipeline/            Python via uv: fetch → data/raw (gitignored) → builders → web/data/*.json
       ├─ pipeline/live/  weather (NOAA GFS, GFS-Wave), "now" feeds; GitHub Action every 3 h → public bucket
       └─ tiles           H3 grid + role-play scenes as PMTiles on R2 (tiles.atlasvn.online, range requests)
web/                      static site, plain ES modules + Canvas 2D, no framework, no build step needed
  ├─ main.js, app/, render/, ui/   the atlas shell (layout, motion, search, url state, PWA)
  ├─ ext/<name>/          features as extensions: install(app) + manifest.json (order, late); ext/list.js generated
  └─ ext/game/            role-play: three.js (vendored), loaded only when the mode opens
worker/                   Cloudflare Worker: static assets + /api (presence, auth, parties, progress, ask)
web/js/core/              world core: roads, sim, clock, places, util (in branch wt/core, see below)
```

| Layer | Where | Notes |
|---|---|---|
| Source registry | `pipeline/sources*.py` (`SOURCES = [dict(id, title, publisher, homepage, license, …, files)]`) | Auto-loaded; feeds the Sources tab (`web/data/sources.json`) |
| Builders | `pipeline/build/*.py`, order in `pipeline/build/__init__.py`; `ext_*` run after `places`, before `indicators`/`catalog` | Each writes its own `web/data/<file>.json`; selection rules published as text in the file |
| Statistics | `data/stats/` tidy CSVs parsed from NSO publications (`pipeline/nso/`) | Committed, so rebuilds don't need NSO servers |
| Live data | `pipeline/live/` + `.github/workflows/weather.yml` (cron 3 h) | Client falls back to safe defaults when stale |
| Freshness | `.github/workflows/freshness.yml` (weekly) | Opens an issue per newer source; see DATA_REFRESH |
| Atlas shell | `web/js/main.js`, `app/api.js` (extension API), `app/layout.js`, `app/motion.js` | One layout manager places every floating overlay; one motion loop |
| Atlas features | `web/js/ext/*` | Lazy-load their data on first need |
| Role-play client | `web/js/ext/game/` (`mode.js`, `world.js`, `stream.js`, `drive/`, `npc/`, `journal.js`, …), `web/assets/game/` (Blender kit, gzip GLB) | 65 scenes (34 province centres, 29 former seats, Hoàng Sa, Trường Sa) + a country layer and street tiles (C14, `detail/`), streamed |
| Backend | `worker/` (Durable Objects for presence rooms/parties, D1 for accounts/progress), `wrangler.jsonc`, `worker/migrations/` | Same origin on atlasvn.online; GitHub Pages is a static fallback (game shows "only on atlasvn.online") |
| Build + deploy | `.github/workflows/pages.yml`: test → build (`tools/build.py`, smoke test) on every push to main; at a version's tag also deploy (Cloudflare + Pages) | Tests and i18n checks gate the deploy |

## World core: 2D and 3D are two views of one world

Same place + same time ⇒ same roads, vehicles, people, weather, season, festival and places in both views.

| Module | One source of truth for | Used by |
|---|---|---|
| `core/util` | rng, hash, projection (replaces 4 copies) | everything |
| `core/roads` | one OSM road graph: true node topology, oneway, lanes, turn lanes, maxspeed, roundabouts, signals/stop/give-way, turn restrictions, bridges/tunnels/layers, names/refs, alleys in cities; QCVN 41 signs and street-name plates as data; tiled by scene | 2D streets/traffic drawing, 3D driving and traffic |
| `core/sim` | one seeded entity sim (vehicles, people, boats, trains, animals), fixed steps, one run per scene and page, `transit.json` timetables, `vehmix.json` | 3D near the player (full agents), 2D sampled at street zoom |
| `core/clock` | Vietnam time, lunar calendar, seasons/rice stage, live weather, festivals, market days, worship calendar | 2D living/regions/flows/land/atmos, 3D sky/rain/events |
| `core/places` | one place registry with stable ids (wonders, relics, POI, geo, wildlife, regions, culture, N1–N4), cross-linked by Wikidata id or same name within 2 km | 2D cards, 3D NPC topics, quests, passport, journal |
| `catalog/*.json` | one entity catalog: every kind of person, vehicle, vessel, animal, plant, building, structure, prop and effect as an archetype (`domain.class.kind`) with its kit model / rigged figure, habitat, time, group and provenance (DATA_CONTRACTS "Entity catalog") | 2.5D layer, map life layers, role-play crowds and traffic, core/entities (divlife) |
| `core/rules` | the placement invariants once for every view (one `RULES` list, one `check`: offCarriageway, offBuildings, landOnLand, vesselOnWater, inSeason, laneOk, groundContact, onSidewalk, natureKnown, solidShape; per set: **noPassThrough** (`rules/solid.js`: no entity in or through another, one table of all kinds against all kinds: blocks, pushes, bends aside, excepted), noBuildingOverlap, offRoad, overSea, mixFit …): pure, fed by each view's probe (3D street tiles: detail/tiles.js things) | tools/validate_world.mjs (3D: scenes' country layer life and sea), the 2D sweep |
| `core/entities` + `core/life` | the catalog at run time (query / pick / visualOf) and daily life: `catalog/activities.json` (44 activities: hours, days, lunar calendar, region, weather; members by role → catalog ids) and `spawn.json`; same place + time ⇒ same groups, members and props | 2D ext/people life at places (life2d.js, lazy), ext/street regional v2 vehicles, ext/flows (wind), 3D ext/game/life3d.js |

OSM objects reach both views through the entity catalog: `web/data/catalog/osm_map.json` maps every tag family to a
catalog archetype (data, not code), `catalog/infer.json` holds the illustrative rules for what open data lacks (each
with an id; measured beats modelled beats illustrative, and every placed thing keeps its nature), and
`pipeline/build/osm_full.py` keeps the full-tag store the street tiles are built from.

Core modules (`web/js/core/`) are pure (no DOM, no three.js, no unseeded randomness, no game imports), node-tested, builders in `pipeline/build/core_*.py`. The world core (`util`, `roads`, `clock`, `sim`, `places`, `entities`, `life`, `rules`, `gamestate`) is merged on `main`, and `ext/game/` is split into focused modules under `systems/`, `features/`, `world/`, `social/`, `drive/`, `look/`, `mode/`.

The intermediate 2.5D atlas is `ext/atlas25d` (a late extension): past the 2D map's old closest zoom (40 px per map unit)
the map zooms on to 160 and tilts, over 40–100, into a plan-oblique view of the role-play's own street tiles
(`game/stream.js`, flat, without its terrain) standing on the 2D map, whose land cover and relief run on under them
(`ext/world/land.js`), drawn with twofive's renderer under the map's labels; one engine, two
cameras (this one and A1's, whose flight starts at the matched pitch), shared module caches. The map's switches decide
its parts; the catalog's buildings and plants step aside for the real ones. Without WebGL models nothing changes.

## Seams: what a stream adds instead of editing a shared file

| To add | Add this file | Generated / read by |
|---|---|---|
| a feature (atlas extension) | `web/js/ext/<name>/index.js` + `manifest.json` (`order`, optional `late` hash pattern) | `tools/regen.py` → `ext/list.js` (ext/index.js, tools/build.py and the payload test read it) |
| packaging & lazy loading | per-phase role-play lazy imports, `lenses` split, Cloudflare Workers 25 MiB per-file limit | `tests/test_payload_budget.py`, `tests/test_repo_budget.py` |
| a dictionary | `web/js/i18n/vi-<area>.js`, `tools/i18n/vi-data-<area>.json` | `tools/i18n/gen.py` → vi-more.js, vi.js, vi-data.js, vi-data-more.js |
| a source | `pipeline/sources_<s>.py` | `pipeline/build/catalog.py` → sources.json, data-licences.json |
| a browser regression check | `tools/regress/checks/<NNN>_<feature>.py` (`CHECKS = [...]`, helpers from `regress.common`) | `tools/regress/runner.py` (CLI `tools/regress.py "<filter>"`) |
| a schema's field table in the docs | a `<!-- schema: <path>#<pointer> -->` / `<!-- /schema -->` pair in its own section | `tools/docs.py` |
| a merge record | nothing | `tools/changelog.py` → CHANGELOG.md, ROADMAP "Stream merges" |
| a large lazy binary (≥ 200 kB) | the file, then `tools/store.py web-scan` (`web-prune` when retiring unused CDN files) | `data/web-assets.json`; the owner uploads (`web-push`), `pull --web` restores |
| a role-play world system (drawn in the scene square) | `web/js/ext/game/systems/<id>.js`: `register("scene", {id, order, pause?, at?, build(w) → {update, view, setDay, dispose, …}})`; reads shared things from `w`, publishes its own there | `tools/registry.py` → `systems/index.js`; world.js runs them by order (keeps the build sequence: RNG draws, scene order) |
| a country-layer tile system | `web/js/ext/game/systems/tile-<id>.js`: `register("tile", {id, order, init?(st), build(tile, st), dispose?(st)})` | same list; stream.js runs them per tile |
| a role-play feature hook (HUD button, key, card action, scene events) | `web/js/ext/game/features/<id>.js`: `register("feature", {id, order, open, live, entered, used, button, act, key, exit, exited, …})`; its module a literal `import()` there | `tools/registry.py` → `features/index.js`; mode.js calls the hooks. Inside the game feature, which is itself one atlas extension (`ext/game/manifest.json`) |
| a world invariant | a line in its family `web/js/core/rules/<family>.js` (`RULES = [[order, rule]]`) | `core/rules.js` collects every family into the one `RULES` list |
| a kit pack | `web/assets/game/packs/<pack>.json` (+ its GLB files); a scene's pack list in `packs/_index.json` | `tools/kitpacks.py` → kit.json, lod.json, ASSETS.md (`kitpacks.py explode` after a Blender tool wrote kit.json) |

Every generated file is committed, marked `merge=ours` in `.gitattributes` (the two role-play module lists `merge=union`), and checked by CI (`tools/regen.py --check`);
`tests/test_seams.py` proves each row with a fixture.

## Performance & quality targets (desktop)

| Scope | Target / gate |
|---|---|
| Atlas first screen | desktop-first visual quality; nothing from the role-play, H3 or heavy lazy layers loads before needed |
| Atlas frames | true 30 fps cap, 0 rAF when unfocused or idle (ambient stops after 60 s without input); the cached static map is never redrawn per frame |
| Atlas ambient | smooth desktop frame pacing; static layer cache render fast; shared sim responsive |
| H3 / tiles | nothing fetched before the first H3 zoom; vectors simplified & zoom-gated cleanly |
| Static assets | Cloudflare Workers 25 MiB hard per-file limit (`tests/test_payload_budget.py`, `tests/test_repo_budget.py`); large binaries tracked via R2 CDN (`tools/store.py`) |
| Role-play (3D) | desktop profile (`tools/perf_heap.py`: 1440×900, no CPU throttle; medians of 5, direct entry and from the 2D map): memory B ≤ 3 GB (3072 MB), B = the true JS peak (used heap before each GC, from the GC trace, inside long tasks too) + the ArrayBuffers held + the DOM side, and GPU buffers + textures ≤ 2 GB (2048 MB); churn (c), V8's full-GC trigger (ArrayBuffer bytes allocated since the last full GC, freed or not: not held memory), is a ratchet no worse than main's median + noise (CI: head vs main, both desktop); dynamic LOD coarser per level; 0 rAF unfocused |
| Role-play (3D), first visit | downloads on a cold cache (`tools/perf_entry.py`, 10^6 bytes over the network): ≤ 80 MB from opening `/travel` until the first view is ready (the loading screen gone); ≤ 125 MB in all (120 until 2026-12-30), through the flight and 60 s standing still after landing on a street |
| 2.5D atlas | desktop profile (`tools/perf_heap.py --atlas25d`): no leaks or errors across 2D ↔ 2.5D ↔ A1 transitions |

## Privacy

What this section says of accounts, presence and chat holds only when `ext/game/online.js` switches them on; as shipped the
page asks none of their servers and the Worker answers none of their routes but an account's sign-out and delete.

- Accounts are optional; guests can play. Server keeps only: email (lower-cased, for PIN reset only), display name,
  home province, avatar look code, game progress. Age and gender never leave the device (no generation is asked since 2026-11-30).
- Login = email + a self-set 6-digit PIN: PBKDF2-SHA256 with per-user salt + server pepper, constant-time compare,
  lockout after 5 wrong PINs, per-IP and per-email rate limits, generic errors (no account enumeration), HttpOnly
  session cookie, "delete my account" deletes the row. Consent at sign-up (Law 91/2025/QH15). Never log emails or PINs.
- Presence is aggregated (counts per region, no identities on the atlas); in game only name + home province show.
- Chat (owner 2026-12-06; `worker/chat.js`, `worker/wordfilter.js`, the panel `web/js/ext/game/chat.js`): free text
  for signed-in players only. Guests see presence but neither send nor receive lines. The Worker reads the account
  from the session cookie at the WebSocket upgrade and hands its id to the Room (never a client-sent id); other players
  see only the display name and a chat key (an HMAC of the id, for mute and block).
  - Reach: a plain line goes to the signed-in players in the same Room (the 25.6 km region cell's shard); a line
    starting with `/` only to those within 30 m. Enter or the chat button opens the panel (the reference's: no
    notice, no buttons beyond Close).
  - Age: chat is for players aged 13 and over (owner 2026-12-06). At the first chat the account ticks "I am 13 or older"; the time is
    kept on the account (D1 `vnciv_players.chat_age_at`, migration 0006), so another device is not asked again. Until
    it is set the Room delivers no line from or to the account. It goes with the account. Since 2026-12-08 there is
    no age step (the reference's panel): the page no longer asks and the Room no longer requires `chat_age_at`
    (`worker/chat.js` chatState; live once the owner deploys the Worker). The column stays; an old page's box still
    sets it.
  - Checks, all on the server: per account (every socket and room together) one line per 1.5 s window and 20 a
    minute; at most 160 characters; anything URL-like refused (scheme, www, bare domains, "dot com" / "chấm com",
    IP addresses); contact details refused the same way (a Vietnamese phone number, 0 / +84 and 8–10 more digits,
    spaced or dotted; a messenger name such as Zalo, Tele, FB next to digits or a handle; any @handle); a small VI + EN word list masked as ••• (the line still goes), matched with diacritics stripped
    for plain entries, leetspeak and spaced letters folded.
  - Kept: nothing by default. Lines are relayed; each Room holds its last 200 lines (id, text, sender) in memory only,
    so a report can name one. A report copies that line (text, sender account id, room, sent time, reporter account
    id, report time) into D1 `vnciv_chat_reports` for 72 hours (purged on each new report and by the daily cron, so
    at most 72 h plus a day). "Delete my account" deletes the rows where the account is the sender or the reporter.
    Since 2026-12-08 the page offers no report, mute or block (the reference's panel); the Worker still accepts them.
  - Mute and block are per chat key, kept in this browser's localStorage; a block also tells the Room, which then
    delivers nothing between the two accounts in either direction while the socket is open (the list is sent again
    on every connect).
  - Bans: D1 `vnciv_chat_bans` (account id, until, reason code: abuse, spam, sexual, hate, threat, minor, other),
    checked at hello and at every line; expired rows go in the daily purge. A ban row survives account deletion
    (owner decision pending). Each day with a new report the cron mails the owner the counts only (new in 24 h, senders,
    kept now; never a line or an id) to the secret `CHAT_REPORTS_TO` (`npx wrangler secret put CHAT_REPORTS_TO`; unset:
    no mail), through Resend as the PIN codes. The owner reviews reports and bans by SQL:
    ```
    npx wrangler d1 execute vnciv-game --remote --command "SELECT id, msg, sender_id, reporter_id, room, text, datetime(at / 1000, 'unixepoch') AS reported FROM vnciv_chat_reports ORDER BY at DESC LIMIT 50"
    npx wrangler d1 execute vnciv-game --remote --command "INSERT INTO vnciv_chat_bans (player_id, until, reason, at) VALUES ('<sender_id>', CAST(strftime('%s', 'now', '+7 days') AS INTEGER) * 1000, 'abuse', CAST(strftime('%s', 'now') AS INTEGER) * 1000) ON CONFLICT(player_id) DO UPDATE SET until = excluded.until, reason = excluded.reason, at = excluded.at"
    npx wrangler d1 execute vnciv-game --remote --command "DELETE FROM vnciv_chat_bans WHERE player_id = '<id>'"
    ```
  - Old clients' emotes and preset greetings are still accepted by the Room and relayed; the page no longer shows
    them. The party dialog's emote row is gone too (its Room still relays an old page's emotes).
- Fault reports: the red bug and U, on the map (`web/js/app/report.js`) and in the role-play (`ext/game/features/report.js`), take the
  picture in the press itself and load the window after (`app/reportpanel.js`). `worker/report.js` checks, puts the picture
  into `zintaen/vnciv-reports` (a release asset, one release a month) and has a GitHub App's bot open the issue, label
  `from-player`, whose first line is one JSON for HQ. Public at once, words as written, inside a code block so that they do
  nothing. Works while online play is off; without its secrets the page offers GitHub's own form. Pictures off in a minute:
  `npx wrangler secret delete GITHUB_PICTURE_TOKEN`. PRIVACY.md says what is sent.
- Personal features (the 2D notebook, memory map) stay on-device; nothing uploaded.
- The AI "Hỏi thêm" endpoint is off (503) until a provider and budget are chosen; when on it answers only from atlas
  data with citations and logs no PII.
- Telemetry is anonymous. Sensitive species are generalised to region level. Personas never carry sensitive attributes.

## Movement rule: the start is chosen, then no teleport

On a desktop, `/travel` opens high above the city (its far city: `data/game/far.json`):
a click or the search picks a place, the camera flies down to it in one shot, and the player starts there on the
nearest good footpath, or goes on where he was ("Tiếp tục chỗ cũ"). Looking around never touches the saved spot
(`ext/game/flight.js`, owner 2026-12-24). In the street, players move only by walking and riding. Elsewhere, on phones and
through `game=` links and "play it in Nhập vai" buttons they start where they last stood, new ones at their home province's
centre.

## UI structure (hard rule; merges that break it are rejected)

- Top bar: 4 buttons: 🎮 Nhập vai · 🎬 Hành trình · 📊 Số liệu · ⋯.
- No new floating panels. Every overlay registers with `app.layout`.
- One feature, one visible opener (desktop, role-play). Command-palette rows that open a feature count as
  openers (the palette searches places, themes, layers, events only); keys, deep links and a11y twins don't. Every
  opener carries `data-opens="<feature>"`; `tools/regress.py` "one opener" fails on a second visible one. No yields
  row in the top bar: national figures live in 📊 Số liệu › Toàn quốc.
- Every feature names its home: welcome card, 🎬, 📊 / place cards, 🔍, 🎮 (contextual, no menus),
  or the single personal entry "📔 Sổ tay của tôi" (in ⋯ and the game journal). Some features have no UI (they are the zoom, the data, the PWA).
- Contextual reveal: things appear at the right place, time and zoom (a market on market morning, snow only when cold).
- `game=` / deep links resume the player where they last stood; only the city view that `/travel` opens with picks another start (see the movement rule). Both `app.ui.addTopButton` and `ext/game` follow one-opener rules on the top bar.
- Effects off or reduced motion gives a still, fully informative state. Illustrative motion is labelled as such.
