# Part "regional" (pack regional): regional houses, everyday rural houses, crop patches, small fires.
# Executed inside vnkit_d.py's namespace (asset, Asset, M, box, cyl, cone, sphere, blob, hip, gable, loft, LIFE ... in scope).
from vnkit_lib import bevel as _r_bevel, _signed_volume as _r_svol  # noqa: E402
from vnkit_trim import band_material as _r_bmat, trim_uv as _r_tuv, band_tile as _r_btile  # noqa: E402

RP = "regional"
WALL = "#e6d9bd"
TILEC, TILE2C, THATCH, WOODB, WOODD = "#a8512f", "#7d4a35", "#c9a65a", "#7a5232", "#5a3a22"
RTGLASS, RSKYGL = "#162a3a", "#5d7b93"


def rbxy(A, w, h, l, x, y0, z, col, tint=0, ry=0.0):
    A.add(box(w, h, l), col, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint)


def rcy(A, rt, rb, h, x, y0, z, col, seg=6, tint=0):
    A.add(cyl(rt, rb, h, seg), col, M(x, y0 + h / 2, z), tint=tint)


def rleaf(A, x, y, z, L, yaw, pitch, col, w=0.08, tint=0):
    p = xf(xf(box(w, 0.02, L), M(0, 0, L / 2)), M(0, 0, 0, -pitch))
    A.add(p, col, M(x, y, z, 0, yaw, 0), tint=tint)


RLEAF = ["#4f8a3e", "#3f7a34", "#5f9a48"]


# ---------------------------------------------------------------- PBR & trim sheet architectural helpers -----------
def _rt(A, w, h, l, x, y0, z, col, band, sheet, tint=0, bev=0.0, ry=0.0, proj=None, tile=None):
    tr = {"band": band, "sheet": sheet}
    if proj:
        tr["proj"] = proj
    if tile:
        tr["tile"] = tile
    A.add_trim(box(w, h, l), col, tr, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint, bev=bev)


def _rm(A, w, h, l, x, y0, z, col, tint=0, bev=0.0, ry=0.0):
    A.add(box(w, h, l), col, M(x, y0 + h / 2, z, 0, ry, 0), tint=tint, bev=bev)


def _r_add_tri_uv(A, V, F, fuv, col, band, sheet, tint=0):
    """Triangulate quads/tris, keep winding synchronized with UVs, and emit with trim material."""
    TF, TUV = [], []
    for f, u in zip(F, fuv):
        if len(f) == 3:
            TF.append(f)
            TUV.append(list(u))
        else:
            for k in range(1, len(f) - 1):
                TF.append((f[0], f[k], f[k + 1]))
                TUV.append([u[0], u[k], u[k + 1]])
    if _r_svol(V, TF) < 0:
        TF = [tuple(reversed(f)) for f in TF]
        TUV = [list(reversed(u)) for u in TUV]
    A.add((V, TF), col, tint=tint, uv=TUV, mat=_r_bmat(band, sheet))


def _r_plinth(A, w, d, h, x=0.0, z=0.0, sheet="heritage", band="be_da_cham", top_band="gach_bat_trang", top_sheet=None, col="#c8c2b4", top_col="#e0d0c0"):
    h0 = min(0.12, h * 0.35)
    hc = min(0.08, h * 0.25)
    hm = max(0.03, h - h0 - hc)
    _rt(A, w + 0.14, h0, d + 0.14, x, 0.0, z, col, band, sheet, bev=0.01)
    _rt(A, w, hm, d, x, h0, z, col, band, sheet)
    _rt(A, w + 0.08, hc, d + 0.08, x, h0 + hm, z, col, band, sheet, bev=0.008)
    _rt(A, w - 0.04, 0.025, d - 0.04, x, h - 0.025, z, top_col, top_band, top_sheet or sheet)


def _r_steps(A, x, y0, z_top, z_bot, w, n=3, sheet="heritage", band="be_da_cham", col="#c8c2b4"):
    if y0 <= 0.02:
        return
    dz = (z_bot - z_top) / n
    dy = y0 / n
    for i in range(n):
        _rt(A, w, (n - i) * dy, abs(dz) + 0.04, x, 0.0, z_top + (i + 0.5) * dz, col, band, sheet, bev=0.008)


def _r_posts(A, xs, zs, h, col="wood", base_col="#c8c2b4", w=0.20, sheet="highland", band="go_nha_san", pads=True):
    for x in xs:
        for z in zs:
            if pads:
                _rt(A, w * 1.45, 0.12, w * 1.45, x, 0.0, z, base_col, "be_da_cham", "heritage", bev=0.01)
                A.add(cyl(w * 0.48, w * 0.54, h - 0.10, 10), col, M(x, 0.10 + (h - 0.10) / 2, z))
            else:
                A.add(cyl(w * 0.48, w * 0.54, h, 10), col, M(x, h / 2, z))


def _r_ladder(A, x, z, h, col="wood_dark", steps=6, lean=0.35):
    for s in (-0.22, 0.22):
        A.add(cyl(0.032, 0.038, h * 1.12, 6), col, M(x + s, h * 0.52, z, -lean, 0, 0))
    for k in range(1, steps + 1):
        t = k / (steps + 1)
        A.add(box(0.46, 0.045, 0.08), col, M(x, h * t, z + (0.5 - t) * h * sin(lean) * 0.9), bev=0.006)


def _r_weave_wall(A, cx, cz, w, y0, h, col="#ffffff", frame_col="wood_dark", sheet="highland", band="phen_tre", axis="x", bays=4):
    """Framed woven-bamboo wall panel with timber posts, rails & continuous phen_tre trim."""
    if axis == "x":
        _rt(A, w, h, 0.08, cx, y0, cz, col, band, sheet)
        for k in range(bays + 1):
            _rm(A, 0.07, h + 0.02, 0.11, cx - w / 2 + k * w / bays, y0, cz, frame_col, bev=0.006)
        for fy in (0.04, h * 0.48, h - 0.04):
            _rm(A, w + 0.06, 0.06, 0.11, cx, y0 + fy, cz, frame_col)
    else:
        _rt(A, 0.08, h, w, cx, y0, cz, col, band, sheet)
        for k in range(bays + 1):
            _rm(A, 0.11, h + 0.02, 0.07, cx, y0, cz - w / 2 + k * w / bays, frame_col, bev=0.006)
        for fy in (0.04, h * 0.48, h - 0.04):
            _rm(A, 0.11, 0.06, w + 0.06, cx, y0 + fy, cz, frame_col)


def _r_rail(A, x0, x1, z, y0, h=0.85, step=0.45, col="wood", cap_col="wood_dark", baluster_col="wood"):
    L = abs(x1 - x0)
    n = max(2, int(L / step))
    for k in range(n + 1):
        px = x0 + (x1 - x0) * k / n
        _rm(A, 0.055, h, 0.055, px, y0, z, baluster_col, bev=0.006)
    _rm(A, L + 0.08, 0.065, 0.085, (x0 + x1) / 2, y0 + h - 0.02, z, cap_col, bev=0.008)
    _rm(A, L + 0.04, 0.05, 0.06, (x0 + x1) / 2, y0 + 0.08, z, col)


def _r_railz(A, z0, z1, x, y0, h=0.85, step=0.45, col="wood", cap_col="wood_dark"):
    L = abs(z1 - z0)
    n = max(2, int(L / step))
    for k in range(n + 1):
        pz = z0 + (z1 - z0) * k / n
        _rm(A, 0.055, h, 0.055, x, y0, pz, col, bev=0.006)
    _rm(A, 0.085, 0.065, L + 0.08, x, y0 + h - 0.02, (z0 + z1) / 2, cap_col, bev=0.008)


def _r_door(A, x, y0, z, w, h, band="cua_buc_ban_panel", sheet="heritage", col="#ffffff", frame="wood_dark", proj=None):
    _rm(A, w + 0.16, 0.06, 0.12, x, y0, z, frame, bev=0.008)
    _rm(A, w + 0.16, 0.08, 0.12, x, y0 + h - 0.02, z, frame, bev=0.008)
    for sx in (-1, 1):
        _rm(A, 0.07, h, 0.11, x + sx * (w / 2 + 0.03), y0, z, frame, bev=0.006)
    _rt(A, w, h - 0.04, 0.06, x, y0 + 0.02, z - 0.01, col, band, sheet, proj=proj)


def _r_win(A, x, y0, z, w, h, ry=0.0, shut_band="cua_chop_xanh", shut_sheet="indochine", shut_col="#ffffff", frame="wood_dark", shut=True):
    m = M(x, y0, z, 0, ry, 0)
    A.add_trim(box(w + 0.14, 0.07, 0.12), "#e8e0d0", {"band": "phao_chi_cornice", "sheet": "indochine"}, m @ M(0, -0.02, 0.02), bev=0.008)
    A.add_trim(box(w + 0.16, 0.08, 0.12), "#e8e0d0", {"band": "phao_chi_cornice", "sheet": "indochine"}, m @ M(0, h + 0.04, 0.02), bev=0.008)
    A.add(box(w - 0.04, h * 0.50, 0.05), RSKYGL, m @ M(0, h * 0.72, -0.03))
    A.add(box(w - 0.04, h * 0.46, 0.05), RTGLASS, m @ M(0, h * 0.24, -0.03))
    for sx in (-1, 1):
        A.add(box(0.045, h, 0.08), frame, m @ M(sx * (w / 2 - 0.02), h / 2, 0.0))
    A.add(box(0.035, h, 0.07), frame, m @ M(0, h / 2, 0.0))
    A.add(box(w, 0.04, 0.07), frame, m @ M(0, h * 0.62, 0.0))
    if shut:
        lw = w * 0.48
        for sx in (-1, 1):
            A.add_trim(box(lw, h - 0.04, 0.045), shut_col, {"band": shut_band, "sheet": shut_sheet},
                       m @ M(sx * (w / 2 + lw / 2 + 0.03), h / 2, 0.03), bev=0.006)


def _r_shutter_roll(A, x, y0, z, w, h, tint=0):
    _rm(A, w + 0.12, 0.26, 0.26, x, y0 + h - 0.22, z + 0.04, "steel_dark", bev=0.01)
    _rt(A, w, h - 0.12, 0.06, x, y0, z, "#c2c6ca", "cua_cuon", "modern", tint=tint)
    for sx in (-1, 1):
        _rm(A, 0.05, h, 0.08, x + sx * (w / 2 + 0.02), y0, z + 0.02, "steel_dark")


