"""The shared catalogue: every street and every model with how far it is, so that nobody has to guess what is wanted -> web/data/catalogue/.

    python3 -m pipeline catalogue                 the states and the claims anew (seconds; needs only what is in the repository)
    python3 -m pipeline catalogue free [WORDS] [--in ID] [--all]     what nobody has taken on yet, with the line that claims it. WORDS of the name, the commune, the
                                                  province or the kind; ID a province (HCM) or a kind (vehicle). Asks GitHub for claims first; --all: more than 30
    uv run --group h3 python -m pipeline catalogue --base     the names too: a maintainer's computer (data/interim/osmfull/osm.sqlite and the two
                                                  research lists data/interim/nghien-cuu-{xe,nguoi}/danh-sach-day-du.json)

    python3 -m pipeline catalogue --open | --close       the one switch for the community, at a release, on the owner's word: the page on the public site, the form that
                                                  reports what is missing and BUILD's claims for people from outside open together, or close; then commit

Nothing in it is typed by hand. HQ (part Tài nguyên, "Danh mục") and the page web/danh-muc.html read the same files with the same module, web/js/catalogue.js:
  index.json        provinces [id, name, streets, km with a name, km without], kinds [id, name, rows, {state: rows}], notes {kind or group nobody can take on: why}, the date of the names
  s-ID.json         a province: communes [id, name, x, y, km without a name, [[street, metres, dx, dy, level]]]; x y map units, dx dy twentieths of one; the level
                    is left out where it is 1 (plain blocks). Levels: web/js/core/level_table.js, 5: outlines at hand, not drawn yet
  m-KIND.json       models [key, name, group, state]
  state.json        what moves: claims {street: {area: [until, [[commune, street]]]}, model: {folder: until}}, never who; measured [street, level, [lon, lat], to be mended, province] and, where the names have no such street there, its commune and metres
A street is one name in one commune. Every road of level.py's kinds is listed by this one rule; one without a name counts in its commune's metres only. A
name that points to a person's house, or holds a long number, is left out (PRIVATE)."""
import argparse
import base64
import collections
import datetime as dt
import functools
import gzip
import itertools
import json
import math
import re
import sys
import unicodedata
from pathlib import Path

from .model_gate import WAIT, shut

ROOT = Path(__file__).resolve().parents[1]
OUT = "web/data/catalogue"
PUBLIC = False  # is the community let in? Only `catalogue --open` and `--close` write this line. Off: tools/build.py leaves out all of PAGE, and claims from outside are refused (closed())
FORM = ".github/ISSUE_TEMPLATE/missing_item.yml"  # GitHub shows it while it has this name; closed it is called FORM + ".off"
PAGE = ("danh-muc.html", "css/catalogue.css", "js/catalogue.js", "js/danh-muc.js", "data/catalogue")
PRIVATE = re.compile(r"(?i)\bv[àô]o?\s+nhà(?=\s*$|\s+(?!máy|văn|thờ|ga|hát|trẻ|nghỉ|thi|tập))|\bsố\s+nhà\b|\bnhà\s+số\b|\bnhà\s+(?:riêng\b|của\b|(?:ông|bà|cô|chú|anh|chị|bác|cậu|dì|thím|em|mẹ|bố|ba|má|ngoại|nội|mình|tôi)\b(?!\s*(?:triệu|trưng|huyện|đen|chúa)))|(?:\d[ .-]?){9}|https?:|@")
KINDS = {"vehicle": "Xe, tàu, máy bay", "body": "Người: thân, mặt", "wear": "Thời trang: quần áo, tóc, giày, đồ mang", "outfit": "Vai và bộ đồ, ghép từ món có sẵn", "move": "Động tác",
         "animal": "Con vật", "plant": "Cây", "house": "Nhà, công trình", "thing": "Đồ vật trên phố", "effect": "Hiệu ứng"}
