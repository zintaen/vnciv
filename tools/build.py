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
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import catalogue  # noqa: E402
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


_GLSL_MARKER_RE = re.compile(r"\b(?:gl_\w+|void\s+main\s*\(|uniform\s+\w+|varying\s+\w+)\b|#include\s*<")
_GLSL_COMMENT_RE = re.compile(r"[ \t]*(?<!http:)(?<!https:)//[^\n]*")
_GLSL_BLANKS_RE = re.compile(r"\n(?:[ \t]*\n)+")
_WORKER_URL_RE = re.compile(r"""(new\s+Worker\(\s*)new\s+URL\(\s*(["'])([^"']+)\2\s*,\s*import\.meta\.url\s*\)""")
_REGEX_PREV_KEYWORDS = {"return", "typeof", "case", "throw", "else", "in", "of", "yield", "await", "delete", "void", "new"}


def _clean_glsl_chunk(chunk: str) -> str:
    chunk = _GLSL_COMMENT_RE.sub("", chunk)
    return _GLSL_BLANKS_RE.sub("\n", chunk)


def strip_glsl_comments(src: str) -> str:
    """Strip single-line GLSL `//` comments inside GLSL template literals without altering JS or `${...}` expressions."""
    out: list[str] = []
    n = len(src)
    i = 0
    prev_sig = ""
    prev_word = ""

    def scan_string(q: str, pos: int) -> tuple[str, int]:
        j = pos + 1
        while j < n:
            ch = src[j]
            if ch == "\\":
                j += 2
                continue
            if ch == q:
                return src[pos:j + 1], j + 1
            j += 1
        return src[pos:], n

    def scan_regex(pos: int) -> tuple[str, int]:
        j = pos + 1
        in_cls = False
        while j < n:
            ch = src[j]
            if ch == "\\":
                j += 2
                continue
            if ch == "[" and not in_cls:
                in_cls = True
            elif ch == "]" and in_cls:
                in_cls = False
            elif ch == "/" and not in_cls:
                j += 1
                while j < n and src[j].isalpha():
                    j += 1
                return src[pos:j], j
            elif ch == "\n":
                break
            j += 1
        return src[pos:pos + 1], pos + 1

    def scan_expr(pos: int) -> tuple[str, int]:
        """Scan inside `${ ... }` up to matching `}`, recursively stripping nested GLSL template literals."""
        depth = 1
        j = pos
        chars: list[str] = []
        p_sig = "{"
        p_word = ""
        while j < n and depth > 0:
            ch = src[j]
            if ch in ("'", '"'):
                lit, j = scan_string(ch, j)
                chars.append(lit)
                p_sig, p_word = ch, ""
            elif ch == "`":
                lit, j = scan_template(j)
                chars.append(lit)
                p_sig, p_word = "`", ""
            elif ch == "/" and j + 1 < n and src[j + 1] == "/":
                end = src.find("\n", j + 2)
                j2 = n if end < 0 else end + 1
                chars.append(src[j:j2])
                j = j2
            elif ch == "/" and j + 1 < n and src[j + 1] == "*":
                end = src.find("*/", j + 2)
                j2 = n if end < 0 else end + 2
                chars.append(src[j:j2])
                j = j2
            elif ch == "/" and (p_sig in ("", "=", "(", "[", ",", ":", ";", "!", "&", "|", "?", "{", "}", "~", "+", "-", "*", "%", "^", "<", ">") or p_word in _REGEX_PREV_KEYWORDS):
                lit, j = scan_regex(j)
                chars.append(lit)
                p_sig, p_word = "/", ""
            elif ch == "{":
                depth += 1
                chars.append(ch)
                j += 1
                p_sig, p_word = "{", ""
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return "".join(chars), j + 1
                chars.append(ch)
                j += 1
                p_sig, p_word = "}", ""
            else:
                chars.append(ch)
                if ch.isalnum() or ch in ("_", "$"):
                    start_w = j
                    while j + 1 < n and (src[j + 1].isalnum() or src[j + 1] in ("_", "$")):
                        j += 1
                        if j > start_w:
                            chars.append(src[j])
                    p_word = src[start_w:j + 1]
                    p_sig = "w"
                elif not ch.isspace():
                    p_sig, p_word = ch, ""
                j += 1
        return "".join(chars), n

    def scan_template(pos: int) -> tuple[str, int]:
        j = pos + 1
        static_parts: list[str] = []
        expr_parts: list[str] = []
        buf: list[str] = []
        while j < n:
            ch = src[j]
            if ch == "\\":
                buf.append(src[j:j + 2])
                j += 2
            elif ch == "`":
                static_parts.append("".join(buf))
                j += 1
                break
            elif ch == "$" and j + 1 < n and src[j + 1] == "{":
                static_parts.append("".join(buf))
                buf.clear()
                expr, j = scan_expr(j + 2)
                expr_parts.append(expr)
            else:
                buf.append(ch)
                j += 1
        else:
            static_parts.append("".join(buf))

        joined_static = "\n".join(static_parts)
        is_glsl = bool(_GLSL_MARKER_RE.search(joined_static))
        rebuilt: list[str] = ["`"]
        for idx, part in enumerate(static_parts):
            rebuilt.append(_clean_glsl_chunk(part) if is_glsl else part)
            if idx < len(expr_parts):
                rebuilt.append("${" + expr_parts[idx] + "}")
        rebuilt.append("`")
        return "".join(rebuilt), j

    while i < n:
        ch = src[i]
        if ch in ("'", '"'):
            lit, i = scan_string(ch, i)
            out.append(lit)
            prev_sig, prev_word = ch, ""
        elif ch == "`":
            lit, i = scan_template(i)
            out.append(lit)
            prev_sig, prev_word = "`", ""
        elif ch == "/" and i + 1 < n and src[i + 1] == "/":
            end = src.find("\n", i + 2)
            i2 = n if end < 0 else end + 1
            out.append(src[i:i2])
            i = i2
        elif ch == "/" and i + 1 < n and src[i + 1] == "*":
            end = src.find("*/", i + 2)
            i2 = n if end < 0 else end + 2
            out.append(src[i:i2])
            i = i2
        elif ch == "/" and (prev_sig in ("", "=", "(", "[", ",", ":", ";", "!", "&", "|", "?", "{", "}", "~", "+", "-", "*", "%", "^", "<", ">") or prev_word in _REGEX_PREV_KEYWORDS):
            lit, i = scan_regex(i)
            out.append(lit)
            prev_sig, prev_word = "/", ""
        else:
            out.append(ch)
            if ch.isalnum() or ch in ("_", "$"):
                start_w = i
                while i + 1 < n and (src[i + 1].isalnum() or src[i + 1] in ("_", "$")):
                    i += 1
                    out.append(src[i])
                prev_word = src[start_w:i + 1]
                prev_sig = "w"
            elif not ch.isspace():
                prev_sig, prev_word = ch, ""
            i += 1
    return "".join(out)


