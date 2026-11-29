# Characters and drivable vehicles (G5a)

Rigged chibi characters with skeletal animation and drivable vehicles for the role-play mode ("Nhập vai"), loaded by
`web/js/ext/game/chars.js` only when asked (`loadChars()`); checked by `node web/js/ext/game/chars.test.mjs`.

## Sources and licences

| what | source | author | licence | date |
|---|---|---|---|---|
| every character, prop, animation clip and vehicle below | made in code by `tools/blender/chars.py` (+ `chars_glb.py`, `vnkit_lib.py`), Blender 5.3.0; the `.blend` copy (meshes with baked AO) is `tools/blender/chars.blend` | the vnciv project | the repository's licence (MIT) | 2026-11-29 |
| GLTFLoader, SkeletonUtils, BufferGeometryUtils (loader code, not assets) | three.js r187 `examples/jsm/`, already in `web/js/vendor/three/addons/` | three.js authors | MIT | — |

**No third-party meshes or motion data** (no CC0 packs, no mocap): the figures follow world.js `avatar()` and the kit's
people (ASSETS.md), the motion is computed (foot paths + two-bone IK), the vehicles are new models in the kit's style.
Original designs only, no brand names, logos or text. A third-party CC0 addition would need its row above (page URL,
author, licence, download date) and its licence text in `../LICENSES/`, like the kit.

## Format

