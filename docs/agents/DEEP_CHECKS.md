# Role: `FIX`, faults and deep checks in spare time

A feature lands after ONE quick check that shows it, plus the unit tests. What that leaves unproven is a debt, and it is
written here in the same commit. A spare hour or a second machine pays it off. Owner, 2026-12-27.

## Rules for whoever builds
- Quick check green, unit tests green, no fault a player sees at once: land it.
- Add a row below for every longer check you skipped. No row, no landing.

`FIX <a fault in words>` mends that fault: reproduce it, mend the cause, sweep for the same class, add a quick check.
`FIX` alone pays off the list below.

## A round (`FIX` alone, on any machine with a clone)
1. Merge the newest main. Take the first row by level (R before A before B before C), oldest first. Put your machine and the date
   in "Taken" and land that line first, so two machines never take the same row; a row taken over 24 h ago is free again.
2. Run it through `sh tools/heavy.sh`. Frame times and slowed runs only when nothing else runs (`HEAVY_ALONE=1`).
3. Green: write the commit and date in "Last green". Red: find the cause, mend it, sweep for the same class of fault, add a
   quick check that would have caught it, land it, run the row again.
4. Look for what no row covers: walk through the last ten features by hand and compare pictures with the version before.
5. Stop when the owner needs the machine; a round leaves nothing running and no scratch behind.

A release needs every R row done once on the commit released (owner, 2026-12-27: a playable version first, deep checks queue
behind it). A red R row holds the release only for a crash, a lost save, a game that does not load, flashes, or a fault most
players meet in their first minutes; every other red and all open A rows are named in the release report.

## Levels
- **R** once before the next release.
- **A** breaks the game or a hard rule (things pass through things, traffic law, crash, memory, lost saves).
- **B** seen by many now and then (stutter, jams, light).
- **C** rare or cosmetic.

