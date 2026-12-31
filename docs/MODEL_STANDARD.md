# The model standard

One way to make every person, vehicle, plant, street thing and house of the game, whoever makes it. A model is made in
eight steps, and `python -m pipeline.model_standard` says which of them a model file meets. It reads the file; nobody
ticks a step.

A photo shown on the page has number plates and faces covered (`swift tools/cover_photos.swift`); one that was not gone
through is not shown.

Shape and picture come first in the maker's eye, but a model that is only a shape cannot open, bend or break. So the
inside is made before the skin.

## The eight steps

| # | Step (on the page) | Person | Vehicle | Plant | Street thing | House |
|---|---|---|---|---|---|---|
| 1 | Reference (Ảnh và số đo) | photos of real people, front, side, back; height, shoulder, hip, limb lengths | photos of this very model **and generation** from 4 sides; maker's length, width, height, wheelbase | photos of the species as it grows in Vietnam: whole tree, trunk, leaf; height, crown, trunk width | photos from 2 sides; width, height, depth | photos of the front; outline, height, storeys |
| 2 | Structure (Bộ khung) | the one skeleton of the game, same bone names, no second one | body, wheels, steering; stand (two wheels) or doors (four); seats | trunk and crown apart; each big bough its own part, pivot where it leaves the trunk | every part that moves or comes off by itself; pivot on the hinge | walls and roof apart; doors, gates, shutters on their hinges |
| 3 | Shape (Hình dáng) | true proportions, stands on 0 | true size, wheels touch 0 | trunk leaves the ground at 0, no pot, no plate | true size, stands on 0 | true outline and height |
| 4 | Soft tissue and cloth (Cơ và vải) | helper bones at shoulder, elbow, hip, knee; corrective shapes for the bends; bones for hanging cloth | not needed | not needed (wind: `_WIND` on the leaves) | not needed | not needed |
| 5 | Materials (Chất liệu) | skin, hair, cloth: colour, relief, roughness | paint, rubber, metal, glass apart | bark and leaf | what it is made of | walls, roof, wood, metal |
| 6 | Weight and breaking (Cân nặng, va chạm, vỡ) | weight; collision comes with the skeleton; a person never breaks | weight, collision shapes, pieces | weight, trunk and boughs as collision, pieces (boughs, trunk lengths) | weight, collision shapes, pieces | collision only: a blow makes a hole in a plain block's wall (physics/breach.js) without anything from the model; a house does not fall yet |
| 7 | Distance (Nhìn từ xa) | 2 simpler copies | 2 simpler copies | 2, the last one cheap enough for a forest | 2, none if it is tiny | 2 |
| 8 | Look round and check (Soi quanh, kiểm máy) | all sides, and walking, sitting, arms up | all sides, everything opened once | all sides, day and evening | all sides, struck once | all sides, day and night |

Animals follow the person's column with a skeleton of their kind and without step 4. Boats, trains and aircraft follow the
vehicle's. Effects (smoke, light) need steps 3, 5 and 8. Heritage never breaks: step 6 asks for its collision shapes and
**refuses** pieces.

Rules for all:
- **One definition.** The model file and its entry in `kit.json`, `vehicles/manifest.json` or `chars.json` feed the 2D map,
  the 2.5D view and 3D. No second model of the same thing, no second list.
- **Plants are recipes**: a species is a set of shapes and numbers (height, crown, trunk), and each copy gets its own. White
  paint on a trunk is colour on the bark, never a body round it.
- **Clothes are pieces of their own** over a base body in plain underwear; a child is always dressed.
- Step 4 is worked out when the model is made. The browser moves bones and blends shapes; it simulates no muscle.
- What the photos do not show is not invented: leave it plain and say so in `note`.

## What models are made with
A record, not a gate: `data/model-makers.json` (`python -m pipeline.model_standard --makers` prints it, the page shows it under "Kho").

