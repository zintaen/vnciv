"""Is the model built anew at least as good as the one it replaces? What a machine can say of it, before anybody looks at the pictures.

    uv run --with pillow python -m pipeline.model_compare KEY NEW.glb tools/blender/recipes/NAME__r2/figures.json

KEY: the model in the game. NEW.glb: what the new recipe has built (its far copies NEW_lod1.glb, NEW_lod2.glb, of a vehicle that has parked copies those too, NEW_parked.glb.gz and
NEW_parked-close.glb.gz from tools/blender/parked.py, and pieces/ beside it), in a sandbox, after a main developer has read the recipe. A step of the standard that the old one meets the new one meets too; no part, moving joint or stop of the old one is gone unless figures.json says
why and where that is known from (`left_out`: {part: {"why": "...", "source": "..."}}); more than half as heavy again only with a reason (`heavier`).
It has every state its kind must have (pipeline/model_states.py), and none that the old one had is gone: a door that opened still opens. Every far and parked copy is held against its own full model: no hole, wrong picture or dent that the old
copy has not (pipeline/model_gaps.py)."""
import gzip
import json
import sys
from pathlib import Path

from . import model_gaps
from . import model_standard as ms
from . import model_states

MORE = 1.5  # times the triangles or bytes of the old one
PARKED = {"parked-close": "bản đỗ nhìn sát", "parked-0": "bản đỗ nhìn gần", "parked-1": "bản đỗ nhìn xa"}


def of(m):
    """What of a model must not get lost: {word: set}, triangles near, bytes"""
    X = [n.get("extras") or {} for n, _ in ms.tree(ms.head(m["file"]), m["node"])]
    return {k: {str(x[k]) for x in X if x.get(k)} for k in ("part", "joint", "anchor")}


