"""One recipe per body type, a vehicle = the recipe with its own numbers (sculpt.py has the forms). Every outline here is drawn by us from the
published measures and the look of the type; nothing is traced.

    python tools/blender/vehicles/bodies.py honda_vision out.png [side|front|rear|top …]    a look at it, without Blender
"""
from __future__ import annotations
import math, sys
import numpy as np
from sculpt import A3, MAT, ball, both, box, curve, disc, height, joint, less, mesh, mir, out, fold, grad, sink, slab, strip, tube, view

def fender(P, axle, R, w, o, crown=.02, thick=.0055):
    """A mudguard: an arched shell round the wheel, w half wide, within a side outline."""
    r = np.hypot(P[:, 1] - axle[0], P[:, 2] - axle[1]); x = np.abs(P[:, 0]) / w; return both(both(np.abs(r - R + crown * x ** 3.2) - thick, np.abs(P[:, 0]) - w, .003), o(P), .004)

def scooter(p):
    """A step-through scooter: {part: (distance, [(material, region)], base material)}."""
    F, R = p["front"], p["rear"]  # (z, radius, half width) of the wheels
    O = lambda k, v="side": out(v, p[k]); H = lambda k, v="side": height(v, p[k], even=v == "front")
    ap, apw, apf = O("apron"), H("apron_w"), O("apron_front", "front"); dish = H("dish"); fl, flw = O("floor"), H("floor_w"); bo, bw = O("body"), H("body_w"); se, sw = O("seat"), H("seat_w"); hd, hw, hf = O("head"), H("head_w"), O("head_front", "front"); fe = O("fender"); hug = O("plate"); cv = O("cvt"); lamp = out("front", p["lamp"]); eye = out("front", p["eye"]); tail = out("front", p["tail"]); folds = [(out("side", q), d, s) for q, d, s in p["folds"]]; nose = out("front", p["nose"][0]); box_ = out("front", p["glove"]); key = p["key"]; L = lambda k: curve(p[k], n=3); eng = O("engine")
    chin = O("chin")
    def body(P):
        Q = mir(P); a = both(slab(P, ap, apw, r=.022), apf(Q), .02)
        a = less(a, slab(P, chin, dish, r=.02), .012)                                       # the hollow over the wheel
        a = np.where(P[:, 2] > .3, fold(a, nose(Q), *p["nose"][1:]), a)
        i = P[:, 2] < .29; g = box_(P); a = np.where(i, sink(a, g, -.006, .008), a); a = np.where(i, sink(a, np.hypot(P[:, 0] + .07, P[:, 1] - .775) - .012, .006, .004), a)
        a = np.where(i, sink(a, both(np.abs(P[:, 0] - .078) - .055, np.abs(P[:, 1] - .72) - .062, .02), .030, .012), a)
        z = np.interp(key[1], [.66, .86], [.248, .205]); a = np.minimum(a, less(both(np.hypot(P[:, 0] - key[0], P[:, 1] - key[1]) - .020, np.abs(P[:, 2] - z) - .010, .003), box(P, (key[0], key[1], z - .010), (.002, .010, .006), .001), .001)); a = np.minimum(a, tube(P, [(0, p["hook"] + .03, z + .014), (0, p["hook"] + .012, z - .024), (0, p["hook"] - .008, z - .030), (0, p["hook"] - .012, z - .016)], .005))
        a = np.where(P[:, 2] > .3, sink(sink(a, lamp(Q), .007, .006), lamp(Q) + .012, -.004, .008), a)
        f = slab(P, fl, flw, r=.012); b = slab(P, bo, bw, r=.03)
        for g, *d in folds: b = np.where(np.abs(P[:, 0]) > .04, fold(b, g(P), *d), b)
        b = joint(b, a, .001); b = joint(b, f, .012)
        b = less(b, box(P, p["tub"][0], p["tub"][1], .03), .006); b = less(b, both(np.hypot(P[:, 0], P[:, 2] - cap_[1]) - .046, cap_[0] - .020 - P[:, 1], .003), .003)
        return np.where(P[:, 2] < -.6, sink(b, tail(Q), .006, .006), b)
    def under(P):
        Q = mir(P); e = slab(P, eng, .085, r=.02); c = slab(P, cv, .150, .055, .016); c = sink(c, cv(P) + .012, .004, .004)
        for z, r in ((-.27, .062), (R[0] + .03, .078)): c = np.where(P[:, 0] > .1, joint(c, disc(P, (.145, .262, z), r, .010, .006), .006), c)
        e = np.minimum(e, c); e = np.minimum(e, tube(P, [(.0, .33, -.16), (-.0, .36, -.05)], .052)); h = p["pipe"]
        m = tube(P, h, [.036, .050, .055, .052, .040], None); m = less(m, disc(P[:, [2, 0, 1]], (h[-1][2], h[-1][0], h[-1][1]), .016, .03), .003); g = both(np.abs(tube(P, h[:4], [.050, .058, .062, .060])) - .002, -(P[:, 0] - h[0][0] + .030), .002); g = both(g, box(P, (h[1][0] - .04, h[1][1] + .03, h[1][2] - .06), (.05, .08, .15)), .004)
        e = np.minimum(np.minimum(e, m), g); e = np.minimum(e, tube(P, [(-.06, .30, -.12), (-.085, .17, -.16), (h[0][0], .165, -.30), h[0]], .014))
        s = tube(P, [(.115, .30, R[0] - .015), (.115, .60, R[0] + .10)], .014); t = P[:, 1]; s = np.minimum(s, both(np.hypot(np.hypot(P[:, 0] - .115, P[:, 2] - R[0] + .015 - (t - .30) * .383) - .024, .0145 * np.abs(((t / .0145) % 1) - .5)) - .0055, np.abs(t - .47) - .08)); e = np.minimum(e, s)
        k = slab(P, hug, .062, r=.008); k = np.minimum(k, fender(P, (R[1], R[0]), R[1] + .034, .058, hug_)); k = np.minimum(k, tube(mir(P), [(.10, .285, -.13), (.20, .29, -.14)], .012)); return np.minimum(e, k)
    hug_ = out("side", p["hugger"])
    def seat(P): return slab(P, se, sw, r=.026)
    def cap(P): d = np.hypot(P[:, 0], P[:, 2] - cap_[1]); return np.minimum(both(d - .036, np.abs(P[:, 1] - cap_[0] + .014) - .007, .003), box(P, (0, cap_[0] - .003, cap_[1]), (.028, .007, .005), .003))
    cap_ = p["cap"]; cs = p["centre"]
    def centre(P): return tube(mir(P), cs, [.012, .012, .012, .009], (1, .9))
    def rail(P): return tube(mir(P), p["rail"], .0125, (0, .9))
    ax = (F[1], F[0]); top = p["stem"]
    bowl = lambda y: float(np.interp(y, [.945, .985, 1.045, 1.090], [.408, .402, .365, .315])) - .026
    def steer(P):
        Q = mir(P); h = both(slab(P, hd, hw, r=.018), hf(Q), .022); z = P[:, 2] > .27; h = np.where(z, sink(h, eye(Q), .012, .004), h)
        for x, y, r in p["bowls"]: d = np.hypot(Q[:, 0] - x, P[:, 1] - y); h = np.where(z, h + .020 * np.clip(1 - (d / r) ** 2, 0, 1), h); h = np.minimum(h, ball(P * [1, 1, 1] if x == 0 else Q, A3([x, y, bowl(y)]), (.009, .009, .009)))
        g = np.minimum(tube(Q, p["bar"], .0165), tube(Q, [p["bar"][0], p["bar"][0]], .024)); t = (Q[:, 0] / .011) % 1 - .5; g = np.where(Q[:, 0] > p["bar"][0][0] + .015, g + .0016 * np.abs(t), g); g = np.minimum(g, box(Q, (p["bar"][0][0] - .005, p["bar"][0][1], p["bar"][0][2] + .006), (.022, .020, .022), .008))
        l = tube(Q, [(q[0] - .01, q[1] - .004, q[2] + .034 + .018 * (i == 0)) for i, q in enumerate(p["bar"])], .0055)
        k = tube(Q, [(F[2] + .042, F[1], F[0]), (F[2] + .042, F[1] + .20, F[0] - .10)], [.022, .025]); k = np.minimum(k, tube(Q, [(F[2] + .042, F[1] + .20, F[0] - .10), (F[2] + .042, F[1] + .40, F[0] - .20)], .0155)); k = np.minimum(k, tube(P, [(0, top[0][0], top[0][1]), (0, top[1][0], top[1][1])], .030)); k = np.minimum(k, box(P, (0, F[1] + .36, F[0] - .18), (F[2] + .055, .018, .03)))
        k = np.minimum(k, tube(P, [(-.08, *ax), (.08, *ax)], .010)); k = np.minimum(k, box(P, (F[2] + .012, F[1] + .055, F[0] - .115), (.020, .036, .026), .008)); f = fender(P, ax, F[1] + .036, .060, fe, .030)
        return np.minimum(np.minimum(h, np.minimum(g, l)), np.minimum(k, f))
    mo = out("front", p["mirror"])
    def cover(P): return both(both(both(slab(P, hd, hw, r=.018), hf(mir(P)), .022), eye(mir(P)) + .0015, .001), .29 - P[:, 2])
    def mirror(P): Q = mir(P); return np.minimum(slab(P, mo_z(Q), p["mirror_z"] + .012, p["mirror_z"] - .010, .009), tube(Q, p["stalk"], .0052))
    mo_z = lambda Q: (lambda _P: mo(Q)); 
    class M:  # (an outline read at |x|)
        ax = (0, 1)
        def __call__(self, P): return mo(mir(P))
    mo_z = lambda Q: M()
    G = lambda *a, **k: dict(*a, **k); dk = p["dark"]; par = {
        "body": (body, [("plastic", G(on="side", poly=q, **k)) for q, k in dk] + [("gap", G(on="side", poly=strip(*g), ax=[.05, 1])) for g in p["gaps"]] + [("gap", G(on="front", poly=strip(*g), mirror=1, z=[.31, 1])) for g in p["shield"]] + [("gap", G(on="front", poly=strip(p["glove"] + p["glove"][:1], .004), z=[0, .31], n=(2, -.3))), ("gap", G(on="front", poly=strip([(-.16, .33), (.16, .33)], .004), z=[0, .33], n=(2, -.3))), ("plastic", G(on="side", poly=p["floor"], grow=.008)), ("steel", G(on="front", poly=[(key[0] + .021 * math.cos(t), key[1] + .021 * math.sin(t)) for t in np.linspace(0, 6.283, 20)[:-1]], z=[0, .25])), ("gloss", G(on="front", poly=L("lamp"), mirror=1, grow=.007, z=[.3, 1])), ("plastic", G(on="side", poly=[(-.48, .46), (-.06, .46), (-.06, .74), (-.48, .74)], ax=[0, .108])), ("clear", G(on="front", poly=L("lamp"), mirror=1, z=[.3, 1])), ("amber", G(on="front", poly=L("lamp"), mirror=1, ax=[p["blink"], 1], z=[.3, 1])), ("red", G(on="front", poly=L("tail"), mirror=1, z=[-1.2, -.83])), ("amber", G(on="front", poly=L("tail"), mirror=1, ax=[p["tail_blink"], 1], z=[-1.2, -.83]))], "paint"),
        "under": (under, [("alu", G(on="side", poly=[q[:2] for q in p["cvt"]], grow=-.004, x=[.10, 1])), ("exhaust", G(on="side", poly=[(-1, .5), (-.3, .32), (-.25, .12), (-1, .12)], x=[-1, -.09])), ("satin", G(on="side", poly=[(-.62, .40), (-.62, .22), (-.36, .13), (-.34, .3)], x=[-1, -.178])), ("steel", G(on="side", poly=[(-.75, .37), (-.5, .37), (-.45, .56), (-.6, .56)], x=[.085, .16])), ("red", G(on="front", poly=[(.035, .60), (-.035, .60), (-.035, .565), (.035, .565)], z=[-1.2, -.85]))], "plastic"),
        "seat": (seat, [("plastic", G(on="side", poly=p["seat_base"])), ("gap", G(on="side", poly=strip(*p["hip"])))], "seat"), "rail": (rail, [], "satin"), "cap": (cap, [], "plastic"), "centre": (centre, [], "steel_dark"),
        "steer": (steer, [("plastic", G(on="side", poly=[(1, 0), (1, .62), (.3, .62), (.3, 0)], ax=[.0645, 1])), ("plastic", G(on="side", poly=[(.46, .40), (.46, .93), (.2, .93), (.2, .5)])), ("alu_dark", G(on="side", poly=[(.70, .18), (.70, .33), (.5, .46), (.45, .2)], ax=[.066, 1])), ("gloss", G(on="front", poly=L("eye"), mirror=1, grow=.005, z=[.27, .5])), *[("lens", G(on="front", poly=[(x + r * math.cos(t), y + r * math.sin(t)) for t in np.linspace(0, 6.283, 24)[:-1]], mirror=1, z=[.27, .5])) for x, y, r in p["bowls"]], ("dash", G(on="top", poly=p["dash"], y=[.98, 1.2], n=(1, .25))), ("plastic", G(on="top", poly=[(-.1, .5), (.265, .5), (.265, -.5), (-.1, -.5)], y=[.9, 1.03])), ("tyre", G(on="front", poly=[(p["bar"][0][0] + .014, 1.2), (.5, 1.2), (.5, .8), (p["bar"][0][0] + .014, .8)], mirror=1))], "paint"),
        "cover": (cover, [], "clear", lambda P: both(slab(P, hd, hw, r=.018), hf(mir(P)), .022)), "mirror": (mirror, [("mirror", G(on="front", poly=[q[:2] for q in p["mirror"]], mirror=1, grow=-.008, n=(2, -.6)))], "plastic")}
    for k, (z, r, w, rim_) in {"wheel_f": F, "wheel_r": R}.items():
        def tyre(P, z=z, r=r, w=w, rim_=rim_, k=k == "wheel_f"):
            d = np.hypot(P[:, 1] - r, P[:, 2] - z); a = np.abs(P[:, 0]); c = (r + rim_) / 2; q = np.hypot((d - c) / (r - rim_) * 2, a / w); t = (q - 1) * min(w, (r - rim_) / 2); t = np.minimum(t, both(np.abs(d - rim_ + .006) - .010, a - w * .72, .003)); an = np.arctan2(P[:, 1] - r, P[:, 2] - z) - .5 * (d / rim_) ** 1.6; s = np.abs((an / (math.pi / 3)) % 1 - .5) * math.pi / 3 * d
            t = np.minimum(t, both(disc(P, (w + .012, r, z), .095, .002, .001), .06 - d)) if k else t; return np.minimum(np.minimum(t, both(both(s - .013, a - .014, .004), d - rim_, .001)), both(d - .032, a - w * .95, .004))
        par[k] = (tyre, [("rim", G(on="side", poly=[(z + (rim_ + .004) * math.cos(t), r + (rim_ + .004) * math.sin(t)) for t in np.linspace(0, 6.283, 40)[:-1]])), ("steel", G(on="side", poly=[(z + .1 * math.cos(t), r + .1 * math.sin(t)) for t in np.linspace(0, 6.283, 40)[:-1]], x=[w + .005, w + .03]))], "tyre")
    return par