def rewrite_worker_urls(src: Path, js_out: str = "js") -> list[str]:
    """Rewrite module worker `new URL(rel, import.meta.url)` to `document.baseURI`-relative `<js_out>/<wf>` and return worker entries."""
    workers: list[str] = []
    seen: set[str] = set()
    vendor = src / "vendor"
    for p in sorted(src.rglob("*.js")):
        if vendor in p.parents:
            continue
        rel = p.relative_to(src).as_posix()
        txt = p.read_text()
        if "import.meta.url" not in txt:
            continue

        def repl(m: re.Match) -> str:
            w = m.group(3)
            wf = posixpath.normpath(posixpath.join(posixpath.dirname(rel), w))
            if not (src / wf).exists():
                raise SystemExit(f"build: {rel}: missing worker target {wf}")
            if wf not in seen:
                seen.add(wf)
                workers.append(wf)
            return f'{m.group(1)}new URL("{js_out}/{wf}", document.baseURI)'

        new_txt = _WORKER_URL_RE.sub(repl, txt)
        if new_txt != txt:
            p.write_text(new_txt)
    return workers


def stage(src, js_out="js"):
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

    vendor = src / "vendor"
    for jf in src.rglob("*.js"):
        if vendor in jf.parents:
            continue
        raw = jf.read_text()
        stripped = strip_glsl_comments(raw)
        if stripped != raw:
            jf.write_text(stripped)
    workers = rewrite_worker_urls(src, js_out=js_out)
    return [f"ext/{x[2:]}" for x in specs], workers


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
        exts, workers = stage(src, js_out=js_out)
        dest = (out / js_out).resolve()
        entries = ["main.js", "app/fresh.js", "travel.js", "i18n/vi-core.js", "i18n/vi-more.js", *(["danh-muc.js"] if catalogue.PUBLIC else []), *exts]
        esbuild(src, *entries, "--bundle", "--splitting", "--format=esm", f"--outdir={dest}", "--outbase=.",
                "--entry-names=[dir]/[name]", "--chunk-names=chunks/[name]-[hash]", f"--metafile={tmp}/meta.json",
                "--external:node:module")  # (jolt-physics.js asks for it under node only)
        meta = json.loads(Path(tmp, "meta.json").read_text())
        esbuild(src, "boot.entry.js", "--bundle", "--format=esm", f"--outfile={dest}/app/boot.js")
        # module workers: their own standalone entries at their source paths
        entry_srcs = {Path(e).as_posix() for e in [*entries, *workers]}
        for f in meta["inputs"]:
            if f in entry_srcs or f.startswith("vendor/"):
                continue
            code = (src / f).read_text()
            if "import.meta.url" in code:
                raise SystemExit(f"build: {f} uses import.meta.url but is bundled into a chunk; make it an entry in tools/build.py")
        for wf in workers:
            esbuild(src, wf, "--bundle", "--format=esm", f"--outfile={dest}/{wf}")
        rel = lambda p: (src / p).resolve().relative_to(out.resolve()).as_posix()  # noqa: E731 (metafile paths are relative to src)
        meta["outputs"] = {rel(k): {**v, "imports": [{**i, "path": rel(i["path"])} for i in v["imports"] if not i.get("external")]} for k, v in meta["outputs"].items()}
    # embed.js swaps localStorage before i18n.js reads the saved language (test_embed.py checks the same in the source)
    code = "".join((out / f).read_text() for f in eval_order(meta, f"{js_out}/main.js"))
    a, b = code.find('"embed-search"'), code.find('"vnciv-lang"')
    if a < 0 or b < 0 or a > b:
        raise SystemExit(f"build: embed.js must run before i18n.js reads the language (positions {a}, {b})")
    return meta


