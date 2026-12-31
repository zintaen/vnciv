"""divassets ships (exec'd by vnkit_d.py): sea-going cargo ships, regional fishing fleets, river craft, port and cruise boats.

Waterline at y = 0 (the hull runs below it as boat_trawler / boat_junk do), bow +z. Helpers are prefixed _sh_ (the
part files share one namespace). Proportions, typical published values for each class (checked 2026-11-30):
* container feeder ~1,000-1,700 TEU: ~150 x 23 m, depth ~11.5 m, 40 ft boxes 12.19 x 2.44 x 2.59 m
  (https://en.wikipedia.org/wiki/Container_ship size classes; https://en.wikipedia.org/wiki/Intermodal_container).
* product tanker (MR class 25-55 kt dwt): ~165-183 m x 27-32 m (https://en.wikipedia.org/wiki/Tanker_(ship)); ours 165 x 27 m.
* bulk carrier, handysize/supramax: ~150-200 m x ~30 m, 5 holds, 4 deck cranes between them
  (https://en.wikipedia.org/wiki/Bulk_carrier); ours 180 x 30 m.
* ca nô (fibreglass motorboat): 7 x 2.4 m.
* tàu câu mực (central coast squid boats): 12-15 m wooden hulls, dozens of 1-2 kW metal-halide lamps hung overhead on
  wires (https://vjs.ac.vn/index.php/jmst/article/download/4029/pdf/14206); ours 14 x 4.2 m.
* regional fishing boats: Quảng Ngãi/Bình Định offshore boats 15-20 m, painted blue with red/white bands and eyes;
  Hải Phòng/Thái Bình inshore boats ~10-12 m; Kiên Giang/Cà Mau trawlers ~15-18 m, white with blue, tall wheelhouse.
* bè vó (lift-net raft): bamboo raft ~4 x 4 m with a ~6 x 6 m net on a cross of bent bamboo at a lever's tip.
* sà lan tự hành (vnkit.py river_barge; lengths and beams of vessels sold at auction): 29.3 x 6.16 m, 207 t
  (https://baodauthau.vn/ngay-6112026-dau-gia-01-phuong-tien-thuy-noi-dia-nsh-02-tai-tphcm-post210445.html), 60.5 x 8.92 m, 986 t (Hà Nội,
  https://baodauthau.vn/ngay-06072026-dau-gia-01-tau-hang-kho-tai-tp-ha-noi-post201862.html), 64.24 x 11.8 m, 1,664 t (Vĩnh Long's notice KV10,
  https://thads.moj.gov.vn/vinhlong). Shape after a whole one aground at La Gi (55.7 x 8.6 m, 865 t, https://tuoitre.vn, 28/10/2026) and close
  views of cabins (12/12/2026). Depth and draught are reckoned from the tonnage, not measured.
* ghe chở lúa: 16 x 4 m wooden, arched roof (Mekong rice barges). xuồng ba lá: ~4.5 x 1.1 m.
* Huế / Mekong dragon tourist boats: ~16 x 3.6 m, a dragon head prow and roof.
* Tràng An sampans: ~6 x 1.2 m thin steel, a rower and up to 4 passengers in life vests (Tràng An rules).
* harbour tug: ~25 x 9 m (https://en.wikipedia.org/wiki/Tugboat). Hạ Long overnight cruise boat: ~40 x 8 m, 3 decks.
"""


def _sh_halfw(B, f, stern=0.94):
    """vnkit.py hull()'s half-breadth at f (0 stern .. 1 bow)."""
    w = B / 2 * (stern + (1 - stern) * sin(pi * min(1, f * 1.15)) if f < 0.6 else sin(pi * 0.5 * (1 - f) / 0.4) ** 0.8)
    return max(w, 0.03)


def _sh_graft(A, sub, m):
    """Add sub-asset under matrix m, preserving UVs, trim materials, and PBR."""
    from mathutils import Vector
    o = len(A.V)
    for L, v in ((sub.UV, None), (sub.FL, 0.0), (sub.NN, None)):
        L.extend([v] * (len(sub.V) - len(L)))
    for L, v in ((A.UV, None), (A.FL, 0.0), (A.NN, None)):
        L.extend([v] * (o - len(L)))
    sub.fuv.extend([None] * (len(sub.F) - len(sub.fuv)))
    sub.fmat.extend([None] * (len(sub.F) - len(sub.fmat)))
    A.fuv.extend([None] * (len(A.F) - len(A.fuv)))
    A.fmat.extend([None] * (len(A.F) - len(A.fmat)))
    A.V.extend(tuple(m @ Vector(v)) for v in sub.V)
    A.UV.extend(sub.UV)
    A.FL.extend(sub.FL)
    nm = m.to_3x3()
    A.NN.extend(tuple((nm @ Vector(n)).normalized()) if n is not None else None for n in sub.NN)
    if getattr(sub, "has_uv", False):
        A.has_uv = True
    if getattr(sub, "has_trim", False):
        A.has_trim = True
    if getattr(sub, "pbr", False):
        A.pbr = True
    for f, c, t, fl, fuv, fm in zip(sub.F, sub.fc, sub.ft, sub.ff, sub.fuv, sub.fmat):
        A.F.append(tuple(i + o for i in f))
        A.fc.append(c); A.ft.append(t); A.ff.append(fl)
        A.fuv.append(fuv); A.fmat.append(fm)


def _sh_hull(A, L, B, H, draft, col, tint=0, band=None, bow_rise=2.5, stern=0.94, n=12, deck=None):
    """A steel / fibreglass hull (vnkit.py hull()) sunk by draft; deck plate (colour) over its flat aft 60 %. Returns deck y."""
    sub = Asset("_", "_")
    hull(sub, L, B, H, col=col, tint=tint, bow_rise=bow_rise, stern=stern, n=n, band=band)
    _sh_graft(A, sub, M(0, -draft, 0))
    y = H - draft
    if deck:
        fs = [k / 10 * 0.6 for k in range(11)] + [0.66, 0.72]
        poly = [(_sh_halfw(B, f, stern) * 0.96, -L / 2 + L * f) for f in fs]
        poly += [(-x, z) for x, z in reversed(poly)]
        A.add(prism(poly, 0.08, y), deck)
    return y


def _sh_house(A, z, y, w, l, tiers, wing=None, col="#f2f2ee", th=2.8):
    """Accommodation block: tiers of th m with a window band each, a wider bridge deck on top (wings to `wing`)."""
    A.add(box(w, tiers * th, l), col, M(0, y + tiers * th / 2, z))
    for t in range(tiers):
        A.add(box(w + 0.06, 0.7, l + 0.06), "glass", M(0, y + t * th + 1.6, z))
    yb = y + tiers * th
    A.add(box(wing or w, th, l * 0.55), col, M(0, yb + th / 2, z + l * 0.2))
    A.add(box((wing or w) + 0.06, 1.1, l * 0.55 + 0.06), "glass", M(0, yb + 1.7, z + l * 0.2))
    A.add(box((wing or w) + 0.4, 0.25, l * 0.6), "#d8d8d2", M(0, yb + th + 0.1, z + l * 0.2))
    return yb + th


def _sh_funnel(A, z, y, w, l, h, col="#2b2f36", top="#1a1a1c"):
    A.add(box(w, h, l), col, M(0, y + h / 2, z, -0.08, 0, 0), bev=min(w, l) * 0.2)
    A.add(box(w * 1.02, h * 0.12, l * 1.02), top, M(0, y + h * 0.95, z - h * 0.04, -0.08, 0, 0))


def _sh_mast(A, z, y, h, col="#e8e4da"):
    A.add(cyl(0.25, 0.35, h, 6), col, M(0, y + h / 2, z))
    A.add(box(4.0, 0.25, 0.25), col, M(0, y + h * 0.8, z))


