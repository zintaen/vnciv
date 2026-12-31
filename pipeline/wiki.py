"""The wiki of the game's laws, rules and parameters (HQ, part "Quy luật").

    python3 -m pipeline.wiki [--check | --json]

pipeline/wiki.json holds only what code cannot say: titles, explanations, reasons, classes, sensible ranges. Every number is read from the
file the game itself uses, by a reference `file#name`:
    web/data/x.json#a.b[0]          a value of a data file ({v, unit, min, max} is understood)
    web/js/x.js#NAME.key[0]         a constant written as a literal
    ...#a.b{x,y}                    several values of one row, as a list
    any/file#~regular expression    its first group: a value inside a line of code or a document
A reference that finds nothing is an error: --check then ends with 1, and tests/test_wiki.py fails."""
import ast
import json
import operator
import re
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEXT = ROOT / "pipeline/wiki.json"
OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Pow: operator.pow}
UNITS = {"s": "giây", "1/s": "mỗi giây", "°": "độ", "×": "lần"}
CLASSES = ("khoa", "can-chinh", "nguoi-choi")
QUOTED = r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|`(?:\\.|[^`\\])*`'


@lru_cache(maxsize=2048)
def _read(path, mtime):
    text = (ROOT / path).read_text(encoding="utf-8")
    return (json.loads(text) if path.endswith(".json") else None), text


def _file(path):
    return _read(path, (ROOT / path).stat().st_mtime_ns)


def _cut(s, stop=",;\n"):
    """How far the expression at the start of s goes: to the first of `stop` outside brackets and strings."""
    depth, i, quoted = 0, 0, re.compile(QUOTED)
    while i < len(s):
        c = s[i]
        if c in "\"'`" and (m := quoted.match(s, i)):
            i = m.end()
            continue
        if c in "([{":
            depth += 1
        elif c in ")]}":
            if not depth:
                return i
            depth -= 1
        elif not depth and c in stop:
            return i
        i += 1
    return i


def _plain(s):
    """Comments become spaces, so that places in the text stay the same."""
    return re.sub(QUOTED + r"|/\*[\s\S]*?\*/|//[^\n]*", lambda m: m[0] if m[0][0] != "/" else re.sub(r"[^\n]", " ", m[0]), s)


def _items(s, at):
    """The parts [(key or number, text, place)] of the array or object s, which starts at `at` in the file."""
    out, i, n = [], 1, 0
    while i < len(s) - 1:
        k = _cut(s[i:], ",")
        part, key, skip = s[i:i + k], n, 0
        if s[0] == "{" and (m := re.match(r'\s*["\']?([\w-]+)["\']?\s*:', part)):
            key, skip = m[1], m.end()
        if part.strip():
            body = re.sub(r"^\s*Object\.freeze\((.*)\)\s*$", lambda m: " " * m.start(1) + m[1], part[skip:], flags=re.DOTALL)
            out.append((key, body.strip(), at + i + skip + len(body) - len(body.lstrip())))
            n += 1
        i += k + 1
    return out


def _value(s, path):
    s = s.strip()
    if s[:1] and s[:1] in "[{":
        parts = [(k, _value(v, path)) for k, v, _ in _items(s, 0)]
        return [v for _, v in parts] if s[0] == "[" else dict(parts)
    if s in ("null", "true", "false", "Infinity"):
        return {"null": None, "true": True, "false": False, "Infinity": float("inf")}[s]

    def go(n):
        if isinstance(n, ast.Constant):
            return n.value
        if isinstance(n, ast.BinOp):
            return OPS[type(n.op)](go(n.left), go(n.right))
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
            return -go(n.operand)
        if isinstance(n, ast.Name):
            return _js(path, n.id)[0]
        raise ValueError(ast.dump(n))
    try:
        return go(ast.parse(s, mode="eval").body)
    except (SyntaxError, ValueError, KeyError, TypeError):
        return None  # (a function, a call: no value to show)


def _js(path, ref):
    """A constant of a module → (value, place in the text)."""
    text, steps = _file(path)[1], re.findall(r"[\w-]+", ref)
    m = re.search(rf"^[ \t]*(?:export )?(?:const|let) (?:[^\n]*?[,;/]\s*(?:const |let )?)?{re.escape(steps[0])} = ", text, re.MULTILINE)
    if not m:
        raise KeyError(ref)
    at, s = m.end(), _plain(text[m.end():m.end() + 20000])
    if w := re.match(r"\s*(?:(?:\(|Object\.freeze\()\s*)*", s):
        at, s = at + w.end(), s[w.end():]
    s = s[:_cut(s)]
    for step in steps[1:]:
        found = [(v, p) for k, v, p in _items(s, at) if str(k) == step]
        if not found:
            raise KeyError(ref)
        s, at = found[0]
    v = _value(s, path)
    if v is None and s.strip() != "null":
        raise KeyError(f"{ref}: {s[:40]!r} is no plain value")
    return v, at