GENERAL = "Kiểu chung đang có trong game"
LOAD = "Hàng chở, cách chở trên xe"
LOADS = set("moto_family moto_flowers moto_peach moto_chicken moto_kumquat moto_foam moto_boxes moto_water cargo courier delivery xeom rain_scooter bagac_furniture bagac_sand bagac_scrap".split())  # (not a kind of vehicle: what is put on one)
NOTES = {"move": "Động tác phụ thuộc bộ xương của nhóm phát triển chính, nên hiện chỉ để xem, chưa nhận làm được.",  # (kinds and groups nobody can take on, and why)
         "animal": "Con vật cần bộ xương chung cho từng dáng thân, đang làm. Có bộ xương rồi sẽ mở nhận.", "body": "Thân, mặt và bộ xương dùng chung cho mọi người trong game, nên do nhóm phát triển chính làm.",
         **WAIT, **({"outfit": WAIT["wear"]} if "wear" in WAIT else {}),
         "effect": "Hiệu ứng nằm trong mã của game, không dựng bằng công thức mẫu.",
         GENERAL: "Kiểu chung này đứng tạm, tới khi có đúng mẫu xe được dựng. Hãy nhận một mẫu có tên hãng và đời xe.",
         LOAD: "Hàng và cách chở này được giữ, lắp lên mẫu xe thật khi mẫu đó dựng xong. Hãy nhận mẫu xe."}
# Movements of the people list the game has for certain: its clip in the packs (people/moves.bin.gz, chars/chars.json), or its pose in ext/game/pose.js or rise.js. What is only alike is not here.
MOVES = {"stand_idle.m": "idle", "stand_idle.f": "idle", "walk_neutral.m": "walk_m", "walk_neutral.f": "walk_f", "walk_brisk": "walk_m2", "run_base": "run_m", "run_sprint": "sprint", "run_jump_up": "jump",
         "kid_walk": "walk_child", "kid_run": "run_child", "old_stand": "idle_old", "old_walk.m": "walk_old", "old_walk.f": "walk_old", "talk_stand.m": "talk", "talk_stand.f": "talk",
         "sit_stool_idle.m": "sit", "sit_stool_idle.f": "sit", "ride_moto_cruise": "ride", "ride_car_drive": "drive", "ride_car_passenger": "passenger", "ride_pillion.waist": "pillion", "load_pole_gait": "vendor", "field_hoe": "farm",
         "mount_moto_on": "mount_bike", "mount_moto_off": "dismount_bike", "mount_car_in": "enter_car", "mount_car_out": "exit_car", "ride_moto_foot_down": "footDown", "fall_up_knee": "knee", "fall_up_back": "back", "fall_up_squat": "squat",
         "fall_dust_off": "dust", "fight_jab": "punch", "fight_kick": "kick", "hero_fly_hover": "hover", "hero_fly_glide": "glide", "hero_fly_boost": "boost", "hero_land_knee": "landing", "stand_gawk": "gawk_crowd",
         "eat_tea_sip": "sip_tea", "work_police_go": "traffic_go", "work_police_stop_all": "traffic_stop", "work_police_flag_down": "police_halt", "work_xeom_hail": "hail_ride", "weather_umbrella_walk": "umbrella"}
BODY = ("than", "dau", "dau_vet", "trang_diem")  # (hair and all that is worn: anybody's to make)

SAFE = re.compile(r"[\"'`$\\!]")  # (a name goes into a command line)


def plain(s):
    return " ".join(re.findall(r"[a-z0-9]+", "".join(c for c in unicodedata.normalize("NFD", s.lower().replace("đ", "d")) if not unicodedata.combining(c))))


def put(name, d):
    f = ROOT / OUT / name
    f.parent.mkdir(parents=True, exist_ok=True)
    t = f.with_suffix(".part")
    t.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    t.replace(f)


def read(name):
    return json.loads((ROOT / OUT / name).read_text(encoding="utf-8"))


def grid(L):
    """the two bitmaps of level.json -> level(x, y in map units): 1 drawn in the game, 5 outlines at hand, 0 neither"""
    import numpy as np
    _, w, h = L["grid"]
    bits = {k: np.unpackbits(np.frombuffer(gzip.decompress(base64.b64decode(L[k])), np.uint8)).reshape(h, w) for k in ("cells", "data")}

    def level(x, y):
        i, j = (y / 4).astype(int).clip(0, h - 1), (x / 4).astype(int).clip(0, w - 1)
        return np.where(bits["cells"][i, j], 1, np.where(bits["data"][i, j], 5, 0))
    return level