* `people.glb.gz`: gzip of a GLB 2.0 with `KHR_mesh_quantization`. One skeleton (18 bones, `chars.json` "bones";
  identity rest rotations, so a rotation track is the bone's turn relative to its parent in character space), nine
  `SkinnedMesh` figures sharing one skin (rigid skinning: every part follows one bone; capsules and spheres overlap at
  the joints like `avatar()`), positions normalized int16 with the dequantization folded into the inverse bind
  matrices, normals int8, `COLOR_0` uint8 (rgb = palette × baked AO, a = tint / 2: 1 = paint A, 2 = paint B), props as
  plain meshes hung on a bone (`extras.bone`), and every clip (LINEAR, rotations normalized int16, hip translation
  float).
* `vehicles.glb.gz`: per vehicle a root node (`extras.kind = "vehicle"`) with `<id>_body` (paint A), `<id>_glass`
  (cars: drawn see-through by chars.js), wheel pivots `<id>_wheel_*` (origin at the hub, axle = local x, so
  `rotation.x` spins; cars' front pivots take `rotation.y` for steering), bikes' raked fork pivot `<id>_steer`
  (`rotation.y` steers; bars, fork, fender, lamp and the front wheel ride on it), cars' steering-wheel pivot
  `<id>_steering` (`rotation.z` turns it) and seat anchors `<id>_seat` (rider / driver, driver on the left = +x) and
  `<id>_seat2` (bike passenger / front passenger). Every mesh sits in its own leaf node (translation/scale = the
  dequantization), so pivots rotate cleanly.
* `chars.json`: files and bytes, bones, rig sizes, the seat layouts the seated clips were made for (`layouts`), every
  character (scale, default paints, default props, clip aliases), clip (duration, `speed` m/s for gaits, props,
  `ground`), prop and vehicle (wheels with radius / steer flag, anchors, `seats` → clip, size, wheelbase).
* Units: metres; models face +z; character origin on the ground between the feet; vehicle origin on the ground at the
  vehicle's centre. Drivable bikes are ~0.85× real size and cars have tall cabins: the chibi figures (big heads, 0.5 m
  legs, 0.33 m arms) must reach the bars and pedals and fit under the roof.

Rebuild: `blender -b --factory-startup -P tools/blender/chars.py` (~4 s), then `node web/js/ext/game/chars.test.mjs`.

## Feet stay planted (how it is made and checked)

Gaits (`walk`, `run`, `vendor`, `walk_old`) are made in place: each foot follows a path whose stance part slides back at
exactly the clip's `speed` and whose swing is an arc; two-bone IK solves the legs and the hips drop whenever a foot would
be out of reach. Keys land on every stance start/end. So a character moved at `v` with `timeScale = v / (speed ×
scale)` keeps its stance foot fixed. The test samples every character × standing clip 48 times on the real skinned
vertices: no foot below −1.5 cm, at least one foot on the ground in every frame (runs: ≤ 30 % airborne), and a grounded
foot moves back at the clip speed within 4 mm per sample. Seated clips are checked on the vehicles: soles on the
floorboard / pegs / car floor within 2 cm, hands on the grips within 3 cm or on the steering-wheel rim.

## Using it (G5d)

```js
import { loadChars, character, vehicle, mount, dismount, Crowd, gaitClip } from "./chars.js";
await loadChars();                                   // 2 requests, ~240 kB; null when unavailable (keep avatar())
const me = character("woman", { paints: ["#d9667a", "#3b4f74"] });
scene.add(me.object);
// each frame: move the object yourself, then
me.move(speedMetresPerSecond);                       // idle / walk / run + planted-feet timeScale (aliases: elder stoops)
me.update(dt);                                       // AnimationMixer.update
me.play("talk"); me.play("sit"); me.play("farm");     // cross-fades 0.25 s; props (hoe, đòn gánh, stick) follow the clip
const bike = vehicle("scooter", { paint: "#c8d4dc" });
mount(me, bike);                                      // on bike.seats.seat, plays "ride"; seat2 = passenger
bike.update(dt, speed, steer);                        // wheels spin by distance / r; fork or front wheels + steering wheel
dismount(me, scene);                                  // keeps the world position, plays "idle"
```

* AnimationMixer: one per character (`c.mixer`); clips are shared `AnimationClip`s, bound by bone name to each clone
  (`SkeletonUtils.clone`), so many characters cost one mixer each and no clip copies. Use `c.action(name)` for direct
  control (weights, `time`, `timeScale`); `mixer.setTime(t)` poses for stills. Clips loop (`LoopRepeat`).
* Speeds: the clips are made for walk 1.0, run 3.0, vendor 0.7, elder 0.43 m/s (× the character's scale; child 0.72).
  The mode's current `WALK = 6`, `RUN = 14` (mode.js) are far above a chibi's gait: `move()` clamps timeScale to
  0.4–3, so beyond ~3 m/s walking / 9 m/s running the feet slide. Suggest ~1.4 m/s walk and ~3.5–4 m/s run for the
  player, or a run clip timeScale up to 1.3.
* Crowds (`new Crowd(parent, {near: 8, nearR: 30, farR: 150, frames: 8})`): give members positions, yaw, speed (or a
  clip) and call `crowd.update(dt, eye)`. The `near` closest within nearR are skinned characters (pooled per id, gait
  phase kept); the rest within farR are `InstancedMesh`es of baked poses (`bakePose`: CPU-skinned once per character ×
  clip × frame, props merged in, `kitMaterial()` with paintA/paintB per instance), scaled in over the last 10 % of
  farR so nobody pops. Measured in the test page: 160 members → 8 skinned + 143 instanced, 0.07 ms/frame JS after
  warm-up (baking ~35 ms once). On phones use near ≈ 4 and frames ≈ 4 (fewer batches / draw calls).
* Materials: characters and vehicles use one shared `MeshLambertMaterial({vertexColors: true})` (paints baked into a
  per-instance colour copy), glass a translucent Lambert, far crowds the kit's `kitMaterial()`. The WebGPU path
  (gpu.js) should treat them like `avatar()`'s materials.
* Seats: `sit` puts the hips 0.4 m up for the kit's `stool_plastic` (0.30 m): place the character's origin at the
  stool's centre on the ground. Riding / driving are made for these vehicles' anchors only (the kit's traffic vehicles
  have their riders built in). Steering moves the bars / steering wheel but not the hands (keep visible steer small, or
  add hand IK later). A child (0.72) on a bike is a passenger: its feet do not reach the pegs.
* Known limits: rigid skinning (no bending cloth; the áo dài panels are rigid boards on their own bones); the bus body is
  opaque (its driver is not visible from outside); bike passengers' shoes touch the scooter's rear body.

## Contents (mirrors chars.json; total 876 kB)


### Characters

| id | body | role | scale | tris LOD0 / LOD1 | hair | hat | default props | note |
|---|---|---|---|---|---|---|---|---|
| `man` | m1 | adult | 1.0674 | 5025 / 1200 | short (swappable) | — | — | man: T-shirt (paint A), trousers (paint B), shoes |
| `woman` | f1 | adult | 0.9946 | 5554 / 1359 | long (swappable) | — | — | woman: blouse (paint A), trousers (paint B), sandals, long hair |
| `aodai` | f1 | adult | 0.9946 | 6839 / 2005 | long (swappable) | — | — | áo dài (paint A) with front and back panels on their own bones, white trousers, sandals |
| `farmer` | m1 | adult | 1.0674 | 6184 / 1373 | short (swappable) | hat_nonla | — | farmer: áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá |
| `vendor` | f2 | adult | 0.9555 | 6631 / 1360 | bun | hat_nonla | — | street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole |
| `office` | m1 | adult | 1.0674 | 5130 / 1265 | short (swappable) | — | — | office worker: long-sleeved shirt (paint A) tucked in, tie, belt, trousers (paint B), shoes |
| `worker` | m2 | adult | 1.0195 | 7118 / 1605 | short | hat_hard | — | worker: shirt (paint A), hi-vis vest, trousers (paint B), boots, hard hat |
| `elder` | el | elderly | 0.9598 | 6822 / 1400 | bun | — | prop_cane | elderly woman: áo bà ba (paint A), trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old` |
| `child` | ch | child | 0.8106 | 5498 / 1268 | short | — | — | school child: white shirt, navy trousers, red scarf, backpack (paint A) |

### Clips

| clip | s | loop | speed m/s | props | ground |
|---|---|---|---|---|---|
| `idle` | 4.0 | yes | — | — | feet |
| `walk` | 1.0 | yes | 1.4 | — | feet |
| `run` | 0.7 | yes | 3.8 | — | feet |
| `talk` | 3.0 | yes | — | — | feet |
| `sit` | 5.0 | yes | — | — | feet |
| `ride` | 2.0 | yes | — | — | seat |
| `pillion` | 3.0 | yes | — | — | seat |
| `drive` | 3.0 | yes | — | — | seat |
| `passenger` | 3.0 | yes | — | — | seat |
| `farm` | 1.6 | yes | — | prop_hoe | feet |
| `vendor` | 0.75 | yes | 1.2 | prop_ganh | feet |
| `idle_old` | 4.0 | yes | — | — | feet |
| `walk_old` | 1.3 | yes | 0.7 | — | feet |

### Vehicles

| id | kind | size x×y×z m | wheelbase | wheels | seats | tris | note |
|---|---|---|---|---|---|---|---|
| `scooter` | bike | 0.71×1.32×1.71 | 1.168 | 2 | seat, seat2 | 1196 | xe tay ga (scooter), drivable: steering pivot (raked) with the front wheel, floorboard where the ride clip puts the feet; paint A = body |
| `underbone` | bike | 0.71×1.32×1.91 | 1.192 | 2 | seat, seat2 | 1184 | xe số (underbone), drivable: steering pivot with the front wheel, foot pegs where the ride clip puts the feet; paint A = body |
| `sedan` | car | 1.78×1.92×4.39 | 2.752 | 4 | seat, seat2 | 2048 | sedan, drivable: four wheel pivots (front ones steer), steering-wheel pivot, see-through glass node, driver seat on the left; paint A = body |
| `suv` | car | 1.88×2.14×4.69 | 2.944 | 4 | seat, seat2 | 2072 | SUV, drivable (as sedan, taller, roof rails); paint A = body |
| `bus` | bus | 2.54×3.52×10.57 | 6.615 | 4 | seat | 2048 | city bus, drivable: driver seat front left, steering pivot, glass node, doors on the right (-x); paint A = body |

### Hair (swappable, per player body)

| id | body | style | tris |
|---|---|---|---|
| `hair_short_m1` | m1 | short | 325 |
| `hair_long_m1` | m1 | long | 916 |
| `hair_bun_m1` | m1 | bun | 450 |
| `hair_curly_m1` | m1 | curly | 326 |
| `hair_shaved_m1` | m1 | shaved | 309 |
| `hair_short_f1` | f1 | short | 858 |
| `hair_long_f1` | f1 | long | 1112 |
| `hair_bun_f1` | f1 | bun | 651 |
| `hair_curly_f1` | f1 | curly | 573 |
| `hair_shaved_f1` | f1 | shaved | 332 |

### Props

| id | bone | tris | note |
|---|---|---|---|
| `prop_cane` | hand_R | 52 | walking stick held in the right hand; its tip touches the ground when the wrist is 0.875 m up |
| `prop_hoe` | hand_R | 76 | cuốc (hoe): the handle runs along the hand's +z, the blade hangs at its end |
| `prop_ganh` | spine | 984 | đòn gánh: a bamboo pole on the right shoulder with two baskets of fruit |
| `hat_nonla` | head | 608 | nón lá: conical palm-leaf hat with its chin ribbon |
| `hat_helmet` | head | 226 | mũ bảo hiểm: half-shell motorbike helmet with a short visor and chin strap |
| `hat_cap` | head | 154 | cap with a peak |
| `hat_hard` | head | 198 | hard hat (worker): dome with a brim |
