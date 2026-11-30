"""divassets "wild" pack (exec'd by vnkit_d.py in vnkit.py's namespace): one model per species of web/data/wildlife.json
(wild_<id>), the old non-species wildlife stickers of tools/blender/atlas/build_wildlife.py (crane_fly, flock, fishes),
and common everyday birds / fish for the animals layer (heron, swallows, swifts, kite, openbill, egrets, reef and river
fish). Real sizes; colours are the field marks a birder would use. All original geometry.

Sources (Wikipedia, English unless noted, read 2026-11-30; sizes quoted in the comments next to the numbers):
  Sarus crane https://en.wikipedia.org/wiki/Sarus_crane - "tallest of the flying birds, standing at a height of up to
    1.8 m"; "grey wings and body, a bare red head and part of the neck and a greyish crown"; legs pinkish; wingspan 2.4 m.
  Black-faced spoonbill https://en.wikipedia.org/wiki/Black-faced_spoonbill - 60-78.5 cm long, white, "black face",
    long black spatulate bill, black legs.
  Spoon-billed sandpiper https://en.wikipedia.org/wiki/Spoon-billed_sandpiper - 14-16 cm; winter grey-brown above,
    white below; spatulate bill.
  Nordmann's greenshank https://en.wikipedia.org/wiki/Nordmann%27s_greenshank - 29-32 cm; grey above, white below,
    bicoloured slightly upturned bill, yellowish legs.
  Spot-billed pelican https://en.wikipedia.org/wiki/Spot-billed_pelican - 125-152 cm; greyish white, grey crest,
    pinkish bill with blue-black spots on the upper mandible, pouch pinkish-purple.
  Great hornbill https://en.wikipedia.org/wiki/Great_hornbill - 95-130 cm; black and white, "the bright yellow and
    black casque on top of its massive bill", white tail with a black band, yellowish-white neck and wing bar.
  Green sea turtle https://en.wikipedia.org/wiki/Green_sea_turtle - carapace 78-112 cm, olive-brown, paddle flippers.
  Hawksbill https://en.wikipedia.org/wiki/Hawksbill_sea_turtle - ~1 m; overlapping amber-brown mottled scutes,
    narrow pointed hooked beak.
  Siamese crocodile https://en.wikipedia.org/wiki/Siamese_crocodile - typically 2-3 m, olive-green, broad smooth snout,
    bony crest behind the head.
  Dugong https://en.wikipedia.org/wiki/Dugong - 2.4-3 m, grey, whale-like fluked tail, down-turned snout.
  Cá linh (Henicorhynchus siamensis) https://www.fishbase.se/summary/Henicorhynchus-siamensis - max ~20 cm, silver,
    dark blotch at the tail base (FishBase / Rainboth 1996; the Wikipedia stub has no description).
  Delacour's langur https://en.wikipedia.org/wiki/Delacour%27s_langur - black with white fur on the rump and thighs
    ("white shorts"), pointed crest; head-body 57-62 cm, tail 82-88 cm.
  Red-shanked douc https://en.wikipedia.org/wiki/Red-shanked_douc - grey body, black thighs and hands, maroon-red lower
    legs, white forearms, golden-yellow face with white whiskers, white tail; head-body 61-76 cm.
  Black-shanked douc https://en.wikipedia.org/wiki/Black-shanked_douc - "bluish face with large yellow eye-rings", back
    dark grey, belly light grey, "the rest of their body is black, which includes legs and arms"; white throat;
    head-body ~50-56 cm, tail ~69 cm.
  Cat Ba langur https://en.wikipedia.org/wiki/Cat_Ba_langur - dark chocolate-brown body; head, neck and shoulders
    golden to yellowish-white.
  Hatinh langur https://en.wikipedia.org/wiki/Hatinh_langur - "almost entirely black", "white coloration on the cheeks
    that extends past the ears and tapers down the neck".
  Yellow-cheeked gibbon https://en.wikipedia.org/wiki/Yellow-cheeked_gibbon - males black with golden-buff cheeks, no
    tail, very long arms; head-body 60-75 cm.
  Long-tailed macaque https://en.wikipedia.org/wiki/Crab-eating_macaque - head-body 38-55 cm, tail longer than the body;
    grey-brown, pale face with cheek whiskers.
  Asian elephant https://en.wikipedia.org/wiki/Asian_elephant - shoulder 2.4-2.75 m, small ears, twin-domed head,
    highest point on the head, tusks short or absent in females.
  Gaur https://en.wikipedia.org/wiki/Gaur - shoulder 1.7-2.2 m, dark brown, white "stockings", high dorsal ridge,
    pale forehead between upcurved horns.
  Hairy-nosed otter https://en.wikipedia.org/wiki/Hairy-nosed_otter - head-body 50-82 cm, tail 35-50 cm, dark brown with
    a white chin and throat.
  Saola https://en.wikipedia.org/wiki/Saola - shoulder 84 cm, head-body 150 cm, "a pair of nearly parallel horns",
    35-50 cm; chocolate brown, white patches on the face, throat and neck sides, black dorsal stripe, tail banded
    brown / white / black.
  Tonkin snub-nosed monkey https://en.wikipedia.org/wiki/Tonkin_snub-nosed_monkey - black back and outer limbs, creamy
    white front and inner limbs, pale bluish face, pink lips, upturned nose; head-body 51-65 cm, tail 66-92 cm.
  Grey heron (diệc xám) https://en.wikipedia.org/wiki/Grey_heron - 84-102 cm long, stands up to 1 m; grey back, white
    neck with black streaks, black stripe from the eye to the crest plume, yellow dagger bill.
  Barn swallow https://en.wikipedia.org/wiki/Barn_swallow - 17-19 cm, wingspan 32-34 cm; steel-blue upper parts, rufous
    forehead and throat, buff belly, deeply forked tail.
  Asian openbill (cò nhạn) https://en.wikipedia.org/wiki/Asian_openbill - 81 cm; greyish white with black wings and tail,
    dull bill with a gap between the mandibles, pinkish legs.
  House swift / swiftlet (yến) https://en.wikipedia.org/wiki/Edible-nest_swiftlet - ~12 cm, dark brown, narrow
    scythe-shaped wings.
  Black kite (diều hâu) https://en.wikipedia.org/wiki/Black_kite - 55-60 cm, wingspan 1.3-1.5 m, dark brown, shallowly
    forked tail.
  Cattle egret https://en.wikipedia.org/wiki/Cattle_egret - 46-56 cm, white, yellow bill, buff plumes when breeding.
Regions: wildlife.json `links` sites → vehmix.json regions (Xuân Thủy / Tiền Hải / Vân Long / Cát Bà = red_river; Tràm
Chim / Phú Quốc / U Minh Hạ / Mekong floodplain = mekong; Côn Đảo / Cát Tiên / Cần Giờ = south_east; Sơn Trà / Phong
Nha / Trường Sơn north = central_coast; Yok Đôn = highlands; NE karst = north_mountains). Months from the links' seasons.
"""
import random as _wrand
from mathutils import Vector as _WV

_WSP = {s["id"]: s for s in json.load(open(os.path.join(ROOT, "web", "data", "wildlife.json")))["species"]}  # noqa: F821


# --- helpers (prefixed: every part file shares one namespace) --------------------------------------------------------
def wE(A, c, x, y, z, rx, ry=None, rz=None, p=0.0, yw=0.0, rl=0.0, seg=7, rings=4):
    """An ellipsoid with radii (rx, ry, rz), pitched by p (positive tips the front down)."""
    A.add(sphere(1, seg, rings), c, M(x, y, z, p, yw, rl, rx, ry if ry is not None else rx, rz if rz is not None else rx))


def wT(A, c, pts, r, seg=5):
    """A tube through pts (limbs, necks, tails)."""
    A.add(sweep(pts, r, seg), c)


def wS(A, c, p, q, r, seg=5):
    """A cone from base p to tip q (bills, horns, tusks)."""
    p, q = _WV(p), _WV(q)
    d = q - p
    R = _WV((0, 1, 0)).rotation_difference(d.normalized()).to_matrix().to_4x4()
    m = M(*((p + q) / 2)) @ R
    A.add(cone(r, d.length, seg), c, m)


