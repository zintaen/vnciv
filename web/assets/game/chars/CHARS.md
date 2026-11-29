# Characters and drivable vehicles (G5a, humans)

Rigged, near-realistic people with skeletal animation and drivable vehicles for the role-play mode ("Nhập vai"),
loaded by `web/js/ext/game/chars.js` only when asked (`loadChars()`); checked by `node web/js/ext/game/chars.test.mjs`.
Lineup for eyes: `web/dev/people.html` (`?clip=walk&t=0.3&yaw=1.2&ids=man,woman&zoom=face&q=clean&lod=1&veh=scooter&seat2=woman`).

## Sources and licences

| what | source | author | licence | date |
|---|---|---|---|---|
| body meshes (base mesh, macro and face targets: race asian, gender, age, weight, muscle, height), the default skeleton's joints and skin weights, low-poly eyes | MakeHuman 1.x `makehuman/data` at commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`, https://github.com/makehumancommunity/makehuman (fetched by `python3 tools/blender/mh.py fetch` into `data/raw/big/makehuman`, not committed) | Data Collection AB, Joel Palmius, Jonas Hauquier | CC0 1.0 (assets released as CC0 in 2020; text in `../LICENSES/makehuman-CC0-1.0.md`) | 2026-11-30 |
| clothes, hair, hats, props, every animation clip, every vehicle | made in code by `tools/blender/chars.py` + `humans.py` (+ `chars_glb.py`, `vnkit_lib.py`), Blender 5.3.0; `.blend` copy `tools/blender/chars.blend` | the vnciv project | the repository's licence (MIT) | 2026-11-30 |
| GLTFLoader, SkeletonUtils, BufferGeometryUtils (loader code, not assets) | three.js r187 `examples/jsm/`, already in `web/js/vendor/three/addons/` | three.js authors | MIT | — |

**No third-party motion data** (no mocap, no Mixamo): the motion is computed (foot paths + two-bone IK). No MakeHuman
code is shipped, run or copied: `tools/blender/mh.py` reads the CC0 data files with numpy and blends the targets with
its own multilinear ("tent") interpolation, written from first principles (see `../LICENSES/README.txt`). Original clothes and props only,
no brand names, logos or text. Ethnic minority costumes are not modelled yet (they need sourced references first).

## How a figure is made (`tools/blender/humans.py`)

