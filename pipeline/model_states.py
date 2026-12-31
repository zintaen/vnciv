"""Which states of web/data/game/model-states.json a model has: read from its file, nobody ticks one.

    uv run python -m pipeline.model_states                    how many models of each kind have each state
    uv run python -m pipeline.model_states animal.land.dog_yellow    one model: what it has, what is wanted
    uv run python -m pipeline.model_states --kind dog         what a new one of this kind needs
    uv run python -m pipeline.model_states --md               the whole table in plain Vietnamese
    uv run python -m pipeline.model_states --before           write the list of what older models lack anew: it only gets shorter
    ... --before horn lamps                                   and takes these in, when the table begins to ask for them
    ... --root FOLDER                                         a checkout that holds the model files

The rule (the owner, 29 December 2026): a new model, and one that is built anew, has every state its kind must have, or says in `without` which the real thing
has not. What the models of that day lacked stands in data/model-states-before.json and is filled in step by step; the page shows it grey. A missing state counts
in the step of docs/MODEL_STANDARD.md it belongs to (STEP).

HAS, the words of `has`: clip:NAME (in the file, or in the shared motions of its skeleton), joint:NAME, part:NAME, anchor:NAME, burn:NAME, fit:NAME (extras
of a node), attr:NAME (a vertex attribute), collide, pieces, rim, skin, levels (two simpler copies, or tiny)."""
from __future__ import annotations

import functools
import json
import re
import sys
from pathlib import Path

from . import model_standard as ms
from .say import say

TABLE = ms.ROOT / "web/data/game/model-states.json"
CODE = "web/js/ext/game"
BEFORE = "data/model-states-before.json"
STEP = {"clip": 2, "joint": 2, "anchor": 2, "swap": 2, "light": 5, "material": 5, "pieces": 6, "copy": 7}  # by `how`; what the game does itself is no model's fault


@functools.lru_cache(maxsize=2)
def table(path: Path = TABLE) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def kind(m: dict) -> dict | None:
    """The kind of a model by its address; a vehicle's own category stands behind it (veh=x@moto). A file in no list says it (m['kind'])."""
    key, K = m.get("key") or "", table()["kinds"]
    if m.get("kind"):
        return next(k for k in K if k["id"] == m["kind"])
    a = f"{key}@{m['rec'].get('category')}" if key.startswith("veh=") else key
    return next((k for k in K if re.search(k["match"], a)), None)


@functools.lru_cache(maxsize=8)
def shared(plan: str, root: Path, moves: str | None = None) -> tuple[frozenset, frozenset]:
    """(the clips every model on this skeleton plays without holding them itself, the bones it needs for that). moves: another build of this skeleton with a motion file of its own"""
    f = f"animals/{moves}.glb.gz" if moves else table()["plans"].get(plan, {}).get("file")
    if not f or not (root / ms.GAME / f).exists():
        return frozenset(), frozenset()
    j = ms.head(root / ms.GAME / f) if ".glb" in f else json.loads((root / ms.GAME / f).read_text(encoding="utf-8"))
    if "clips" in j:
        return frozenset(j["clips"]), frozenset(j["bones"])
    return frozenset(a["name"] for a in j["animations"]), frozenset(j["nodes"][c["target"]["node"]]["name"] for a in j["animations"] for c in a["channels"])


def words(m: dict, plan: str | None = None, root: Path = ms.ROOT) -> set[str]:
    """What a model's file shows, in the words of `has`."""
    j = ms.head(m["file"])
    N = [n for n, _ in ms.tree(j, m["node"])]
    X = [n.get("extras") or {} for n in N]
    top, skin = X[0] if X else {}, any("skin" in n for n in N)
    # (a pivot says its class, and by its name which one: joint special, node …bonnet)
    out = {f"{k}:{x[k]}" for k in ("joint", "part", "anchor", "burn", "fit") for x in X if x.get(k)}
    out |= {f"joint:{w}" for n, x in zip(N, X) if x.get("joint") for w in ("bonnet", "seat_lid", "beacon", "shutter", "awning") if str(n.get("name", "")).endswith(w)}
    out |= {f"attr:{a}" for n in N if "mesh" in n for p in j["meshes"][n["mesh"]]["primitives"] for a in p["attributes"]}
    # (animations of a file belong to all of it: a pack of many models names none)
    out |= {f"clip:{a.get('name')}" for a in j.get("animations", [])} if skin else set()
    if skin:
        clips, bones = shared(plan, root, top.get("moves")) if plan else ((), frozenset())
        out |= {"skin"} | ({f"clip:{c}" for c in clips} if bones <= {n.get("name") for n in N} else set())
    out |= {k for k in ("collide", "rim") if any(x.get(k) for x in X)} | ({"pieces"} if top.get("pieces") else set())
    L = m["levels"]
    return out | ({"levels"} if len(L) >= 3 or not L or (L[0] or 0) <= ms.TINY else set())