def wLegs(A, c, h, dx, z=0.0, r=0.012, toe=None):
    """Two thin bird legs from the ground to h, with three-toe feet."""
    for sx in (1, -1):
        A.add(cyl(r, r * 0.9, h, 4), c, M(sx * dx, h / 2, z))
        for a in (-0.5, 0, 0.5):
            t = toe or h * 0.12
            A.add(box(r * 1.2, r * 0.8, t), c, M(sx * dx + sin(a) * t / 2, r * 0.4, z + cos(a) * t / 2, 0, a, 0))


def wEyes(A, x, y, z, r=0.01, c=DARK):  # noqa: F821
    for sx in (1, -1):
        A.add(sphere(r, 4, 3), c, M(sx * x, y, z))


def wSub(fn, *a, **k):
    s = Asset("_", "_")  # noqa: F821
    fn(s, *a, **k)
    return s


def wPlace(A, sub, x, y, z, yaw=0.0, s=1.0, pitch=0.0, roll=0.0):
    _graft(A, sub, M(x, y, z, 0, yaw, 0) @ M(0, 0, 0, pitch, 0, roll, s, s, s))  # noqa: F821


def wLife(name, where, regions, months=None, species=None, sticker=None, group=None, hours=None):
    sp = name[5:] if species is None and name[5:] in _WSP else species
    st = sticker or (["w", *_WSP[sp]["sprite"]] if sp in _WSP else None)
    LIFE[name] = {"cls": "wildlife", "species": sp, "where": where, "regions": regions, "months": months,  # noqa: F821
                  "hours": hours, "weather": None, "group": group, "share": None, "sticker": st}


# --- birds -----------------------------------------------------------------------------------------------------------
def w_sarus(A):
    G, Gd, RED = "#a9adb0", "#80858a", "#c4392f"
    wLegs(A, "#c98f88", 0.76, 0.06, r=0.016, toe=0.09)  # pinkish legs, standing 1.58 m in all (up to 1.8 m)
    wE(A, G, 0, 0.93, 0, 0.17, 0.17, 0.36, p=0.1)
    wE(A, Gd, 0, 0.92, -0.32, 0.14, 0.12, 0.2, p=0.6)  # the drooping tertial "bustle"
    for sx in (1, -1):
        wE(A, "#5e6266", sx * 0.12, 0.92, -0.28, 0.04, 0.07, 0.16, p=0.5)  # dark primaries at the wing tips
    wT(A, G, [(0, 1.0, 0.24), (0, 1.2, 0.3), (0, 1.36, 0.32)], [0.065, 0.045, 0.04])
    wT(A, RED, [(0, 1.34, 0.32), (0, 1.5, 0.37)], [0.043, 0.045])  # bare red upper neck
    wE(A, RED, 0, 1.52, 0.4, 0.05, 0.05, 0.07)
    wE(A, "#c6c9c8", 0, 1.565, 0.39, 0.035, 0.018, 0.045)  # grey crown
    wS(A, "#5f6659", (0, 1.52, 0.45), (0, 1.48, 0.63), 0.022)
    wEyes(A, 0.035, 1.535, 0.44, 0.009, "#e0802a")


@asset("wild_sarus_crane", "wild", note="Sếu đầu đỏ: grey crane, bare red head and upper neck, pink legs, 1.58 m tall")
def wild_sarus_crane(A):
    w_sarus(A)


wLife("wild_sarus_crane", ["wetland", "field"], ["mekong"], [12, 1, 2, 3, 4, 5], group=[2, 12])


@asset("wild_crane_fly", "wild", note="Sếu đầu đỏ bay: sarus in flight at ~3 m, wings spread 2.4 m")
def wild_crane_fly(A):
    G, RED, Y = "#a9adb0", "#c4392f", 3.0
    wE(A, G, 0, Y, 0, 0.15, 0.15, 0.4)
    wT(A, G, [(0, Y + 0.02, 0.34), (0, Y + 0.05, 0.62)], [0.06, 0.04])
    wT(A, RED, [(0, Y + 0.05, 0.6), (0, Y + 0.06, 0.82)], [0.042, 0.042])
    wE(A, RED, 0, Y + 0.06, 0.86, 0.05, 0.045, 0.07)
    wS(A, "#5f6659", (0, Y + 0.06, 0.9), (0, Y + 0.04, 1.07), 0.02)
    for sx in (1, -1):  # legs trailing behind
        wT(A, "#c98f88", [(sx * 0.04, Y - 0.04, -0.3), (sx * 0.04, Y - 0.06, -0.95)], [0.016, 0.012], 4)
        inner = [(sx * 0.1, 0.22), (sx * 0.72, 0.16), (sx * 0.72, -0.24), (sx * 0.1, -0.26)]
        outer = [(sx * 0.72, 0.16), (sx * 1.1, 0.06), (sx * 1.22, -0.1), (sx * 0.72, -0.24)]
        m = M(0, Y, 0, 0, 0, sx * 0.12)
        A.add(prism(inner, 0.03, -0.015), G, m)
        A.add(prism(outer, 0.025, -0.0125), "#2a2c2e", m)  # black primaries
    A.add(prism([(-0.1, -0.35), (0.1, -0.35), (0, -0.5)], 0.02, -0.01), "#80858a", M(0, Y, 0))


wLife("wild_crane_fly", ["wetland", "field"], ["mekong"], [12, 1, 2, 3, 4, 5], species="sarus_crane",
      sticker=["w", "crane_fly", 0], group=[2, 12])


def w_wader(A, L, up, low, bill, leg, bill_L, legh, feed=False, spoon=False, upturn=0.0):
    """A small shorebird of length L (bill tip to tail), standing or feeding (body tipped, bill to the mud)."""
    s = L / 0.3
    p = 0.45 if feed else 0.0
    by = legh + 0.045 * s
    wLegs(A, leg, legh, 0.02 * s, r=0.005 * s, toe=0.025 * s)
    wE(A, low, 0, by, 0, 0.045 * s, 0.042 * s, 0.09 * s, p=p, seg=7, rings=4)
    wE(A, up, 0, by + 0.012 * s, -0.01 * s, 0.047 * s, 0.035 * s, 0.095 * s, p=p, seg=7, rings=4)
    hx, hy, hz = (0, by - 0.02 * s, 0.11 * s) if feed else (0, by + 0.05 * s, 0.085 * s)
    wE(A, up, hx, hy, hz, 0.026 * s, 0.026 * s, 0.03 * s, seg=6, rings=4)
    a = 1.0 if feed else -upturn  # bill pitch (down when feeding)
    tip = (0, hy - sin(a) * bill_L, hz + 0.02 * s + cos(a) * bill_L)
    wS(A, bill, (0, hy, hz + 0.02 * s), tip, 0.007 * s, 4)
    if spoon:
        wE(A, bill, *tip, 0.012 * s, 0.004 * s, 0.01 * s, p=a, seg=6, rings=3)
    wEyes(A, 0.018 * s, hy + 0.006 * s, hz + 0.012 * s, 0.004 * s)


def w_sandpiper(A, feed=False):
    w_wader(A, 0.15, "#8a8378", "#f2f0ea", "#1c1a18", "#2a2622", 0.022, 0.03, feed, spoon=True)


def w_greenshank(A, feed=False):
    w_wader(A, 0.31, "#9a9c98", "#f4f3ee", "#3a3a36", "#c9b24a", 0.06, 0.07, feed, upturn=0.12)


@asset("wild_sb_sandpiper", "wild", note="Rẽ mỏ thìa: tiny 15 cm sandpiper, winter grey-brown/white, spoon bill")
def wild_sb_sandpiper(A):
    w_sandpiper(A)


@asset("wild_nordmann", "wild", note="Choắt lớn mỏ vàng: 31 cm grey/white shorebird, yellow legs, upturned bill")
def wild_nordmann(A):
    w_greenshank(A)