def look(ref):
    """`file#name` → {value, src, ref, line, and unit, min, max where the file itself says them}. Raises where there is none."""
    path, name = ref.split("#", 1)
    if (m := re.fullmatch(r"([^~]*)\{(.+)\}", name)):
        each = [look(f"{path}#{m[1]}.{k}") for k in m[2].split(",")]
        return {**each[0], "ref": name, "value": [o["value"] for o in each]}
    data, text = _file(path)
    out = {"src": path, "ref": name}
    if name.startswith("~"):
        m = re.search(name[1:], text, re.MULTILINE)
        if not m:
            raise KeyError(ref)
        v, at = m[1], m.start(1)
        if re.fullmatch(r"-?\d*\.?\d+(e\d+)?", v):
            v = float(v)
        out["ref"] = f"dòng có {m[0].strip()[:60]!r}"
    elif data is not None:
        v, at = data, 0
        for step in re.findall(r"[\w-]+", name):
            v = v[int(step)] if isinstance(v, list) else v[step]
            if p := re.compile(rf'"{re.escape(step)}"\s*:').search(text, at):
                at = p.start()
        if isinstance(v, dict) and "v" in v:
            out.update({k: v[k] for k in ("unit", "min", "max") if k in v})
            v = v["v"]
    else:
        v, at = _js(path, name)
    return {**out, "value": v, "line": text.count("\n", 0, at) + 1}


def shown(v):
    """As it is written in Vietnam: 1.234,5."""
    if isinstance(v, (list, tuple)):
        return " / ".join(shown(x) for x in v)
    if v is None:
        return "không"
    if isinstance(v, bool):
        return "có" if v else "không"
    if isinstance(v, str):
        say = _file(TEXT.relative_to(ROOT).as_posix())[0]["words"]
        if m := re.fullmatch(r"(\d{4})-(\d\d)-(\d\d)", v):
            return f"{int(m[3])}/{int(m[2])}/{m[1]}"
        return ", ".join(say[w] for w in v.split()) if all(w in say for w in v.split()) else v
    if v == float("inf"):
        return "không giới hạn"
    r = round(v, 3) if abs(v) >= 0.01 else float(f"{v:.2g}")
    return f"{r:,.6f}".rstrip("0").rstrip(".").translate(str.maketrans(",.", ".,"))


def _times(v, k):
    return [_times(x, k) for x in v] if isinstance(v, list) else round(v * k, 1 if abs(v * k) >= 10 else 3) if isinstance(v, (int, float)) and not isinstance(v, bool) else v


def _finite(v):
    """no limit is null: JSON has no infinity, and a browser refuses the whole file for one"""
    return [_finite(x) for x in v] if isinstance(v, list) else None if v == float("inf") else v


def _val(row, errors, where):
    """[label, ref, unit, factor] → one value as HQ shows it."""
    label, ref, unit, k = (list(row) + [None] * 3)[:4]
    try:
        o = look(ref)
    except (KeyError, IndexError, OSError, ValueError, TypeError) as e:
        errors.append(f"{where}: {ref}: {type(e).__name__} {e}")
        return None
    v = _times(o["value"], k) if k else o["value"]
    if isinstance(v, dict):
        errors.append(f"{where}: {ref}: a table, name one of its values")
        return None
    if k:
        o.update({x: _times(o[x], k) for x in ("min", "max") if x in o})
    own = UNITS.get(o.get("unit"), o.pop("unit", ""))
    unit, text = own if unit is None else unit, shown(v)
    if unit == "m/s" and isinstance(v, (int, float)) and v >= 1:
        unit = f"m/s (khoảng {round(v * 3.6)} km/h)"
    return {**o, **({"k": k} if k else {}), "label": label, "value": _finite(v), "shown": text, "unit": unit}


def _entry(e, errors):
    vals = [x for x in (_val(r, errors, e["id"]) for r in e.get("v", [])) if x]
    rng = None
    if e["class"] == "can-chinh":
        first = vals[0] if vals else {}
        lo, hi = e.get("range") or (first.get("min"), first.get("max"))
        rng = {"min": lo, "max": hi, "depends": e.get("depends", ""), "in": "data" if first.get("src", "").endswith(".json") else "code"}
    return {"id": e["id"], "topic": e["topic"], "title": e["title"], "text": e.get("text", ""), "class": e["class"], "values": vals, "range": rng,
            **{k: e.get(k, "") for k in ("why", "source", "by")}, "tests": e.get("tests", []), "docs": e.get("docs", [])}


