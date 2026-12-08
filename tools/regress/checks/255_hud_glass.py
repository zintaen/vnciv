"""tools/regress checks: the role-play's HUD in the reference's structure, in our own style (owner 2026-12-08): glass, round, thin type."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# (fun mode on: its aim frame, a whole-view overlay, is up; the clock, the street and the ward stay on the screen, owner
# 2026-12-08: the frame once pushed them below it)
_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-game-fun', JSON.stringify({on: true, toys: {}}))")
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000)
# The HUD's own buttons (⚙️, chat, a phone's first person and jump) are round glass (a see-through fill with a backdrop
# blur, ≥ 44 px) with line icons, not emoji; the interaction prompt is a key cap and text on the view, no box; the panel
# is glass too, its switches are switches (40 x 22); on a phone, the open panel hides the HUD under it. Nothing but the
# HUD on the view (owner 2026-12-08): no online note, event pill, ← Atlas or sources there; ← Atlas and the sources are
# in the open panel (the licences ask for the credit to be reachable). A toast is glass too; the street and the ward
# keep to a line each (a phone: no 4-line stack under the minimap). One credit stays on the view (owner 2026-12-08): a
# faint "© OpenStreetMap" in the bottom-left corner, no box; a tap opens ⚙️ with the full sources.
_HUD = ("(async () => { const G = __game, Q = (s) => document.querySelector(s), T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
        " const alpha = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); return m ? +(m[1].split(',')[3] ?? 1) : 1; };"
        " const glass = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return alpha(s.backgroundColor) <= 0.5 && /blur/.test(s.backdropFilter || s.webkitBackdropFilter) && (s.borderRadius === '50%' || parseFloat(s.borderRadius) >= r.width / 2 - 1) && r.width >= 44 && !!e.querySelector('svg') && !/\\p{Extended_Pictographic}/u.test(e.textContent); };"
        " const btns = ['.gm-gear', '.gm-chatbtn', ...(G.el.classList.contains('gm-touch') ? ['.gm-fpbtn', '.gm-jumpbtn'] : [])].map((s) => [s, !!Q(s) && glass(Q(s))]).filter(([, ok]) => !ok).map(([s]) => s);"
        " const p = Q('.gm-prompt'); p.hidden = false; p.innerHTML = '<kbd>B</kbd>Test'; const ps = getComputedStyle(p), ks = getComputedStyle(p.querySelector('kbd'));"
        " const prompt = [alpha(ps.backgroundColor) === 0, ps.borderTopStyle === 'none' || parseFloat(ps.borderTopWidth) === 0, ps.textTransform, alpha(ks.backgroundColor) === 0 || ks.display === 'none']; p.hidden = true;"
        " G.toast('Đã đóng dấu: Hà Nội'); await T(100); const toast = (() => { const e = Q('.gm-toast > div:last-child'), s = getComputedStyle(e); return alpha(s.backgroundColor) <= 0.5 && /blur/.test(s.backdropFilter || s.webkitBackdropFilter); })();"
        " G.px = 133; G.py = -77; for (let i = 0; i < 50 && !(Q('.gm-street').textContent && Q('.gm-ward').textContent); i++) await T(200); const place = [...Q('.gm-place').children].map((e) => e.offsetHeight).every((h) => h > 0 && h < 24);"
        " const MOVED = ['.gm-exit', '.gm-srcbtn', '.gm-online', '.gm-ev'], seen = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';"
        " Q('.gm-online').textContent = '3 online'; const ev = Q('.gm-ev'); if (ev) { ev.hidden = false; ev.textContent ||= 'Tết'; }"
        " const view = MOVED.filter((s) => seen(Q(s)));"
        " for (let i = 0; i < 40 && !Q('.gm-aim:not([hidden])'); i++) await T(100); await T(300);"
        " const labels = [!!Q('.gm-aim:not([hidden])'), ...['.gm-clock', '.gm-street', '.gm-ward'].map((s) => { const e = Q(s), r = e.getBoundingClientRect(); return seen(e) && !!e.textContent.trim() && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; })];"
        " const credit = (() => { const c = Q('.gm-credit'); if (!seen(c)) return false; const r = c.getBoundingClientRect(), cs = getComputedStyle(c); return /OpenStreetMap/.test(c.textContent) && r.height <= 20 && alpha(cs.backgroundColor) === 0 && r.bottom <= innerHeight && r.right < innerWidth / 2; })();"
        " Q('.gm-gear').click(); const inPanel = ['.gm-exit', '.gm-srcbtn'].every((s) => seen(Q(s)) && Q(s).closest('.gm-set')); Q('.gm-srcbtn').click(); const note = /OpenStreetMap/.test(Q('.gm-note').textContent) && seen(Q('.gm-note')); Q('.gm-srcbtn').click();"
        " Q('.gm-tab[data-tab=fun]').click(); for (let i = 0; i < 40 && !Q('.gm-tabbody [data-fun=on]'); i++) await T(100);"
        " const set = getComputedStyle(Q('.gm-set')), sw = Q('.gm-tabbody [data-fun=on]').getBoundingClientRect(), hud = getComputedStyle(Q('.gm-hud')).visibility;"
        " const panel = [alpha(set.backgroundColor) <= 0.5 && /blur/.test(set.backdropFilter || set.webkitBackdropFilter), Math.round(sw.width), Math.round(sw.height), hud];"
        " Q('.gm-gear').click(); Q('.gm-note').classList.remove('gm-open'); Q('.gm-credit').click(); const tap = !Q('.gm-set').hidden && seen(Q('.gm-note')) && !seen(Q('.gm-credit')); Q('.gm-gear').click();"
        " return { btns, prompt, panel, view, inPanel, note, toast, place, credit, tap, labels }; })()")
CHECKS = [dict(name=f"hud: round glass buttons with line icons, a boxless prompt, a glass panel with switches; ← Atlas and the sources in it, off the view{' (a phone: the open panel hides the HUD)' if ph else ''}",
               url="#game=hn", ready="!!window.__app", init=_SAVE, **({"phone": True, "vp": (390, 844)} if ph else {}),
               steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _HUD), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
               expect=f"S.r.btns.length === 0 && S.r.prompt.join() === 'true,true,uppercase,true' && S.r.panel[0] && S.r.panel[1] === 40 && S.r.panel[2] === 22 && S.r.panel[3] === '{'hidden' if ph else 'visible'}' && S.r.view.length === 0 && S.r.inPanel && S.r.note && S.r.toast && S.r.place && S.r.credit && S.r.tap && S.r.labels.join() === 'true,true,true,true'"
                      " || (console.log(JSON.stringify(S.r)), false)") for ph in (False, True)]