def triangles(f):
    j = ms.head(f)
    return sum(j["accessors"][p["indices"] if "indices" in p else p["attributes"]["POSITION"]]["count"] // 3 for q in j.get("meshes", []) for p in q["primitives"])


def copies(old, f=None):
    """{which: (file, node)} of the far and parked copies: the game's, or those beside the new model f. ponytail: not of people, whose far copies share one skeleton in one file; add them when
    the first person is built anew"""
    g, k, C = ms.ROOT / ms.GAME, old["node"], {}
    if f:
        far = [p for i in (1, 2) if (p := f.with_name(f"{f.stem}_lod{i}.glb")).exists()]
        P = [f.with_name(f"{f.stem}_parked{x}.glb.gz") for x in ("-close", "")]
    else:
        far = [g / x["file"] for x in json.loads((g / "lod.json").read_text(encoding="utf-8"))["assets"].get(k, {}).get("lods", [])[1:]] if k and old["cls"] != "vehicle" else []
        P = [g / f"parked/{k}{x}.glb.gz" for x in ("-close", "")] if old["cls"] == "vehicle" else []
    for i, p in enumerate(far, 1):
        C[f"far-{i}"] = (p, k)
    for p in P:
        for n in [str(n.get("name")) for n in ms.head(p).get("nodes", []) if "mesh" in n] if p.exists() else []:
            C["parked-close" if "-close" in p.name else "parked" + n[-2:]] = (p, n)
    names = lambda p: [n.get("name") for n in ms.head(p).get("nodes", [])]  # noqa: E731
    return {w: (p, n if n in names(p) else None) for w, (p, n) in C.items() if p.exists() and (f or n in names(p))}


def faults(old, new):
    """[(ok, sentence)] about every copy the game has of the old one"""
    A, B, R = copies(old), copies(old, new["file"]), []
    far = sorted(w for w in B if w[:3] == "far")
    full = {}
    for w, (p, n) in A.items():
        word = PARKED.get(w) or f"bản nhìn xa {w[4:]}"
        v = w if w in B or w[:3] != "far" or not far else far[-1]  # (fewer far copies than the old one: its coarsest is seen instead)
        if v not in B:
            R.append((False, f"kém hơn: chưa dựng lại {word}, trong game vẫn thấy mẫu cũ"))
            continue
        full = full or {"old": model_gaps.triangles(old["file"], old["node"]), "new": model_gaps.triangles(new["file"], new["node"])}
        F = model_gaps.new_ones((full["old"], model_gaps.triangles(p, n)), (full["new"], model_gaps.triangles(*B[v])))
        bad = ", ".join(f"{model_gaps.KINDS[k]} {vn(round(x))} cm² (mẫu cũ chỗ khác {vn(round(y))})" for k, (x, y, no) in F.items() if no)
        R.append((not bad, f"kém hơn: {word} có {bad}" if bad else f"bằng mẫu cũ: {word} không có lỗ thủng, chỗ sai hình hay chỗ móp mới"))
    return R


def new_one(old, f, F):
    L = [f, *(p for i in (1, 2) if (p := f.with_name(f"{f.stem}_lod{i}.glb")).exists())]
    return {**old, "new": True, "file": f, "node": None, "levels": [triangles(p) for p in L] + [None] * sum(f.with_name(f"{f.stem}_parked{x}.glb.gz").exists() for x in ("-close", "")), "beside": f.parent, "made": F.get("made"),
            "rec": {k: v for k, v in old["rec"].items() if k not in ("made", "bytes", "tris")}}


def vn(n):
    return f"{n:,}".replace(",", ".")


def compare(old, new, F):
    """[(ok, sentence)], every sentence begins with "tốt hơn", "bằng mẫu cũ" or "kém hơn", and only the last is a no; old, new: models as model_standard.models() gives them; F: figures.json of the new one"""
    R = []
    say = lambda ok, t: R.append((bool(ok), t))  # noqa: E731
    A, B = (ms.steps(m)[:7] for m in (old, new))
    for a, b in zip(A, B):
        if b["ok"] is not None:
            word = ("bằng mẫu cũ" if a["ok"] else "tốt hơn") if b["ok"] else "kém hơn" if a["ok"] else "bằng mẫu cũ, cả hai còn thiếu"
            say(b["ok"] or not a["ok"], f"{word}: {b['n']} {ms.STEPS[b['n'] - 1]}" + (" đạt" if b["ok"] else f": {b['why']}" + (f" Mẫu cũ: {a['why']}" if a["why"] and a["why"] != b["why"] else "")))
    R += faults(old, new)
    left = F.get("left_out") or {}
    P, Q = of(old), of(new)
    A, B = ({s["id"]: s for s in model_states.states(m)} for m in (old, new))
    for i, s in B.items():
        if s["must"] and s["ok"] is False:
            say(False, f"kém hơn: chưa có chế độ phải có: {s['vi']} ({i})")
    P["state"], Q["state"] = {i for i, s in A.items() if s["ok"]}, {i for i, s in B.items() if s["ok"] or s["must"]}  # (one that must be there and is not has its line above)
    for k, word in (("state", "chế độ"), ("part", "bộ phận"), ("joint", "khớp"), ("anchor", "chỗ bám")):
        for w in sorted(P[k] - Q[k]):
            r = left.get(w) if isinstance(left.get(w), dict) else {}
            ok = str(r.get("why", "")).strip() and str(r.get("source", "")).strip()
            say(ok, ("bằng mẫu cũ" if ok else "kém hơn") + f": mất {word} {w}" + (f": {r['why']} ({r['source']})" if ok else ", chưa nói vì sao và theo nguồn nào"))
    size = lambda m: m is old and m["rec"].get("bytes") or len(b if (b := m["file"].read_bytes())[:2] == b"\x1f\x8b" else gzip.compress(b))  # noqa: E731  (packed, as the game holds them; a recipe writes .glb)
    for word, x, y in (("tam giác", (old["levels"] or [0])[0], new["levels"][0]), ("byte", size(old), size(new))):
        if x:
            why = str(F.get("heavier", "")).strip()
            say(y <= MORE * x or why, ("bằng mẫu cũ" if y <= MORE * x or why else "kém hơn") + f": {vn(y)} {word}, mẫu cũ {vn(x)}" + (f": {why}" if why and y > MORE * x else ""))
    say(str(F.get("better", "")).strip(), f"tốt hơn, theo người làm: {F['better']}" if str(F.get("better", "")).strip() else "kém hơn: người làm chưa nói tốt hơn ở đâu")
    return R


def fresh(f, F):
    """A thing the game does not have yet, as model_standard.models() would give it: F figures.json, beside it a vehicle's line of the manifest (row.json)"""
    row = f.with_name("row.json")
    k = model_states.by_id(F.get("kind"))
    return new_one(dict(cls=model_states.cls_of(k), kind=k["id"], name=str(F.get("vi") or f.stem), node=None, rec={"category": "", **(json.loads(row.read_text(encoding="utf-8")) if row.exists() else {})}, levels=[]), f, F)


def alone(new):
    """[(ok, sentence)] of a new thing, beside which there is no old one: the standard's steps, and no heavier than anything of its kind"""
    R = [(s["ok"], f"{s['n']} {ms.STEPS[s['n'] - 1]}: {s['why']}") for s in ms.steps(new)[:7] if s["ok"] is not None]
    same = [m for m in ms.models().values() if m["cls"] == new["cls"]]
    most, n = max((m["levels"][0] or 0 for m in same if m["levels"]), default=0), new["levels"][0]
    away = sum(bool(m["file"]) and not m["file"].exists() for m in same)  # (a fresh clone has few of the game's models: the heaviest may not be among them)
    if W := model_states.without(new):
        T = model_states.table()["states"]
        R.append((True, "Người làm khai vật thật không có: " + ", ".join(sorted(T[w]["vi"].lower() if w in T else str(w) for w in W)) + ". Hãy nhìn xem có đúng không."))
    if n > most and away:
        return R + [(True, f"{vn(n)} tam giác. Chưa so được với mẫu nặng nhất cùng loại: {vn(away)} mẫu của game chưa có trên máy này. Người duyệt sẽ so.")]
    return R + [(n <= most, f"{vn(n)} tam giác, mẫu nặng nhất cùng loại trong game {vn(most)}")]


def main(a):
    if len(a) != 3:
        print(__doc__)
        return 2
    old = ms.models().get(a[0])
    if not old or not old["file"] or not old["file"].exists():
        print(f"{a[0]}: not a model whose file is on this computer (python3 tools/store.py pull --web)")
        return 2
    F = json.loads(Path(a[2]).read_text(encoding="utf-8"))
    R = compare(old, new_one(old, Path(a[1]), F), F)
    print("\n".join(f"  {'  ' if ok else 'NO'} {t}" for ok, t in R))
    return 0 if all(ok for ok, _ in R) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