def _laws(titles):
    """data/law/traffic.json already says each rule in Vietnamese: one entry a rule."""
    path = "web/data/law/traffic.json"
    law = _file(path)[0]
    src = {s["id"]: s["title"] for s in law["sources"]}
    for r in law["rules"]:
        cites = [f"{src.get(a, a)}, mục {b}" if b != "?" else src.get(a, a) for a, _, b in (x.partition(":") for x in r["src"])]
        says = r["says"]
        yield {"id": "luat-" + r["id"].replace("_", "-"), "topic": "luat-giao-thong", "title": titles.get(r["id"]) or re.split(r"[.;:,]", says)[0],
               "text": f"{says} Áp dụng cho: {r['who']}. Máy đếm lỗi khi: {r['check']}" + (f" Phần game tự đặt: {r['ours']}" if r.get("ours") else ""),
               "class": "khoa", "why": "Người và xe trong game theo luật như ngoài đời.", "source": "; ".join(cites), "by": "Pháp luật Việt Nam",
               "tests": ["tests/test_law_count.py", "web/js/core/law.test.mjs"], "docs": [path]}


def _tables(tables, errors):
    """The tables of wiki.json: one entry for each row of a data file or of a table in a module, with the labels given once."""
    for t in tables:
        rows = look(t["of"])["value"]
        for key, row in rows.items():
            if not isinstance(row, dict):
                continue
            title = t.get("titles", {}).get(key) or row.get("name")
            if not title:
                errors.append(f"{t['id']}: {t['of']}.{key} has no Vietnamese title")
                continue
            yield {**{k: x for k, x in t.items() if k not in ("of", "titles", "fields")}, "id": f"{t['id']}-{key.lower().replace('_', '-')}",
                   "title": t["title"].replace("*", title), "v": [[label, f"{t['of']}.{key}.{f}", *rest] for f, label, *rest in t["fields"] if row.get(f) is not None]}


def technical(used):
    """Named numbers of web/js that no entry shows, counted by file."""
    files, total, listed = {}, 0, 0
    for p in sorted((ROOT / "web/js").rglob("*.js")):
        rel = p.relative_to(ROOT).as_posix()
        if "/vendor/" in rel:
            continue
        for line in re.findall(r"^[ \t]*(?:export )?const [^\n]*", _file(rel)[1], re.MULTILINE):
            for name in re.findall(r"(?:const |[,;] ?)([A-Z][A-Z0-9_]*) = -?\.?\d", line):
                total += 1
                if (rel, name) in used:
                    listed += 1
                else:
                    files[rel] = files.get(rel, 0) + 1
    return {"total": total, "listed": listed, "files": [{"file": f, "count": n} for f, n in sorted(files.items(), key=lambda x: -x[1])]}


def build():
    """Everything HQ shows, read afresh from the game's files."""
    W, errors = json.loads(TEXT.read_text(encoding="utf-8")), []
    entries = [_entry(e, errors) for e in [*W["entries"], *_tables(W["tables"], errors), *_laws(W["law_titles"])]]
    conflicts = []
    for c in W["conflicts"]:
        got = [_val(p, errors, "conflict " + c["title"]) for p in c["places"]]
        conflicts.append({"id": c["id"], "title": c["title"], "text": c["text"], "say": c.get("say", []), "places": [{k: x[k] for k in ("label", "shown", "unit", "src", "line")} for x in got if x]})
    ids, topics = [e["id"] for e in entries], [t["id"] for t in W["topics"]]
    errors += [f"{i}: twice" for i in sorted({i for i in ids if ids.count(i) > 1})]
    for e in entries:
        errors += [f"{e['id']}: no such file {f}" for f in e["tests"] + e["docs"] if not (ROOT / f).exists()]
        if e["class"] not in CLASSES or e["topic"] not in topics or not re.fullmatch(r"[a-z0-9-]+", e["id"]):
            errors.append(f"{e['id']}: class, topic or id is wrong")
        if e["class"] == "can-chinh" and (not e["values"] or None in (e["range"]["min"], e["range"]["max"]) or not e["range"]["depends"]):
            errors.append(f"{e['id']}: adjustable, but without a value, a range or what depends on it")
    used = {(v["src"], re.split(r"[.\[]", v["ref"])[0]) for e in entries for v in e["values"]}
    return {"topics": [{**t, "count": sum(e["topic"] == t["id"] for e in entries)} for t in W["topics"]], "entries": entries, "classes": W["classes"],
            "technical": technical(used), "conflicts": conflicts, "proposal": W["proposal"], "errors": errors}


def main(argv):
    b = build()
    if "--json" in argv:
        print(json.dumps(b, ensure_ascii=False, indent=1))
        return 0
    for t in b["topics"]:
        n = [sum(e["topic"] == t["id"] and e["class"] == c for e in b["entries"]) for c in CLASSES]
        print(f"{t['count']:4}  {t['title']}  (khoá {n[0]}, cân chỉnh {n[1]}, người chơi {n[2]})")
    k = b["technical"]
    print(f"{len(b['entries'])} mục, {len(b['conflicts'])} chỗ mâu thuẫn; hằng số trong mã: {k['total']}, có trong mục {k['listed']}, còn lại {k['total'] - k['listed']} ở {len(k['files'])} tệp")
    for e in b["errors"]:
        print("LỖI", e)
    return 1 if b["errors"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