@asset("wild_flock", "wild", note="Đàn chim lội: 7 small waders (sandpipers, greenshanks) feeding on a 1.6 m mud patch")
def wild_flock(A):
    A.add(cyl(1, 1, 0.02, 14), "#6e604e", M(0, 0.01, 0, 0, 0, 0, 0.8, 1, 0.55))  # wet mud
    sp_s, sp_f = wSub(w_sandpiper), wSub(w_sandpiper, True)
    gs_s, gs_f = wSub(w_greenshank), wSub(w_greenshank, True)
    for b, x, z, yaw in ((sp_f, -0.45, 0.1, 0.3), (sp_s, -0.2, -0.25, 1.2), (sp_f, 0.05, 0.25, -0.4), (gs_s, 0.35, -0.1, 0.6),
                         (gs_f, -0.05, -0.02, -1.0), (sp_f, 0.5, 0.28, 2.4), (gs_f, -0.55, -0.22, 0.9)):
        wPlace(A, b, x, 0.02, z, yaw)


for _n in ("wild_sb_sandpiper", "wild_nordmann"):
    wLife(_n, ["coast", "wetland"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], group=[1, 30])
wLife("wild_flock", ["coast", "wetland"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], species="sb_sandpiper",
      sticker=["w", "flock", 0], group=[1, 3])


@asset("wild_bf_spoonbill", "wild", note="Cò thìa: white spoonbill, black face and spatulate bill, 0.7 m long")
def wild_bf_spoonbill(A):
    Wt, K = "#f6f5f0", "#1c1a18"
    wLegs(A, K, 0.26, 0.04, r=0.011, toe=0.06)  # 60-78.5 cm long
    wE(A, Wt, 0, 0.36, 0, 0.11, 0.1, 0.2, p=0.15)
    wT(A, Wt, [(0, 0.4, 0.14), (0, 0.5, 0.18), (0, 0.56, 0.24)], [0.045, 0.035, 0.03])
    wE(A, Wt, 0, 0.58, 0.26, 0.04, 0.04, 0.045)
    wE(A, K, 0, 0.575, 0.295, 0.032, 0.03, 0.03)  # the black face
    A.add(box(0.025, 0.012, 0.17), K, M(0, 0.56, 0.38, 0.25, 0, 0))
    wE(A, K, 0, 0.535, 0.47, 0.03, 0.01, 0.035, p=0.25)  # spoon tip


wLife("wild_bf_spoonbill", ["wetland", "coast"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], group=[1, 20])


@asset("wild_pelican", "wild", note="Bồ nông chân xám: grey-white pelican, spotted pink bill and pouch, 1.4 m long")
def wild_pelican(A):
    Wt, G = "#d9d8d2", "#8f8f8c"
    wLegs(A, "#55524e", 0.28, 0.07, r=0.022, toe=0.1)  # 125-152 cm long
    wE(A, Wt, 0, 0.6, 0, 0.24, 0.26, 0.42, p=0.2)
    for sx in (1, -1):
        wE(A, "#4a4846", sx * 0.18, 0.6, -0.3, 0.05, 0.1, 0.22, p=0.4)  # dark primaries
    wE(A, G, 0, 0.55, -0.45, 0.1, 0.04, 0.12, p=-0.3)  # tail
    wT(A, Wt, [(0, 0.72, 0.3), (0, 0.9, 0.3), (0, 1.0, 0.36)], [0.08, 0.06, 0.055])
    wE(A, Wt, 0, 1.03, 0.4, 0.07, 0.065, 0.08)
    wE(A, G, 0, 1.08, 0.33, 0.04, 0.05, 0.07, p=-0.6)  # grey crest
    A.add(box(0.06, 0.03, 0.36), "#d6b48a", M(0, 1.02, 0.6, 0.2, 0, 0))  # upper mandible
    wE(A, "#c9a0a8", 0, 0.94, 0.56, 0.045, 0.07, 0.17, p=0.25)  # pouch
    for k in range(5):
        A.add(sphere(0.008, 4, 3), "#2c3f5a", M(0, 1.035 - k * 0.012, 0.48 + k * 0.05))  # the spots
    wEyes(A, 0.05, 1.05, 0.44, 0.012)


wLife("wild_pelican", ["wetland", "coast"], ["red_river"], [10, 11, 12, 1, 2, 3, 4], group=[1, 10])


@asset("wild_hornbill", "wild", note="Hồng hoàng: black-and-white hornbill, big yellow casque, on a fallen log, 1.2 m long")
def wild_hornbill(A):
    K, Wt, Y = "#1e1c1a", "#efe8cc", "#f0c22e"
    A.add(cyl(0.11, 0.12, 1.1, 7), "wood_dark", M(0, 0.11, 0, 0, 0, pi / 2))  # the log
    y = 0.22
    for sx in (1, -1):
        A.add(cyl(0.015, 0.015, 0.1, 4), "#3a3532", M(sx * 0.06, y + 0.05, 0.02))
    wE(A, K, 0, y + 0.3, -0.02, 0.17, 0.2, 0.26, p=-0.5)  # 95-130 cm long
    wE(A, Wt, 0, y + 0.17, 0.02, 0.12, 0.08, 0.14, p=-0.5)  # white belly
    for sx in (1, -1):
        wE(A, Wt, sx * 0.15, y + 0.33, -0.06, 0.03, 0.07, 0.16, p=-0.5)  # pale wing bar
    wT(A, Wt, [(0, y + 0.2, -0.2), (0, y - 0.05, -0.38), (0, y - 0.2, -0.5)], [0.07, 0.065, 0.06])  # white tail
    wT(A, K, [(0, y - 0.04, -0.37), (0, y - 0.1, -0.42)], [0.068, 0.067])  # its black band
    wT(A, Wt, [(0, y + 0.45, 0.08), (0, y + 0.58, 0.14)], [0.09, 0.075])  # yellowish-white neck
    wE(A, K, 0, y + 0.63, 0.18, 0.08, 0.08, 0.09)
    wS(A, Y, (0, y + 0.62, 0.24), (0, y + 0.48, 0.55), 0.06, 6)  # massive down-curved bill
    A.add(box(0.07, 0.09, 0.2), Y, M(0, y + 0.71, 0.3, 0.3, 0, 0), bev=0.02)  # the casque
    A.add(box(0.072, 0.03, 0.05), K, M(0, y + 0.74, 0.39, 0.3, 0, 0))
    wEyes(A, 0.07, y + 0.65, 0.22, 0.012, "#c0301e")


wLife("wild_hornbill", ["forest"], ["south_east"], group=[1, 2])


# --- reptiles, sea mammal, fish --------------------------------------------------------------------------------------
def w_turtle(A, L, shell, skin, beak=False, scute=None):
    s = L / 0.95
    for sx in (1, -1):
        wE(A, skin, sx * 0.42 * s, 0.07 * s, 0.12 * s, 0.26 * s, 0.025 * s, 0.1 * s, yw=sx * 0.6, seg=7, rings=4)  # front flippers
        wE(A, skin, sx * 0.25 * s, 0.05 * s, -0.4 * s, 0.12 * s, 0.025 * s, 0.07 * s, yw=-sx * 0.5, seg=6, rings=4)
    A.add(sphere(1, 12, 6, y0=0), shell, M(0, 0.07 * s, 0, 0, 0, 0, 0.36 * s, 0.17 * s, 0.48 * s))
    wE(A, "#d8c98c", 0, 0.07 * s, 0, 0.34 * s, 0.035 * s, 0.45 * s, seg=10, rings=4)  # plastron
    wE(A, skin, 0, 0.12 * s, 0.54 * s, 0.09 * s, 0.075 * s, 0.11 * s)
    if beak:
        wS(A, "#4a3a2a", (0, 0.11 * s, 0.6 * s), (0, 0.09 * s, 0.7 * s), 0.035 * s, 5)
    wEyes(A, 0.07 * s, 0.14 * s, 0.6 * s, 0.012 * s)
    if scute:
        rnd = _wrand.Random(L)
        for x, z in ((0, 0.25), (0, 0), (0, -0.24), (0.18, 0.14), (-0.18, 0.14), (0.19, -0.12), (-0.19, -0.12)):
            y = 0.07 * s + 0.17 * s * (1 - (x / 0.36) ** 2 - (z / 0.48) ** 2) ** 0.5
            wE(A, rnd.choice(scute), x * s, y - 0.005, z * s, 0.1 * s, 0.015 * s, 0.11 * s, seg=6, rings=3)


