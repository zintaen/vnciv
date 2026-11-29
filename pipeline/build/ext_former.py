"""former.json: which 2025 commune, ward or special zone each pre-2025 commune-level unit became, read from the texts of
the 34 National Assembly Standing Committee resolutions of 16 June 2025 (1654–1687/NQ-UBTVQH15), and the checks of the
3,321 units and the 34 provinces (Resolution 202/2025/QH15) against those texts.

Each clause of a resolution's Article 1 reads "Sắp xếp toàn bộ / một phần diện tích tự nhiên, quy mô dân số của
<former units> thành <kind> mới có tên gọi là <kind> <name>". The former units are matched to the NSO register of
30 June 2025 (code, name, district) within the new province; a name the text does not make unique is left unmatched,
never guessed. The official merger map's own list of former units (sapnhap.bando.com.vn, 'truocsapnhap') is compared
with the resolution's, and the differences are published, not used."""
from __future__ import annotations

import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

from ..admin import NEW, fold
from ..fetch import RAW
from ..store import write_web
from .ext_communes import name_key, nso_units, page_text

SRC = RAW / "nq_communes_2025"
SHARES = {"w": "the whole unit (area and people)",
          "a": "part of its area and all of its people",
          "p": "part of its area and people",
          "r": "the rest of it, after the parts named in earlier clauses",
          "o": "part of its area only (no residents)"}
# Typos in the portal's copy of the texts, each checked against the NSO register and the signed text
# (datafiles.chinhphu.vn/cpp/files/vbpq/2025/6/<n>-nq.signed.pdf): {(resolution, as printed): as signed}.
TYPOS = {("1669", "phường Ngô Quy ền"): "phường Ngô Quyền", ("1687", "x ã Phú Quới"): "xã Phú Quới",
         ("1656", "xã Đại Xuyê n"): "xã Đại Xuyên"}


# --- reading the resolutions ------------------------------------------------------------------------------------

def fix(s):
    """Undo the portal copy's glued and split words ("củaxã", "Bìnhthành", "9.Sắp", "xãQuảng") without touching names:
    no Vietnamese syllable ends in these function words, so a space before or after them is always safe."""
    s = re.sub(r"(xã|phường|trấn|khu|huyện|các|của|và|lại)(?=[A-ZÀ-ỸĐ])", r"\1 ", s)
    s = re.sub(r"(?<=\S)(của|thành ?(?=(?:xã|phường|đặc khu) )|sau khi|và(?= ?(?:xã|phường|thị trấn|các) ))", r" \1", s)
    s = re.sub(r"\b(thành|của|các|và|lại|toàn bộ)(?=(?:xã|phường|thị trấn|huyện|các|một|phần|toàn|đặc)\b)", r"\1 ", s)
    for _ in range(2):  # "vàcácxã"
        s = re.sub(r"(và|các)(?=(?:các|xã|phường|thị trấn))", r"\1 ", s)
    s = re.sub(r"(?<=[a-zà-ỹđ])(xã|phường)(?= [A-ZÀ-ỸĐ])", r" \1", s)  # "Nghènxã Thiên Lộc"
    s = re.sub(r"(?<=[^\W\d_])và(?=[ ,])", r" và", s)  # "Kiến Hưngvà", "An Trường Avà"  # "Kiến Hưngvà Lê Lợi", "Nghènxã Thiên Lộc"
    s = re.sub(r"(\d{1,3})\.(?=Sắp|Đổi|Thành|Sau|Nhập)", r"\1. ", s)
    s = re.sub(r"(Sắp xếp|Nhập)(?=\S)", r"\1 ", s)
    s = re.sub(r",(?=\S)", ", ", s)
    s = re.sub(r"(?<=\S)\(", " (", s)
    return re.sub(r"\s+", " ", re.sub(r"tên gọi\s*là", "tên gọi là", s))


SHARE = re.compile(r"(?:(toàn bộ|một phần|bộ) diện tích(?: tự nhiên)?(?:,? (toàn bộ )?(?:và )?quy mô dân(?: số)?)?"
                   r"|(toàn bộ)(?= (?:các )?(?:xã|phường|thị trấn|huyện)\b)|(phần còn lại|phần quy mô dân số còn lại)"
                   r"|(một phần) quy mô dân số)(?: của)*", re.I)
