"""Refresh the <link rel="modulepreload"> block in web/index.html: every module main.js imports statically (the whole
tree), plus the modules main.js awaits through a literal import("…") before its first frame. Without the hints the
browser finds the tree one level at a time (5-6 round trips before the map data is even asked for).
For the unbundled source (the deployed build writes its own block, tools/build.py); run it after changing main.js's imports:
    python3 tools/preload.py"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
STATIC = re.compile(r"""^\s*(?:import|export)\s[^;]*?\bfrom\s*["'](\.[^"']+)["']|^\s*import\s*["'](\.[^"']+)["']""", re.M | re.S)
DYNAMIC = re.compile(r"""import\(\s*["'](\.[^"']+)["']\s*\)""")
START, END = "<!-- modulepreload:start (tools/preload.py) -->", "<!-- modulepreload:end -->"


def closure(entry):
    seen, todo = [], [entry]
    while todo:
        f = todo.pop(0)
        if f in seen or not f.exists():
            continue
        seen.append(f)
        src = f.read_text()
        deps = [a or b for a, b in STATIC.findall(src)]
        if f == entry:
            deps += DYNAMIC.findall(src)  # main.js's own literal dynamic imports (render/snapshot.js)
        todo += [(f.parent / d).resolve() for d in deps]
    return seen


def block():
    mods = closure((WEB / "js" / "main.js").resolve())
    return "\n".join(f'  <link rel="modulepreload" href="{m.relative_to(WEB).as_posix()}">' for m in mods)


def main():
    p = WEB / "index.html"
    html = p.read_text()
    i, j = html.index(START), html.index(END)
    new = html[: i + len(START)] + "\n" + block() + "\n  " + html[j:]
    if new != html:
        p.write_text(new)
    print(f"index.html: {block().count(chr(10)) + 1} modulepreload hints")


if __name__ == "__main__":
    main()