def _sh_ship_lights(name, B, L, ym, yb, zm):
    LIGHTS[name] = {"head": [[0, ym, zm]], "tail": [[0, yb, -L / 2 + 1]], "left": [[B / 2, yb, zm - 6]], "right": [[-B / 2, yb, zm - 6]]}


def _sh_seated(A, m, top, bottom, hat=None, t_top=0, t_bot=0, s=1.0, seat=0.10, reach=0.34, bar_y=0.48):  # noqa: F821
    """Seated MakeHuman boat passenger/paddler with legs stretched inside the hull."""
    sub = Asset("_", "_")  # noqa: F821
    mh_rider(sub, 0.0, seat, shirt=top, t_shirt=t_top, pants=bottom, hat=hat, mask=False,  # noqa: F821
             reach=reach, bar_y=bar_y, lean=0.06, leg_spread=0.11, foot_y=seat - 0.03,
             foot_z=0.58 * s, scale=s, target_tris=280)
    if t_bot:
        from vnkit_lib import RM0, hexc
        bot_c = hexc(bottom) + RM0
        for i, c in enumerate(sub.fc):
            if c == bot_c and sub.ft[i] == 0:
                sub.ft[i] = t_bot
    _sh_graft(A, sub, m)  # noqa: F821


# ============================================================================================= sea-going cargo
@asset("ship_container", "ships", wear=0.25, note="tàu container feeder: 150 x 23 m, 7 bays of 40 ft boxes stacked 2-5 high "
       "in mixed colours, bridge and funnel aft; paint A = hull")
def ship_container(A):
    L, B, H, D = 150.0, 23.0, 11.5, 5.0
    y = _sh_hull(A, L, B, H, D, "paint", tint=1, band="#f2efe6", bow_rise=2.5, deck="#6a6a64")
    zb = -L / 2 + 16
    yt = _sh_house(A, zb, y, 15.0, 10.0, 4, wing=B)
    _sh_mast(A, zb + 2, yt, 6)
    _sh_funnel(A, zb - 9, y, 5.0, 4.0, 15.0, "#2b2f36")
    A.add(box(B * 0.9, 2.2, 6.0), "#d8d2c2", M(0, y + 1.1, L / 2 - 14))  # forecastle breakwater
    cols = ["#b5452e", "#3c6e9e", "#d8813a", "#6f7a3a", "#c8503c", "#e8e4da", "#3d9a5b", "#8a8f96", "#2f4f7f", "#a0522d"]
    rnd = random.Random(11)
    for bay in range(7):
        z = zb + 13 + bay * 13.0
        f = (z + 6 + L / 2) / L
        rows = min(8, int(2 * _sh_halfw(B, f) * 0.92 / 2.5))
        for r in range(rows):
            x = (r - (rows - 1) / 2) * 2.5
            tiers = rnd.choice((2, 3, 3, 4, 4, 5)) - (bay == 6)
            for t in range(tiers):
                A.add(box(2.44, 2.59, 12.19), rnd.choice(cols), M(x, y + 1.0 + 1.3 + t * 2.62, z))
        A.add(box(rows * 2.5 + 0.4, 1.0, 12.4), "#4a4a46", M(0, y + 0.5, z))  # hatch coaming
    _sh_ship_lights("ship_container", B, L, yt + 6, y + 6, zb + 2)


@asset("ship_tanker", "ships", wear=0.3, note="tàu chở dầu thành phẩm: 165 x 27 m product tanker, red-brown hull, green "
       "deck with the pipe rack, catwalk, manifold and hose crane, bridge aft")
def ship_tanker(A):
    L, B, H, D = 165.0, 27.0, 14.0, 6.5
    y = _sh_hull(A, L, B, H, D, "#7a3328", band="#e8e4da", bow_rise=2.5, deck="#4f6a52")
    zb = -L / 2 + 16
    yt = _sh_house(A, zb, y, 18.0, 11.0, 4, wing=B)
    _sh_mast(A, zb + 2, yt, 6)
    _sh_funnel(A, zb - 9, y, 5.5, 4.5, 15.0, "#e8e4da", "#2b2f36")
    z0, z1 = zb + 8, L / 2 - 20
    for x, r in ((-2.4, 0.5), (-1.2, 0.4), (0.0, 0.5), (1.2, 0.4), (2.4, 0.3)):  # pipe rack along the deck
        A.add(cyl(r, r, z1 - z0, 6), "#d9d4c8", M(x, y + 1.4, (z0 + z1) / 2, pi / 2, 0, 0))
    A.add(box(1.6, 0.15, z1 - z0), "#c8c2b0", M(0, y + 2.6, (z0 + z1) / 2))  # catwalk over it
    for k in range(12):
        A.add(box(6.0, 0.2, 0.3), "#c8c2b0", M(0, y + 1.0, z0 + k * (z1 - z0) / 11))
        A.add(box(0.2, 2.6, 0.2), "#c8c2b0", M(0, y + 1.3, z0 + k * (z1 - z0) / 11))
    for sx in (1, -1):  # cargo manifold across midships
        A.add(cyl(0.35, 0.35, B * 0.4, 6), "#c03a2a", M(sx * B * 0.2, y + 1.2, 4.0, 0, 0, pi / 2))
    A.add(cyl(0.6, 0.8, 5.0, 6), "#e8e4da", M(5.0, y + 2.5, 8.0))  # hose crane
    A.add(box(0.6, 0.6, 12.0), "#e8e4da", M(5.0, y + 6.0, 3.0, 0.35, 0, 0))
    for k in range(8):  # tank hatches either side
        for sx in (1, -1):
            A.add(cyl(0.6, 0.6, 0.5, 6), "#d9d4c8", M(sx * 6.0, y + 0.25, z0 + 6 + k * 13))
    A.add(box(B * 0.85, 2.0, 6.0), "#7a3328", M(0, y + 1.0, L / 2 - 14))  # forecastle
    _sh_ship_lights("ship_tanker", B, L, yt + 6, y + 6, zb + 2)


@asset("ship_bulk", "ships", wear=0.4, note="tàu hàng rời: 180 x 30 m bulk carrier, 5 hatch covers, 4 deck cranes between "
       "them, bridge aft; paint A = hull")
def ship_bulk(A):
    L, B, H, D = 180.0, 30.0, 16.0, 7.0
    y = _sh_hull(A, L, B, H, D, "paint", tint=1, band="#f2efe6", bow_rise=2.5, deck="#8a3a2e")
    zb = -L / 2 + 17
    yt = _sh_house(A, zb, y, 20.0, 12.0, 4, wing=B)
    _sh_mast(A, zb + 2, yt, 6)
    _sh_funnel(A, zb - 10, y, 6.0, 5.0, 16.0, "#2b2f36")
    zs = [zb + 22 + k * 24.0 for k in range(5)]
    for z in zs:  # hatch covers: a low coaming and a ridged lid
        A.add(box(B * 0.62, 1.6, 17.0), "#8a3a2e", M(0, y + 0.8, z))
        A.add(gable(B * 0.62, 17.0, 0.9, y0=y + 1.6), "#9a4a32")
    for k in range(4):  # deck cranes on pedestals between hatches
        z = (zs[k] + zs[k + 1]) / 2
        A.add(cyl(1.4, 1.6, 8.0, 8), "#e8c547", M(0, y + 4.0, z))
        A.add(box(3.2, 3.0, 3.6), "#e8c547", M(0, y + 9.5, z))
        A.add(box(0.9, 0.9, 24.0), "#e8c547", M(1.2 * (1 if k % 2 else -1), y + 13.0, z + (1 if k % 2 else -1) * 10.0, (-0.5 if k % 2 else 0.5), 0, 0))
    A.add(box(B * 0.85, 2.4, 6.0), "#d8d2c2", M(0, y + 1.2, L / 2 - 15))
    _sh_ship_lights("ship_bulk", B, L, yt + 6, y + 6, zb + 2)