KIND = re.compile(r"^(?:các )?(xã|phường|thị trấn|huyện|thị xã|đặc khu)(?= |$)", re.I)
HINT = re.compile(r"\s*\((?:thuộc )?((?:huyện|thị xã|thành phố|quận) [^)]+)\)", re.I)
TARGET = re.compile(r"^(?:Sắp xếp|Nhập) (.+?) thành (?:(xã|phường|đặc khu) mới có tên gọi là |đặc khu có tên gọi là "
                    r"|(?=xã ))(xã|[Pp]hường|đặc khu) (.+?)\s*\.?$")


def share_of(m):
    part, pop_all, whole, rest, people = m.groups()
    if people:  # "một phần quy mô dân số của xã Kỳ Lợi" (1665)
        return "p"
    if rest:
        return "r"
    if whole or part in ("toàn bộ", "bộ"):  # "bộ diện tích": a dropped "toàn" (1667, clause 55)
        return "w"
    if "quy mô" not in m.group(0):
        return "o"
    return "a" if pop_all else "p"


def units_in(seg):
    """[[kind, name, district hint]] of 'các xã A, B, phường C (huyện X) và thị trấn D'. A hint after a run of names
    applies to each name of the run without its own ("Phường 1, Phường 2 (thành phố Vũng Tàu)")."""
    out, kind, since = [], None, 0
    # a missing comma: "xã Thiên Cầm xã Nam Phúc Thăng" (1665)
    for it in re.split(r"(?:,| và |(?<!các) (?=(?:xã|phường|thị trấn) [A-ZÀ-ỸĐ]))(?![^(]*\))", seg):  # not inside "(huyện Châu Thành, tỉnh Trà Vinh)"
        it = it.strip().strip(".").strip()
        it = re.sub(r"\s*\(bao gồm [^)]*\)", "", it)  # "(bao gồm Hòn Đá Bạc)": islets within the unit
        while m := KIND.match(it):  # "xã xã Đông Hưng" (1655): a doubled type word
            kind, it = m.group(1).lower(), it[m.end():].strip()
        if not it:
            continue
        if re.match(r"(?:khu vực|Trường bắn) ", it):  # land that is not a unit (a firing range, a coastal flat)
            out.append([None, it, None, False])
            continue
        hint, h = None, HINT.search(it)
        if h:
            hint, it = h.group(1), (it[:h.start()] + it[h.end():]).strip()
        out.append([kind, it, hint, bool(hint)])
        if hint:
            for o in out[since:-1]:
                o[2] = o[2] or hint
            since = len(out)
    return out


def parse_clause(c):
    """{kind, name, from: [(share, kind, name, hint)]} of one clause, or None if it is not a merger clause."""
    m = TARGET.match(c)
    if not m:
        return None
    src, k1, k2, name = m.groups()
    assert k1 in (None, k2.lower()), c
    src = re.sub(r",? ?sau khi (?:thực hiện )?sắp xếp(?: theo quy định)? ?tại ?[^;]*?Điều này", "", src)
    ms = list(SHARE.finditer(src))
    assert ms and not src[:ms[0].start()].strip(" ,"), c
    out = []
    for i, mm in enumerate(ms):
        seg = src[mm.end():ms[i + 1].start() if i + 1 < len(ms) else len(src)]
        seg = re.sub(r"^[\s,]+|[\s,]*(?:\bvà)?[\s,]*$", "", seg)
        out += [(share_of(mm), *u) for u in units_in(seg)]
    return {"kind": k2.lower(), "name": name.strip(), "from": out}