def _r_roof(A, w, d, h, y0, over=0.45, band="ngoi_mui_hai", sheet="heritage", col="#ffffff",
            hp=False, curl=0.0, x=0.0, z=0.0, tint=0, n_x=8, n_z=3, rafters=True, ridge_col="wood_dark", eave_band=None, rows=None, ends=None):
    """Closed continuous-UV gable, hip, or curved roof with rafters, eave border & ridge cap. rows (hip): courses of the
    tile band up each slope, so the tiles keep their size (None: as many as the slope is long). ends (gable): the walls
    under the two gables, (house width, wall depth, wall centre z, wall top y, colour, band, sheet[, tint])."""
    W_tot, D_tot = w + 2.0 * over, d + 2.0 * over
    hw = D_tot / 2.0
    tk = 0.10
    tw, th = _r_btile(band, sheet)
    tw = max(float(tw), 0.5)
    rows = rows or max(1, round(hypot(hw, h) / float(th)))
    V, F, fuv = [], [], []

    if hp:
        # True 4-slope hip roof (ridge length R >= 0.4 along x, or along z if D_tot > W_tot)
        rx = max(0.35, (W_tot - D_tot) / 2.0)
        e0 = [(-W_tot / 2, y0, -hw), (W_tot / 2, y0, -hw), (W_tot / 2, y0, hw), (-W_tot / 2, y0, hw), (-rx, y0 + h, 0.0), (rx, y0 + h, 0.0)]
        e1 = [(p[0] * 0.98, p[1] - tk, p[2] * 0.98) for p in e0]
        V = [(p[0] + x, p[1], p[2] + z) for p in e0 + e1]
        # Top slopes: back, front, right hip, left hip
        slopes = [((0, 1, 5, 4), W_tot), ((2, 3, 4, 5), W_tot), ((1, 2, 5), D_tot), ((3, 0, 4), D_tot)]
        for f, span in slopes:
            a, b, c, d = [V[i] for i in (f if len(f) == 4 else (*f, f[2]))]
            ax = 0 if len(f) == 4 else 2
            at = lambda p, q, t: tuple(p[i] + (q[i] - p[i]) * t for i in range(3))  # noqa: E731
            for k in range(rows):
                t0, t1, o = k / rows, (k + 1) / rows, len(V)
                V += [at(a, d, t0), at(b, c, t0), at(b, c, t1), at(a, d, t1)]
                n = 3 if len(f) == 3 and k == rows - 1 else 4  # (the hip's last course ends in a point)
                F.append(tuple(range(o, o + n)))
                fuv.append([_r_tuv(band, abs(V[o + i][ax] - a[ax]) / tw, 1.0 if i < 2 else 0.0, False, sheet=sheet) for i in range(n)])
        # Bottom soffit & perimeter rim
        for f, span in slopes:
            bf = tuple(reversed([i + 6 for i in f]))
            F.append(bf)
            fuv.append([_r_tuv(band, 0.0, 0.5, False, sheet=sheet)] * len(bf))
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
            F.append((b, a, a + 6, b + 6))
            fuv.append([_r_tuv(band, 0.0, 0.95, False, sheet=sheet)] * 4)
        _r_add_tri_uv(A, V, F, fuv, col, band, sheet, tint=tint)
        # Ridge beam
        _rm(A, 2.0 * rx + 0.35, 0.16, 0.22, x, y0 + h - 0.04, z, ridge_col, bev=0.015)
        if eave_band:
            for sz in (-1, 1):
                _rt(A, W_tot + 0.08, 0.16, 0.12, x, y0 - 0.04, z + sz * (hw + 0.02), col, eave_band, sheet, tint=tint, bev=0.01)
            for sx in (-1, 1):
                _rt(A, 0.12, 0.16, D_tot + 0.08, x + sx * (W_tot / 2 + 0.02), y0 - 0.04, z, col, eave_band, sheet, tint=tint, bev=0.01)
    else:
        m_pts = 2 * n_z + 1
        def ry(sx, tz):
            ck = curl * (abs(sx) ** 2.6) if curl else 0.0
            rk = curl * 0.45 * (abs(sx) ** 2.6) if curl else 0.0
            return y0 + ((1.0 - tz) ** (1.25 if curl else 1.0)) * h + ck * (tz ** 1.5) + rk * (1.0 - tz)

        for layer in (0, 1):
            dy = 0.0 if layer == 0 else -tk
            for ix in range(n_x + 1):
                sx = -1.0 + 2.0 * ix / n_x
                px = x + sx * (W_tot / 2.0)
                for iz in range(-n_z, n_z + 1):
                    tz = abs(iz) / n_z
                    V.append((px, ry(sx, tz) + dy, z + (iz / n_z) * hw))
        n_top = (n_x + 1) * m_pts
        ti = lambda ix, k: ix * m_pts + k  # noqa: E731
        bi = lambda ix, k: n_top + ix * m_pts + k  # noqa: E731
        for ix in range(n_x):
            u0, u1 = (ix / n_x) * W_tot / tw, ((ix + 1) / n_x) * W_tot / tw
            for k in range(m_pts - 1):
                t0, t1 = abs(k - n_z) / n_z, abs(k + 1 - n_z) / n_z
                F.append((ti(ix, k), ti(ix + 1, k), ti(ix + 1, k + 1), ti(ix, k + 1)))
                fuv.append([_r_tuv(band, u0, t0, False, sheet=sheet), _r_tuv(band, u1, t0, False, sheet=sheet),
                            _r_tuv(band, u1, t1, False, sheet=sheet), _r_tuv(band, u0, t1, False, sheet=sheet)])
                F.append((bi(ix, k + 1), bi(ix + 1, k + 1), bi(ix + 1, k), bi(ix, k)))
                fuv.append([_r_tuv(band, u0, t1, False, sheet=sheet)] * 4)
        for ix in range(n_x):
            u0, u1 = (ix / n_x) * W_tot / tw, ((ix + 1) / n_x) * W_tot / tw
            F.append((bi(ix, 0), bi(ix + 1, 0), ti(ix + 1, 0), ti(ix, 0)))
            fuv.append([_r_tuv(band, u0, 1.0, False, sheet=sheet), _r_tuv(band, u1, 1.0, False, sheet=sheet),
                        _r_tuv(band, u1, 0.92, False, sheet=sheet), _r_tuv(band, u0, 0.92, False, sheet=sheet)])
            km = m_pts - 1
            F.append((ti(ix, km), ti(ix + 1, km), bi(ix + 1, km), bi(ix, km)))
            fuv.append([_r_tuv(band, u0, 0.92, False, sheet=sheet), _r_tuv(band, u1, 0.92, False, sheet=sheet),
                        _r_tuv(band, u1, 1.0, False, sheet=sheet), _r_tuv(band, u0, 1.0, False, sheet=sheet)])
        for k in range(m_pts - 1):
            F.append((ti(0, k), ti(0, k + 1), bi(0, k + 1), bi(0, k)))
            fuv.append([_r_tuv(band, 0.0, 0.5, False, sheet=sheet)] * 4)
            F.append((bi(n_x, k), bi(n_x, k + 1), ti(n_x, k + 1), ti(n_x, k)))
            fuv.append([_r_tuv(band, 0.0, 0.5, False, sheet=sheet)] * 4)
        _r_add_tri_uv(A, V, F, fuv, col, band, sheet, tint=tint)
        for ix in range(n_x):
            sx0, sx1 = -1.0 + 2.0 * ix / n_x, -1.0 + 2.0 * (ix + 1) / n_x
            px0, px1 = x + sx0 * (W_tot / 2.0), x + sx1 * (W_tot / 2.0)
            py0, py1 = ry(sx0, 0.0), ry(sx1, 0.0)
            A.add(box(hypot(px1 - px0, py1 - py0) + 0.03, 0.16, 0.22), ridge_col,
                  M(0.5 * (px0 + px1), 0.5 * (py0 + py1) + 0.04, z, 0, 0, atan2(py1 - py0, px1 - px0)), bev=0.01)
        if eave_band:
            for sz in (-1, 1):
                _rt(A, W_tot + 0.08, 0.16, 0.12, x, y0 - 0.04, z + sz * (hw + 0.02), col, eave_band, sheet, tint=tint, bev=0.01)

    if ends:
        gw, gd, gz, gy, gcol, gband, gsheet, *gt = ends
        zs = [z + iz / n_z * hw for iz in range(-n_z, n_z + 1)]
        zs = sorted({max(gz - gd / 2, min(gz + gd / 2, q)) for q in zs} | {gz - gd / 2, gz + gd / 2})
        for s in (-1, 1):
            under = lambda q: ry(s * gw / W_tot, abs(q - z) / hw) - tk + 0.03  # noqa: E731
            A.add_trim(gable_end(x + s * (gw / 2 - 0.07), zs, gy, under), gcol, {"band": gband, "sheet": gsheet}, tint=(gt or [0])[0])

    if rafters:
        nr = max(5, int(W_tot / 0.65))
        for i in range(nr + 1):
            rx_i = x - W_tot / 2 + 0.16 + (W_tot - 0.32) * i / nr
            if hp and abs(rx_i - x) > max(0.2, (W_tot - D_tot) / 2.0):
                continue
            at_y = (lambda t: y0 + h * (1 - t)) if hp else (lambda t: ry((rx_i - x) / (W_tot / 2), t))
            (ya, za), (yb, zb) = ((at_y(t) - tk - 0.045, t * hw) for t in (0.5, 0.97))  # (the part seen under the eave; it follows the curve)
            for sz in (-1, 1):
                A.add(box(0.05, 0.06, hypot(zb - za, yb - ya)), "wood_dark", M(rx_i, (ya + yb) / 2, z + sz * (za + zb) / 2, sz * atan2(ya - yb, zb - za), 0, 0))


# ---------------------------------------------------------------- regional architecture --------------------------
# Source notes (checked by fetching the pages, 2026-11): only what each page says is cited; sizes/colours are modelling choices.
@asset("house_stilt", RP, wear=0.25, note="nhà sàn Thái/Tày: stilt house ~10 x 7 m, floor 1.9 m up, woven bamboo walls, front balcony with rail, hip thatch roof, "
       "ladder; paint A = roof")
def house_stilt(A):
    _r_posts(A, (-3.6, -1.2, 1.2, 3.6), (-2.0, 2.0), 1.9, col="wood", w=0.22)
    for x in (-3.6, -1.2, 1.2, 3.6):
        _rm(A, 0.22, 0.12, 4.4, x, 1.20, 0, "wood_dark", bev=0.008)
        for sz in (-1, 1):
            A.add(box(0.08, 0.85, 0.08), "wood_dark", M(x, 1.55, sz * 1.65, sz * 0.55, 0, 0))
    _rt(A, 8.6, 0.22, 5.0, 0, 1.90, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.015)
    for cz, w_ in ((1.96, 7.8), (-2.06, 7.8)):
        _r_weave_wall(A, 0, cz, w_, 2.12, 1.92, bays=6)
    for sx in (-1, 1):
        _r_weave_wall(A, sx * 3.86, -0.05, 4.02, 2.12, 1.92, axis="z", bays=4)
    _r_door(A, 0.6, 2.12, 2.00, 1.0, 1.5, band="go_nha_san", sheet="highland", col="#c8a880")
    for x in (-2.6, 2.6):
        _r_win(A, x, 2.95, 2.00, 0.72, 0.65, shut_band="phen_tre", shut_sheet="highland")
    _rt(A, 8.6, 0.14, 1.6, 0, 2.02, 2.9, "#d8c0a0", "go_nha_san", "highland", bev=0.01)
    _r_rail(A, -4.2, 4.2, 3.65, 2.12, 0.88, 0.42)
    _r_railz(A, 2.1, 3.65, -4.2, 2.12, 0.88, 0.42)
    _r_railz(A, 2.1, 3.65, 4.2, 2.12, 0.88, 0.42)
    _r_roof(A, 9.6, 6.0, 3.0, 4.02, over=0.70, band="tranh_la", sheet="highland", col="#ffffff", hp=True, tint=1, eave_band="tranh_la_eave")
    for s in (-1, 1):
        A.add(box(0.11, 1.15, 0.11), "wood", M(s * 2.1, 7.35, 0, 0, 0, s * 0.5), bev=0.01)
    _r_ladder(A, 0.6, 4.15, 1.95, steps=7)