def car(p):
    """A passenger car: {part: …} as above. The body is one skin: a lower body and a greenhouse, each within its side view, plan and widths; the cabin is hollowed out of it, doors, lid and windows are cut from the same skin, so they close flush."""
    from sculpt import CAR
    O = lambda k, v="side": out(v, p[k], CAR[v]); H = lambda k: height("side", p[k], CAR["side"]); lo, low, gr, grw, plan = O("lower"), H("lower_w"), O("green"), H("green_w"), out("top", [(z * 1.045, x * 1.05) for z, x in p["plan"]], CAR["top"]); F, R = p["front"], p["rear"]; flat = lambda a: [q[:2] for q in a]; L = lambda k: curve(p[k], n=3)
    win = {k: O(k) for k in p["windows"]}; ws, rw = O("screen", "front"), O("back_glass", "front"); doors = {k: O(k) for k in p["doors"]}; cab = O("cabin"); lamp, tail, grille, fog = (O(k, "front") for k in ("lamp", "tail", "grille", "fog")); folds = [(out("side", q, CAR["side"]), d, s) for q, d, s in p["folds"]]; G = lambda **k: k
    def skin(P):
        x2 = P[:, 0] ** 2; Q = P.copy(); s = np.tanh(P[:, 2] / .5); Q[:, 1] += p["crown"][0] * x2; Q[:, 2] += p["bow"][0] * x2 * s; a = both(slab(Q, lo, lambda P, w="v": low(P, w), r=.045), plan(P), .06)
        for g, d, w in folds: k = np.clip((np.abs(P[:, 0]) - .5) / .25, 0, 1); a = a + (fold(a, g(P), d, w) - a) * k * k * (3 - 2 * k)
        for z, r in ((F[0], F[1]), (R[0], R[1])): d = np.hypot(P[:, 1] - r, P[:, 2] - z) - r - .055; a = np.where(np.abs(P[:, 0]) > .55, a - .010 * np.exp(-(d / .045) ** 2), a)
        Q = P.copy(); Q[:, 1] += p["crown"][1] * x2; Q[:, 2] += p["bow"][1] * x2 * s; return joint(a, slab(Q, gr, grw, r=.055), .035)
    hood = out("top", curve(p["bonnet"] + [(z, -x) for z, x in p["bonnet"][-2::-1]], n=4), CAR["top"]); bay = p["bay"]; fz, fy, fr = p["flap"]; flap_ = lambda P: np.hypot(P[:, 2] - fz, P[:, 1] - fy) - fr
    arch = lambda P: np.minimum(*[np.maximum(np.hypot(P[:, 1] - r, P[:, 2] - z) - r - .045, .50 - np.abs(P[:, 0])) for z, r in ((F[0], F[1]), (R[0], R[1]))])
    def front(P, a):
        Q = mir(P); a = np.where(P[:, 2] > 1.2, sink(sink(sink(a, lamp(Q), .018, .012), grille(Q), .055, .012), fog(Q), .035, .020), a)
        if P[:, 2].max() > 1.2:  # (what makes a front: bars across the opening, a bowl behind each lamp's glass, a lamp in its pocket, a plain oval where the badge sits)
            s = skin(P); on = P[:, 2] > 1.2; bar = np.minimum.reduce([both(np.abs(P[:, 1] - y - .006) - .0075, both(s + .014, -(s + .065), .001), .004) for y in p["slats"]]); a = np.where(on, np.minimum(a, np.maximum(bar, grille(Q) - .002)), a)
            for x, y, r in p["bowls"]: a = np.where(on, a + .030 * np.clip(1 - (np.hypot(P[:, 0] * np.sign(P[:, 0]) - x, (P[:, 1] - y) / .8) / (r + .004)) ** 2, 0, 1), a)
            q = np.hypot(Q[:, 0] - p["fog_at"][0], Q[:, 1] - p["fog_at"][1]) - .034; a = np.where(on, np.minimum(a, both(q, both(s + .012, -(s + .05), .001), .006)), a); b = p["badge"]; q = (np.hypot(P[:, 0] / b[1], (P[:, 1] - b[0]) / b[2]) - 1) * b[2]; a = np.where(on, np.minimum(a, both(q, np.abs(s) - .010, .005)), a)
        return np.where(P[:, 2] < -1.84, sink(sink(a, tail(Q), .008, .010), both(np.abs(P[:, 0]) - p["plate"][0], np.abs(P[:, 1] - p["plate"][1]) - p["plate"][2], .02), .020, .02), a)
    holes = lambda P: np.minimum(np.minimum.reduce([w(P) for w in win.values()]) + 0 * P[:, 0], np.where(P[:, 2] > 0, ws(P), rw(P)))
    door = lambda P: np.minimum.reduce([d(P) for d in doors.values()]); lid = lambda P: np.maximum.reduce([np.abs(P[:, 0]) - p["lid"][0], P[:, 2] - p["lid"][1], p["lid"][2] - P[:, 1]])
    def body(P):
        s = skin(P); a = less(front(P, s), arch(P), .006); a = less(a, both(s + .045, cab(P), .03), .004); D = np.maximum(door(P) - .004, .47 - np.abs(P[:, 0])); a = less(a, np.maximum(D, -(s + .080)), .003)
        a = less(a, np.maximum(np.maximum(lid(P) - .004, -(s + .05)), -1), .003); a = less(a, both(s + .045, box(P, *bay, .05), .02), .004); a = less(a, np.maximum(np.maximum(hood(P) - .004, .74 - P[:, 1]), -(s + .06)), .003); f = np.maximum(flap_(P), .5 - P[:, 0]); a = less(a, np.maximum(f - .003, -(s + .045)), .003); a = np.minimum(a, np.maximum(np.maximum(flap_(P) - fr * -.45, -(s + .046)), np.maximum(s + .022, .5 - P[:, 0]))); return less(a, holes(P), .003)
    def shell(P, deep): s = skin(P); return np.maximum(front(P, s), -(s + deep))
    def door_(k):
        def f(P): a = np.maximum(np.maximum(shell(P, .062), doors[k](P)), .48 - np.abs(P[:, 0])); a = less(a, holes(P), .003); z, y = p["doors"][k]["handle"]; return np.minimum(a, handle(P, z, y))
        return f
    def handle(P, z, y): s = skin(P); q = np.stack([P[:, 2] - z, P[:, 1] - y], 1); d = np.linalg.norm(np.maximum(np.abs(q) - [.075, .004], 0), axis=1) - .012; return np.where(np.abs(P[:, 0]) > .5, both(d, np.abs(s - .012) - .009, .006), 9.)
    def bonnet(P): s = skin(P); return np.maximum(np.maximum(np.maximum(front(P, s), -(s + .026)), hood(P)), .74 - P[:, 1])
    def flap(P): s = skin(P); return np.maximum(np.maximum(np.maximum(s, -(s + .010)), flap_(P)), .5 - P[:, 0])
    def engine(P): return np.minimum(joint(box(P, *p["engine"], .04), box(P, (.10, .74, 1.42), (.24, .05, .13), .03), .02), box(P, (-.36, .62, 1.30), (.09, .11, .12), .015))
    def trunk(P): return np.maximum(shell(P, .040), lid(P))
    def glass(P): return both(np.maximum(skin(P) + .005, -(skin(P) + .05)), holes(P) - .004, .001)
    def cover(P): s = skin(P); return np.where(P[:, 2] > 1.2, both(np.maximum(s + .002, -(s + .045)), lamp(mir(P)) + .003, .001), 9.)  # (only its outer face is kept: a sheet thinner than the grid comes out in holes)
    def mirror(P): Q = mir(P); z, y, x = p["mirror"]; return joint(both(ball(Q, A3([x, y, z]), (.105, .070, .085)), z - .045 - P[:, 2], .01), tube(Q, [(x - .13, y - .06, z + .01), (x - .02, y - .02, z)], [.026, .020]), .02)
    y0 = p["floor"]; S = p["seats"]
    def seat(P, x, z, w=.24): q = P - A3([x, 0, z]); a = both(box(q, (0, y0 + .20, .03), (w, .085, .26), .06), -9 + 0 * q[:, 0]); c, s_ = math.cos(.36), math.sin(.36); r = q - A3([0, y0 + .24, -.20]); u = np.stack([r[:, 0], r[:, 1] * c - r[:, 2] * s_ * 1, r[:, 1] * s_ + r[:, 2] * c], 1); return np.minimum(joint(a, box(u, (0, .27, 0), (w, .30, .060), .05), .03), np.minimum(box(u, (0, .66, .0), (.13, .085, .045), .04), box(mir(u) - A3([.05, 0, 0]), (0, .58, 0), (.008, .08, .008), .003)))
    def inner(P):
        s = skin(P); a = np.minimum(seat(mir(P), *S[0]), seat(mir(P), *S[1])); a = np.minimum(a, box(P, (0, y0 + .20, S[1][1] + .03), (.10, .083, .26), .05)); D = O_dash(P); a = np.minimum(a, np.maximum(np.maximum(D, np.abs(P[:, 0]) - .74), s + .055)); a = np.minimum(a, box(P, (0, y0 + .15, .25), (.10, .14, .42), .04)); a = np.minimum(a, tube(P, [(0, y0 + .28, .34), (0, y0 + .42, .33)], [.014, .022])); return np.minimum(a, tube(P, [(.363, .73, .78), (.363, .79, .66)], .035))
    O_dash = O("dash_side")
    def wheel_(P): c, s = math.cos(.42), math.sin(.42); q = P - A3(p["steering"]); u = np.stack([q[:, 0], q[:, 1] * c + q[:, 2] * s, -q[:, 1] * s + q[:, 2] * c], 1); a = np.hypot(np.hypot(u[:, 0], u[:, 1]) - .178, u[:, 2]) - .015; a = np.minimum(a, ball(u, (0, -.01, .02), (.075, .06, .035))); return np.minimum(a, np.minimum(tube(u, [(-.17, 0, 0), (.17, 0, 0)], .013, (1, .9)), tube(u, [(0, 0, .01), (0, -.17, 0)], .013)))
    in_ = lambda P: skin(P) + .022; ring = lambda k: dict(on="side", poly=L(k)); A = p["arches"] = [dict(on="side", poly=[(z + (r + .047) * math.cos(t), r + (r + .047) * math.sin(t)) for t in np.linspace(0, 6.283, 48)[:-1]]) for z, r in ((F[0], F[1]), (R[0], R[1]))]
    lamps = [("gloss", G(on="front", poly=L("lamp"), mirror=1, grow=.006, z=[1.2, 3])), *[("lens", G(on="front", poly=[(x + r * math.cos(t), y + r * .8 * math.sin(t)) for t in np.linspace(0, 6.283, 20)[:-1]], mirror=1, z=[1.2, 3])) for x, y, r in p["bowls"]], ("amber", G(on="front", poly=L("lamp"), mirror=1, ax=[p["blink"], 2], z=[1.2, 3])), ("gloss", G(on="front", poly=L("bar"), z=[1.2, 3])), ("satin", G(on="front", poly=strip(p["chrome"], .012), z=[1.2, 3], mirror=1)), ("plastic", G(on="front", poly=L("grille"), z=[1.2, 3], mirror=1)), *[("gloss", dict(fn=lambda P, y=y: np.maximum(np.maximum(grille(mir(P)), np.abs(P[:, 1] - y - .006) - .009), 1.2 - P[:, 2]))) for y in p["slats"]], ("plastic", G(on="front", poly=L("fog"), mirror=1, z=[1.2, 3])), ("lens", G(on="front", poly=[(p["fog_at"][0] + .032 * math.cos(t), p["fog_at"][1] + .032 * math.sin(t)) for t in np.linspace(0, 6.283, 20)[:-1]], mirror=1, z=[1.2, 3])), ("satin", G(on="front", poly=[(p["badge"][1] * math.cos(t), p["badge"][0] + p["badge"][2] * math.sin(t)) for t in np.linspace(0, 6.283, 28)[:-1]], grow=.003, z=[1.2, 3]))]
    tails = [("red", G(on="front", poly=L("tail"), mirror=1, z=[-3, -1.84])), ("clear", G(on="front", poly=flat(p["tail_white"]), mirror=1, z=[-3, -1.84])), ("amber", G(on="front", poly=flat(p["tail_amber"]), mirror=1, z=[-3, -1.84]))]
    dark = [("plastic", G(on="side", poly=p["sill"])), ("plastic", G(on="front", poly=p["skirt"], mirror=1, z=[-3, -1.7]))]; band = [("gloss", G(on="side", poly=L("belt"), ax=[.45, 1.1], n=(1, -.8) if False else (0, 0)))]
    glassy = [("gloss", G(on="side", poly=curve(p[k], n=3), grow=.016, ax=[.40, 1.1])) for k in win] + [("gloss", G(on="side", poly=p["pillar"], ax=[.40, 1.1])), ("plastic", G(on="front", poly=curve(p["screen"], n=3), grow=.012, z=[0, 3])), ("plastic", G(on="front", poly=curve(p["back_glass"], n=3), grow=.012, z=[-3, 0]))]
    gaps = [("gap", G(on="side", poly=strip(q, .005), ax=[.55, 1.1])) for q in p["gaps"]]; vin = [("vinyl", dict(fn=in_))]
    par = {"body": (body, dark + glassy + gaps + lamps + tails + vin + [("plastic", G(on="side", poly=a["poly"], ax=[0, w], n=None)) if False else ("plastic", dict(fn=lambda P, w=w: np.maximum(arch(P) - .004, np.abs(P[:, 0]) - w))) for a, w in ((A[0], .81),)], "paint"), "mirror": (mirror, [("mirror", G(on="front", poly=[(.2, .2), (1.1, .2), (1.1, 1.3), (.2, 1.3)], mirror=1, n=(2, -.9))), ("amber", G(on="front", poly=[(p["mirror"][2] - .02, p["mirror"][1] - .012), (p["mirror"][2] + .09, p["mirror"][1] - .012), (p["mirror"][2] + .09, p["mirror"][1] + .006), (p["mirror"][2] - .02, p["mirror"][1] + .002)], mirror=1, n=(2, .2)))], "paint"),
        "trunk": (trunk, tails + vin + [("satin", G(on="front", poly=p["garnish"], z=[-3, -1.84]))], "paint"), "glass": (glass, [], "glass", lambda P: skin(P) + .005), "inner": (inner, [("seat", G(on="side", poly=[(.45, .2), (.45, .62), (.10, .72), (-2, 1.3), (-2, .2)])), ("plastic", G(on="top", poly=[(-.2, -.11), (.8, -.11), (.8, .11), (-.2, .11)], y=[0, .74])), ("dash", G(on="front", poly=[(-.14, .86), (.14, .86), (.14, .985), (-.14, .985)], z=[.4, .75], n=(2, -.3)))], "plastic"), "steering": (wheel_, [], "plastic")}
    par["cover"] = (cover, [], "clear", lambda P: skin(P) + .002); par["bonnet"] = (bonnet, lamps[:1] + vin, "paint"); par["flap"] = (flap, vin, "paint"); par["engine"] = (engine, [], "plastic")
    p["cuts"] = {k: lambda P, k=k: np.maximum(doors[k](P), .47 - np.abs(P[:, 0])) for k in doors}
    for k in doors: par[k] = (door_(k), dark + glassy + vin, "paint")
    for k, (z, r, x, w, rim) in {"wheel_f": F_(F), "wheel_r": F_(R)}.items():
        def tyre(P, z=z, r=r, x=x, w=w, rim=rim):
            Q = mir(P); d = np.hypot(P[:, 1] - r, P[:, 2] - z); a = Q[:, 0] - x; t = both(both(d - r, np.abs(a) - w, .022), rim - d, .004); h = np.maximum(np.abs(d - rim + .004) - .008, np.abs(a) - w * .92); an = np.arctan2(P[:, 1] - r, P[:, 2] - z); s = np.abs(np.abs((an / (2 * math.pi / 5)) % 1 - .5) * 2 * math.pi / 5 - .17 * (.4 + d / rim * .5)) * d; f = a - w * .80 + .10 * np.clip(1 - d / rim, 0, 1) ** 2 * .3
            return np.minimum(np.minimum(t, h), np.minimum(both(both(s - .016, np.abs(f) - .011, .004), d - rim, .001), np.minimum(both(d - .055, np.abs(f) - .014, .006), both(d - .13, np.abs(a - .01) - .010))))
        par[k] = (tyre, [("rim_silver", G(on="side", poly=[(z + (rim + .004) * math.cos(t), r + (rim + .004) * math.sin(t)) for t in np.linspace(0, 6.283, 48)[:-1]]))], "tyre")
    return par
