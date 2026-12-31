"""The bodies made narrower than life (their mirrors were taken into the width) brought to the maker's width without mirrors.

    uv run --with pillow python tools/blender/vehicles/widen.py [id ...]   -> the models, manifest.json and edits.json, then fit.py
    uv run python tools/blender/vehicles/widen.py --check                  -> which are still off, and by what share

widths.json holds for each {"w": width without mirrors, "track": [front, rear] or null, "src": page, "h": height where that is wrong too}, metres.
Only the node matrices and the normals change: every sideways place of the body, its doors, seats and plates grows by
the same share, the wheels stay round and go to the maker's track. No track found: 0.859 of the width, the middle of the
138 cars that give both (0.81 to 0.89); a bus or a truck keeps its wheels' distance to the side. A tyre that would then
stand out of the wing over it is made narrower, by a fifth at most (the bodies came with 20 to 25 cm on every car, a small
one has 16 to 18), then set further in. A second run changes nothing."""
from __future__ import annotations

import gzip
import json
import re
import struct
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parents[2])]
from pipeline.edits import dumps  # noqa: E402
from vehicles.fit import _acc, _local  # noqa: E402

DIR = HERE.parents[2] / "web/assets/game/vehicles"
SIZES = json.loads((HERE / "widths.json").read_text())
RATIO = 0.859


def read(path):
    b = gzip.decompress(path.read_bytes())
    n = struct.unpack("<I", b[12:16])[0]
    return json.loads(b[20 : 20 + n]), bytearray(b[28 + n :])


def write(path, j, B):
    J = json.dumps(j, separators=(",", ":"), ensure_ascii=False).encode()
    J += b" " * (-len(J) % 4)
    raw = struct.pack("<III", 0x46546C67, 2, 28 + len(J) + len(B)) + struct.pack("<II", len(J), 0x4E4F534A) + J + struct.pack("<II", len(B), 0x004E4942) + bytes(B)
    path.write_bytes(gzip.compress(raw, 9, mtime=0))
    return len(raw)


def places(j, B):
    """{node name: (n, 3) places in the vehicle, metres}"""
    N, P = j["nodes"], {}

    def walk(i, M):
        M = M @ _local(N[i])
        if "mesh" in N[i]:
            P[N[i]["name"]] = np.concatenate([_acc(j, B, p["attributes"]["POSITION"]) for p in j["meshes"][N[i]["mesh"]]["primitives"]]) @ M[:3, :3].T + M[:3, 3]
        for c in N[i].get("children", []):
            walk(c, M)

    for i in j["scenes"][0]["nodes"]:
        walk(i, np.eye(4))
    return P


def body(P):
    """(width without mirrors: the doors and wings between the sills and the mirrors, height)"""
    q = np.concatenate([v for k, v in P.items() if "_wheel" not in k])
    hi = max(v[:, 1].max() for v in P.values())
    y = q[:, 1] / hi
    return float(np.percentile(np.abs(q[(y > 0.18) & (y < 0.55), 0]), 99.8) * 2), float(hi)


def stretch(j, B, k, h, wheels):
    """Every node of the vehicle in place: x by k and y by h, the steering wheel whole, the wheels at their place and width (wheels: {"f" | "r": (x of the node, share of its width)})."""
    N, D = j["nodes"], np.diag([k, h, 1.0])

    def bend(m, A):  # the normals of a mesh whose places go through A
        for p in j["meshes"][m]["primitives"]:
            a = j["accessors"][p["attributes"]["NORMAL"]]
            v = j["bufferViews"][a["bufferView"]]
            n = _acc(j, B, p["attributes"]["NORMAL"]) @ np.linalg.inv(A)
            n /= np.maximum(1e-9, np.linalg.norm(n, axis=1, keepdims=True))
            assert a["componentType"] == 5120, "normals of another kind"
            at = np.ndarray((a["count"], 3), np.int8, B, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride", 3), 1))
            at[:] = np.round(n * 127).astype(np.int8)

    def walk(i, R):  # R: the turn of the nodes above
        n = N[i]
        t, A = np.array(n.get("translation", [0, 0, 0]), float), R.T @ D @ R
        if m := re.search(r"_wheel_([fr])[lr]$", n["name"]):
            x, q = wheels[m[1]]
            n["translation"] = [float(np.sign(t[0]) * x), float(t[1]), float(t[2])]
            for c in (N[c] for c in n["children"] if q < 1):
                c["translation"][0] *= q
                c["scale"][0] *= q
                bend(c["mesh"], np.diag([q, 1, 1]))
            return
        if "translation" in n:
            n["translation"] = [float(x) for x in A @ t]
        if n["name"].endswith("_steering"):
            return
        if "mesh" in n:
            assert "rotation" not in n, n["name"]
            s = np.array(n.get("scale", [1, 1, 1]), float)
            if np.abs(A - np.diag(np.diag(A))).max() < 1e-6:
                n["scale"] = [float(x) for x in np.diag(A) * s]
            else:  # (under a door hung aslant: the places themselves, in 16 bits again)
                (p,) = j["meshes"][n["mesh"]]["primitives"]
                a = j["accessors"][p["attributes"]["POSITION"]]
                v = j["bufferViews"][a["bufferView"]]
                q = (_acc(j, B, p["attributes"]["POSITION"]) * s) @ A.T
                mid, half = (q.min(0) + q.max(0)) / 2, float(np.abs(q - (q.min(0) + q.max(0)) / 2).max()) / 32767
                at = np.ndarray((a["count"], 3), "<i2", B, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v["byteStride"], 2))
                at[:] = np.round((q - mid) / half).astype(np.int16)
                a["min"], a["max"] = at.min(0).tolist(), at.max(0).tolist()
                n["scale"], n["translation"] = [half] * 3, [float(x) for x in np.array(n["translation"]) + mid]
            bend(n["mesh"], A)
        for c in n.get("children", []):
            walk(c, R @ _local({"rotation": n.get("rotation", [0, 0, 0, 1])})[:3, :3])

    for r in j["scenes"][0]["nodes"]:
        for c in N[r]["children"]:
            walk(c, np.eye(3))


