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
no brand names, logos or text. Ethnic minority dress is modelled only from the published descriptions listed under
"Ethnic dress references" below (plain everyday / market-day dress, no props, nothing the sources do not describe).

## How a figure is made (`tools/blender/humans.py`)

1. MakeHuman macro body (race asian 1.0) per body: `m1` man, `f1` woman (the player's two bodies), `m2` older man,
   `f2` older woman, `el` elderly woman, `ch` child (about 10). Heights come out ~1.66 / 1.56 / 1.59 / 1.50 / 1.50 /
   1.28 m (art dimensions, not statistics).
2. MakeHuman's 163-bone weights are folded into our 41 bones (`_map` in humans.py; up to 4 bones per vertex): the
   body's 18, a jaw (talking), two bones per finger and thumb on each hand (grips) and the áo dài panels' lower halves
   (`flap_F2`, `flap_B2`: chars.js swings them with a damped spring).
3. Straightened (arms down, legs vertical, by linear blend skinning about MakeHuman's own joints), scaled to the shared
   hip height and moved onto the shared skeleton (the reference body: gender 0.5, age 0.5), so one skeleton and one set
   of clips drive every figure; the figure's height comes back as its `scale`.
4. Dressed: garments are shells of the body surface (offset along the normal, flared below the knee when loose,
   Laplacian-smoothed so cloth does not follow the anatomy, never closer than 0.6 × the offset), the skin they cover is
   removed; hair is a shell of the scalp (+ a hanging sheet for long hair, a knot for the bun); áo dài panels hang from
   the waist on their own bones (`flap_F`, `flap_B`); khăn rằn and khăn quàng đỏ are small meshes on the spine.
5. Decimated in Blender per piece (collapse; the face and hands kept denser): LOD0 ~6–8.3k triangles (near, skinned),
   LOD1 ~1.1–1.9k (far crowds, baked poses), LOD2 ~200–260 (very far crowds).
6. Look (plus the textures below): skin colour varies by MakeHuman's own face regions (cheeks, nose, ears, eye bags, lips, brows)
   plus a faint mottle; eyelashes are MakeHuman's lash strips; cloth carries baked folds (hollows of the shell, creases
   at elbows, knees, waist, ankles); nón lá has 32 leaf ribs and 5 rings; the rain poncho is draped over the shoulders
   and arms and skinned like the part it rests on (the arms carry its sides).

## Format

* `people-*.glb.gz`: the people, built whole by chars.py and split by `tools/chars_split.py` into parts of <= 200 kB gz that
  stream as needed: `people-base` (skeleton, every clip, props and hats, the LOD2 figures), `people-lod1` (the LOD1
  figures), `people-<id>` (one character's LOD0, fetched on approach or for the player) and `people-hair-<body>` (that
  body's hair meshes and cards, with any LOD0 of the body); each part carries its own copy of the skeleton. Each is gzip
  of a GLB 2.0 with `KHR_mesh_quantization`. One skeleton (41 bones, `chars.json` "bones" /
  "bones_rest"; identity rest rotations, so a rotation track is the bone's turn relative to its parent in character
  space). Per character a skinned LOD0 node (`extras.kind = "char"`), LOD1 and LOD2 nodes (`"lod1"`, `"lod2"`, with the default hair);
  swappable hair meshes for the player's bodies (`"hair"`, id `hair_<style>_<body>`). All share one skin: positions
  normalized int16 in one box, the dequantization folded into the inverse bind matrices; normals int8; `COLOR_0` uint8
  (rgb = sRGB colour, a = (tint + 4 × material) / 16: tint 1 = paint A, 2 = paint B, 3 = skin tone, multiplied; material 0 hard,
  1 skin, 2 cloth, 3 hair); `JOINTS_0` uint8 × 4,
  `WEIGHTS_0` normalized uint8 × 4, `TEXCOORD_0` normalized uint16 (LOD0: MakeHuman's body UV layout for skin and
  garments, cylindrical for added parts), `_FAB` uint8 (fabric tile), LOD0 morph targets `blink`, `smile`, `talk`
  (MakeHuman's asian expression units, sparse, names in extras.targetNames); hair cards (`"cards"`, id
  `cards_<style>_<body>`). Props and hats are plain meshes hung on a bone (`extras.bone`; a = tint / 2 as the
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
  `hat`, `hat_fit` [dy, scale] for this body's head, `props`, clip `alias`, LOD0 / LOD1 triangles, `life`: where the
  living layers place it, the schema of vnkit_d.py's LIFE: regions, where, months, hours, weather, group, share, and for ethnic
  dress `people` + `source`), hair meshes, clip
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
await loadChars();                                   // base + lod1 + vehicles, ~0.35 MB; null when unavailable (keep avatar())
await loadChar("woman");                             // its LOD0 + its body's hair (~0.16 MB); character() is null until then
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
* Textures (`tex/`, `tools/blender/chars_tex.py`, procedural, own work: no photographs or scans): skin detail in the
  MakeHuman UV layout (albedo multiplier + roughness, normal: pores, blotches, freckles, brow hairs, lip lines; the
  four skin tones stay in the vertex colours), a fabric atlas (cotton, silk, denim, khaki, hi-vis mesh, plastic, palm
  weave, leather; albedo + roughness, normal), a hair strand atlas. WebP in two tiers, listed in `tex/lod.json`: "m"
  (real: skin 512², fabric tiles 256², ~260 kB) and "s" (clean / phones: half, ~85 kB, albedo only). No KTX2 yet (no
  encoder installed here: neither `toktx` nor `basisu`; documented and skipped until one is added); the look stream's
  tiers can map onto s / m. Loaded in the background
  after `loadChars()`; the people draw with vertex colours until they arrive.
* "real" shading: roughness per material, a fine woven normal ripple on
  cloth, strand streaks on hair, a warm rim on skin; near figures get hair cards (alpha-tested strips with UVs on the strand atlas, a
  highlight along the strand; none under a helmet or cap, none in "clean").
* Face detail: even skin (only pore-scale texture), a soft lash line where the lids meet the eye, brows as arches over
  each eye (`humans.Dresser.brow_band`, from the fitted eye positions), rosy lips with a soft edge, glossy eyes; a warm
  subsurface-like lift on skin in "real". The neckline hugs the skin (the offset tapers over the last rings).
* Face tier "f" (real quality only; the player, the character dialog and locals within `Crowd` `faceR` 6 m;
  `c.face(true)`): `faces.glb.gz` (a denser head per body, ~2.9k triangles, with lid-thickness strips, the same
  morphs, head UVs: cylindrical round the head, aligned on the eyes) and `tex/face_f.webp` + `facen_f.webp` (1024² /
  512²: fine pores, warmth, brow hairs along the arch, lip texture and edge, lash line; roughness lower on the T-zone and
  lips). It is quantized in the people's box and bound to the character's skeleton; LOD0's head skin (`_FAB` 8) is
  discarded by a "hide" material variant and the face mesh draws over the overlap band (polygon offset). Loaded on the
  first `face(true)`; phones and clean quality never load it. About 240 + 170 kB.
* Edges and age: garment edge loops are kept out of decimation and the neckline's edge follows a smoothed line round
  the neck; the child's scarf is a smooth tube round the collar; elders' skin is a little darker and less rosy and, in
  the face tier, carries fine forehead lines, crow's feet and lines under the eyes (normal only).
* Face: blinks every 2–6 s, smiles a little while talking or selling, lips move with `talk`; `c.expression(name, v)`
  holds one.
* Very far crowds: billboard impostors (`Impostors`: 8 directions × 4 walk frames + standing, rendered per character
  into a colour atlas and a paint mask in idle time, ≤ ~4 ms per slot via requestIdleCallback, LOD2 meshes until a
  character's cells are ready; recoloured per member) when `Crowd` gets a WebGL `renderer`; LOD2
  meshes otherwise (WebGPU, node).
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
* Known limits: rigid feet with heel / tip rockers; clothes are body shells with baked folds (no cloth simulation;
  the áo dài's lower panels have a spring only); long hair is a dark sheet under two layers of cards; impostors carry
  the character's default hat and hair; no KTX2 textures yet; the bus body is opaque.

## Ethnic dress references

Everyday / market-day dress of some of Vietnam's ethnic minority peoples, as the sources describe it (news, museum-style
and culture pages; none is a full ethnography, so only the garments named there are modelled, in plain colours, never
festival or wedding sets unless the source gives only those). Used by the role-play characters here (`hmong_f`,
`thai_f`, `dao_f`, `ede_f`; `life.people` / `life.source` in chars.json) and the map walkers of
`tools/blender/vnkit_d_ethnic.py` (pack people2, `walker_<group>`; kit.json `life`). Regions are the map's.

| group | provinces | region | garments (as described) | modelled as | sources |
|---|---|---|---|---|---|
| H'Mông Hoa (Flower H'Mông) | Lào Cai (Bắc Hà, Sa Pa), Lai Châu | north_mountains | indigo base; calf-length skirt with beeswax-batik patterns and red / green / yellow / pink embroidery; jacket; front and back aprons; wide belt; embroidered headcloth; black leg warmers; silver necklaces and bracelets | `hmong_f`, `walker_hmong_f`: indigo jacket with sleeve bands, pleated banded skirt, front apron, red belt, pink headcloth, black leg wraps, silver neck ring (band order and headcloth shape are not in the sources: illustrative) | [Young Mông stylist reconstructs ethnic costume](https://vietnamnet.vn/en/young-mong-stylist-reconstructs-ethnic-costume-2160973.html); [Văn hóa H'Mông tại Việt Nam](https://vietnamtourism.com/vi/van-hoa-h-mong-tai-viet-nam-cho-vai-thu-cong-va-homestay-o-v) |
| H'Mông Đen (Black H'Mông) | Lào Cai (Sa Pa) | north_mountains | hemp dyed deep indigo, nearly black; men: loose trousers, long-sleeved shirt, jacket with an embroidered collar; silver buttons; women in Sa Pa: leggings / leg wraps, long waistcoat | `walker_hmong_m` (man; no hat: its shape differs between sources) | [Costumes of Mong people in Sa Pa](https://english.vov.vn/en/your-vietnam/costumes-of-mong-people-in-sa-pa-814480.vov); [Black Hmong traditional costume, Vietnam](https://nationalclothing.org/asia/22-vietnam/285-black-hmong-traditional-costume,-vietnam.html) |
| Dao Đỏ (Red Dao) | Lào Cai, Yên Bái, Hà Giang | north_mountains | women: bright red headscarf with wool and silk tassels; long indigo / black tunic, collar and chest placket embroidered red with red wool pom-poms; belt wound 3-4 turns; black trousers embroidered on the lower legs (red, yellow, white); leg wraps. Men: black-indigo head cloth wound many times, short indigo jacket with a red strip on the left side, silver buttons at the right armpit | `dao_f`, `walker_dao_f`, `walker_dao_m` | [Độc đáo trang phục truyền thống của người Dao Đỏ](https://special.nhandan.vn/trang-phuc-truyen-thong-cua-nguoi-Dao-Do/index.html); [Vẻ rực rỡ của trang phục phụ nữ Dao Đỏ](https://vnexpress.net/ve-ruc-ro-cua-trang-phuc-phu-nu-dao-do-2932135.html) |
| Thái (Black Thái) | Sơn La, Điện Biên, Yên Bái, west Nghệ An | north_mountains | snug dark blouse (xửa cóm), round neck, silver buttons (butterfly / bee shapes) at the shoulder; long black skirt (xỉn), plain in Sơn La / Yên Bái; indigo khăn piêu embroidered in many colours at both ends; bun on the crown (married) | `thai_f`, `walker_thai_f` | [Trang phục phụ nữ Thái](https://baovanhoa.vn/dan-toc-ton-giao/trang-phuc-phu-nu-thai-net-dep-van-hoa-doc-dao-cua-xu-thanh-209757.html); [Thai ethnic group dresses to impress](https://en.vietnamplus.vn/thai-ethnic-group-dresses-to-impress-post55974.vnp) |
| Tày | Lạng Sơn, Cao Bằng, Bắc Kạn, Thái Nguyên, Hà Giang | north_mountains | indigo throughout, almost no embroidery: five-panel long dress to mid-calf, side slits, round buttons; pink belt tied at the back; black headscarf; wide trousers to the ankle; silver necklace | `walker_tay_f` | [The traditional attire of the Tay people in Lang Son](https://mytour.vn/en/blog/du-lich/the-simple-yet-elegant-beauty-of-the-traditional-attire-of-the-tay-people-in-lang-son-mytour.html); [L'ethnie Tày](https://special.nhandan.vn/dt_tay_fr/index.html) |
| Ê Đê | Đắk Lắk, Phú Yên | highlands | women: indigo / black pullover short-sleeved top, narrow bands of red, white and yellow stripes at the collar, sleeves and hem; wrapped skirt to the heel | `ede_f`, `walker_ede_f` | [Traditional Costumes of the Ede](https://vietnam.vnanet.vn/english/tin-tuc/traditional-costumes-of-the-ede-316190.html) |
| Gia Rai | Gia Lai, Đắk Lắk | highlands | women: indigo wrapped skirt with a patterned border round the hem, waistband with white / coloured tassels; short fitted long-sleeved blouse with one sleeve embroidered | `walker_giarai_f` | [Jarai ethnic minority group](https://special.nhandan.vn/jarai-ethnic-minority-group/index.html) |
| Chăm | Ninh Thuận, Bình Thuận; An Giang, Tây Ninh | central_coast, mekong | long áo dài sewn closed (no side slits) over a skirt (white for young, black for married women), headscarf (the woven chest / waist belts and earrings belong to the festival set: not modelled) | `walker_cham_f` (dress = paint A) | [Áo dài Chăm hút hồn du khách](https://vnexpress.net/ao-dai-cham-hut-hon-du-khach-2949462.html) |
| Khmer (Nam Bộ) | Sóc Trăng, Trà Vinh, An Giang, Kiên Giang, Bạc Liêu | mekong | everyday dress like the Kinh (dark trousers, light shirt); the sampot is festival / wedding dress | not modelled separately: the everyday characters cover it (monks: another kit) | [Khmer costumes](https://english.vov.vn/en/culture/khmer-costumes-313773.vov) |

## Contents (mirrors chars.json; total 2720 kB)


### Characters

| id | body | role | scale | tris LOD0 / LOD1 / LOD2 | hair | hat | default props | note |
|---|---|---|---|---|---|---|---|---|
| `man` | m1 | adult | 1.0674 | 5281 / 882 / 182 | short (swappable) | — | — | man: T-shirt (paint A), trousers (paint B), shoes |
| `woman` | f1 | adult | 0.9946 | 5926 / 1003 / 242 | long (swappable) | — | — | woman: blouse (paint A), trousers (paint B), sandals, long hair |
| `aodai` | f1 | adult | 0.9946 | 7287 / 1692 / 238 | long (swappable) | — | — | áo dài (paint A) with front and back panels on their own bones, white trousers, sandals |
| `farmer` | m1 | adult | 1.0674 | 6627 / 1011 / 217 | short (swappable) | hat_nonla | — | farmer: áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá |
| `vendor` | f2 | adult | 0.9555 | 6671 / 1014 / 226 | bun | hat_nonla | — | street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole |
| `office` | m1 | adult | 1.0674 | 5470 / 972 / 177 | short (swappable) | — | — | office worker: long-sleeved shirt (paint A) tucked in, tie, belt, trousers (paint B), shoes |
| `worker` | m2 | adult | 1.0195 | 7268 / 1168 / 233 | short | hat_hard | — | worker: shirt (paint A), hi-vis vest, trousers (paint B), boots, hard hat |
| `elder` | el | elderly | 0.9598 | 6812 / 1032 / 228 | bun | — | prop_cane | elderly woman: áo bà ba (paint A), trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old` |
| `farmer_f` | f1 | adult | 0.9946 | 6521 / 1043 / 233 | bun (swappable) | hat_nonla | — | farmer (woman): áo bà ba (paint A), khăn rằn, loose trousers rolled to the calf (paint B), sandals, nón lá |
| `office_f` | f1 | adult | 0.9946 | 5263 / 900 / 210 | long (swappable) | — | — | office worker (woman): long-sleeved blouse (paint A) tucked in, belt, trousers (paint B), shoes |
| `rider` | m2 | adult | 1.0195 | 7230 / 1097 / 243 | short | hat_helmet | — | motorbike rider in a rain poncho (paint A) over shirt and trousers (paint B), helmet |
| `child` | ch | child | 0.8106 | 5819 / 1045 / 181 | short | — | — | school child: white shirt, navy trousers, red scarf, backpack (paint A); own walk, run and `play` (hops) |
| `pyjama_f` | f1 | adult | 0.9946 | 5926 / 1006 / 242 | long (swappable) | — | — | woman in a bộ đồ bộ: matching flower-print short-sleeved top and loose trousers (paint A), flip-flops |
| `sunjacket_f` | f1 | adult | 0.9946 | 7559 / 1279 / 252 | shaved (swappable) | — | — | woman in an áo chống nắng: long-sleeved hooded sun jacket (paint A), cloth face mask, wrap skirt to the ankle (paint B), sandals |
| `shorts_m` | m1 | adult | 1.0674 | 6014 / 977 / 210 | short (swappable) | — | — | man in a T-shirt (paint A) and knee-length shorts (paint B), flip-flops |
| `elder_m` | m2 | adult | 1.0195 | 6478 / 1035 / 208 | short | hat_cap | — | older man: white short-sleeved shirt (paint A) with buttons, dark trousers (paint B), cap, sandals |
| `winter_m` | m1 | adult | 1.0674 | 5609 / 1035 / 181 | short (swappable) | — | — | man in a padded winter jacket (paint A, quilted) with a stand collar, trousers (paint B), shoes |
| `hmong_f` | f1 | adult | 0.9946 | 8914 / 1788 / 271 | shaved (swappable) | — | — | H'Mông Hoa woman (Bắc Hà): indigo jacket with embroidered sleeve bands, pleated calf-length skirt with batik and embroidered bands, front apron, red belt, embroidered headcloth, black leg wraps, silver neck ring |
| `thai_f` | f1 | adult | 0.9946 | 7076 / 1229 / 235 | shaved (swappable) | — | — | Thái woman: snug dark blouse (xửa cóm) with silver buttons at the shoulder, long black tube skirt (xỉn), indigo khăn piêu with embroidered ends, sandals |
| `dao_f` | f2 | adult | 0.9555 | 7416 / 1375 / 222 | bun | — | — | Dao Đỏ woman: red headscarf with tassels, long indigo tunic with a red embroidered collar and placket and red pom-poms, belt, black trousers embroidered on the lower legs, leg wraps |
| `ede_f` | f1 | adult | 0.9946 | 8573 / 1348 / 315 | bun (swappable) | — | — | Ê Đê woman: indigo pullover short-sleeved top with red / white / yellow stripe bands at the collar, sleeves and hem, wrapped skirt to the heel with the same bands |

### Clips

| clip | s | loop | speed m/s | props | ground |
|---|---|---|---|---|---|
| `idle` | 4.0 | yes | — | — | feet |
| `walk` | 1.0 | yes | 1.4 | — | feet |
| `run` | 0.7 | yes | 3.8 | — | feet |
| `sprint` | 0.6 | yes | 9.3 | — | feet |
| `dash` | 0.5666666666666667 | yes | 12.0 | — | feet |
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
| `glide` | 2.0 | yes | — | glider | air |
| `jump` | 1.0 | yes | — | — | air |
| `fall` | 1.2 | yes | — | — | air |
| `hang` | 2.0 | yes | — | — | air |
| `climb` | 0.55 | yes | — | — | air |
| `roll` | 0.6 | yes | — | — | air |
| `swim` | 1.3 | yes | 1.5 | — | water |

### Vehicles

| id | kind | size x×y×z m | wheelbase | wheels | seats | tris | note |
|---|---|---|---|---|---|---|---|
| `scooter` | bike | 0.71×1.32×1.71 | 1.168 | 2 | seat, seat2 | 1196 | xe tay ga (scooter), drivable: steering pivot (raked) with the front wheel, floorboard where the ride clip puts the feet; paint A = body |
| `underbone` | bike | 0.71×1.32×1.91 | 1.192 | 2 | seat, seat2 | 1184 | xe số (underbone), drivable: steering pivot with the front wheel, foot pegs where the ride clip puts the feet; paint A = body |
| `bicycle` | bike | 0.71×1.32×1.74 | 1.18 | 2 | seat | 1972 | xe đạp (a town bicycle with a front basket and a rear rack), ridable: steering pivot with the front wheel, pedals where the ride clip puts the feet, the saddle at the seat anchor; paint A = frame |
| `sedan` | car | 1.78×1.92×4.39 | 2.752 | 4 | seat, seat2 | 2048 | sedan, drivable: four wheel pivots (front ones steer), steering-wheel pivot, see-through glass node, driver seat on the left; paint A = body |
| `suv` | car | 1.88×2.14×4.69 | 2.944 | 4 | seat, seat2 | 2072 | SUV, drivable (as sedan, taller, roof rails); paint A = body |
| `bus` | bus | 2.54×3.52×10.57 | 6.615 | 4 | seat | 2048 | city bus, drivable: driver seat front left, steering pivot, glass node, doors on the right (-x); paint A = body |

### Hair (swappable, per player body)

| id | body | style | tris |
|---|---|---|---|
| `hair_short_m1` | m1 | short | 196 |
| `hair_long_m1` | m1 | long | 766 |
| `hair_bun_m1` | m1 | bun | 324 |
| `hair_curly_m1` | m1 | curly | 196 |
| `hair_shaved_m1` | m1 | shaved | 262 |
| `hair_short_f1` | f1 | short | 691 |
| `hair_long_f1` | f1 | long | 945 |
| `hair_bun_f1` | f1 | bun | 538 |
| `hair_curly_f1` | f1 | curly | 406 |
| `hair_shaved_f1` | f1 | shaved | 280 |
| `cards_short_ch` | ch | short | 414 |
| `cards_bun_el` | el | bun | 498 |
| `cards_bun_f1` | f1 | bun | 414 |
| `cards_curly_f1` | f1 | curly | 426 |
| `cards_long_f1` | f1 | long | 606 |
| `cards_short_f1` | f1 | short | 462 |
| `cards_bun_f2` | f2 | bun | 420 |
| `cards_bun_m1` | m1 | bun | 408 |
| `cards_curly_m1` | m1 | curly | 390 |
| `cards_long_m1` | m1 | long | 630 |
| `cards_short_m1` | m1 | short | 420 |
| `cards_short_m2` | m2 | short | 384 |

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
| `glider` | spine | 474 | fun mode's glider (people-fun): a kite-wing in the colours of the national flag (red, one large yellow five-pointed star on top and under it, its point forward) on bamboo ribs, arched over the head on four cords to a bamboo bar held in both hands |