F_ = lambda q: (q[0], q[1], *q[2:])

VEHICLES = {"honda_vision": ("scooter", {
    # published: 1871 x 686 x 1101 mm, wheelbase 1255, seat 761, clearance 120, tyres 80/90-14 and 90/90-14
    "front": (.6275, .250, .040, .183), "rear": (-.6275, .259, .045, .183), "stem": ((.60, .46), (.95, .28)),
    "apron": [(.298, .262, 1), (.285, .45), (.248, .66), (.205, .86), (.20, .915), (.25, .94), (.335, .925), (.43, .87), (.515, .785), (.585, .695), (.600, .645), (.570, .612), (.47, .585), (.40, .52), (.352, .42), (.335, .33), (.332, .255, 1)],
    "apron_w": [(.60, .65, .035), (.575, .69, .062), (.54, .62, .082), (.50, .72, .118), (.42, .62, .150), (.42, .80, .150), (.33, .87, .150), (.30, .70, .205), (.30, .55, .200), (.22, .90, .135), (.31, .40, .180), (.31, .28, .150), (.25, .62, .212)],
    "apron_front": [(0, .22), (.10, .235), (.158, .30), (.186, .42), (.200, .56), (.214, .68), (.208, .78), (.175, .865), (.125, .918), (.06, .942), (0, .948), (-.06, .942), (-.1, .9), (-.1, .3)],
    "chin": [(.30, .1), (.345, .33), (.385, .47), (.46, .555), (.60, .592), (.8, .60), (.8, .1)], "dish": [(.35, .3, .085), (.42, .5, .105), (.55, .58, .075), (.7, .5, .11)],
    "floor": [(.345, .315), (.318, .285), (.05, .270), (-.08, .268), (-.12, .20), (-.05, .158), (.24, .158), (.325, .20)], "floor_w": [(.33, .25, .145), (.2, .22, .165), (0, .22, .178), (-.1, .22, .180), (.1, .16, .15)],
    "body": [(.035, .26, 1), (.045, .42), (.075, .60), (.095, .69), (0, .70), (-.2, .695), (-.36, .715), (-.55, .765), (-.72, .800), (-.84, .826), (-.900, .817), (-.908, .780), (-.870, .718), (-.78, .665), (-.62, .598), (-.46, .535), (-.33, .455), (-.24, .355), (-.17, .262, 1)],
    "body_w": [(.08, .66, .085), (.05, .5, .105), (.04, .3, .130), (-.08, .30, .165), (-.05, .55, .140), (-.18, .42, .172), (-.22, .60, .176), (-.2, .69, .150), (-.38, .55, .172), (-.40, .66, .180), (-.42, .72, .150), (-.60, .62, .140), (-.62, .70, .158), (-.62, .77, .125), (-.78, .70, .110), (-.80, .77, .118), (-.90, .79, .062), (-.84, .82, .09)],
    "seat": [(.105, .690), (.115, .722), (.075, .748), (-.02, .760), (-.17, .757), (-.27, .758), (-.335, .782), (-.40, .818), (-.50, .834), (-.64, .838), (-.72, .834), (-.735, .812), (-.70, .794), (-.55, .758), (-.36, .706), (-.2, .688), (0, .690)],
    "seat_w": [(.11, .70, .060), (.05, .74, .080), (-.08, .72, .125), (-.2, .74, .150), (-.3, .73, .152), (-.42, .77, .140), (-.55, .80, .128), (-.7, .82, .095), (-.3, .69, .155)], "hip": ([(-.30, .69), (-.335, .74), (-.36, .80)], .006), "seat_base": [(.2, .702), (-.2, .699), (-.36, .717), (-.56, .772), (-.75, .812), (-.75, .7), (.2, .6)],
    "tub": ((0, .62, -.27), (.105, .15, .205)),
    "cap": (.768, -.56), "centre": [(0, .185, -.40), (.085, .185, -.40), (.115, .125, -.66), (.150, .118, -.70)],
    "rail": [(.118, .775, -.58), (.128, .822, -.70), (.118, .858, -.82), (.085, .874, -.905), (.04, .880, -.946), (0, .881, -.954)],
    "head": [(.265, .905), (.37, .915), (.408, .945), (.402, .985), (.365, 1.045), (.315, 1.096), (.275, 1.107), (.235, 1.080), (.175, 1.018), (.155, .97), (.185, .925)], "head_w": [(.40, .95, .075), (.36, 1.0, .108), (.31, 1.05, .115), (.27, 1.09, .10), (.25, .98, .165), (.18, 1.0, .16), (.3, .92, .10)],
    "head_front": [(0, .895), (.062, .902), (.098, .945), (.165, .955), (.175, .985), (.165, 1.012), (.130, 1.045), (.095, 1.088), (.05, 1.106), (0, 1.110), (-.06, 1.10), (-.08, 1.0), (-.06, .9)],
    "eye": [(0, .938), (.032, .942), (.062, .978), (.088, 1.030), (.078, 1.066), (.04, 1.076), (0, 1.078), (-.03, 1.07), (-.03, .95)],
    "lamp": [(.050, .690, 1), (.075, .700), (.128, .752), (.172, .808), (.178, .850, 1), (.150, .838), (.100, .782), (.060, .730)], "blink": .122,
    "bowls": [(.030, 1.040, .025), (0, .982, .030)], "dash": [(.30, .070), (.22, .062), (.185, .03), (.185, -.03), (.22, -.062), (.30, -.070)], "bar": [(.180, .985, .225), (.255, .975, .208), (.327, .965, .185)],
    "fender": [(.95, .345, 1), (.93, .60, 1), (.34, .60, 1), (.30, .24, 1), (.42, .26), (.6275, .33), (.80, .335)],
    "mirror": [(.225, 1.160), (.30, 1.150), (.352, 1.172), (.366, 1.215), (.335, 1.245), (.26, 1.240), (.222, 1.205)], "mirror_z": .215, "stalk": [(.165, 1.005, .235), (.185, 1.05, .24), (.275, 1.18, .215)],
    "engine": [(-.10, .40), (-.08, .24), (-.20, .17), (-.42, .175), (-.62, .22), (-.64, .30), (-.45, .36), (-.38, .48), (-.2, .48)], "cvt": [(-.185, .265), (-.21, .205), (-.28, .185), (-.45, .188), (-.60, .175), (-.685, .215), (-.690, .29), (-.63, .345), (-.45, .335), (-.27, .335), (-.20, .31)],
    "pipe": [(-.155, .185, -.40), (-.160, .215, -.50), (-.165, .262, -.63), (-.170, .312, -.76), (-.172, .345, -.845)],
    "plate": [(-.78, .69), (-.865, .73), (-.885, .67), (-.910, .58), (-.956, .485), (-.948, .470), (-.905, .505), (-.865, .57), (-.82, .63)], "hugger": [(-1.0, .26), (-1.0, .62), (-.44, .62), (-.44, .44), (-.6275, .30), (-.80, .26)],
    "tail": [(0, .728), (.05, .728), (.088, .748), (.108, .790), (.085, .806), (0, .800), (-.02, .8), (-.02, .73)], "tail_blink": .070,
    "gaps": [([(.27, .60), (.35, .56), (.40, .53)], .005), ([(-.05, .27), (-.10, .40), (-.18, .50), (-.33, .565), (-.6, .66), (-.84, .735)], .005), ([(.322, .28), (.306, .45), (.272, .66), (.230, .86), (.226, .95)], .005)], "shield": [([(0, .665), (.045, .690), (.060, .78), (.045, .89), (.03, .96)], .004)], "folds": [([(.03, .575), (-.12, .585), (-.35, .625), (-.65, .705), (-.95, .790), (-1, .6), (-.4, .4), (.2, .4)], .010, .07)], "nose": ([(0, .60), (.06, .612), (.13, .66), (.19, .72), (.24, .76), (.24, .2), (-.02, .2), (-.02, .6)], .012, .06),
    # what the rider sees of the front panel: glove box, key, hook, the foot of the panel standing clear of the floor
    "glove": [(-.155, .60, 1), (-.150, .80, 1), (.010, .80, 1), (.010, .60, 1)], "key": (-.075, .855), "hook": .815, "well": [(-.02, .60), (.06, .60), (.150, .62), (.150, .76), (.1, .80), (.03, .80), (.03, .65)],
    "dark": [([(.36, .30), (.30, .95), (.1, .96), (.1, .2), (.36, .2)], {"ax": [0, .14], "n": (2, -.2)}), ([(.33, .60), (.33, .84), (.2, .84), (.2, .60)], {"ax": [0, .137]}), ([(.28, .33), (.36, .33), (.36, .1), (.28, .1)], {}), ([(.322, .2), (.322, .28), (.306, .45), (.272, .66), (.230, .86), (.226, .95), (.1, .96), (.1, .2)], {}), ([(-.05, .2), (-.10, .40), (-.18, .50), (-.33, .565), (-.6, .66), (-.86, .735), (-1, .74), (-1, .1), (-.05, .1)], {}), ([(.034, .1), (.034, .42), (.066, .60), (.09, .8), (.2, .8), (.2, .1)], {"n": (2, .75)})],
    "build": {
        "category": "moto", "gen": "2021", "kg": 97, "back": -.0251, "box": ((-.40, .0, -1.02), (.40, 1.30, .96)), "grid": .004, "px": .004, "stand": True, "inside": True, "src": "Honda Vietnam's figures for the Vision from 2021 (1871 x 686 x 1101 mm, wheelbase 1255, seat 761, tyres 80/90-14 and 90/90-14); its page itself is not kept",
        "fine": {"under": 2.2}, "draw": {
            "body": {"of": ["body", "under", "rail"], "levels": (17000, 4000, 1500, 420), "keep": ["body"]}, "steer": {"of": ["steer"], "levels": (5200, 1700, 470, 170), "at": (0, .25, .6275), "rake": -.4712, "extras": {"joint": "steer", "rake": -.4712}},
            "lamp_glass": {"of": ["cover"], "levels": (300, 0, 0, 0), "up": "steer", "clear": "near"}, "mirror_l": {"of": ["mirror"], "half": 1, "levels": (420, 240, 50, 24), "up": "steer"}, "mirror_r": {"of": ["mirror"], "half": -1, "levels": (420, 240, 50, 24), "up": "steer"},
            "seat_lid": {"of": ["seat"], "levels": (1300, 500, 110, 44), "keep": ["seat"], "at": (0, .700, .095), "extras": {"joint": "special", "openAxis": "x", "openAngle": 1.15}},
            "fuel_cap": {"of": ["cap"], "levels": (160, 0, 0, 0), "keep": ["cap"], "at": (0, .768, -.56), "extras": {"joint": "special", "openAxis": "y", "openAngle": 1.57}}, "centre_stand": {"of": ["centre"], "levels": (420, 180, 40, 0), "keep": ["centre"], "at": (0, .185, -.40), "extras": {"joint": "special", "openAxis": "x", "openAngle": -1.25}}},
        "wheels": [("wheel_f", 0, .6275, .250, .040, .183, 6, 1), ("wheel_r", 0, -.6275, .259, .045, .183, 6, 0)],
        "anchors": {"seat": (0, .761, -.176), "seat2": (0, .820, -.560), "grip_l": (.280, .972, .200), "grip_r": (-.280, .972, .200), "foot_l": (.150, .275, .150), "foot_r": (-.150, .275, .150), "box": (0, .48, -.27)}, "plates": {"R": ((0, .575), (.19, .14), -.24)},
        "collide": [("disc", dict(r=.25, half=.04, axis="x"), (0, .25, .6275)), ("disc", dict(r=.259, half=.045, axis="x"), (0, .259, -.6275)), ("box", dict(half=[.17, .24, .36]), (0, .46, -.32)), ("box", dict(half=[.17, .05, .20]), (0, .215, .13)), ("box", dict(half=[.19, .32, .11]), (0, .60, .36)), ("box", dict(half=[.33, .07, .10]), (0, .99, .26)), ("box", dict(half=[.11, .06, .14]), (0, .80, -.77))],
        # [name, kg, drawn part, only these solids (None: all of it), outline or None for the rest]; the first that takes a triangle has it
        "pieces": [("mirror_l", .4, "mirror_l", None, None), ("mirror_r", .4, "mirror_r", None, None), ("seat", 3.2, "seat_lid", None, None), ("wheel_f", 7.5, "wheel_f", None, None), ("wheel_r", 9.0, "wheel_r", None, None), ("stand", 1.0, "kickstand", None, None), ("centre_stand", 2.0, "centre_stand", None, None), ("headlamp", .5, "lamp_glass", None, None),
            ("handlebar", 5.0, "steer", None, dict(on="side", poly=[(.6, .87), (0, .87), (0, 1.4), (.6, 1.4)])), ("fork", 7.0, "steer", None, dict(on="side", poly=[(1, 0), (1, .9), (0, .9), (0, 0)], ax=[.0615, 1])), ("fender", .8, "steer", None, None), ("rail", 1.3, "body", ["rail"], None),
            ("plate_holder", 1.0, "body", ["under"], dict(on="side", poly=[(-1.1, .74), (-.77, .74), (-.80, .46), (-1.1, .44)])), ("muffler", 4.5, "body", ["under"], dict(on="side", poly=[(-1, .46), (-.60, .44), (-.36, .27), (-.36, .12), (-1, .12)], x=[-1, -.10])), 
            ("tail_lamp", .7, "body", ["body"], dict(on="front", poly=[(-.13, .70), (.13, .70), (.13, .815), (-.13, .815)], z=[-1.1, -.80])), ("inner", 1.8, "body", ["body"], dict(on="side", poly=[(.36, .30), (.30, .95), (.14, .96), (.14, .30)], n=(2, -.2))), ("apron", 2.6, "body", ["body"], dict(on="side", poly=[(.14, .30), (.14, 1.0), (.7, 1.0), (.7, .30)])),
            ("panel_l", 1.3, "body", ["body"], dict(on="side", poly=[(-1.1, .9), (-1.1, .72), (-.84, .735), (-.6, .66), (-.33, .565), (-.18, .50), (-.10, .40), (-.05, .28), (.12, .28), (.12, .9)], x=[.05, 1])), ("panel_r", 1.3, "body", ["body"], dict(on="side", poly=[(-1.1, .9), (-1.1, .72), (-.84, .735), (-.6, .66), (-.33, .565), (-.18, .50), (-.10, .40), (-.05, .28), (.12, .28), (.12, .9)], x=[-1, -.05])), ("block", 45.2, "body+fuel_cap", None, None)],
        "burn": {"engine": (0, .33, -.22), "tank": (0, .70, -.60)}, "bend": {"head": ((0, .62, .43), .35), "swing": ((0, .33, -.20), .25)}, "hang": {"plate_holder": (0, .72, -.84), "muffler": (-.155, .19, -.40), "panel_l": (.10, .70, .05), "panel_r": (-.10, .70, .05), "rail": (0, .78, -.58), "seat": (0, .70, .095)},
        "dent": .10, "fit": {"rack": ((0, .872, -.86), (.26, .05, .22)), "box": ((0, .90, -.84), (.42, .32, .42)), "phone": ((-.10, 1.075, .235), (.09, .17, .03)), "crash_bars": ((0, .30, .30), (.52, .30, .14)), "bag_hook": ((0, .80, .19), (.20, .30, .14)), "child_seat": ((0, .765, .02), (.26, .30, .24)), "flag": ((-.10, .88, -.93), (.03, .60, .03)), "mirror_l": ((.165, 1.005, .235), (.24, .26, .06)), "mirror_r": ((-.165, 1.005, .235), (.24, .26, .06))},
        "decals": {"side_l": ("x", (-.27, .60), (.22, .09)), "side_r": ("-x", (-.27, .60), (.22, .09)), "apron": ("z", (0, .80), (.09, .12)), "fender": ("x", (.38, .66), (.10, .10))},
    }}),
  "car_toyota_vios": ("car", {
    # published: 4425 x 1730 x 1475 mm, wheelbase 2550, tyres 185/60 R15
    "front": (1.275, .302, .737, .0925, .196), "rear": (-1.275, .302, .730, .0925, .196), "crown": (.045, .060), "bow": (.13, .16), "floor": .25,
    "lower": [(2.060, .19), (2.150, .27), (2.180, .42), (2.168, .56), (2.115, .67), (2.04, .765), (1.90, .835), (1.60, .915), (1.25, .975), (.95, 1.010), (.5, 1.015), (-.3, 1.020), (-1.0, 1.045), (-1.5, 1.080), (-1.85, 1.105), (-2.08, 1.112), (-2.165, 1.098), (-2.185, 1.04), (-2.205, .90), (-2.240, .74), (-2.265, .60), (-2.255, .45), (-2.20, .30), (-2.10, .225), (-1.7, .20), (-.7, .165), (.8, .165), (1.7, .175)],
    "lower_w": [(z, y, w + .004 - (0 if abs(z) < 1.7 else .03)) for z in (-2.0, -1.0, 0, 1.0, 1.9) for y, w in ((.18, .785), (.34, .832), (.55, .860), (.72, .868), (.86, .855), (.96, .818), (1.10, .72))],
    "plan": [(2.160, 0), (2.155, .25), (2.125, .47), (2.05, .635), (1.93, .755), (1.75, .825), (1.45, .858), (.9, .866), (-.9, .866), (-1.45, .860), (-1.80, .835), (-2.02, .775), (-2.165, .66), (-2.235, .47), (-2.262, .22), (-2.265, 0), (-2.262, -.22), (-2.235, -.47), (-2.165, -.66), (-2.02, -.775), (-1.80, -.835), (-1.45, -.86), (-.9, -.866), (.9, -.866), (1.45, -.858), (1.75, -.825), (1.93, -.755), (2.05, -.635), (2.125, -.47), (2.155, -.25)],
    "green": [(1.10, .90, 1), (1.085, .985), (.92, 1.095), (.60, 1.285), (.34, 1.405), (.10, 1.455), (-.25, 1.475), (-.60, 1.468), (-.95, 1.425), (-1.25, 1.335), (-1.55, 1.205), (-1.80, 1.100), (-1.90, 1.03), (-1.90, .90, 1)],
    "green_w": [(z, y, w - max(0, abs(z + .2) - .6) * .10) for z in (1.0, .4, -.3, -1.0, -1.7) for y, w in ((.95, .795), (1.05, .765), (1.20, .705), (1.33, .640), (1.42, .575))],
    "cabin": [(1.0, .27), (1.02, .70), (.98, .97), (.30, 1.44), (-.3, 1.46), (-1.0, 1.42), (-1.62, 1.10), (-1.45, .75), (-1.0, .62), (-.95, .27)],
    "windows": ["win_f", "win_r", "win_q"], "win_f": [(.70, 1.045, 1), (.72, 1.075), (.42, 1.255), (.18, 1.345), (-.10, 1.378), (-.175, 1.380, 1), (-.175, 1.055, 1)], "win_r": [(-.265, 1.055, 1), (-.265, 1.380, 1), (-.60, 1.372), (-.86, 1.335), (-1.02, 1.285, 1), (-1.02, 1.080, 1)], "win_q": [(-1.065, 1.083, 1), (-1.065, 1.268, 1), (-1.22, 1.195), (-1.335, 1.115), (-1.33, 1.092, 1)],
    "pillar": [(-.17, 1.04), (-.17, 1.395), (-.27, 1.395), (-.27, 1.04)], "belt": [(.8, 1.02), (.8, 1.03), (-1.3, 1.06), (-1.3, 1.05)],
    "screen": [(0, 1.030), (.40, 1.035), (.645, 1.060), (.640, 1.10), (.565, 1.28), (.525, 1.355), (.49, 1.378), (.25, 1.392), (0, 1.396), (-.25, 1.392), (-.49, 1.378), (-.525, 1.355), (-.565, 1.28), (-.640, 1.10), (-.645, 1.060), (-.40, 1.035)],
    "back_glass": [(0, 1.150), (.40, 1.150), (.575, 1.165), (.575, 1.20), (.50, 1.345), (.46, 1.375), (.2, 1.392), (0, 1.394), (-.2, 1.392), (-.46, 1.375), (-.50, 1.345), (-.575, 1.20), (-.575, 1.165), (-.40, 1.150)],
    "doors": {"door_f": {"handle": (-.045, .885)}, "door_r": {"handle": (-1.03, .915)}},
    "door_f": [(.930, .60), (.915, .90), (.880, 1.015, 1), (.80, 1.075), (.42, 1.300), (.18, 1.392), (-.05, 1.415), (-.218, 1.418, 1), (-.218, .262, 1), (.80, .262), (.90, .33)], "door_r": [(-.224, .262, 1), (-.224, 1.418, 1), (-.60, 1.410), (-.88, 1.370), (-1.12, 1.285), (-1.32, 1.170), (-1.375, 1.09), (-1.33, .98), (-1.20, .80), (-1.02, .66), (-.90, .47), (-.86, .30), (-.80, .262, 1)],
    "lid": (.555, -1.735, .79), "plate": (.28, .885, .085), "folds": [([(1.55, .775), (.6, .800), (-.6, .850), (-1.7, .905), (-2.3, .935), (-2.4, .3), (1.6, .3)], .016, .16), ([(1.0, .36), (.0, .375), (-.95, .44), (-1.0, .1), (1.0, .1)], -.014, .10)],
    "mirror": (.615, 1.075, .895), "seats": ((.363, .33), (.36, -.55)), "steering": (.363, .845, .585), "dash_side": [(.98, .98), (.80, .955), (.60, .93), (.55, .87), (.62, .72), (.72, .55), (.80, .35), (1.05, .35)],
    "lamp": [(.355, .690, 1), (.50, .672), (.655, .690), (.765, .745), (.815, .825, 1), (.70, .805), (.52, .768), (.360, .735, 1)], "bowls": [(.475, .722, .030), (.575, .738, .032), (.665, .762, .024)], "blink": .745, "bar": [(-.355, .692, 1), (-.355, .733, 1), (0, .742), (.355, .733, 1), (.355, .692, 1), (0, .688)], "chrome": [(0, .690), (.2, .690), (.345, .692)],
    "grille": [(0, .600), (.33, .598), (.41, .575), (.50, .43), (.565, .31), (.545, .270), (.30, .258), (0, .256), (-.02, .256, 1), (-.02, .60, 1)], "badge": (.712, .058, .040), "slats": (.555, .507, .459, .411, .363, .315), "fog": [(.640, .470), (.755, .545, 1), (.775, .47), (.755, .355, 1), (.68, .330), (.645, .36)], "fog_at": (.710, .44),
    "tail": [(.470, .905, 1), (.470, 1.015, 1), (.62, 1.030), (.80, 1.010), (.86, .985, 1), (.84, .90), (.70, .865), (.58, .870)], "tail_white": [(.475, .905), (.60, .885), (.60, .925), (.475, .945)], "tail_amber": [(.60, .885), (.72, .87), (.72, .912), (.60, .925)], "garnish": [(-.40, .985), (.40, .985), (.40, 1.005), (-.40, 1.005)],
    "skirt": [(0, .20), (0, .37), (.45, .37), (.60, .33), (.80, .33), (.9, .2)], "sill": [(-2.3, .1), (-2.3, .20), (-.86, .235), (.86, .235), (2.0, .225), (2.3, .23), (2.3, .1)],
    "bay": ((0, .62, 1.50), (.56, .30, .42)), "engine": ((0, .56, 1.46), (.36, .19, .25)), "flap": (-1.600, .905, .066), "bonnet": [(1.02, .70), (1.35, .725), (1.70, .69), (1.93, .56), (2.02, .36), (2.05, 0)], "gaps": [[(1.72, .70), (1.62, .62), (1.60, .50)], [(-1.62, .75), (-1.72, .68), (-1.95, .69)], [(1.02, .97), (.96, .62), (.955, .26)]],
    "build": {
        "category": "car", "gen": "2018", "kg": 1110, "back": 0, "box": ((-1.06, .0, -2.36), (1.06, 1.52, 2.26)), "grid": .008, "px": .006, "inside": True, "src": "Toyota Vietnam's figures for the Vios from 2018 (4425 x 1730 x 1475 mm, wheelbase 2550, tyres 185/60 R15, 1110 kg); its page itself is not kept",
        "fine": {"inner": .7, "glass": .6}, "draw": {
            "body": {"of": ["body", "engine"], "levels": (24000, 2750, 2100, 620), "keep": ["body", "engine"]}, "lamp_glass": {"of": ["cover"], "levels": (400, 0, 0, 0), "clear": "near"}, "glass": {"of": ["glass"], "half": 0, "levels": (1400, 385, 160, 60), "clear": True}, "interior": {"of": ["inner"], "levels": (5000, 420, 0, 0)},
            **{f"mirror_{b}": {"of": ["mirror"], "half": s, "levels": (400, 110, 40, 12)} for b, s in (("l", 1), ("r", -1))}, "steering": {"of": ["steering"], "levels": (700, 110, 0, 0), "at": (.363, .845, .585), "extras": {"joint": "steering"}},
            **{f"door_{a}{b}": {"of": [f"door_{a}"], "half": s, "levels": (2300, 550, 240, 60), "keep": [f"door_{a}"], "at": (s * x, .62, z), "extras": {"joint": "door", "doorKind": "hinged", "openAxis": "y", "openAngle": -.92 * s}} for a, x, z in (("f", .822, .915), ("r", .822, -.224)) for b, s in (("l", 1), ("r", -1))},
            **{f"door_{a}{b}_glass": {"of": ["glass"], "half": s, "cut": f"door_{a}", "levels": (260, 66, 40, 14), "up": f"door_{a}{b}", "clear": True} for a in "fr" for b, s in (("l", 1), ("r", -1))},
            "bonnet": {"of": ["bonnet"], "levels": (1700, 440, 200, 60), "keep": ["bonnet"], "at": (0, .985, 1.03), "extras": {"joint": "special", "openAxis": "x", "openAngle": -.95}}, "fuel_flap": {"of": ["flap"], "levels": (140, 33, 12, 0), "keep": ["flap"], "at": (.840, .905, -1.534), "extras": {"joint": "special", "openAxis": "y", "openAngle": -1.9}},
            "trunk": {"of": ["trunk"], "levels": (1500, 385, 160, 50), "keep": ["trunk"], "at": (0, 1.075, -1.735), "extras": {"joint": "trunk", "trunkKind": "decklid", "openAxis": "x", "openAngle": .74}}},
        "wheels": [(f"wheel_{a}{b}", s * .737, z, .302, .0925, .196, 5, s) for a, z in (("f", 1.275), ("r", -1.275)) for b, s in (("l", 1), ("r", -1))],
        "anchors": {"seat": (.363, .54, .28), "seat2": (-.363, .54, .28), "seat3": (.36, .54, -.60), "seat4": (-.36, .54, -.60)}, "plates": {"F": ((0, .47), (.52, .11), 0), "R": ((0, .885), (.52, .11), 0)},
        "collide": [*[("disc", dict(r=.302, half=.095, axis="x"), (s * .737, .302, z)) for z in (1.275, -1.275) for s in (1, -1)], ("box", dict(half=[.84, .22, .60]), (0, .55, 1.52)), ("box", dict(half=[.86, .37, 1.00]), (0, .62, -.05)), ("box", dict(half=[.83, .36, .58]), (0, .70, -1.64)), ("box", dict(half=[.60, .20, .85]), (0, 1.24, -.32))],
        "pieces": [*[(n, 17.0, n, None, None) for n in ("wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr")], *[(n, 27.0, f"{n}+{n}_glass", None, None) for n in ("door_fl", "door_fr", "door_rl", "door_rr")], ("trunk", 14.0, "trunk", None, None), ("bonnet", 16.0, "bonnet", None, None),
            ("windscreen", 13.0, "glass", None, dict(on="side", poly=[(0, .9), (2, .9), (2, 1.6), (0, 1.6)])), ("back_glass", 9.0, "glass", None, None), ("mirror_l", 1.0, "mirror_l", None, None), ("mirror_r", 1.0, "mirror_r", None, None),
            ("lamp_l", 3.0, "body+lamp_glass", ["body", "cover"], dict(on="front", poly=[(.34, .66), (.84, .66), (.84, .86), (.34, .75)], z=[1.2, 3])), ("lamp_r", 3.0, "body+lamp_glass", ["body", "cover"], dict(on="front", poly=[(-.34, .66), (-.84, .66), (-.84, .86), (-.34, .75)], z=[1.2, 3])),
            ("bumper_f", 9.0, "body", ["body"], dict(on="side", poly=[(1.72, .1), (1.60, .50), (1.72, .76), (2.4, .76), (2.4, .1)])), ("bumper_r", 9.0, "body", ["body"], dict(on="side", poly=[(-1.60, .1), (-1.72, .68), (-1.95, .69), (-2.5, .69), (-2.5, .1)])),
            ("wing_l", 6.0, "body", ["body"], dict(on="side", poly=[(.955, .2), (.96, .62), (1.02, 1.1), (2.4, 1.1), (2.4, .2)], x=[.3, 2])), ("wing_r", 6.0, "body", ["body"], dict(on="side", poly=[(.955, .2), (.96, .62), (1.02, 1.1), (2.4, 1.1), (2.4, .2)], x=[-2, -.3])),
            ("block", 840.0, "body+lamp_glass+interior+steering+fuel_flap", None, None)],
        "burn": {"engine": (0, .75, 1.46), "tank": (.30, .35, -1.05)}, "crumple": [1.05, -1.75], "hang": {"bumper_f": (.80, .55, 1.80), "bumper_r": (.80, .55, -1.90), "bonnet": (0, .985, 1.03), "trunk": (0, 1.075, -1.735), **{f"door_{a}{b}": (s * x, .62, z) for a, x, z in (("f", .822, .915), ("r", .822, -.224)) for b, s in (("l", 1), ("r", -1))}},
        "dent": .16, "fit": {"roof_rack": ((0, 1.50, -.35), (1.05, .10, 1.10)), "box": ((0, 1.56, -.35), (.80, .35, 1.20)), "phone": ((0, 1.00, .60), (.16, .09, .03)), "crash_bars": ((0, .50, 2.22), (1.30, .35, .12)), "tow": ((0, .38, -2.27), (.12, .12, .20)), "child_seat": ((-.36, .52, -.55), (.44, .60, .45)), "flag_l": ((.62, .90, 1.95), (.03, .35, .03)), "flag_r": ((-.62, .90, 1.95), (.03, .35, .03)), "roof_sign": ((0, 1.50, .02), (.55, .16, .18))},
        "decals": {"door_fl": ("x", (.35, .72), (.56, .22)), "door_fr": ("-x", (.35, .72), (.56, .22)), "door_rl": ("x", (-.60, .74), (.44, .22)), "door_rr": ("-x", (-.60, .74), (.44, .22)), "bonnet": ("y", (0, 1.45), (.60, .40)), "roof": ("y", (0, -.35), (.60, .60)), "trunk": ("-z", (0, 1.02), (.30, .05)), "back_glass": ("y", (0, -1.35), (.60, .20))}},
  })}