def streets(L):
    """osm.sqlite -> {province: {commune: [metres without a name, {street: [metres, x, y, level]}]}}, names left out"""
    import sqlite3

    import numpy as np

    from .build.h3grid import to_map
    from .street.level import ROADS, rings
    db = sqlite3.connect(f"file:{ROOT / 'data/interim/osmfull/osm.sqlite'}?mode=ro", uri=True)
    q = f"SELECT json_extract(tags,'$.name'), json_extract(tags,'$.ref'), geom FROM feat WHERE fam='road' AND kind='l' AND json_extract(tags,'$.highway') IN ({','.join('?' * len(ROADS))})"
    N, M, P = [], [], []
    for name, ref, g in db.execute(q, ROADS):
        a = np.frombuffer(g, np.int32)
        k = 1 + int(a[0])
        r = a[k:k + 2 * int(a[1])].reshape(-1, 2) / 1e7
        d = np.diff(r, axis=0) * [np.cos(np.radians(r[0, 1])), 1] * 111320
        s = np.hypot(d[:, 0], d[:, 1])
        N.append(" ".join((name or ref or "").split()))
        M.append(s.sum())
        P.append(r[min(len(r) - 1, int(np.searchsorted(np.cumsum(s), s.sum() / 2)))])
    P = np.array(P)
    x, y = to_map(P[:, 0], P[:, 1])
    order = np.argsort(x)
    xs, ys, lv = x[order], y[order], grid(L)(x, y)
    out, left = {}, set()
    for w, R in rings():
        X = np.concatenate([r[:, 0] for r in R])
        i, j = np.searchsorted(xs, [X.min(), X.max()])
        ins = np.zeros(j - i, bool)
        for r in R:
            for (ax, ay), (bx, by) in zip(r, np.roll(r, -1, 0)):
                if ay != by:
                    c = (ys[i:j] < ay) != (ys[i:j] < by)
                    ins[c] ^= xs[i:j][c] < ax + (ys[i:j][c] - ay) / (by - ay) * (bx - ax)
        none, S = 0., {}
        for k in order[i:j][ins].tolist():
            if re.search(r"\w", N[k]) and not PRIVATE.search(N[k]):
                S.setdefault(N[k], []).append((M[k], x[k], y[k], int(lv[k])))
            else:
                none += M[k]
                if PRIVATE.search(N[k]):
                    left.add((w["id"], N[k]))
        rows = {}
        for n, T in S.items():
            by = collections.Counter()
            for m, _, _, v in T:
                by[v] += m
            _, bx, by_, _ = max(T)  # (its longest piece: a middle of all pieces could lie beside the street)
            rows[n] = [round(sum(t[0] for t in T)), bx, by_, by.most_common(1)[0][0]]
        out.setdefault(w["p"], {})[w["id"]] = [round(none), rows]
    return out, len(left), db.execute("SELECT v FROM meta WHERE k='osm_date'").fetchone()[0]