## Owed
| Level | Check | How | About | Since | Taken | Last green |
|---|---|---|---|---|---|---|
| A | Nothing passes through anything, all places | regress 285, ten draws each at Cà Mau, Nha Trang; five at Cao Bằng | hours | 2026-12-27 | | |
| A | Long physics run | regress 282 in full, then slowed, eight times | 4 h + | 2026-12-27 | | |
| A | Level crossings and boats under bridges | 21 squares, four towns | hours | 2026-12-27 | | |
| A | Traffic law, 0 unplanned breaches | 30 minutes, eight squares, ten starts | hours | 2026-12-27 | | |
| R | Memory and frame rate in long play | two hours in one session | 2 h | 2026-12-27 | | |
| B | Vehicles standing over 45 s | 30 minutes, ten starts, TP.HCM and Hà Nội | hours | 2026-12-27 | | |
| B | Zoom stands still at most 0.5 s; frame times on foot, motorbike, car | alone on the machine | 45 min | 2026-12-27 | | |
| B | Weak machine (shared graphics), Firefox, Safari with a real trackpad | by hand on such a machine | 1 h | 2026-12-27 | | |
| C | Walkers on water at Vũng Tàu | regress 211, ten draws (9 of 10 clean so far) | 2 h | 2026-12-27 | | |
| R | Nothing flashes more than 3 times a second (regress 299): once on the graphics chip on the release's exact commit; without a green result no release. GitHub does not run it (about 2,500 pictures one by one never ended there); there only the code's own numbers are kept, flashes.test.mjs. Last green: d394c72e (integrator, 2 of 2). Then vehicle beacons with Effects off, by eye | STUTTER=1 regress "nothing flashes" | 30 min | 2026-12-27 | | |
| B | Map lightning with many storm points at once (off by default) | count flashes a second, limit 3 | 30 min | 2026-12-27 | | |
| C | Three old reds: settings' tabs (3, not 4), labels under a HUD box; About page read once in both languages | regress 257, 259 | 30 min | 2026-12-27 | | |
| A | Known overlaps to close before the release: car/walker 0.39 m and a pair 0.34 m Nha Trang; bus/standing motorbike 0.44 m Huế (-1303,-863); boat/player 0.18 m Cao Bằng (256,-430); vehicle in a building Cao Bằng (186,-221), player in one (215,-232); landing on a seated person 0.24 m, on a walker 0.22 m; car/seated person 0.15 m; landing in a moving vehicle 0.21 m hcm (-2460,-581); train/scooter 0.17 m Huế; walkers in shop-front things 0.16-0.23 m Huế; vehicle/house hcm (-2359,-651) | regress 285 at those spots | hours | 2026-12-27 | | |
| A | A train at the crossing Nha Trang (-1368,443), and the squares from Tam Kỳ on | crossings run, wait for the train | 1 h | 2026-12-27 | | |
| A | Rewind brings back every damaged state: doors, bonnet, boot, tyres, rim, fork, mudguard, bent post, fire timer ("12 things not home after 60 s" seen once in 282) | field by field, before and after | 1 h | 2026-12-27 | | |
| A | Law count after a crash on the carriageway | traffic count with one crash per minute | 1 h | 2026-12-27 | | |
| B | Frame time: rewind with 1 and 50 things (+2 ms median, no pause over 50 ms); 12 damaged vehicles | alone on the machine | 45 min | 2026-12-27 | | |
| B | DAMAGE.md section 5: energy balance, glancing blow, pull of a burst tyre, fork over 11 m/s, kept things unmarked, same blow twice the same | unit and browser | 1 h | 2026-12-27 | | |
| B | Bonnet opening and tearing off in a real drive (seen only on a parked car) | drive and film | 30 min | 2026-12-27 | | |
| B | Every struck kind in the picture (282, a different kind fails each run; its see-through change unconfirmed) | regress 282, that part | 1 h | 2026-12-27 | | |
| B | One second's stand of the camera above Tô Hạp on the way down | zoom film | 30 min | 2026-12-27 | | |
| B | Frame cost of sea waves and road banks | alone on the machine | 30 min | 2026-12-27 | | |
| C | Neighbouring trees and lawns in hcm (too few samples) | model standard's tree check | 30 min | 2026-12-27 | | |
| B | A person running off hops 0.59 m in one frame when stepping clear of an obstacle (hcm 508,30) | watch steps over 0.3 m a frame | 30 min | 2026-12-27 | | |
| C | A traffic car struck at the middle step pulls over to the kerb (it stands where it was hit: not built) | build, then film | 1 h | 2026-12-27 | | |
| B | Landing on a moving vehicle; a dog or hen struck; traffic round an animal lying on the road | drive and film | 1 h | 2026-12-27 | | |
| R | Nothing passes through anything on the joined code: the 11 places of 285 not run at the merge | regress 285 | 2 h | 2026-12-27 | | |
| B | The police officer's place at the kerb against trees and posts | node count over all squares | 30 min | 2026-12-27 | | |
| B | drive.test: under 1 ms a step for 100 agents (1.1 under load) | alone on the machine | 5 min | 2026-12-27 | | |
| B | Ten road ends still 0.3 to 0.5 m apart at a square's edge (worst dn 16.083747,108.247099) | tools/accuracy.py --gate, seams | 30 min | 2026-12-27 | | |
| A | One walker inside a building at Gia Nghĩa (12.003026,107.69316) | pytest test_never | 15 min | 2026-12-27 | | |
| C | Hà Tĩnh country layer: 22 of 4096 cells of z7 tile (32,23) differ from their z9 children (shore relevel ead8a799 changed z9 without z7) | pytest test_game_country; aggregate z7 again | 30 min | 2026-12-27 | | |
| B | Strips of kerb or verge across the road where streets meet on a slope (goes with the true heights) | look at ten crossings in hill towns | 30 min | 2026-12-27 | | |
| B | Feet against a drawn earth bank or raised street: 6 of 172 places 0.5 to 1.9 m off | graphics card depth at those places | 30 min | 2026-12-27 | | |
| A | "B calls the bicycle" was red in 250_look3d, on the base too | regress 250, that part, on the joined code | 20 min | 2026-12-27 | | |
| B | WebKit and Safari once more on the joined code; a real trackpad pinch; Safari has no canvas filter | the three-browser script, then by hand | 45 min | 2026-12-27 | | |
| B | Firefox's frame rate (8-15 fps headless under load) | alone on the machine | 20 min | 2026-12-27 | | |
| C | The player's shirt shows another colour for a moment when the level of the picture changes | regress 298, look at the shirt | 20 min | 2026-12-27 | | |
| C | A landmark's detail level changes without a gap when one walks towards it (mended, seen only at a change of level) | walk to three landmarks, 60 frames each | 20 min | 2026-12-27 | | |
| A | Law count at 07:30, 12:00, 17:30, 23:00, eight squares, two starts of 30 minutes | node flow and law tools of wt/next-traffic | hours | 2026-12-27 | | |
| B | Stopping inside the junction: Đà Nẵng (1456,-2143), Đà Lạt (1201,482), Hà Nội road edge 1358 | same | 1 h | 2026-12-27 | | |
| B | Everybody who stands over 5 minutes; first Hà Nội, Điện Biên Phủ (-1080,70) | same | 1 h | 2026-12-27 | | |
| B | Hard braking: motorbikes that change file or lane (220 a minute TP.HCM, 130 Hà Nội) | same | 2 h | 2026-12-27 | | |
| B | Traffic step and frame cost in the game, also without a worker; the worker in Firefox | alone on the machine | 45 min | 2026-12-27 | | |
| A | One light over the whole game on the joined code | regress 253_look3d, 282_one_light, 282_weather_light, 260_light3d, 278_seethrough, 276 | 1 h | 2026-12-27 | | |
| B | Frame time at night with added lamps and wet roads, both picture levels | alone on the machine | 30 min | 2026-12-27 | | |
| R | Whole country, new street tiles: vehicles that start inside a building (314), buildings on a road (9), furniture on a road (9), things in water (18): all 0 or named with the reason | the tile check of wt/roads-one-line 255b5009, node | 1 h | 2026-12-27 | | |
| A | Nothing passes through anything at the other 11 places, on the joined code | regress 285 | 2 h | 2026-12-27 | | |
| B | A struck rider and a struck car driver get back on, five cities, also outside the squares | regress 282 and scenes | 1 h | 2026-12-27 | | |
| A | A tree and a post felled onto a car, a motorbike and a bus: 0 frames inside | regress 282 and scenes | 1 h | 2026-12-27 | | |
| B | The hero's rewind while really flying, and under awnings | regress superhero3d | 45 min | 2026-12-27 | | |
| B | drive.test time per step on a quiet machine | node, alone | 10 min | 2026-12-27 | | |
| A | Streets and lines after the markings: crossings across tile seams, credit text, traffic on the new crossings and stop lines | regress 271, 277; validate_world, validate_sim; tools/law_scene.py | 1 h 30 | 2026-12-27 | | |
| A | All junctions of all towns: 0 pavement on road, 0 holes, foot on the drawn ground | ALL=1 node junctions.test.mjs | 30 min | 2026-12-27 | | |
| B | Frame cost of covers and inlets, street-tile pictures after the merge | alone on the machine | 30 min | 2026-12-27 | | |
| A | All six bodies, all clothes and poses: nothing comes through cloth, sleeves do not stretch | ALL=1 node people/people.test.mjs, raise.test, panels.test, hero.test | 1 h 30 | 2026-12-27 | | |
| A | Holes in houses: 282 and 285 on the code with holes; closing with a person or a vehicle in between; kept places really hold (20 of them struck) | regress 282, 285, scenes | 1 h 30 | 2026-12-27 | | |
| B | Cost of one and eight holes | alone on the machine | 20 min | 2026-12-27 | | |
| R | No house corner in the air, again after TP.HCM, Hải Phòng and the other level squares stand on true heights, and on the rebuilt street tiles | node web/js/ext/game/world/house_feet.test.mjs; one look at a street tile in the game | 10 min | 2026-12-27 | | |
| R | test_validate_world and the whole Python suite on the release code (ran into its 30 minutes under load) | pytest, quiet machine | 1 h | 2026-12-27 | | |
| A | Country archive: every z7 shore tile follows its z9 (Hà Tĩnh does not in 0fe4dd03ef) | pytest test_game_country | 15 min | 2026-12-27 | | |
| R | Superhero: superhero3d green three times in a row on the release code, with different passers-by (27 Dec on wt/superhero 87d68c04: green at four places in a row, before the breakable walls were joined). Other places: put other numbers for 446.4 and 90.9 in 287_superhero3d.py | STUTTER=1 regress superhero3d x3 | 10 min | 2026-12-27 | | |
| B | Street people ON against OFF per drawn frame, quiet machine (0.35 ms at load 20 on 27 Dec, limit 2) | tools/perf_frames.py at 17:15 | 5 min | 2026-12-27 | | |
| A | Raised ground behind pavements: junctions ALL=1, house_feet with it, regress 271 and 277, validate_world, validate_sim, law_scene on the release code | node, regress | 2 h | 2026-12-27 | | |
| B | Raised ground: frame time before and after; 2.5D atlas by eye; drive.test step time | tools/perf_frames.py, by eye | 30 min | 2026-12-27 | | |
| A | Breakable walls with the raised ground and traffic on the joined state: 285 and 282, all parts; drive.test speed limit on a quiet machine | regress, node | 1 h | 2026-12-27 | | |
| B | People: one single picture of 54 ms in one of two walks with the new people (17:15 street, load 34); not seen in the other three walks | tools/perf_frames.py at 17:15, new and old by turns, look at the longest picture | 10 min | 2026-12-27 | | |
| A | Street people ON against OFF with everybody drawn, quiet machine (27 Dec at load 52-68: ON 17.0 and 15.2 ms, OFF 16.5; limit +2 ms). Print the people drawn within and beyond 18 m and the missing ones (must be 0) beside each figure: earlier ON times on 27 Dec were taken with people missing | tools/perf_frames.py at 17:15, ?people=new and old by turns, six runs, same picture size | 15 min | 2026-12-27 | | |
| C | superhero3d without a graphics chip, as the runner does by default: not once through since it looks at pictures (27 Dec: 1200 s limit reached at load 42 before it was made shorter) | regress superhero3d without STUTTER, time it; if it stays over 10 min, mark the check gpu=True | 30 min | 2026-12-27 | | |
| B | Superhero: frame time standing, gliding, boosting and in a stamp with many things thrown, mode on against off; never measured alone on the machine (the flag's own part, in node: about 3 to 5 ms a picture on the busy machine) | HEAVY_ALONE=1, STUTTER=1, frame times in the game's own loop at (446.4, 90.9) | 20 min | 2026-12-27 | | |
| A | True roof heights and one house body per square: drive.test step and roof query on a quiet machine, before and after; roofs off by more than 2 cm in all 65 squares = 0 (f24b392c: 29 squares done, 3 plain houses unexplained: Hải Phòng (1351, -1009) 1.27 m, Cao Bằng (-744, -1367) 0.68 m, Hạ Long (-357, 423) 0.11 m; the count must leave out outlines the game does not draw because a landmark replaces them, as 3 in Hà Nội; 36 squares still to count) | node | 40 min | 2026-12-27 | | |
| A | superhero3d with the hole step ten times in a row on the release code (failed once in 10 at the market: the punch met no wall, cause unknown) | STUTTER=1 regress | 20 min | 2026-12-27 | | |
| R | Stutter on foot, driving and flying (287, 293, 294, stutter rows of 211) on the release code: stopped on 27 Dec at load 55, the numbers of that run (longest 267 ms at Tôn Thất Thiệp) say nothing | HEAVY_ALONE=1, STUTTER=1 regress, three runs; median ≤ 33.4 ms, none over 100, over 50 at most 1 in 200 | 60 min | 2026-12-27 | | |
| A | light3d: the night's lit windows (hot 0.563, limit 0.3) and the golden dusk (luma 65.9, limit 66) red on wt/town-heights 69605137 and in runs of 26 Dec; not compared on one older commit alone | regress 260 filter "light3d: the", on the release code and on 7f1ce59c | 20 min | 2026-12-27 | | |
| B | Two posts of a street tile stand 0.2 m apart at Đồng Xoài (-28.2, 2153.7), older than 7f1ce59c: a sweep over all tiles for pairs closer than their own width | regress 285 filter "dong-xoai"; node over the street tiles | 20 min | 2026-12-27 | | |
| A | Weather light: the colours under a closed grey sky, five times in a row (27 Dec, wt/light-2 2b326c15: red once, saturation 0.21 against 0.367 on a clear day, limit 0.8 of it; cause unknown; green on the joint 62eafc8d and three times on the branch since). Then once on a state broken on purpose (the grey sky's sunlight and sky light at half: must be red) | STUTTER=1 regress `REGRESS_FILES=282_weather` | 20 min | 2026-12-27 | | |
| A | The checks mended on 27 Dec (wt/light-2 01c25dd1, limits unchanged) on the release code: 260 light3d (lit windows, golden dusk), 262, 263, 278 seethrough3d, 282 one light at day, dusk, night, rain. On 475b29ba all green once but the golden dusk: tones right, too few sunlit pixels (share 0.0028, limit 0.003). Each must also be seen red once on a state broken on purpose: 260 windows five times as bright; 262 the lamp casts no shadow (`castShadow = false`, systems/lamps.js); 263 the shadow map only every second picture, also after a cut (world.js drawAll); 278 no fading (`seeThrough` returns its material as it is); 282 one light with the kit's material 20 % darker, and once with one card never drawn ("is not drawn") | STUTTER=1 regress `REGRESS_FILES=260_light,262,263,278_see,282_one`, then the same once a fault | 1 h 30 | 2026-12-27 | | |
| C | Road signs between camera and player that do not fade whole, Hà Nội (4 of the 40 nearest the start; older than the speed work; for street surface): I.423b (108.3, -181.1), P.123a (165.2, -200.8), P.123b (121.1, -220.3), P.101 (230.6, -146.7); 10 to 40 % of their pixels stay | the way of regress 278 seethrough3d, for each sign instead of the one beside the player | 20 min | 2026-12-27 | | |
| A | 2D map: a sampan on land at Cần Thơ, 21:30, map (4134.5, 7680), red once in two runs on 69605137, green on 988c99b6 and 7f1ce59c; cause unknown | regress 211 filter "in the evening too", five times in a row | 15 min | 2026-12-27 | | |
| A | Two cars touch for one picture at Đông Hà (554, 20), 0.25 m, red once in one run on 69605137, green once on 7f1ce59c; cause unknown | STUTTER=1 regress 285 filter "dong-ha", five times in a row | 15 min | 2026-12-27 | | |
| B | People, wt/people 83887b35: a rider thrown off keeps mask, helmet colour and trousers, lying, standing and back on the bike (only read in the code, not seen); a walker with a mask near and at 30 m; masks while talking | regress 282 knock one over, pictures; `live.crowd.masks.near` | 15 min | 2026-12-27 | | |
| B | People, wt/people 83887b35: helmets after their colours were made deeper (not seen since); front view of eight riders at noon and at night | eight motorbikes held beside the player, one picture each | 10 min | 2026-12-27 | | |
| B | People, wt/people 83887b35: what byMember in the crowd saves and that no one far off or his shadow goes missing at the edge of the picture (draw calls were not measured: the counter had been reset) | frustumCulled on/off by turns on the crowd's batches, tools/perf_frames.py, quiet machine | 15 min | 2026-12-27 | | |
| B | People, wt/people 391486bc: the hitch in the page when the áo dài is put on or first seen (in node its panels start in 1.3 ms instead of 13 to 22; in the page not measured) | tools/perf_frames.py --why while the clothes are changed to the áo dài and back | 10 min | 2026-12-27 | | |
| A | Traffic after c151417c, every change judged by the mean of three seeds a town, before and after: two breaches in Đà Nẵng (motorbikes in and out of a blind alley on a 14 m link (358, 584); a vehicle joining from standstill into 68 km/h (352, 1476)), a scooter in a junction in TP.HCM (508, -1095) | tools/law_count.mjs | hours | 2026-12-27 | | |
| A | Halts over five minutes: Hà Nội (-1090, 77), (41, 1478); Huế (-954, 226); Đà Nẵng (1934, 349); TP.HCM (-861, -446) | tools/law_count.mjs, one trace each | hours | 2026-12-27 | | |
| A | Huế seed 1: vehicles on urgent tasks stand 55 % of the time (3 % on 58cd139b), cause not looked for | tools/law_count.mjs hue | 30 min | 2026-12-27 | | |
| A | Motorbikes drawn inside each other between two steps: 8 pairs in 90 s over TP.HCM's square (45 before) | trace of drawn places | 1 h | 2026-12-27 | | |
| B | Traffic leftovers: truck cab windows, parked Innova close up, Đông Hà bridge, law scene in ten places, Quảng Ngãi, superhero exemption not connected | by eye and count | hours | 2026-12-27 | | |
| A | 282, car into the row of loose things: one thing under the ground once (f84d6f64, 27 Dec 16:51), and once a car moved only 2 things instead of 14 to 17; neither came back in 60 rides and two green rounds on 34683955, causes unknown | the car part 100 times on a quiet machine, read "under" (the check names the thing) | 1 h | 2026-12-27 | | |
| A | 285, flying at Hà Nội (97.9, 10.6): the camera's arm drops from 4.22 to 2.1 m in one frame, cause not found | regress 285, hn | 30 min | 2026-12-27 | | |
| B | Ground beside pavements: what is left of steps over 5 cm between two pavements and of teeth in a kerb (points of wedges, bits of half a metre at forks) | ALL=1 WHY=1 node street_edges.test.mjs | 1 h | 2026-12-27 | | |
| B | Signs, lamps and trunks inside one another on street tiles, beyond TP.HCM and Đồng Xoài | count over all squares | 1 h | 2026-12-27 | | |
| A | Page errors in the shadow pictures: copies whose places are on the GPU only (mended in cascades.js 2e16385f; two views in Hà Nội green) | walk each square 2 min, 0 page errors | 1 h | 2026-12-27 | | |
| C | Roads fall 2 % to each side (release 2: twice the triangles of the ribbons for little seen) | build, look, measure | hours | 2026-12-27 | | |
| C | Memorials: heights assumed 3 m at Đồng Hới, Điện Biên Phủ, Lào Cai, Vĩnh Yên, Kon Tum, Bến Tre; only Lào Cai looked at; the stele of 19/3/1950 (TP.HCM) and hill D1 (Điện Biên Phủ) unknown | an open source for each, a picture of each | 2 h | 2026-12-27 | | |
| B | Two on a motorbike: cost of the extra figures not settled (10 extra: +7 ms, rounds -17 to +31; 8 extra under the limit of 14 people: +0.7 ms, rounds -7 to +37; wish: at most +1.5 ms) | by turns on a quiet machine, with the number of full figures | 30 min | 2026-12-27 | | |
| B | Two on a motorbike, struck: the events for all were right in three looks, in a fourth the struck motorbike was not found (the test's hold suspected, not proven); lying, getting up and riding on together not seen in the game | strike ten pairs, film one | 1 h | 2026-12-27 | | |
| B | Beyond 34 m, or past 14 people, a motorbike with two shows one rider, so the second appears on coming near | a second rider in the simple shape | 2 h | 2026-12-27 | | |
| C | Country, far trees drawn as a crown without a trunk (Nghệ An, map 4006,2858) | land there, look at 60 to 300 m; the far shape gets a trunk | 1 h | 2026-12-27 | | |
| C | A bare rectangle in the stubble round the player's landing place (An Giang, map 3682,7810) | land there; compare the near ground with the far one | 1 h | 2026-12-27 | | |
| C | Foot of banks: ragged corner at Đà Lạt (-282,-88), a slit at Cao Bằng (426.3,62.5), side openings away from streets, about 440 feet within 0.2 m | ONLY=da-lat,cao-bang node cut_holes.test.mjs, then look | 2 h | 2026-12-27 | | |
| B | A landing in open country builds a town square up to 50 km away first (15 to 20 s of 30): an empty scene at the landing place instead | build, then time three landings against a town's | 1 day | 2026-12-27 | | |
| B | Zoom down in TP.HCM: 2 frames over 100 ms (worst 183) of 713 on a busy machine | three lone runs, close frames | 30 min | 2026-12-27 | | |
| B | two houses stand off the ground: Cao Bằng, map units 4324.035, 595.450 (0.85 m), Sơn La 3147.755, 1360.025 (0.55 m), of 9,330 in 10 places | look at both, name the class | 1 h | 2026-12-27 | | |
| B | 278, the lamp-post check stops with an error inside the check, 2 of 3 runs on 27 Dec | read the error, mend the check | 1 h | 2026-12-27 | | |
| B | Check 271 red: streets step at a square's edge. Hà Nội (1258, -1500): really 0.13 m, 1.2 m past the edge; the check reads 0.26 to 0.39 because it asks while the tile is still being built. The tile's street lies at 11.75 m whatever the ground beside it is lowered to: find what holds it there (apron, neighbour's apron, joint). Hilly towns: Đà Lạt 0.49 m at (414, -1500), 8.8 m once at (-1278, 1500) (a tile not finished?); Cao Bằng 0.33 m at (-557, -1500), with wt/seam-r2 | wt/seam-r2, then the parts of the surface one by one at that place, then 271's step over all ends in every town with true heights | 3 h | 2026-12-27 | | |
| A | Streets on tiles stand on banks up to 16 m high on steep slopes (Cao Bằng, a 16 m wide road at (2060.8, 1791.5) and three more places): a tile lifts a street to the highest ground across its width. Needed perhaps: half dug in, half banked, as on real hillsides | does the measured ground (FABDEM) carry the road along the slope there; close the gaps in the bank's wall and the waves in the road at (1596.8, 2463.5) | release 2, first | 2026-12-27 | | counted on 5,000 of 71,000 street tiles, bridges not taken out: over 3 m on 4.1 % of the metres, over 6 m 1.6 %, over 10 m 0.6 %; class 0 roads 17, 10, 5 %; the worst 55 m |
| C | Memorial of Tuyên Quang left out: its island is missing in our shoreline, the stele stood over the lake | the island into the shoreline, then the stele back | 1 h | 2026-12-27 | | |
| C | tools/street_scale.py draws with an override material too, and may measure as check 294 did (the last mesh drawn, not the highest) once detail/draw.js's ground meshes are in view | read, and set depthWrite before each mesh as 294 does | 30 min | 2026-12-27 | | |
| A | Every town's junctions (GitHub asks five towns) | `node web/js/ext/game/world/junctions.test.mjs` | 20 min | 2026-12-27 | | |
| B | A computer without graphics acceleration: pictures of 8 to 25 s on leaving a town's square (shaders are built in the picture) | `perf_heap.py --desktop` in software graphics | 30 min | 2026-12-27 | | |
| C | Cao Bằng (655, 19): a thin sheet of blue water slants up the river bank; at (256, -428) a boat to borrow lies on the bank's grass, not in the water | look there and along the river's edge in the hill towns, name the class | 1 h | 2026-12-27 | | |