@asset("boat_motor", "ships", wear=0.15, note="ca nô: a 7 m fibreglass motorboat, centre console with a windscreen, a "
       "canvas sun top, seats and an outboard engine; paint A = hull, paint B = sun top")
def boat_motor(A):
    L, B = 7.0, 2.4
    y = _sh_hull(A, L, B, 1.0, 0.35, "paint", tint=1, band="#2f4f7f", bow_rise=0.35, stern=0.85, n=10, deck="#e8e4da")
    A.add(box(0.9, 0.9, 0.8), "#f2efe6", M(0, y + 0.45, 0.3), bev=0.08)  # console
    A.add(box(1.0, 0.45, 0.06), "#ffffff", M(0, y + 1.1, 0.65, -0.4, 0, 0), trim="khung_kinh_nhom", sheet="modern")
    A.add(cyl(0.16, 0.16, 0.03, 10), "steel_dark", M(0, y + 0.95, -0.1, 0.4, 0, 0))  # helm wheel
    A.add(box(1.8, 0.4, 0.9), "vinyl", M(0, y + 0.2, -1.2), bev=0.06)  # aft bench
    A.add(box(1.2, 0.35, 0.8), "vinyl", M(0, y + 0.2, 1.7), bev=0.06)  # bow seat
    for x in (0.85, -0.85):
        for z in (-1.6, 0.0):
            A.add(cyl(0.025, 0.025, 1.6, 4), "alu", M(x, y + 0.8, z))
        A.add(cyl(0.02, 0.02, 2.0, 4), "chrome", M(x * 0.98, y + 0.22, 1.7, pi / 2, 0, 0))  # bow grab rail
    A.add(box(1.9, 0.06, 2.0), "canvas", M(0, y + 1.62, -0.8), tint=2)  # sun top
    A.add(box(0.45, 0.7, 0.5), "#2b2f36", M(0, y + 0.25, -L / 2 - 0.15), bev=0.08)  # outboard
    A.add(box(0.12, 0.9, 0.25), "#2b2f36", M(0, y - 0.45, -L / 2 - 0.2))
    A.add(sphere(0.07, 6, 4), "glass_lamp", M(0, y + 1.68, 0.2))
    A.add(box(0.14, 0.08, 0.14), "lens_red", M(-0.7, y + 0.2, 2.6))
    A.add(box(0.14, 0.08, 0.14), "sign_blue", M(0.7, y + 0.2, 2.6))
    LIGHTS["boat_motor"] = {"head": [[0, y + 1.7, 0.2]], "tail": [[0, y + 0.6, -L / 2 + 0.2]], "left": [[0.7, y + 0.2, 2.6]], "right": [[-0.7, y + 0.2, 2.6]]}


# ============================================================================================= fishing fleets
def _sh_house_wood(A, z, y, w, h, l, wall="#e8e2d2", roof="#2f6db5"):
    A.add(box(w, h, l), wall, M(0, y + h / 2, z), bev=0.04, trim="go_nha_san", sheet="highland")
    A.add(box(w + 0.02, h * 0.3, l * 0.8), "#ffffff", M(0, y + h * 0.7, z), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(w * 0.85, h * 0.3, l + 0.02), "#ffffff", M(0, y + h * 0.7, z), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(w + 0.4, 0.12, l + 0.4), roof, M(0, y + h + 0.06, z))


def _sh_bands(A, half, sheer, L, cols, n=16):
    for k, (c, d, r) in enumerate(cols):
        for sx in (1, -1):
            A.add(sweep([(sx * (half(i / n) + 0.02 + 0.005 * k), sheer(i / n) - d, -L / 2 + L * i / n) for i in range(n + 1)], r, 4, 0.3), c)


@asset("boat_squid", "ships", wear=0.5, note="tàu câu mực: a 14 m central-coast wooden squid boat, a gantry over the deck "
       "carrying three rows of big lamps, wheelhouse aft; paint A = hull")
def boat_squid(A):
    L, B = 14.0, 4.2
    half, sheer = hull2(A, L, B, 1.9, "paint", tint=1, n=18, strakes=4, stern=0.7, bow_rise=0.9, stern_rise=0.25,
                        rocker=0.3, alt="paint_matte", deck="wood_weathered", rim="#f2efe6", m=M(0, -0.6, 0))
    _sh_bands(A, half, sheer, L, [("#b8231c", 0.7, 0.1), ("#f2efe6", 0.9, 0.05)])
    for sx in (1, -1):
        f = 0.9
        _eye(A, sx * (half(f) + 0.02), sheer(f) - 1.05, -L / 2 + L * f, _side_yaw(half, f, L, sx), 1.2)
    dy = sheer(0.4) - 0.6
    _sh_house_wood(A, -3.6, dy, 2.6, 1.9, 2.6)
    A.add(cyl(0.1, 0.1, 1.2, 6), "steel_dark", M(0.8, dy + 2.4, -4.4))
    # gantry: posts at the sides and a ridge, three wires of lamps along the boat
    heads = []
    for z in (-5.5, -1.0, 3.5):
        for sx in (1, -1):
            A.add(cyl(0.06, 0.06, 3.0, 4), "steel", M(sx * 1.7, dy + 1.5, z, 0, 0, sx * -0.12))
        A.add(box(3.6, 0.1, 0.1), "steel", M(0, dy + 3.0, z))
    for x in (-1.5, 0.0, 1.5):
        A.add(cyl(0.015, 0.015, 9.0, 3), "#222222", M(x, dy + 2.95, -1.0, pi / 2, 0, 0))
        for k in range(12):
            z = -5.2 + k * 0.8
            A.add(lathe([(0.0, -0.32), (0.14, -0.12), (0.05, 0.0)], 5), "glass_lamp", M(x, dy + 2.9, z))
            heads.append([x, round(dy + 2.68, 2), round(z, 2)])
    A.add(cyl(0.08, 0.1, 5.0, 6), "wood_dark", M(0, dy + 2.5, 5.0))
    A.add(box(0.03, 0.5, 0.75), "#d3262a", M(0, dy + 4.8, 4.6))
    LIGHTS["boat_squid"] = {"head": heads, "tail": [], "left": [], "right": []}


@asset("boat_fish_central", "ships", wear=0.5, note="tàu cá Quảng Ngãi / Bình Định: a 17 m wooden offshore trawler painted "
       "blue with red and white bands, painted eyes at the bow, a wheelhouse aft and trawl gallows")