def resolution(n):
    """{id, province, clauses: [{n, kind, name, from}], kept: [(kind, name, hint)], renamed: [(old, new)], total}."""
    s = page_text(SRC / f"{n}.html")
    m = re.search(r"Điều 1\s*\.\s*Sắp xếp", s)
    body = fix(s[m.end():re.compile(r"Điều 2\s*\.").search(s, m.end()).start()])
    prov = re.match(r"\s*các đơn vị hành chính cấp xã của (?:tỉnh|[Tt]hành phố) (.+?) (?:\(mới\) )?Trên cơ sở", body)
    parts = re.split(r" (\d{1,3})\. (?=[A-ZĐ])", body)
    out = {"id": f"{n}/NQ-UBTVQH15", "province": prov.group(1), "clauses": [], "kept": [], "renamed": []}
    for k in range(1, len(parts), 2):
        num, c = int(parts[k]), parts[k + 1].strip()
        for (r, bad), good in TYPOS.items():
            c = c.replace(bad, good) if r == n else c
        if c.startswith("Sau khi sắp xếp"):
            t = re.search(r"có (\d+) đơn vị hành chính cấp xã,? gồm ?([^;.]+)", c)
            out["total"] = (int(t.group(1)), {k: int(v) for v, k in re.findall(r"(\d+) ?(xã|phường|đặc khu)", t.group(2))})
            kept = re.search(r"không thực hiện sắp xếp là (.+?)\.?$", c)
            if kept:
                out["kept"] = [tuple(u) for u in units_in(kept.group(1))]
        elif c.startswith("Đổi tên"):
            a, b = re.match(r"Đổi tên (xã|phường) (.+?) thành (xã|phường) (.+?)\s*\.?$", c).groups()[::2], \
                re.match(r"Đổi tên (xã|phường) (.+?) thành (xã|phường) (.+?)\s*\.?$", c).groups()[1::2]
            out["renamed"].append(((a[0], b[0]), (a[1], b[1])))
        else:
            r = parse_clause(c)
            assert r, f"{n} clause {num}: {c[:200]}"
            out["clauses"].append({"n": num} | r)
    return out


def resolution_202():
    """{new province name: [former province names]} from Article 1 of Resolution 202/2025/QH15 as quoted in full."""
    s = page_text(SRC / "202.html")
    out = {}
    for m in re.finditer(r"Sắp xếp toàn bộ diện tích tự nhiên, quy mô dân số của ((?:(?!Sắp xếp).)+?) thành (?:tỉnh|thành phố) "
                         r"mới có tên gọi là (?:tỉnh|[Tt]hành phố) (.+?) \.", s):
        olds = re.split(r",? và |, ", m.group(1))
        out[m.group(2)] = [re.sub(r"^(?:tỉnh|[Tt]hành phố) ", "", o).strip() for o in olds]
    return out


# --- matching -------------------------------------------------------------------------------------------------

def _pkey(name):
    n = fold(name)
    for p in ("thu do ", "thanh pho ", "tinh ", "tp. "):
        n = n.replace(p, "")
    return re.sub(r"[^a-z]", "", n)


def old_register():
    """[{code, name, kind, district, prov}] of the NSO register on 30 June 2025 (prov: its province's name)."""
    root = ET.parse(RAW / "nso_dvhc" / "DanhMucPhuongXa_2025-06-30.xml").getroot()
    f = lambda t, k: unicodedata.normalize("NFC", t.findtext(k) or "").strip()  # the register mixes NFD and NFC
    return [{"code": f(t, "MaPhuongXa"), "name": f(t, "TenPhuongXa"), "kind": f(t, "LoaiHinh").lower(),
             "district": f(t, "TenQuanHuyen"), "prov": f(t, "TenTinh")} for t in root.iter("TABLE")]


def new_of_old_province():
    """{province key of a former province: key of its 2025 province} (admin.NEW, checked against Resolution 202)."""
    out = {}
    for new, (_, olds) in NEW.items():
        for o in olds + [new]:
            out[_pkey(o)] = _pkey(new)
    out[_pkey("Thừa Thiên Huế")] = out[_pkey("Huế")] = _pkey("Huế")
    return out


def nospace(s):
    return name_key(unicodedata.normalize("NFC", s).replace(" ", "").lower())


def loose(s):
    """Spelling-insensitive key: no tone or vowel marks, no apostrophes, dots or spaces, y = i, NT = Nông trường
    (Đăk/Đắk, Quy/Qui, Vỹ/Vĩ, K’Nớ/K'Nớ, "Thị trấn N.T Phong Hải")."""
    s = fold(unicodedata.normalize("NFC", s)).replace("nong truong", "nt")
    return re.sub(r"[^a-z0-9]", "", s).replace("y", "i")


