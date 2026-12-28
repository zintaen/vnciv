"""Hand edits: one rule for every kind of entity.

What a tool generates and what a person set by hand are separate files. A hand edit wins, a value nobody set falls back
to the generated one, and no rebuild writes an edits file:

  web/assets/game/vehicles/edits.json   the catalog vehicles, laid over manifest.json by tools/blender/vehicles/fit.py
  web/assets/game/edits.json            "kit" (over packs/, by tools/kitpacks.py) and "char" (over chars.json, by this module)

Both have one shape: {"fields": {type: {field: rule}}, "parts": {part: type}, <section>: {id: {part: {field: value}}}}.
A rule is {"min", "max", "unit"}, {"values"}, {"pattern"}, {"colors": how many} or {"chars"} (a text of at most so many), or {"schema": true}
(the entity catalog's schema checks it). The generated file carries the merged value, and under "base" the value the
edit covers, so an edit can be taken back and a merged file can be read as its generator wrote it.

    python -m pipeline.edits        # lay the people's edits over chars.json (tools/regen.py runs it)"""
from __future__ import annotations

import datetime as dt
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GAME = "web/assets/game"
EDITS = f"{GAME}/edits.json"
VEHICLES = f"{GAME}/vehicles/edits.json"
CHARS = f"{GAME}/chars/chars.json"
HISTORY = "data/entity-history.jsonl"
DROP = object()  # "back to the generated value"


def dumps(v, pad=0) -> str:
    """JSON with one short dict a line: an entity's edit is one line of a diff."""
    s = json.dumps(v, ensure_ascii=False)
    if not isinstance(v, dict) or not v or (pad and len(s) + pad < 170):
        return s
    rows = (f"{' ' * (pad + 1)}{json.dumps(k, ensure_ascii=False)}: {dumps(x, pad + 1)}" for k, x in v.items())
    return "{\n" + ",\n".join(rows) + f"\n{' ' * pad}}}" + ("" if pad else "\n")


