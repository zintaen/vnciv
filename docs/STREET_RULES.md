# Rules for every measured street

The one checklist for a street built from photos: what is recorded for each kind of thing, how it is counted, what
second look it needs, and which fault it prevents. The kinds stand in `pipeline/street/kinds.json`;
`python -m pipeline street check` reads that list, so a kind left out fails. How to run it: [BUILD.md](agents/BUILD.md).

## Gate: everything stands where it really stands
Not a score: while one item is open, nothing is approved. `python -m pipeline street place AREA` lists the items.

1. **Every road and alley** of the area exists, is connected as in reality and lies where it does. None invented, none
   missing. The built scene is compared with OpenStreetMap junction by junction, and OpenStreetMap with a second,
   independent source: Mapillary's camera tracks and reconstructions, Overture, open aerial pictures whose licence
   allows it. Overture's roads come from OpenStreetMap: the same line in both is one source, not two.
2. **Built scene against source:** the axis of a measured street within `axis_m`, other ways within `other_axis_m`,
   plus the error of the source itself, which is stated. Notable buildings: middle of the outline within
   `place_centre_m`, direction within `place_turn_deg`, the right side to the right street, the entrance in the right
   place.
3. **Sources that disagree by more than `sources_differ_m`** are listed for a person to decide. Never averaged silently.
4. **Notable places** of an area stand in a fixed list agreed before building: markets, malls, flats, schools, churches
   and pagodas, hospitals, bridges, squares, stations. All must be present.
   Their place comes from their own outline in OpenStreetMap, never from the shifted outlines of ordinary houses. A second
   witness (`pipeline/notable.py`, whole country) must agree; one that OpenStreetMap took over itself does not count. Without
   an outline or a witness the building is open, and a person decides. Ordinary houses from the outlines of Microsoft and
   Google are known to about `outline_err_m` on the ground and are marked so. The shift table gives
   each square its own doubt; how good that can be, and which witnesses were tried, stands in section 11.
5. **A shift of everything counts too:** photos, OpenStreetMap and scene share one origin and one projection, checked
   over the whole width of the area and at the edges of the scene, not only in the middle.
6. Names repeat: several streets of one quarter may carry the same number. Keys are ids, never names.

## 1. Completeness comes first
A street is not done when everything found is right, but when **nothing is missing that the photos show**.

- Every data file has `complete`: for each kind `{first, second, final, state, note}`.
  - `first`, `second`, for the kinds marked `twice` in `kinds.json`: numbers counted by two readers who saw neither each other's result nor the data file.
  - `final`: the number in the file. If the two differ by more than `recount_n` and more than `recount_share`, `note` says why.
  - `state`: `counted`; `none` (looked at every metre, there is none); `not visible` (`note` says where and why). There
    is no way to say nothing: a kind without a line fails.
- Count from the sheets of `recount.py`: every 8 m of each side in four looks, other days and directions, plus the ends
  all round. Count first, open the data file afterwards, then list **missing, too many, wrong place, wrong content**.
- **Two passes for each street, always.** After the first reading a fresh reader gets the sheets and the list of kinds,
  nothing else, and writes its own list. Then every difference is looked at again in the photo; no number is averaged.
  On đường số 25 this found about 30 small boards the first reader had left out, one wrong shop name and 9 houses with a
  storey too many. So the first reader, too, looks for these before giving the list away:
  - boards that are not over the shop door: on posts, awnings, windows, upper floors, gates, standing on the footpath;
  - storeys: a level counts only if it has a wall and a window or door behind the front. A roof terrace with a railing, a
    pergola, a sheet roof on posts or a water tank is `roof`, whatever its height;
  - where the street meets a larger one: the ground may climb there. Compare the drawn crossing with the painted one in
    photos of two drives before anything else is placed.
- Numbers painted on tree trunks or lamp poles count the row for you: a gap in them is a thing to look for.
- The machine's finds are not a count. It misses thin trees, plates, backs of signs, cabinets and upper boards.

## 2. The kinds