def match_old(u, cands):
    """(the register units a resolution's (share, kind, name, hint, own) may name, how): how is "" for an exact
    name, "s" when only the spelling-insensitive key matches. One unit is a match; more are left for the clause."""
    _, kind, name, hint, own = u
    if kind not in ("xã", "phường", "thị trấn"):
        return [], "x"  # a district made a special zone, or land that is not a unit
    how, key = "", name_key(f"{kind} {name}")
    hits = [c for c in cands if name_key(c["name"]) == key]
    if not hits:  # split syllables in the portal's copy: equal without spaces
        hits = [c for c in cands if nospace(c["name"]) == nospace(f"{kind} {name}")]
    if not hits:
        how, hits = "s", [c for c in cands if loose(c["name"]) == loose(f"{kind} {name}")]
    if hint:
        hk = loose(re.sub(r",.*", "", hint))  # "(huyện Châu Thành, tỉnh Trà Vinh)"
        near = [c for c in hits if loose(c["district"]) == hk]
        # a district printed after a run of names may belong to the last name only ("phường Thạch Bàn và các xã Phú
        # Sơn (huyện Gia Lâm)"): for the others it is used only when it picks one of several units
        hits = near if own or near else hits
    return hits, how


KIND_KEYS = [name_key(k) + " " for k in ("các", "xã", "phường", "thị trấn", "huyện")]


def official_map_former():
    """{new unit code: set of name_keys of the former units the official merger map lists}."""
    out = {}
    for f in sorted((RAW / "sapnhap_bando_official").glob("co_bangbieu_*.txt")):
        for r in json.loads(f.read_text(encoding="utf-8").split(".synt.", 1)[1]):
            t = unicodedata.normalize("NFC", r["truocsapnhap"] or "")
            if t.strip().lower() == "giữ nguyên":  # the map's word for a unit the resolution kept
                t = r["ten"]
            t = re.sub(r"\((?:phần còn lại|một phần)[^)]*\)", "", t)
            t = re.sub(r"\([^)]*\)", "", t)
            t = re.sub(r"(toàn bộ|một phần|phần còn lại)( diện tích (TN|tự nhiên))?(,? (toàn bộ )?quy mô dân số)?( của)?",
                       ",", t, flags=re.I)
            t = re.sub(r"sau khi s[aắ]p (x|X)ếp.*?(?=,|$)", "", t)
            names = set()
            for it in re.split(r",| và ", t):
                k = name_key(it)
                while any(k.startswith(p) for p in KIND_KEYS):
                    k = next(k[len(p):] for p in KIND_KEYS if k.startswith(p))
                if k:
                    names.add(k)
            out[r["ma"]] = names
    return out


# --- build ----------------------------------------------------------------------------------------------------

