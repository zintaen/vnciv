"""Wide trousers below the seat: the sewn cloth piled up over the feet (falling too short a time, too soft), so from the thigh down each leg hangs as its pattern says: a tube of the pattern's own width at every height round the leg, with a pressed crease (slacks) or soft standing folds (silk). legs.py slacks|silk FILE.npz; then sew.py NAME FILE.npz --bind"""
import sys, numpy as np, json
name, f = sys.argv[1:3]; d = dict(np.load(f, allow_pickle=True)); X, R, pc, names = d["X"].astype(float).copy(), d["R"], d["pc"], [str(n) for n in d["names"]]
B = np.array(json.load(open("g/pose.json"))["X"]).reshape(-1, 3); ss = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
def axis(s): # the leg's middle by height, as she stands
    y = np.arange(.06, .78, .02); o = []
    for h in y: q = B[(np.abs(B[:, 1] - h) < .012) & (B[:, 0] * s > .004) & (np.abs(B[:, 0]) < .20) & (B[:, 2] > -.13)]; q = q if h > .12 else q[q[:, 2] < .05]; o.append([(q[:, 0].min() + q[:, 0].max()) / 2, (q[:, 2].min() + q[:, 2].max()) / 2])
    o = np.array(o); o[y < .13] = o[(y >= .13)][0]
    for _ in range(6): o[1:-1] = o[1:-1] * .5 + (o[:-2] + o[2:]) * .25
    k = (.5 if name == 'silk' else .25) * ss((.66 - y) / .1)[:, None]; return y, o * (1 - k) + k * np.stack([np.interp(y, [.12, .66], [o[3, q], o[np.argmin(abs(y - .66)), q]]) for q in (0, 1)], 1) # (cloth falls straighter than the leg)
# each piece's width at every height
v = np.arange(.03, .80, .01); lo, hi = {}, {}
for k, n in enumerate(names):
    q = R[pc == k]; a = [(q[np.abs(q[:, 1] - h) < .009][:, 0]) for h in v]; lo[k] = np.array([x.min() if len(x) else np.nan for x in a]); hi[k] = np.array([x.max() if len(x) else np.nan for x in a])
    for t in (lo[k], hi[k]): g = np.isnan(t); t[g] = np.interp(v[g], v[~g], t[~g])
for s, side in ((1, "L"), (-1, "R")):
    kf, kb = names.index("front" + side), names.index("back" + side); y0, ax = axis(s); round_ = (hi[kf] - lo[kf]) + (hi[kb] - lo[kb]); r0 = round_ / 2 / np.pi
    for k, z in ((kf, 1), (kb, -1)):
        i = np.where(pc == k)[0]; h = R[i, 1]; u = np.clip((R[i, 0] - np.interp(h, v, lo[k])) / (np.interp(h, v, hi[k]) - np.interp(h, v, lo[k])), 0, 1); t = (u - .5) * np.pi; down = ss((.62 - h) / .45); r = np.interp(h, v, r0); a = np.where(z > 0, t, np.pi - t)
        if name == "slacks": r = r + .012 * ss((.15 - h) / .08); m = 1 + .10 * down * np.exp(-(np.angle(np.exp(2j * a)) / 2 / .30) ** 2) - .035 * down # (the crease in the middle of the front and the back)
        else: w = .10 * down; m = (1 + w * np.cos(6 * a + 1.1 * s + 2.2 * h) + .5 * w * np.cos(3 * a - 1.7 + 3 * h)) / (1 + 7 * w * w) # (folds as long as the cloth is wide)
        c = np.stack([np.interp(h, y0, ax[:, q]) for q in (0, 1)], 1); W = np.c_[c[:, 0] + s * np.sin(a) * r * m, h + (.007 * ss((.16 - h) / .10) if name == "slacks" else 0) + (.022 if name == "slacks" else .012) * down * np.maximum(np.cos(a), 0) * ss((.16 - h) / .10), c[:, 1] + np.cos(a) * r * m]
        q = ss((.70 - h) / .20)[:, None]; X[i] = X[i] * (1 - q) + W * q
E = np.r_[d["F"][:, :2], d["F"][:, 1:]]; g = np.bincount(np.r_[E[:, 0], E[:, 1]], minlength=len(X))[:, None]; q = (ss((.86 - R[:, 1]) / .10) * ss((R[:, 1] - .40) / .1))[:, None]
for _ in range(10): Z = np.zeros_like(X); np.add.at(Z, E[:, 0], X[E[:, 1]]); np.add.at(Z, E[:, 1], X[E[:, 0]]); X = X * (1 - .5 * q) + Z / g * .5 * q # (the change is evened)
d["X"] = X; np.savez(f, **d); w = np.linalg.norm(X[d["sew"][:, 0]] - X[d["sew"][:, 1]], axis=1); print(name, "seams open mm", (w.max() * 1000).round(1), "lowest", X[:, 1].min().round(3)); assert X[:, 1].min() > .03