@asset("house_stilt_long", RP, wear=0.25, note="nhà dài Ê Đê: long narrow stilt house ~24 x 6 m, floor 1.6 m, woven walls, front veranda + rail, low "
       "thatch gable roof with ridge, front stair; paint A = roof")
def house_stilt_long(A):
    _r_posts(A, [-11 + 2.0 * i for i in range(12)], (-2.2, 2.2), 1.6, col="wood", w=0.20)
    for i in range(12):
        _rm(A, 0.16, 0.10, 4.7, -11 + 2.0 * i, 1.10, 0, "wood_dark", bev=0.008)
    _rt(A, 24.0, 0.22, 5.6, 0, 1.60, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.015)
    _r_weave_wall(A, 0, 2.28, 22.0, 1.82, 1.50, bays=12)
    _r_weave_wall(A, 0, -2.28, 22.0, 1.82, 1.50, bays=12)
    for sx in (-1, 1):
        _r_weave_wall(A, sx * 10.96, 0.0, 4.56, 1.82, 1.50, axis="z", bays=4)
    for x in range(-7, 10, 3):
        _r_win(A, x, 2.25, 2.34, 0.72, 0.55, shut_band="phen_tre", shut_sheet="highland")
    _r_door(A, -9.5, 1.82, 2.34, 1.0, 1.35, band="go_nha_san", sheet="highland", col="#c8a880")
    _rt(A, 22.0, 0.12, 1.25, 0, 1.80, 3.0, "#d8c0a0", "go_nha_san", "highland", bev=0.01)
    _r_rail(A, -11.0, 11.0, 3.55, 1.82, 0.80, 0.65)
    _r_roof(A, 23.0, 5.2, 2.6, 3.30, over=0.90, band="tranh_la", sheet="highland", col="#ffffff", hp=False, tint=1, n_x=12, n_z=3, eave_band="tranh_la_eave", ends=(22.0, 4.56, 0.0, 3.30, "#ffffff", "phen_tre", "highland"))
    for s in (-1, 1):
        A.add(box(0.11, 1.25, 0.11), "wood", M(s * 11.8, 6.2, 0, 0, 0, s * 0.45), bev=0.01)
    _rt(A, 1.6, 0.12, 1.6, -9.5, 1.55, 3.9, "#d8c0a0", "go_nha_san", "highland", bev=0.01)
    _r_ladder(A, -9.5, 4.95, 1.6, steps=6)


@asset("house_rong", RP, wear=0.30, note="nhà rông Ba Na/Gia Rai: communal house on posts, floor 2.6 m, very tall steep 'axe-blade' thatch roof ~19 m, crossed "
       "ridge horns, high ladder, 8 x 5 m base")
def house_rong(A):
    _r_posts(A, (-3.2, -1.1, 1.1, 3.2), (-1.8, 1.8), 2.6, col="wood", w=0.32)
    for x in (-3.2, 0.0, 3.2):
        _rm(A, 0.24, 0.14, 4.4, x, 1.50, 0, "wood_dark", bev=0.01)
        for sz in (-1, 1):
            A.add(box(0.10, 1.1, 0.10), "wood_dark", M(x, 2.05, sz * 1.4, sz * 0.55, 0, 0))
    _rt(A, 8.0, 0.28, 4.6, 0, 2.60, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.02)
    _r_weave_wall(A, 0, 1.68, 6.0, 2.88, 1.30, bays=6)
    _r_weave_wall(A, 0, -1.68, 6.0, 2.88, 1.30, bays=6)
    for sx in (-1, 1):
        _r_weave_wall(A, sx * 2.98, 0, 3.36, 2.88, 1.30, axis="z", bays=4)
    _r_door(A, 0, 2.88, 1.72, 1.0, 1.05, band="go_nha_san", sheet="highland", col="#c8a880")
    _r_rail(A, -3.9, 3.9, 2.30, 2.88, 0.72, 0.55)
    # 6-tier concave soaring axe-blade thatch roof with continuous UVs & layered eave skirts
    tw, _ = _r_btile("tranh_la", "highland")
    tiers = 6
    secs = []
    for k in range(tiers + 1):
        t = k / tiers
        y_k = 4.10 + 14.0 * t
        hx_k = 3.8 + 1.8 * (t ** 1.25)
        hz_k = 2.6 * ((1.0 - t) ** 1.18)
        hz_k = max(0.06, hz_k)
        secs.append((hx_k, hz_k, y_k))
    V, F, fuv = [], [], []
    for k in range(tiers):
        x0, z0, y0_ = secs[k]
        x1, z1, y1_ = secs[k + 1]
        v0 = len(V)
        V.extend([(-x0, y0_, -z0), (x0, y0_, -z0), (x0, y0_, z0), (-x0, y0_, z0),
                  (-x1, y1_, -z1), (x1, y1_, -z1), (x1, y1_, z1), (-x1, y1_, z1)])
        t_a, t_b = 1.0 - k / tiers, 1.0 - (k + 1) / tiers
        for a, b, span in ((v0 + 0, v0 + 1, 2 * x0), (v0 + 2, v0 + 3, 2 * x0), (v0 + 1, v0 + 2, 2 * z0), (v0 + 3, v0 + 0, 2 * z0)):
            F.append((a, b, b + 4, a + 4))
            fuv.append([_r_tuv("tranh_la", 0, t_a, False, sheet="highland"), _r_tuv("tranh_la", span / tw, t_a, False, sheet="highland"),
                        _r_tuv("tranh_la", span / tw, t_b, False, sheet="highland"), _r_tuv("tranh_la", 0, t_b, False, sheet="highland")])
        if k == 0:
            F.append((v0 + 3, v0 + 2, v0 + 1, v0 + 0))
            fuv.append([_r_tuv("tranh_la", 0, 0.5, False, sheet="highland")] * 4)
        if k == tiers - 1:
            F.append((v0 + 4, v0 + 5, v0 + 6, v0 + 7))
            fuv.append([_r_tuv("tranh_la", 0, 0.1, False, sheet="highland")] * 4)
    _r_add_tri_uv(A, V, F, fuv, "#ffffff", "tranh_la", "highland")
    # Dark thatch eave bands at tier steps + bamboo ridge + crossed horns
    for y_b, w_b, d_b in ((4.12, 7.65, 5.25), (8.40, 8.60, 3.30), (13.0, 9.80, 1.85)):
        for sz in (-1, 1):
            _rt(A, w_b, 0.28, 0.14, 0, y_b, sz * (d_b / 2), "#d8c8a0", "tranh_la_eave", "highland", bev=0.01)
    _rm(A, 11.4, 0.28, 0.28, 0, 17.95, 0, "wood_dark", bev=0.02)
    for s in (1, -1):
        for t in (1, -1):
            A.add(box(0.20, 2.7, 0.20), "wood", M(s * 5.5, 18.6, 0, 0, 0, s * t * 0.45), bev=0.015)
    _rt(A, 1.6, 0.18, 1.4, 0, 2.50, 2.9, "#d8c0a0", "go_nha_san", "highland", bev=0.01)
    _r_ladder(A, 0, 4.0, 2.6, steps=8)


@asset("house_ruong", RP, wear=0.25, note="nhà rường Huế: timber house 12 x 8 m on a stone plinth, curved-ridge dark tiled roof with tile ribs, columns, "
       "porch, screen wall + pots; paint A = roof tile")
def house_ruong(A):
    _r_plinth(A, 13.0, 9.0, 0.50)
    _r_steps(A, 0.0, 0.50, 4.45, 5.05, 2.2, 3)
    # Main lime-plaster & timber hall + 4 veranda columns on stone bases + carved doors
    _rt(A, 11.0, 2.40, 7.0, 0, 0.50, -0.4, "#e6d9bd", "vua_voi_reu", "heritage", bev=0.015)
    _rt(A, 11.12, 0.36, 7.12, 0, 0.50, -0.4, "#ffffff", "da_ong", "heritage")
    for x in (-4.5, -1.5, 1.5, 4.5):
        _rt(A, 0.42, 0.16, 0.42, x, 0.50, 3.6, "#c8c2b4", "be_da_cham", "heritage", bev=0.01)
        A.add(cyl(0.14, 0.16, 2.50, 10), "wood", M(x, 0.66 + 1.25, 3.6))
        _rm(A, 0.18, 0.16, 0.55, x, 2.86, 3.35, "wood_dark", bev=0.01)
    _rm(A, 10.2, 0.16, 0.28, 0, 2.98, 3.6, "wood_dark", bev=0.01)
    for x in (-3.0, 0.0, 3.0):
        _r_door(A, x, 0.50, 3.12, 2.0, 1.95, band="cua_buc_ban", sheet="heritage", proj="fit")
    # Curved Huế yin-yang tile roof (paint A = roof tile, tint=1) + upturned corner finials
    _r_roof(A, 12.6, 7.6, 3.15, 3.10, over=0.60, band="ngoi_am_duong", sheet="heritage", col="#ffffff",
            hp=False, curl=0.78, tint=1, n_x=10, n_z=4, rafters=True, ridge_col="stone", ends=(11.0, 7.0, -0.4, 2.88, "#e6d9bd", "vua_voi_reu", "heritage"))
    for s in (1, -1):
        A.add(sweep([(s * 6.85, 6.8, 0), (s * 7.05, 7.25, 0), (s * 7.15, 7.65, 0)], [0.09, 0.06, 0.02], 6), "stone")
        for t in (1, -1):
            A.add(sweep([(s * 6.85, 3.85, t * 4.3), (s * 7.0, 4.18, t * 4.42), (s * 7.08, 4.45, t * 4.50)], [0.08, 0.05, 0.018], 6), "stone")
    # Front feng-shui screen wall (bức bình phong) + ceramic bonsai pots
    _r_plinth(A, 3.7, 0.72, 0.20, 0.0, 6.2)
    _rt(A, 3.4, 1.65, 0.44, 0, 0.20, 6.2, "#d8ccb0", "vua_voi_reu", "heritage", bev=0.015)
    _rt(A, 3.7, 0.22, 0.68, 0, 1.85, 6.2, "#a67c68", "ngoi_am_duong", "heritage", bev=0.012)
    _rt(A, 1.35, 0.88, 0.08, 0, 0.55, 5.95, "#ffffff", "son_thep_frieze", "heritage", bev=0.008)
    for x in (-3.3, 3.3):
        A.add(lathe([(0.44, 0), (0.60, 0.55), (0.64, 0.65), (0.48, 0.65), (0.0, 0.52)], 10), "terracotta", M(x, 0, 5.0))
        bush(A, random.Random(3), (x, 1.2, 5.0), (0.6, 0.62, 0.6), 120, RLEAF, 0.3)


@asset("house_phoco", RP, wear=0.25, note="Hội An phố cổ: row of three yellow joined shophouses 12.6 x 9 m, 1-2 storey, tiled roofs with tile ribs, shutters, "
       "wooden fronts, red lanterns; paint A = wall yellow")