def check(verbose=False):
    """Parse, match and check everything; returns the dict written to former.json."""
    now = nso_units("2025-07-01")  # {code: (kind index, full name, province code)}
    kinds = ["xã", "phường", "đặc khu"]
    prov_name = {}
    for t in ET.parse(RAW / "nso_dvhc" / "DanhMucPhuongXa_2025-07-01.xml").getroot().iter("TABLE"):
        prov_name[t.findtext("MaTinh")] = t.findtext("TenTinh")
    by_prov = defaultdict(dict)  # province key → {(kind, name_key): code}
    for code, (k, full, p) in now.items():
        by_prov[_pkey(prov_name[p])][(kinds[k], name_key(re.sub(r"^(xã|phường|đặc khu) ", "", unicodedata.normalize("NFC", full).strip(), flags=re.I)))] = code
    old = old_register()
    new_of = new_of_old_province()
    old_by_new = defaultdict(list)
    for o in old:
        old_by_new[new_of[_pkey(o["prov"])]].append(o)

    # provinces: Resolution 202 against admin.NEW
    r202 = resolution_202()
    prov_bad, prov_unquoted = [], []
    for new, (_, olds) in NEW.items():
        got = r202.get(new.replace("TP. ", ""))
        if len(olds) > 1 and got is None:
            prov_unquoted.append(new)  # the page quotes 22 of the 23 clauses: Tuyên Quang + Hà Giang is left out
        elif got and sorted(_pkey(o) for o in got) != sorted(_pkey(o) for o in olds):
            prov_bad.append((new, olds, got))
    assert len(r202) == 22 and prov_unquoted == ["Tuyên Quang"] and not prov_bad, (prov_bad, prov_unquoted, len(r202))

    units, olds_to, report = {}, defaultdict(list), defaultdict(list)
    seen_new = set()
    for n in range(1654, 1688):
        res = resolution(str(n))
        pk = _pkey(res["province"])
        reg, cands = by_prov[pk], old_by_new[pk]
        assert reg, res["province"]
        entries = [(c["kind"], c["name"], c["from"], c["n"]) for c in res["clauses"]]
        entries += [(k, nm, [("w", k, nm, h, own)], "kept") for k, nm, h, own in res["kept"]]
        entries += [(b[0], b[1], [("w", a[0], a[1], None, False)], "renamed") for a, b in res["renamed"]]
        for kind, name, frm, clause in entries:
            code = reg.get((kind, name_key(name)))
            if code is None:  # the portal's copy splits some names ("xã Tr ầ n Phú"): equal without spaces, if unique
                near = [c for (k, _), c in reg.items() if k == kind and nospace(now[c][1]) == nospace(f"{kind} {name}")]
                code = near[0] if len(near) == 1 else None
                if code:
                    report["new_split_name_in_copy"].append(f"{res['id']} {clause}: {kind} {name}")
            if code is None:
                report["new_not_in_register"].append(f"{res['id']} {clause}: {kind} {name}")
                continue
            if code in seen_new:
                report["new_twice"].append(f"{res['id']} {clause}: {kind} {name}")
            seen_new.add(code)
            found = [match_old(u, cands) for u in frm]
            # a name the text leaves ambiguous ("xã Thạnh Quới" in Cần Thơ and in Sóc Trăng): the candidate in the
            # district of every other unit the clause names, when there is exactly one (flagged "d", not "sole")
            dists = {h[0]["district"] for h, _ in found if len(h) == 1}
            fr = []
            for u, (hits, how) in zip(frm, found):
                if len(hits) > 1 and len(dists) == 1:
                    hits, how = [c for c in hits if c["district"] in dists], "d"
                hit = hits[0] if len(hits) == 1 else None
                # matched: [code, share, how]; unmatched: [null, share, the text's type and name, its district]
                fr.append(([hit["code"], u[0]] + ([how] if how else [])) if hit else [None, u[0], f"{u[1] or ''} {u[2]}".strip(), u[3]])
                if hit:
                    olds_to[hit["code"]].append((code, u[0], how))
                    if how:
                        report[{"s": "former_spelling_differs", "d": "former_district_from_clause"}[how]].append(
                            f"{res['id']} {clause} → {kind} {name}: {u[1]} {u[2]} = {hit['name']} ({hit['district']})")
                else:
                    why = "not a commune-level unit" if how == "x" else \
                        f"{len(hits)} units of that name" if hits else "not in the register"
                    report["former_unmatched"].append(f"{res['id']} {clause} → {kind} {name}: {u[1]} {u[2]}"
                                                      f"{' (' + u[3] + ')' if u[3] else ''}: {why}")
            units[code] = {"r": n, "c": clause, "f": fr}
        tot, by_kind = res["total"]
        got = Counter(kinds[now[c][0]] for c in units if now[c][2] == next(iter({now[x][2] for x in reg.values()})))
        if tot != len(reg) or any(got.get(k, 0) != v for k, v in by_kind.items()):
            report["count_mismatch"].append(f"{res['id']}: text {tot} {by_kind}, register {len(reg)} {dict(got)}")
    missing_new = sorted(set(now) - seen_new)
    report["new_not_in_text"] = [f"{c} {now[c][1]}" for c in missing_new]

    # the official merger map's former units vs the resolution's
    omap = official_map_former()
    old_name = {o["code"]: o["name"] for o in old}
    agree = differ = 0
    for code, u in units.items():
        ours = {loose(re.sub(r"^(thị trấn|thị xã|xã|phường|huyện) ", "", old_name[f[0]] if f[0] else f[2], flags=re.I))
                for f in u["f"]}
        theirs = omap.get(code)
        theirs = theirs and {loose(t) for t in theirs}  # spelling-insensitive: Đăk/Đắk, Quy/Qui are not differences
        if theirs is None:
            continue
        if ours == theirs:
            agree += 1
        else:
            differ += 1
            report["official_map_differs"].append(f"{code} {now[code][1]}: resolution {sorted(ours - theirs)} "
                                                  f"map {sorted(theirs - ours)}")

    # each former unit → the new units it went to
    former = []
    for o in old:
        to = olds_to.get(o["code"], [])
        people = [c for c, s, _ in to if s in "wapr"]
        sole = people[0] if len(people) == 1 and all(h != "d" for *_, h in to) else None
        former.append([o["code"], o["name"], o["district"], o["prov"], [[c, s, h] if h else [c, s] for c, s, h in to], sole])
    # one copy of each district and province name: former[i][2] and [3] index into these lists
    dl, pl = sorted({f[2] for f in former}), sorted({f[3] for f in former})
    di, pi = {d: i for i, d in enumerate(dl)}, {p: i for i, p in enumerate(pl)}
    unmentioned = [f for f in former if not f[4]]
    stats = {
        "province_mergers_checked": len(r202), "province_mergers_not_quoted": prov_unquoted,
        "new_units": len(now), "new_units_in_text": len(seen_new),
        "clauses": sum(1 for u in units.values() if isinstance(u["c"], int)),
        "former_in_text": sum(len(u["f"]) for u in units.values()),
        "former_matched": sum(1 for u in units.values() for f in u["f"] if f[0]),
        "former_units_register": len(old), "former_units_mentioned": len(old) - len(unmentioned),
        "former_sole_destination": sum(1 for f in former if f[5]),
        "former_split": sum(1 for f in former if f[4] and not f[5]),
        "official_map_agrees": agree, "official_map_differs": differ,
    } | {f"report_{k}": len(v) for k, v in report.items()}
    if verbose:
        for k, v in report.items():
            print(f"  {k}: {len(v)}")
            for x in v[:15]:
                print("     ", x)
        print(" ", stats)
    compact = [[f[0], f[1], di[f[2]], pi[f[3]], f[4], f[5]] for f in former]
    return {"stats": stats, "report": dict(report), "units": units, "former": compact, "districts": dl, "provinces": pl,
            "unmentioned_by_province": Counter(f[3] for f in unmentioned)}


