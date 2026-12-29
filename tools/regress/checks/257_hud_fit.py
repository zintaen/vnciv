"""tools/regress checks: the role-play's HUD on a computer's screen: no two visible boxes on one another (hud.js settle).
(3D is desktop-only, owner 2026-12-08: phones do not enter it; the check runs at the desktop sizes.)"""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-lang', 'vi')")
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && document.querySelector('.gm-hud')", 180000)
# Every visible box of the mode (its children, and the top bar's and the HUD's: holders, not boxes; the canvas, the
# overlays and the landmark's passing title aside), each pair that overlaps by more than 1 px both ways, and any box
# past the screen's edge. Measured here, not by hud.js's own pass (settle): the check sees what the player sees.
_FIT = ("(() => { const root = document.querySelector('.gm'), SKIP = /\\b(gm-c|gm-loading|gm-dialog|gm-set|gm-note|gm-lmtitle)\\b/, GROUP = /\\b(gm-top|gm-hud)\\b/, boxes = [];"
        " const take = (e) => { if (typeof e.className !== 'string' || SKIP.test(e.className)) return; const cs = getComputedStyle(e), r = e.getBoundingClientRect();"
        "  if (GROUP.test(e.className)) { for (const c of e.children) take(c); return; }"
        "  if (r.width >= innerWidth - 1 && r.height >= innerHeight - 1) return;"  # (a whole-view overlay: the aim frame)
        "  if (r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && !e.closest('[hidden]'))"
        "   boxes.push({ n: e.className.split(' ').filter((c) => c !== 'gm-btn')[0] || e.tagName, r: [r.left, r.top, r.right, r.bottom].map(Math.round) }); };"
        " for (const c of root.children) take(c);"
        " const hits = [], out = [];"
        " for (let i = 0; i < boxes.length; i++) { const a = boxes[i].r; if (a[0] < -1 || a[1] < -1 || a[2] > innerWidth + 1 || a[3] > innerHeight + 1) out.push(boxes[i].n);"
        "  for (let j = i + 1; j < boxes.length; j++) { const b = boxes[j].r, ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);"
        "   if (ox > 1 && oy > 1) hits.push(boxes[i].n + ' x ' + boxes[j].n); } }"
        " return { n: boxes.map((b) => b.n), hits, out }; })()")
# the states: everything that floats at once (two toasts; no welcome card, place card or event pill since the cut to the
# reference, owner 2026-12-08); none of them
_FULL = ("(() => { const G = __game; document.querySelector('.gm-toast').replaceChildren(); G.toast('Bạn đang ở phường Hoàn Kiếm, Hà Nội'); G.toast('Đã bật chế độ vui'); })()")
_BARE = "document.querySelector('.gm-toast').replaceChildren()"

CHECKS = [
    dict(name=f"hud3d: no HUD box on another on a {w}x{h} screen (toasts; none)",
         url="#game=hn", vp=(w, h), ready="!!window.__app", init=_SAVE,
         steps=[_LOADED, ("until", "!!__game.phys", 120000), ("wait", 1500, "the first view after the load"),  # (the engine later than 20 s says so in a toast of its own: it fell into the bare state)
                ("js", _FULL), ("wait", 600, "laid out (hud.js settle, next frame)"), ("save", "full", _FIT),
                ("js", _BARE), ("wait", 600, "laid out"), ("save", "bare", _FIT),
                # (the longest name of a street in the data, and the one the owner saw cut)
                ("save", "names", "['Quốc lộ 1 - Đường tránh Thành phố Tân An', 'Công trường Quách Thị Trang'].map((n) => { const e = document.querySelector('.gm-street'); e.textContent = n.toLocaleUpperCase('vi'); return [Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), e.scrollWidth - e.clientWidth, getComputedStyle(e).textOverflow]; })"),
                ("js", _FULL), ("wait", 600, "laid out"), ("save", "long", _FIT),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.names.every(([lines, over, cut]) => lines <= 2 && over <= 0 && cut === 'clip') && ['full', 'bare', 'long'].every((k) => !S[k].hits.length && !S[k].out.length)"
                " && ['gm-mini', 'gm-place', 'gm-clock', 'gm-toast', 'gm-gear'].every((n) => S.full.n.includes(n))"
                " && !S.bare.n.includes('gm-toast') || (console.log(JSON.stringify(S)), false)")
    for w, h in [(1024, 640), (1440, 900), (1920, 1080)]
]
# the settings' tabs in Vietnamese (longer than the reference's English): all four on one line, none cut, on a desktop
# (the shots once showed "TRỰC TUYẾN" cut to "TRỤ"; 3D is desktop-only, owner 2026-12-08)
_TABS = ("(() => { const t = document.querySelector('.gm-set .gm-tabs'), r = t.getBoundingClientRect();"
         " return { lang: document.documentElement.lang, n: t.children.length, over: t.scrollWidth - t.clientWidth,"
         "  cut: [...t.children].filter((c) => c.getBoundingClientRect().right > r.right + 1).map((c) => c.textContent) }; })()")
CHECKS += [
    # (the fourth tab is playing together, switched off as shipped: web/js/ext/game/online.js; the narrower page has it on)
    dict(name=f"hud3d: the settings' {'four' if n == 4 else 'three'} tabs fit one line in Vietnamese on a {w}x{h} desktop",
         url=f"{'?online=1' if n == 4 else ''}#game=hn", vp=(w, h), ready="!!window.__app", init=_SAVE,
         steps=[_LOADED, ("js", "document.querySelector('.gm-gear').click()"), ("wait", 600, "the panel laid out"), ("save", "tabs", _TABS),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.tabs.lang === 'vi' && S.tabs.n === " + str(n) + " && S.tabs.over <= 1 && !S.tabs.cut.length || (console.log(JSON.stringify(S)), false)")
    for w, h, n in [(1440, 900, 3), (1280, 720, 4)]
]