def without(m: dict) -> set[str]:
    T = ms.tree(ms.head(m["file"]), m["node"])
    return set((T[0][0].get("extras") or {}).get("without") or ()) if T else set()


def of(v, k: dict, cls: str = ""):
    """A value of `has` or `game` for this kind: the same for all, or by kind, then by class."""
    return next((v[w] for w in (k["id"], cls) if w in v), None) if isinstance(v, dict) else v


def name(s: dict, k: dict) -> str:
    """The word for a state of this kind: a dog barks, a hen crows"""
    return s.get("as", {}).get(k["id"], s["vi"])


def use(state: dict, k: dict, cls: str = "") -> str | None:
    """Where the game uses a state for this kind, or None."""
    return of(state["game"], k, cls)


def states(m: dict, root: Path = ms.ROOT) -> list[dict]:
    """[{id, vi, g, must, ok: in the file, or None where the file owes nothing, game}] in the table's order, for HQ's buttons."""
    T = table()
    k = kind(m)
    if not k or not m["file"] or not m["file"].exists():
        return []
    W, no, out = words(m, k.get("plan"), root), without(m), []
    for i in k["must"] + k["good"]:
        s = T["states"][i]
        if i not in no:
            out.append(dict(id=i, vi=name(s, k), g=s["g"], how=s["how"], must=i in k["must"], ok=None if (H := of(s["has"], k, m["cls"])) is None else any(w in W for w in H), game=bool(use(s, k, m["cls"]))))
    return out


@functools.lru_cache(maxsize=4)
def before(root: Path) -> dict[str, frozenset]:
    f = root / BEFORE
    return {k: frozenset(w.split()) for w, L in json.loads(f.read_text(encoding="utf-8")).items() if w != "read me" for k in L} if f.exists() else {}


def gaps(m: dict, root: Path = ms.ROOT) -> dict[int, list[str]]:
    """{step of the standard: [names of states the model must have and has not]}, without what an older model lacked from the start."""
    old, out = frozenset() if m.get("new") or not m.get("key") else before(root).get(m["key"], frozenset()), {}
    for s in states(m, root):
        if s["must"] and s["ok"] is False and s["id"] not in old and s["id"] != "far":  # (step 7 counts the far copies itself)
            out.setdefault(STEP[s["how"]], []).append(s["vi"].lower())
    return out | ({2: out.get(2, []) + L} if (L := strange(m, root)) else {})


def strange(m: dict, root: Path = ms.ROOT) -> list[str]:
    """What a model does that its kind never does: a cow with a dog's motions sits. (An older one has no motions at all.)"""
    k = kind(m)
    if not k or not k.get("never") or not m["file"] or not m["file"].exists():
        return []
    W, T = words(m, k.get("plan"), root), table()["states"]
    return [f"{T[i]['vi'].lower()} (loài này {why})" for i, why in k["never"].items() if W & set(of(T[i]["has"], k, m["cls"]) or ())]


def by_id(i: str) -> dict:
    k = next((k for k in table()["kinds"] if k["id"] == i), None)
    if not k:
        raise SystemExit(say("--kind: một trong các chữ ở cột đầu\n", "--kind: one of\n") + kinds())
    return k


def kinds(cls: str | None = None) -> str:
    """The kinds one can make a model of, a line each; of one class: their ids."""
    K = [k for k in table()["kinds"] if k["match"] != "^$" and cls in (None, cls_of(k))]
    return ", ".join(k["id"] for k in K) if cls else "\n".join(f"  {k['id']:14}{k['vi']}" for k in K)


def wanted(k: dict) -> str:
    """What a model of this kind needs, a line a state."""
    T, out = table(), []
    for i in k["must"] + k["good"]:
        s = T["states"][i]
        H = of(s["has"], k, cls_of(k))
        out.append(say(f"  {'phải có' if i in k['must'] else 'nên có '}  {name(s, k)} ({i}): " + (f"{T['hows'][s['how']]}. Trong tệp của bạn: {' hoặc '.join(H)}" if H else "game tự làm, bạn không phải làm gì"),
                       f"  {'must' if i in k['must'] else 'good'}  {i}: " + (f"in your file: {' or '.join(H)}" if H else "the game does it, your file needs nothing")))
    if any("Trong tệp" in w or "in your file" in w for w in out):
        out.append(say("  (Chữ như anchor:seat là tên đặt cho một chỗ trong tệp mẫu, để game tìm ra. Cách đặt: docs/MODEL_STANDARD.md. Vật thật không có chế độ nào thì ghi tên chế độ đó vào `without` trong tệp.)", "  (Words like anchor:seat are names given to places in the file, so that the game finds them: docs/MODEL_STANDARD.md. What the real thing does not have goes into `without` in the file.)"))
    out += [say(f"  không có {T['states'][i]['vi']} ({i}): {why}", f"  never {i}: {why}") for i, why in k.get("never", {}).items()]
    return "\n".join(out)


