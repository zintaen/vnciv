"""What a machine can say of a handed-in model recipe before anything of it runs: tools/blender/recipes/NAME/recipe.py and figures.json, read as text.

    python3 -m pipeline.model_gate NAME        your own recipe, before you hand it in

What the two files hold: tools/blender/README.md, "A recipe from outside". The review of a contribution (pipeline/review.py) asks the same. No list of
forbidden words holds against somebody determined: that is why a stranger's recipe runs only in the closed sandbox of tools/review_box.py."""
import ast
import io
import json
import re
import sys
import tokenize
from pathlib import Path

from . import model_states
from .model_standard import CLOSED
from .say import say
from .street.check import ODD, ROOT, strings

FOLDER = "tools/blender/recipes/"
MOST = {"recipe.py": 500_000, "figures.json": 200_000}  # bytes
NUMBERS = 20_000  # in one recipe (two vehicles in vehicles/bodies.py have 3,600 together): more is a copied mesh, not a drawing
LONG = 2_000  # signs without a space: packed data
MAY = {"__future__", "bmesh", "bpy", "collections", "dataclasses", "functools", "heapq", "itertools", "json", "math", "mathutils", "numpy", "pathlib", "random", "re", "struct", "sys", "typing", "PIL"}
NEVER = {"eval", "exec", "compile", "__import__", "globals", "locals", "vars", "breakpoint", "input", "delattr", "setattr"}
FREE = re.compile(r"CC0|public domain|phạm vi công cộng|MIT|(CC[ -]BY(-SA)?|ODbL)([ -][0-9.]+)?|chỉ lấy số đo", re.I)  # "only figures were taken": a fact has no licence
PHONE = re.compile(r"(?<![\d.,])(?:\+?84|0)[ .\-]?[1-9](?:[ .\-]?\d){7,9}(?!\d)|\d{10,}")  # (street/check.py's is stricter: here "2018 (4425 x 1730" is a size)
WAIT = {k: "Chưa mở: đang chờ duyệt mẫu chuẩn." for k in ("thing", "plant", "house", "vehicle", "wear")}  # the one switch for models: a kind is opened by taking it out here, then `python3 -m pipeline catalogue`
OPEN = tuple(k for k in ("thing", "plant", "house", "vehicle", "wear") if k not in WAIT)  # what a recipe from outside can be: all but bodies, faces, skeletons and animals (catalogue.NOTES)
LOOK = re.compile(r"google\.[a-z.]+/maps|maps\.google\.|earth\.google\.|goo\.gl/", re.I)
MAIL = re.compile(r"[\w.+-]+@[\w-]+\.[a-z]{2,}", re.I)
MESHES = re.compile(r"sketchfab|turbosquid|cgtrader|thingiverse|3dwarehouse|free3d|artstation", re.I)


def shut(cls=None):
    """The sentence for a class of model nobody from outside can take on yet, else "". While no class is open it is the answer for every model."""
    return WAIT.get(cls) or ("" if OPEN else next(iter(WAIT.values())))


def words(text, where):
    """What a text for everybody may not hold"""
    return [f"{where}: {w}" for w, bad in (("có số điện thoại hoặc dãy số dài như số điện thoại", PHONE.search(text)), ("có địa chỉ thư", MAIL.search(text)), ("có ký tự ẩn hoặc thẻ mã", ODD.search(re.sub(r"https://", "", text)))) if bad]


def code(text, own=()):
    """What a recipe does that no recipe needs. own: names of the project's own modules it may load"""
    try:
        T = ast.parse(text)
    except (SyntaxError, ValueError, RecursionError, MemoryError) as e:
        return [f"recipe.py: không đọc được như mã Python (dòng {getattr(e, 'lineno', None) or '?'})"]
    E, numbers = set(), 0
    for n in ast.walk(T):
        names = [a.name for a in n.names] if isinstance(n, ast.Import) else [n.module or ""] if isinstance(n, ast.ImportFrom) else []
        E |= {f"nạp {m or 'mô-đun bên cạnh'}, thứ một công thức mẫu không cần" for m in names if m.split(".")[0] not in MAY | set(own)}
        if isinstance(n, ast.Name) and n.id in NEVER:
            E.add(f"dùng {n.id}")
        if isinstance(n, ast.Attribute) and (n.attr.startswith("__") or n.attr in ("modules", "driver_namespace", "script", "text")):
            E.add(f"dùng .{n.attr}")
        if isinstance(n, ast.Constant):
            numbers += isinstance(n.value, (int, float)) and not isinstance(n.value, bool)
            if isinstance(n.value, (str, bytes)) and any(len(w) > LONG for w in n.value.split()):
                E.add("giấu một khối dữ liệu dài trong chữ")
    if numbers > NUMBERS:
        E.add(f"có {numbers:,} con số gõ sẵn (nhiều nhất {NUMBERS:,}): đó là lưới chép lại, không phải công thức vẽ".replace(",", "."))
    if all(isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant) for n in T.body):
        E.add("còn trống, chưa có công thức")
    return [f"recipe.py: {e}" for e in sorted(E)]