def model_rows(cars, people, done=frozenset()):
    """What exists and what the two research lists want, one row for one thing: [(key, name, kind, group)], and the keys that are to be built anew.
    cars: the list's vehicles; people: its lines. From them only name and kind. A vehicle the research struck out (never real, or a mix) is no row.
    done: keys whose new model is in (model_standard.anew says no)."""
    from .model_standard import models
    M, R, redo = models(), {}, set()
    group = cars["codes"]["class"]
    struck = {"veh=" + v["id"] for v in cars["vehicles"] if v.get("dropped")}
    covered = {k for v in cars["vehicles"] if not v.get("dropped") for k in v.get("kit") or []}  # (a general body of the game, "xe buýt", that stands for vehicles of the list)
    for v in cars["vehicles"]:
        k = "veh=" + v["id"]
        if not v.get("dropped"):
            R[k] = (v["name"], "vehicle", group.get(v["class"], ""))
            if k in M and k not in done:
                redo.add(k)
    old = {i: x["id"] for x in people for i in x.get("id_cu") or []}
    old |= {i.rsplit(".", 1)[-1]: k for i, k in old.items() if i.startswith("person.")}
    for x in people:
        t, how = x["loai"], x.get("lam")
        R[x["id"]] = (x["ten"], "move" if t == "dong_tac" else "outfit" if how == "ghep" or t == "vai" else "body" if t in BODY else "wear", x.get("nhom") or "")
    for k, m in M.items():
        c = m["cls"]
        if k in struck or k in R and c == "vehicle" or c == "vehicle" and m["node"] in covered and k.rsplit(".", 1)[-1] not in LOADS:
            continue
        if c == "person":
            new = old.get(k) or old.get(k.split("=")[-1]) or old.get(k.rsplit(".", 1)[-1])
            if new:
                redo.add(new)  # (the list has this person already, under its new name)
                continue
            R[k] = (m["name"], "outfit", "Người đang có trong game")
        else:
            R[k] = (m["name"], c, "" if c != "vehicle" else LOAD if k.rsplit(".", 1)[-1] in LOADS else GENERAL)
        if c in ("vehicle", "person") and k not in done:
            redo.add(k)
    one = {}  # one row for one thing: the research lists an outfit and the person who wears it under the same name
    for k, (n, c, g) in list(R.items()):
        same = one.setdefault((c, plain(n), re.search(r"\.(nam|nu)\.|$", k)[1]), k)
        if same != k:
            keep, drop = (k, same) if k in M or k in redo and same not in redo else (same, k)
            one[c, plain(n), re.search(r"\.(nam|nu)\.|$", k)[1]] = keep
            del R[drop]
            if drop in redo:
                redo.add(keep)
    return R, redo, M


def model_states(rows, redo, M, marks):
    """none: not in the game; redo: in it, to be built anew (every vehicle and person, until the new one is in); fix: the owner saw a fault; ok: he found it right; look: nobody has said yet"""
    word = {"ok": "ok", "fix": "fix"}
    return {k: "redo" if k in redo else word.get((marks.get(k) or {}).get("mark"), "look") if k in M or k.removeprefix("person.move.") in MOVES else "none" for k in rows}


def marks():
    f = ROOT / "data/entity-review.json"
    d = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    return d.get("marks", d)


def base():
    L = json.loads((ROOT / "web/data/game/level.json").read_text())
    S, left, day = streets(L)
    C = {c["id"]: c for c in json.loads((ROOT / "web/data/communes.json").read_text())["communes"]}
    names = {i: c["province_new"] for c in json.loads((ROOT / "web/data/cities.json").read_text()) for i in c["states"]}
    P = []
    for p, W in sorted(S.items(), key=lambda a: plain(names.get(a[0], a[0]))):
        doc = []
        for w, (none, R) in sorted(W.items(), key=lambda a: plain(C[a[0]]["n"])):
            cx, cy = round(C[w]["x"], 1), round(C[w]["y"], 1)
            doc.append([w, C[w]["n"], cx, cy, round(none / 1000, 1), [[n, m, round((x - cx) * 20), round((y - cy) * 20)] + ([v] if v != 1 else []) for n, (m, x, y, v) in sorted(R.items(), key=lambda a: plain(a[0]))]])
        put(f"s-{p}.json", {"communes": doc})
        P.append([p, names.get(p, p), sum(len(c[5]) for c in doc), round(sum(r[1] for c in doc for r in c[5]) / 1000), round(sum(c[4] for c in doc))])
    D = ROOT / "data/interim"
    cars, people = (json.loads((D / f"nghien-cuu-{n}/danh-sach-day-du.json").read_text(encoding="utf-8")) for n in ("xe", "nguoi"))
    from .model_standard import table
    R, redo, M = model_rows(cars, people, {k for k, m in table().items() if not m["redo"]})
    st = model_states(R, redo, M, marks())
    K = []
    for kind, name in KINDS.items():
        rows = sorted(([k, n, g, st[k]] for k, (n, c, g) in R.items() if c == kind), key=lambda r: (plain(r[2]), plain(r[1]), r[0]))
        put(f"m-{kind}.json", {"sources": ["vnciv"], "rows": rows})
        K.append([kind, name, len(rows)])
    put("index.json", {"sources": ["h3_osm_vietnam", "nq_communes_2025", "vn_wards_gis"], "osm": day, "provinces": P, "kinds": K, "notes": NOTES, "left_out": left})