def boat_fish_central(A):
    L, B = 17.0, 5.0
    half, sheer = hull2(A, L, B, 2.1, "#2f6db5", n=18, strakes=4, stern=0.72, bow_rise=1.1, stern_rise=0.3, rocker=0.3,
                        alt="#2a5fa0", deck="wood_weathered", rim="#f2efe6", m=M(0, -0.7, 0))
    _sh_bands(A, half, sheer, L, [("#c8231c", 0.45, 0.13), ("#f2efe6", 0.7, 0.07), ("#c8231c", 0.9, 0.06)])
    for sx in (1, -1):
        f = 0.9
        _eye(A, sx * (half(f) + 0.02), sheer(f) - 1.1, -L / 2 + L * f, _side_yaw(half, f, L, sx), 1.4)
    dy = sheer(0.4) - 0.7
    _sh_house_wood(A, -4.6, dy, 3.0, 2.1, 3.2, "#f2efe6", "#c8231c")
    A.add(box(2.0, 1.2, 1.8), "#f2efe6", M(0, dy + 2.8, -4.9))  # upper steering cabin
    A.add(box(2.02, 0.4, 1.4), "glass", M(0, dy + 3.0, -4.9))
    for sx in (1, -1):  # trawl gallows at the stern quarters
        A.add(sweep([(sx * 1.9, dy, -7.0), (sx * 2.3, dy + 2.6, -7.2), (sx * 1.0, dy + 3.3, -7.2)], 0.09, 5), "#c8231c")
    A.add(cyl(0.5, 0.5, 2.2, 10), "#2f4a6a", M(0, dy + 0.6, -2.2, 0, 0, pi / 2))  # net drum
    A.add(cyl(0.1, 0.13, 7.0, 6), "#f2efe6", M(0, dy + 3.5, 3.0))
    A.add(box(4.0, 0.08, 0.08), "#f2efe6", M(0, dy + 5.4, 3.0))
    A.add(box(0.03, 0.6, 0.9), "#d3262a", M(0, dy + 6.8, 2.5))
    LIGHTS["boat_fish_central"] = {"head": [[0, dy + 7.0, 3.0]], "tail": [], "left": [], "right": []}


@asset("boat_fish_north", "ships", wear=0.55, note="thuyền cá Hải Phòng / Thái Bình: an 11 m brown wooden inshore fishing "
       "boat with a low cabin, a short mast and a heap of net")
def boat_fish_north(A):
    L, B = 11.0, 3.2
    half, sheer = hull2(A, L, B, 1.3, "#e6dcc8", n=18, strakes=4, stern=0.6, bow_rise=0.6, stern_rise=0.3, rocker=0.2,
                        alt="#cfc3ae", deck="#ddd2bc", rim="#9b8c78", m=M(0, -0.45, 0), trim="go_nha_san", sheet="highland")
    _sh_bands(A, half, sheer, L, [("#2a2622", 0.55, 0.07)])
    dy = sheer(0.4) - 0.45
    A.add(box(2.4, 0.9, 3.2), "#ffffff", M(0, dy + 0.45, -2.6), bev=0.03, trim="go_nha_san", sheet="highland")  # low cabin with an arched roof
    A.add(loft([[(1.3 * cos(a), dy + 0.9 + 0.4 * sin(a), z) for a in [i * pi / 8 for i in range(9)]] for z in (-4.3, -0.9)]), "#ffffff", trim="go_lim", sheet="heritage")
    for z in (-3.6, -2.6, -1.6):
        for sx in (1, -1):
            A.add(box(0.03, 0.35, 0.5), "#2a2622", M(sx * 1.21, dy + 0.5, z))
    A.add(lathe([(0.9, 0), (0.7, 0.35), (0.2, 0.5), (0, 0.5)], 8), "#6a6a4e", M(0, dy, 1.6, 0, 0, 0, 1, 1, 1.4))  # net heap
    A.add(cyl(0.07, 0.09, 4.0, 6), "wood_dark", M(0, dy + 2.0, 0.4))
    A.add(box(0.03, 0.45, 0.65), "#d3262a", M(0, dy + 3.8, 0.05))
    A.add(cyl(0.025, 0.025, 1.3, 4), "wood_dark", M(0, dy + 0.6, -L / 2 + 0.4, -0.5, 0, 0))  # tiller
    LIGHTS["boat_fish_north"] = {"head": [[0, dy + 4.0, 0.4]], "tail": [], "left": [], "right": []}


@asset("boat_fish_south", "ships", wear=0.45, note="tàu cá Kiên Giang / Cà Mau: a 16 m white wooden trawler with blue "
       "bands, a tall two-storey wheelhouse, outrigger booms and lamps")
def boat_fish_south(A):
    L, B = 16.0, 4.6
    half, sheer = hull2(A, L, B, 2.0, "#f2efe6", n=18, strakes=4, stern=0.72, bow_rise=0.9, stern_rise=0.3, rocker=0.3,
                        alt="#e2ddd0", deck="wood_weathered", rim="#2f5f9a", m=M(0, -0.65, 0))
    _sh_bands(A, half, sheer, L, [("#2f5f9a", 0.35, 0.12), ("#2f5f9a", 0.95, 0.07)])
    dy = sheer(0.4) - 0.65
    _sh_house_wood(A, -3.4, dy, 3.2, 2.2, 3.6, "#f2efe6", "#2f5f9a")
    _sh_house_wood(A, -3.6, dy + 2.3, 2.6, 1.9, 2.6, "#f2efe6", "#2f5f9a")
    A.add(cyl(0.12, 0.12, 1.6, 6), "steel_dark", M(0.9, dy + 4.8, -4.4))
    for sx in (1, -1):  # outrigger booms (raised) with a lamp line
        A.add(cyl(0.07, 0.09, 7.0, 6), "wood_dark", M(sx * 2.6, dy + 3.0, 0.5, 0, 0, sx * -0.75))
        for k in range(6):
            A.add(lathe([(0.0, -0.22), (0.1, -0.08), (0.04, 0.0)], 5), "glass_lamp", M(sx * 1.6, dy + 2.6, -1.8 + k * 0.9))
        A.add(cyl(0.012, 0.012, 5.0, 3), "#222222", M(sx * 1.6, dy + 2.62, 0.45, pi / 2, 0, 0))
    A.add(cyl(0.1, 0.12, 6.0, 6), "#f2efe6", M(0, dy + 3.0, 3.6))
    A.add(box(0.03, 0.55, 0.8), "#d3262a", M(0, dy + 5.7, 3.2))
    LIGHTS["boat_fish_south"] = {"head": [[0, dy + 6.0, 3.6]], "tail": [], "left": [], "right": []}


@asset("boat_net_raft", "ships", wear=0.5, note="bè vó: a 4 x 4 m bamboo raft with a hut, an A-frame and a long lever "
       "carrying a 6 x 6 m lift net on a cross of bent bamboo, raised out of the water")
def boat_net_raft(A):
    for i in range(9):  # bamboo deck over two floats
        A.add(cyl(0.11, 0.11, 4.4, 6), "bamboo_old" if i % 2 else "bamboo", M(-2.0 + i * 0.5, 0.25, 0, pi / 2, 0, 0))
    for x in (-1.5, 1.5):
        A.add(cyl(0.3, 0.3, 4.0, 8), "#2b4a6a", M(x, 0.0, 0, pi / 2, 0, 0))  # plastic drums
    A.add(box(1.8, 1.6, 1.6), "#ffffff", M(-1.0, 1.15, -1.2), trim="phen_tre", sheet="highland")  # hut
    A.add(gable(2.0, 1.9, 0.8, eave=0.15, y0=1.95), "#ffffff", M(-1.0, 0, -1.2, 0, pi / 2, 0), trim="tranh_la", sheet="highland")
    for sx in (1, -1):  # A-frame at the front edge
        A.add(cyl(0.06, 0.07, 3.2, 5), "bamboo", M(sx * 0.6, 1.8, 1.8, 0, 0, sx * 0.18))
    py, pz = 3.3, 1.8  # pivot; the lever runs from the raft out over the water
    tip = (0, 3.6, 7.5)
    A.add(sweep([(0, 0.9, -1.5), (0, py, pz), tip], [0.08, 0.08, 0.06], 6), "bamboo_old")
    A.add(cyl(0.006, 0.006, 3.0, 3), "#3a3028", M(0, 2.0, -1.7))  # hauling rope
    ny = 0.6  # net rim height (raised)
    cx, cz = tip[0], tip[2]
    corners = [(cx + 3, cz + 3), (cx - 3, cz + 3), (cx - 3, cz - 3), (cx + 3, cz - 3)]
    for x, z in corners:  # bent bamboo arms from the tip to the net corners
        A.add(sweep([tip, ((x + cx) / 2, tip[1] - 0.6, (z + cz) / 2), (x, ny, z)], 0.04, 4), "bamboo")
    sag = []  # the net: a sagging grid
    for i in range(5):
        row = []
        for j in range(5):
            u, v = i / 4 * 2 - 1, j / 4 * 2 - 1
            row.append((cx + 3 * u, ny - 0.9 * (1 - u * u) * (1 - v * v), cz + 3 * v))
        sag.append(row)
    for i in range(5):
        A.add(sweep(sag[i], 0.02, 3), "#3a3a30")
        A.add(sweep([sag[j][i] for j in range(5)], 0.02, 3), "#3a3a30")
    V = [p for row in sag for p in row]
    F = [(i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, (i + 1) * 5 + j) for i in range(4) for j in range(4)]
    A.add((V, F), "#8a8a6e")
    A.add(box(0.4, 0.3, 0.6), "#3d6a8a", M(1.0, 0.5, -0.5))  # a fish basket


