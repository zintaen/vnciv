"""What the sources say every part of every kit model is made of → data/part_materials.json `models`: {model: {why: parts}}.
why: the look the part is given (vnkit_lib.py MAT, `looks`) or the rule of `evidence` that names its material:
  "function: colour text"  a part added there with that colour, followed up through helpers that are handed their colour
  "band NAME"              the band of a trim sheet it wears;  "flutter": it moves in the wind;  "function": all that helper adds
"#": nothing says it. Again after a model is added or changed; tests/test_materials.py reads it.
  sh tools/heavy.sh blender -b --factory-startup -P tools/blender/part_looks.py [-- list]   (list: what nothing says, to stdout)
The landmarks are not built here: kit.json `materials` names their surfaces."""
import ast
import collections
import json
import os
import sys

B = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, B)
import vnkit_lib as L  # noqa: E402

OUT, seen, add, src, left = os.path.join(B, "../../data/part_materials.json"), {}, L.Asset.add, {}, collections.Counter()
D = json.load(open(OUT, encoding="utf-8")); LOOK, EV = D["looks"], D["evidence"]


def source(f):
    if f not in src:
        t = open(os.path.join(B, f), encoding="utf-8").read(); T = ast.parse(t); defs = collections.defaultdict(list)
        for n in ast.walk(T):
            if isinstance(n, ast.FunctionDef):
                defs[n.name].append(min([n.lineno, *(d.lineno for d in n.decorator_list)]))
        src[f] = t, [n for n in ast.walk(T) if isinstance(n, ast.Call)], defs
    return src[f]


def said(fr):
    """(function, the text of its colour) for the call a frame is in, up through the helpers that were handed the colour."""
    want, name = "col", "add"
    while fr and fr.f_code.co_name != "<module>":
        c = fr.f_code; f = os.path.basename(c.co_filename).split(":")[0]; t, calls, defs = source(f)
        at = defs.get(c.co_name, [c.co_firstlineno]); ln = fr.f_lineno + (0 if c.co_firstlineno in at else at[0] - c.co_firstlineno)  # (a file compiled in sections counts its lines anew)
        hit = [n for n in calls if n.lineno <= ln <= n.end_lineno and (n.func.attr if isinstance(n.func, ast.Attribute) else getattr(n.func, "id", "")) == name]
        if not hit:
            return
        n = min(hit, key=lambda n: (n.end_lineno - n.lineno, n.col_offset)); q = {k.arg: k.value for k in n.keywords}.get(want)
        if q is None:
            i = said.where; q = n.args[i] if i < len(n.args) else None
        if q is None:  # (left to the helper's own default)
            return
        text = " ".join(ast.get_source_segment(t, q).split()); yield c.co_name, text
        own = c.co_varnames[:c.co_argcount + c.co_kwonlyargcount]
        if text not in own:
            return
        want, name = text, c.co_name; said.where = own.index(text) - (own[0] == "self"); fr = fr.f_back


def note(self, part, col, *a, **k):
    b = k.get("trim"); b = b.get("band") if isinstance(b, dict) else b; said.where = 1; ways = [f"{f}: {t}" for f, t in said(sys._getframe(1))]
    fns, fr = [], sys._getframe(1)
    while fr and fr.f_code.co_name != "<module>":
        fns.append(fr.f_code.co_name); fr = fr.f_back
    why = col if LOOK.get(col) else next((w for w in (*ways, f"band {b}", "flutter" * (k.get("flutter") is not None), *fns) if w in EV), None)
    if not why:
        why = col if col in LOOK else "#"; left[f"{ways[-1] if ways else fns[:3]}   [{self.name}] {col if col in LOOK else ''} {b or ''}"] += 1
    n = seen.setdefault(self.name, {}); n[why] = n.get(why, 0) + 1
    return add(self, part, col, *a, **k)


L.Asset.add = note
for f, end in (("vnkit.py", "main()"), ("vnkit_v.py", "build()"), ("vnkit_n.py", "build()"), ("vnkit_d.py", "build()"), ("vnkit_sig.py", "build()")):
    code = open(os.path.join(B, f)).read(); ns = {"__name__": "looks", "__file__": os.path.join(B, f)}
    exec(compile(code[:code.rindex(end)], f, "exec"), ns)  # (all of it but its last line, which builds and writes)
    for fn, name, pack, kw in ns["REG"]:
        if name not in seen:
            fn(ns["Asset"](name, pack, **kw))
if "list" in sys.argv:
    print("\n".join(f"LEFT {n:5} {k}" for k, n in left.most_common()))
D["models"] = {m: dict(sorted(seen[m].items())) for m in sorted(seen)}
rows = ",\n".join(f"  {json.dumps(m)}: {json.dumps(v, ensure_ascii=False)}" for m, v in D["models"].items())
head = json.dumps({k: v for k, v in D.items() if k != "models"}, ensure_ascii=False, indent=1)[:-2]
open(OUT, "w", encoding="utf-8").write(f'{head},\n "models": {{\n{rows}\n }}\n}}\n')
print(len(seen), "models")