@asset("wild_green_turtle", "wild", note="Vích: green sea turtle on the sand, olive-brown shell, 0.95 m carapace")
def wild_green_turtle(A):
    w_turtle(A, 0.95, "#5f6238", "#7a7558", scute=["#6e6a3c", "#55582f"])  # carapace 78-112 cm


wLife("wild_green_turtle", ["coast", "sea", "island"], ["south_east"], [4, 5, 6, 7, 8, 9, 10], hours=[20, 4], group=[1, 1])


@asset("wild_hawksbill", "wild", note="Đồi mồi: hawksbill turtle, amber tortoiseshell scutes, hooked beak, 0.85 m")
def wild_hawksbill(A):
    w_turtle(A, 0.85, "#7a4a22", "#8a6a48", beak=True, scute=["#b07a34", "#5a3418", "#c8923e"])


wLife("wild_hawksbill", ["sea", "coast", "island"], ["south_east"], group=[1, 1])


@asset("wild_siamese_croc", "wild", note="Cá sấu Xiêm: olive-green crocodile resting, broad snout, bony crest, 3.0 m")
def wild_siamese_croc(A):
    C, P = "#4c5636", "#a8a47a"
    wE(A, C, 0, 0.2, 0.05, 0.3, 0.16, 0.62, seg=10, rings=5)  # typically 2-3 m
    wE(A, P, 0, 0.12, 0.05, 0.27, 0.08, 0.58, seg=8, rings=4)
    wT(A, C, [(0, 0.2, -0.5), (0.05, 0.15, -0.9), (0.15, 0.1, -1.3), (0.28, 0.07, -1.55)], [0.2, 0.15, 0.09, 0.03], 6)
    for k in range(6):  # the tail's twin scute crest
        z = -0.55 - k * 0.17
        for sx in (1, -1):
            A.add(box(0.03, 0.05, 0.08), C, M(sx * 0.05 + 0.03 * k * k / 12, 0.33 - k * 0.04, z))
    secs = []
    for z, w, h, y in ((0.6, 0.3, 0.2, 0.2), (0.85, 0.27, 0.16, 0.17), (1.15, 0.22, 0.11, 0.13), (1.45, 0.16, 0.08, 0.11)):
        secs.append([(-w / 2, y - h / 2, z), (w / 2, y - h / 2, z), (w / 2, y + h / 2, z), (-w / 2, y + h / 2, z)])
    A.add(loft(secs), C)
    for sx in (1, -1):
        wE(A, C, sx * 0.08, 0.29, 0.85, 0.04, 0.03, 0.05)  # eye bumps
        A.add(sphere(0.015, 4, 3), "#c8b04a", M(sx * 0.1, 0.3, 0.87))
        A.add(box(0.05, 0.05, 0.05), C, M(sx * 0.07, 0.3, 0.68))  # the bony crest behind the head
        for z, a in ((0.38, 0.4), (-0.3, -0.3)):  # splayed legs
            wT(A, C, [(sx * 0.22, 0.17, z), (sx * 0.42, 0.12, z + a * 0.3), (sx * 0.45, 0.02, z + a * 0.4)], [0.06, 0.05, 0.045], 5)
            wE(A, C, sx * 0.47, 0.02, z + a * 0.45, 0.07, 0.02, 0.06, seg=6, rings=3)


wLife("wild_siamese_croc", ["river", "wetland"], ["south_east"], group=[1, 2])


@asset("wild_dugong", "wild", note="Bò biển: grey dugong resting on the seagrass, fluked tail, 2.7 m")
def wild_dugong(A):
    G = "#8a8580"
    pts = [(0, 0.3, z) for z in (1.15, 0.9, 0.5, 0.0, -0.5, -0.9, -1.2)]
    pts[0] = (0, 0.2, 1.25)
    wT(A, G, pts, [0.12, 0.24, 0.33, 0.34, 0.25, 0.14, 0.08], 10)  # 2.4-3 m
    wE(A, "#a9a49c", 0, 0.16, 1.2, 0.13, 0.1, 0.1, p=0.6)  # down-turned snout disc
    A.add(prism([(0, -1.15), (0.5, -1.45), (0.4, -1.5), (0, -1.35), (-0.4, -1.5), (-0.5, -1.45)], 0.04, -0.02), G, M(0, 0.3, 0))
    for sx in (1, -1):
        wE(A, G, sx * 0.33, 0.18, 0.55, 0.16, 0.03, 0.08, yw=sx * 0.7, seg=6, rings=3)
    wEyes(A, 0.11, 0.33, 1.0, 0.012)
    for x, z in ((-0.6, 0.6), (0.7, -0.3), (-0.5, -0.9), (0.55, 1.1)):  # seagrass tufts
        for k in range(3):
            A.add(box(0.03, 0.25, 0.01), "#5d7a3a", M(x + k * 0.05, 0.12, z, 0.2 * (k - 1), k, 0))


wLife("wild_dugong", ["sea", "island"], ["mekong", "south_east"], group=[1, 2])


def w_fish(A, L, back, belly, fin, spot=None, stripes=None, deep=1.0):
    s = L / 0.16
    wE(A, belly, 0, 0, 0, 0.022 * s, 0.035 * s * deep, 0.08 * s, seg=7, rings=4)
    wE(A, back, 0, 0.012 * s * deep, -0.002 * s, 0.021 * s, 0.026 * s * deep, 0.077 * s, seg=7, rings=4)
    A.add(cone(0.035 * s * deep, 0.05 * s, 4), fin, M(0, 0, -0.095 * s, pi / 2, 0, 0, 0.12, 1, 1))  # tail fan
    A.add(cone(0.016 * s * deep, 0.03 * s, 4), fin, M(0, 0.035 * s * deep, -0.005 * s, -0.4, 0, 0, 0.15, 1, 1))  # dorsal fin
    if spot:
        A.add(sphere(0.009 * s, 5, 3), spot, M(0, 0.004 * s, -0.07 * s, 0, 0, 0, 1.4, 1, 1))
    for k, c in enumerate(stripes or ()):
        A.add(sphere(1, 6, 3), c, M(0, 0, 0.03 * s - k * 0.04 * s, 0, 0, 0, 0.024 * s, 0.033 * s * deep, 0.008 * s))
    wEyes(A, 0.016 * s, 0.008 * s, 0.06 * s, 0.006 * s)


def w_calinh(A):
    w_fish(A, 0.16, "#7d8a86", "#d6dcdc", "#b7a98a", spot="#2a2a2a")  # max ~20 cm (FishBase)


@asset("wild_ca_linh", "wild", note="Cá linh: one 16 cm silver mud carp at y 0.2 (shallow flood water), dark tail spot")
def wild_ca_linh(A):
    wPlace(A, wSub(w_calinh), 0, 0.2, 0)


@asset("wild_fishes", "wild", note="Đàn cá linh: a shoal of 8 cá linh at y≈0.2 in shallow flood water, ~0.8 m across")
def wild_fishes(A):
    f, rnd = wSub(w_calinh), _wrand.Random(7)
    for k in range(8):
        a = k * 2.4
        wPlace(A, f, sin(a) * 0.12 * (1 + k % 3), 0.17 + rnd.uniform(0, 0.07), cos(a) * 0.1 * (1 + k % 3), rnd.uniform(-0.3, 0.3),
               rnd.uniform(0.85, 1.1))


for _n in ("wild_ca_linh", "wild_fishes"):
    wLife(_n, ["river", "wetland"], ["mekong"], [7, 8, 9, 10, 11, 12], species="ca_linh",
          sticker=["w", "fishes", 0], group=[1, 1] if _n == "wild_fishes" else [20, 500])


