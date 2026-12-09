# Architecture

vnciv is a living atlas of Vietnam built only from public, cited data, plus a role-play mode that turns the same
data into a self-guided cultural trip across the country. Two products, one world:

- **2D atlas** = the all-round atlas: breadth and accuracy of sourced data, alive at every zoom.
- **Role-play (Nhập vai)** = travel, not action: culture, food, crafts, architecture, landscapes, people. No violence,
  no crime, original look (not a clone of any game), no teleport. Free-text chat for signed-in players only, with
  moderation (owner 2026-12-06; see Privacy). Since 2026-12-08 the 3D mode's UI and behaviour follow the reference sim
  the owner named; only the environment is Vietnam's. Features the reference lacks were removed (passport, travel legs,
  notebook, quests, party, NPC talk, sounds, cloud save, …), archived in git as tag `archive/game3d-extras-2026-12`.

Shapes of every file and API are in [DATA_CONTRACTS.md](DATA_CONTRACTS.md); this page is the map, not the reference.

## The stack, top to bottom

```
sources (open data, licences recorded)
  └─ pipeline/            Python via uv: fetch → data/raw (gitignored) → builders → web/data/*.json
       ├─ pipeline/live/  weather (NOAA GFS, GFS-Wave), "now" feeds; GitHub Action every 3 h → public bucket
       └─ tiles           H3 grid + role-play scenes as PMTiles on R2 (tiles.atlasvn.online, range requests)
web/                      static site, plain ES modules + Canvas 2D, no framework, no build step needed
  ├─ main.js, app/, render/, ui/   the atlas shell (layout, motion, search, url state, sheets, PWA)
  ├─ ext/<name>/          features as extensions: install(app) + manifest.json (order, late, budget); ext/list.js generated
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
| Build + deploy | `.github/workflows/pages.yml`: test → build (`tools/build.py`, smoke test) → deploy (Cloudflare + Pages) | Tests and i18n checks gate the deploy |

## World core: 2D and 3D are two views of one world

Same place + same time ⇒ same roads, vehicles, people, weather, season, festival and places in both views.

| Module | One source of truth for | Used by |
|---|---|---|
| `core/util` | rng, hash, projection (replaces 4 copies) | everything |
| `core/roads` | one OSM road graph: true node topology, oneway, lanes, turn lanes, maxspeed, roundabouts, signals/stop/give-way, turn restrictions, bridges/tunnels/layers, names/refs, alleys in cities; QCVN 41 signs and street-name plates as data; tiled by scene | 2D streets/traffic drawing, 3D driving and traffic |
| `core/sim` | one seeded entity sim (vehicles, people, boats, trains, animals), fixed steps in absolute-time windows, `transit.json` timetables, `vehmix.json` | 3D near the player (full agents), 2D sampled at street zoom |
| `core/clock` | Vietnam time, lunar calendar, seasons/rice stage, live weather, festivals, market days, worship calendar | 2D living/regions/flows/land/atmos, 3D sky/rain/events |
| `core/places` | one place registry with stable ids (wonders, relics, POI, geo, wildlife, regions, culture, N1–N4), cross-linked by Wikidata id or same name within 2 km | 2D cards, 3D NPC topics, quests, passport, journal |
| `catalog/*.json` | one entity catalog: every kind of person, vehicle, vessel, animal, plant, building, structure, prop and effect as an archetype (`domain.class.kind`) with its kit model / rigged figure, habitat, time, group and provenance (DATA_CONTRACTS "Entity catalog") | 2.5D layer, map life layers, role-play crowds and traffic, core/entities (divlife) |
| `core/rules` | the placement invariants once for every view (one `RULES` list, one `check`: offCarriageway, offBuildings, landOnLand, vesselOnWater, inSeason, laneOk, groundContact, onSidewalk, natureKnown; per set: noBuildingOverlap, offRoad, overSea, mixFit …): pure, fed by each view's probe (3D street tiles: detail/tiles.js things) | tools/validate_world.mjs (3D: scenes' country layer life and sea), the 2D sweep |
| `core/entities` + `core/life` | the catalog at run time (query / pick / visualOf) and daily life: `catalog/activities.json` (44 activities: hours, days, lunar calendar, region, weather; members by role → catalog ids) and `spawn.json`; same place + time ⇒ same groups, members and props | 2D ext/people life at places (life2d.js, lazy), ext/street regional v2 vehicles, ext/flows (wind), 3D ext/game/life3d.js |

OSM objects reach both views through the entity catalog: `web/data/catalog/osm_map.json` maps every tag family to a
catalog archetype (data, not code), `catalog/infer.json` holds the illustrative rules for what open data lacks (each
with an id; measured beats modelled beats illustrative, and every placed thing keeps its nature), and
`pipeline/build/osm_full.py` keeps the full-tag store the street tiles are built from.

Core modules are pure (no DOM, no three.js, no unseeded randomness, no game imports), node-tested, builders in
`pipeline/build/core_*.py`. The same branch splits `game/world.js` and `game/mode.js` by concern.

### Gaps on `main` today (closed by wt/core once merged)

| Area | 2D | 3D |
|---|---|---|
| Roads | `ext_living_roads.py` (motorways snapped to the grid) | `game_city.py` / `game_country.py` own classes |
| Moving things | `ext/flows`, `ext/traffic`, `ext/people` | `game/drive/traffic.js` |
| Time | `ext/living` (seasons, growth, night) + live weather | `game/events.js` (Tết, Trung thu, storms) only |
| Places | poi, geo, relics, wildlife, regions | `web/data/game/*`; 2D does not read `game/culture.json` |
| Code size | — | `game/world.js` ~1.6k lines, `game/mode.js` ~1.2k lines |

Still open after the core: N1–N4 rendering through the core, vehicles v2 wiring. The 2.5D entity layer (role-play models on the
map at street zoom) and the seamless 2D→3D zoom (A1) are in `ext/twofive` (DATA_CONTRACTS "2.5D entity layer").
The intermediate 2.5D atlas is `ext/atlas25d` (a late extension): past the 2D map's old closest zoom (40 px per map unit)
the map zooms on to 160 and tilts, over 40–100, into a plan-oblique view of the role-play's own world (the country
stream and the street tiles, `game/stream.js`), drawn with twofive's renderer under the map's labels; one engine, two
cameras (this one and A1's, whose flight starts at the matched pitch), shared module caches. The map's switches decide
its parts; the catalog's buildings and plants step aside for the real ones; labels and icons stand on its ground through
one helper (`app.lift`, read by render/map.js `toScreen` and main.js `hitLayer`). Without WebGL models nothing changes.

## Seams: what a stream adds instead of editing a shared file

| To add | Add this file | Generated / read by |
|---|---|---|
| a feature (atlas extension) | `web/js/ext/<name>/index.js` + `manifest.json` (`order`, optional `late` hash pattern, `budget`) | `tools/regen.py` → `ext/list.js` (ext/index.js, tools/build.py and the payload test read it) |
| its payload budget | `budget` in its manifest: `built` (its lazy payload on the wire: gzip of the minified chunks it adds), `feature` (the same on the sources, for the role-play's first-entry sum), `chunks`, `lazy`, `files`, `assets`, role-play phases (kB gzip) | `tests/test_payload_built.py` (`built`, on the build: CI's build job), `tests/test_payload_budget.py` (global caps only: first paint, startup, role-play first entry, totals, per-file defaults) |
| a dictionary | `web/js/i18n/vi-<area>.js`, `tools/i18n/vi-data-<area>.json` | `tools/i18n/gen.py` → vi-more.js, vi.js, vi-data.js, vi-data-more.js |
| a source | `pipeline/sources_<s>.py` | `pipeline/build/catalog.py` → sources.json, data-licences.json |
| a browser regression check | `tools/regress/checks/<NNN>_<feature>.py` (`CHECKS = [...]`, helpers from `regress.common`) | `tools/regress/runner.py` (CLI `tools/regress.py "<filter>"`) |
| a schema's field table in the docs | a `<!-- schema: <path>#<pointer> -->` / `<!-- /schema -->` pair in its own section | `tools/docs.py` |
| a merge record | nothing | `tools/changelog.py` → CHANGELOG.md, ROADMAP "Stream merges" |
| a large lazy binary (≥ 200 kB) | the file, then `tools/store.py web-scan` | `data/web-assets.json`; the owner uploads (`web-push`), `pull --web` restores |
| a role-play world system (drawn in the scene square) | `web/js/ext/game/systems/<id>.js`: `register("scene", {id, order, pause?, at?, build(w) → {update, view, setDay, dispose, …}})`; reads shared things from `w`, publishes its own there | `tools/registry.py` → `systems/index.js`; world.js runs them by order (keeps the build sequence: RNG draws, scene order) |
| a country-layer tile system | `web/js/ext/game/systems/tile-<id>.js`: `register("tile", {id, order, init?(st), build(tile, st), dispose?(st)})` | same list; stream.js runs them per tile |
| a role-play feature hook (HUD button, key, card action, scene events) | `web/js/ext/game/features/<id>.js`: `register("feature", {id, order, open, live, entered, used, button, act, key, exit, exited, …})`; its module a literal `import()` there | `tools/registry.py` → `features/index.js`; mode.js calls the hooks. Inside the game feature, which is itself one atlas extension (`ext/game/manifest.json`) |
| a world invariant | a line in its family `web/js/core/rules/<family>.js` (`RULES = [[order, rule]]`) | `core/rules.js` collects every family into the one `RULES` list |
| a kit pack | `web/assets/game/packs/<pack>.json` (+ its GLB files); a scene's pack list in `packs/_index.json` | `tools/kitpacks.py` → kit.json, lod.json, ASSETS.md (`kitpacks.py explode` after a Blender tool wrote kit.json) |

Every generated file is committed, marked `merge=ours` in `.gitattributes` (the two role-play module lists `merge=union`), and checked by CI (`tools/regen.py --check`);
`tests/test_seams.py` proves each row with a fixture. Shared core files (the world loop and registry, the rules index,
the ext index and its generator) change only with a stated reason. The payload test measures source gzip per module; a
built-bundle measure (esbuild, as tools/build.py does) would track the wire more closely but costs a build per test run,
so it stays an option for CI's build job, not the unit tests.

## Performance budgets

| Scope | Budget |
|---|---|
| Atlas first screen | first map draw < 2 s on Fast 4G; Lighthouse mobile not lower than now (≥ 95, currently high 90s); nothing from the role-play, H3 or big layers loads before needed |
| Atlas frames | true 30 fps cap (20 on phones via `frameCap`), 0 rAF when unfocused or idle (ambient stops after 60 s without input); the cached static map is never redrawn per frame |
| Atlas ambient | all ambient layers together < ~4 ms/frame on a 4×-throttled phone; drop density by LOD/`lowPower`, never features; static layer cache render < ~5 ms; shared sim < ~1.5 ms |
| Data files | each new JSON < ~1.5 MB gzipped; big vectors simplified, zoom-gated, lazy-loaded |
| H3 / tiles | nothing fetched before the first H3 zoom; ~2–6k cells on screen; tiles 20–100 KB; a pan/zoom costs a few hundred KB |
| Role-play (3D) | desktop only (owner 2026-12-08: a touch-only device gets "3D mode is for computers", ext/game/desktop.js); first 3D entry download ≤ 80 MB, then no loading screens; eager startup unchanged (750 kB); desktop profile (tools/perf_heap.py --desktop: 1440×900, no touch, no CPU throttle; medians of 5, direct entry and from the 2D map): memory B ≤ 3 GB (3072 MB), B = the true JS peak (used heap before each GC, from the GC trace, inside long tasks too) + the ArrayBuffers held (read at every yield of a build and at each step) + the DOM side, and GPU buffers + textures ≤ 2 GB (2048 MB); churn (c), V8's full-GC trigger (ArrayBuffer bytes allocated since the last full GC, freed or not: not held memory), is a ratchet no worse than main's median + noise (CI: head vs main, both desktop); the lod tiers' memMB means B; kit ≤ ~3 MB extra, characters ≤ ~1.5 MB; 0 rAF unfocused |
| 2.5D atlas | phone (tools/perf_heap.py --atlas25d, the phone profile): memory B ≤ 300 MB and GPU ≤ 100 MB, as before (only the 3D role-play moved to the desktop budget) |

## Privacy

- Accounts are optional; guests can play. Server keeps only: email (lower-cased, for PIN reset only), display name,
  home province, avatar look code, game progress. Age and gender never leave the device (no generation is asked since 2026-11-30).
- Login = email + a self-set 6-digit PIN: PBKDF2-SHA256 with per-user salt + server pepper, constant-time compare,
  lockout after 5 wrong PINs, per-IP and per-email rate limits, generic errors (no account enumeration), HttpOnly
  session cookie, "delete my account" deletes the row. Consent at sign-up (Decree 13/2023/NĐ-CP). Never log emails or PINs.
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
- Personal features (the 2D notebook, memory map) stay on-device; nothing uploaded.
- The AI "Hỏi thêm" endpoint is off (503) until a provider and budget are chosen; when on it answers only from atlas
  data with citations and logs no PII.
- Telemetry is anonymous. Sensitive species are generalised to region level. Personas never carry sensitive attributes.

## Movement rule: no teleport

Players move only by walking and riding (the travel legs between scenes were cut on 2026-12-08 with the extras).
New players start at their home province centre; `game=` links and "play it in Nhập vai" buttons never move the
player.

## UI budget (hard rule; merges that break it are rejected)

- Top bar: 4 buttons: 🎮 Nhập vai · 🎬 Hành trình · 📊 Số liệu · ⋯. Phone bottom row: 5: 🗺 · 🔍 · 🎬 · 🎮 · ⋯.
- No new floating panels. Every overlay registers with `app.layout`.
- One feature, one visible opener (desktop, phone, role-play). Command-palette rows that open a feature count as
  openers (the palette searches places, themes, layers, events only); keys, deep links and a11y twins don't. Every
  opener carries `data-opens="<feature>"`; `tools/regress.py` "one opener" fails on a second visible one. No yields
  row in the top bar: national figures live in 📊 Số liệu › Toàn quốc.
- Every feature names its home: welcome card, 🎬, 📊 / place cards, 🔍, 🎮 (contextual, no menus),
  or the single personal entry "📔 Sổ tay của tôi" (in ⋯ and the game journal). Some features have no UI (they are the zoom, the data, the PWA).
- Contextual reveal: things appear at the right place, time and zoom (a market on market morning, snow only when cold).
- Default clean: first open = the map + one card; personal features are opt-in.
- Effects off or reduced motion gives a still, fully informative state. Illustrative motion is labelled as such.
