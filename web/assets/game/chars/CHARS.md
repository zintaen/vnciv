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
  stream as needed: `people-base` (skeleton, every clip, props and hats), `people-lod1*` (the LOD1 and LOD2
  figures), `people-<id>` (one character's LOD0, fetched on approach or for the player), `people-hair-<body>` (that
  body's 16 compact hair meshes, with any LOD0 of the body), and lazy `people-hair-cards-*` parts (alpha-mapped
  Hair Cards for `"real"` close-ups, fetched on demand per style); each part carries its own copy of the skeleton. Each is gzip
  of a GLB 2.0 with `KHR_mesh_quantization`. One skeleton (41 bones, `chars.json` "bones" /
  "bones_rest"; identity rest rotations, so a rotation track is the bone's turn relative to its parent in character
  space). Per character a skinned LOD0 node (`extras.kind = "char"`), LOD1 and LOD2 nodes (`"lod1"`, `"lod2"`, with the default hair);
  swappable hair meshes across 16 styles for the player's bodies (`"hair"`, id `hair_<style>_<body>`). All share one skin: positions
  normalized int16 in one box, the dequantization folded into the inverse bind matrices; normals int8; `COLOR_0` uint8
  (rgb = sRGB colour, a = (tint + 4 × material) / 16: tint 1 = paint A, 2 = paint B, 3 = skin tone, multiplied; material 0 hard,
  1 skin, 2 cloth, 3 hair); `JOINTS_0` uint8 × 4,
  `WEIGHTS_0` normalized uint8 × 4, `TEXCOORD_0` normalized uint16 (LOD0: MakeHuman's body UV layout for skin and
  garments, cylindrical for added parts), `_FAB` uint8 (4 × 4 fabric tile: 16 weaves including `raw_silk`, `brocade`,
  `linen`, `raincoat`, `satin`, `burlap`, `wool`, `canvas`), LOD0 morph targets `blink`, `smile`, `talk`
  (MakeHuman's asian expression units, sparse, names in extras.targetNames); hair cards (`"cards"`, id
  `cards_<style>_<body>`). Props and hats are plain meshes hung on a bone (`extras.bone`; a = tint / 2 as the
  kit). `faces.glb.gz` carries denser face-tier heads bound to 4 × 1024² PBR face maps (`young_m`, `young_f`,
  `mid_m`, `mid_f` in `chars/tex/`). Every clip LINEAR, rotations normalized int16, hip translation float.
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
  weave, leather; albedo + roughness, normal), a hair strand atlas. WebP in tier `"m"` (skin 512², fabric tiles 256²),
  listed in `tex/lod.json`. No KTX2 yet (no
  encoder installed here: neither `toktx` nor `basisu`; documented and skipped until one is added); `"clean"` still
  uses tier `"m"`. Loaded in the background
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
  first `face(true)`; clean quality never loads it. About 240 + 170 kB.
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
* Quality: `loadChars()` starts "clean" when `navigator.deviceMemory ≤ 4` or `hardwareConcurrency ≤ 4`,
  else "real"; `setCharQuality()` swaps the material of every live character (the look stream's benchmark may call it).
* Sizes: each character is drawn at its `scale` (height). Seated clips (`seat` in the clip) are drawn at the reference
  size (scale 1), because the vehicles' and stool's seats are real; `play()` switches it.
* AnimationMixer: one per character; clips are shared and bound by bone name (`SkeletonUtils.clone`); skinning runs on
  the GPU (three.js skinning, ≤ 4 bones per vertex). Hair meshes bind to the body's skeleton.
* Crowds (`new Crowd(parent, {near: 8, nearR: 30, farR: 150, frames: 8, lod2R: 60, shadows: true})`): the `near` closest within nearR are LOD0
  skinned characters (pooled per id, gait phase kept); the rest within farR are `InstancedMesh`es of baked LOD1 poses
  (`bakePose`: CPU-skinned once per character × clip × frame, default hair and hat, props merged in) with per-instance
  paint A, paint B and skin tone (LOD2 and 4 frames beyond lod2R), scaled in over the last 10 % of farR so nobody pops.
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

## Contents (mirrors chars.json; total 47671 kB)


### Characters

| id | sector | label_vi | body | role | scale | tris LOD0 / LOD1 / LOD2 | hair | hat | default props | note |
|---|---|---|---|---|---|---|---|---|---|---|
| `man` | agri_culture_life | Thanh niên phố | m1 | adult | 1.084 | 27374 / 895 / 275 | short (swappable) | — | — | man: crisp crew-neck tee (paint A), straight chinos (paint B), sneakers |
| `woman` | agri_culture_life | Phụ nữ trẻ | f1 | adult | 1.0113 | 30339 / 1199 / 522 | long (swappable) | — | — | woman: tailored blouse (paint A), straight trousers (paint B), sandals, long hair |
| `aodai` | agri_culture_life | Phụ nữ mặc áo dài | f1 | adult | 1.0113 | 31891 / 1052 / 318 | long (swappable) | — | — | áo dài (paint A) with front and back panels on their own bones, white trousers, sandals |
| `farmer` | agri_culture_life | Nông dân (Nam) | m1 | adult | 1.084 | 31993 / 1000 / 315 | short (swappable) | hat_nonla | — | farmer: áo bà ba (paint A), khăn rằn, rolled calf trousers (paint B), sandals, nón lá |
| `vendor` | food_service | Tiểu thương / Bán hàng rong | f2 | adult | 0.9948 | 31315 / 1001 / 303 | bun | hat_nonla | — | street vendor: áo bà ba (paint A), black trousers (paint B), bun, nón lá; plays `vendor` with a shoulder pole |
| `office` | office_tech | Nhân viên văn phòng (Nam) | m1 | adult | 1.084 | 27915 / 949 / 304 | short (swappable) | — | — | office worker: tailored long-sleeved collared shirt (paint A) tucked in, tie, belt, straight trousers (paint B), dress shoes |
| `worker` | trades_env | Công nhân xây dựng | m2 | adult | 1.0485 | 30864 / 976 / 324 | short | hat_hard | — | construction worker: long work shirt (paint A), hi-vis vest, cargo trousers with knee pads (paint B), boots, hard hat |
| `elder` | agri_culture_life | Bà cụ (Áo bà ba) | el | elderly | 0.9942 | 31409 / 970 / 319 | bun | — | prop_cane | elderly woman: raw silk áo bà ba (paint A), wide trousers (paint B), grey bun, walking stick (prop_cane); stoops through `idle_old`/`walk_old` |
| `farmer_f` | agri_culture_life | Nông dân (Nữ) | f1 | adult | 1.0113 | 32039 / 1021 / 314 | bun (swappable) | hat_nonla | — | farmer (woman): áo bà ba (paint A), khăn rằn, rolled calf trousers (paint B), sandals, nón lá |
| `office_f` | office_tech | Nhân viên văn phòng (Nữ) | f1 | adult | 1.0113 | 27906 / 979 / 282 | long (swappable) | — | — | office worker (woman): long-sleeved silk blouse (paint A) tucked in, silk neck scarf, belt, straight wool trousers (paint B), shoes |
| `rider` | transport | Người đi xe máy (Áo mưa) | m2 | adult | 1.0485 | 27718 / 560 / 257 | short | hat_helmet | — | motorbike rider in a rain poncho (paint A) over straight trousers (paint B), helmet |
| `child` | health_edu | Học sinh tiểu học | ch | child | 0.8106 | 28904 / 1127 / 258 | short | — | — | school child: white collared shirt, navy straight trousers, red scarf, backpack (paint A); own walk, run and `play` (hops) |
| `pyjama_f` | agri_culture_life | Phụ nữ mặc đồ bộ | f1 | adult | 1.0113 | 29286 / 1191 / 520 | long (swappable) | — | — | woman in a bộ đồ bộ: matching flower-print short-sleeved top and loose trousers (paint A), flip-flops |
| `sunjacket_f` | transport | Phụ nữ mặc áo chống nắng | f1 | adult | 1.0113 | 31681 / 1158 / 359 | ponytail (swappable) | hat_helmet_34 | — | woman in an áo chống nắng: long-sleeved hooded sun jacket (paint A), 3/4 scooter helmet, cloth face mask, wrap skirt to the ankle (paint B), sandals |
| `shorts_m` | agri_culture_life | Nam mặc đồ thường ngày | m1 | adult | 1.084 | 30774 / 952 / 273 | short (swappable) | — | — | man in a T-shirt (paint A) and tailored knee-length shorts (paint B), sandals |
| `elder_m` | agri_culture_life | Ông cụ | el_m | adult | 1.0265 | 29919 / 990 / 283 | short | hat_cap | — | older man: linen short-sleeved shirt (paint A) with buttons, straight trousers (paint B), cap, sandals |
| `winter_m` | agri_culture_life | Người mặc áo khoác phao | m1 | adult | 1.084 | 27866 / 885 / 272 | short (swappable) | — | — | man in a padded winter jacket (paint A, quilted) with a stand collar, straight trousers (paint B), shoes |
| `hmong_f` | agri_culture_life | Phụ nữ H'Mông Hoa | f1 | adult | 1.0113 | 35802 / 1314 / 453 | bun | — | — | H'Mông Hoa woman (Bắc Hà): indigo jacket with embroidered sleeve bands, pleated calf-length skirt with batik and embroidered bands, front apron, red belt, embroidered headcloth, black leg wraps, silver neck ring |
| `thai_f` | agri_culture_life | Phụ nữ Thái | f1 | adult | 1.0113 | 32689 / 1187 / 422 | bun | — | — | Thái woman: snug dark blouse (xửa cóm) with silver buttons at the shoulder, long black tube skirt (xỉn), indigo khăn piêu with embroidered ends, sandals |
| `dao_f` | agri_culture_life | Phụ nữ Dao Đỏ | f2 | adult | 0.9948 | 31790 / 1271 / 326 | bun | — | — | Dao Đỏ woman: red headscarf with tassels, long indigo tunic with a red embroidered collar and placket and red pom-poms, belt, black trousers embroidered on the lower legs, leg wraps |
| `ede_f` | agri_culture_life | Phụ nữ Ê Đê | f1 | adult | 1.0113 | 33387 / 1311 / 511 | bun (swappable) | — | — | Ê Đê woman: indigo pullover short-sleeved top with red / white / yellow stripe bands at the collar, sleeves and hem, wrapped skirt to the heel with the same bands |
| `vendor_ganh` | food_service | Cô bán gánh hàng rong | f2 | adult | 0.9948 | 32625 / 1044 / 304 | bun | hat_nonla | prop_ganh | gánh hàng rong vendor: linen áo bà ba (paint A), khăn rằn, black trousers (paint B), nón lá, shoulder pole prop (`prop_ganh`) |
| `artisan` | trades_env | Nghệ nhân thủ công | m2 | adult | 1.0485 | 29370 / 1045 / 321 | side_part | — | — | craft artisan (nghệ nhân): linen work shirt (paint A), tailored canvas workshop apron with pocket, straight trousers (paint B), boots |
| `monk` | agri_culture_life | Sư thầy | m1 | adult | 1.084 | 29807 / 993 / 474 | shaved | — | — | Buddhist monk (sư thầy): shaved head, brown/ochre linen áo tràng tunic (paint A) and long robe skirt (paint B), sandals |
| `monk_khmer` | agri_culture_life | Sư Khmer | m1 | adult | 1.084 | 30655 / 1313 / 643 | shaved | — | — | Khmer Theravada monk (sư Khmer): shaved head, saffron raw-silk draped robe (paint A) and wrap (paint B), sandals |
| `tay_f` | agri_culture_life | Phụ nữ Tày | f1 | adult | 1.0113 | 29884 / 1154 / 412 | bun | — | — | Tày woman: indigo áo chàm tunic (paint A), brocade waist sash (paint B), silver neck ring, headwrap, black trousers, shoes |
| `cham_f` | agri_culture_life | Phụ nữ Chăm | f1 | adult | 1.0113 | 36041 / 1541 / 747 | long | — | — | Chăm woman: long satin tunic (paint A), diagonal brocade sash (paint B), brocade-trimmed ankle skirt, traditional white headwrap, sandals |
| `elder_f` | agri_culture_life | Bà cụ (Khăn đóng) | el | elderly | 0.9942 | 31370 / 1070 / 426 | bun | — | prop_cane | elderly woman (bà cụ): raw silk áo bà ba (paint A), dark silk trousers (paint B), black headwrap, walking stick (`prop_cane`); stoops through `idle_old`/`walk_old` |
| `student_aodai` | health_edu | Nữ sinh áo dài | f1 | adult | 1.0113 | 31905 / 1055 / 315 | ponytail (swappable) | — | — | female high-school student: white silk áo dài (paint A) with articulated panels (`flap_F`/`flap_B`), white trousers (paint B), ponytail, sandals |
| `school_boy` | health_edu | Nam sinh | m1 | adult | 1.084 | 28430 / 1085 / 274 | side_part (swappable) | — | — | school boy: crisp white short-sleeved collared shirt (paint A), navy straight trousers (paint B), belt, canvas backpack, sneakers |
| `xeom_driver` | transport | Tài xế xe công nghệ | m2 | adult | 1.0485 | 27353 / 934 / 278 | short | hat_helmet | — | ride-hail / xe ôm driver: waterproof windbreaker (paint A), straight denim trousers (paint B), motorbike helmet, sneakers |
| `hmong_m` | agri_culture_life | Nam giới H'Mông | m1 | adult | 1.084 | 26644 / 913 / 273 | short | — | — | H'Mông man: indigo linen jacket (paint A) with embroidered sleeve bands, wide trousers (paint B), red sash, indigo cap, shoes |
| `dao_m` | agri_culture_life | Nam giới Dao | m2 | adult | 1.0485 | 27110 / 892 / 282 | short | — | — | Dao man: long dark indigo linen tunic (paint A) with red collar/placket, black trousers (paint B), indigo headwrap, shoes |
| `fisherman` | agri_culture_life | Ngư dân | m2 | adult | 1.0485 | 32414 / 964 / 312 | undercut | hat_nonla | — | fisherman: weathered burlap áo bà ba (paint A), rolled calf trousers (paint B), khăn rằn, nón lá, sandals |
| `guard` | safety | Bảo vệ | m1 | adult | 1.084 | 28886 / 972 / 302 | slick_back (swappable) | hat_cap | — | security guard (bảo vệ): collared uniform shirt (paint A), epaulettes, duty belt, straight khaki trousers (paint B), navy cap, shoes |
| `porter` | trades_env | Công nhân bốc vác | m2 | adult | 1.0485 | 30162 / 1034 / 261 | short | — | — | dock/market porter (bốc vác): rugged burlap work shirt (paint A), cargo trousers (paint B), khăn rằn, shoulder towel, lumbar support belt, boots |
| `police` | safety | Công an phường | m1 | adult | 1.084 | 29486 / 989 / 292 | short (swappable) | hat_police | — | urban patrol officer (Công an phường): olive collared uniform shirt, epaulettes, red collar tabs, whistle lanyard, chest badge, duty belt + holster, straight trousers, boots, kepi cap |
| `doctor` | health_edu | Bác sĩ 115 | m1 | adult | 1.084 | 28880 / 950 / 428 | side_part (swappable) | — | — | bác sĩ 115: open white medical lab coat (paint A) over teal V-neck scrubs (paint B), notched lapels, stethoscope, clipboard, 115 chest badge, straight trousers, shoes |
| `csgt` | safety | Cảnh sát giao thông | m_ath | adult | 1.1343 | 32844 / 1028 / 293 | short | hat_csgt | — | Cảnh sát giao thông (CSGT): goldenrod K07 shirt & trousers, red rank tabs & epaulettes, whistle lanyard, reflective green Sam Browne cross-sash, duty belt w/ holster & radio, boots, CSGT kepi |
| `firefighter` | safety | Lính cứu hỏa PCCC | m_ath | adult | 1.1343 | 31798 / 1039 / 317 | short | hat_fire | — | Lính cứu hỏa PCCC: tan-khaki flame-resistant turnout coat & cargo trousers with twin neon-lime & silver reflective bands, dark collar & knee pads, utility belt w/ radio & pouches, boots, fire helmet |
| `soldier` | safety | Bộ đội | m_ath | adult | 1.1343 | 29182 / 942 / 302 | short | hat_military | — | Bộ đội QĐND: olive drab military jacket & cargo trousers, red-yellow collar tabs & epaulettes, star-buckle belt w/ canteen & pouches, combat boots, pith helmet |
| `militia` | safety | Dân quân tự vệ | m_slim | adult | 1.0775 | 29321 / 990 / 292 | short | hat_militia | — | Dân quân tự vệ: navy collared uniform shirt & straight trousers, DQTV shoulder boards, chest crest, duty belt, boots, square-star garrison cap |
| `nurse` | health_edu | Y tá / Điều dưỡng | f_slim | adult | 0.994 | 31414 / 1029 / 467 | bun | hat_surgical | — | Y tá / Điều dưỡng (Thông tư 45): crisp white clinical blouse (paint A) with sky-blue lapel/collar & pocket trim, lanyard, clipboard, sky-blue trousers (paint B), white sneakers, white surgical cap |
| `pharmacist` | health_edu | Dược sĩ | f_tall | adult | 1.0663 | 31658 / 1032 / 464 | ponytail | — | — | Dược sĩ: crisp white open medical coat (paint A) over teal blouse, notched lapels, lanyard, straight trousers (paint B), glasses, dress shoes |
| `teacher_f` | health_edu | Cô giáo | f1 | adult | 1.0113 | 31954 / 1066 / 317 | layered_long (swappable) | — | — | Cô giáo: graceful pastel-teal silk áo dài (paint A) with articulated panels, light aqua silk trousers (paint B), sandals, round glasses, lesson folder |
| `teacher_m` | health_edu | Thầy giáo | m2 | adult | 1.0485 | 28428 / 932 / 300 | side_part | — | — | Thầy giáo: sky-blue collared dress shirt (paint A) tucked in, burgundy tie, belt, straight dark trousers (paint B), glasses, leather folder, dress shoes |
| `univ_student` | health_edu | Sinh viên | m_slim | adult | 1.0775 | 30555 / 1058 / 456 | undercut | — | — | Sinh viên: open plaid/denim overshirt (paint A) over white tee, lanyard, cargo/straight jeans (paint B), backpack, sneakers, glasses |
| `businessman` | office_tech | Doanh nhân | m_ath | adult | 1.1343 | 28206 / 1092 / 488 | slick_back | — | — | Doanh nhân: tailored open wool suit blazer (paint A) with notched lapels over crisp shirt & silk tie, straight trousers (paint B), briefcase, dress shoes |
| `engineer` | office_tech | Kỹ sư công trường | m1 | adult | 1.084 | 30763 / 1022 / 331 | short (swappable) | hat_hard | — | Kỹ sư công trường: khaki-tan collared shirt (paint A), bright lime safety vest, dark cargo trousers (paint B), rolled blueprint, boots, white hard hat, glasses |
| `tech_dev` | office_tech | Lập trình viên | m_slim | adult | 1.0775 | 31099 / 1090 / 460 | side_part | — | — | Lập trình viên: open casual dark overshirt (paint A) over dark tee, badge lanyard, rolled denim trousers (paint B), backpack, sneakers, glasses |
| `bank_staff` | office_tech | Nhân viên ngân hàng | f_slim | adult | 0.994 | 30620 / 1195 / 597 | bun | — | — | Nhân viên ngân hàng: tailored open waistcoat/blazer (paint A) with gold-piped lapels over crisp blouse, knotted silk scarf, lanyard, straight trousers (paint B), dress shoes |
| `shipper` | transport | Shipper giao hàng | m_slim | adult | 1.0775 | 27630 / 962 / 296 | short | hat_helmet_34 | — | Shipper giao hàng: bright courier windbreaker jacket (paint A) with silver reflective stripe, straight trousers (paint B), insulated thermal delivery box, sneakers, 3/4 open-face helmet, sunglasses |
| `taxi_driver` | transport | Tài xế taxi | m2 | adult | 1.0485 | 28462 / 970 / 291 | slick_back | — | — | Tài xế taxi: pale-cyan collared dress shirt (paint A) with navy shoulder epaulettes, dark tie & chest badge, belt, straight dark wool trousers (paint B), dress shoes |
| `cyclo_driver` | transport | Bác xích lô | el_m | adult | 1.0265 | 30570 / 1028 / 272 | short | hat_sunhat | — | Bác xích lô: faded chambray buttoned cotton shirt (paint A), khaki shorts (paint B), checkered shoulder towel, sandals, olive-khaki sunhat |
| `chef` | food_service | Đầu bếp | m_heavy | adult | 1.0725 | 29640 / 1033 / 300 | short | hat_chef | — | Đầu bếp: double-breasted white chef tunic (paint A) with mandarin collar & crimson chef neckerchief, waist bib apron, dark charcoal checked kitchen trousers (paint B), clogs, chef toque |
| `barista_waiter` | food_service | Nhân viên pha chế / Phục vụ | f_slim | adult | 0.994 | 29143 / 1033 / 300 | ponytail | hat_cap | — | Nhân viên pha chế / Phục vụ: indigo denim collared shirt (paint A), tan-brown canvas full bib apron with pockets, charcoal trousers (paint B), sneakers, dark cap |
| `barber_salon` | food_service | Thợ cắt tóc | m_ath | adult | 1.1343 | 29018 / 1019 / 304 | undercut | — | — | Thợ cắt tóc: fitted black salon tee (paint A), waist apron with scissor holster belt, straight dark jeans (paint B), sneakers |
| `tour_guide` | food_service | Hướng dẫn viên du lịch | f_tall | adult | 1.0663 | 32965 / 1118 / 328 | wavy_mid | hat_sunhat | — | Hướng dẫn viên du lịch: polo shirt (paint A), multi-pocket khaki guide vest, lanyard pass, crossbody satchel, straight trousers (paint B), sneakers, sunhat, sunglasses |
| `mechanic` | trades_env | Thợ sửa xe / Cơ khí | m_heavy | adult | 1.0725 | 28468 / 936 / 433 | short | hat_cap | — | Thợ sửa xe / Cơ khí: oil-weathered navy work jacket (paint A) over grey tee, cargo trousers with knee pads (paint B), tool belt + wiping rag, boots, cap |
| `electrician` | trades_env | Thợ điện lực (EVN) | m2 | adult | 1.0485 | 28284 / 924 / 264 | short | hat_hard | — | Thợ điện lực (EVN): bright EVN orange uniform shirt & trousers (paint A / B) with wide silver reflective chest, arm & leg bands, tool pouch belt, insulated boots, white hard hat |
| `sanitation` | trades_env | Công nhân vệ sinh môi trường | f2 | adult | 0.9948 | 31771 / 1026 / 309 | bun | hat_nonla | — | Công nhân vệ sinh môi trường: emerald uniform shirt & trousers (paint A / B) with bright lime safety vest, protective face mask, boots, nón lá |
| `factory_worker` | trades_env | Công nhân khu công nghiệp | f2 | adult | 0.9948 | 29887 / 949 / 286 | ponytail | hat_cap | — | Công nhân khu công nghiệp: sky-blue zip work jacket (paint A) with white collar & lanyard pass, chest pocket, dark straight trousers (paint B), sneakers, cap |
| `artist_photographer` | office_tech | Nhiếp ảnh gia | m_slim | adult | 1.0775 | 33051 / 1090 / 324 | curly | hat_sunhat | — | Nhiếp ảnh gia: oatmeal shirt (paint A), olive field vest with 4 pockets, 3D DSLR camera on neck strap, camera satchel, straight trousers (paint B), sneakers, sunhat, round glasses |
| `athlete_jogger` | agri_culture_life | Người chạy bộ | f_tall | adult | 1.0663 | 28655 / 1098 / 584 | ponytail | hat_cap | — | Người chạy bộ: breathable sleeveless athletic singlet (paint A), running shorts (paint B), white-soled sneakers, sports cap |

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
| `paddle` | 2.2 | yes | — | — | seat |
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
| `scooter` | bike | 1.00×1.34×1.84 | 1.204 | 2 | seat, seat2 | 17500 | xe tay ga (Honda Vision / SH 160i), drivable: flowing SubD V-apron & SH grille, LED DRL slits, open 6-twin-spoke wheels, flush stepped dual seat, steering visor; paint A = body |
| `underbone` | bike | 1.00×1.34×1.81 | 1.192 | 2 | seat, seat2 | 16176 | xe số (Honda Wave Alpha / Sirius 110), drivable: flared twin-wing yếm xe leg shield, 28 wire spokes, horizontal finned engine, full chain guard, diamond headlamp; paint A = body |
| `bicycle` | bike | 0.76×1.11×1.91 | 1.18 | 2 | seat | 12742 | xe đạp Thống Nhất / Phượng Hoàng (VN step-through roadster with hollow wicker basket, rear spring carrier, chain guard & dynamo lamp); paint A = frame |
| `sedan` | car | 1.94×1.68×4.42 | 2.784 | 4 | seat, seat2 | 12204 | xe con (Toyota Vios / VinFast VF e34), drivable: Mirror+SubD monocoque body, circular arches, visible discs/calipers, chrome V-grille, plate mounts; paint A = body |
| `suv` | car | 2.04×1.87×4.71 | 2.976 | 4 | seat, seat2 | 13136 | xe SUV (Toyota Fortuner / VinFast VF 8), drivable: Mirror+SubD muscular arches, roof rails, side steps, skid plates, plate mounts; paint A = body |
| `bus` | bus | 2.80×3.49×10.74 | 6.615 | 4 | seat | 10672 | xe buýt thành phố (THACO / SAMCO city bus), drivable: SubD skirt & rounded roof brow, panoramic glass, bi-fold doors, AC pods, plate mounts; paint A = body |
| `xichlo` | trike | 0.96×1.36×2.44 | 1.6 | 3 | seat, seat2 | 11116 | xích lô (cyclo), drivable 3-wheeler: passenger tub, connected steering stem + brass bell, striped green-cream canopy, plate mount; paint A = body |
| `bagac` | trike | 1.18×1.12×2.75 | 1.66 | 3 | seat | 11244 | xe ba gác máy (motorized cargo trike), drivable 3-wheeler: clean steel drop-side cargo bed, differential axle + leaf springs, rear fenders, plate mount; paint A = front |
| `xuong` | boat | 1.19×0.74×4.61 | 0.0 | 0 | seat, seat2 | 1796 | xuồng ba lá (Mekong wooden rowboat), drivable watercraft: tapered hull ribs, gunwales, duckboards, bench thwarts, bow lamp, oar; paint A = hull |
| `boat_motor` | boat | 1.89×1.53×5.87 | 0.0 | 0 | seat, seat2 | 4124 | ca nô / thuyền máy (Mekong motorboat), drivable watercraft: tapered fiberglass hull & cockpit floor, console hoop, curved windshield, outboard + prop; paint A = hull |

### Hair (swappable, per player body)

| id | body | style | tris |
|---|---|---|---|
| `hair_short_m1` | m1 | short | 1220 |
| `hair_long_m1` | m1 | long | 1176 |
| `hair_bun_m1` | m1 | bun | 1120 |
| `hair_curly_m1` | m1 | curly | 1196 |
| `hair_shaved_m1` | m1 | shaved | 1118 |
| `hair_bob_m1` | m1 | bob | 1124 |
| `hair_ponytail_m1` | m1 | ponytail | 1096 |
| `hair_twin_braids_m1` | m1 | twin_braids | 1106 |
| `hair_topknot_m1` | m1 | topknot | 1120 |
| `hair_undercut_m1` | m1 | undercut | 1142 |
| `hair_side_part_m1` | m1 | side_part | 1208 |
| `hair_layered_long_m1` | m1 | layered_long | 1175 |
| `hair_pixie_m1` | m1 | pixie | 968 |
| `hair_slick_back_m1` | m1 | slick_back | 1102 |
| `hair_bangs_long_m1` | m1 | bangs_long | 1284 |
| `hair_wavy_mid_m1` | m1 | wavy_mid | 1176 |
| `hair_short_f1` | f1 | short | 1252 |
| `hair_long_f1` | f1 | long | 1138 |
| `hair_bun_f1` | f1 | bun | 1146 |
| `hair_curly_f1` | f1 | curly | 1222 |
| `hair_shaved_f1` | f1 | shaved | 1112 |
| `hair_bob_f1` | f1 | bob | 1086 |
| `hair_ponytail_f1` | f1 | ponytail | 1122 |
| `hair_twin_braids_f1` | f1 | twin_braids | 1132 |
| `hair_topknot_f1` | f1 | topknot | 1146 |
| `hair_undercut_f1` | f1 | undercut | 1174 |
| `hair_side_part_f1` | f1 | side_part | 1240 |
| `hair_layered_long_f1` | f1 | layered_long | 1138 |
| `hair_pixie_f1` | f1 | pixie | 994 |
| `hair_slick_back_f1` | f1 | slick_back | 1134 |
| `hair_bangs_long_f1` | f1 | bangs_long | 1246 |
| `hair_wavy_mid_f1` | f1 | wavy_mid | 1138 |
| `cards_short_ch` | ch | short | 1704 |
| `cards_bun_el` | el | bun | 6294 |
| `cards_short_el_m` | el_m | short | 1512 |
| `cards_bangs_long_f1` | f1 | bangs_long | 11372 |
| `cards_bob_f1` | f1 | bob | 11839 |
| `cards_bun_f1` | f1 | bun | 5534 |
| `cards_curly_f1` | f1 | curly | 8496 |
| `cards_layered_long_f1` | f1 | layered_long | 11862 |
| `cards_long_f1` | f1 | long | 11865 |
| `cards_pixie_f1` | f1 | pixie | 8759 |
| `cards_ponytail_f1` | f1 | ponytail | 10200 |
| `cards_short_f1` | f1 | short | 1658 |
| `cards_side_part_f1` | f1 | side_part | 1680 |
| `cards_slick_back_f1` | f1 | slick_back | 1704 |
| `cards_topknot_f1` | f1 | topknot | 5134 |
| `cards_twin_braids_f1` | f1 | twin_braids | 10200 |
| `cards_undercut_f1` | f1 | undercut | 1680 |
| `cards_wavy_mid_f1` | f1 | wavy_mid | 11864 |
| `cards_bun_f2` | f2 | bun | 6472 |
| `cards_ponytail_f2` | f2 | ponytail | 12000 |
| `cards_bun_f_slim` | f_slim | bun | 5094 |
| `cards_ponytail_f_slim` | f_slim | ponytail | 9576 |
| `cards_ponytail_f_tall` | f_tall | ponytail | 10224 |
| `cards_wavy_mid_f_tall` | f_tall | wavy_mid | 11813 |
| `cards_bangs_long_m1` | m1 | bangs_long | 11473 |
| `cards_bob_m1` | m1 | bob | 12034 |
| `cards_bun_m1` | m1 | bun | 5368 |
| `cards_curly_m1` | m1 | curly | 8279 |
| `cards_layered_long_m1` | m1 | layered_long | 12085 |
| `cards_long_m1` | m1 | long | 12058 |
| `cards_pixie_m1` | m1 | pixie | 8499 |
| `cards_ponytail_m1` | m1 | ponytail | 9936 |
| `cards_short_m1` | m1 | short | 1679 |
| `cards_side_part_m1` | m1 | side_part | 1680 |
| `cards_slick_back_m1` | m1 | slick_back | 1680 |
| `cards_topknot_m1` | m1 | topknot | 5032 |
| `cards_twin_braids_m1` | m1 | twin_braids | 9936 |
| `cards_undercut_m1` | m1 | undercut | 1677 |
| `cards_wavy_mid_m1` | m1 | wavy_mid | 12057 |
| `cards_short_m2` | m2 | short | 1583 |
| `cards_side_part_m2` | m2 | side_part | 1584 |
| `cards_slick_back_m2` | m2 | slick_back | 1584 |
| `cards_undercut_m2` | m2 | undercut | 1584 |
| `cards_short_m_ath` | m_ath | short | 1752 |
| `cards_slick_back_m_ath` | m_ath | slick_back | 1752 |
| `cards_undercut_m_ath` | m_ath | undercut | 1752 |
| `cards_short_m_heavy` | m_heavy | short | 1560 |
| `cards_curly_m_slim` | m_slim | curly | 8040 |
| `cards_short_m_slim` | m_slim | short | 1632 |
| `cards_side_part_m_slim` | m_slim | side_part | 1632 |
| `cards_undercut_m_slim` | m_slim | undercut | 1631 |

### Props

| id | bone | tris | note |
|---|---|---|---|
| `prop_cane` | hand_R | 52 | walking stick held in the right hand; its tip touches the ground when the wrist is 0.875 m up |
| `prop_hoe` | hand_R | 76 | cuốc (hoe): the handle runs along the hand's +z, the blade hangs at its end |
| `prop_ganh` | spine | 984 | đòn gánh: a bamboo pole on the right shoulder with two baskets of fruit |
| `hat_nonla` | head | 3372 | nón lá: seated conical palm-leaf hat resting cleanly over the crown with snug elliptical bamboo headband, inner bamboo hoops (vành nón), leaf ribs, holding rings & chin ribbon knot bow |
| `hat_helmet` | head | 1524 | mũ bảo hiểm nửa đầu: compact ABS half-shell motorbike helmet (paint-tinted) with inner liner, welded peak visor, vents & chin strap |
| `hat_helmet_34` | head | 1884 | mũ bảo hiểm 3/4: contoured wraparound open-face motorbike helmet (paint-tinted) with sleek jaw-hugging cheek skirt, arched brow visor & snug buckled chinstrap |
| `hat_cap` | head | 1620 | snug baseball cap (paint-tinted) with anatomical elliptical crown & welded curved peak visor |
| `hat_police` | head | 1998 | mũ kê-pi công an: tailored olive crown, red cap band, gold piping & chin cord, star wreath emblem, glossy black peak visor |
| `hat_csgt` | head | 1998 | mũ kê-pi CSGT: warm goldenrod/tan crown, red cap band, gold piping & chin cord, star wreath emblem, glossy black peak visor |
| `hat_military` | head | 776 | mũ cối QĐND: classic olive-drab rounded pith helmet with contoured manifold brim, visible leather hatband, chin strap, crown rivet, and QĐND red-gold star |
| `hat_militia` | head | 682 | mũ sao vuông dân quân tự vệ: navy peaked field cap with centered gold-bordered DQTV square star emblem |
| `hat_hard` | head | 1772 | hard hat (worker / engineer / electrician): ABS safety shell (paint-tinted), dark inner harness rim, crown ribs & welded peak visor |
| `hat_fire` | head | 844 | mũ cứu hỏa PCCC: crimson protective helmet with central crown crest, contoured duck-tail brim, reflective stripe, wraparound neck shroud & face visor |
| `hat_chef` | head | 680 | mũ bếp trưởng: fitted white headband with 14 vertical pleats & softly domed toque crown |
| `hat_surgical` | head | 618 | mũ phẫu thuật: crisp white scrub cap with sky-blue trim band & tailored rear bun pouch |
| `hat_sunhat` | head | 1200 | mũ tai bèo / rộng vành: woven khaki safari/sunhat with dark ribbon band, floppy wide brim & braided chin cord with wooden toggle |
| `prop_glasses_rect` | head | 272 | rectangular slate-gunmetal reading glasses seated over eyes and ears |
| `prop_glasses_round` | head | 390 | round tortoise/gold scholarly wire glasses seated over eyes and ears |
| `prop_sunglasses` | head | 324 | matte-black Wayfarer sunglasses with glossy dark smoked lenses |
| `glider` | spine | 474 | fun mode's glider (people-fun): a kite-wing in the colours of the national flag (red, one large yellow five-pointed star on top and under it, its point forward) on bamboo ribs, arched over the head on four cords to a bamboo bar held in both hands |