# --- primates --------------------------------------------------------------------------------------------------------
def w_primate(A, P, hb=0.6, tail=0.8, perch="rock"):
    """A langur / douc sitting on a rock or stump (h0 high), shins hanging over its front, tail down behind.
    P: colours body, chest, thigh, shank, uparm, forearm, hand, head, face, tail (+ cap, cheek, crest, ring, lips)."""
    s, h0 = hb / 0.6, 0.32
    if perch == "rock":
        wE(A, "#9c988e", 0, h0 / 2, -0.02, 0.24, h0 / 2 + 0.01, 0.2, seg=7, rings=4)  # limestone
    else:
        A.add(cyl(0.16, 0.19, h0, 8), "wood_dark", M(0, h0 / 2, -0.02))
    y = h0 + 0.01
    wE(A, P["thigh"], 0, y + 0.08 * s, -0.03 * s, 0.15 * s, 0.1 * s, 0.13 * s)  # rump on the seat
    wE(A, P["body"], 0, y + 0.25 * s, -0.01 * s, 0.12 * s, 0.17 * s, 0.1 * s, p=0.12)
    wE(A, P.get("chest", P["body"]), 0, y + 0.25 * s, 0.05 * s, 0.09 * s, 0.13 * s, 0.06 * s, p=0.12)
    for sx in (1, -1):
        kn = (sx * 0.08 * s, y + 0.07 * s, 0.17 * s)
        wT(A, P["thigh"], [(sx * 0.08 * s, y + 0.08 * s, 0.0), kn], 0.06 * s)
        ft = (sx * 0.085 * s, y - 0.17 * s, 0.2 * s)
        wT(A, P["shank"], [kn, ft], [0.04 * s, 0.032 * s])
        wE(A, P["hand"], ft[0], ft[1] - 0.01 * s, ft[2] + 0.02 * s, 0.03 * s, 0.02 * s, 0.05 * s)
        sh, el = (sx * 0.12 * s, y + 0.37 * s, 0.02 * s), (sx * 0.15 * s, y + 0.2 * s, 0.07 * s)
        hd = (sx * 0.1 * s, y + 0.12 * s, 0.19 * s)
        wT(A, P["uparm"], [sh, el], [0.04 * s, 0.035 * s])
        wT(A, P["forearm"], [el, hd], [0.035 * s, 0.03 * s])
        wE(A, P["hand"], *hd, 0.028 * s)
    hy, hz = y + 0.5 * s, 0.05 * s
    wE(A, P["head"], 0, hy, hz, 0.08 * s, 0.085 * s, 0.075 * s)
    if P.get("cap"):
        wE(A, P["cap"], 0, hy + 0.035 * s, hz - 0.01 * s, 0.078 * s, 0.05 * s, 0.07 * s)
    if P.get("crest"):
        wS(A, P["crest"], (0, hy + 0.06 * s, hz - 0.01 * s), (0, hy + 0.13 * s, hz - 0.03 * s), 0.03 * s, 5)
    if P.get("cheek"):
        for sx in (1, -1):
            wT(A, P["cheek"], [(sx * 0.06 * s, hy - 0.02 * s, hz + 0.04 * s), (sx * 0.08 * s, hy, hz - 0.01 * s),
                               (sx * 0.06 * s, hy - 0.08 * s, hz - 0.04 * s)], [0.02 * s, 0.022 * s, 0.012 * s], 4)
    wE(A, P["face"], 0, hy - 0.01 * s, hz + 0.06 * s, 0.05 * s, 0.055 * s, 0.03 * s)
    if P.get("ring"):
        for sx in (1, -1):
            A.add(sphere(0.016 * s, 6, 3), P["ring"], M(sx * 0.022 * s, hy + 0.005 * s, hz + 0.08 * s, 0, 0, 0, 1, 1, 0.4))
    if P.get("lips"):
        A.add(sphere(0.014 * s, 6, 3), P["lips"], M(0, hy - 0.04 * s, hz + 0.085 * s, 0, 0, 0, 1.3, 0.7, 0.6))
    wEyes(A, 0.022 * s, hy + 0.005 * s, hz + 0.088 * s, 0.008 * s)
    if P.get("beard"):
        wE(A, P["beard"], 0, hy - 0.06 * s, hz + 0.05 * s, 0.05 * s, 0.03 * s, 0.03 * s)
    t = tail * s
    wT(A, P["tail"], [(0, y + 0.06 * s, -0.12 * s), (0.02, y - 0.05, -0.27), (0.05, 0.05, -0.32), (0.05 + t * 0.35, 0.02, -0.32 - t * 0.3)],
       [0.03 * s, 0.028 * s, 0.026 * s, 0.022 * s], 5)


DOUC_RS = dict(body="#8d9096", chest="#a7a9ac", thigh="#26221f", shank="#7a2420", uparm="#8d9096", forearm="#f1eee6",
               hand="#1e1c1a", head="#a7a9ac", cap="#26221f", face="#e0b04a", tail="#f1eee6", beard="#f6f3ec")


@asset("wild_rs_douc", "wild", note="Chà vá chân nâu: grey douc, maroon shins, white forearms, golden face, on a stump")
def wild_rs_douc(A):
    w_primate(A, DOUC_RS, 0.65, 0.65, "stump")  # head-body 61-76 cm, tail 56-76 cm


@asset("wild_bs_douc", "wild", note="Chà vá chân đen: grey back, black limbs, blue face with yellow eye-rings, on a stump")
def wild_bs_douc(A):
    w_primate(A, dict(body="#5a5c60", chest="#b8babb", thigh="#1e1c1a", shank="#1e1c1a", uparm="#1e1c1a", forearm="#1e1c1a",
                      hand="#1e1c1a", head="#5a5c60", cap="#151413", face="#7fa3bf", ring="#e6c44a", tail="#3a3a3c",
                      beard="#f2efe6"), 0.53, 0.69, "stump")  # head-body ~50-56 cm, tail ~69 cm


@asset("wild_delacour_langur", "wild", note="Voọc mông trắng: black langur with white 'shorts', pointed crest, on limestone")
def wild_delacour_langur(A):
    K = "#1c1a18"
    w_primate(A, dict(body=K, thigh="#f2efe8", shank=K, uparm=K, forearm=K, hand=K, head=K, face="#3a3632", tail=K, crest=K),
              0.6, 0.85)  # head-body 57-62 cm, tail 82-88 cm


@asset("wild_catba_langur", "wild", note="Voọc Cát Bà: dark brown langur, golden-white head and shoulders, on limestone")
def wild_catba_langur(A):
    B, G = "#2e2622", "#e8d79a"
    w_primate(A, dict(body=B, chest=G, thigh=B, shank=B, uparm=G, forearm=B, hand=B, head=G, face="#3a3230", tail=B, crest=G),
              0.55, 0.8)


@asset("wild_hatinh_langur", "wild", note="Voọc Hà Tĩnh: black langur, white cheek band past the ears to the neck, on limestone")
def wild_hatinh_langur(A):
    K = "#1c1a18"
    w_primate(A, dict(body=K, thigh=K, shank=K, uparm=K, forearm=K, hand=K, head=K, face="#3a3632", tail=K, crest=K,
                      cheek="#f2efe6"), 0.58, 0.82)


@asset("wild_snub_monkey", "wild", note="Voọc mũi hếch: black back, cream front, blue face, pink lips, on a stump")
def wild_snub_monkey(A):
    K, Cr = "#24221f", "#ece4d2"
    w_primate(A, dict(body=K, chest=Cr, thigh=Cr, shank=K, uparm=K, forearm=Cr, hand=K, head=K, face="#a8c6d8", lips="#d98a8a",
                      tail=K), 0.58, 0.8, "stump")  # head-body 51-65 cm, tail 66-92 cm


@asset("wild_gibbon", "wild", note="Vượn đen má vàng: black male gibbon, golden cheeks, upright with long arms raised, 0.8 m")
def wild_gibbon(A):
    K, G = "#1c1a18", "#e2b866"
    for sx in (1, -1):  # bipedal walk, arms up for balance; head-body 60-75 cm, no tail
        wT(A, K, [(sx * 0.07, 0.36, -0.02), (sx * 0.1, 0.2, 0.06), (sx * 0.09, 0.04, 0.0)], [0.045, 0.04, 0.035])
        wE(A, K, sx * 0.09, 0.02, 0.05, 0.035, 0.02, 0.07)
        wT(A, K, [(sx * 0.12, 0.66, 0.0), (sx * 0.32, 0.8, 0.02), (sx * 0.45, 1.02, 0.05), (sx * 0.5, 1.22, 0.08)],
           [0.04, 0.035, 0.03, 0.025])
        wE(A, K, sx * 0.51, 1.27, 0.08, 0.03, 0.05, 0.025)
    wE(A, K, 0, 0.42, 0, 0.11, 0.09, 0.09)
    wE(A, K, 0, 0.56, 0.01, 0.12, 0.15, 0.09)
    wE(A, K, 0, 0.8, 0.03, 0.08, 0.085, 0.075)
    for sx in (1, -1):
        wE(A, G, sx * 0.055, 0.78, 0.07, 0.03, 0.045, 0.03)  # golden cheeks
    wE(A, "#3a3230", 0, 0.78, 0.09, 0.035, 0.04, 0.02)
    wEyes(A, 0.02, 0.8, 0.105, 0.008)