| Kind | Record | How it is counted, second look | Allowed doubt | Fault it prevents |
|---|---|---|---|---|
| `fronts` houses | side, a0, a1, wall line, storeys, height and its source, colour, date | joints on the wall pictures, then the row of house numbers as a check | joint 0.5 m; storeys exact; height 1 m from photos, 2 m from open height data | several houses read as one, a blank stretch where nobody looked |
| `numbers` house numbers | `no` on the front or shop: text exactly as written and where it hangs, or `"not readable"` | address lines of boards, plates, shutters; odd and even sides and rising order as a check | nothing is worked out: a gap stays `not readable` | five number plates on a whole street |
| `boards` shop signs | every line of words, size, place, colours, logo as a drawn shape, `light`, date | each on two photo days; second boards, upper floors, window letters and awnings are boards too | words exact, or left out and the gap named; 0.3 m | boards that say something else, boards missing upstairs |
| `blades` signs across the footpath | as boards, and how far they stand out | looks along the street, both ways | 0.5 m | taken for boards or forgotten |
| `mat`, `age`, `reveal` on every front | material (`mat`), wear (`age`), stains, size of tiles or joints, depth of the window reveals, sill, cornice, slab edges, open galleries; a free side of another look as `flank` | from two photo days, at least one looking along the wall: straight on shows no depth | words from `limits.json`; depths with their `err`; `seen`: photo, inferred or unknown | houses in plain colours, flat as cardboard |
| `make`, `depth`, `raise`, `lit` on every board | how it is built (`make`), thickness, how far the letters stand out, gap to the wall, lamps on it, lit in the evening or not, stains | by day for the build, in the evening for the light | as above; `lit` null when no evening photo shows it | all signs one flat plate |
| `trees` | place of the trunk at the ground, trunk width, species, height, crown, stakes, date | **trunks**, not crowns, against the kerb ticks; saplings and pots apart | 0.4 m; species or `unknown`, never by habit | wrong number of trees, trees of another region |
| `pits` empty pits, stumps | place, size | with the trees | 0.4 m | a tree where one was felled |
| `signs` traffic signs and plates | code, value, plate below, height, carrier, way it faces, **back** | walk the street both ways: a sign seen only from behind is a sign; its road marks belong to it | code exact; 0.3 m | signs missing, value left out, front shown where the back is |
| `lamps` | pole at the ground, height, arms, colour of the light | with the signs that share the pole | 0.4 m | a lamp in the carriageway (the found box holds the arm, not the pole) |
| `furniture` cabinets, bins, bollards, booths, hydrants, cameras | kind, place, size, colour, words | every 10 m of both sides by eye: no finder sees these reliably | 0.5 m | electric cabinets missing beside the road |
| `kerbs` | left and right line every 12 m, height | days without parked bikes count more; look at the picture from above | 0.3 m | the kerb drawn along the row of bikes that hides it |
| `openings` side streets, alleys, yards | from, to, name, what one sees inside | map ways that meet the axis, and gaps in the wall | 1 m | a house built across an alley |
| `ramps`, `paving`, `tactile`, `covers` | place, material, size, colour at neutral light | from above, on two days | 0.3 m | pink footpath, slabs of the wrong size |
| `crossings`, `marks`, `bays` | number and width of bars, length of line and gap, colour | from above; compare with the signs | 0.2 m | marks that contradict the sign beside them |
| `cables`, `ends` | what crosses the street, what closes the view at both ends | looks along the street | 1 m | an empty horizon |
| `parking`, `traffic`, `people` | zones with room, mix, colours, numbers by hour, weekday and weekend, each with its number of photos | counted in the photos of all days, never placed one by one | hours without a photo are named in `gaps` | a frozen street, bikes inside one another |

Special buildings (market, mall, temple, tower) get a model of their own but the same measuring: outline, heights,
storeys, entrances, shape of the roof, signs. What is only seen from the street gets a correct outline at least.

## 3. Every item
1. **Date** last seen and the **photo id** it was seen on: a photo the thing was really found on. If none was kept the
   field stays empty and `check` fails; never fill in a photo that merely stands near.