def where(ref: str, root: Path = ms.ROOT) -> str:
    """'file|text' → 'file:line'; stops when the code no longer says it."""
    f, _, text = ref.partition("|")
    L = (root / CODE / f).read_text(encoding="utf-8").splitlines()
    n = next((i for i, q in enumerate(L, 1) if text in q), None)
    if n is None:
        raise ValueError(f"model-states.json: {f} no longer has: {text}")
    return f"{f}:{n}"


def count(root: Path) -> dict[str, dict]:
    """{kind: {n: models, had: {state: how many show it}}}"""
    out = {k["id"]: {"n": 0, "had": {}} for k in table()["kinds"]}
    for m in ms.models(root).values():
        k = kind(m)
        L = states(m, root)
        if not L:
            continue
        o = out[k["id"]]
        o["n"] += 1
        for s in L:
            o["had"][s["id"]] = o["had"].get(s["id"], 0) + bool(s["ok"])
    return out


CLASS = {"person": "person", "wear": "wear", "dog": "animal", "cat": "animal", "tree": "plant", "crop": "plant", "house": "house", "sacred": "house", "works": "house", "road": "road", "water": "water", "effect": "effect"}


def cls_of(k: dict) -> str:
    return CLASS.get(k["id"]) or ("animal" if k["match"].startswith("^animal") else "thing" if k["match"].startswith("^prop") else "vehicle")


def md(root: Path) -> str:
    T, C, out = table(), count(root), []
    for k in T["kinds"]:
        n = C[k["id"]]["n"]
        out += ["", f"### {k['vi']}" + (f" ({n} mẫu)" if n else " (không phải mẫu, trò chơi tự vẽ)"), "", "| Chế độ | Cần tới đâu | Làm bằng | Dùng để | Trò chơi dùng được chưa | Có trong tệp |", "|---|---|---|---|---|---|"]
        for i in k["must"] + k["good"]:
            s = T["states"][i]
            g, why = use(s, k, cls_of(k)), of(s["use"], k, cls_of(k)) or ""
            had = "không cần ghi" if of(s["has"], k, cls_of(k)) is None else f"{C[k['id']]['had'].get(i, 0)} trên {n}" if n else ""
            out.append(f"| {name(s, k)} (`{i}`) | {'phải có' if i in k['must'] else 'nên có'} | {T['hows'][s['how']]} | {why} | {('một phần, ' if 'hiện ' in why else 'rồi, ') + where(g) if g else 'chưa'} | {had} |")
        if k.get("never"):
            out += ["", "Không bao giờ: " + "; ".join(f"{T['states'][i]['vi'].lower()} ({why})" for i, why in k["never"].items()) + "."]
    return "\n".join(out)


def main(a: list[str]) -> None:
    root = Path(a.pop(a.index("--root") + 1)) if "--root" in a else ms.ROOT
    a = [x for x in a if x != "--root"]
    T = table()
    if a == ["--md"]:
        print(md(root))
    elif a[:1] == ["--kind"]:
        print(wanted(by_id(a[1] if a[1:] else "")))
    elif a[:1] == ["--before"]:
        new = set(a[1:])
        if new - set(T["states"]):
            raise SystemExit("--before: no such state")
        had, g = before(ms.ROOT), {}
        for key, m in ms.models(root).items():
            w = {s["id"] for s in states(m, root) if s["must"] and s["ok"] is False} if m["file"] and m["file"].exists() else had.get(key, set())
            if w := w & (had.get(key, frozenset()) | new) if had else w:
                g.setdefault(" ".join(sorted(w)), []).append(key)
        (ms.ROOT / BEFORE).write_text(json.dumps({"read me": "What the models of 29 December 2026 lack of the states their kind must have (web/data/game/model-states.json): {states: [models]}. Only pipeline.model_states --before writes here, and it only takes away (or takes in a state the table begins to ask for).",
                                                  **dict(sorted(g.items()))}, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
        print(sum(map(len, g.values())), "models lack something")
    elif a:
        m = ms.models(root).get(a[0])
        L = states(m, root) if m else []
        if not L:
            raise SystemExit(say(f"{a[0]}: không có mẫu này, hoặc tệp của nó chưa có trên máy (python3 tools/store.py pull --web)", f"{a[0]}: no such model, or its file is not on this computer (python3 tools/store.py pull --web)"))
        for s in L:
            print(f"{'ok' if s['ok'] else '--' if s['ok'] is None else 'NO'}  " + say(f"{'phải có' if s['must'] else 'nên có '}  {s['vi']} ({s['id']})" + ("" if s["game"] else "  (game chưa dùng tới)"), f"{'must' if s['must'] else 'good'}  {s['id']}" + ("" if s["game"] else "  (the game does not use it yet)")))
    else:
        for i, o in count(root).items():
            k = next(k for k in T["kinds"] if k["id"] == i)
            if o["n"]:
                print(f"{i:14}{o['n']:4}  " + ", ".join(f"{s} {o['had'][s]}" for s in k["must"] + k["good"] if s in o["had"] and of(T["states"][s]["has"], k, cls_of(k)) is not None))


if __name__ == "__main__":
    main(sys.argv[1:])