# ============================================================================================= river
@asset("boat_barge_loaded", "ships", wear=0.6, note="sà lan nhỏ miền Nam chở cát: a 29.3 x 6.2 m self-propelled barge laden low in the water, one heap of sand, "
       "damp waterline band, truck tyres, coaming and a small stern house; paint A = hull")
def boat_barge_loaded(A):
    river_barge(A, 29.3, 6.16, 2.2, 1.85, load=1, house=(3.8, 4.0), number="VC-2930", wall="#e8d9a4", trim_c="#2a56b0", roof="#2f6db5")
    LIGHTS["boat_barge_loaded"] = {"head": [[0, 5.6, -8.9]], "tail": [], "left": [], "right": []}


MADE["boat_barge_64"] = {"by": "recipe", "licence": "MIT", "link": "LICENSE"}


@asset("boat_barge_64", "ships", wear=0.6, note="sà lan tự hành chở cát: a 64.2 x 11.8 m self-propelled barge, the size met most on the Tiền, Hậu and Đồng Nai rivers, "
       "laden to half a metre of freeboard with three heaps of sand, two-storey house at the stern; paint A = hull")
def boat_barge_64(A):
    river_barge(A, 64.24, 11.8, 3.6, 3.1, load=3, house=(6.4, 7.8), bridge=True, number="VC-6424", wall="#efe6c6", trim_c="#2a56b0", roof="#2f6db5")
    LIGHTS["boat_barge_64"] = {"head": [[0, 7.5, -23.4]], "tail": [], "left": [], "right": []}


@asset("boat_barge_rice", "ships", wear=0.5, note="ghe chở lúa: a 16 m Mekong wooden rice barge, an arched plank roof over "
       "the hold, rice sacks at the open bow and a stern deck with the tiller")