def left_out(d, names):
    """What of a folder of web/ is not copied. packs/: kit.json's source files. The shared catalogue: only once the owner has opened BUILD."""
    d = Path(d).relative_to(WEB).as_posix()
    page = {} if catalogue.PUBLIC else {n for f in catalogue.PAGE for at, _, n in [f.rpartition("/")] if (at or ".") == d}
    return ({".": {"js", "dev"}, "data": NOT_SHIPPED, "assets/game": {"packs"}}.get(d, set()) | set(page)) & set(names)


def build(out):
    out = Path(out)
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(WEB, out, ignore=left_out)
    if catalogue.PUBLIC:
        (out / catalogue.OUT.removeprefix("web/") / "state.json").write_bytes(catalogue.state_now())
    meta = bundle(out)
    esbuild(out / "css", *[p.name for p in (out / "css").glob("*.css")], f"--outdir={out / 'css'}", "--allow-overwrite")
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
    # travel.html: standalone 3D shell at /travel — populate its modulepreload list too
    th = out / "travel.html"
    if th.exists():
        ver = re.search(r'^export const VERSION = "([^"]+)";', (WEB / "js/app/version.js").read_text(), re.M).group(1)
        thtml = sub_once(th.read_text(), '<meta name="build" content="dev">', f'<meta name="build" content="{ver}">', "travel.html")
        tpre = eval_order(meta, "js/app/fresh.js")[::-1] + eval_order(meta, "js/travel.js")[::-1]
        for d in re.findall(r"""import\(\s*["'](\./[^"']+)["']\s*\)""", (WEB / "js/travel.js").read_text()):
            if d[2:] in by_src:
                tpre += [f for f in eval_order(meta, by_src[d[2:]])[::-1] if f not in tpre]
        ti, tj = thtml.index(START), thtml.index(END)
        thtml = thtml[: ti + len(START)] + "\n" + "\n".join(f'  <link rel="modulepreload" href="{f}">' for f in tpre) + "\n  " + thtml[tj:]
        th.write_text(thtml)
    files = [p for p in (out / "js").rglob("*.js")]
    print(f"build: {out}: {len(files)} js files, {sum(p.stat().st_size for p in files) // 1024} KiB; "
          f"main + {len(pre) - 1} static chunks preloaded; css inlined: {', '.join(INLINE_CSS)}")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else ROOT / "dist")