@asset("wild_macaque", "wild", note="Khỉ đuôi dài: grey-brown macaque on all fours, long arched tail, 0.45 m body")
def wild_macaque(A):
    C, F = "#8a7a62", "#d6a890"
    for sx in (1, -1):  # head-body 38-55 cm, tail longer than the body
        for z in (0.15, -0.13):
            wT(A, C, [(sx * 0.07, 0.28, z), (sx * 0.075, 0.14, z + 0.02), (sx * 0.07, 0.02, z + 0.03)], [0.035, 0.03, 0.025])
            wE(A, "#3a3028", sx * 0.07, 0.015, z + 0.05, 0.025, 0.015, 0.04)
    wE(A, C, 0, 0.33, 0.0, 0.1, 0.1, 0.22, p=0.1)
    wE(A, C, 0, 0.42, 0.25, 0.07, 0.07, 0.065)
    wE(A, "#a8987e", 0, 0.41, 0.26, 0.085, 0.06, 0.04)  # cheek whiskers
    wE(A, F, 0, 0.41, 0.31, 0.04, 0.045, 0.025)
    wEyes(A, 0.018, 0.425, 0.325, 0.007)
    wT(A, C, [(0, 0.36, -0.2), (0, 0.5, -0.35), (0, 0.48, -0.55), (0, 0.3, -0.62)], [0.025, 0.022, 0.02, 0.015], 4)


for _n, _r, _w in (("wild_rs_douc", ["central_coast"], ["forest"]), ("wild_bs_douc", ["highlands", "south_east"], ["forest"]),
                   ("wild_delacour_langur", ["red_river"], ["forest"]), ("wild_catba_langur", ["red_river"], ["forest", "island"]),
                   ("wild_hatinh_langur", ["central_coast"], ["forest"]), ("wild_snub_monkey", ["north_mountains"], ["forest"]),
                   ("wild_gibbon", ["south_east"], ["forest"]), ("wild_macaque", ["south_east"], ["forest", "coast"])):
    wLife(_n, _w, _r, hours=[5, 19], group=[1, 12])


# --- large mammals ---------------------------------------------------------------------------------------------------
@asset("wild_elephant", "wild", note="Voi châu Á: grey Asian elephant, twin-domed head, small ears, short tusks, 2.75 m")
def wild_elephant(A):
    G = "#7d7975"
    for x in (0.38, -0.38):  # shoulder 2.4-2.75 m
        for z in (0.7, -0.75):
            A.add(cyl(0.21, 0.23, 1.35, 8), G, M(x, 0.68, z))
            A.add(cyl(0.24, 0.25, 0.08, 8), "#9a948a", M(x, 0.04, z))
    wE(A, G, 0, 1.68, -0.05, 0.66, 0.7, 1.2, seg=10, rings=6)
    wE(A, G, 0, 2.15, 0.25, 0.55, 0.45, 0.65, seg=8, rings=5)  # shoulders
    wE(A, G, 0, 2.2, 1.05, 0.45, 0.5, 0.42, seg=9, rings=5)
    for sx in (1, -1):
        wE(A, G, sx * 0.16, 2.58, 1.0, 0.2, 0.17, 0.2, seg=7, rings=4)  # the twin domes
        wE(A, "#736f6b", sx * 0.47, 2.15, 0.85, 0.06, 0.4, 0.33, yw=-sx * 0.3, seg=8, rings=4)  # small ears
        wS(A, "#ece4cc", (sx * 0.18, 1.82, 1.35), (sx * 0.2, 1.6, 1.68), 0.055, 6)  # short tusks
        A.add(sphere(0.025, 4, 3), DARK, M(sx * 0.33, 2.27, 1.36))  # noqa: F821
    wT(A, G, [(0, 1.95, 1.4), (0, 1.5, 1.6), (0, 0.9, 1.62), (0, 0.45, 1.6), (0, 0.32, 1.72)], [0.2, 0.17, 0.12, 0.08, 0.06], 8)
    wT(A, G, [(0, 1.9, -1.2), (0, 1.4, -1.3), (0, 1.0, -1.28)], [0.05, 0.035, 0.03], 4)


wLife("wild_elephant", ["forest", "highland"], ["highlands", "south_east"], group=[1, 8])


@asset("wild_gaur", "wild", note="Bò tót: dark brown gaur, white stockings, dorsal ridge, pale brow, curved horns, 1.85 m")
def wild_gaur(A):
    C, St = "#2a1d16", "#ebe3cc"
    for x in (0.25, -0.25):  # shoulder 1.7-2.2 m
        for z in (0.75, -0.8):
            wT(A, C, [(x, 1.05, z), (x, 0.5, z)], [0.12, 0.08], 6)
            wT(A, St, [(x, 0.5, z), (x, 0.03, z)], [0.08, 0.065], 6)
            A.add(cyl(0.07, 0.075, 0.06, 6), "#1a1612", M(x, 0.03, z))
    wE(A, C, 0, 1.22, -0.05, 0.42, 0.46, 1.05, seg=10, rings=6)
    wE(A, C, 0, 1.55, 0.35, 0.26, 0.32, 0.55, seg=8, rings=5)  # the high dorsal ridge
    hm = M(0, 1.3, 1.15, 0.7, 0, 0)
    A.add(capsule(0.2, 0.32, 8, 4), C, hm)
    wE(A, "#6a6860", 0, 1.12, 1.34, 0.15, 0.13, 0.14)  # greyish muzzle
    wE(A, "#b8a978", 0, 1.48, 1.2, 0.16, 0.1, 0.1)  # pale forehead
    wE(A, C, 0, 1.0, 1.05, 0.12, 0.22, 0.14)  # dewlap
    for sx in (1, -1):
        wT(A, "#cfc4a0", [(sx * 0.13, 1.52, 1.17), (sx * 0.33, 1.58, 1.15), (sx * 0.36, 1.76, 1.13), (sx * 0.27, 1.86, 1.12)],
           [0.06, 0.05, 0.035, 0.012], 5)
        wE(A, C, sx * 0.24, 1.42, 1.08, 0.1, 0.05, 0.07, rl=sx * 0.4)
        A.add(sphere(0.022, 4, 3), "#1a1612", M(sx * 0.15, 1.4, 1.28))
    wT(A, C, [(0, 1.45, -1.05), (0, 1.0, -1.15), (0, 0.65, -1.15)], [0.04, 0.03, 0.06], 4)


wLife("wild_gaur", ["forest", "highland"], ["south_east", "highlands"], group=[1, 10])