def house_phoco(A):
    xs, ws, hs = (-4.2, 0, 4.2), (4.1, 4.2, 4.1), (6.0, 4.4, 5.4)
    for x, w, h in zip(xs, ws, hs):
        _rt(A, w, h, 8.6, x, 0, 0, "#ffffff", "tuong_vang_kem", "indochine", tint=1, bev=0.015)
        _rt(A, w + 0.06, 0.36, 8.70, x, 0.0, 0, "#c8c2b4", "phao_chi_plinth", "indochine")
        # Stepped firewall parapets (tường hồi)
        for sx in (-1, 1):
            _rt(A, 0.16, 1.95, 8.8, x + sx * (w / 2 - 0.06), h, 0, "#ffffff", "tuong_vang_kem", "indochine", tint=1, bev=0.01)
        # Folding timber shopfront (cửa bàn khoa)
        _r_door(A, x, 0.12, 4.30, w * 0.88, 2.55, band="cua_buc_ban", sheet="heritage", proj="fit")
        _rm(A, w + 0.04, 0.18, 0.22, x, 2.75, 4.35, "wood_dark", bev=0.01)
        if h > 5:
            for s in (1, -1):
                _r_win(A, x + s * w * 0.24, h - 2.1, 4.30, 0.68, 1.15, shut=True)
            _r_roof(A, w + 0.10, 1.4, 0.62, 3.10, over=0.12, band="ngoi_ta_reu", sheet="indochine", col="#ffffff", x=x, z=4.8, n_x=6, n_z=2, rafters=True)
        _r_roof(A, w + 0.12, 9.2, 1.85, h, over=0.28, band="ngoi_ta_reu", sheet="indochine", col="#ffffff", x=x, n_x=6, n_z=3, rafters=True, ends=(w, 8.6, 0.0, h - 0.02, "#ffffff", "tuong_vang_kem", "indochine", 1))
    # Hanging red Hội An silk lanterns with golden tassels
    for x in (-2.1, 0.0, 2.1, 4.2, 6.0):
        A.add(cyl(0.016, 0.016, 0.42, 6), "wood_dark", M(x, 2.95, 4.75))
        A.add(sphere(0.22, 10, 6), "wood_lacquer_red", M(x, 2.55, 4.75, 0, 0, 0, 1, 1.25, 1))
        A.add(cyl(0.08, 0.08, 0.06, 8), "gold_leaf", M(x, 2.28, 4.75))


@asset("house_phoco_hn", RP, wear=0.25, note="Hà Nội phố cổ nhà ống: narrow 3-storey tube house 4 x 12 m, balconies with rails, shutters, tiled roof with ribs, "
       "shop front + blank sign; paint A = wall colour (ochre/pale yellow)")