2. **Newest wins**, thing by thing: "The newest source" below. A shop that closed for good goes out with everything it hung
   up: board, lanterns, parasols, tables, menu.
3. **Class**: `fixed`, `semi` (place, and states by hour) or `moving` (zones only).
4. **Certainty** and error in metres. What is concluded and not seen has `src: "inferred"`; its share is shown.
5. **Storeys** need a second witness: a measured height that gives `storey_m` a storey, or two photos (`photos`). Floors
   behind the wall of the front count; a pergola, a tank or a roof terrace is roof. Otherwise the house is inferred.
6. **Words on boards** count when two readers have them, each without the other's answer (`readers`: 2). One reader:
   `doubt`: true and it counts as doubtful. If two photos of different years disagree, the newer one is right.
7. Things that repeat come from the shared store of parts; what is on them (words, colours, wear) is this street's own.

### The newest source
Holds for every photo and every map. The source closest to today comes first; if it does not show the thing, the next nearest
day, and so on back in time. Only when no source shows it at all may it be concluded (`inferred`). This is asked for **each
thing** (a sign, a front, a kerb, a building), never once for the whole street.

- `date` and `photo` name the newest photo the thing was really seen on. Were its measures taken from an older, better photo,
  that one stands in `sized`: a sharp photo of last year may give the size, the newest one says that it still stands so.
- `newest` is written by the machine: the newest placed photo that should show the thing (in the picture, sharp enough for its
  kind, no house in between). Is it newer than `date`, the thing is a finding until somebody has looked at that photo.
- If the newer photo does not help, `older` says why (hidden, blurred, too far, out of frame, dark, before the change) and up to which day the
  photos were looked at. Then the next older photo is tried, before the old one stays.
- Something `inferred` is refused where a listed photo should show it and nobody has said why it does not.
- A thing without a day that is not marked `inferred` is refused.
- Where a stretch has no photo of the last years, the older ones are fetched too, newest day first.

### Several sources of one street, and a place that changed
One street may be put together from photos of many days and kinds. What decides is asked of each thing by itself:

- **Is it there, and how does it look?** The newest source that shows it.
- **How big is it, where exactly, what colour?** The sharpest source (`sized`), as long as the newest shows the same thing. Is it
  another thing now (new board, new paint), nothing of the old photo holds any more.
- **A changed place has a day.** Widened, cleared, pulled down, built anew: the stretch stands in `changes` with its place (`a0`, `a1`, `side`,
  or only some `kinds`), its `day` and one witness: a large work (`work`, pipeline/street/works.json), the map (`osm`) or a photo (`photo`). Inside it
  **no photo from before that day may hold anything up**, not even a size; outside it older photos stay valid. So eras never mix.
  For a widening the day is the one the clearance began on; the opening is a second change. Is the day not known, take the first day a
  source says or shows it.
- **Changed, and nobody has photographed it yet**: what stood there goes out. Where the map or an authority has the new outline, a plain house of true place and
  size takes its place (`waiting`: since when, which witness; `src: inferred`, no material, no board). Where nobody has an outline the stretch stays
  empty and is marked (`waiting` in `changes`). The game may write "đã đổi, chờ ảnh" on both.
- **What is gone** stands in `gone`: what, where, since when, on which evidence. The old form is not kept beside the new: git has it.
- `looked` says up to which day newer photos and the map were looked at. `python3 -m pipeline street news` lists what came since, `street update`
  brings a street to the newest state. A square of the game built again from the same sources changes nothing here: streets are held against
  sources and their days, never against what was built from them.
- The owner's approval holds as long as only days move on. Is anything visible another, the street goes back to the owner with pictures from before and after.

## 4. True size, 1:1
One metre in reality is one metre in the 2D map, the 2.5D view and 3D. `tools/street_scale.py` measures **the built
scene**, not the data:

| What | Against | Limit |
|---|---|---|
| length of the road between two fixed points | the survey | `along_pct` |
| width of carriageway and footpaths | the survey | `across_m` |
| outline and height of buildings | their source | the stated error of the source |
| the same distance in the 2D map, the 2.5D view and 3D | each other | `views_pct` |
| doors, storeys (the ground floor of a shop is the highest) | known sizes | `door_m`, `storey_m` |
| motorbikes, cars, people | known sizes, the car's own model | `motorbike_m`, `car_pct`, `adult_m` |
| traffic discs, kerbs, steps, lanes | known sizes, or the survey where it says otherwise | `sign_disc_m`, `kerb_height_m`, `step_m`, `lane_m` |

**Built scene against data, every kind:** `tools/street_scale.py --built` looks for each tree, pole, lamp, sign, board and
part at its place in the running game, and for everything that stands in the corridor without being in the data. A kind
with none drawn fails, and so does each single thing without a written reason. `check` wants this report (`built.json`)
made from exactly the data that are handed in.

Where the data themselves are less exact than the limit, the error of the data is stated with the result, not hidden.
Nothing is stretched to look right: if a thing seems too small beside another, one of the two is measured wrong.

## 5. Night
`light` on every board and blade: `box` (whole face), `front` (letters shine), `halo` (light behind letters), `neon`,
`spot` (lamps on it), `none`. `light_src`: `photo` (evening photo, with its id), `web`, or `inferred` from the way it is
built and the trade. Opening hours decide when it is on; what stays on after closing is recorded where a photo shows
it. Only lamps, boards and rooms give light: cloth, blank panels, leaves and awnings do not.

## 5b. Brightness and colour are one over the whole game
Whoever builds a street, on whatever machine, it must look as if it stood in the same light as all others. How, and the
ranges, stand in [STREET_COLOURS.md](STREET_COLOURS.md); in short:
- A colour in the data is as read from its photo. Beside it, in `colours.photos`, stands how far that photo is from neutral
  (`gain`), found from the road before the same wall. Only `street game` puts the two together.
- The balanced colour lies in the fixed range of its material. A street never brings a light, an exposure or a glow of its own.
- Where two streets meet, road and walls may not jump in tone.

`check` says no until all three hold.

## 6. Faults already made once
Each was seen in the game or the data. Look for every one of them before a street is shown.