@asset("wild_saola", "wild", note="Sao la: chocolate-brown forest bovid, long straight parallel horns, white face marks, 0.84 m")
def wild_saola(A):
    C, Wt = "#4a2e1e", "#f0ece2"
    for x in (0.1, -0.1):  # shoulder 84 cm, head-body 150 cm
        for z in (0.45, -0.45):
            wT(A, C, [(x, 0.6, z), (x, 0.25, z + 0.02), (x, 0.03, z)], [0.05, 0.03, 0.025], 5)
            A.add(cyl(0.028, 0.03, 0.05, 5), "#1a1410", M(x, 0.025, z))
    wE(A, C, 0, 0.66, 0, 0.18, 0.21, 0.6, seg=9, rings=5)
    wE(A, "#7a5a40", 0, 0.55, 0.0, 0.15, 0.1, 0.5)  # paler belly
    A.add(box(0.03, 0.02, 1.0), "#1a1410", M(0, 0.86, -0.02))  # black dorsal stripe
    wT(A, C, [(0, 0.75, 0.48), (0, 0.85, 0.66)], [0.1, 0.08], 6)
    wE(A, C, 0, 0.88, 0.78, 0.08, 0.08, 0.14, p=0.5)
    wE(A, Wt, 0, 0.72, 0.62, 0.075, 0.06, 0.05)  # white throat
    for sx in (1, -1):
        wE(A, Wt, sx * 0.065, 0.92, 0.8, 0.012, 0.022, 0.04, p=0.5)  # white spot above the eye
        wE(A, Wt, sx * 0.06, 0.83, 0.86, 0.015, 0.03, 0.035, p=0.5)  # white cheek / muzzle mark
        wE(A, Wt, sx * 0.09, 0.78, 0.6, 0.015, 0.05, 0.05)  # neck-side patch
        wS(A, "#2a2420", (sx * 0.035, 0.95, 0.72), (sx * 0.04, 1.27, 0.48), 0.018, 5)  # 35-50 cm parallel horns
        wE(A, C, sx * 0.09, 0.93, 0.7, 0.06, 0.03, 0.03, rl=sx * 0.3)
        A.add(sphere(0.015, 4, 3), "#100c0a", M(sx * 0.07, 0.9, 0.82))
    for k, c in enumerate((C, Wt, "#1a1410")):  # tail banded brown / white / black
        wT(A, c, [(0, 0.78 - k * 0.07, -0.6 - k * 0.01), (0, 0.71 - k * 0.07, -0.61 - k * 0.01)], 0.025, 4)


wLife("wild_saola", ["forest"], ["central_coast"], group=[1, 2])


@asset("wild_otter", "wild", note="Rái cá lông mũi: dark brown otter, white chin and throat, on a riverbank, 1.1 m")
def wild_otter(A):
    C = "#4a3626"
    wT(A, C, [(0, 0.15, -0.3), (0, 0.17, -0.05), (0, 0.19, 0.2), (0, 0.25, 0.33)], [0.08, 0.1, 0.09, 0.06], 8)  # 50-82 cm
    wE(A, C, 0, 0.29, 0.4, 0.065, 0.055, 0.08)
    wE(A, "#efe8dc", 0, 0.23, 0.38, 0.05, 0.035, 0.06)  # white chin / throat
    wE(A, "#3a2a1e", 0, 0.29, 0.47, 0.03, 0.025, 0.02)
    wEyes(A, 0.035, 0.31, 0.45, 0.008)
    for sx in (1, -1):
        A.add(sphere(0.015, 4, 3), C, M(sx * 0.055, 0.33, 0.36))
        for z in (0.18, -0.2):
            wT(A, C, [(sx * 0.06, 0.14, z), (sx * 0.065, 0.02, z + 0.02)], [0.03, 0.025], 4)
            wE(A, C, sx * 0.065, 0.012, z + 0.04, 0.03, 0.012, 0.04, seg=6, rings=3)
    wT(A, C, [(0, 0.15, -0.32), (0, 0.08, -0.5), (0.05, 0.03, -0.72)], [0.06, 0.035, 0.012], 5)  # tail 35-50 cm


wLife("wild_otter", ["river", "wetland", "forest"], ["mekong"], hours=[17, 7], group=[1, 4])


# --- everyday birds and fish (not wildlife.json species) ------------------------------------------------------------
@asset("wild_heron", "wild", note="Diệc xám: grey heron standing, white neck, black eye stripe and plume, 0.95 m")
def wild_heron(A):
    G, Wt, K = "#8e9498", "#f0f0ea", "#1e1e20"
    wLegs(A, "#a8924a", 0.42, 0.045, r=0.012, toe=0.08)  # 84-102 cm long, up to 1 m tall
    wE(A, G, 0, 0.56, -0.02, 0.12, 0.12, 0.22, p=0.5)
    wE(A, "#3a3c40", 0, 0.52, -0.2, 0.08, 0.05, 0.1, p=0.6)  # dark flight feathers
    wT(A, Wt, [(0, 0.62, 0.12), (0, 0.72, 0.2), (0, 0.8, 0.16), (0, 0.88, 0.2)], [0.045, 0.035, 0.032, 0.03])
    for k in range(4):
        A.add(sphere(0.012, 4, 3), K, M(0, 0.68 + k * 0.05, 0.2 + 0.03 * (k % 2), 0, 0, 0, 0.8, 1.5, 0.8))  # neck streaks
    wE(A, Wt, 0, 0.92, 0.23, 0.04, 0.04, 0.05)
    for sx in (1, -1):
        wT(A, K, [(sx * 0.025, 0.93, 0.25), (sx * 0.025, 0.95, 0.19), (sx * 0.01, 0.93, 0.08)], [0.01, 0.012, 0.006], 4)  # eye stripe → plume
    wS(A, "#e0b030", (0, 0.92, 0.27), (0, 0.9, 0.42), 0.017, 5)
    wEyes(A, 0.03, 0.935, 0.26, 0.007, "#e8d040")


wLife("wild_heron", ["wetland", "field", "river"], None, group=[1, 3])


@asset("wild_stork", "wild", note="Cò nhạn (Asian openbill): grey-white stork, black wings/tail, gaping bill, 0.85 m")
def wild_stork(A):
    Wt, K = "#e6e4dc", "#1c1c1e"
    wLegs(A, "#c99a92", 0.38, 0.05, r=0.013, toe=0.08)  # 81 cm long
    wE(A, Wt, 0, 0.53, 0, 0.13, 0.13, 0.24, p=0.25)
    for sx in (1, -1):
        wE(A, K, sx * 0.1, 0.53, -0.08, 0.05, 0.1, 0.22, p=0.3)  # black wings
    wE(A, K, 0, 0.47, -0.25, 0.08, 0.03, 0.08, p=0.4)
    wT(A, Wt, [(0, 0.6, 0.17), (0, 0.72, 0.21), (0, 0.78, 0.24)], [0.055, 0.045, 0.04])
    wE(A, Wt, 0, 0.8, 0.27, 0.045, 0.045, 0.055)
    wS(A, "#8a8470", (0, 0.81, 0.31), (0, 0.76, 0.5), 0.022, 5)  # upper mandible
    wS(A, "#7a7462", (0, 0.78, 0.31), (0, 0.745, 0.49), 0.016, 5)  # lower one, the gap between
    wEyes(A, 0.035, 0.815, 0.29, 0.008)


wLife("wild_stork", ["wetland", "field"], ["mekong", "south_east"], group=[1, 20])


def w_cattle_egret(A, feed=False):
    Wt = "#f8f7f2"
    p = 0.5 if feed else 0.15
    wLegs(A, "#4a4a3a", 0.2, 0.03, r=0.008, toe=0.05)  # 46-56 cm long
    A.add(sphere(1, 7, 4), Wt, M(0, 0.28, 0, p, 0, 0, 0.08, 0.08, 0.15))
    A.add(sphere(1, 6, 3), "#e8c890", M(0, 0.31, 0.02, p, 0, 0, 0.06, 0.05, 0.08))  # buff back plumes
    hy, hz = (0.25, 0.2) if feed else (0.42, 0.13)
    wT(A, Wt, [(0, 0.32, 0.09), (0, hy - 0.02, hz)], [0.04, 0.03])
    wE(A, "#eed8a0", 0, hy, hz + 0.01, 0.035, 0.035, 0.04)  # buff crown
    a = 0.9 if feed else 0.1
    wS(A, "#e8c030", (0, hy, hz + 0.04), (0, hy - sin(a) * 0.07, hz + 0.04 + cos(a) * 0.07), 0.012, 4)
    wEyes(A, 0.022, hy + 0.008, hz + 0.03, 0.006)


@asset("wild_egret_flock", "wild", note="Đàn cò: 6 white cattle egrets standing and feeding on a 1.8 m field patch")
def wild_egret_flock(A):
    A.add(cyl(1, 1, 0.02, 14), "#7d8a4c", M(0, 0.01, 0, 0, 0, 0, 0.9, 1, 0.65))  # grassy field patch
    st, fd = wSub(w_cattle_egret), wSub(w_cattle_egret, True)
    for b, x, z, yaw in ((st, -0.5, 0.1, 0.3), (fd, -0.1, 0.35, -0.5), (st, 0.3, -0.2, 0.9), (fd, 0.6, 0.2, 2.0),
                         (fd, -0.3, -0.35, 1.4), (st, 0.15, 0.1, -1.2)):
        wPlace(A, b, x, 0.02, z, yaw)


