"""Makes the picture of every model that has none yet, or whose file has changed, for the asset manager's library: from the
model itself, front corner, in the page's own viewer (web/dev/assets_viewer.js portrait). They lie in
data/interim/model_pictures of the main folder, for all worktrees, in no commit. A model that is opened on the page
gets its picture anyway. --all: every one again.

    python -m pipeline serve 8795 &
    uv run --with playwright python tools/model_pictures.py http://127.0.0.1:8795/
"""
import sys

from playwright.sync_api import sync_playwright

base, every = ([a for a in sys.argv[1:] if a != "--all"] or ["http://127.0.0.1:8765/"])[0], "--all" in sys.argv
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal"]) if sys.platform == "darwin" else p.chromium.launch()
    todo, done, bad = None, 0, []
    while todo is None or todo:
        page = b.new_page(viewport={"width": 1280, "height": 800})  # (a new page every 60: what a page has loaded stays in it)
        page.goto(f"{base}dev/assets.html?sandbox=1")
        page.wait_for_function("window.__ready === true", timeout=120000)
        if every:
            page.evaluate("__assets.plain.forget()")
        if todo is None:
            todo = page.evaluate("__assets.plain.missing()")
            print(len(todo), "to make", flush=True)
        for k in todo[:60]:
            page.evaluate("(k) => { location.hash = encodeURIComponent(k); }", k)
            try:
                page.wait_for_function("(k) => __assets.plain.state().now?.key === k && !__assets.plain.missing().includes(k)", arg=k, timeout=30000)
                done += 1
            except Exception:
                bad.append(k)
        todo = todo[60:]
        page.close()
        print(done, "made,", len(bad), "without:", *bad[-5:], flush=True)
    b.close()
print("without a picture:", *bad)