def near(name, x, y, L, far):
    """The one of L [[name, x, y, ...]] with this name within far metres (as catalogue.js finds it)"""
    return next((r for r in L if r[0] == name and math.hypot(r[1] - x, r[2] - y) * 200 < far), None)


@functools.cache
def named():
    """Every street row: (key, x, y, province id, name, "commune, province", level), by key"""
    D = collections.defaultdict(list)
    for p in read("index.json")["provinces"]:
        for _, c, cx, cy, _, R in read(f"s-{p[0]}.json")["communes"]:
            for n, _, dx, dy, *l in R:
                D[plain(n)].append((plain(n), cx + dx / 20, cy + dy / 20, p[0], n, f"{c}, {p[1]}", l[0] if l else 1))
    return D


@functools.cache
def frame():
    from .geo import MapProjection
    p = re.search(r"PROJ = (.*);", (ROOT / "web/js/core/util.js").read_text(encoding="utf-8"))[1]  # (build/world.py has them too, behind libraries a plain python lacks)
    return MapProjection(*(float(re.search(k + r": (-?[\d.]+)", p)[1]) for k in ("min_x", "max_y", "margin")))


def spot(lon, lat):
    return frame()(lon, lat)


def ward(x, y):
    """The commune a point lies in: (province, name)"""
    from .geo import ring_contains
    D = json.loads((ROOT / "web/data/communes.json").read_text(encoding="utf-8"))
    A = [[(u / D["q"], v / D["q"]) for u, v in zip(itertools.accumulate(a[::2]), itertools.accumulate(a[1::2]))] for a in D["arcs"]]
    return next(((w["p"], w["n"]) for w in D["communes"] if sum(ring_contains([p for k in r for p in (A[k] if k >= 0 else A[~k][::-1])], x, y) for r in w["r"]) % 2), (None, None))


