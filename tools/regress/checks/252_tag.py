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
    dict(name="tag: 🏃 in the chat panel challenges the player 2 m away; a challenge's card, Y accepts; the chaser's clock; a touch is sent after the grace; \"it\" passes; a leave ends it",
         url="#game=hn", init=SAVE, ready="!!window.__app", steps=steps([("js", "__game.$('.gm-chatbtn').click()"), ("until", f"__game.chat && !{Q}('.gm-chat').hidden", 20000), ("click", ".gm-chat [data-c=tag]"), ("until", "__sent.some((m) => m.a === 'ask')", 10000)]), expect=EXPECT),
    dict(name="tag (phone): the chat panel's 🏃 button challenges the same way",
         url="#game=hn", vp=(390, 844), phone=True, init=SAVE, ready="!!window.__app",
         steps=steps([("click", ".gm-chatbtn"), ("until", f"__game.chat && !{Q}('.gm-chat').hidden", 20000), ("click", ".gm-chat [data-c=tag]"), ("until", "__sent.some((m) => m.a === 'ask')", 10000)]),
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
