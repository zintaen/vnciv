"""Production build of the site (CI only; development serves web/ unbundled, as `pipeline serve` and tools/regress.py do).

    python3 tools/build.py [out]          # web/ → dist/ (default), needs node (npx fetches the pinned esbuild)

What it does, on a copy of web/ (web/ itself is never changed):
  * JS: esbuild bundles and minifies js/main.js with code splitting. Every extension (js/ext/<name>/index.js) and the
    two parts of the Vietnamese dictionary (js/i18n/vi-core.js, vi-more.js) are entries, at their source paths, so the extensions still load lazily
    (ext/index.js's import(spec) is rewritten to literal imports esbuild can follow) and their
    new URL("../../../css/x.css", import.meta.url) still resolve. i18n.js imports the first-screen dictionary only when
    the language is Vietnamese (a top-level await; English loads none; vi-more.js comes from loadMore() after the first
    frame). Module workers (new Worker(new URL(…))) and the early js/app/boot.js are built standalone; boot.js also asks
    for js/i18n/vi-core.js early when the page will be in Vietnamese. No source maps are written (nothing to leak).
  * CSS: every stylesheet is minified; the ones index.html links (style, donate, embed) are inlined into <style>
    (CSP style-src already allows inline styles; their url(../x) become url(x)), so nothing blocks the first paint and
    nothing flashes unstyled.
  * index.html's modulepreload block lists main.js and the chunks it imports statically (sw.js precaches the shell
    from index.html's links, so it follows by itself). web/dev and data/lenses.json are left out.
The build fails if a bundled module that is not an entry uses import.meta.url (it would resolve against a chunk), or
if embed.js no longer runs before i18n.js reads the saved language.
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.licences import NOT_SHIPPED  # noqa: E402  (data files left out of the site)

ESBUILD = ["npx", "--yes", "esbuild@0.28.2"]
ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
START, END = "<!-- modulepreload:start (tools/preload.py) -->", "<!-- modulepreload:end -->"
INLINE_CSS = ["style", "donate", "embed"]
# Same rule as i18n.js detect() after app/embed.js (an embed ignores the saved language): only a hint, so a mismatch
# costs one wasted download or one round trip, never a wrong language.
VI_HINT = """
try {
  const q = new URLSearchParams(location.search);
  let l = q.get("lang");
  if (l !== "vi" && l !== "en") l = q.get("embed") === "1" ? "vi" : localStorage.getItem("vnciv-lang");
  if (l !== "en") document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", href: "js/i18n/vi-core.js" }));
} catch { /* storage blocked: i18n.js still imports the dictionary */ }
"""


def sub_once(text, old, new, what):
    if text.count(old) != 1:
        raise SystemExit(f"build: {what}: expected exactly one {old!r}; update tools/build.py")
    return text.replace(old, new)


def stage(src):
    """Patch the staged copy of web/js so esbuild can split it (the source keeps its dev-friendly form)."""
    p = src / "ext/index.js"
    s = p.read_text()
    m = re.search(r"export const MODULES = \[(.*?)\];", (src / "ext/list.js").read_text(), re.S)  # (generated: tools/regen.py)
    specs = [x for x in re.findall(r'"(\./[^"]+)"', m.group(1)) if (p.parent / x).exists()]
    cases = "".join(f'\n    case "{x}": return import("{x}");' for x in specs)
    s = sub_once(s, "import(spec)", "__ext(spec)", "ext/index.js")
    s += f'\nfunction __ext(s) {{\n  switch (s) {{{cases}\n    default: return Promise.reject(new Error("not in this build"));\n  }}\n}}\n'
    p.write_text(s)
    p = src / "i18n.js"
    s = p.read_text()
    # esbuild keeps dependency order across chunks but not the order of sibling imports: make embed.js (which swaps
    # localStorage in an embed) a dependency of i18n.js, so it runs before detect() reads the saved language
    s = sub_once(s, 'import { FILES, merge } from "./i18n/vi-core.js";\n', 'import "./app/embed.js";\n', "i18n.js")
    s = sub_once(s, "export const lang = detect();\n", "export const lang = detect();\n"
                 'const { FILES, merge } = lang === "vi" ? await import("./i18n/vi-core.js") : { FILES: {}, merge: null };\n',
                 "i18n.js")
    p.write_text(s)
    (src / "boot.entry.js").write_text('import "./app/boot.js";\n' + VI_HINT)
    return [f"ext/{x[2:]}" for x in specs]


def esbuild(cwd, *args):
    subprocess.run([*ESBUILD, *args, "--minify", "--charset=utf8", "--legal-comments=none", "--log-level=warning"], cwd=cwd, check=True)


def eval_order(meta, entry):
    """Output files in the order the browser evaluates them (post-order over static imports)."""
    seen, order = set(), []

    def visit(f):
        if f in seen:
            return
        seen.add(f)
        for i in meta["outputs"][f]["imports"]:
            if i["kind"] == "import-statement":
                visit(i["path"])
        order.append(f)
    visit(entry)
    return order


def bundle(out, js_out="js"):
    """Build web/js into out/<js_out>; returns the metafile (paths relative to out)."""
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "js"
        shutil.copytree(WEB / "js", src, ignore=shutil.ignore_patterns("*.test.mjs", "*.test.js"))
        exts = stage(src)
        dest = (out / js_out).resolve()
        entries = ["main.js", "i18n/vi-core.js", "i18n/vi-more.js", *exts]
        esbuild(src, *entries, "--bundle", "--splitting", "--format=esm", f"--outdir={dest}", "--outbase=.",
                "--entry-names=[dir]/[name]", "--chunk-names=chunks/[name]-[hash]", f"--metafile={tmp}/meta.json")
        meta = json.loads(Path(tmp, "meta.json").read_text())
        esbuild(src, "boot.entry.js", "--bundle", "--format=esm", f"--outfile={dest}/app/boot.js")
        # module workers: their own standalone entries at their source paths
        entry_srcs = {Path(e).as_posix() for e in entries}
        for f in meta["inputs"]:
            if f in entry_srcs:
                continue
            code = (src / f).read_text()
            if "import.meta.url" in code and "new Worker" not in code:
                raise SystemExit(f"build: {f} uses import.meta.url but is bundled into a chunk; make it an entry in tools/build.py")
        for f in list(meta["inputs"]):
            for w in re.findall(r"""new Worker\(\s*new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url""", (src / f).read_text()):
                wf = (Path(f).parent / w).as_posix()
                if Path(f).as_posix() not in entry_srcs:
                    raise SystemExit(f"build: {f} starts a worker but is not an entry (its URL would resolve against a chunk)")
                esbuild(src, wf, "--bundle", "--format=esm", f"--outfile={dest}/{wf}")
        rel = lambda p: (src / p).resolve().relative_to(out.resolve()).as_posix()  # noqa: E731 (metafile paths are relative to src)
        meta["outputs"] = {rel(k): {**v, "imports": [{**i, "path": rel(i["path"])} for i in v["imports"]]} for k, v in meta["outputs"].items()}
    # embed.js swaps localStorage before i18n.js reads the saved language (test_embed.py checks the same in the source)
    code = "".join((out / f).read_text() for f in eval_order(meta, f"{js_out}/main.js"))
    a, b = code.find('"embed-search"'), code.find('"vnciv-lang"')
    if a < 0 or b < 0 or a > b:
        raise SystemExit(f"build: embed.js must run before i18n.js reads the language (positions {a}, {b})")
    return meta


def build(out):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(WEB, out, ignore=lambda d, names: {"js", "dev"} & set(names) if Path(d) == WEB else
                    (NOT_SHIPPED & set(names) if Path(d) == WEB / "data" else
                     ({"packs"} & set(names) if Path(d) == WEB / "assets/game" else set())))  # packs/: kit.json's source files
    meta = bundle(out)
    esbuild(out / "css", *[p.name for p in (WEB / "css").glob("*.css")], f"--outdir={out / 'css'}", "--allow-overwrite")
    html = (out / "index.html").read_text()
    for name in INLINE_CSS:
        css = (out / "css" / f"{name}.css").read_text().strip()
        if "</style" in css:
            raise SystemExit(f"build: css/{name}.css contains </style; it cannot be inlined")
        # its url(../fonts/…) are relative to css/; inlined, they resolve against index.html (the site root)
        css = re.sub(r"""url\((["']?)\.\./""", r"url(\1", css)
        html = sub_once(html, f'<link rel="stylesheet" href="css/{name}.css">', f"<style>{css}</style>", "index.html")
    # main.js and its chunks, plus what main.js awaits through a literal import("…") before its first frame
    # (render/snapshot.js), as tools/preload.py does for the source: else that chunk and its imports load in series
    pre = eval_order(meta, "js/main.js")[::-1]
    by_src = {v.get("entryPoint"): k for k, v in meta["outputs"].items()}
    for d in re.findall(r"""import\(\s*["'](\./[^"']+)["']\s*\)""", (WEB / "js/main.js").read_text()):
        pre += [f for f in eval_order(meta, by_src[d[2:]])[::-1] if f not in pre]
    i, j = html.index(START), html.index(END)
    html = html[: i + len(START)] + "\n" + "\n".join(f'  <link rel="modulepreload" href="{f}">' for f in pre) + "\n  " + html[j:]
    (out / "index.html").write_text(html)
    files = [p for p in (out / "js").rglob("*.js")]
    print(f"build: {out}: {len(files)} js files, {sum(p.stat().st_size for p in files) // 1024} KiB; "
          f"main + {len(pre) - 1} static chunks preloaded; css inlined: {', '.join(INLINE_CSS)}")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else ROOT / "dist")