def measured(s):
    """A street somebody measured; one the map does not name there gets a row of its own, so its commune goes with it."""
    lon, lat = s["line"][len(s["line"]) // 2]
    x, y = spot(lon, lat)
    r = near(plain(s["name"]), x, y, named()[plain(s["name"])], 1000)
    p, c = (r[3], None) if r else ward(x, y)
    return [s["name"], s["l"], [lon, lat], bool(s["l"] > 2 and s.get("miss")), p, *([c, s["m"]] if c else [])]


def free(a):
    """What a builder's agent can take on without asking anybody."""
    p = argparse.ArgumentParser(prog="pipeline catalogue free")
    p.add_argument("words", nargs="*")
    p.add_argument("--in", dest="at", default="")
    p.add_argument("--all", action="store_true")
    a = p.parse_args(a)
    if not (ROOT / OUT / "index.json").exists():
        print("Danh mục chưa mở trong bản này.")
        return 2
    I, S = read("index.json"), json.loads(state_now())
    now = claims()
    S = S if now[0] is None and now[1] is None else states(*now) | {"take": S["take"]}
    if now[0] is None:
        print("GitHub không trả lời: ai đang giữ gì là theo ngày", S["day"])
    W, today = plain(" ".join(a.words)).split(), dt.date.today().isoformat()
    places, kinds = {r[3] for L in named().values() for r in L}, [k for k, *_ in I["kinds"]]
    if a.at and a.at not in places and a.at not in kinds:
        print("--in: " + ", ".join(kinds) + "; phố: " + ", ".join(sorted(places)))
        return 2
    typed, street = unicodedata.normalize("NFC", " ".join(a.words).lower()), "pho" in W or "duong" in W
    has = lambda t: all(f" {w}" in f" {plain(t)}" for w in W)  # (from the start of a word)
    exact = lambda t: all(re.search(rf"(?<!\w){re.escape(w)}(?!\w)", t.lower()) for w in typed.split())  # (whole words, spelt with these accents: "xô" is no "xốp")
    seen = [(plain(n), *spot(*ll)) for n, _, ll, *_ in S["measured"]]
    held = [(plain(n), *spot(*ll)) for until, N, ll in S["street"].values() if until >= today for n in N]
    out = []
    for k, L in named().items():
        for r in L:
            if a.at in ("", r[3]) and has(f"{r[4]} {r[5]} đường phố") and not near(k, r[1], r[2], seen, 1000) and not near(k, r[1], r[2], held, 3000):
                out.append((r[4], r[5], "chưa làm", f'BUILD: nhận dựng đường "{SAFE.sub("", r[4])}", {r[5]}', ""))
    for kind, name, *_ in I["kinds"]:
        for key, n, g, st in read(f"m-{kind}.json")["rows"] if a.at in ("", kind) else ():
            f = re.sub("[^a-z0-9]+", "_", key.lower()).strip("_")
            if st != "ok" and not (I["notes"].get(kind) or I["notes"].get(g)) and S["model"].get(f, "") < today and (has(f"{n} {g}") or W and plain(name).startswith(" ".join(W))):
                do = f'--vi "{SAFE.sub("", n)}" --kind {"wear" if kind in ("wear", "outfit") else "LOAI"}' if st == "none" else '--better "ghi điều sẽ làm tốt hơn"'
                out.append((n, g or name, {"none": "chưa làm", "redo": "cần làm lại"}.get(st, "có trong game, làm tốt hơn được"),
                            f"python3 -m pipeline.model_claim {key if re.fullmatch('[A-Za-z0-9_.=]+', key) else f} {do}" if S["take"] else "nhận làm mẫu sẽ mở sau", kind))
    if typed != plain(typed):
        if E := [r for r in out if exact(f"{r[0]} {r[1]} đường phố")]:
            out = E
        elif out:
            print(f"Không có gì tên đúng \"{typed}\". Dưới đây chỉ giống khi bỏ dấu:")
    roads = 0
    if W and not street and not a.at and (M := [r for r in out if r[4]]):  # (asked for a thing: streets named after it only by their number)
        roads, out = len(out) - len(M), M

    def rank(r):
        """What the words were meant for comes first: spelt with these accents, a name or group that begins with them before one that only mentions them"""
        n, g = r[0].lower(), r[1].lower()
        return (typed not in f"{n} {g}", 0 if n.startswith(typed) and "(" not in n else 1 if g.startswith(typed) else 2 if n.startswith(typed) else 3 if typed in n.split("(")[0] else 4)
    out.sort(key=rank)
    print(f"{len(out):,}".replace(",", ".") + " thứ chưa ai nhận" + ("" if a.all or len(out) <= 30 else ", đây là 30 thứ đầu (--all: tất cả; thêm chữ để tìm hẹp hơn)"))
    show = out if a.all else out[:30]
    for n, w, st, do, _ in show:
        print(f"- {n} | {w} | {st}\n    {do}")
    if roads:
        print(f"Còn {roads} con phố có tên như vậy: thêm chữ \"phố\" để xem.")
    if K := {r[4] for r in show if "LOAI" in r[3]}:
        from .model_states import cls_of, table
        print("LOAI: thay bằng một trong các chữ này: " + ", ".join(f"{k['id']} ({k['vi']})" for k in table()["kinds"] if cls_of(k) in K and k["match"] != "^$"))
    if no := I["notes"].get(a.at) or a.at not in places and shut():
        print(f"Mẫu vật. {no}")
    elif W and S["take"]:
        print("Không thấy thứ bạn muốn? Vật chưa có trong danh sách cũng nhận được: python3 -m pipeline.model_claim TÊN --vi \"tên tiếng Việt\" --kind LOẠI. Lệnh ấy nói ra nếu vật đó đã có, hay đang có người giữ.")
    return 0


def claims():
    """(streets, models) held now; None: GitHub silent, or no such claims yet"""
    from .street import plan
    try:
        from . import model_claim
    except ImportError:
        return plan.open_claims(), None  # (claims of models come with pipeline/model_claim.py)
    return plan.open_claims(), plan.open_claims(model_claim.TITLE, model_claim.DAYS)


def states(claimed_streets, claimed_models, today=None):
    """state.json: what changes from day to day. claimed_*: open_claims(), {what: (number, days since the last push, stale)}; None: not known, the last known stay"""
    from .street.plan import STALE, clusters
    today = today or dt.date.today()
    old = read("state.json") if (ROOT / OUT / "state.json").exists() else {}
    until = lambda c, days: (today + dt.timedelta(days=max(0, days - int(c[1])))).isoformat()
    S = {}
    for a in clusters():
        c = (claimed_streets or {}).get(a["id"])
        if c and not c[2]:
            S[a["id"]] = [until(c, STALE), sorted({s["name"] for s in a["stretches"] if s.get("name")}), a["stretches"][0]["ends"][0]]
    L = json.loads((ROOT / "web/data/game/level.json").read_text())
    return {"day": today.isoformat(), "street": S if claimed_streets is not None else old.get("street", {}),
            "model": {k: until(c, 7) for k, c in claimed_models.items() if not c[2]} if claimed_models is not None else old.get("model", {}),
            "measured": [measured(s) for s in L["streets"]]}


def state_now():
    """state.json as HQ and a build hand it out: models can be taken on once their claim command is in the code, with no list to be written anew for it."""
    return json.dumps(read("state.json") | {"take": (ROOT / "pipeline/model_claim.py").exists()}, ensure_ascii=False, separators=(",", ":")).encode()


def switch(on):
    """The page, the form and BUILD's claims at once. Only files change: they count once they are on main."""
    me, form, off = ROOT / "pipeline/catalogue.py", ROOT / FORM, ROOT / (FORM + ".off")
    t, n = re.subn(r"^PUBLIC = (True|False)", f"PUBLIC = {on}", me.read_text(encoding="utf-8"), flags=re.M)
    if n != 1 or not (form.exists() or off.exists()):
        raise SystemExit("the switch is not where it was: pipeline/catalogue.py PUBLIC, " + FORM)
    if on and off.exists():
        off.replace(form)
    elif not on and form.exists():
        form.replace(off)
    me.write_text(t, encoding="utf-8")
    print(("Mở" if on else "Đóng") + " cùng lúc: trang danh mục, mẫu báo thiếu, và việc nhận BUILD của người ngoài. Có hiệu lực khi thay đổi này vào main và trang được đăng lại.")
    return 0


def closed():
    """A sentence for somebody from outside while BUILD is not open yet, else "" """
    from . import rights
    return "" if PUBLIC or rights.level() in ("owner", "member") else "BUILD chưa mở cho người ngoài dự án. Bạn vẫn làm thử được mọi bước trên máy mình; nhận việc và gửi bài thì đợi thông báo mở trên trang của dự án."


def main(a):
    if a[:1] == ["free"]:
        return free(a[1:])
    if a in (["--open"], ["--close"]):
        return switch(a == ["--open"])
    if set(a) - {"--base"}:
        print(__doc__)
        return 2
    if "--base" in a:
        base()
    named.cache_clear()
    put("state.json", states(*claims()))
    F = sorted((ROOT / OUT).glob("*.json"))
    packed = {f.name: len(gzip.compress(f.read_bytes(), 9)) for f in F}
    ix = read("index.json")
    ix["notes"] = NOTES
    for k in ix["kinds"]:
        k[3:] = [dict(collections.Counter(r[3] for r in read(f"m-{k[0]}.json")["rows"]))]
    put("index.json", ix)
    print(f"{sum(p[2] for p in ix['provinces']):,} streets in {len(ix['provinces'])} provinces, {ix['left_out']} names left out; {sum(f.stat().st_size for f in F) / 1e6:.1f} MB, packed {sum(packed.values()) / 1e6:.2f} MB; "
          f"first: {(packed['index.json'] + packed['state.json']) / 1000:.1f} kB, largest province {max((v, k) for k, v in packed.items() if k.startswith('s-'))}")
    for _, name, n, by in ix["kinds"]:
        print(f"{name}: {n}", by)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