def house_phoco_hn(A):
    _rt(A, 4.0, 9.0, 12.0, 0, 0, 0, "#ffffff", "tuong_vang_kem", "indochine", tint=1, bev=0.02)
    _rt(A, 4.08, 0.42, 12.08, 0, 0, 0, "#c8c2b4", "phao_chi_plinth", "indochine")
    for sx in (-1, 1):
        _rt(A, 0.22, 9.0, 0.14, sx * 1.89, 0, 6.0, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
    # Ground folding wooden shopfront + awning + blank signboard
    _r_door(A, 0, 0.10, 6.04, 3.35, 2.58, band="cua_buc_ban", sheet="heritage", proj="fit")
    _rt(A, 4.10, 0.22, 0.72, 0, 2.98, 6.15, "#8a8478", "phao_chi_cornice", "indochine", bev=0.012)
    _rm(A, 3.06, 0.56, 0.06, 0, 3.36, 6.53, "steel_dark")
    _rm(A, 2.98, 0.48, 0.08, 0, 3.38, 6.56, "#f2efe6", bev=0.01)
    # Upper 2 Indochine storeys with wrought-iron balconies, handrails, flower pots & green louvered shutters
    for y in (3.9, 6.5):
        _rt(A, 3.65, 0.18, 0.92, 0, y, 6.40, "#c8c2b4", "gach_bong", "indochine", bev=0.012)
        _rt(A, 3.55, 0.78, 0.04, 0, y + 0.18, 6.83, "#ffffff", "lan_can_sat", "indochine")
        _rt(A, 3.65, 0.06, 0.08, 0, y + 0.96, 6.83, "#ffffff", "lan_can_tay_vin", "indochine", bev=0.008)
        for sx in (-1, 1):
            _rt(A, 0.04, 0.78, 0.88, sx * 1.76, y + 0.18, 6.40, "#ffffff", "lan_can_sat", "indochine")
            _rm(A, 0.06, 0.82, 0.06, sx * 1.76, y + 0.18, 6.83, "steel_dark", bev=0.008)
        _r_win(A, -0.82, y + 0.45, 6.03, 0.96, 1.58, shut=True)
        _r_win(A, 1.02, y + 0.45, 6.03, 0.70, 1.48, shut=True)
        _rt(A, 4.14, 0.14, 0.18, 0, y + 2.40, 6.04, "#f2efe4", "phao_chi_cornice", "indochine", bev=0.01)
        A.add(lathe([(0.10, 0), (0.14, 0.22), (0.0, 0.20)], 8), "terracotta", M(-1.45, y + 0.18, 6.38))
        bush(A, random.Random(4), (-1.45, y + 0.50, 6.38), (0.22, 0.22, 0.22), 30, RLEAF)
    _rt(A, 4.08, 0.22, 0.14, 0, 8.88, 6.02, "#ffffff", "bong_gio_co", "indochine")
    _r_roof(A, 4.2, 12.4, 1.2, 9.0, over=0.20, band="ngoi_ta_reu", sheet="indochine", col="#ffffff", n_x=8, n_z=3, ends=(4.0, 12.0, 0.0, 8.98, "#ffffff", "tuong_vang_kem", "indochine", 1))
    _rt(A, 0.65, 0.52, 0.65, 1.0, 9.6, -2.0, "#a8a49c", "phao_chi_plinth", "indochine", bev=0.015)


@asset("house_cap4", RP, wear=0.20, note="nhà cấp 4: single-storey brick house ~9 x 6 m, low gable roof (tôn/tile) with ridge cap, front porch, door, windows "
       "with shutters, small blank sign; paint A = wall, paint B = roof")
def house_cap4(A):
    _r_plinth(A, 8.2, 5.8, 0.30, sheet="heritage", band="be_da_cham", top_band="gach_bat_trang")
    _r_steps(A, 0.0, 0.30, 3.72, 4.08, 1.8, 2)
    _rt(A, 7.6, 2.80, 5.2, 0, 0.30, -0.2, "#ffffff", "son_ngoai_that", "modern", tint=1, bev=0.015)
    _rt(A, 7.70, 0.42, 5.30, 0, 0.30, -0.2, "#c8c2b4", "phao_chi_plinth", "indochine")
    _r_door(A, 0.0, 0.30, 2.42, 1.12, 2.02, band="go_lim", sheet="heritage", col="#d4b494")
    for x in (-2.4, 2.4):
        _r_win(A, x, 1.18, 2.42, 1.08, 1.10, shut=True)
    for sx in (-1, 1):
        _r_win(A, sx * 3.82, 1.18, -0.2, 0.96, 1.05, ry=sx * pi / 2, shut=True)
    _rm(A, 0.94, 0.58, 0.06, 2.6, 2.38, 2.45, "steel_dark")
    _rm(A, 0.88, 0.52, 0.07, 2.6, 2.40, 2.47, "#f2efe6", bev=0.008)
    _rt(A, 4.2, 0.28, 1.25, 0, 0.02, 3.2, "#d8d0c0", "gach_bat_trang", "heritage", bev=0.01)
    _rt(A, 4.0, 0.16, 1.25, 0, 2.58, 3.2, "#a8a49c", "phao_chi_cornice", "indochine", bev=0.012)
    for x in (-1.8, 1.8):
        _rt(A, 0.24, 0.14, 0.24, x, 0.30, 3.7, "#c8c2b4", "phao_chi_plinth", "indochine", bev=0.01)
        A.add(cyl(0.09, 0.10, 2.20, 10), "#e8e0d0", M(x, 0.44 + 1.10, 3.7))
        _rt(A, 0.26, 0.12, 0.26, x, 2.48, 3.7, "#e8e0d0", "phao_chi_cornice", "indochine", bev=0.008)
        A.add(lathe([(0.12, 0), (0.16, 0.26), (0.0, 0.24)], 8), "terracotta", M(x, 0.30, 3.25))
        bush(A, random.Random(4), (x, 0.68, 3.25), (0.24, 0.24, 0.24), 30, RLEAF)
    _r_roof(A, 8.4, 6.4, 1.9, 3.10, over=0.40, band="ton_chong_nong", sheet="modern", col="#ffffff", tint=2, n_x=10, n_z=3, ends=(7.6, 5.2, -0.2, 3.08, "#ffffff", "son_ngoai_that", "modern", 1))
    _rt(A, 0.52, 1.0, 0.52, -3.3, 3.1, -1.5, "#b8b2a4", "da_ong", "heritage", bev=0.012)


@asset("house_tube_new", RP, wear=0.10, note="nhà ống mới: modern 4-storey tube house 4.5 x 12 m, balconies with rails, door + rolling shutter, windows, blank "
       "sign board, flat roof with water tank; paint A = facade, paint B = balcony/trim colour")
def house_tube_new(A):
    _rt(A, 4.5, 13.0, 12.0, 0, 0, 0, "#ffffff", "son_ngoai_that", "modern", tint=1, bev=0.02)
    _rt(A, 4.58, 2.85, 0.14, 0, 0.0, 5.96, "#c8c4bc", "gach_op_granite", "modern", bev=0.01)
    _r_shutter_roll(A, -0.70, 0.10, 6.04, 2.38, 2.50)
    _r_door(A, 1.60, 0.10, 6.04, 0.85, 2.10, band="khung_kinh_nhom", sheet="modern", frame="alu")
    _rt(A, 4.54, 0.20, 0.92, 0, 2.70, 6.42, "#ffffff", "son_ngoai_that", "modern", tint=2, bev=0.012)
    _rm(A, 3.44, 0.58, 0.07, 0, 3.04, 6.50, "steel_dark")
    _rm(A, 3.36, 0.52, 0.09, 0, 3.06, 6.52, "#f2efe6", bev=0.01)
    for k in range(1, 4):
        y = 0.4 + k * 3.2
        _rt(A, 4.54, 0.22, 1.02, 0, y + 2.70, 6.45, "#ffffff", "son_ngoai_that", "modern", tint=2, bev=0.012)
        _rt(A, 4.54, 0.07, 0.07, 0, y + 3.68, 6.92, "#ffffff", "inox", "modern", tint=2, bev=0.006)
        _rt(A, 4.24, 0.74, 0.04, 0, y + 2.94, 6.92, "#ffffff", "chuong_cop" if k == 2 else "lan_can_sat", "modern" if k == 2 else "indochine")
        for sx in (-1, 1):
            _rt(A, 0.04, 0.74, 0.90, sx * 2.18, y + 2.94, 6.46, "#ffffff", "chuong_cop" if k == 2 else "lan_can_sat", "modern" if k == 2 else "indochine")
            _rm(A, 0.06, 0.80, 0.06, sx * 2.18, y + 2.92, 6.92, "alu", bev=0.006)
        _r_win(A, -0.90, y + 0.70, 6.03, 1.22, 1.50, shut_band="khung_kinh_nhom", shut_sheet="modern", frame="alu", shut=False)
        _r_door(A, 1.00, y + 0.50, 6.03, 0.90, 1.92, band="khung_kinh_nhom", sheet="modern", frame="alu")
        _rt(A, 0.76, 0.48, 0.26, 1.72, y + 0.55, 6.14, "#d8dcde", "inox", "modern", bev=0.015)
        A.add(cyl(0.18, 0.18, 0.06, 10), "steel_dark", M(1.62, y + 0.79, 6.26, pi / 2, 0, 0))
        A.add(lathe([(0.12, 0), (0.15, 0.24), (0.0, 0.22)], 8), "terracotta", M(-1.72, y + 2.92, 6.42))
        bush(A, random.Random(4), (-1.72, y + 3.24, 6.42), (0.22, 0.22, 0.22), 30, RLEAF)
    _rt(A, 4.62, 0.30, 12.12, 0, 12.90, 0, "#ffffff", "son_ngoai_that", "modern", tint=2, bev=0.015)
    _rt(A, 4.54, 0.70, 0.18, 0, 13.20, 5.95, "#ffffff", "bong_gio_hien_dai", "modern")
    for sx in (-1.55, -0.85):
        _rm(A, 0.06, 0.42, 0.8, sx, 13.20, -3.5, "steel_dark")
    A.add(lathe([(0.54, 0.0), (0.56, 1.05), (0.48, 1.22), (0.0, 1.25)], 14), "alu", M(-1.2, 13.52, -3.5))
    A.add(cyl(0.22, 0.22, 1.4, 10), "alu", M(0.4, 14.0, -1.2, 0, 0, pi / 2))
    for k in range(6):
        A.add(cyl(0.03, 0.03, 1.2, 6), "steel_dark", M(-0.15 + k * 0.22, 13.6, -0.6, 0.55, 0, 0))
    _rt(A, 1.15, 1.05, 1.15, 1.4, 13.20, -4.5, "#b8b4ac", "gach_op_granite", "modern", bev=0.015)


@asset("house_mekong", RP, wear=0.30, note="nhà sàn Nam Bộ ven kênh: wooden house on stilts over the canal bank, nipa-palm roof with thick eave, veranda rail, "
       "small jetty, 7 x 5 m")
def house_mekong(A):
    _r_posts(A, (-2.8, 0.0, 2.8), (-1.8, 1.8), 1.5, col="wood", w=0.18, pads=False)
    for x in (-2.8, 0.0, 2.8):
        _rm(A, 0.14, 0.10, 4.0, x, 0.95, 0, "wood_dark", bev=0.008)
    _rt(A, 7.2, 0.18, 4.6, 0, 1.50, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.015)
    _r_weave_wall(A, 0, 1.58, 6.2, 1.68, 2.02, bays=6)
    _r_weave_wall(A, 0, -1.98, 6.2, 1.68, 2.02, bays=6)
    for sx in (-1, 1):
        _r_weave_wall(A, sx * 3.08, -0.2, 3.56, 1.68, 2.02, axis="z", bays=4)
    _r_door(A, 0.8, 1.68, 1.62, 1.0, 1.52, band="go_nha_san", sheet="highland", col="#c8a880")
    _r_win(A, -1.8, 2.48, 1.62, 0.90, 0.72, shut=True)
    _r_roof(A, 7.2, 4.8, 2.1, 3.70, over=0.50, band="tranh_la", sheet="highland", col="#ffffff", hp=False, n_x=8, n_z=3, eave_band="tranh_la_eave", ends=(6.2, 3.56, -0.2, 3.68, "#ffffff", "phen_tre", "highland"))
    _rt(A, 7.2, 0.12, 1.2, 0, 1.54, 2.9, "#d8c0a0", "go_nha_san", "highland", bev=0.01)
    _r_rail(A, -3.5, 3.5, 3.45, 1.66, 0.80, 0.50)
    _rt(A, 1.05, 0.10, 4.0, 3.3, 0.50, 4.5, "#c8a880", "go_nha_san", "highland", bev=0.01)
    for z in (3.0, 4.5, 6.0):
        A.add(cyl(0.07, 0.08, 1.0, 8), "wood_dark", M(3.3, 0.50, z))


@asset("house_hmong", RP, wear=0.35, note="nhà trình tường H'Mông (Hà Giang): low rammed-earth house 9 x 6 m, thick walls, small windows, yin-yang tile roof "
       "with tile ribs, stone fence; paint A = earth wall")
def house_hmong(A):
    _rt(A, 8.4, 2.70, 5.4, 0, 0, 0, "#ffffff", "trinh_tuong", "highland", tint=1, bev=0.025)
    _rt(A, 8.54, 0.36, 5.54, 0, 0, 0, "#b8b2a4", "be_da_cham", "heritage", bev=0.015)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _rt(A, 0.36, 2.68, 0.36, sx * 4.10, 0, sz * 2.60, "#c8c2b4", "be_da_cham", "heritage", bev=0.012)
    _r_door(A, 0, 0, 2.72, 1.02, 1.82, band="go_nha_san", sheet="highland", col="#c8a880")
    for x in (-2.6, 2.6):
        _r_win(A, x, 1.48, 2.72, 0.48, 0.48, shut=True, shut_band="go_nha_san", shut_sheet="highland", shut_col="#b89870")
    _r_roof(A, 9.2, 6.2, 1.7, 2.70, over=0.45, band="ngoi_am_duong", sheet="heritage", col="#7a6d66", hp=False, n_x=12, n_z=3, ends=(8.4, 5.4, 0.0, 2.68, "#ffffff", "trinh_tuong", "highland", 1))
    _r_plinth(A, 3.0, 1.0, 0.14, 0.0, 3.4)
    for i in range(14):
        x = -6.0 + i * 0.9
        _rt(A, 0.88, 0.68 + (i % 3) * 0.09, 0.48, x, 0, 4.9, "#c4beb0" if i % 2 else "#b0aaa0", "be_da_cham", "heritage", bev=0.015)
    for z in (3.2, 1.0, -1.2, -3.0):
        _rt(A, 0.48, 0.74, 0.88, -6.1, 0, z + 1.0, "#b8b2a4", "be_da_cham", "heritage", bev=0.015)
    for sx in (-0.8, 0.8):
        _rm(A, 0.16, 1.35, 0.16, sx, 0, 4.9, "wood_dark", bev=0.01)


@asset("house_stilt_muong", RP, wear=0.25, note="nhà sàn Mường (Hòa Bình): stilt house ~9 x 6 m, floor 1.8 m, woven walls, balcony rail, steep hipped roof "
       "with ribs, front stair; paint A = roof")
def house_stilt_muong(A):
    _r_posts(A, (-3.2, -1.1, 1.1, 3.2), (-1.8, 1.8), 1.8, col="wood", w=0.20)
    for x in (-3.2, -1.1, 1.1, 3.2):
        _rm(A, 0.18, 0.10, 3.9, x, 1.15, 0, "wood_dark", bev=0.008)
    _rt(A, 8.2, 0.22, 4.8, 0, 1.80, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.015)
    _r_weave_wall(A, 0, 1.98, 7.4, 2.02, 1.90, bays=6)
    _r_weave_wall(A, 0, -1.98, 7.4, 2.02, 1.90, bays=6)
    for sx in (-1, 1):
        _r_weave_wall(A, sx * 3.68, 0, 3.96, 2.02, 1.90, axis="z", bays=4)
    _r_door(A, 0, 2.02, 2.04, 0.95, 1.35, band="go_nha_san", sheet="highland", col="#c8a880")
    for x in (-2.4, 2.4):
        _r_win(A, x, 2.75, 2.04, 0.80, 0.72, shut_band="phen_tre", shut_sheet="highland")
    _rt(A, 8.0, 0.12, 1.2, 0, 1.90, 3.0, "#d8c0a0", "go_nha_san", "highland", bev=0.01)
    _r_rail(A, -4.0, 4.0, 3.55, 1.96, 0.80, 0.50)
    _r_roof(A, 8.4, 5.2, 2.6, 3.90, over=0.60, band="ngoi_mui_hai", sheet="heritage", col="#ffffff", hp=True, tint=1)
    _r_ladder(A, -1.5, 4.0, 1.85, steps=6)


@asset("house_trinh_tuong", RP, wear=0.35, note="nhà trình tường Hà Nhì (Y Tý, Lào Cai): rammed-earth house 9 x 6 m, thick earth walls with small windows, "
       "thick thatched hip roof; paint A = earth wall")
def house_trinh_tuong(A):
    _rt(A, 8.6, 2.60, 5.6, 0, 0, 0, "#ffffff", "trinh_tuong", "highland", tint=1, bev=0.025)
    _rt(A, 8.76, 0.42, 5.76, 0, 0, 0, "#b8b2a4", "be_da_cham", "heritage", bev=0.015)
    for sx in (-1, 1):
        for sz in (-1, 1):
            _rt(A, 0.34, 2.55, 0.34, sx * 4.20, 0, sz * 2.70, "#c8c2b4", "be_da_cham", "heritage", bev=0.012)
    _r_door(A, 1.0, 0, 2.82, 0.92, 1.72, band="go_nha_san", sheet="highland", col="#c8a880")
    for x in (-3.0, -1.5, 3.2):
        _r_win(A, x, 1.40, 2.82, 0.44, 0.48, shut=True, shut_band="go_nha_san", shut_sheet="highland", shut_col="#b89870")
    for sx in (-1, 1):
        _r_win(A, sx * 4.32, 1.40, 0.0, 0.50, 0.48, ry=sx * pi / 2, shut=False)
    _r_roof(A, 9.4, 6.4, 2.6, 2.60, over=0.50, band="tranh_la", sheet="highland", col="#ffffff", hp=True, eave_band="tranh_la_eave")
    _r_plinth(A, 2.2, 1.1, 0.14, 1.0, 3.4)
    for x in (-0.4, 2.4):
        A.add(cyl(0.08, 0.09, 2.45, 8), "wood_dark", M(x, 1.25, 3.4))
    _rt(A, 1.4, 0.08, 0.38, -2.2, 0.42, 3.15, "#c8a880", "go_nha_san", "highland", bev=0.01)
    for sx in (-2.7, -1.7):
        _rm(A, 0.08, 0.42, 0.32, sx, 0.0, 3.15, "wood_dark")
    for k in range(6):
        A.add(capsule(0.08, 0.22, 6, 3), "#e0b83a", M(-3.8 + k * 0.38, 2.25, 3.05))
        A.add(cyl(0.012, 0.012, 0.24, 5), "wood_dark", M(-3.8 + k * 0.38, 2.42, 3.05))


@asset("house_ba_gian", RP, wear=0.25, note="nhà ba gian Bắc Bộ: 3-bay brick house 9 x 5.4 m, tile roof with ribs and ridge, red-brick sân gạch yard + low wall; "
       "paint A = wall")
def house_ba_gian(A):
    _r_plinth(A, 9.0, 5.4, 0.35)
    _r_steps(A, 0.0, 0.35, 2.75, 3.15, 2.0, 3)
    _rt(A, 8.4, 2.90, 4.8, 0, 0.35, 0, "#ffffff", "vua_voi_reu", "heritage", tint=1, bev=0.015)
    _rt(A, 8.52, 0.40, 4.92, 0, 0.35, 0, "#ffffff", "da_ong", "heritage")
    for x in (-3.9, -1.4, 1.4, 3.9):
        _rt(A, 0.30, 0.12, 0.30, x, 0.35, 2.65, "#c8c2b4", "be_da_cham", "heritage", bev=0.008)
        A.add(cyl(0.11, 0.12, 2.65, 8), "wood_dark", M(x, 0.47 + 1.325, 2.65))
    for x in (-2.8, 0.0, 2.8):
        _r_door(A, x, 0.35, 2.42, 1.56, 2.15, band="cua_buc_ban", sheet="heritage", proj="fit")
    for x in (-1.4, 1.4):
        _r_win(A, x, 1.75, 2.42, 0.54, 0.64, shut=False)
        _rt(A, 0.50, 0.56, 0.06, x, 1.78, 2.44, "#ffffff", "bong_gio_co", "indochine")
    _r_roof(A, 9.2, 5.8, 1.6, 3.25, over=0.50, band="ngoi_mui_hai", sheet="heritage", col="#ffffff", hp=False, n_x=10, n_z=3, ridge_col="terracotta", ends=(8.4, 4.8, 0.0, 3.23, "#ffffff", "vua_voi_reu", "heritage", 1))
    _rt(A, 9.0, 0.08, 5.0, 0, 0, 5.2, "#ffffff", "gach_bat_trang", "heritage")
    _rt(A, 9.0, 0.56, 0.22, 0, 0, 7.8, "#d8ccb0", "vua_voi_reu", "heritage", bev=0.012)
    _rt(A, 1.65, 0.92, 0.32, 0, 0, 7.8, "#c8c2b4", "be_da_cham", "heritage", bev=0.015)
    A.add(lathe([(0.18, 0), (0.30, 0.28), (0.32, 0.52), (0.20, 0.72), (0.24, 0.78), (0.0, 0.70)], 10), "ceramic_glaze", M(-3.5, 0.08, 3.8))
    A.add(lathe([(0.16, 0), (0.22, 0.32), (0.0, 0.30)], 8), "terracotta", M(3.4, 0.08, 3.6))
    bush(A, random.Random(4), (3.4, 0.58, 3.6), (0.32, 0.32, 0.32), 30, RLEAF)


@asset("house_vuon_nambo", RP, wear=0.25, note="nhà vườn Nam Bộ: wooden house 10 x 7 m with hip tile roof (ribs) and front veranda with columns, among fruit trees; "
       "paint A = roof")
def house_vuon_nambo(A):
    _r_plinth(A, 10.0, 7.0, 0.50, band="be_da_cham", top_band="gach_bong", top_sheet="indochine", top_col="#ffffff")
    _r_steps(A, 0.0, 0.50, 3.55, 4.10, 2.0, 3)
    _rt(A, 8.4, 2.80, 4.6, 0, 0.50, -0.8, "#d4b494", "go_lim", "heritage", bev=0.015)
    for x in (-3.6, -1.2, 1.2, 3.6):
        _rt(A, 0.36, 0.14, 0.36, x, 0.50, 2.6, "#c8c2b4", "be_da_cham", "heritage", bev=0.01)
        A.add(cyl(0.12, 0.14, 2.55, 10), "wood", M(x, 0.64 + 1.275, 2.6))
        _rm(A, 0.14, 0.14, 0.48, x, 2.88, 2.38, "wood_dark", bev=0.008)
    _rt(A, 8.8, 0.16, 1.8, 0, 3.12, 2.4, "#d4b494", "go_lim", "heritage", bev=0.012)
    _r_rail(A, -3.6, 3.6, 2.9, 0.50, 0.80, 0.42)
    _r_door(A, 0, 0.50, 1.54, 1.25, 2.05, band="cua_buc_ban", sheet="heritage", proj="fit")
    for x in (-2.8, 2.8):
        _r_win(A, x, 1.18, 1.54, 0.90, 1.22, shut=True)
    for sx in (-1, 1):
        _r_win(A, sx * 4.22, 1.18, -0.8, 0.86, 1.12, ry=sx * pi / 2, shut=True)
    _r_roof(A, 10.0, 7.0, 2.4, 3.20, over=0.40, band="ngoi_ta_reu", sheet="indochine", col="#ffffff", hp=True, tint=1, ridge_col="terracotta")
    rnd = random.Random(21)
    for x, z in ((-6.5, 1.0), (6.5, -1.0), (-6.5, -4.0), (7.0, 3.0)):
        A.add(cyl(0.11, 0.18, 1.4, 8), "wood_weathered", M(x, 0.7, z))
        for k in range(4):
            a = k * 1.6 + x
            A.add(sweep([(x, 1.2, z), (x + sin(a) * 0.3, 1.6, z + cos(a) * 0.3), (x + sin(a) * 0.75, 2.1, z + cos(a) * 0.75)], [0.07, 0.05, 0.02], 5), "wood_weathered")
        bush(A, rnd, (x, 2.2, z), (1.15, 0.9, 1.15), 170, RLEAF, 0.46)
        for _ in range(6):
            a = rnd.uniform(0, 6.28)
            A.add(sphere(0.055, 6, 4), "#e8b830", M(x + sin(a) * 1.05, 1.8 + rnd.uniform(0, .6), z + cos(a) * 1.05))


@asset("house_floating", RP, wear=0.25, note="nhà nổi / nhà bè (Châu Đốc, Mekong): 7 x 5 m floating house on blue drums, tôn roof with ribs, deck + rail, fish "
       "cage beside it; paint A = roof")
def house_floating(A):
    for x in (-2.8, -1.0, 1.0, 2.8):
        for z in (-1.8, 0, 1.8):
            A.add(cyl(0.3, 0.3, 0.9, 12), "plastic_blue", M(x, 0.2, z, 0, 0, pi / 2))
    _rt(A, 7.0, 0.20, 5.0, 0, 0.50, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.015)
    _rt(A, 5.0, 2.00, 3.6, -0.6, 0.70, -0.4, "#9ab0b8", "ton_chong_nong", "modern", bev=0.012)
    _r_door(A, 0, 0.70, 1.43, 0.92, 1.52, band="go_nha_san", sheet="highland", col="#c8a880")
    _r_win(A, -1.9, 1.48, 1.43, 0.80, 0.72, shut=True)
    _r_win(A, 1.92, 1.48, -0.4, 0.75, 0.72, ry=pi / 2, shut=False)
    _r_roof(A, 5.6, 4.4, 1.0, 2.70, over=0.30, band="ton_chong_nong", sheet="modern", col="#ffffff", hp=False, x=-0.6, tint=1, n_x=10, n_z=3, ridge_col="alu", ends=(5.0, 3.6, -0.4, 2.68, "#9ab0b8", "ton_chong_nong", "modern"))
    _r_rail(A, -3.3, 3.3, 2.35, 0.70, 0.72, 0.42)
    A.add(lathe([(0.16, 0), (0.24, 0.06), (0.16, 0.12), (0.09, 0.06)], 12), "plastic_red", M(-2.8, 1.15, 2.40, pi / 2, 0, 0))
    _rt(A, 3.6, 0.50, 3.0, 5.4, 0.10, 0, "#c8a880", "go_nha_san", "highland", bev=0.015)
    _rm(A, 3.4, 0.10, 2.8, 5.4, 0.60, 0, "water")
    for x, z in ((3.6, -1.5), (7.2, -1.5), (3.6, 1.5), (7.2, 1.5)):
        A.add(cyl(0.06, 0.07, 0.85, 8), "wood_dark", M(x, 0.52, z))
    _r_rail(A, 3.6, 7.2, 1.5, 0.60, 0.62, 0.60)
    _rt(A, 1.8, 0.12, 0.6, 3.6, 0.50, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.01)


@asset("choi_vit", RP, wear=0.25, note="chòi canh vịt: small thatched hut 2.4 x 2 m on 4 stilts at the field edge, floor 1.2 m, short ladder")
def choi_vit(A):
    _r_posts(A, (-0.9, 0.9), (-0.8, 0.8), 1.2, col="bamboo", w=0.13, pads=False)
    for x in (-0.9, 0.9):
        _rm(A, 0.08, 0.06, 1.75, x, 0.75, 0, "bamboo_old", bev=0.006)
        A.add(cyl(0.03, 0.03, 1.65, 6), "bamboo_old", M(x, 0.62, 0, 0.85, 0, 0))
    for z in (-0.8, 0.8):
        _rm(A, 1.9, 0.06, 0.08, 0, 0.55, z, "bamboo_old", bev=0.006)
        A.add(cyl(0.03, 0.03, 1.80, 6), "bamboo_old", M(0, 0.62, z, 0, 0, 0.85))
    _rt(A, 2.2, 0.10, 2.0, 0, 1.20, 0, "#d8c0a0", "go_nha_san", "highland", bev=0.015)
    for s in (-1, 1):
        _r_weave_wall(A, s * 1.0, 0, 1.8, 1.30, 0.92, axis="z", bays=4)
    _r_weave_wall(A, 0, -0.96, 2.0, 1.30, 0.92, axis="x", bays=4)
    _r_rail(A, -0.98, 0.98, 0.95, 1.30, 0.65, 0.32)
    _r_roof(A, 2.2, 2.2, 1.1, 2.20, over=0.35, band="tranh_la", sheet="highland", col="#ffffff", hp=True, eave_band="tranh_la_eave")
    _r_ladder(A, 0.4, 1.48, 1.2, steps=6)


@asset("rap_cuoi", RP, wear=0.15, note="rạp cưới: framed wedding tent 8 x 12 m on galvanized trusses, coloured fabric roof (paint A) with white valance & "
       "column drapes (paint B), banquet tables, chairs and wedding stage")
def rap_cuoi(A):
    for x in (-4, 4):
        for z in (-6, -2, 2, 6):
            _rm(A, 0.24, 0.03, 0.24, x, 0.0, z, "steel_dark", bev=0.005)
            A.add(cyl(0.055, 0.06, 3.0, 8), "galv", M(x, 1.5, z))
            # Corner fabric column drape (paint B)
            _rm(A, 0.19, 2.75, 0.19, x, 0.03, z, "fabric", tint=2, bev=0.015)
    for z in (-6, -2, 2, 6):
        _rm(A, 8.1, 0.08, 0.08, 0, 2.94, z, "galv")
        for sx in (-1, 1):
            A.add(sweep([(sx * 4.0, 2.98, z), (0, 4.34, z)], 0.04, 6), "galv")
    for x in (-4, 0, 4):
        _rm(A, 0.07, 0.07, 12.1, x, 2.96 if x else 4.32, 0, "galv")
    # Pitched canopy (paint A) + scalloped valance (paint B)
    A.add(gable(8.4, 12.4, 1.4, 0.3, y0=0), "fabric", M(0, 3.0, 0), tint=1)
    for sz in (-1, 1):
        _rm(A, 8.8, 0.32, 0.04, 0, 2.78, sz * 6.4, "fabric", tint=2, bev=0.008)
    for sx in (-1, 1):
        _rm(A, 0.04, 0.32, 12.8, sx * 4.4, 2.78, 0, "fabric", tint=2, bev=0.008)
    # Round banquet tables with tablecloths, centerpiece dishes & chairs
    for x in (-2.2, 2.2):
        for z in (-4.5, -1.5, 1.5, 4.5):
            A.add(cyl(0.66, 0.68, 0.04, 12), "canvas", M(x, 0.76, z))
            A.add(cyl(0.68, 0.72, 0.24, 12), "fabric", M(x, 0.63, z), tint=2)
            A.add(cyl(0.06, 0.08, 0.74, 8), "galv", M(x, 0.37, z))
            A.add(cyl(0.28, 0.28, 0.025, 10), "alu", M(x, 0.79, z))
            for dx, dz in ((-0.9, 0), (0.9, 0), (0, -0.9), (0, 0.9)):
                _rm(A, 0.42, 0.44, 0.42, x + dx, 0.0, z + dz, "fabric", tint=2, bev=0.02)
                _rm(A, 0.40, 0.44, 0.06, x + dx, 0.44, z + dz - 0.18 * (1 if dz == 0 else 0), "fabric", tint=1, bev=0.01)
    # Carpeted wedding stage + gilded decorative backdrop arch
    _rm(A, 3.0, 0.38, 1.2, 0, 0.0, -6.4, "wood_lacquer_red", bev=0.02)
    _rm(A, 2.6, 2.1, 0.10, 0, 0.38, -6.92, "fabric", tint=1, bev=0.015)
    _rm(A, 2.2, 1.8, 0.06, 0, 0.50, -6.86, "fabric", tint=2)
    A.add(cyl(0.45, 0.45, 0.04, 14), "gold_leaf", M(0, 1.55, -6.82, pi / 2, 0, 0))


@asset("san_phoi_lua", RP, wear=0.3, note="sân phơi lúa: 8 x 8 m concrete yard with brick kerb, golden rice raked in ridges, winnowing baskets & farmer with bamboo rake")
def san_phoi_lua(A):
    _rm(A, 8.0, 0.12, 8.0, 0, 0.0, 0, "concrete")
    for sz in (-1, 1):
        _rt(A, 8.2, 0.18, 0.16, 0, 0.0, sz * 4.02, "#ffffff", "gach_bat_trang", "heritage", bev=0.01)
    for sx in (-1, 1):
        _rt(A, 0.16, 0.18, 8.0, sx * 4.02, 0.0, 0, "#ffffff", "gach_bat_trang", "heritage", bev=0.01)
    for i in range(7):
        h_r = 0.14 + (i % 2) * 0.05
        A.add(gable(0.62, 7.0, h_r, 0.0, y0=0.12), "rice_grain", M(0, 0, -3.0 + i * 1.0, 0, pi / 2, 0))
    # Corner heaped paddy mound + woven trays
    A.add(lathe([(0.95, 0), (0.68, 0.32), (0.28, 0.55), (0, 0.62)], 12), "rice_grain", M(-2.8, 0.12, 2.9))
    for bx, bz in ((2.1, 3.2), (1.3, 3.4)):
        A.add(lathe([(0, 0.01), (0.36, 0.02), (0.40, 0.06), (0.37, 0.06), (0, 0.02)], 12), "rattan", M(bx, 0.12, bz))
    # Farmer with conical hat & bamboo rice rake
    A.add(capsule(0.17, 0.55, 8, 4), "#3a6a9a", M(3.4, 0.95, 3.3))
    A.add(sphere(0.13, 8, 5), SKIN, M(3.4, 1.6, 3.3))
    A.add(cone(0.34, 0.2, 10), "leaf_hat", M(3.4, 1.78, 3.3))
    A.add(cyl(0.018, 0.022, 1.6, 6), "bamboo", M(3.0, 1.0, 3.0, 0.5, 0, 0))
    A.add(box(0.55, 0.06, 0.05), "wood", M(3.0, 0.2, 2.35), bev=0.006)


# ---------------------------------------------------------------- crops --------------------------------------------
def rpatch(A, w=4.0, l=4.0, col="#8a6a4a"):
    rbxy(A, w, 0.08, l, 0, 0, 0, col)


@asset("crop_cassava", RP, note="sắn: ~4 x 4 m patch of 9 cassava plants (woody stems, palmate leaf fans), ~1.8 m")
def crop_cassava(A):
    rpatch(A, 4, 4, "#9a7a52")
    rnd = random.Random(10)
    for i in range(9):
        x, z = (i % 3 - 1) * 1.2 + rnd.uniform(-.1, .1), (i // 3 - 1) * 1.2 + rnd.uniform(-.1, .1)
        A.add(cyl(0.03, 0.05, 1.5, 5), "#8a6a50", M(x, 0.8, z))
        for k in range(5):
            a = 2 * pi * k / 5
            A.add(blob(0.3, 5, 3), "#5aa045" if k % 2 else "#4a8e3c", M(x + 0.35 * cos(a), 1.55, z + 0.35 * sin(a), 0, 0, 0, 1, 0.35, 0.7))


def _maize(A, ripe):
    rpatch(A, 4, 4, "#8a6a4a")
    rnd = random.Random(11 + ripe)
    for i in range(9):
        x, z = (i % 3 - 1) * 1.2 + rnd.uniform(-.1, .1), (i // 3 - 1) * 1.2 + rnd.uniform(-.1, .1)
        h = 2.1 if ripe else 0.9
        A.add(cyl(0.025, 0.035, h, 5), "#c9b27a" if ripe else "#6aa64c", M(x, h / 2, z))
        for k in range(4):
            rleaf(A, x, 0.35 + h * 0.2 * k, z, 0.9 if ripe else 0.6, k * 1.7 + i, 0.5, "#b8a064" if ripe else "#5f9a45", 0.18)
        if ripe:
            A.add(cone(0.06, 0.32, 5), "#d9c07a", M(x + 0.08, 1.3, z, 0, 0, -0.25))
            A.add(box(0.05, 0.25, 0.04), "#e8d890", M(x, 2.1, z))  # tassel


@asset("crop_maize", RP, note="ngô non: ~4 x 4 m patch of 9 young green maize plants ~0.9 m")
def crop_maize(A):
    _maize(A, 0)


@asset("crop_maize_ripe", RP, note="ngô chín: ~4 x 4 m patch of 9 tall (2.1 m) dry maize plants with cobs and tassels")
def crop_maize_ripe(A):
    _maize(A, 1)


def _rg_tree(A, x, z, kind, fruit, rnd):
    """kind: mango (tall, wide dark crown), longan (dense round crown), citrus (short, compact)."""
    th, cr, cols = {"mango": (1.5, 0.8, ["#2f6a32", "#3a7a38", "#2a5e2e"]), "longan": (1.1, 0.65, ["#4a8a3c", "#5a9a44", "#3f7a3a"]),
                    "citrus": (0.8, 0.5, ["#4f9a3c", "#5aa845", "#3f8a38"])}[kind]
    A.add(cyl(0.07, 0.11, th, 5), "#6b4f35", M(x, th / 2, z))
    top = th + cr * 0.6
    for k in range(4):
        a = k * 1.6 + x
        A.add(blob(cr * (0.8 if k else 1.0), 6, 4), cols[k % 3], M(x + sin(a) * cr * 0.55 * (k > 0), top + 0.25 * (k % 2), z + cos(a) * cr * 0.55 * (k > 0), 0, 0, 0, 1, 0.85, 1))
    for _ in range(7):
        a = rnd.uniform(0, 6.28)
        A.add(blob(0.1, 4, 2), fruit, M(x + sin(a) * cr * 1.0, top - 0.1 + rnd.uniform(0, .5), z + cos(a) * cr * 1.0))


def _orchard(A, fruit, kinds):
    rpatch(A, 5.0, 4.4, "#8a7a52")
    rnd = random.Random(13)
    pos = [(-1.7, -1.3), (0, -1.3), (1.7, -1.3), (-0.85, 0.9), (0.85, 0.9), (2.2, 1.1)][:6]
    for i, (x, z) in enumerate(pos):
        _rg_tree(A, x + rnd.uniform(-.1, .1), z, kinds[i % len(kinds)], fruit, rnd)
    for k in range(5):  # a grass strip between the rows
        rbxy(A, 4.6, 0.02, 0.18, 0, 0.08, -0.2 + 0.0 * k, "#6a9a48") if k == 0 else None


def _dragon(A):
    rpatch(A, 4, 4, "#8a7a52")
    for x, z in ((-1.1, -1.1), (1.1, -1.1), (-1.1, 1.1), (1.1, 1.1)):
        A.add(box(0.2, 1.8, 0.2), "#b8b2a4", M(x, 0.9, z))
        for k in range(7):
            a = k * 0.9
            A.add(capsule(0.06, 0.55, 5, 2), "#4f9a4a", M(x + 0.3 * cos(a), 1.8 + 0.25 * (k % 2) - 0.2 * (k > 4), z + 0.3 * sin(a), 0, 0, 0.5 + 0.15 * k))
        A.add(blob(0.55, 6, 4), "#4f9a4a", M(x, 1.95, z, 0, 0, 0, 1, 0.45, 1))
        for k in range(3):
            A.add(blob(0.1, 5, 3), "#e0306a", M(x + 0.4 * cos(k * 2.1), 1.65, z + 0.4 * sin(k * 2.1), 0, 0, 0, 1, 1.3, 1))


@asset("crop_fruit_orchard", RP, note="vườn cây ăn trái (orange variant): 6 fruit trees in two rows (mango, longan, citrus crowns) with orange fruit, 5 x 4.4 m")
def crop_fruit_orchard(A):
    _orchard(A, "#e8902a", ("citrus", "mango", "longan"))


@asset("crop_fruit_orchard_red", RP, note="vườn cây ăn trái (red variant): 6 trees in two rows (longan, mango, citrus crowns) with red fruit (lychee/mận style)")
def crop_fruit_orchard_red(A):
    _orchard(A, "#c4302b", ("longan", "citrus", "mango"))


@asset("crop_fruit_orchard_yellow", RP, note="vườn cây ăn trái (yellow variant): 6 trees in two rows (mango, citrus, longan crowns) with yellow fruit")
def crop_fruit_orchard_yellow(A):
    _orchard(A, "#d9d24a", ("mango", "longan", "citrus"))


@asset("crop_dragonfruit", RP, note="thanh long: 4 concrete posts 1.8 m with a crown of cactus stems and pink fruit, Bình Thuận / Long An")
def crop_dragonfruit(A):
    _dragon(A)



@asset("crop_vegetables", RP, note="rau: three raised beds ~4 x 1 m with rows of leafy greens (3 shades)")
def crop_vegetables(A):
    for i, c in enumerate(["#4f9a3c", "#7ab648", "#3f8a3a"]):
        z = -1.4 + i * 1.4
        rbxy(A, 4.2, 0.2, 1.0, 0, 0, z, "#8a6a4a")
        for k in range(8):
            A.add(blob(0.2, 5, 3), c, M(-1.75 + 0.5 * k, 0.32, z, 0, k, 0, 1, 0.8, 1))
            A.add(blob(0.14, 5, 3), c, M(-1.75 + 0.5 * k + 0.12, 0.38, z + 0.2, 0, 0, 0, 1, 0.8, 1))


@asset("crop_fields_gold", RP, note="lúa chín: four stepped terraces of ripe golden rice, ~6 x 5 m, rising away from the viewer")
def crop_fields_gold(A):
    cols = ["#d9b43a", "#c9a232", "#e0c24a"]
    for i in range(4):
        w = 6.0 - i * 0.9
        z = -1.8 + i * 1.3
        rbxy(A, w, 0.3, 1.6, 0, i * 0.55, z, "#8a7a4a")
        rbxy(A, w - 0.3, 0.22, 1.3, 0, i * 0.55 + 0.3, z, cols[i % 3])
        for k in range(int(w / 0.5) - 1):
            A.add(cone(0.18, 0.5, 4), "#d9b43a", M(-w / 2 + 0.5 + 0.5 * k, i * 0.55 + 0.77, z, 0, k, 0, 1, 1, 0.7))


@asset("crop_pepper", RP, note="hồ tiêu: a row of 4 pepper vines climbing 3.5 m poles, dark green foliage, Tây Nguyên / Gia Lai")
def crop_pepper(A):
    rbxy(A, 4.4, 0.08, 1.6, 0, 0, 0, "#8a6a4a")
    for i in range(4):
        x = -1.6 + i * 1.07
        A.add(box(0.2, 3.5, 0.2), "#9a948a", M(x, 1.75, 0))
        A.add(cyl(0.3, 0.2, 3.0, 6), "#2f6a30", M(x, 1.9, 0))
        for k in range(5):
            A.add(blob(0.3, 5, 3), "#3a7a38", M(x + 0.15 * sin(k * 2.3), 0.9 + k * 0.5, 0.15 * cos(k * 2.3), 0, 0, 0, 1, 0.9, 1))


# ---------------------------------------------------------------- fires --------------------------------------------
def _tongue(A, x, z, h, r, yaw, curl, y=0.08):
    """A curling flame of 3 stacked teardrops: yellow core at the base, orange middle, red tip, each bent further."""
    px, py = x, y
    for rs, hs, col, rgh in ((1.0, 0.42, "#ffd83a", 0.20), (0.78, 0.38, "#ff8a1a", 0.26), (0.5, 0.34, "#ff3a10", 0.32)):
        H, rr = h * hs, r * rs
        A.add(lathe([(0.0, 0.0), (rr, H * 0.3), (rr * 0.8, H * 0.7), (0.0, H * 1.25)], 6), col, M(px, py, z, 0, yaw, 0), rough=rgh)
        px += sin(curl) * H * 0.5 * cos(yaw)
        py += H * 0.5
        curl *= 1.6


def _bed(A, rnd, rad, n):
    A.add(cyl(rad, rad * 1.1, 0.06, 10), "#24201c", M(0, 0.03, 0), rough=0.94)  # charred patch
    for _ in range(n):
        a, d = rnd.uniform(0, 6.28), rnd.uniform(0, rad * 0.8)
        A.add(blob(rnd.uniform(0.07, 0.14), 5, 3), rnd.choice(["#ff6a1a", "#ff4a10", "#ffb02a"]),
              M(sin(a) * d, 0.1, cos(a) * d, 0, 0, 0, 1, 0.6, 1), rough=0.35)


@asset("fx_fire_a", RP, note="lửa A: burning field, 5 curling flame tongues over glowing embers and a burnt patch, ~1.5 m")
def fx_fire_a(A):
    rnd = random.Random(1)
    _bed(A, rnd, 0.9, 8)
    for x, z, h, r, yaw, c in ((0, 0, 1.45, 0.32, 0.3, 0.5), (0.45, 0.2, 0.95, 0.23, 2.0, -0.6), (-0.4, 0.15, 1.05, 0.24, 4.0, 0.7), (0.05, -0.5, 0.8, 0.2, 1.0, -0.4), (-0.15, 0.45, 0.7, 0.18, 3.1, 0.3)):
        _tongue(A, x, z, h, r, yaw, c)


@asset("fx_fire_b", RP, note="lửa B: forest fire, one tall column of flame ~2 m with a bent tip and 4 small tongues around, embers and char")
def fx_fire_b(A):
    rnd = random.Random(2)
    _bed(A, rnd, 0.8, 6)
    _tongue(A, 0, 0, 2.0, 0.38, 0.8, 0.9)
    for k in range(4):
        a = k * 1.57 + 0.4
        _tongue(A, sin(a) * 0.55, cos(a) * 0.55, 0.7 + 0.15 * (k % 2), 0.17, a, 0.5 * (-1) ** k)


@asset("fx_fire_c", RP, note="lửa C: stubble/grass fire, a low line of 7 small flickering flames ~0.9 m over a long burnt strip with embers")
def fx_fire_c(A):
    rnd = random.Random(3)
    A.add(box(3.2, 0.06, 1.2), "#24201c", M(0, 0.03, 0), rough=0.94)
    for _ in range(7):
        A.add(blob(rnd.uniform(0.06, 0.12), 4, 2), rnd.choice(["#ff6a1a", "#ff4a10", "#ffb02a"]),
              M(rnd.uniform(-1.5, 1.5), 0.08, rnd.uniform(-0.5, 0.5), 0, 0, 0, 1, 0.6, 1), rough=0.35)
    for i in range(7):
        _tongue(A, -1.4 + i * 0.47, rnd.uniform(-0.25, 0.25), rnd.uniform(0.55, 0.95), 0.15, rnd.uniform(0, 6), rnd.uniform(-0.7, 0.7))



# ---------------------------------------------------------------- life metadata ------------------------------------
def _rg_life(name, cls, regions, where, sticker, months=None, **kw):
    LIFE[name] = {"cls": cls, "regions": regions, "where": where, "months": months, "hours": None, "weather": None,
                  "group": None, "share": kw.get("share", 0.3), "sticker": sticker}


NM, HL, CC, RR, SE, MK = "north_mountains", "highlands", "central_coast", "red_river", "south_east", "mekong"
_rg_life("house_stilt_muong", "building", [NM], ["village", "highland"], None)
_rg_life("house_trinh_tuong", "building", [NM], ["highland", "village"], None, share=0.1)
_rg_life("house_ba_gian", "building", [RR], ["village"], None, share=0.4)
_rg_life("house_vuon_nambo", "building", [MK, SE], ["village"], None)
_rg_life("house_floating", "building", [MK], ["river", "port"], None, share=0.15)
_rg_life("choi_vit", "building", [MK, RR], ["field", "wetland"], None, months=[5, 6, 7, 8, 9, 10], share=0.2)
_rg_life("rap_cuoi", "building", None, ["village", "town"], None, months=[1, 2, 10, 11, 12], share=0.1)
_rg_life("san_phoi_lua", "building", [RR, MK], ["village", "field"], None, months=[5, 6, 10, 11], share=0.2)
_rg_life("house_stilt", "building", [NM], ["village", "highland"], ["r", "stilt", 0])
_rg_life("house_stilt_long", "building", [HL], ["village", "highland"], ["r", "stilt", 1])
_rg_life("house_rong", "building", [HL], ["village", "highland"], ["r", "rong", 0], share=0.1)
_rg_life("house_ruong", "building", [CC], ["village", "town"], ["r", "ruong", 0], share=0.1)
_rg_life("house_phoco", "building", [CC], ["town", "city"], ["r", "phoco", 0], share=0.15)
_rg_life("house_phoco_hn", "building", [RR], ["city"], ["r", "phoco", 1], share=0.2)
_rg_life("house_cap4", "building", None, ["village", "town"], None, share=0.5)
_rg_life("house_tube_new", "building", None, ["city", "town"], None, share=0.4)
_rg_life("house_mekong", "building", [MK], ["river", "village"], None, share=0.3)
_rg_life("house_hmong", "building", [NM], ["highland", "village"], None, share=0.2)
_rg_life("crop_cassava", "plant", [HL, SE, CC], ["field"], ["n", "cassava", 0], months=[3, 4, 5, 6, 7, 8, 9, 10, 11])
_rg_life("crop_maize", "plant", [NM, HL, CC], ["field", "highland"], ["n", "maize", 0], months=[3, 4, 5, 6])
_rg_life("crop_maize_ripe", "plant", [NM, HL, CC], ["field", "highland"], ["n", "maize", 1], months=[7, 8, 9, 10])
_rg_life("crop_fruit_orchard", "plant", [MK, SE], ["field", "village"], ["n", "tropical_fruit", 0], months=[4, 5, 6, 7, 8])
_rg_life("crop_fruit_orchard_red", "plant", [MK, SE, RR], ["field", "village"], ["n", "tropical_fruit", 1], months=[5, 6, 7])
_rg_life("crop_fruit_orchard_yellow", "plant", [MK, SE], ["field", "village"], ["n", "tropical_fruit", 2], months=[3, 4, 5, 6])
_rg_life("crop_dragonfruit", "plant", [SE, MK], ["field"], None, months=[5, 6, 7, 8, 9, 10])
_rg_life("crop_vegetables", "plant", None, ["field", "village", "town"], ["n", "vegetables", 0])
_rg_life("crop_fields_gold", "plant", [RR, MK, NM], ["field"], ["n", "fields_gold", 0], months=[5, 6, 10, 11])
_rg_life("crop_pepper", "plant", [HL, SE], ["plantation", "field", "highland"], None)
for _i, _n in enumerate(("fx_fire_a", "fx_fire_b", "fx_fire_c")):
    _rg_life(_n, "prop", None, ["field", "forest"], ["n", "fire", _i], months=[1, 2, 3, 4, 5, 10, 11, 12])


# paints: instance paint pairs [A, B], first = default (tinted parts render white without one)
_ROOF = [["#a8512f", "#a8512f"], ["#6a6a6a", "#6a6a6a"], ["#8a3a2a", "#8a3a2a"]]
_THATCH = [["#c9a65a", "#c9a65a"], ["#a88a52", "#a88a52"], ["#7a6a40", "#7a6a40"]]
_WALL = [["#e6d9bd", "#4f7a3a"], ["#e8c84a", "#a8512f"], ["#d8e0e8", "#2f6a9a"], ["#e8b8a8", "#6a6a6a"]]
for _n, _p in (("house_stilt", _THATCH), ("house_stilt_long", _THATCH), ("house_stilt_muong", _ROOF), ("house_ruong", [["#4f4440", "#4f4440"], ["#6a4a3a", "#6a4a3a"]]),
               ("house_phoco", [["#e2b13c", "#e2b13c"], ["#efe4c2", "#efe4c2"], ["#d99a2e", "#d99a2e"]]),
               ("house_phoco_hn", [["#e2b13c", "#e2b13c"], ["#d8c8a0", "#d8c8a0"], ["#c8a888", "#c8a888"]]),
               ("house_cap4", _WALL), ("house_tube_new", [["#e8c84a", "#2f6a9a"], ["#d8e0e8", "#d3262a"], ["#e8b8a8", "#4f7a3a"], ["#cfe0c0", "#e8902a"]]),
               ("house_hmong", [["#a88a62", "#a88a62"], ["#8a6a48", "#8a6a48"]]), ("house_trinh_tuong", [["#a88a62", "#a88a62"], ["#8a6a48", "#8a6a48"]]),
               ("house_ba_gian", [["#e6d9bd", "#e6d9bd"], ["#d8c8a0", "#d8c8a0"], ["#c8c0b0", "#c8c0b0"]]),
               ("house_vuon_nambo", _ROOF), ("house_floating", [["#9a9a9a", "#9a9a9a"], ["#a8512f", "#a8512f"], ["#3a7a9a", "#3a7a9a"]]),
               ("rap_cuoi", [["#d3262a", "#f4f0e8"], ["#2f6a9a", "#f4f0e8"], ["#e8902a", "#f4f0e8"], ["#8a4a9a", "#f4f0e8"]])):
    LIFE[_n]["paints"] = _p