| Fault | Rule |
|---|---|
| Menus on the panes of a bank | what hangs in a window follows the trade; food only where food is sold |
| The same stencil on every shutter, the same menu on every shop | paint and paper only where a photo shows them; no two alike side by side; most shutters are clean |
| Parked bikes inside one another | `bike_apart_m` from one to the next, square to the row, checked for every half hour |
| Cloth, blank boards and whole crowns glowed at night | section 5: a short list of what may shine |
| Shop boards dark at night | section 5: no board without `light` |
| Pink footpath, blue shade, one street brighter than the next | section 5b: the gain of each photo, one way for all |
| Hair without a body | a figure appears whole or not at all |
| Kerb hidden by bikes and drawn 1 m off | kerb rule in section 2 |
| A side street built over | openings rule in section 2; `check` refuses a front across a mouth |
| Vehicles in pieces; the same crack every 3 m | vehicles only from the checked store; a surface scan may not repeat visibly |
| Festival flags, lanterns and flowers all year; trees of another region | things of a season carry their dates; plants by region and only as seen |
| A shop closed for good still open | rule 2 of section 3 |
| Old photos taken for today | date on every item, share of doubtful ones on the progress map |
| Whole streets half a per cent too long north to south | one formula for degrees to metres, the WGS84 ellipsoid (`pipeline/street/measure/metres.py`); never a sphere. `frame` in every data file names it |
| Generic trees planted between the measured ones | nothing generic inside a measured corridor: what stands there is in the data, or does not stand there |
| A part of a kind the game does not know, or reads from another field, is skipped without a word | the scene is compared with the data **both ways and for every kind** (section 4): in the data and not drawn, drawn and not in the data |
| A sign, lamp or shop drawn from an old photo that a newer one no longer shows | look at the newest photo of the place itself, not only of the thing: a thing that is gone is in no photo |
| Streets that do not meet | a shared junction has one owner; kerbs join within `join_m` |
| The survey "proved" by the outlines it had been laid on, or by its own cameras | a source may not prove what was taken from it. Absolute place: the raw satellite positions of all other sessions against several roads of different directions (`street place --photos`); one vector moves the whole street, nothing is bent. The uncertainty left is written down |
| Microsoft's outlines taken for the houses' place: whole sheets of them stand up to 16 m off | they are moved by the table of `pipeline/outline_shift.py` first (Microsoft and Google, whole country, by squares of 1.1 km and quarters at sheet edges); where it names one source, only that one is used, and the outline's place is marked uncertain. `pipeline/street/measure/sheets.py` is the second witness of the table. Outlines decide nothing about place |
| A lane missing because the map lacks it | OpenStreetMap is not complete. `pipeline/street/measure/gaps.py` lists open strips between houses and tracks where no way is; each is settled by a photo or a person. Found lanes and wrong names go into `pipeline/osm_fixes.json`, which scene, tiles, road graph and 2D map all read; a dead end is noted there |
| Ordinary photos looking along the street gave a kerb 3 m off with full confidence | where nothing was seen, the value comes from the map, carries `src: "inferred"` and counts so on the progress map; a machine value without its share of seen cells is refused |
| A long house sunk into the ground, its signs at chest height | the height grid of the land contains roofs: a measured street takes its slope from its own photos, and every front stands on the ground right before it |
| "Metal panel" for one reader, "letters" for the other | `make` names what makes the sign: `letters` if separate letters stand out by 4 cm or more, `led` or `neon` if lines or dots of light draw them, `lightbox` if the whole box is lit from inside, `film` if printed film is stretched on an unlit frame. What the letters stand on goes into `body`, with the words of `make`. A question to the second reader names the storey |
| One good sign copied to all others: every board raised and lit | no sign has a default. Each one is assessed before it is built: `make`, `body`, `depth`, `raise`, `lit`, `age`, `mount`, with photo and day. Not seen = `inferred`, and then the plainest build usual for such a shop (`plain`), flat and unlit. If more than `alike_share` of the signs of a street have one build, `check` asks for a second look |
| A street claimed that nobody can measure | ordinary photos alone found 0 of 22 house joints, 0 of 9 trees and 4 of 35 parking bays on a known street. Below `round_share` a stretch has the state `map`: map only, inferred, never finished; `street list` and `claim` say so |
| Lattices, wall colours and a board gone, another there twice, after two readings were put together | one reading is the base, the other's things are added; then list what each had and the result has not. Boards of two days within 0.5 m with the same words are one |
| Storeys too many or a house 2 m too low | read heights from two photos with a line for each metre (`street look ... fronts`), one from 16 m or further; a wall behind a balcony is read on its own plane, not on the front line |
| A standing board reduced to its first word | every line of it, with its colour and its share of the height (`lines`) |
| A junction 4 m out because the map draws it so; a way built where the map has it although the photos say otherwise | the measured line, its junctions and its width go into `lines` of `pipeline/osm_fixes.json`: scene, tiles and maps read them from there. Never correct one builder alone |
| An arm of a lane nobody drove into, filled with invented fronts | what can be seen from the junction is recorded as far as it can be read (about 15 m for small boards); beyond that `not visible`, with what hides it |
| A street upside down or metres off (ordinary photos only) | look at the pictures in `check/` before reading anything from them |

## 7. What never goes in
No photo or cut of one, no faces, no number plates of vehicles, no private phone numbers or people's names, neither in
the game nor in the repository. Shop names, traffic signs and house numbers are as in reality.

Sources: Mapillary, KartaView, OpenStreetMap, Overture, Open Buildings, open pictures (Wikimedia Commons) with their
licence. Public pages of shops and other pages: facts only (name, number, hours, that a board is lit), with address and
day of reading; no picture, logo file or text copied. Google Maps, Street View and Google Earth may be looked at,
measured, compared and built from, and come first where they are newer (the owner, 30 December 2026): source `google_look`, with
the picture's date; on conflict the newer date wins, a measurement on the spot and official texts stand above it. None of
Google's pictures, cuts or 3D meshes goes in, and nothing from it goes back to OpenStreetMap. Its terms restrict making data
from its services: each contributor decides for themselves; Mapillary and own photographs remain welcome. What only Google shows
gets no second reader: `check` and the street's level list it openly, and nobody counts it as confirmed. A picture search only finds pages; open the page itself. No logins;
stop at 401, 403, 429 or a captcha.