RECIPES = {"scooter": scooter, "car": car}
def parts(vid): kind, p = VEHICLES[vid]; return RECIPES[kind](p)
CAMS = {"car_front": ((4.6, 2.2, 6.6), (0, .66, .1)), "car_side": ((9, 1.1, 0), (0, .7, 0)), "car_rear": ((-4.6, 2.3, -6.6), (0, .66, -.1)), "front": ((2.6, 1.55, 3.6), (0, .56, 0)), "side": ((4.9, .75, 0), (0, .56, -.03)), "rear": ((-2.9, 1.5, -3.3), (0, .56, 0)), "ahead": ((0, .9, 4.8), (0, .6, 0)), "top": ((.01, 5.2, .02), (0, .5, 0))}

PUBLISHED = {"car_toyota_vios": {"length": 4.425, "width": 1.730, "height": 1.475, "wheelbase": 2.550}, "honda_vision": {"length": 1.871, "width": .686, "height": 1.101, "wheelbase": 1.255, "seat": .761}}
def measure(vid, P=None):
    """The recipe's own measures beside the published ones, metres (mirrors not counted, as the makers do)."""
    P = P or parts(vid); p = VEHICLES[vid][1]; B = p["build"]; V = {k: mesh(f, *B["box"], 2 * B["grid"])[0] for k, (f, *_r) in P.items() if k not in ("mirror", "cover")}; lo, hi = np.min([v.min(0) for v in V.values()], 0), np.max([v.max(0) for v in V.values()], 0)
    out = {"length": hi[2] - lo[2], "width": hi[0] - lo[0], "height": hi[1] - max(lo[1], 0), "wheelbase": p["front"][0] - p["rear"][0], "front": hi[2], "back": lo[2]}
    if "seat" in V: v = V["seat"]; out["seat"] = v[(v[:, 2] < 0) & (v[:, 2] > -.28) & (np.abs(v[:, 0]) < .03), 1].max()
    return out

