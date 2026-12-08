"""tools/regress checks: tag between two signed-in players (owner 2026-12-06; web/js/ext/game/features/tag.js). The suite's
server has no Worker: the page's room is a stub that records what it sends, and the server's answers are handed to the
mode's hook as net.js would. The server's side is worker/chat.test.mjs (tag)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

API = "{ const f = window.fetch; window.fetch = (u, o) => /\\/api\\//.test(String(u)) ? Promise.resolve(new Response('{}', {headers: {'Content-Type': 'application/json'}})) : f(u, o); }"
SAVE = API + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-chat-seen', '1')"
# signed in, online, a room that records; another signed-in player 2 m away, who reports every 2 s as the server
# relays (mode.js hides a peer unheard for 20 s: on CI's slow runners the chat panel's load alone took longer)
ROOM = ("window.__sent = []; __game.online = true; __game.player = {name: 'Lan'}; __game.netState = 'on'; __game.room = {send: (m) => __sent.push(m), close() {}};"
        " __game.addPeer({id: 'zz000001', k: '0123456789ab', name: 'Bình', home: 'HN', look: '021050', x: __game.px + __game.cellOff[0] + 2, y: __game.py + __game.cellOff[1], r: 0}); setInterval(() => { const p = window.__game?.peers.get('zz000001'); if (p) p.seen = Date.now(); }, 2000); __game.kick(); __game.canvas.focus()")
Q = "document.querySelector"
SENT = "__sent.filter((m) => m.t === 'tag').map((m) => m.a + (m.to ? ':' + m.to : '')).join(' ')"


def steps(challenge):
    return [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
            ("js", ROOM), ("until", "__game.peers.get('zz000001')?.g.visible", 10000),
            *challenge,
            ("save", "asked", SENT),
            # a challenge arrives: the card, Y accepts
            ("js", "__game.hooks('tag', {t: 'tag', a: 'ask', from: 'zz000001', name: 'Bình'}); __game.canvas.focus()"),
            ("save", "card", f"[!{Q}('.gm-chaseask').hidden, {Q}('.gm-chaseask').querySelectorAll('button').length]"),
            ("key", "y"), ("until", "__sent.some((m) => m.a === 'yes')", 10000),
            ("save", "yes", f"[{SENT}, {Q}('.gm-chaseask').hidden]"),
            # the game: this player is "it"; after the 3 s grace the touch (2 m) is sent
            ("js", "__game.hooks('tag', {t: 'tag', a: 'go', w: 'zz000001', name: 'Bình', it: true, left: 90000})"),
            ("save", "go", f"[!{Q}('.gm-chase').hidden, /1:30|1:29/.test({Q}('.gm-chase').textContent), {SENT}]"),
            ("until", "__sent.some((m) => m.a === 'hit')", 10000),
            ("js", "__game.hooks('tag', {t: 'tag', a: 'it', it: false, left: 60000})"),
            ("save", "it", f"[__game.tag.it, /1:00|0:59/.test({Q}('.gm-chase').textContent)]"),
            ("js", "__game.hooks('tag', {t: 'tag', a: 'end', s: 'left', name: 'Bình'})"),
            ("save", "end", f"[__game.tag, {Q}('.gm-chase').hidden]"),
            ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]


EXPECT = ("S.asked === 'ask:zz000001' && S.card.join() === 'true,2' && S.yes[0] === 'ask:zz000001 yes:zz000001' && S.yes[1] === true"
          " && S.go[0] === true && S.go[1] === true && S.it.join() === 'false,true' && S.end[0] === null && S.end[1] === true"
          " || (console.log(JSON.stringify(S)), false)")
CHECKS = [
    dict(name="tag: T (the prompt \"Challenge Bình to tag\") challenges the player 2 m away; a challenge's card, Y accepts; the chaser's clock; a touch is sent after the grace; \"it\" passes; a leave ends it",
         url="#game=hn", init=SAVE, ready="!!window.__app", steps=steps([("until", f"!{Q}('.gm-prompt').hidden && /Bình/.test({Q}('.gm-prompt').textContent)", 10000), ("key", "t"), ("until", "__sent.some((m) => m.a === 'ask')", 10000)]), expect=EXPECT),
    dict(name="tag (phone): tapping the prompt challenges the same way",
         url="#game=hn", vp=(390, 844), phone=True, init=SAVE, ready="!!window.__app",
         steps=steps([("until", f"!{Q}('.gm-prompt').hidden && /Bình/.test({Q}('.gm-prompt').textContent)", 10000), ("click", ".gm-prompt"), ("until", "__sent.some((m) => m.a === 'ask')", 10000)]),
         expect=EXPECT),
]
# another player is drawn as the locals are (mode.js addPeer: live.js figure, the characters' own model and rig, painted
# by their look), not the translucent procedural avatar; the name plate stays. The peer here has the player's own look,
# so the two figures are the same character.
CHECKS.append(dict(name="peers: another player is the rigged character of their look (as the player and the locals), with the name plate",
                   url="#game=hn", init=SAVE, ready="!!window.__app",
                   steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                          ("js", ROOM), ("until", "__game.peers.get('zz000001')?.g.userData.char && __game.peers.get('zz000001').g.visible", 60000),
                          ("save", "p", "(() => { const p = __game.peers.get('zz000001'); let ghost = false; p.g.traverse((o) => { if (o.material?.transparent && o.material.opacity < 1) ghost = true; });"
                                        " return [p.g.userData.char.id, __game.me.userData.char?.id, ghost, p.lab.visible, !!p.g.parent]; })()"),
                          ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.p[0] && S.p[0] === S.p[1] && S.p[2] === false && S.p[3] === true && S.p[4] === true || (console.log(JSON.stringify(S.p)), false)"))
# phone (390 x 844, the top bar's chips on three rows): the tag card opens under the chips (--gm-top), a chat bubble and
# another player's name plate hang below the top bar (mode.js clearTop), the plate sits on the head (the rig's head top
# + 0.2 m, not the old chibi's 2.6 m), and the settings tabs keep to one line that scrolls (the reference's), no name cut inside its tab
_RECT = "(e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }"
_HIT = "(a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1"
_SPR = ("(s) => { const G = __game, cam = G.world.camera, v = s.position.clone().project(cam), H = innerHeight, W = innerWidth, h = s.scale.y * cam.projectionMatrix.elements[5] * H / 2,"
        " w = s.scale.x * cam.projectionMatrix.elements[5] * H / 2, y = (1 - v.y) / 2 * H, x = (v.x + 1) / 2 * W; return [x - w / 2, y - (1 - s.center.y) * h, x + w / 2, y + s.center.y * h]; }")
_OVER = ("(() => { const R = " + _RECT + ", hit = " + _HIT + ", spr = " + _SPR + ", G = __game, Q = (s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length);"
         " const top = Q('.gm-top > *').map(R), p = G.peers.get('zz000001'), card = R(document.querySelector('.gm-chaseask'));"
         " const sprites = [spr(p.lab), ...G.bubbles.map((b) => spr(b.s))];"
         " return { card: top.some((t) => hit(t, card)), sprites: sprites.filter((s) => top.some((t) => hit(t, s))).length, n: sprites.length,"
         " each: sprites.filter((s, i) => sprites.some((o, j) => j < i && hit(o, s))).length, wide: G.bubbles.filter((b) => spr(b.s)[2] - spr(b.s)[0] > innerWidth * 0.62).length,"
         " plate: Math.round((p.lab.position.y - G.world.surface(p.cx, p.cy) - p.g.userData.top) * 100) / 100, head: p.g.userData.top }; })()")
CHECKS.append(dict(name="tag/chat (phone): the tag card, chat bubbles (≤ 60 % wide) and a name plate clear the top bar's chips and each other; the plate sits on the head; the settings tabs on one scrolling line; the open panel has no control over it",
                   url="#game=hn", vp=(390, 844), phone=True, init=SAVE, ready="!!window.__app",
                   steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                          ("js", ROOM.replace("x: __game.px + __game.cellOff[0] + 2, y: __game.py + __game.cellOff[1]", "x: __game.px + Math.sin(__game.ph) * 3.5 + __game.cellOff[0], y: __game.py + Math.cos(__game.ph) * 3.5 + __game.cellOff[1]")),
                          ("until", "__game.peers.get('zz000001')?.g.userData.char && __game.peers.get('zz000001').g.visible", 60000),
                          ("js", "__game.hooks('tag', {t: 'tag', a: 'ask', from: 'zz000001', name: 'Bình'}); __game.bubble('me', 'Xin chào cả nhà, hôm nay trời đẹp quá!', 60000); __game.bubble('zz000001', 'Chào Lan!', 60000); __game.kick()"),
                          ("until", f"(__game.kick(), __game.bubbles.length === 2) && !{Q}('.gm-chaseask').hidden && __game.frames > (window.__f0 ??= __game.frames) + 2", 30000),
                          ("save", "o", _OVER),
                          ("js", "document.querySelector('.gm-chaseask [data-tag=no]').click(); document.querySelector('.gm-gear').click()"),
                          ("until", "document.querySelectorAll('.gm-tab').length >= 4", 10000),
                          ("save", "tabs", "(() => { const t = document.querySelector('.gm-tabs'), tops = new Set([...document.querySelectorAll('.gm-tab')].map((b) => Math.round(b.getBoundingClientRect().top))); return tops.size === 1 && getComputedStyle(t).overflowX === 'auto' && ![...document.querySelectorAll('.gm-tab')].some((b) => b.scrollWidth > b.clientWidth + 1) ? 0 : 1; })()"),  # (one line that scrolls, as the reference's; no name cut inside its tab)
                          # the open panel: no bottom control (the joystick, 💬, the credit line) shows over it
                          ("save", "panel", "(() => { const R = " + _RECT + ", hit = " + _HIT + ", set = R(document.querySelector('.gm-set'));"
                                            " return [...document.querySelectorAll('.gm-stick, .gm-chatbtn, .gm-note')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && hit(R(e), set)).map((e) => e.className); })()"),
                          ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.o.card === false && S.o.n === 3 && S.o.sprites === 0 && Math.abs(S.o.plate - 0.2) < 0.01 && S.o.head > 1.4 && S.o.head < 2 && S.o.each === 0 && S.o.wide === 0 && S.tabs === 0 && S.panel.length === 0 || (console.log(JSON.stringify(S)), false)"))