def load(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8")) if Path(path).exists() else {"fields": {}, "parts": {}}


def rule(doc: dict, part: str, field: str) -> dict:
    try:
        return doc["fields"][doc["parts"][part]][field]
    except KeyError:
        raise ValueError(f"không có giá trị {part}.{field} để chỉnh") from None


def check(doc: dict, part: str, field: str, v, section: str = ""):
    """v as it may be saved for part.field, else ValueError (in Vietnamese: the asset manager shows it)."""
    r = rule(doc, part, field)
    if r.get("for") and section and r["for"] != section:
        raise ValueError(f"{part}.{field} chỉ dùng cho {'cả loại xe' if r['for'] == 'kinds' else 'từng xe'}")
    name = f"{doc.get('names', {}).get(part, part)}, {r.get('vi', field)}"
    if "values" in r:
        good, want = any(v == x and type(v) is type(x) for x in r["values"]), "một trong: " + ", ".join(map(str, r["values"]))
    elif "pattern" in r:
        good, want = isinstance(v, str) and re.fullmatch(r["pattern"], v), r.get("note", r["pattern"])
    elif "colors" in r:
        good, want = isinstance(v, list) and len(v) == r["colors"] and all(isinstance(x, str) and re.fullmatch("#[0-9a-fA-F]{6}", x) for x in v), f"{r['colors']} màu #rrggbb"
    elif "chars" in r:
        good = v is None and r.get("null") or isinstance(v, str) and 0 < len(v.strip()) <= r["chars"] and v.isprintable()
        want = f"chữ, không quá {r['chars']} ký tự"
    elif "min" in r:
        good = isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and r["min"] <= v <= r["max"]
        want = f"từ {r['min']} đến {r['max']} {r.get('unit', '')}".strip()
    else:
        good, want = r.get("schema"), ""
    if not good:
        raise ValueError(f"{name}: {v!r} ngoài khoảng cho phép ({want})")
    return v


def check_all(doc: dict, *sections: str) -> dict:
    for s in sections:
        for eid, e in doc.get(s, {}).items():
            for part, vals in e.items():
                for f, v in vals.items():
                    try:
                        check(doc, part, f, v, s)
                    except ValueError as err:
                        raise ValueError(f"{eid}: {err}") from None
    return doc


def put(doc: dict, section: str, eid: str, changes: dict) -> list[dict]:
    """{part: {field: value, or DROP = back to the generated one}, or DROP = the whole part} into the doc; returns what
    changed, as history rows."""
    sec = doc.setdefault(section, {})
    mine, rows = sec.setdefault(eid, {}), []
    for part, vals in changes.items():
        for f, v in (dict.fromkeys(mine.get(part, {}), DROP) if vals is DROP else vals).items():
            old = mine.get(part, {}).get(f, DROP)
            if v is not DROP:
                check(doc, part, f, v, section)
                mine.setdefault(part, {})[f] = v
            elif old is not DROP:
                del mine[part][f]
            if (v is DROP) != (old is DROP) or v is not DROP and v != old:
                rows.append({"id": f"{section}/{eid}", "part": part, "field": f,
                             **({} if old is DROP else {"from": old}), **({} if v is DROP else {"to": v})})
        if not mine.get(part):
            mine.pop(part, None)
    if not mine:
        del sec[eid]
    return rows


def record(root: Path, rows: list[dict]):
    """When and what, never who. A row without "from" was the generated value; without "to" it is that again."""
    if rows:
        path = root / HISTORY
        path.parent.mkdir(parents=True, exist_ok=True)
        t = dt.datetime.now().astimezone().isoformat(timespec="seconds")
        with open(path, "a", encoding="utf-8") as f:
            f.writelines(json.dumps({"t": t, **r}, ensure_ascii=False) + "\n" for r in rows)


def history(root: Path, eid: str, most: int = 60) -> list[dict]:
    path = root / HISTORY
    if not path.exists():
        return []
    rows = [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    return [r for r in rows if r["id"] == eid][: -most - 1 : -1]


# --- kit and char records: a part "life" lies in the record's `life`, every other part at its top ----------------------
def strip(entry: dict) -> dict:
    """The entry as its generator wrote it."""
    base = entry.pop("base", None) or {}
    for k, old in base.items():
        part, f = k.split(".", 1)
        at = entry.setdefault("life", {}) if part == "life" else entry
        if old:
            at[f] = old[0]
        else:
            at.pop(f, None)
    if base and entry.get("life") == {}:
        del entry["life"]
    return entry


def overlay(entry: dict, edit: dict | None) -> dict:
    """The entry with its hand edit; "base" keeps [the generated value], or [] where there was none."""
    strip(entry)
    base = {}
    for part, vals in (edit or {}).items():
        at = entry.setdefault("life", {}) if part == "life" else entry
        for f, v in vals.items():
            base[f"{part}.{f}"] = [at[f]] if f in at else []
            at[f] = v
    if entry.get("k") and "look.k" in base:  # (a size set by hand: assets.js scales the model by k as it loads)
        for f in ("size", "min"):
            base[f"look.{f}"] = [entry[f]]
            entry[f] = [round(x * entry["k"], 3) for x in entry[f]]
    if base:
        entry["base"] = base
    return entry


def overlay_all(entries: dict, edits: dict) -> dict:
    lost = sorted(set(edits) - set(entries))
    if lost:
        raise SystemExit(f"edits.json: no such entity: {lost[:5]}")
    for name, e in entries.items():
        overlay(e, edits.get(name))
    return entries


def apply_chars(root: Path = ROOT) -> bool:
    path, doc = root / CHARS, check_all(load(root / EDITS), "kit", "char")
    old = path.read_text(encoding="utf-8")
    man = json.loads(old)
    overlay_all(man["characters"], doc.get("char", {}))
    new = json.dumps(man, indent=1, ensure_ascii=False) + "\n"
    if new.strip() != old.strip():
        path.write_text(new, encoding="utf-8")
        return True
    return False


if __name__ == "__main__":
    print("people's edits: " + ("chars.json rewritten" if apply_chars() else "chars.json is up to date"))
