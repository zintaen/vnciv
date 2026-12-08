"""tools/regress checks: the role-play's HUD on a phone: no two visible boxes on one another (hud.js settle)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# (fun mode on, its web toy with it: the aim frame, a whole-view overlay, is up; the floating boxes must still lay out
# on the screen, owner 2026-12-08: it once pushed the clock and the street below the screen)
_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-lang', 'vi'); localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: {}}))")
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
# the states: everything that floats at once (the welcome card, two toasts, the Tết pill whatever the date); a place's
# full card (five rows) with a toast; none of them
_EV = "const e = document.querySelector('.gm-ev'); if (e) { e.hidden = false; if (!e.textContent.trim()) e.textContent = '🧧 Tết 2027: còn 60 ngày 7 giờ'; }"
_FULL = ("(() => { const G = __game; G.card('Chào mừng đến Hà Nội', 'Tỉnh/thành: Hà Nội', [{ text: 'Dân số 8,7 triệu', src: null }], true);"
         " document.querySelector('.gm-toast').replaceChildren(); G.toast('Bạn đang ở Hà Nội — đi Huế bằng Du lịch (tàu hoả, 13 giờ)'); G.toast('🛂 Đã đóng dấu: Hà Nội'); " + _EV + " })()")
_OPEN = ("(() => { const G = __game; G.card('Hồ Hoàn Kiếm', 'Danh thắng · Hà Nội', Array.from({ length: 5 }, (_, i) => ({ text: 'Hồ nước ngọt giữa phố cổ, gắn với truyền thuyết trả gươm, dòng ' + (i + 1), src: null })), false);"
         " document.querySelector('.gm-toast').replaceChildren(); G.toast('🛂 Đã đóng dấu: Hà Nội'); })()")
_BARE = ("(() => { const G = __game; G.closeCard(); document.querySelector('.gm-toast').replaceChildren(); const e = document.querySelector('.gm-ev'); if (e) e.hidden = true; })()")

CHECKS = [
    dict(name=f"hud3d: no HUD box on another on a {w}x{h} phone{' on its side' if w > h else ''} (the welcome card, toasts and the Tết pill; a full card; none)",
         url="#game=hn", vp=(w, h), phone=True, ready="!!window.__app", init=_SAVE,
         steps=[_LOADED, ("until", "!!document.querySelector('.gm-aim:not([hidden])')", 20000), ("wait", 1500, "the first view after the load"),
                ("js", _FULL), ("wait", 600, "laid out (hud.js settle, next frame)"), ("save", "full", _FIT),
                ("js", _OPEN), ("wait", 600, "laid out"), ("save", "open", _FIT),
                ("js", _BARE), ("wait", 600, "laid out"), ("save", "bare", _FIT),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="['full', 'open', 'bare'].every((k) => !S[k].hits.length && !S[k].out.length)"
                " && ['gm-mini', 'gm-place', 'gm-clock', 'gm-card', 'gm-toast', 'gm-gear', 'gm-credit'].every((n) => S.full.n.includes(n))"
                " && S.open.n.includes('gm-card') && !S.bare.n.includes('gm-card') || (console.log(JSON.stringify(S)), false)")
    for w, h in [(360, 740), (390, 844), (430, 932), (844, 390)]
]