def boat_barge_rice(A):
    L, B = 16.0, 4.0
    half, sheer = hull2(A, L, B, 1.4, "#e4d9c4", n=18, strakes=4, stern=0.6, bow_rise=0.5, stern_rise=0.3, rocker=0.15,
                        alt="#cfc3ae", deck="#ddd2bc", rim="#8a7c6a", m=M(0, -0.8, 0), trim="go_nha_san", sheet="highland")
    _sh_bands(A, half, sheer, L, [("#2f6a4a", 0.25, 0.08)])
    for sx in (1, -1):
        f = 0.9
        _eye(A, sx * (half(f) + 0.02), sheer(f) - 0.4, -L / 2 + L * f, _side_yaw(half, f, L, sx))
    dy = sheer(0.4) - 0.8
    arc = [i * pi / 10 for i in range(11)]
    secs = [[(1.85 * cos(a), dy + 0.3 + 1.2 * sin(a), z) for a in arc] + [(1.75 * cos(a), dy + 0.28 + 1.1 * sin(a), z) for a in reversed(arc)]
            for z in (-5.0, 3.5)]
    A.add(loft(secs), "#ffffff", trim="go_lim", sheet="heritage")
    for z in (-5.0, -2.2, 0.6, 3.5):  # roof frames
        A.add(sweep([(1.88 * cos(a), dy + 0.3 + 1.23 * sin(a), z) for a in arc], 0.04, 4), "#3a2416")
    for i in range(8):  # sacks of rice at the open front of the hold
        A.add(box(0.7, 0.4, 0.5), "#d9c49a", M(-1.1 + (i % 4) * 0.75, dy + 0.2 + 0.42 * (i // 4), 4.3 + 0.05 * (i % 2)), bev=0.08)
    A.add(cyl(0.03, 0.03, 1.6, 5), "wood_dark", M(0, sheer(0.0) - 0.2, -L / 2 + 0.6, -0.5, 0, 0))
    A.add(box(0.35, 0.3, 0.5), "steel_dark", M(0, dy + 0.25, -6.6), bev=0.03)  # engine


@asset("boat_xuong", "ships", wear=0.4, note="xuồng ba lá at the floating market: a 4.5 m rowboat, a woman in a nón lá "
       "standing at the stern rowing with crossed oars, fruit in the bottom; paint A = her shirt")
def boat_xuong(A):
    L = 4.5
    half, sheer = hull2(A, L, 1.1, 0.42, "#e6dcc8", n=16, strakes=3, stern=0.3, bow_rise=0.2, stern_rise=0.12, rocker=0.08,
                        lap=0.012, shell=(0.03, 0.1), alt="#d2c6b0", deck="#d8ccb6", rim="#9c8e78", m=M(0, -0.2, 0),
                        trim="go_nha_san", sheet="highland")
    A.add(box(0.42, 0.02, 2.4), "#ffffff", M(0, -0.07, 0.2), trim="go_lim", sheet="heritage")  # floor duckboards
    for z in (-0.8, 0.8, 1.5):
        f = (z + L / 2) / L
        A.add(box(2 * half(f) - 0.06, 0.028, 0.16), "#ffffff", M(0, sheer(f) - 0.25, z), trim="go_nha_san", sheet="highland")
    mh_figure(A, top=W, bottom="#2a2a2c", t_top=1, t_bot=0, hat="nonla", gender=0.2,  # noqa: F821
              arms=((-0.65, 0.15), (-0.65, 0.15)), stoop=0.12, height=1.60,
              m=M(0, sheer(0.15) - 0.20, -1.5), target_tris=320)  # noqa: F821
    for sx in (1, -1):  # crossed oars (chèo) worked standing, facing forward
        A.add(sweep([(-sx * 0.25, 1.0, -1.1), (sx * 0.5, 0.2, -1.6), (sx * 0.8, -0.1, -1.8)], 0.02, 4), "bamboo_old")
        A.add(box(0.03, 0.12, 0.4), "#ffffff", M(sx * 0.82, -0.12, -1.85, 0.5, 0, 0), trim="go_nha_san", sheet="highland")
    rnd = random.Random(5)
    for i in range(9):
        _produce(A, rnd.uniform(-0.3, 0.3), sheer(0.6) - 0.22, rnd.uniform(0.0, 1.4), ["pineapple", "coconut", "melon"][i % 3], 0.8)


@asset("boat_tourist_river", "ships", wear=0.35, note="thuyền rồng: a 16 m Huế / Mekong dragon tourist boat, a gilded "
       "dragon head prow and tail, a flat roof on red posts over rows of benches")
def boat_tourist_river(A):
    L, B = 16.0, 3.6
    half, sheer = hull2(A, L, B, 1.0, "#2f6a4a", n=18, strakes=3, stern=0.75, bow_rise=0.3, stern_rise=0.2, rocker=0.1,
                        alt="#3a7a52", deck="wood", rim="#c8231c", m=M(0, -0.4, 0))
    _sh_bands(A, half, sheer, L, [("#e8b84a", 0.25, 0.08)])
    dy = sheer(0.5) - 0.4
    A.add(box(B * 0.78, 0.04, L * 0.74), "#ffffff", M(0, dy + 0.01, -0.4), trim="go_nha_san", sheet="highland")
    zr0, zr1 = -6.5, 5.2
    for z in [zr0 + k * (zr1 - zr0) / 5 for k in range(6)]:
        for sx in (1, -1):
            A.add(cyl(0.06, 0.06, 2.0, 6), "#b8231c", M(sx * 1.6, dy + 1.0, z))
    A.add(box(3.8, 0.15, zr1 - zr0 + 0.8), "#ffffff", M(0, dy + 2.05, (zr0 + zr1) / 2), trim="son_thep_frieze", sheet="heritage")
    A.add(box(3.4, 0.25, zr1 - zr0 + 0.4), "#b8231c", M(0, dy + 2.25, (zr0 + zr1) / 2))
    for k in range(7):  # benches
        A.add(box(2.6, 0.45, 0.4), "wood_lacquer_red", M(0, dy + 0.22, -5.4 + k * 1.6))
    # dragon head on a curved neck at the bow, tail curling up at the stern
    zb = L / 2
    A.add(sweep([(0, sheer(0.95) - 0.5, zb - 1.2), (0, sheer(1.0) + 0.4, zb + 0.2), (0, sheer(1.0) + 1.5, zb + 0.6)],
                [0.35, 0.3, 0.25], 8), "gold_leaf")
    hy, hz = sheer(1.0) + 1.75, zb + 0.95
    A.add(box(0.45, 0.42, 0.75), "gold_leaf", M(0, hy, hz), bev=0.1)
    A.add(box(0.38, 0.12, 0.6), "#b8231c", M(0, hy - 0.25, hz + 0.1, 0.25, 0, 0))  # open jaw
    for sx in (1, -1):
        A.add(cone(0.06, 0.6, 5), "#2f6a4a", M(sx * 0.15, hy + 0.35, hz - 0.3, -0.9, 0, 0))  # horns
        A.add(sphere(0.07, 6, 4), "#141210", M(sx * 0.2, hy + 0.12, hz + 0.15))
    A.add(sweep([(0, sheer(0.0) - 0.3, -zb + 0.6), (0, sheer(0.0) + 0.6, -zb - 0.2), (0, sheer(0.0) + 1.3, -zb + 0.1)],
                [0.25, 0.18, 0.05], 6), "gold_leaf")
    LIGHTS["boat_tourist_river"] = {"head": [[0, hy, hz]], "tail": [], "left": [], "right": []}


@asset("boat_trang_an", "ships", wear=0.3, note="đò Tràng An / Tam Cốc: a 6 m thin steel sampan, a rower at the stern in a "
       "nón lá and three tourists in orange life vests; paint A = tourists' trousers")
def boat_trang_an(A):
    L = 6.0
    half, sheer = hull2(A, L, 1.2, 0.45, "#4a5a50", n=16, strakes=2, stern=0.3, bow_rise=0.2, stern_rise=0.12, rocker=0.08,
                        lap=0.005, shell=(0.02, 0.1), deck="#5a6a5a", rim="#3a4840", m=M(0, -0.22, 0))
    mh_figure(A, top="#3d5a7a", bottom="#2a2a2c", t_top=0, t_bot=0, hat="nonla",  # noqa: F821
              arms=((-0.70, 0.15), (-0.70, 0.15)), stoop=0.12, height=1.60,
              m=M(0, sheer(0.1) - 0.22, -2.3), target_tris=300)  # noqa: F821
    for sx in (1, -1):
        A.add(sweep([(sx * 0.25, 0.95, -2.0), (sx * 0.7, 0.2, -1.6), (sx * 0.9, -0.1, -1.4)], 0.02, 4), "wood_weathered")
    A.add(box(0.52, 0.02, 3.2), "#ffffff", M(0, -0.09, 0.2), trim="go_nha_san", sheet="highland")
    for k, z in enumerate((-0.8, 0.4, 1.6)):  # seated tourists inside the hull
        A.add(box(0.84, 0.025, 0.24), "#ffffff", M(0, 0.08, z), trim="go_nha_san", sheet="highland")
        _sh_seated(A, M(0, 0.02, z), "#e8742a", W, t_top=0, t_bot=1, hat=None, s=0.92, seat=0.08, reach=0.30, bar_y=0.44)


# ============================================================================================= port / coast
@asset("boat_tug", "ships", wear=0.45, note="tàu lai dắt: a 25 m harbour tug, black tyre fenders all round and a thick "
       "bow fender, a tall wheelhouse with windows all round, towing bitts aft; paint A = hull")
def boat_tug(A):
    L, B = 25.0, 9.0
    y = _sh_hull(A, L, B, 4.2, 2.0, "paint", tint=1, band="#1a1a1c", bow_rise=1.0, stern=0.92, n=10, deck="#6a6a64")
    A.add(box(6.0, 2.4, 9.0), "#f2efe6", M(0, y + 1.2, -0.5), bev=0.1)
    A.add(box(6.04, 0.6, 7.0), "#ffffff", M(0, y + 1.6, -0.5), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(4.6, 2.2, 4.0), "#f2efe6", M(0, y + 3.5, 0.5), bev=0.08)
    A.add(box(4.65, 1.0, 4.05), "#ffffff", M(0, y + 3.8, 0.5), trim="khung_kinh_nhom", sheet="modern")
    A.add(box(5.2, 0.15, 4.6), "#d8d8d2", M(0, y + 4.65, 0.5))
    _sh_mast(A, 0.0, y + 4.7, 4.0)
    for sx in (1, -1):  # twin exhaust stacks
        A.add(box(0.8, 3.0, 1.1), "#2b2f36", M(sx * 1.6, y + 3.9, -3.6, -0.08, 0, 0), bev=0.15)
    for k in range(7):  # tyre fenders along both sides
        f = 0.08 + k * 0.08
        for sx in (1, -1):
            A.add(cyl(0.45, 0.45, 0.35, 8), "tyre", M(sx * (_sh_halfw(B, f, 0.92) + 0.15), y - 0.8, -L / 2 + L * f, 0, 0, pi / 2))
    A.add(sweep([(-2.4, y - 0.4, L / 2 - 4.2), (0, y - 0.2, L / 2 + 0.35), (2.4, y - 0.4, L / 2 - 4.2)], 0.55, 8), "tyre")
    for x in (-1.0, 1.0):
        A.add(cyl(0.3, 0.35, 0.8, 8), "#2b2f36", M(x, y + 0.4, -L / 2 + 3.5))
    A.add(box(B * 0.8, 1.0, 0.25), "#2b2f36", M(0, y + 0.5, -L / 2 + 1.2))
    LIGHTS["boat_tug"] = {"head": [[0, y + 8.5, 0.0]], "tail": [[0, y + 1.0, -L / 2 + 1]], "left": [[B / 2, y + 4.6, 0.5]], "right": [[-B / 2, y + 4.6, 0.5]]}


@asset("boat_cruise", "ships", wear=0.2, note="tàu ngủ đêm Hạ Long: a 40 m white three-deck cruise boat (no sails), dark wood "
       "rails and window frames, a sundeck with loungers and an awning")
def boat_cruise(A):
    L, B = 40.0, 8.0
    half, sheer = hull2(A, L, B, 2.6, "#f2efe6", n=18, strakes=4, stern=0.8, bow_rise=0.8, stern_rise=0.3, rocker=0.35,
                        lap=0.012, alt="#e8e4da", deck="wood", rim="wood_dark", m=M(0, -1.2, 0))
    _sh_bands(A, half, sheer, L, [("#5a3a22", 0.5, 0.1)])
    d = sheer(0.5) - 1.2
    for lvl, (zl, zh, w) in enumerate(((-17.0, 13.0, B - 0.5), (-16.0, 9.0, B - 1.1), (-14.0, 3.0, B - 2.0))):
        y0 = d + lvl * 2.6
        A.add(box(w, 2.4, zh - zl), "#f6f3ea", M(0, y0 + 1.2, (zl + zh) / 2))
        A.add(box(w + 0.04, 1.2, zh - zl - 1.0), "#ffffff", M(0, y0 + 1.3, (zl + zh) / 2), trim="khung_kinh_nhom", sheet="modern")
        A.add(box(w * 0.9, 1.2, zh - zl + 0.04), "#ffffff", M(0, y0 + 1.3, (zl + zh) / 2), trim="khung_kinh_nhom", sheet="modern")
        for k in range(int((zh - zl) / 2.5) + 1):  # dark wood mullions
            for sx in (1, -1):
                A.add(box(0.08, 1.3, 0.15), "wood_dark", M(sx * (w / 2 + 0.03), y0 + 1.3, zl + 0.5 + k * 2.5))
        A.add(box(w + 0.8, 0.16, zh - zl + 1.0), "#f6f3ea", M(0, y0 + 2.48, (zl + zh) / 2))
        for sx in (1, -1):  # wood rail round the deck edge
            A.add(box(0.08, 0.08, zh - zl + 0.8), "#ffffff", M(sx * (w / 2 + 0.35), y0 + 3.4, (zl + zh) / 2), trim="go_lim", sheet="heritage")
    ys = d + 3 * 2.6
    for k in range(4):  # loungers and an awning on the sundeck
        for sx in (1, -1):
            A.add(box(0.7, 0.25, 1.8), "#f2efe6", M(sx * 1.6, ys + 0.2, -12.0 + k * 2.2), bev=0.05)
    A.add(box(4.0, 0.1, 5.0), "canvas", M(0, ys + 2.4, -5.0))
    for x, z in ((1.8, -7.3), (-1.8, -7.3), (1.8, -2.7), (-1.8, -2.7)):
        A.add(cyl(0.05, 0.05, 2.4, 5), "wood_dark", M(x, ys + 1.2, z))
    A.add(box(2.4, 1.8, 2.6), "#f6f3ea", M(0, ys + 0.9, 2.0))  # wheelhouse on top, forward
    A.add(box(2.44, 0.7, 2.64), "glass", M(0, ys + 1.2, 2.0))
    A.add(cyl(0.06, 0.06, 4.0, 5), "wood_dark", M(0, ys + 3.8, 2.0))
    A.add(box(0.03, 0.6, 0.9), "#d3262a", M(0, ys + 5.5, 1.55))
    LIGHTS["boat_cruise"] = {"head": [[0, ys + 5.8, 2.0]], "tail": [[0, d + 2.6, -L / 2 + 1]], "left": [[B / 2, d + 5, 0]], "right": [[-B / 2, d + 5, 0]]}


@asset("boat_kayak", "ships", wear=0.1, note="kayak Hạ Long: a 4.5 m sit-on-top tandem sea kayak with two paddlers in "
       "life vests; paint A = hull")
def boat_kayak(A):
    L, B = 4.5, 0.8
    _sh_hull(A, L, B, 0.35, 0.12, "paint", tint=1, bow_rise=0.12, stern=0.5, n=10)
    for k, z in enumerate((-0.9, 0.7)):  # paddlers sit inside the kayak hull
        _sh_seated(A, M(0, 0.02, z), "#e8742a", "#2a2a2c", t_top=0, t_bot=0, hat=None, s=0.90, seat=0.06, reach=0.34, bar_y=0.45)
        a = 0.35 if k else -0.35  # paddles at opposite strokes
        A.add(cyl(0.02, 0.02, 2.2, 4), "alu", M(0, 0.85, z + 0.35, 0, a, pi / 2))
        for sx in (1, -1):
            A.add(box(0.03, 0.15, 0.45), "#d8302a", M(sx * 1.08 * cos(a), 0.85, z + 0.35 - sx * 1.08 * sin(a), 0, a, 0))


@asset("boat_do_ngang", "ships", wear=0.5, note="đò ngang: a 9 m wooden river-crossing ferry boat with a plank deck, "
       "three motorbikes and their riders standing by them, a long-tail engine at the stern; paint A = hull")
def boat_do_ngang(A):
    L, B = 9.0, 2.6
    half, sheer = hull2(A, L, B, 0.75, "paint", tint=1, n=16, strakes=3, stern=0.6, bow_rise=0.25, stern_rise=0.15,
                        rocker=0.1, alt="paint_matte", deck="wood_weathered", rim="#3a2416", m=M(0, -0.35, 0))
    y = sheer(0.5) - 0.35
    A.add(box(B * 0.85, 0.06, L * 0.7), "#ffffff", M(0, y, 0.2), trim="go_nha_san", sheet="highland")  # plank deck over the gunwales
    for z in (-3.2, 3.2):
        A.add(box(B * 0.65, 0.04, 0.26), "#ffffff", M(0, y - 0.02, z), trim="go_lim", sheet="heritage")
    cols = ["#b8322a", "#2b2f36", "#4a6fa8"]
    for q, x in enumerate((-0.75, 0.0, 0.75)):  # motorbikes across the deck, nose to the bow
        z = 0.6 + (q % 2) * 0.5
        for dz in (0.6, -0.6):
            A.add(cyl(0.28, 0.28, 0.08, 6), "tyre", M(x, y + 0.31, z + dz, 0, 0, pi / 2))
        A.add(box(0.28, 0.45, 1.25), cols[q], M(x, y + 0.6, z), bev=0.06)
        A.add(sphere(0.06, 6, 4), "glass_lamp", M(x, y + 0.88, z + 0.62))
        A.add(box(0.26, 0.08, 0.55), "vinyl", M(x, y + 0.87, z - 0.2), bev=0.03)
        A.add(box(0.55, 0.03, 0.03), "plastic_black", M(x, y + 1.0, z + 0.55))
    for k, (x, z, c) in enumerate(((-0.9, -1.4, "#3d5a7a"), (0.7, -1.6, "#e8e4da"))):
        mh_figure(A, top=c, bottom="#2a2a2c", t_top=0, t_bot=0, hat="nonla" if k else None,  # noqa: F821
                  height=1.62, m=M(x, y, z), target_tris=300)  # noqa: F821
    mh_figure(A, top="#6a5a4a", bottom="#2a2a2c", t_top=0, t_bot=0, hat="nonla",  # noqa: F821
              arms=((-0.55, 0.1), (-0.30, 0.1)), height=1.62, m=M(0, y, -L / 2 + 1.0), target_tris=300)  # noqa: F821
    A.add(box(0.35, 0.3, 0.5), "steel_dark", M(0, sheer(0.0) - 0.1, -L / 2 + 0.3), bev=0.03)
    A.add(cyl(0.03, 0.03, 2.4, 6), "steel", M(0, sheer(0.0) - 0.5, -L / 2 - 0.9, pi / 2 - 0.3, 0, 0))


@asset("fish_cages", "ships", wear=0.5, note="lồng bè: a floating fish-farm raft, a 3 x 4 grid of 3 m square net cages "
       "framed by plank walkways on blue drums, a small stilt hut; waterline y = 0")
def fish_cages(A):
    nx, nz, c = 3, 4, 3.0
    X, Z = nx * c, nz * c
    for i in range(nx + 1):  # walkways
        A.add(box(0.5, 0.08, Z + 0.5), "#ffffff", M(-X / 2 + i * c, 0.35, 0), trim="go_nha_san", sheet="highland")
    for j in range(nz + 1):
        A.add(box(X + 0.5, 0.08, 0.5), "#ffffff", M(0, 0.36, -Z / 2 + j * c), trim="go_lim" if j % 2 else "go_nha_san", sheet="heritage" if j % 2 else "highland")
    for i in range(nx + 1):  # floats under the crossings
        for j in range(nz + 1):
            A.add(cyl(0.3, 0.3, 0.6, 8), "plastic_blue", M(-X / 2 + i * c, 0.05, -Z / 2 + j * c, 0, 0, pi / 2))
    for i in range(nx):  # the water in each cage, a net rim just above it
        for j in range(nz):
            x, z = -X / 2 + (i + 0.5) * c, -Z / 2 + (j + 0.5) * c
            A.add(box(c - 0.5, 0.04, c - 0.5), "#2f4a4a", M(x, 0.0, z))
            for sx in (1, -1):
                A.add(box(0.03, 0.25, c - 0.5), "#3a3a30", M(x + sx * (c / 2 - 0.27), 0.18, z))
                A.add(box(c - 0.5, 0.25, 0.03), "#3a3a30", M(x, 0.18, z + sx * (c / 2 - 0.27)))
    hx, hz = X / 2 + 1.4, Z / 2 - 2.0  # hut on its own float deck at a corner
    A.add(box(3.0, 0.1, 3.4), "#ffffff", M(hx, 0.36, hz), trim="go_nha_san", sheet="highland")
    A.add(box(2.4, 2.0, 2.6), "#a8b8c0", M(hx, 1.4, hz), trim="phen_tre", sheet="highland")
    A.add(box(0.8, 1.6, 0.04), "#2a2622", M(hx, 1.2, hz + 1.31))
    A.add(gable(2.6, 3.0, 0.9, eave=0.2, y0=2.4), "#5a6a7a", M(hx, 0, hz), trim="ton_chong_nong", sheet="modern")
    for dz in (-1.2, 1.2):
        A.add(cyl(0.3, 0.3, 2.8, 8), "plastic_blue", M(hx, 0.05, hz + dz, 0, 0, pi / 2))


# ============================================================================================= life metadata
_SEA = {"cls": "boat", "regions": None, "where": ["sea", "port"], "months": None, "hours": None, "weather": None, "group": [1, 1]}
LIFE.update({
    "ship_container": {**_SEA, "share": 0.35, "sticker": ["main", "container_ship", 0]},
    "ship_tanker": {**_SEA, "share": 0.2, "sticker": ["main", "tanker", 0]},
    "ship_bulk": {**_SEA, "share": 0.3, "sticker": ["main", "bulk", 0]},
    "boat_motor": {**_SEA, "where": ["river", "coast", "port", "sea", "island"], "hours": [6, 19], "group": [1, 2], "share": 0.15,
                   "sticker": ["main", "motorboat", 0]},
    "boat_tug": {**_SEA, "where": ["port"], "group": [1, 2], "share": 0.15},
    "boat_squid": {**_SEA, "regions": ["central_coast"], "where": ["sea", "coast", "port"], "hours": [18, 5], "group": [3, 12], "share": 0.35},
    "boat_fish_central": {**_SEA, "regions": ["central_coast"], "where": ["sea", "coast", "port"], "group": [3, 12], "share": 0.4},
    "boat_fish_north": {**_SEA, "regions": ["red_river"], "where": ["sea", "coast", "port"], "hours": [4, 19], "group": [3, 12], "share": 0.5},
    "boat_fish_south": {**_SEA, "regions": ["mekong", "south_east"], "where": ["sea", "coast", "port", "island"], "group": [3, 12], "share": 0.5},
    "boat_net_raft": {**_SEA, "regions": ["mekong", "central_coast", "red_river"], "where": ["wetland", "river", "coast"], "group": [1, 6], "share": 0.2},
    "boat_barge_loaded": {**_SEA, "regions": ["red_river", "mekong", "south_east"], "where": ["river", "port"], "group": [1, 3], "share": 0.3,
                          "sticker": ["main", "sandbarge", 0]},
    "boat_barge_64": {**_SEA, "regions": ["red_river", "mekong", "south_east"], "where": ["river", "port"], "group": [1, 3], "share": 0.5},
    "boat_barge_rice": {**_SEA, "regions": ["mekong"], "where": ["river", "port", "market"], "group": [1, 4], "share": 0.2},
    "boat_xuong": {**_SEA, "regions": ["mekong"], "where": ["river", "market", "wetland"], "hours": [4, 17], "group": [1, 10], "share": 0.4},
    "boat_tourist_river": {**_SEA, "regions": ["central_coast", "mekong"], "where": ["river"], "hours": [7, 22], "group": [1, 6], "share": 0.2},
    "boat_trang_an": {**_SEA, "regions": ["red_river"], "where": ["river", "wetland"], "hours": [7, 17], "group": [3, 20], "share": 0.6},
    "boat_kayak": {**_SEA, "regions": ["red_river"], "where": ["sea", "island"], "hours": [7, 17], "group": [2, 10], "share": 0.3},
    "boat_do_ngang": {**_SEA, "regions": ["red_river", "mekong", "central_coast", "north_mountains"], "where": ["river"], "hours": [5, 20], "group": [1, 2], "share": 0.3},
    "fish_cages": {**_SEA, "cls": "prop", "regions": ["red_river", "central_coast", "mekong"], "where": ["sea", "coast", "island", "river"], "group": [1, 6], "share": 0.3},
    "boat_cruise": {**_SEA, "regions": ["red_river"], "where": ["sea", "island", "port"], "group": [1, 8], "share": 0.4},
})
for _n, _p in {  # instance paints [A, B] for the tinted parts (first = default)
    "ship_container": [["#2f5f8a", "#000000"], ["#3d7a4a", "#000000"], ["#a8322a", "#000000"], ["#2b2f36", "#000000"]],
    "ship_bulk": [["#2b2f36", "#000000"], ["#7a3328", "#000000"], ["#2f4f7f", "#000000"], ["#3d6a4a", "#000000"]],
    "boat_motor": [["#f2efe6", "#2f6db5"], ["#f2efe6", "#d8cfb8"], ["#c8231c", "#f2efe6"], ["#2f4f7f", "#d8cfb8"]],
    "boat_squid": [["#2f6db5", "#000000"], ["#3d8a5a", "#000000"], ["#f2efe6", "#000000"]],
    "boat_barge_loaded": [["#2f5f9a", "#000000"], ["#6e3b2a", "#000000"], ["#8d9499", "#000000"]],
    "boat_barge_64": [["#2f5f9a", "#000000"], ["#a8322a", "#000000"], ["#8d9499", "#000000"]],
    "boat_xuong": [["#3d5a7a", "#000000"], ["#a8322a", "#000000"], ["#e8e4da", "#000000"], ["#4f7a3a", "#000000"]],
    "boat_trang_an": [["#2a2a2c", "#000000"], ["#3d5a7a", "#000000"], ["#8a7a5a", "#000000"]],
    "boat_tug": [["#2b2f36", "#000000"], ["#a8322a", "#000000"], ["#2f4f7f", "#000000"]],
    "boat_kayak": [["#e8c547", "#000000"], ["#d8302a", "#000000"], ["#2f8ab5", "#000000"], ["#4fa84a", "#000000"]],
    "boat_do_ngang": [["#4a3a2a", "#000000"], ["#2f6a4a", "#000000"], ["#2f5f9a", "#000000"]],
}.items():
    LIFE[_n]["paints"] = _p