def texts(code):
    """The strings and comments of a program, one by one"""
    try:
        return [k.string for k in tokenize.generate_tokens(io.StringIO(code).readline) if tokenize.tok_name[k.type].endswith(("STRING", "STRING_MIDDLE", "COMMENT"))]
    except (tokenize.TokenError, SyntaxError):  # (code() says that it cannot be read)
        return []


def figures(F):
    if not isinstance(F, dict):
        return ["figures.json: không phải một bảng JSON"]
    E = [f"chưa ghi {vi}" for k, vi in (("key", "mã mẫu (key)"), ("vi", "tên tiếng Việt (vi)")) if not str(F.get(k) or "").strip()]
    C = {k["id"]: model_states.cls_of(k) for k in model_states.table()["kinds"] if k["match"] != "^$"}
    if no := shut(C.get(str(F.get("kind")))):
        E.append(no)
    elif not F.get("replaces") and F.get("kind") not in (K := [k for k, c in C.items() if c in OPEN]):
        E.append(f"chưa ghi loại (kind): một trong {', '.join(K)}")
    S = F.get("sources")
    if not isinstance(S, list) or not S:
        E.append("chưa ghi nguồn nào (sources): mỗi số đo lấy từ đâu")
    for i, s in enumerate(S if isinstance(S, list) else [], 1):
        s = s if isinstance(s, dict) else {}
        E += [f"nguồn {i} chưa ghi {vi}" for k, vi in (("for", "dùng cho số đo nào (for)"), ("title", "tên trang hoặc tài liệu (title)"), ("licence", "giấy phép (licence)")) if not str(s.get(k) or "").strip()]
        link, lic = str(s.get("link") or ""), str(s.get("licence") or "").strip()
        if link and not re.fullmatch(r"https://[^\s\"'<>]{4,500}", link):
            E.append(f"nguồn {i}: địa chỉ phải bắt đầu bằng https://")
        if CLOSED.search(json.dumps(s)):
            E.append(f"nguồn {i} dẫn thẳng tới hình hay khối 3D của Google: ghi địa chỉ trang đã xem")
        if LOOK.search(link) and lic.lower() != "chỉ lấy số đo":
            E.append(f"nguồn {i} là trang bản đồ của Google: giấy phép phải ghi \"chỉ lấy số đo\"")
        if lic and not FREE.fullmatch(lic):
            E.append(f"nguồn {i}: giấy phép \"{lic[:60]}\" không cho dùng lại ở đây; được: CC0, CC BY, CC BY-SA, MIT, ODbL, hoặc \"chỉ lấy số đo\" khi chỉ đọc kích thước")
        if MESHES.search(link) and lic.lower() == "chỉ lấy số đo":
            E.append(f"nguồn {i} là trang mẫu 3D: phải ghi giấy phép của chính mẫu đó")
    return [f"figures.json: {e}" for e in E]


def problems(files):
    """files: {"recipe.py": bytes, "figures.json": bytes} -> [what is to be put right], in Vietnamese; nothing of them is run"""
    E, T = [], {}
    for n, most in MOST.items():
        b = files.get(n)
        if b is None:
            E.append(f"thiếu {n}")
        elif len(b) > most:
            E.append(f"{n}: nặng {len(b) // 1000} kB, nhiều nhất {most // 1000} kB")
        else:
            try:
                T[n] = b.decode("utf-8")
            except UnicodeDecodeError:
                E.append(f"{n}: không phải chữ UTF-8")
    if "recipe.py" in T:
        own = {p.stem for p in (ROOT / "tools/blender").rglob("*.py") if "recipes" not in p.parts}
        E += code(T["recipe.py"], own) + sorted({e for s in texts(T["recipe.py"]) for e in words(s, "recipe.py") if "ký tự" not in e})
        if re.search(r"[\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]", T["recipe.py"]):
            E.append("recipe.py: có ký tự ẩn")
    if "figures.json" in T:
        try:
            F = json.loads(T["figures.json"])
        except (ValueError, RecursionError):
            return [*E, "figures.json: không đọc được"]
        E += figures(F)
        if isinstance(F, dict):
            E += sorted({e for s in strings({k: v for k, v in F.items() if k != "sources"}) for e in words(s, "figures.json")})
            E += sorted({e for s in F.get("sources") or [] if isinstance(s, dict) for k, v in s.items() if k != "link" and isinstance(v, str) for e in words(v, "figures.json")})
    return E


def main(a):
    if len(a) != 1 or not re.fullmatch(r"[a-z][a-z0-9_]{2,63}", a[0]):
        print(__doc__)
        return 2
    d = ROOT / FOLDER / a[0]
    E = problems({n: (d / n).read_bytes() for n in MOST if (d / n).is_file()})
    print("\n".join("  NO " + e for e in E) or say(f"Bước 1 trên 3 đạt: hai tệp đủ và đúng.\nTiếp, dựng thử: python3 tools/blender/build_recipe.py {a[0]}", f"Step 1 of 3 passed: both files are complete.\nNext, build it: python3 tools/blender/build_recipe.py {a[0]}"))
    return bool(E)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
