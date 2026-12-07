"""tools/regress checks: 📔 the notebook (one personal entry; personal data on-device; its map marks only while open or opted in)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# (what Esc would close, and the camera and focus: printed when the postcard check fails)
ST = "[__app.ui?.esc?.list?.(), __app.mode, location.hash.slice(0, 40), __app.cam.moving, __app.motion.paused(), document.activeElement?.tagName + '.' + document.activeElement?.className]"

CHECKS = [
    # --- 📔 the notebook (one personal entry; personal data on-device; its map marks only while open or opted in) ---
    dict(name="notebook: ⋯ opens the dock; an old commune is placed in its 2025 ward and pinned; Esc closes it and the marks go; nothing personal in the URL",
         url="?lang=en", steps=[("settle",), ("click", "#btn-more"), ("click", "#btn-notebook"), ("until", "!!document.querySelector('.nb-add')"),
                                ("js", "const f = document.querySelector('.nb-add'); f.q.value = 'Phúc Xá'; f.q.dispatchEvent(new Event('input', {bubbles: true}))"),
                                ("until", "!!document.querySelector('.nb-hit')", 20000), ("click", ".nb-hit"), ("until", "!!document.querySelector('[data-a=save]')"),
                                ("save", "pick", "document.querySelector('.nb-pick').innerText"), ("click", "[data-a=save]"), ("until", "(JSON.parse(localStorage.getItem('vnciv-notebook') || '{}').places || []).length >= 1", 10000),
                                ("save", "kept", "JSON.parse(localStorage.getItem('vnciv-notebook')).places.map((p) => [p.old, p.unit].join()).join()"),
                                ("save", "open", "[__app.mode, !!__app.overlays().find((o) => o.id === 'notebook-pins')]"), ("key", "Escape"), ("wait", 400),
                                ("save", "closed", "[__app.mode, !!document.querySelector('.nb-root'), /Ph%C3%BAc|00001|vnciv/.test(location.href)]")],
         expect="/Hồng Hà/.test(S.pick) && S.kept === '00001,00097' && S.open.join() === 'notebook,true' && S.closed.join() === ',false,false' || (console.log(JSON.stringify(S)), false)"),
    dict(name="notebook: a postcard link opens a read-only card at its spot and changes nothing of the reader's (no game save, no notebook)",
         url="?lang=en#pc=eyJ2IjoxLCJwIjoiSOG7kyBHxrDGoW0iLCJjIjoiaG4iLCJ4Ijo0MTIwLjUsInkiOjE1MTAuMiwidCI6MTc3MTI5MzYwMDAwMCwidyI6WzE4LjQsMCw4MF0sIm4iOiJDaMO6YyBt4burbmcgbsSDbSBt4bubaSEifQ",
         steps=[("settle",), ("until", "!!document.querySelector('.nb-root canvas') && __app.mode==='notebook' && /postcard/i.test(document.querySelector('.nb-root h2')?.innerText || '') && /pc=/.test(location.hash)", 20000),
                ("save", "v", "[__app.mode, document.querySelector('.nb-root h2').innerText, !document.querySelector('.nb-tabs'), localStorage.getItem('vnciv-game') ?? localStorage.getItem('vnciv-save'), localStorage.getItem('vnciv-notebook'), /pc=/.test(location.hash)]"),
                ("save", "esc", ST), ("key", "Escape"),
                # (up to 10 s for the card to close, then the state is printed rather than a bare timeout: #106's CI timed
                # out here twice in one job and passed on the run before, not reproduced locally)
                ("js", "window.__t0 = performance.now()"), ("until", "(!__app.mode && !/pc=/.test(location.hash)) || performance.now() - __t0 > 10000", 15000),
                ("save", "after", "[__app.mode, /pc=/.test(location.hash)]"), ("save", "late", ST)],
         expect="S.v[0] === 'notebook' && /postcard/i.test(S.v[1]) && S.v[2] && S.v[3] === null && S.v[4] === null && S.v[5] && S.after.join() === ',false' || (console.log(JSON.stringify(S)), false)"),
]