def bends(P, side, at, size, n=7):
    """How far, in degrees, the surface turns under a sticker of `size` at `at`, seen from `side` ("x", "-x", "y", "z", "-z"); nan: it hangs over an edge. The build refuses 35."""
    ax, s = "xyz".index(side[-1]), -1 if side[0] == "-" else 1; i, j = ((2, 1), (0, 2), (0, 1))[ax]; g = (np.arange(n) / (n - 1) - .5); u, v = np.meshgrid(g, g); q = np.zeros((n * n, 3)); q[:, i] = at[0] + u.ravel() * size[0]; q[:, j] = at[1] + v.ravel() * size[1]; q[:, ax] = 3 * s
    d = lambda x: np.min([f(x) for f, *_r in P.values()], 0)
    for _ in range(160): q[:, ax] -= s * np.clip(d(q) * .7, -.05, .3)
    N = grad(d, q); N /= np.linalg.norm(N, axis=1)[:, None]; m = N.mean(0); m /= np.linalg.norm(m); return float("nan") if (np.abs(d(q)) > .004).any() else float(np.degrees(np.arccos(np.clip((N @ m).min(), -1, 1))))

if __name__ == "__main__":
    from PIL import Image
    vid, B = sys.argv[1], VEHICLES[sys.argv[1]][1]["build"]; P = {k: q for k, q in parts(vid).items() if k != "cover"}
    Image.fromarray(view(P, MAT, [CAMS[c] for c in sys.argv[3:] or (("car_front", "car_rear") if B["category"] == "car" else ("front", "rear"))], *B["box"], h=B["grid"] * (1.5 if B["category"] == "car" else 1))).save(sys.argv[2])
    for k, x in measure(vid, P).items(): w = PUBLISHED[vid].get(k); print(f"{k:10} {x:.4f}" + (f"  published {w:.3f}  {1000 * (x - w):+.1f} mm" if w else ""))
    for k, (side, at, size) in B["decals"].items(): print(f"sticker {k:10} bends {bends(P, side, at, size):.0f} degrees")