| Source | Licence | Link | Note |
|---|---|---|---|
| Our own recipes in Blender and code | MIT | [LICENSE](../LICENSE) | |
| MakeHuman's base bodies | CC0 | https://github.com/makehumancommunity/makehuman | |
| Poly Haven, ambientCG, Quaternius, Kenney | CC0 | https://polyhaven.com/license, https://ambientcg.com, https://quaternius.com, https://kenney.nl | the link is the source page of the file itself |
| TripoSG | MIT | https://github.com/VAST-AI-Research/TripoSG/blob/main/LICENSE | `use_flash_decoder` off, give it a cut-out picture |
| Step1X-3D | Apache-2.0 | https://github.com/stepfun-ai/Step1X-3D/blob/main/LICENSE | |
| TripoSR | MIT | https://github.com/VAST-AI-Research/TripoSR/blob/main/LICENSE | |
| TRELLIS.2 | MIT | https://github.com/microsoft/TRELLIS.2 | its renderer (nvdiffrast), background remover (RMBG) and picture encoder (Meta) have terms of their own |
| Hunyuan3D, PaintPBR | Tencent Hunyuan Community | https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1/blob/main/LICENSE | does not cover the EU, the UK and South Korea, nor what it makes there |

Every new model says so itself: `made` in its top node's `extras`, or in its entry: `{"by": id in the list, "licence": …, "link": …}`. Step 1 is not met
without it. Models older than this rule stand under `before` in the list, by who made them; that part only gets shorter.

## How deep a motorbike or a car goes
As deep as people use it or a crash shows it, no deeper. Nobody takes a machine apart in the game.

| | Motorbike | Car |
|---|---|---|
| **Moves** (a node with a pivot, `joint`) | wheels, steering, side stand, centre stand (`centre_stand`), seat (`seat_lid`), fuel cap (`fuel_cap`) | wheels, steering wheel, doors, `bonnet`, `trunk`, `fuel_flap` |
| **Comes off** (pieces, at most 24) | outer panels, lamps, mirrors, plate holder, mudguard, wheels, seat | doors with their glass, bonnet, boot, bumpers with the plates, wings, lamps, mirrors, windscreens, wheels |
| **One closed block** | engine, frame and all under the panels: plain, seen only when a panel is off | engine, floor, seats, dashboard |

What a model really has not is named in its top node: `without: ["centre_stand"]`.
- **Every lamp and the horn is a part by its own name**, at its true place: a node (`part`, its origin where it is fastened) with the bowl and the bulb in it and the glass as a second mesh
  (`<part>_glass`, `lens`: clear, red or amber). A motorbike or motor tricycle: `headlamp`, `tail_lamp`, `signal_fl`, `signal_fr`, `signal_rl`, `signal_rr`, `horn`; a car, bus or lorry:
  `lamp_fl`, `lamp_fr`, `lamp_rl`, `lamp_rr`, the same four signals and `horn`; besides what that vehicle has: `position_lamp`, `plate_lamp`, `reverse`, `fog`, `brake_top`, `meter`. A bicycle: `bell`, `reflector_r`.
  Its line in the manifest says what each does: `lights: [{part, does: [low, high, tail, brake, plate, signal, reverse, fog, position, meter], at, lens, always}]` (`at` +x left, y up, +z front, the middle of its glass;
  `always`: it burns whenever the engine runs). Mirrors, grips and levers are parts too, left and right apart, on the part that is steered (`mirror_L`, `grip_L`, `lever_R`). The checker asks this of models by our own recipe
  (step 5); an older model keeps its two or four corners until it is built anew. Where the horn sits is looked up for each vehicle: behind the front cover on most motorbikes, at the radiator on most cars.
- **Dents are not pieces.** Where it was struck, the panel's corners are pushed in by the force of the blow, on the near copy only. For that no edge of a
  painted panel is longer than 0.2 m (`dent` in the file says what it was made to; the recipe halves longer edges, `even`).