## 8. Order of work
1. Machine steps. 2. Two blind counts. 3. Compare. 4. Correct in `eye.json`. 5. Night. 6. Shops against their own pages.
7. Built scene against data, true size, `street place`. 8. `street check`. 9. Proof pictures beside the outlines. 10. The owner's look: only the
owner says approved.

## 9. Limits
They stand in `pipeline/street/limits.json`, where `check`, `place` and `tools/street_scale.py` read them. This table and
the doubts in section 2 are copies: a test fails if they differ.

| Key | What | Limit |
|---|---|---|
| `road_m` | width of a carriageway that is believed | 2.5 to 60 m |
| `kerb_step_m` | jump of a kerb without a side street | 2.5 m |
| `overlap_m` | fronts over each other or over a mouth | 0.5 m |
| `twice_m` | the same thing in two streets | 1.0 m |
| `join_m` | kerbs where two areas meet | 0.5 m |
| `second_min_n` | second reading counts from this many questions | 3 |
| `second` | the second reader must agree at least so often | bays 0.87, lamps 0.81, joints 0.73, covers 0.69, trees 0.69, names 0.49, storeys 0.48, sign codes 0.44: what two readers reached on two streets (152 questions), less the play of chance |
| `entry` | right answers in the entry test | 0.76 |
| `axis_m` | axis of a measured street | 0.5 m |
| `other_axis_m` | axis of any other way | 1 m |
| `sources_differ_m` | two sources differ: a person decides | 2 m |
| `place_centre_m` | notable building, middle of its outline | 1 m |
| `outline_err_m` | ordinary houses from Microsoft or Google: doubt of their place | 2 m |
| `place_turn_deg` | notable building, direction | 1 degree |
| `along_pct` | length along a street | 1 % |
| `across_m` | widths across a street | 0.2 m |
| `views_pct` | 2D, 2.5D and 3D against each other | 1 % |
| `door_m` | height of a door | 2.0 to 2.4 m |
| `storey_m` | height of a storey | 2.8 to 5 m |
| `motorbike_m` | length of a motorbike | 1.8 to 2.1 m |
| `car_pct` | length of a car against its model | 3 % |
| `adult_m` | height of an adult | 1.5 to 1.8 m |
| `sign_disc_m` | round traffic sign | 0.65 to 0.75 m |
| `kerb_height_m` | height of a kerb | 0.1 to 0.2 m |
| `step_m` | height of a step | 0.12 to 0.2 m |
| `lane_m` | width of a lane | 2.75 to 3.75 m |
| `round_share` | least share of a stretch with 360-degree photos before it may be measured | 0.5 |
| `alike_share` | one build for more than this share of a street's signs is looked at again | 0.7 |
| `look_px_m` | a photo can show a thing from so many pixels a metre | boards 80, signs 40, furniture 40, ground 40, trees 30, lamps 20, fronts 15, other 30 |
| `alike_n` | asked from this many signs | 8 |
| `recount_n` | two counts may differ by | 1 |
| `recount_share` | or by this share | 0.1 |
| `bike_apart_m` | parked motorbikes | 0.65 m |

## 10. One set of rules on every machine
This page, `kinds.json` and `limits.json` have one version, a short hash of the three (`street rules` prints it). `claim`
and `measure` first fetch the newest from main and stop if the copy here is older. Every data file keeps in `rules` the
version it was checked with; `check` refuses an older one and names what changed since. After a change of the rules the
streets done before stand as "check again" on the progress map until they were.

### Changes
- 2026-12-30, Google Maps, Street View and Earth may be looked at (part 7). No new demand on a street: files checked by the version before stand
  (`NO_NEW_DEMAND` in rules.py names such versions).