def build():
    r = check()
    s = r["stats"]
    assert s["new_units_in_text"] == s["new_units"] == 3321, s
    assert not r["report"].get("new_twice") and not r["report"].get("count_mismatch"), r["report"]
    write_web("former.json", {
        "version": 1, "date": "2025-07-01",
        "sources": ["nq_communes_2025", "nso_dvhc", "sapnhap_bando_official"],
        "rules": {
            "text": "Each 2025 unit's former units are read from Article 1 of its province's resolution of 16 June 2025 "
                    "(1654–1687/NQ-UBTVQH15, full texts on the Government portal); units the resolution keeps "
                    "('không thực hiện sắp xếp') or renames are their own former unit.",
            "match": "A former unit is the unit of the NSO register on 30 June 2025 with that type and name (tone-mark "
                     "placement ignored) among the former provinces of the new province, and in the district the text "
                     "names when it names one. If the text's name matches no unit or more than one, the code is null: "
                     "never guessed.",
            "shares": SHARES,
            "sole": "former[i][5] is the one 2025 unit that took the former unit's residents (shares w, a, p or r "
                    "in exactly one unit; o carries no residents); null when they were split between units or the "
                    "unit was not matched. A split unit's address decides which new unit a home is in.",
            "official_map": "The official merger map's list of former units (sapnhap.bando.com.vn) is compared by "
                            "name; differences are listed in report.official_map_differs and not used.",
        },
        "fields": {"units": "{2025 code: {r: resolution number (/NQ-UBTVQH15), c: clause of Article 1 (or 'kept', "
                             "'renamed'), f: [[former code, share, how] or [null, share, the text's type and name, "
                             "its district or null]]}}",
                   "former": "[[code, name, district (index into districts), province (index into provinces), "
                             "[[2025 code, share, how?]], sole 2025 code or null]] for every unit of the NSO register "
                             "of 30 June 2025",
                   "how": {"": "the text's name is the register's", "s": "the same name in another spelling "
                           "(Đăk/Đắk, Quy/Qui, NT/Nông trường; listed in report.former_spelling_differs)",
                           "d": "the text's name fits several units; this one is in the district of every other "
                                "unit of the clause (report.former_district_from_clause; never 'sole')"}},
        "stats": s, "report": r["report"], "units": r["units"], "former": r["former"],
        "districts": r["districts"], "provinces": r["provinces"],
    })


if __name__ == "__main__":
    check(verbose=True)