wLife("wild_egret_flock", ["field", "wetland"], None, group=[1, 4])


def w_flyer(A, span, body, under, wing_poly, tail_poly, face=None):
    """A small bird in flight at the origin: span metres tip to tip; wing/tail polygons in a unit plan (x, z)."""
    s = span / 0.33
    wE(A, body, 0, 0, 0, 0.012 * s, 0.012 * s, 0.045 * s, seg=6, rings=4)
    wE(A, under, 0, -0.004 * s, 0.01 * s, 0.01 * s, 0.009 * s, 0.03 * s, seg=6, rings=3)
    if face:
        wE(A, face, 0, 0, 0.04 * s, 0.009 * s, 0.009 * s, 0.01 * s, seg=5, rings=3)
    for sx in (1, -1):
        A.add(prism([(sx * x * s, z * s) for x, z in wing_poly], 0.003 * s, -0.0015 * s), body, M(0, 0, 0, 0, 0, sx * 0.15))
    A.add(prism([(x * s, z * s) for x, z in tail_poly], 0.002 * s, -0.001 * s), body)


def w_swallow(A):  # 17-19 cm, wingspan 32-34 cm
    w_flyer(A, 0.33, "#1f2c4a", "#e8d8b8", [(0.008, 0.02), (0.09, 0.01), (0.165, -0.03), (0.08, -0.025), (0.008, -0.015)],
            [(-0.012, -0.04), (0.012, -0.04), (0.025, -0.11), (0.008, -0.06), (0, -0.065), (-0.008, -0.06), (-0.025, -0.11)],
            face="#b8582e")


def w_swift(A):  # ~12 cm, scythe wings
    w_flyer(A, 0.3, "#2e2a26", "#4a4440", [(0.006, 0.015), (0.08, 0.02), (0.15, -0.01), (0.16, -0.025), (0.08, -0.005), (0.006, -0.012)],
            [(-0.01, -0.035), (0.01, -0.035), (0.014, -0.06), (0, -0.05), (-0.014, -0.06)])


def w_flight_flock(A, bird, n, seed):
    b, rnd = wSub(bird), _wrand.Random(seed)
    for k in range(n):
        a = k * 2.4 + rnd.uniform(-0.3, 0.3)
        wPlace(A, b, sin(a) * rnd.uniform(0.4, 1.6), rnd.uniform(2.0, 4.0), cos(a) * rnd.uniform(0.4, 1.4), rnd.uniform(-0.6, 0.6),
               pitch=rnd.uniform(-0.15, 0.15), roll=rnd.uniform(-0.5, 0.5))


@asset("wild_swallow_flock", "wild", note="Đàn chim én: 6 barn swallows in flight at 2-4 m (no base; origin on the ground)")
def wild_swallow_flock(A):
    w_flight_flock(A, w_swallow, 6, 3)


@asset("wild_swift_flock", "wild", note="Đàn chim yến: 7 swiftlets in flight at 2-4 m, scythe wings (no base; origin on the ground)")
def wild_swift_flock(A):
    w_flight_flock(A, w_swift, 7, 5)


wLife("wild_swallow_flock", ["field", "village", "wetland", "river"], None, [9, 10, 11, 12, 1, 2, 3, 4], group=[1, 3], hours=[6, 18])
wLife("wild_swift_flock", ["coast", "town", "island"], ["central_coast", "south_east", "mekong"], group=[1, 3], hours=[5, 19])


@asset("wild_kite", "wild", note="Diều hâu (black kite) soaring at ~6 m, brown, wings spread 1.45 m, forked tail")
def wild_kite(A):
    B, Y = "#5a4232", 6.0  # 55-60 cm long, wingspan 1.3-1.5 m
    wE(A, B, 0, Y, 0, 0.06, 0.06, 0.2, seg=7, rings=4)
    wE(A, "#8a7058", 0, Y + 0.01, 0.2, 0.045, 0.045, 0.05, seg=6, rings=4)
    wS(A, "#2a2420", (0, Y, 0.24), (0, Y - 0.02, 0.29), 0.015, 4)
    for sx in (1, -1):
        m = M(0, Y, 0, 0, 0, sx * 0.08)
        A.add(prism([(sx * 0.04, 0.08), (sx * 0.45, 0.06), (sx * 0.72, -0.02), (sx * 0.7, -0.12), (sx * 0.4, -0.12), (sx * 0.04, -0.08)],
                    0.02, -0.01), B, m)
        A.add(prism([(sx * 0.3, -0.04), (sx * 0.5, -0.03), (sx * 0.5, -0.08), (sx * 0.3, -0.08)], 0.022, -0.011), "#9a8468", m)  # pale patch
    A.add(prism([(-0.04, -0.17), (0.04, -0.17), (0.09, -0.42), (0, -0.37), (-0.09, -0.42)], 0.015, -0.0075), B, M(0, Y, 0))


wLife("wild_kite", ["field", "coast", "wetland", "town"], None, [10, 11, 12, 1, 2, 3, 4], group=[1, 2], hours=[7, 17])


@asset("wild_reef_fish", "wild", note="Đàn cá rạn san hô: 9 colourful reef fish at y≈0.3 (clear water), ~1 m across")
def wild_reef_fish(A):
    kinds = [  # (length, back, belly, fin, stripes, depth): damselfish, butterflyfish, clownfish-like banded fish
        wSub(w_fish, 0.1, "#2f6fd0", "#4a8ae0", "#f0d040", None, None, 1.2),
        wSub(w_fish, 0.15, "#f2d23a", "#f6e27a", "#1c1c1c", None, ("#1c1c1c",), 1.9),
        wSub(w_fish, 0.09, "#e8742a", "#f08a3a", "#1c1c1c", None, ("#ffffff", "#ffffff"), 1.3),
    ]
    rnd = _wrand.Random(11)
    for k in range(9):
        a = k * 2.2
        wPlace(A, kinds[k % 3], sin(a) * rnd.uniform(0.15, 0.5), 0.3 + rnd.uniform(-0.08, 0.1), cos(a) * rnd.uniform(0.15, 0.45),
               rnd.uniform(-0.5, 0.5) + (pi if k % 4 == 0 else 0))
    rnd2 = _wrand.Random(2)
    for x, z, c in ((-0.35, -0.2, "#d86a7a"), (0.3, 0.15, "#e0b070"), (0.05, -0.4, "#a86ab0")):  # coral heads on the sand
        for j in range(4):
            wS(A, c, (x, 0, z), (x + rnd2.uniform(-0.08, 0.08), rnd2.uniform(0.1, 0.18), z + rnd2.uniform(-0.08, 0.08)), 0.03, 5)


wLife("wild_reef_fish", ["sea", "island", "coast"], ["central_coast", "south_east", "mekong"], group=[1, 2])


@asset("wild_fish_river", "wild", note="Cá sông: 3 larger river fish (carp / pangasius-like, 0.4-0.6 m) at y≈0.2")
def wild_fish_river(A):
    carp = wSub(w_fish, 0.45, "#7a6a3a", "#c8b47a", "#9a6a3a", None, None, 1.3)  # common carp-like, golden-olive
    tra = wSub(w_fish, 0.6, "#5a6670", "#c8ccd0", "#6a7078", None, None, 0.9)  # cá tra (striped catfish)-like, grey
    for b, x, z, yaw in ((tra, -0.2, 0.0, 0.2), (carp, 0.3, 0.35, -0.3), (carp, 0.25, -0.35, 0.1)):
        wPlace(A, b, x, 0.2, z, yaw)


wLife("wild_fish_river", ["river", "wetland"], ["mekong", "red_river", "south_east"], group=[1, 2])


# self-check: every wildlife.json species has its model and LIFE row
_wnames = {n for _, n, p, _ in REG if p == "wild"}  # noqa: F821
assert {f"wild_{k}" for k in _WSP} <= _wnames, sorted({f"wild_{k}" for k in _WSP} - _wnames)
assert all(LIFE[n]["sticker"] is None or LIFE[n]["sticker"][0] == "w" for n in _wnames if n in LIFE)  # noqa: F821
assert _wnames <= set(LIFE), sorted(_wnames - set(LIFE))  # noqa: F821