- **Burns are not a second model**: soot and scorched paint are a number per corner, made when something burns. Nothing of it is in the file.
- **Fittings** are empty points (`fit`): where a rack, box, phone holder, crash bar or roof rack goes, with its direction (y up, z to the front unless turned)
  and its room (`size`: width, height, length).
- **Paint zones**: each corner says what it belongs to (the third number of `_RM`, 0 to 255: 1 body, 2 second colour, 3 rims, 4 seat; `zones` in the top node
  names them). It takes a byte that was padding before.
- **Stickers** lie in boxes (`decal`: `size` width, height, depth; z points off the panel). The box is a projector, so the sticker is not bent by how a
  picture is wrapped and no second set of picture places is stored. The recipe refuses a place that bends by more than 35 degrees; `bend` says how much it does.
- **Far copies carry none of this.**

### What every vehicle shares, and what belongs to one

| Step | For every vehicle (leave it) | Of the body type (`scooter`, `car` in `bodies.py`) | Of one vehicle (its numbers in `VEHICLES`) |
|---|---|---|---|
| Forms | `sculpt.py`: solids from outlines, grid, creases, gaps, materials | how the outlines are put together: a hull, a step-through floor, a cabin hollowed out of the body | side and front outlines, widths, crown, creases |
| Front and rear | lamps, bars, pockets and glass are cut along clean lines | a bowl behind each lamp, bars across the opening, a plain oval where the badge sits (no maker's sign) | outline of each lamp and opening, how many bars, where |
| Wheels | tyre, rim and spokes, turned round the axle | how many, single or paired | radius, width, spokes, from the tyre size |
| Parts | cutting, pivots, hidden faces off, even edges for dents, shading, four levels, pieces, weight check, manifest line (`vehicle_build.py`) | which doors, lids and stands there are | where they hinge, how far they open, triangles for each |
| Damage | the table `hurt.json` | its rows `moto` and `car` | `hang`, `burn`, `bend` or `crumple`; `hurt` only for a part unlike its class |
| Paint, stickers, fittings | zones by material; the check that a place is flat | | `decals`, `fit` |
| In the game | one mesh a moving part while nobody opens or hits it (`world/veh_whole.js`), one mesh for a parked copy | | |

A hatchback, an SUV and a pickup use `car` with another window line, lid and `lower` outline; that is meant so, not yet tried. An underbone needs its own function, from
`scooter` without the floor.

## Damage by degrees
A thing is dented first, then hangs loose, then comes off; it smokes or burns only after hard blows. How much each part stands is **one table**,
[web/data/game/hurt.json](../web/data/game/hurt.json), and anybody can fill it in: one line a part, three speeds in metres a second.

| Column | Means | Example: a car's bonnet |
|---|---|---|
| `dent` | from this speed it is pushed in, cracked or bent | 4 (14 km/h) |
| `loose` | from this speed it hangs, swings open or shakes | 8 (29 km/h) |
| `off` | from this speed it falls away; `null`: never | 16 (58 km/h) |
| `dead` | a lamp stays dark, a horn is silent (without it: from `loose` on); with `then: hoarse` a horn croaks from `dent` on | none; its headlamp 4 (14 km/h) |
| `on` | what it is fixed to | `block` |
| `then` | what the driver feels: `pull`, `shake`, `stuck`, `slow`, `opens` | `opens` |

The speeds are first guesses above those the game used before (`drive/dents.js` `LIMITS`). A part's name in the pieces' file finds its line; `door` stands
for all doors. A model writes `hurt` on a piece only where it differs. What a model needs for it:

| What happens | What the model has |
|---|---|
| bonnet, boot and doors spring open | the same pivot as when opened by hand |
| a bumper or panel hangs by one end | `hang` on its piece: the end that holds |
| flat tyre, bent rim | `r`, `rim`, `w` on the wheel; both are functions of place on the one shared wheel (`world/wheel_shape.js`), not models |
| fork or frame bent (two wheels) | empty nodes `bend`: `head` (steering head), `swing` (rear arm), and how far at `most`, radians |
| nose and tail crushed, cabin stiff (car) | `crumple`: [front z, rear z]; soft before the first and behind the second |
| smoke, fire | empty nodes `burn`: `engine`, `tank` |
| dents | the panels' short edges, near copy only |

### Everything else in the game
The same file has a row for every class (`classes`). `python3 -m pipeline.model_standard --damage` prints them all, `--damage house` one; a model's own
report ends with its row. Materials are named as in `web/data/game/physics.json` (`materials`: solid, soft, granular, liquid and gas; `core/rules/material.js` reads how each gives way).

| Class | How it gives way | What decides | What it must carry | Used |
|---|---|---|---|---|
| people, animals | sway, stagger, fall and get up, thrown | change of their own speed | skeleton, `height`, `kg` | now |
| vehicles | dented, loose, off, fire | own speed of the blow | see above | now |
| trees | sway, lean, lose a bough, break | force | trunk and crown apart, `d`, `kg`, pieces `bough`, `trunk` | now |
| posts | bent, leaning, broken off | force | `d`, `wall`, `material` | now |
| street things, shutters | pushed, dented or cracked, broken | own speed of the thing | `kg`, `collide`, pieces | now |
| houses | render scratched, cracked, a hole, a storey gives way, down | energy | `storeys`, `kept`, for each wall the fields below | later |
| walls | scratched, cracked, a hole as large as the blow, falls | energy | the fields below | later |
| road | scratched, cracked, a crater | energy | `material`, `thickness` | later |
| paving | a slab lifts, breaks | energy | `material`, `slab`, `thickness` | later |
| ground | print or rut, churned up, a crater | energy | `material` | later |
| water | rings, splash, wave, calm again | energy | `material`, `depth` where measured | later |

A tree's or a post's strength is a force, so it has no speeds in the table: it follows from how thick it is and what it is made of.

"Later" means: nothing in the game reads it yet, but who measures a street or models a house writes these fields **when they are seen or measured**, so that
nobody goes through the data twice. What is not known stays marked as unknown (`null`): nothing is
invented to fill a field. The game may take the table's own value then, but data never carry it as if measured.

| Field | Value |
|---|---|
| `material` | what the wall is **built** of, a name of `physics.json`. Not `mat`: that is what one sees on it (render, tile) |
| `thickness` | m, without the render |
| `d`, `wall` | m: a trunk's or post's diameter (a trunk's at 1.3 m); how thick a hollow post's steel is |
| `slab` | [width, length] of one paving slab, m |
| `depth` | of the water, m |
| `kept` | on a house: `true` = heritage, temple, building of the state: nothing breaks, the blow bounces off |
| `bears` | `true`: the storey above rests on it |
| `cut` | how it comes apart: `brick`, `slab`, `sheet`, `shards`, `planks` |


## What keeps it light in a browser
- A model is **drawn as one mesh** until a part of it moves. Parts are named nodes in the file; the loader joins them, and
  only the copy that is opened, ridden or struck is taken apart.
- A skeleton is for what bends (people, animals). A door or a wheel is a node with a pivot, not a bone.
- Pieces lie in a **file of their own**, loaded when somebody comes near enough to strike it. The whole model stands until it
  is struck; then the pieces take its place at once, with the same outline and colours.
- Far copies carry no parts, no pieces and no skeleton finer than what can be seen.
- At most 12 pieces for a street thing, 24 for a vehicle or a tree. Small bits are dust, not pieces.

## How big, and what the samples taught
Measured with `tools/model_cost.py` (file, triangles by distance, memory, draw calls, frame time, for 1, 30 and 200 copies).
The first two lines come from finished samples; the others are aims until their first sample replaces them.

| Class | Model file | In memory | Triangles: model | up close | near | far | Pieces |
|---|---|---|---|---|---|---|---|
| Motorbike (sample: `honda_vision` by recipe, on trial) | 450 kB | 1 MB | 37,000 | 15,000 to 6 m, 8 at most | 3,400 to 16 m | 1,000 | 480 kB |
| Street tree (sample: `tree_dau`, three shapes) | 40 kB a shape | 0.3 MB a shape | 1,700 | the model to ~50 m | 1,000 to 220 m | 500, then two cards | not made yet |
| Car (sample: `car_toyota_vios` by recipe, not published: its front and its far copies are not good enough yet) | 860 kB | 2 MB | 68,000 | 17,000, 2 at most | 6,000 | 1,800 | 890 kB |
| Person (aim) | 600 kB | 3 MB | 25,000 | the model, a few at a time | 5,000 | 1,000 | never |
| Street thing (aim) | 100 kB | 0.3 MB | 6,000 | the model | 2,000 | 400 | 100 kB |

A street in Vietnam has hundreds of parked motorbikes, so the **far** copy decides the cost: with 200 in one street the ones
past 16 m draw half of all triangles. Spend there last.

- **Paint lies in the vertices, not in a picture.** Colour, roughness, metal and lamp per vertex took the motorbike from 68 MB to
  0.7 MB of memory. It needs clean borders: draw each material as an outline and cut the mesh along it (`vehicle_build.py` `carve`);
  colouring whole triangles gives torn edges. A picture is for what is truly drawn: leaves, bark, letters.
- **Far copies are reduced with the borders held**: each material border counts as a wall when edges are drawn together (`coarse`).
  Plain decimation first and colouring afterwards tears the paint.
- **Throw away the inside first** (`outer`): a generated or scanned shape has walls nobody sees. Left in, they eat the far copy's triangles and the outline
  goes.
- **Light comes from the fine shape**: a far copy's corners take their direction from the full shape, so big flat triangles look round.
- **One file, many colours.** Painted parts are marked in the vertex; each copy takes one of the maker's own colours
  (`measured/parked.js` `COLOURS`, the manifest's `colors`), the one nearest what the street's photos show at that rate.
- **One species, no two trees alike.** The recipe makes three shapes once, a grown, an old and a young tree (`vnkit_c_foliage.py` `F_street`, `F_bang`,
  `F_coconut`, `F_areca`, `F_pine`, `F_tram`, `F_dipterocarp`); height, girth, lean, bend, crown and leaf colour of each copy come from where it stands
  (`world/treeform.js`), and the trunk one bumps into, the number plate and the white paint use the same numbers (`world/tree_numbers.js` `KIT_TRUNK`:
  every new shape needs its line). All shapes of a species sit in one pack, so a street that has the first has them all.
  `treeform.test.mjs` checks the numbers, regress 286 the trees that truly stand in Hà Nội and TP.HCM.
- **A street tree has a street's foot**: half a metre up its stem is at most 1.25 times what it is at 1.3 m (`tools/tree_feet.py`).
  A forest giant's buttresses under white paint look like a plant pot.
- **Shapes cost draw calls, not triangles.** Past 150 m one mesh draws all shapes of a species (`assets.js` `farShapes`: the first shape at each
  copy's own height and width), and the lighter level casts the shadow for the near one (`systems/flora.js`).
- **Wood keeps its own colour**: a copy's tint is for its leaves (`shader_contracts.test.mjs`).

### Where a street tree's figures come from
Known: the species' range of height, trunk and crown and its bark (Food and Agriculture Organization 1995-2000, *Trees commonly cultivated in Southeast Asia*;
Orwa and others 2009, Agroforestree; the Greening, Landscape and Tree Management Section of Hong Kong for sấu), and what the project measured in Tôn Thất Thiệp:
33 me trees (4.7-15.5 m high, middle 10.9 m) and one dầu (29.5 m).
**Assumed**, taken inside those ranges and not measured in a street yet: the sizes of phượng, bằng lăng, sấu, bàng, sao, dừa, cau, tràm, thông and cẩm liên;
that bằng lăng's bark comes off in flakes rests on excerpts only. The palms', tràm's, thông's and cẩm liên's ranges are those the recipe's notes have
always given, without a named source. Replace a figure when a street gives a measured one. Which species stands along which street is the game's
own rule (`detail/tiles.js` `STREET_TREES`): of 30,713 single trees on the map 28 name their species.

## Where the facts lie
In the model file (glTF), so that they travel with it and no list can drift from it. Names already in use stay as they are.

| Where | Key | Value |
|---|---|---|
| top node, `extras` | `ref` | `[{"photo": address or licence id, "date": "2025-08-21"}]`; a look at Google Maps, Street View or Earth is given by its page address and date, never by an address of the picture file. A vehicle's photo also has `gen`, the generation it shows, e.g. `"2023"` |
| | `made` | `{"by": "recipe", "licence": "MIT", "link": "LICENSE"}`: one of `data/model-makers.json`, see above |
| | `gen` | vehicle: the generation this model is; a photo of another one is a missing reference, not a met one |
| | `measured` | `{"size": [width, height, length] in m, "src": where from}`; `0` for a side nobody measured; a vehicle's without its mirrors (parts `mirror…`), as makers give it |
| | `kg` | weight of the whole thing |
| | `zones`, `dent`, `without` | motorbike, car: paint zones, longest panel edge it was made to, what this model has not |
| | `pieces` | name of the pieces' file under `web/assets/game/`, e.g. `pieces/moto_wave.glb.gz` |
| | `heritage` | `true`: never breaks |
| | `hangs` | `true`: does not stand on the ground (a sign on a wall, a bird, a hull under water) |
| node with a mesh | `part` | what it is: `body`, `trunk`, `crown`, `walls`, `roof`, `door_fl` |
| pivot node | `joint` | `wheel`, `steer`, `steering`, `door`, `trunk`, `kickstand`, `crank`, `bough`, `hinge`; the axis and how far as today (`openAxis`, `openAngle`) |
| empty node | `anchor` | `seat`, `grip_l`, `foot_l` |
| empty node | `fit`, `size` | motorbike, car: an accessory's place and room, m |
| empty node | `decal`, `size`, `bend` | motorbike, car: a sticker's place: width, height, depth, m; how far the panel bends there, degrees |
| empty node | `collide` | `box` \| `ball` \| `rod` \| `hull` with `half`, `r`, `points` as `physics/engine.js` takes them |
| empty node | `burn`, `bend` | see "Damage by degrees" |
| skeleton | bone names | the game's own (`chars.json` `bones`); helper bones `hlp_…`, cloth bones `flap_…` or `cloth_…` |
| mesh of a person | `targetNames` | corrective shapes `fix_…`, e.g. `fix_elbow_L_90` |
| each piece (pieces' file) | `piece`, `kg`, `part` | number, weight, name; the weights add up to the whole within 10 % |
| | `hang`, `hurt` | the end it hangs from, m; its own limits where they differ from the table |

Distance levels stay where they are: `lod.json` for kit models, `chars.json` for people, `parked/` for vehicles.

## States
What a model must be able to do besides standing there: a dog stands, walks, sits, lies and sleeps; a car opens its doors. The table is `web/data/game/model-states.json`: every
state once, and for each of 37 kinds which ones it must have and which would be good. Nobody ticks a state: the check reads it from the file (a motion by its name, a
part, a pivot, a mark to hold on to).

    python -m pipeline.model_states --kind dog      # what a model of this kind needs
    python -m pipeline.model_states KEY             # what one model has

- **A new model and one built anew has every state its kind must have.** A missing one counts in the step it belongs to: motions, pivots, exchangeable parts and marks in 2,
  lamps and surfaces in 5, pieces in 6, far copies in 7. There is no ninth step.
- What older models lacked on 29 December 2026 stands in `data/model-states-before.json`. The page shows it grey; the list only gets shorter (`--before`). What an older model
  has it may not lose.
- The real thing has no such state (a bus without a boot, a tricycle without lamps)? The top node says so: `without: ["boot"]`, and `note` says why.
- **A state is never a second model**: no "cat lying down", no "motorbike with flowers". Make the cat; make the load as a part of its own.
- One skeleton for each kind of body. Its motions lie once in a shared file, so a new animal with the right bones has them all.
- **Four legs** (`plans.four`): 37 bones, motions in `web/assets/game/animals/four.glb.gz` (idle, walk, trot, run, sit, lie, sleep, rise, struck, limp, sniff, scratch, bark,
  pant, pee, pee_squat, poo, scrape).
  In the model every bone stands unturned at its joint, the animal looks to +z on y = 0, the mouth is built open by 22 degrees and the lids are open; the top node says `plan: "four"`
  and `kg`. A dog of the yellow dog's height and leg lengths plays the file as it is. **Another build (a cat, a buffalo) does not**: its paws would slide or hang. It keeps the
  bones and gets a motion file of its own (its top node says `moves: "NAME"`, the file is `animals/NAME.glb.gz`) from the same recipe, `tools/blender/animals/`: its joints, gaits and poses go into a file like `dog_numbers.py`, `four.py` works out the
  motions, `rig.py` writes the files (`herd.py` when the skin is a scan coloured by corner: cattle, goats, pigs, `herd_numbers.py`), and `measure.py MODEL.glb four.glb --in` says how deep it goes into the ground, how far a standing paw slides and what goes through what.
- **Each species does its own things and goes its own way.** `never` of a kind names what the real animal does not do, and why (a cow does not sit, a goat does not lift a leg): a model
  that brings such a motion has another species' file and fails step 2. `gaits.py` holds one table per species (share of the step on the ground, order of the feet, length and time of a stride,
  how head, back and hips move) with the study each number comes from; what nobody measured says so. A gait is never one species' motion stretched over another.
- What an animal leaves behind dries and is gone in 100 s; never on people, vehicles, heritage, flags or graves.
- No state says of a kind of person that they break the law, are ill or believe something. What is sacred has no state of damage.

## The check
    python -m pipeline.model_standard                  # every model: how many meet each step
    python -m pipeline.model_standard veh=moto_wave    # one model: each step, and what is missing
    python -m pipeline.model_standard --class plant    # one class

A key is the model's address on the page: `veh=…`, `char=…` or the catalog id. The page (HQ, part Tài nguyên: `python3 -m pipeline start`) shows the same eight steps as a bar. Its library shows
pictures made from the models themselves: `tools/model_pictures.py` makes them all, and opening a model makes its own.

What a machine cannot see is left to the eye, and the check says so rather than guess: whether a photo shows the thing it is
said to show (it checks that one is named, that a vehicle's says the model's generation, and that the size agrees with the measure), whether the parts are cut in the right
place, whether it looks real. Step 8 therefore needs steps 1 to 7 **and** somebody who turned this very file all round on
the page. When the file changes, step 8 opens again.

## Whose yes counts
`data/entity-review.json` holds the looks. Only the owner's mark is `ok`. Somebody else's "good" is saved as `recheck` with
`by: builder`: it puts the model on the owner's list and nothing more.

The page runs on everybody's own computer, so it cannot prove who sits there. It takes for the owner's computer the one that
holds the project's upload keys (`~/.config/vnciv/r2.env`), and the server, not the page, turns every other "good" into
`recheck`. That stops mistakes, not cheats: a file can be edited by hand. What protects the final yes is GitHub: a pull
request from outside that adds an `ok` to that file is refused by whoever merges, and only the owner merges.