def one(a):
    """-> (id, share x, the manifest's new values) or None where the body is right already"""
    i, spec, check = a
    want = SIZES[i]
    path = DIR / spec["file"]
    j, B = read(path)
    P = places(j, B)
    w, hi = body(P)
    k, h = want["w"] / w, want.get("h", hi) / hi
    if abs(k - 1) < 0.004 and abs(h - 1) < 0.004:
        return None
    if check:
        return i, k, None
    frame, wheels = np.concatenate([v for q, v in P.items() if not re.search("_wheel|_interior|_steering", q)]), {}
    for n, e in enumerate("fr"):
        node = next(x for x in spec["wheels"] if x["node"] == f"wheel_{e}l")["pos"]
        v = next(v for q, v in P.items() if f"_wheel_{e}l" in q)
        lo, hi_, r = v.min(0), v.max(0), v[:, 1].max() / 2
        mid, half = (lo[0] + hi_[0]) / 2, (hi_[0] - lo[0]) / 2  # (the middle of a pair of tyres: what a track is measured to; its node is the outer one's)
        track = want["track"][n] if want["track"] else RATIO * want["w"] if spec["category"] == "car" else mid * 2 + want["w"] - w
        wing = frame[(frame[:, 0] > 0) & (np.abs(frame[:, 2] - (lo[2] + hi_[2]) / 2) < r * 0.9) & (frame[:, 1] > r * 1.95) & (frame[:, 1] < r * 2.6), 0]
        room = np.percentile(wing, 99.5) * k - 0.005
        q = float(np.clip((room - track / 2) / half, 0.8, 1))
        wheels[e] = min(track / 2, room - q * half) + (abs(node[0]) - mid) * q, q
    files = [path] + [p for p in [DIR / f"tex/{i}.glb.gz"] if p.exists()]
    for f in files:
        jj, BB = read(f)
        stretch(jj, BB, k, h, wheels)
        n = write(f, jj, BB)
        if f is path:
            raw, P = n, places(jj, BB)
    q = np.concatenate(list(P.values()))
    lo, hi = q.min(0), q.max(0)
    at = [{**x, "pos": [round(float(np.sign(x["pos"][0]) * wheels[x["node"][-2]][0]), 3), *x["pos"][1:]]} for x in spec["wheels"]]
    r = lambda v, d: [round(float(x), d) for x in v]  # noqa: E731
    return i, k, {"bytes": path.stat().st_size, "glb_bytes": raw, "actual_size": r(hi - lo, 3), "bbox_min": r(lo, 4), "bbox_max": r(hi, 4), "wheels": at,
                  "dims_m": [spec["dims_m"][0], want["w"], want.get("h", spec["dims_m"][2])]}


def main():
    ids = [a for a in sys.argv[1:] if not a.startswith("-")] or list(SIZES)
    check = "--check" in sys.argv
    path, hand = DIR / "manifest.json", DIR / "edits.json"
    man, edits, done = json.loads(path.read_text()), json.loads(hand.read_text()), []
    with ProcessPoolExecutor(4) as pool:
        for got in pool.map(one, [(i, man["vehicles"][i], check) for i in ids]):
            if not got:
                continue
            i, k, new = got
            done.append(i)
            print(f"{i}: {k:.3f}", flush=True)
            if check:
                continue
            man["vehicles"][i].update(new)
            for part in ("head", "tail"):  # (lamps set by hand on the narrow body)
                e = edits["vehicles"].get(i, {}).get(part, {})
                if "x" in e:
                    e["x"] = round(e["x"] * k, 3)
    if check:
        return bool(done)
    if done:
        path.write_text(json.dumps(man, indent=1, ensure_ascii=False))
        hand.write_text(dumps(edits))
        return subprocess.run([sys.executable, HERE / "fit.py", "--faults", "--ids", ",".join(done), "--workers", "4"]).returncode
    print("every width is right")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
