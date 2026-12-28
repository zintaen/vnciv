"""The one skeleton of everybody in the game, and how MakeHuman's 163 weights fall on it.

Every bone's own axes are the world's when the figure stands with its arms hanging and its legs straight, whatever pose the
mesh was made in; so a clip is nothing but turns, and fits every body. `~` bones are never in a clip: the solver sets them
(web/js/ext/game/people/rig.js): the *_twist take the roll out of a limb's upper part or bring in the hand's, the joint bones
stand half-way between two limbs, so that shoulder, elbow, hip and knee keep their volume when they bend."""
import numpy as np

FINGERS = ["thumb", "index", "middle", "ring", "pinky"]
PARENT = {"root": None, "hips": "root", "spine": "hips", "spine1": "spine", "spine2": "spine1", "spine3": "spine2", "neck": "spine3", "head": "neck", "jaw": "head"}
HEADS = {"hips": ["upperleg01.L", "upperleg01.R"], "spine": "spine04", "spine1": "spine03", "spine2": "spine02", "spine3": "spine01", "neck": "neck01", "head": "head", "jaw": "jaw"}
for s in "LR":
    PARENT.update({f"clavicle_{s}": "spine3", f"upperarm_{s}": f"clavicle_{s}", f"forearm_{s}": f"upperarm_{s}", f"hand_{s}": f"forearm_{s}",
                   f"thigh_{s}": "hips", f"shin_{s}": f"thigh_{s}", f"foot_{s}": f"shin_{s}", f"toes_{s}": f"foot_{s}"})
    HEADS.update({f"clavicle_{s}": f"clavicle.{s}", f"upperarm_{s}": f"upperarm01.{s}", f"forearm_{s}": f"lowerarm01.{s}", f"hand_{s}": f"wrist.{s}",
                  f"thigh_{s}": f"upperleg01.{s}", f"shin_{s}": f"lowerleg01.{s}", f"foot_{s}": f"foot.{s}", f"toes_{s}": [f"toe{k}-1.{s}" for k in (1, 2, 3, 4)]})
    for i, f in enumerate(FINGERS):
        for k in (1, 2, 3):
            PARENT[f"{f}_{k}_{s}"] = f"{f}_{k - 1}_{s}" if k > 1 else f"hand_{s}"; HEADS[f"{f}_{k}_{s}"] = f"finger{i + 1}-{k}.{s}"
    PARENT.update({f"shoulder_{s}": f"clavicle_{s}", f"upperarm_twist_{s}": f"clavicle_{s}", f"upperarm_mid_{s}": f"clavicle_{s}", f"elbow_{s}": f"upperarm_{s}", f"forearm_twist_{s}": f"forearm_{s}",
                   f"hip_{s}": "hips", f"thigh_twist_{s}": "hips", f"knee_{s}": f"thigh_{s}"})
BONES = list(PARENT)
AT = {**{f"{a}_{s}": f"{b}_{s}" for s in "LR" for a, b in (("shoulder", "upperarm"), ("upperarm_twist", "upperarm"), ("upperarm_mid", "upperarm"), ("elbow", "forearm"), ("forearm_twist", "forearm"), ("hip", "thigh"), ("thigh_twist", "thigh"), ("knee", "shin"))}}  # a solver's bone stands at this joint
BI = {b: i for i, b in enumerate(BONES)}


def of(b):
    """MakeHuman's bone → ours, before the joints' share is taken out."""
    s = b[-1] if b[-2:] in (".L", ".R") else None; n = b[:-2] if s else b
    if n in ("root", "spine05", "pelvis") or n.startswith("genital"): return "hips"
    if n in ("spine04", "spine03", "spine02", "spine01"): return {"4": "spine", "3": "spine1", "2": "spine2", "1": "spine3"}[n[-1]]
    if n == "breast": return "spine2"
    if n in ("clavicle", "shoulder01"): return f"clavicle_{s}"
    for a, c in (("upperarm01", "upperarm_twist"), ("upperarm02", "upperarm"), ("lowerarm01", "forearm"), ("lowerarm02", "forearm_twist"), ("wrist", "hand"), ("metacarpal", "hand"), ("upperleg01", "thigh_twist"), ("upperleg02", "thigh"), ("lowerleg", "shin"), ("foot", "foot"), ("toe", "toes")):
        if n.startswith(a): return f"{c}_{s}"
    if n.startswith("finger"): return f"{FINGERS[int(n[6]) - 1]}_{n[8]}_{s}"
    if n.startswith("neck"): return "neck"
    return "jaw" if n == "jaw" or n.startswith("tongue") else "head"


def weights(B, ids):
    W = np.zeros((len(B.V), len(BONES)))
    for b, l in B.mh_weights.items():
        j = BI[of(b)]
        for i, w in l: W[i, j] += w
    W = W[ids]; W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    for s in "LR":  # what two limbs share goes to the bone half-way between them
        for up, lo, mid in ((["clavicle", "spine3", "spine2"], ["upperarm_twist"], "shoulder"), (["upperarm", "upperarm_twist"], ["forearm"], "elbow"), (["hips", "spine"], ["thigh_twist"], "hip"), (["thigh", "thigh_twist"], ["shin"], "knee")):
            side = lambda n: BI.get(f"{n}_{s}", BI.get(n))  # noqa: E731
            a, b = W[:, [side(n) for n in up]], W[:, [side(n) for n in lo]]; A, C = a.sum(1), b.sum(1); t = C / np.maximum(A + C, 1e-9); k = (A > 0) & (C > 0); h = (1 - np.abs(2 * t - 1)) * (A + C) * k
            for n in up: W[:, side(n)] *= np.where(k, np.maximum(1 - 2 * t, 0) / np.maximum(1 - t, 1e-9), 1)
            for n in lo: W[:, side(n)] *= np.where(k, np.maximum(2 * t - 1, 0) / np.maximum(t, 1e-9), 1)
            W[:, BI[f"{mid}_{s}"]] += h
        # the roll of an upper arm is spread evenly over its length: three bones, the first with none of it, the next with half, the last with all
        Sh, El = B.bone_head(B.V, HEADS[f"upperarm_{s}"]), B.bone_head(B.V, HEADS[f"forearm_{s}"]); t = np.clip((((B.V[ids] - Sh) @ (El - Sh)) / ((El - Sh) @ (El - Sh)) + 0.06) / 0.96, 0, 1) * 2; three = [BI[f"{n}_{s}"] for n in ("upperarm_twist", "upperarm_mid", "upperarm")]; all_ = W[:, three].sum(1)
        for i, k in enumerate(three): W[:, k] = all_ * np.maximum(0, 1 - np.abs(t - i))
    g = lambda *n: W[:, [i for b, i in BI.items() if b.split("_")[0] in n]].sum(1)  # noqa: E731
    left = B.V[ids][:, 0] >= 0; arm, leg = g("upperarm", "elbow", "forearm", "hand", *FINGERS), g("thigh", "knee", "shin", "foot", "toes")
    part = np.where(arm > 0.5, np.where(left, 1, -1), np.where(leg > 0.6, np.where(left, 2, -2), 0)); return W, part
