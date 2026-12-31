# Street standards: our numbers against the published ones

Checked 28 December 2026. "Seen" says whether a player notices. "Effort": S one number, M one module, L several modules that must agree.
**Mended** rows are changed in the code together with this table. Paths without a folder are in `web/js/ext/game/world/`.
These are design rules for new works: a street measured in reality keeps its measured size, whatever this table says.

## Sources

| Key | Text | Read at |
|---|---|---|
| Q41 | QCVN 41:2024/BGTVT, signs and markings, in force | articles: [republished text](https://hethongphapluat.com/quy-chuan-ky-thuat-quoc-gia-qcvn-41-2024-bgtvt-ve-bao-hieu-duong-bo/dieu-12) (`dieu-N`); appendix G markings 7.1–7.8 and 9.2: read again in the [gazette's own file](https://congbao.chinhphu.vn/van-ban/thong-tu-so-51-2024-tt-bgtvt-43387.htm), nos. 1363 + 1364 of 19/12/2024, pages 14–27, figures G.47–G.56 and G.72; the rest of appendix G by our transcription (`web/data/signs/markings.json`) |
| T12681 | TCVN 12681:2019, road safety barriers, in force when read | tables 7 and 8: [text](https://www.atld.vn/law/3298/content) |
| Q41d | QCVN 41:2026/BXD, **draft only**, used as a cross-check | [government file](https://datafiles.chinhphu.vn/cpp/files/duthaovbpl/2026/Thang9/xd-du-thao-qcvn-41_2026_bxd_260820.pdf) |
| T13592 | TCVN 13592:2022, urban streets | [republished text](https://www.atld.vn/law/3304/content) |
| T4054 | TCVN 4054:2005, roads | [republished text](https://www.atld.vn/law/2981/content) |
| Q07 | QCVN 07:2023/BXD, infrastructure (07-2 drains, 07-4 roads); its amendment by Circular 42/2025 not read | [republished text](https://caselaw.vn/van-ban-phap-luat/462977-quy-chuan-ky-thuat-quoc-gia-qcvn-07-2023-bxd-ve-he-thong-cong-trinh-ha-tang-ky-thuat-phan-1-10-nam-2023) |
| C20 | Circular 20/2005/TT-BXD, street trees, consolidated 2026; in force until 1 July 2027 | [government file](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/9/82-vbhn-bxd.signed.pdf), appendix 1 |
| Q14 | QCVN 14:2026/BXD, parks and trees, in force from 1 July 2027 | [circular](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/91-bxd.signed.pdf), [text](https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/91-bxd-kem.pdf), table 1 |
| E19 | 11 TCN-19-2006, overhead lines; whether later rules replace its heights is not confirmed | [republished text](https://caselaw.vn/van-ban-phap-luat/255349-tieu-chuan-nganh-11tcn-19-2006-ve-quy-pham-trang-bi-dien-phan-ii-he-thong-duong-dan-dien) |
| T13608 | TCVN 13608:2023, street lighting | [republished text](https://caselaw.vn/van-ban-phap-luat/462363), appendix A |
| Q33 | QCVN 33:2019/BTTTT, telecom cables outdoors | [republished text](https://caselaw.vn/van-ban-phap-luat/327298), table 8 |

"Republished" means a law site's copy, not the gazette itself.

## Signs

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Size on an ordinary road out of town: prohibition, warning, mandatory | was × 1.8 (round sign 1.26 m), `web/data/signs/qcvn41.json` `zmm` M and R, `tools/signs41/table.py:36` | × 1.25 (0.875 m): Q41 12.2 table 2; Q41d appendix M prints 70, 87.5, 126, 140 mm for town, ordinary, dual, expressway | 44 % too large. **Mended** | yes | S |
| Size in a town; on an expressway | × 1; × 2 | × 1; × 2: Q41 table 2 | none | – | – |
| Dual road out of town | trunk roads × 2; other dual roads × 1.25, `spots.js:32` | × 1.8 | the type "dual out of town" is missing | a little | M |
| Narrow roads (class 5 and lower) | × 1.25 | 1.25, 1.00 or 0.75 by conditions: Q41 12.4 | none | – | – |
| Lower edge | 2.0 m in a town, 1.8 m outside, S.507 1.35 m, `sign_plate.js:10` | 2.0; 1.8; 1.2–1.5 m above the **road**: Q41 18.2 | measured from the pavement, so about 0.13 m high | no | S |
| Several signs on one post outside towns | 1.8 m | 1.7 m: Q41 18.3 | 0.1 m | no | S |
| Plate edge to carriageway | 0.5–1.6 m, `spots.js:40` | 0.5–1.7 m: Q41 16.3 | none | – | – |
| Side, order, at most 3, gap 5 cm, post at least 8 cm | the same, `spots.js`, `sign_plate.js:9` | Q41 16.2, 18.3, 20.1 | none | – | – |
| Traffic light's distance from the carriageway | 0.9 m, `heads.js:18` | 0.5–2 m: Q41 9 | none; the lens height (1.7–5.8 m) was not measured in our model | – | – |
| Guide posts | on roads of classes 0–3 but expressways, with a soft shoulder: outer side of bends up to 250 m of radius, banks of 2 m and more, along water; 3, 5 or 10 m apart, six at least, 0.5 m off the asphalt, `guide_posts.js` | the same cases and spacing: Q41 54, 55 | **Mended**. The 250 m are ours (Q41 names no limit); narrowed roadbeds, level crossings, flooded stretches and expressways are left out; all posts are 70 cm high | yes | – |
| Kilometre posts, H posts | drawn only in the sign table | each 1 000 m, each 100 m: Q41 63, 64, 67 | left out on purpose: our road data has no chainage, and a wrong number would be false | yes | needs a source of chainage |

## Markings

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Crossing's width along the street | was 3.2 m everywhere; now 5 m on classes 0–1, 4 m on 2–3, 3 m on others, `core/space.js` `crossHalf`, read by paint, walkers, stop lines, kerbs and medians | at least 3 m: Q41 G 7.3; over 6 m on city-level roads (4 m where constrained), over 4 m on district-level roads (3 m): Q07 07-4 2.2.3.4.3 | **Mended** with the bracket values (little room), rounded up to whole metres because the text says "more than"; new wide avenues would have 7 m | yes | L |
| Stripe and gap | 40 cm and 60 cm, `../geom.js:1226` | 40 or 45 cm (wide one on faster roads), gap 60 cm: appendix G 7.3 | 5 cm on classes 0–1 | no | S |
| Stop line's width | was 20 cm everywhere; now 30 cm on classes 0–1 (60 and 80 km/h), 20 cm on others, `../geom.js` `stopLineW` | 20, 30 or 40 cm, more with traffic and speed: appendix G 7.1 | **Mended**; which speed takes which width is ours | a little | – |
| Stop line to crossing | 1.5 m | 1.5–3 m | none | – | – |
| Diamonds before a crossing (7.6) | two in each lane before crossings between two junctions, `../geom.js` `markings`: 30 and 40 m before the stripes, 50 and 70 m where the street is made for 60 km/h or more; none where they find no room | the first 30–50 m ahead, the second 10–20 m farther, each 2.5 × 1 m: appendix G 7.6, figure G.55 | **Mended** | yes | – |
| Bus stop zigzag (9.2) | 12 m along the kerb at the bus stops the map has, on streets of 7 m and more, clear of junctions and 10 m of crossings; street tiles only: the scenes' own squares have no bus stops | line 10 cm, 2 m high, no length given: appendix G 9.2, figure G.72; 10 m from crossings: T13592 20.3.4 | **Mended**; the length is ours. That nobody else parks within 15 m of it is not kept by the game | yes | – |
| Give-way line (7.2), stop line with R.122 (7.1) | at the junction's mouth where the sign W.208 or R.122 stands, unless a crossing there has its own stop line, `../geom.js` `giveWays` | used together with W.208: appendix G 7.2, figure G.49; at the line of the crossing street's kerb | **Mended** where the map or photos have the sign. The traffic still halts by its own line, up to some metres off | yes | – |
| Railway mark (7.7) | at level crossings without a barrier, on roads of 5 m and more, where 31 m before it are straight and free of junctions, `crossings.js` `railMarks` | only where nobody guards the crossing; 15 m from the stop line, which is 40 cm wide and 3 m before the rail: appendix G 7.7, figure G.56 | **Mended**; our stop line lies where our traffic halts, at least 4 m before the rail where there is room | yes | – |
| Warning line (3.4) | in the table, not drawn nationwide | appendix G 3.4 | missing | a little | S |
| Centre and lane lines, edge line, arrows 3, 6, 9 m | by speed class, `core/markings.js:18`, `../geom.js:1314` | appendix G 1.1, 2.1, 3.1, 9.3 | none found; the speeds given to each class are ours | – | – |

## Carriageway, kerb and pavement

Road widths outside towns and road levels are another piece of work; the numbers stand here for it.

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Kerb's corner radius | was 2.7–4.2 m; now 9.5 m where two main streets meet, 5.3 m on classes 2–3, 3 m between homes, less where a house stands at the corner, `core/streetplan.js` `round` | at least 15 m main, 12 m collector, 8 m local; rebuilt 5 m; housing 3 m: T13592 13.7.4 | **Mended** as far as a metre of pavement stays at the corner; the full radius needs land that built-up streets do not have | yes | L |
| Crossfall | flat; no crossfall found in the code | 1.5–2.5 %: T13592 table 12; pavement 1–3 %: Q07 07-4 2.2.3.3.8 | a 12 m street lacks about 0.12 m of crown. What it needs stands below | yes, in rain and low light | L |
| Pavement, each side | 3.5 m on classes 0–1, 2.25 m on 2–4, `core/space.js:219` | main 6, 5 or 4 m; collector 4.5, 4 or 3; local 3, 2.5 or 2 (1 m rebuilt): T13592 table 15 | narrow on main streets; room between houses decides | yes | L |
| Lane | 3.25 m, at least 2.3 m, painted and driven alike, `core/space.js` `LANE_W`, `LANE_MIN` | 3.0–3.75 m, at least 2.75 m: T13592 table 10 | 0.45 m at the least: with 2.75 m, 4,320 real streets of 4.6 to 5.5 m became one strip where cars wait for each other | no | M |
| Kerb height | 13–14 cm, `core/space.js:215` | at least 12.5 cm: T13592 9.7.4 | none | – | – |
| Median kerb | 0.30 m, `medians.js:6` | at least 0.30 m: T13592 9.7.5 | none | – | – |
| Median width | from 0.6 m | at least 1–3 m by street: T13592 table 14 | narrow ones exist in reality; not changed | no | – |
| Lane, carriageway, shoulder outside towns | another agent | classes I–VI in the plain: lane 3.75, 3.75, 3.5, 3.5, 2.75, 3.5 m; carriageway 2 × 11.25, 2 × 7.5, 7, 7, 5.5, 3.5 m; shoulder 3.5, 3, 2.5, 1, 1, 1.5 m: T4054 table 6. Mountain III–VI: carriageway 6, 5.5, 3.5, 3.5 m: table 7 | not compared here | yes | – |
| Greatest slope | another agent (levelRoads) | towns 4–9 % for 100–20 km/h: T13592 table 21; outside I–VI 3, 4, 5, 6, 7, 9 % plain, III–VI 7, 8, 10, 11 % mountain: T4054 table 15 | not compared here | yes | – |

### What a crossfall of 2 % needs

Today a street has one height across: every module asks the same height for the carriageway and adds a fixed step for kerb, pavement and paint. A crown therefore has to come from one place that all of them read:

1. One function beside `levelRoads` in `core/space.js`: the fall at a point, 2 % of its distance from the crown, taken from the row (two ways: the middle; one way or beside a median: the inner edge), fading to nothing over the last metres before a junction, a level crossing and a bridge's end.
2. The carriageway's mesh: `ribbons` and `planMesh` in `../geom.js` have two points across; they need a third at the crown, about half as many triangles again on the carriageway, and `topOf` follows by itself.
3. What stands or lies on it: `surfaceOf` and `planLift` (feet, wheels, dropped things), kerbs and dropped kerbs (`core/kerbs.js`: the kerb's visible height stays, so kerb and pavement come down with the edge, or the crown rises), medians, covers and inlets (`iron.js`), all paint (stripes across the street have to bend at the crown), the physics engine's ground, aprons to the houses.
4. Pavements: 2 % towards the kerb, after the street, by the same function.
5. Checks: `junctions`, `street_edges`, `surface_edges`, `kerbs`, `mouths` with the crown on; rain running to the inlets is what a player would notice first.

Best done after the hairpins and road levels, since both change the same height function. Until then paint and wheels agree because both are flat.

## Drains

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Inlets along the kerb | was up to 45 m apart, `iron.js:80` | at most 30 m on streets under 30 m wide or steeper than 3 %: T13592 16.5.3 | **Mended** (a place where another street opens is still left out) | yes | S |
| Inlets at low points and junctions | yes | T13592 16.5.2 | none | – | – |
| Grating 10–30 mm under the gutter | level with it | T13592 16.5.5 | 1–3 cm | no | M |
| Manhole spacing | 30, 40, 60 m by class, `iron.js:14` | the code cites TCVN 7957:2023; not read again | **unproven** | – | – |

## Lamps, poles and wires

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Lamp's height and sides | 7.3 m; was on one side for every width, now one side up to 7.3 m of carriageway, staggered up to 11 m, facing pairs beyond, `place.js` `lampSides` | one side while the carriageway is no wider than the lamp is high, facing pairs over 1.5 times its height: T13608 A.1.1 | **Mended**. The text prints the same limit for staggered lamps as for one side; we read it as up to 1.5 times. Lamps on medians (1.5–6 m wide) and closer lamps on bends (under 1 000 m radius) are not done | yes | – |
| Lamp's spacing | was 38 m, 5.2 times the height; now 25 m, 23 m staggered | at most 3.5 times the height, 3.2 staggered (lamps of 0–75°): T13608 table A.1 | **Mended** | yes | – |
| Wires over streets | power about 7.95 m at the lowest, telecom about 5.7 m, `../systems/lamps.js:34` | up to 1 kV 6 m where people live: E19 II.4.34; up to 110 kV 7 m: E19 II.5.107; telecom across alleys without lorries 4 m, along streets 3.5 m: Q33 table 8 | none; the telecom height over streets with lorries was not read in a full text | – | – |
| Pole's distance from the road | 1.6 m to its middle, `place.js:14` | foundation at least 1.5 m, less in special cases, for lines over 1 kV: E19 II.5.109 | about 0.1 m | no | – |
| Pole's spacing | 32 m | by calculation, no number given: Q33 2.1 | none | – | – |

## Trees

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Between trees | was 16 m everywhere; now 14 m for the tall kinds, 12 m for the middle ones on classes 2–3; small streets keep 16 m, `place.js` `treeRule`, `web/data/catalog/infer.json` | up to 10 m tall 4–8 m; 10–15 m tall 8–12 m; taller 12–15 m: C20, Q14 table 1 | **Mended** where the map has no tree of its own. The upper half of each range is taken: old rows have gaps. On small streets 16 m is wider than the rule, since few of them are planted all along | yes | – |
| To the kerb | 1.6 m to the trunk's middle, `place.js:14` | at least 0.6, 0.8, 1.0 m: C20, Q14 | within the rule, but deep in a 2.25 m pavement | a little | M |
| Kind by pavement | tall kinds (sao, dầu, sấu) only on pavements of 3 m and more, bàng, bằng lăng, phượng and me (11–12 m tall) on narrower ones | small trees from 3 m of pavement, middle and tall from 5 m; narrower: none new, old ones may stay: C20, Q14 | **Mended** in part: our pavements are 3.5 m at most, so by the rule for new trees no street would have a tall one; ours stand for old trees | yes | – |
| From a street corner | 5 m along the street to the next carriageway across | at least 5 m: Q14 2.3.3.2 d; 5–8 m: C20 | **Mended** | a little | – |
| Clear stem over the road | 4.75 m on classes 0 to 3, 4.5 m on local streets, `core/space.js` `CLEAR_MAIN`, `CLEAR`; trees of measured streets as they were measured | clearance 4.75 m, 4.5 m on local streets: T13592 9.10.2 | **Mended** | no | S |

## Bridges, ramps, bus stops, railways

| Rule | Ours | Standard | Difference | Seen | Effort |
|---|---|---|---|---|---|
| Bridge's handrail | was 0.95 m, footbridge 1.05 m, `bridges.js:18` | at least 1 070 mm: Q07 07-4 2.9.10. TCVN 11823-13:2017 not read | **Mended**: 1.07 m | yes | S |
| Bridge's railing toward traffic | 1.07 m, 0.30 m thick, `bridges.js:18` | least height by the test level of TCVN 11823-13:2017: 0.685 m (TL-1 to TL-3), 0.81 m (TL-4), 1.07 m (TL-5): TCVN 12681:2019, table 8. Concrete rail, table 7: 0.81, 0.90 or 1.00 m high | higher than most asks; 1.07 m is right beside a walkway and for TL-5 | no, a bridge seen in photos keeps its own | - |
| Concrete rail's shape | upright box to 0.77 m, a rail above, `bridges.js:1032` | F shape with a sloping foot, table 7: 0.81 m high is 0.464 m wide at the foot, 0.90 m 0.483 m, 1.00 m 0.503 m. The table's letters are explained only in its figure 17, not read: the foot widths are our reading | ours has no sloping foot | yes, where no photo shows it | S |
| Walkway on a bridge | 1.2 m each side, `bridges.js:23` | at least 0.3 m above the carriageway: Q07 07-4 2.9.10 | our step height was not measured | yes | M |
| Clearance under a bridge | not checked for roads | 4.75 m, 4.5 m local, 5 m expressway, 2.5 m walkers: Q07 07-4 2.9.6 | not compared | yes | L |
| Ramps at crossings | about 1:12, `core/kerbs.js:7` | the code cites 1:12 of QCVN 10:2024/BXD; not read again | **unproven** | – | – |
| Bus stops | only those mapped | at least 300 m apart, not facing each other without a median: Q07 07-4 2.8.2.2 | mapped places are real, so kept | no | – |
| Level crossings | barrier 4 m from the outer rail, `crossings.js:7` | the code cites Circular 34/2025/TT-BXD articles 27–28; not read again | **unproven** | – | – |

## Not readable in an official or full text

QCVN 26:2025/BCT (electrical equipment, wire heights), TCVN 7957:2023 (manholes), TCVN 11823-13:2017 (bridge railings: heights taken from TCVN 12681:2019, table 8, which quotes it; the gaps between bars not confirmed),
TCVN 5847:2016 (concrete poles). Rows that need them are marked unproven.