1. MakeHuman macro body (race asian 1.0) per body: `m1` man, `f1` woman (the player's two bodies), `m2` older man,
   `f2` older woman, `el` elderly woman, `ch` child (about 10). Heights come out ~1.66 / 1.56 / 1.59 / 1.50 / 1.50 /
   1.28 m (art dimensions, not statistics).
2. MakeHuman's 163-bone weights are folded into our 39 bones (`_map` in humans.py; up to 4 bones per vertex): the
   body's 18, a jaw (talking) and two bones per finger and thumb on each hand (grips).
3. Straightened (arms down, legs vertical, by linear blend skinning about MakeHuman's own joints), scaled to the shared
   hip height and moved onto the shared skeleton (the reference body: gender 0.5, age 0.5), so one skeleton and one set
   of clips drive every figure; the figure's height comes back as its `scale`.
4. Dressed: garments are shells of the body surface (offset along the normal, flared below the knee when loose,
   Laplacian-smoothed so cloth does not follow the anatomy, never closer than 0.6 × the offset), the skin they cover is
   removed; hair is a shell of the scalp (+ a hanging sheet for long hair, a knot for the bun); áo dài panels hang from
   the waist on their own bones (`flap_F`, `flap_B`); khăn rằn and khăn quàng đỏ are small meshes on the spine.
5. Decimated in Blender per piece (collapse; the face and hands kept denser): LOD0 ~6–8.3k triangles (near, skinned),
   LOD1 ~1.1–1.9k (far crowds, baked poses), LOD2 ~200–260 (very far crowds).
6. Look without textures: skin colour varies by MakeHuman's own face regions (cheeks, nose, ears, eye bags, lips, brows)
   plus a faint mottle; eyelashes are MakeHuman's lash strips; cloth carries baked folds (hollows of the shell, creases
   at elbows, knees, waist, ankles); nón lá has 32 leaf ribs and 5 rings; the rain poncho is draped over the shoulders
   and arms and skinned like the part it rests on (the arms carry its sides).

## Format

* `people.glb.gz`: gzip of a GLB 2.0 with `KHR_mesh_quantization`. One skeleton (39 bones, `chars.json` "bones" /
  "bones_rest"; identity rest rotations, so a rotation track is the bone's turn relative to its parent in character
  space). Per character a skinned LOD0 node (`extras.kind = "char"`), LOD1 and LOD2 nodes (`"lod1"`, `"lod2"`, with the default hair);
  swappable hair meshes for the player's bodies (`"hair"`, id `hair_<style>_<body>`). All share one skin: positions
  normalized int16 in one box, the dequantization folded into the inverse bind matrices; normals int8; `COLOR_0` uint8
  (rgb = sRGB colour, a = (tint + 4 × material) / 16: tint 1 = paint A, 2 = paint B, 3 = skin tone, multiplied; material 0 hard,
  1 skin, 2 cloth, 3 hair); `JOINTS_0` uint8 × 4,
  `WEIGHTS_0` normalized uint8 × 4. Props and hats are plain meshes hung on a bone (`extras.bone`; a = tint / 2 as the
  kit). Every clip LINEAR, rotations normalized int16, hip translation float.
* `vehicles.glb.gz`: per vehicle a root node (`extras.kind = "vehicle"`) with `<id>_body` (paint A), `<id>_glass`
  (cars: drawn see-through by chars.js), wheel pivots `<id>_wheel_*` (origin at the hub, axle = local x, so
  `rotation.x` spins; cars' front pivots take `rotation.y` for steering), bikes' raked fork pivot `<id>_steer`
  (`rotation.y` steers), cars' steering-wheel pivot `<id>_steering` (`rotation.z` turns it) and seat anchors `<id>_seat`
  (rider / driver, driver on the left = +x) and `<id>_seat2` (bike pillion / front passenger). Bikes are at real size
  (modelled at 0.85 ×, exported × 1.18).
* `chars.json` (version 2): files and bytes, bones and rest positions, rig sizes (`leg`, `arm`, `ankle`, `hip`,
  `grip`: wrist → centre of the hand, `seat_hip`, `head_top`), `skins` / `hairs` / `hats` (= logic.js LOOK.skin / hair /
  hat), the seat layouts (`layouts`), every character (`body`, `scale`, default `paints`, `skin`, `hair`, `swap_hair`,
  `hat`, `hat_fit` [dy, scale] for this body's head, `props`, clip `alias`, LOD0 / LOD1 triangles), hair meshes, clip
  (duration, `speed` m/s for gaits, props, `ground`, `seat`), prop and vehicle (wheels, anchors, `seats` → clip, size).
* Units: metres; models face +z; character origin on the ground between the feet; vehicle origin on the ground at the
  vehicle's centre.

Rebuild: `python3 tools/blender/mh.py fetch` (once), `blender -b --factory-startup -P tools/blender/chars.py` (~10 s),
then `node web/js/ext/game/chars.test.mjs`.

## Feet stay planted (how it is made and checked)

Gaits (`walk` 1.4 m/s, `run` 3.8 m/s, `vendor` 1.2, `walk_old` 0.7) are made in place: each foot lands on the heel
(toes up, rolling down about the heel), stands flat while its stance part slides back at exactly the clip's `speed`,
then lifts the heel about the tip of the foot before toe-off; the swing is an arc. Two-bone IK solves the legs and the
hips drop whenever a foot would be out of reach. Keys land on every stance start/end (80–100 keys per cycle). So a
character moved at `v` with `timeScale = v / (speed × scale)` keeps its stance foot fixed. The test samples every
character × standing clip 48 times on the real skinned vertices: no foot below −1.5 cm, at least one foot on the ground
in every frame (runs: ≤ 30 % airborne), and the sole's vertices touching the ground (< 4 mm) in two consecutive frames
move back at the clip speed within 4 mm + 10 %. Seated clips are checked on the vehicles: soles on the floorboard /
pegs / car floor within 2 cm, the centre of each hand on the grips within 3 cm or on the steering-wheel rim.

## Using it (G5d)

```js
import { loadChars, character, vehicle, mount, dismount, Crowd, gaitClip, setCharQuality } from "./chars.js";
await loadChars();                                   // 2 requests, ~0.9 MB; null when unavailable (keep avatar())
const me = character("woman", { paints: ["#d9667a", "#3b4f74"], skin: "#dcae84", hair: "bun", hat: "hat_nonla", build: 1 });
scene.add(me.object);
me.move(speedMetresPerSecond);                       // idle / walk / run + planted-feet timeScale (aliases: elder stoops)
me.update(dt);                                       // AnimationMixer.update
me.play("talk"); me.play("sit"); me.play("farm");     // cross-fades 0.25 s; props (hoe, đòn gánh, stick) follow the clip
me.setHair("short"); me.setHat(null);                // the player's bodies (m1, f1): manifest `hairs`; hats: `hats`
setCharQuality("clean");                             // "real" (MeshStandardMaterial) | "clean" (Lambert): weak devices
const bike = vehicle("scooter", { paint: "#c8d4dc" });
mount(me, bike);                                      // on bike.seats.seat, plays "ride"; seat2 = "pillion"
bike.update(dt, speed, steer);
dismount(me, scene);                                  // keeps the world position, plays "idle"
```

* Options: `paints` [A, B], `skin` (hex; the four tones of logic.js LOOK.skin are the manifest's `skins`), `hair`
  (player bodies only; other bodies carry their own hair), `hat` (prop id or null; defaults per character), `build`
  0..2 (slim / medium / broad: the width only, so the stride stays true). live.js `lookChar(code)` maps the whole look
  code; locals get `skinFor(persona)` (one of the four tones by the look seed: no ethnic or regional rule).
* "real" shading is procedural in the shader (no texture files): roughness per material, a fine woven normal ripple on
  cloth, strand streaks on hair, a warm rim on skin; near figures get two alpha-tested strand layers over every hair part
  (hair cards' look; none under a helmet or cap, none in "clean").
* Hands: `Pose.curl(g)` closes the fingers (0 open … 1 fist): grips on handlebars, steering wheel, hoe, stick and pole,
  a cup in `sit`, relaxed 0.22 elsewhere. `talk` moves the jaw.
* Child: `walk_child` (1.45 m/s at reference size), `run_child` (3.6), `play` (two hops in place), aliased for `child`.
* Quality: `loadChars()` starts "clean" when `navigator.deviceMemory ≤ 4`, `hardwareConcurrency ≤ 4` or a mobile UA,
  else "real"; `setCharQuality()` swaps the material of every live character (the look stream's benchmark may call it).
* Sizes: each character is drawn at its `scale` (height). Seated clips (`seat` in the clip) are drawn at the reference
  size (scale 1), because the vehicles' and stool's seats are real; `play()` switches it.
* AnimationMixer: one per character; clips are shared and bound by bone name (`SkeletonUtils.clone`); skinning runs on
  the GPU (three.js skinning, ≤ 4 bones per vertex). Hair meshes bind to the body's skeleton.
* Crowds (`new Crowd(parent, {near: 8, nearR: 30, farR: 150, frames: 8, lod2R: 60, shadows: true})`; live.js: phones
  lod2R 45 and no far shadows): the `near` closest within nearR are LOD0
  skinned characters (pooled per id, gait phase kept); the rest within farR are `InstancedMesh`es of baked LOD1 poses
  (`bakePose`: CPU-skinned once per character × clip × frame, default hair and hat, props merged in) with per-instance
  paint A, paint B and skin tone (LOD2 and 4 frames beyond lod2R), scaled in over the last 10 % of farR so nobody pops. On phones use near ≈ 4, frames ≈ 4.
* Seats: `sit` puts the hip joint `seat_hip` (0.09 m) over the kit's `stool_plastic` (0.30 m): place the character's
  origin at the stool's centre on the ground. Riding / driving are made for these vehicles' anchors only.
* Known limits: no blendshape expressions (smile) and no blinking; rigid feet with heel / tip rockers; clothes are body
  shells with baked folds (no cloth simulation; the áo dài panels swing with the thighs, no secondary motion); no texture
  maps (procedural shading instead), no true hair cards; LOD2 is a decimated mesh, not a billboard impostor; the bus
  body is opaque.

## Contents (mirrors chars.json; total 1374 kB)


### Characters

| id | body | role | scale | tris LOD0 / LOD1 / LOD2 | hair | hat | default props | note |
|---|---|---|---|---|---|---|---|---|
| `man` | m1 | adult | 1.0674 | 6261 / 1126 / 195 | short (swappable) | — | — | man: T-shirt (paint A), trousers (paint B), shoes |
| `woman` | f1 | adult | 0.9946 | 6923 / 1252 / 259 | long (swappable) | — | — | woman: blouse (paint A), trousers (paint B), sandals, long hair |
| `aodai` | f1 | adult | 0.9946 | 8169 / 1891 / 255 | long (swappable) | — | — | áo dài (paint A) with front and back panels on their own bones, white trousers, sandals |
| `farmer` | m1 | adult | 1.0674 | 7526 / 1289 / 231 | short (swappable) | hat_nonla | — | farmer: áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá |
| `vendor` | f2 | adult | 0.9555 | 7954 / 1256 / 243 | bun | hat_nonla | — | street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole |
| `office` | m1 | adult | 1.0674 | 6333 / 1185 / 193 | short (swappable) | — | — | office worker: long-sleeved shirt (paint A) tucked in, tie, belt, trousers (paint B), shoes |
| `worker` | m2 | adult | 1.0195 | 8320 / 1463 / 246 | short | hat_hard | — | worker: shirt (paint A), hi-vis vest, trousers (paint B), boots, hard hat |
| `elder` | el | elderly | 0.9598 | 8143 / 1287 / 250 | bun | — | prop_cane | elderly woman: áo bà ba (paint A), trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old` |
| `farmer_f` | f1 | adult | 0.9946 | 7544 / 1283 / 252 | bun (swappable) | hat_nonla | — | farmer (woman): áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá |
| `office_f` | f1 | adult | 0.9946 | 6210 / 1139 / 227 | long (swappable) | — | — | office worker (woman): long-sleeved blouse (paint A) tucked in, belt, trousers (paint B), shoes |
| `rider` | m2 | adult | 1.0195 | 8338 / 1397 / 255 | short | hat_helmet | — | motorbike rider in a rain poncho (paint A) over shirt and trousers (paint B), helmet |
| `child` | ch | child | 0.8106 | 6736 / 1194 / 195 | short | — | — | school child: white shirt, navy trousers, red scarf, backpack (paint A); own walk, run and `play` (hops) |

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
| `walk_child` | 0.85 | yes | 1.45 | — | feet |
| `run_child` | 0.6 | yes | 3.6 | — | feet |
| `play` | 1.6 | yes | — | — | feet |
| `sell` | 4.0 | yes | — | — | feet |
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
| `hair_long_m1` | m1 | long | 917 |
| `hair_bun_m1` | m1 | bun | 450 |
| `hair_curly_m1` | m1 | curly | 326 |
| `hair_shaved_m1` | m1 | shaved | 309 |
| `hair_short_f1` | f1 | short | 858 |
| `hair_long_f1` | f1 | long | 1113 |
| `hair_bun_f1` | f1 | bun | 651 |
| `hair_curly_f1` | f1 | curly | 573 |
| `hair_shaved_f1` | f1 | shaved | 332 |

### Props

| id | bone | tris | note |
|---|---|---|---|
| `prop_cane` | hand_R | 52 | walking stick held in the right hand; its tip touches the ground when the wrist is 0.875 m up |
| `prop_hoe` | hand_R | 76 | cuốc (hoe): the handle runs along the hand's +z, the blade hangs at its end |
| `prop_ganh` | spine | 984 | đòn gánh: a bamboo pole on the right shoulder with two baskets of fruit |
| `hat_nonla` | head | 992 | nón lá: conical palm-leaf hat with its chin ribbon |
| `hat_helmet` | head | 234 | mũ bảo hiểm: half-shell motorbike helmet with a short visor and chin strap |
| `hat_cap` | head | 154 | cap with a peak |
| `hat_hard` | head | 198 | hard hat (worker): dome with a brim |