- 2026-12-26, a place that changed: `looked`, `changes`, `gone`, `waiting` ("Several sources of one street, and a place that changed"). The reason: the
  photos of one street come from several years, and in 2026 streets of Ho Chi Minh City were widened, cleared and dug up for the metro.
- 2026-12-25, one light for the whole game: colours are balanced photo by photo, in fixed ranges for each material, and compared
  where streets meet (section 5b, field `colours`). Before, they were the photos' own pixels, dark or yellow as the camera had them.
- 2026-12-25, after two streets of one quarter: what goes lost when two readings are joined, heights with a ruler, standing boards,
  measured lines for the map, arms seen only from their mouth (section 6). The next builder finds what is known in `pipeline/street/notes.json`.
- 2026-12-25, witnesses searched: what was tried for 1 m and what it gave stands in section 11; ordinary houses carry the
  doubt of their own square.
- 2026-12-25, the newest source: the photo or map closest to today comes first, for each thing; an older one only with the
  reason written, `inferred` only where no source shows it. `check` refuses the rest (fields `newest`, `older`, `sized`).
- 2026-12-24, only the machine has seen it: every sign, lamp, cover and piece of furniture that no reader has looked at is
  laid before one (`street judge`), who keeps, corrects or takes it out. The reason, measured on two streets: of 74 covers
  the finder reported, 26 were real; the others were mostly the rider's own helmet and mirrors, car grilles, tree pits and
  ribbed paving, and the finder's own certainty did not tell them apart.
- 2026-12-24, stands in the carriageway: beside a round corner a thing is compared with the measured kerb (`kerb_line`) where
  the file has one, no longer with the straight, averaged one (`kerbs`). Two cases on Tôn Thất Thiệp showed why: the lamp
  and the sign at 153 m were refused, and both stand about 1 m behind the kerb the photos show.
- 2026-12-24, source photo: the id of a KartaView photo (`karta-` and its number) is accepted beside Mapillary's.

## 11. How good the outlines can be
The shift table (`pipeline/outline_shift.py`) gives each square its own doubt.
It never falls below 1.2 m: that is what OpenStreetMap's own houses and its own roads
disagree by (median of 280 squares; 2.7 m in a tenth of them), so no shift of outlines gets a house nearer to its road.

### Searched already: no open source proves 1 m
On 2026-12-25 open pictures from above were searched for an independent witness of 1 m in Vietnam: OpenAerialMap, Maxar Open
Data, Umbra and Capella radar. None proves it. Do not search again unless a new source appears. The one useful picture is a drone
picture of a block in Hà Nội (51 Trần Hưng Đạo, CC BY 4.0; it names no control points). 44 corners, read twice, each outline
against the drone (east, north; about 0.2 m sure, single corners spread by about 1 m):

- OpenStreetMap +0.4 m, -0.1 m
- Google -0.6 m, -0.6 m
- Microsoft +2.0 m, +1.1 m

A radar picture agrees with the drone to 1.0 m on the one axis it can see. So OpenStreetMap as a whole lies right within a
metre there, and single houses miss by 1 to 2 m. A notable building stays "vị trí chưa kiểm chứng" until it is measured
from street photos.

## Words for materials and signs
The same list as in `limits.json`; a test compares the two. `body` is what the letters stand on: `wall` = the house itself,
no plate. New or worn is a weak word: two readers agree less on it than on materials, so `unsure` names it where they differ.
`mount` is how a sign hangs; `plain` are the builds allowed for a sign that nobody has seen closely.

- `mat`: render, concrete, tile, granite, brick, washed, corrugated, shutter, alu, wood, glass, canvas, plastic
- `age`: new, worn, peeling
- `make`: lightbox, letters, alu, film, neon, led, painted, canvas
- `body`: lightbox, alu, film, painted, canvas, wood, wall
- `mount`: wall, frame, across, canopy, roof, window, post
- `plain`: film, painted, alu
- `stains`: streaks, rust, fade, peel, dirt
- `older`: hidden, blurred, too far, out of frame, dark, before the change
- `seen`: photo, inferred, unknown
