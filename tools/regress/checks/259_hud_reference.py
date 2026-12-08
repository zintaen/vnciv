"""tools/regress checks: the role-play's HUD in the reference's places and type (owner 2026-12-08): the chat pill and its
compact panel, the settings panel's structure (title, one line of tabs, the fun mode's framed master card over its toys,
key chips, the caps pills at its foot) and its open / close animation, the toast's fade, the prompt as a plain letter,
the places' labels as plain text that fades off a HUD box, and on a phone the minimap, the clock, the 76 px jump, the
chat pill under the gear and the floating stick (a walk, never a run). Game time is stepped (the window blurred, the
mode's update and render called by the check); no wall-clock waits but the load."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
         " localStorage.setItem('vnciv-game-fun', JSON.stringify({v: 2, on: false, toys: {}}))")
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && document.querySelector('.gm-hud')", 180000)
_H = ("const G = __game, Q = (s) => document.querySelector(s), R = (e) => e.getBoundingClientRect(), T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
      " const near = (a, b, d = 3) => Math.abs(a - b) <= d, seen = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';"
      " dispatchEvent(new Event('blur')); let ts = performance.now(); const tick = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) { __skip(dt * 1000); G.update(dt, (ts += dt * 1000)); G.render(); } };")

# The credit (owner 2026-12-08): one short faint line, "© OpenStreetMap contributors · Sources"; its Sources opens a small
# glass list of every source (the licences: reachable in one tap), a tap elsewhere closes it.
_CREDIT = (" const note = Q('.gm-note'), ns = getComputedStyle(note), sb = Q('.gm-notesrc'); sb?.click(); const lst = Q('.gm-srclist'), items = lst ? lst.querySelectorAll('li').length : 0, shown = seen(lst);"
           " G.canvas.click(); const credit = [note.textContent.trim().length < 60, +ns.opacity < 0.7, /OpenStreetMap/.test(note.textContent), shown && items >= 2 && /OpenStreetMap/.test(lst.textContent), lst?.hidden === true];")
# Desktop: the pill at the bottom left (18 px in, 32 px high, its Enter key), the panel in its place while open; the
# minimap 18 px from the corner, the clock centred at the top; the prompt's key a plain letter, 62 px up; the settings'
# title, its tabs on one line, the run key's chip "L Shift", the foot's caps pills (in Vietnamese, the default: none cut) with Resume across; the fun tab's
# framed master card and its six toys listed (dimmed) while it is off; the panel fades out on close (a transition still
# running, not a jump to display: none); a toast fades in and out.
_DESK = ("(async () => { " + _H +
         " const pill = R(Q('.gm-chatbtn')), mini = R(Q('.gm-mini')), clock = R(Q('.gm-clock'));"
         " const layout = [near(pill.left, 18), near(pill.bottom, innerHeight - 18), near(pill.height, 32, 1), seen(Q('.gm-chatbtn kbd')), near(mini.left, 18), near(mini.top, 18), near((clock.left + clock.right) / 2, innerWidth / 2, 2), clock.top <= 20];"
         " const p = Q('.gm-prompt'); p.hidden = false; p.innerHTML = '<kbd>E</kbd>Get on the bicycle'; const ks = getComputedStyle(p.querySelector('kbd'));"
         " const prompt = [near(R(p).bottom, innerHeight - 62), parseFloat(ks.borderTopWidth) === 0]; p.hidden = true;"
         " Q('.gm-gear').click(); Q('.gm-tab[data-tab=controls]').click(); await T(50);"
         " const tabs = [...document.querySelectorAll('.gm-tab')].map((b) => Math.round(R(b).top)), run = Q('.gm-tabbody [data-rebind=run]').textContent.trim();"
         " const foot = [...document.querySelectorAll('.gm-setfoot .gm-btn')].filter(seen), fs = getComputedStyle(foot[0]), resume = R(Q('.gm-resume')), box = R(Q('.gm-setfoot'));"
         " const set = [Q('.gm-settitle')?.textContent.trim().toLowerCase(), new Set(tabs).size, run, fs.textTransform, parseFloat(fs.letterSpacing) >= 2, near(resume.width, box.width, 2), foot.every((b) => b.scrollWidth <= b.clientWidth + 1)];"
         " Q('.gm-tab[data-tab=fun]').click(); for (let i = 0; i < 40 && !Q('.gm-fun-master'); i++) await T(50);"
         " const m = getComputedStyle(Q('.gm-fun-master')), toys = Q('.gm-fun-toys');"
         " const fun = [parseFloat(m.borderTopWidth) >= 1 && parseFloat(m.borderTopLeftRadius) >= 8, toys.querySelectorAll('.gm-fun-row').length, toys.classList.contains('gm-off') && +getComputedStyle(toys).opacity < 0.6];"
         " Q('.gm-resume').click(); const s = Q('.gm-set'), close = [s.hidden, getComputedStyle(s).display !== 'none', s.getAnimations().length > 0];"
         " G.toast('Xin chào'); const tst = Q('.gm-toast > div:last-child'), toast = tst.getAnimations().map((a) => a.animationName).join();"
         " G.$('.gm-chatbtn').click(); for (let i = 0; i < 100 && !(Q('.gm-chat') && !Q('.gm-chat').hidden); i++) await T(50); await Promise.all(Q('.gm-chat').getAnimations().map((a) => a.finished));"
         " const c = R(Q('.gm-chat')), chat = [near(c.left, 18), near(c.bottom, innerHeight - 18), !seen(Q('.gm-chatbtn')), c.width <= 360];"
         + _CREDIT +
         " dispatchEvent(new Event('focus')); return { layout, prompt, set, fun, close, toast, chat, credit }; })()")
# The places' labels: plain text (no box behind it) at 0.72; under a HUD box (here the prompt stretched across the view) each fades
# to 0 within 150 ms of game time and comes back the same way.
_LABELS = ("(async () => { " + _H +
           " const labs = G.world.items.map((i) => i.lab).filter((s) => s?.visible); tick(3);"
           " const c = labs[0].material.map.image, plain = c.getContext('2d').getImageData(c.width >> 1, 1, 1, 1).data[3] === 0;"
           " const op = () => Math.max(...labs.map((s) => s.material.opacity)), at = op();"
           " const cover = Q('.gm-prompt'); cover.hidden = false; cover.textContent = 'x'; cover.style.cssText = 'inset:0;transform:none;max-width:none'; G.hudT = -1e9;"
           " tick(3, 1 / 60); const mid = op(); tick(8, 1 / 60); const off = op();"
           " cover.hidden = true; cover.style.cssText = ''; G.hudT = -1e9; tick(12, 1 / 60); const back = op();"
           " dispatchEvent(new Event('focus')); return { n: labs.length, plain, at, mid, off, back }; })()")
# Phone: the minimap 10 px from the corner and the clock centred, at the top; the jump 76 px near the bottom right; the
# chat pill under the gear, its panel under the pill; the minimap and the clock stay while the settings are open; the
# prompt a glass pill with its key; the stick floats (centred where the thumb lands) and walks at most 4.8 m/s, half
# a push half that, never a run.
_PHONE = ("(async () => { " + _H +
          " const mini = R(Q('.gm-mini')), clock = R(Q('.gm-clock')), jump = Q('.gm-jumpbtn') && R(Q('.gm-jumpbtn')), gear = R(Q('.gm-gear')), pill = R(Q('.gm-chatbtn'));"
          " const layout = [mini.top <= 12, near((clock.left + clock.right) / 2, innerWidth / 2, 2), clock.top <= 14, !!jump && near(jump.width, 76, 1) && near(jump.bottom, innerHeight - 28), pill.top >= gear.bottom && near(pill.right, gear.right, 6)];"
          " const p = Q('.gm-prompt'); p.hidden = false; p.innerHTML = '<kbd>E</kbd>Get on the bicycle'; const prompt = [near(R(p).bottom, innerHeight - 192), seen(p.querySelector('kbd'))]; p.hidden = true;"
          " Q('.gm-gear').click(); await T(50); const open = [seen(Q('.gm-mini')), seen(Q('.gm-clock'))]; Q('.gm-gear').click();"
          " G.$('.gm-chatbtn').click(); for (let i = 0; i < 100 && !(Q('.gm-chat') && !Q('.gm-chat').hidden); i++) await T(50); await Promise.all(Q('.gm-chat').getAnimations().map((a) => a.finished));"
          " const chat = [R(Q('.gm-chat')).top >= R(Q('.gm-chatbtn')).bottom, seen(Q('.gm-chatbtn'))]; Q('.gm-chat [data-c=close]').click();"
          " const st = Q('.gm-stick'), ev = (type, x, y) => st.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: y, bubbles: true, pointerType: 'touch' }));"
          " const walk = (x, y, dy) => { G.vel[0] = G.vel[1] = 0; ev('pointerdown', x, y); ev('pointermove', x, y - dy); tick(45); const v = Math.hypot(...G.vel); const k = st.querySelector('.gm-knob').style.left; ev('pointerup', x, y - dy); return [Math.round(v * 100) / 100, k]; };"
          " const full = walk(80, 620, 200), half = walk(140, 520, 30), stick = [getComputedStyle(st).backgroundColor, getComputedStyle(st).borderTopWidth];"
          " const bk = Q('.gm-bikebtn'), bb = Q('.gm-bubblebtn'), rb = bk && R(bk), rq = bb && R(bb), jp = R(Q('.gm-jumpbtn'));"
          " const round = [!!bk && near(rb.width, 56, 1) && rb.bottom <= jp.top, !!bb && near(rq.width, 48, 1) && rq.bottom <= rb.top]; G.near = null; bk?.click(); const called = !!G.myBike?.();"
          " for (let i = 0; i < 50 && !Q('.gm-street').textContent; i++) await T(100); const pl = Q('.gm-place'), m2 = R(Q('.gm-mini'));"
          " const place = [near((R(pl).left + R(pl).right) / 2, (m2.left + m2.right) / 2, 2), [...pl.children].every((e) => e.scrollWidth <= e.clientWidth + 1 && !/…$/.test(e.textContent) && getComputedStyle(e).textOverflow !== 'ellipsis')];"
          + _CREDIT +
          " dispatchEvent(new Event('focus')); return { layout, prompt, open, chat, full, half, stick, round, called, place, credit }; })()")
CHECKS = [
    dict(name="hud (reference): the chat pill bottom left and its panel in its place; minimap and clock at the top; the prompt's plain key; settings' title, one line of tabs, L Shift, caps pills, Resume across; the fun master card over dimmed toys; the panel and toast fade; the short credit line opens the sources",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _SAVE,
         steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _DESK), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.layout.every(Boolean) && S.r.prompt.every(Boolean) && S.r.set.join() === 'cài đặt,1,L Shift,uppercase,true,true,true' && S.r.fun.join() === 'true,6,true'"
                " && S.r.close.join() === 'true,true,true' && S.r.toast === 'gm-tin' && S.r.chat.every(Boolean) && S.r.credit.every(Boolean) || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="hud (reference): the places' labels are plain text at 0.72 and fade to 0 within 150 ms of game time under a HUD box, then back",
         url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _SAVE,
         steps=[_LOADED, ("until", "__game.world.items.some((i) => i.lab?.visible)", 30000), ("save", "r", _LABELS), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.n > 0 && S.r.plain && Math.abs(S.r.at - 0.72) < 0.01 && S.r.mid > 0.05 && S.r.mid < 0.6 && S.r.off === 0 && Math.abs(S.r.back - 0.72) < 0.01"
                " || (console.log(JSON.stringify(S.r)), false)"),
    dict(name="hud (reference, phone): minimap and clock at the top (kept over the open settings), the 76 px jump, the chat pill under the gear and its panel under it, the prompt's key; the floating stick walks ≤ 4.8 m/s, never runs; the round bike (it calls the bike) and chat-bubble buttons; the place read in full under the minimap; the short credit line opens the sources",
         url="#game=hn", vp=(390, 844), phone=True, ready="!!window.__app", init=CLOCK + "; " + _SAVE,
         steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _PHONE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r.layout.every(Boolean) && S.r.prompt.every(Boolean) && S.r.open.every(Boolean) && S.r.chat.every(Boolean)"
                " && Math.abs(S.r.full[0] - 4.8) < 0.1 && S.r.full[1] === '80px' && S.r.half[0] > 1.5 && S.r.half[0] < 3.2 && S.r.half[1] === '140px'"
                " && /rgba\\(0, 0, 0, 0\\)|transparent/.test(S.r.stick[0]) && S.r.stick[1] === '0px'"
                " && S.r.round.every(Boolean) && S.r.called && S.r.place.every(Boolean) && S.r.credit.every(Boolean) || (console.log(JSON.stringify(S.r)), false)"),
]
