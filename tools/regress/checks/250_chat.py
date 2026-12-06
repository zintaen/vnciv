"""tools/regress checks: the role-play's free-text chat panel (owner 2026-12-06; web/js/ext/game/chat.js, features/chat.js).
The suite's server has no Worker (no presence rooms): the page is told it is online (__game.online) and the
server's lines are handed to the mode's hook as net.js would. The server's side is worker/chat.test.mjs."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# (the page told it is online and signed in asks /api: answered here as an empty JSON, so no request reaches the static server)
API = "{ const f = window.fetch; window.fetch = (u, o) => /\\/api\\//.test(String(u)) ? Promise.resolve(new Response('{}', {headers: {'Content-Type': 'application/json'}})) : f(u, o); }"
SAVE = API + "; localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
LINES = ("__game.myId = 'me000001'; __game.hooks('chatLine', {id: 'abcd1234', from: 'zz', k: '0123456789ab', name: 'Bình', text: 'xin chào cả nhà', near: 1});"
         " __game.hooks('chatLine', {id: 'abcd1235', from: 'me000001', k: 'aaaaaaaaaaaa', name: 'Lan', text: 'chào Bình'})")
# another player 3 m away (as a welcome would add one), so its line's bubble shows over it
PEER = "__game.addPeer({id: 'zz', name: 'Bình', home: 'HN', look: '021050', x: __game.px + __game.cellOff[0] + 3, y: __game.py + __game.cellOff[1] + 2, r: 0}); __game.kick()"
Q = "document.querySelector"


def steps(open_step):
    return [("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
            # the HUD: one 💬 opener; the emote buttons, the greetings panel and its button are gone
            ("save", "hud", "[document.querySelectorAll('.gm [data-opens=game-chat]').length, document.querySelectorAll('.gm-social, [data-emote], [data-greet], [data-act=greets]').length]"),
            ("js", "localStorage.removeItem('vnciv-chat-seen'); __game.online = true; __game.player = null; __game.canvas.focus()"),
            open_step,
            ("until", f"__game.chat && !{Q}('.gm-chat').hidden", 20000),
            # a guest: the first-open notice, "sign in to chat" with its button, no input
            ("save", "guest", f"[!{Q}('.gm-chat-notice').hidden, !{Q}('.gm-chat-gate').hidden, !!{Q}('.gm-chat-gate [data-c=signin]'), {Q}('.gm-chat-form').hidden]"),
            # signed in, not yet 13+: the box (its button off until ticked), the room told once, then the form
            ("js", f"{Q}('[data-c=seen]').click(); window.__sent = []; __game.room = {{send: (m) => __sent.push(m), close() {{}}}}; __game.player = {{name: 'Lan'}}; __game.chatOn = 'age'; __game.chat.close(); __game.chat.open()"),
            ("save", "age0", f"[{Q}('.gm-chat-form').hidden, {Q}('.gm-chat-gate [data-c=age]').disabled]"),
            ("js", f"{Q}('.gm-chat-gate [data-c=age13]').click(); {Q}('.gm-chat-gate [data-c=age]').click()"),
            ("save", "age1", "JSON.stringify(__sent.filter((m) => m.t === 'age'))"),
            ("js", "__game.hooks('chatState', {t: 'chatx', s: 'on'}); __game.room = null"),
            ("save", "signed", f"[{Q}('.gm-chat-notice').hidden, {Q}('.gm-chat-gate').hidden, !{Q}('.gm-chat-form').hidden, document.activeElement === {Q}('.gm-chat-form input')]"),
            # two lines: in the log, each a bubble over its sender; another player's line opens mute / block / report
            ("js", PEER), ("until", "__game.peers.get('zz')?.g.visible", 10000),
            ("js", LINES), ("until", f"document.querySelectorAll('.gm-chat-log li').length === 2", 10000),
            ("save", "lines", "[__game.bubbles.length, document.querySelectorAll('.gm-chat-log li.gm-me').length]"),
            ("js", f"{Q}('.gm-chat-log li:not(.gm-me)').click()"),
            ("save", "acts", f"!{Q}('.gm-chat-acts').hidden"),
            ("js", f"{Q}('[data-c=mute]').click()"),
            ("save", "muted", "[document.querySelectorAll('.gm-chat-log li').length, localStorage.getItem('vnciv-chat-mute')]"),
            # Esc closes the panel, not the game
            ("key", "Escape"), ("wait", 300),
            ("save", "esc", f"[{Q}('.gm-chat').hidden, !!{Q}('.gm')]"),
            ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]


EXPECT = ("S.hud.join() === '1,0' && S.guest.join() === 'true,true,true,true' && S.signed.join() === 'true,true,true,true'"
          " && S.age0.join() === 'true,true' && S.age1 === '[{\"t\":\"age\",\"ok\":true}]'"
          " && S.lines[0] >= 2 && S.lines[1] === 1 && S.acts === true && S.muted[0] === 1 && /0123456789ab/.test(S.muted[1])"
          " && S.esc.join() === 'true,true' || (console.log(JSON.stringify(S)), false)")
CHECKS = [
    dict(name="chat: Enter opens the panel; the first open shows the notice; a guest sees \"sign in\"; the 13+ box once; lines, bubbles, mute; Esc closes it; no emote buttons",
         url="#game=hn", init=SAVE, ready="!!window.__app", steps=steps(("key", "Enter")), expect=EXPECT),
    dict(name="chat (phone): the 💬 button opens the same panel",
         url="#game=hn", vp=(390, 844), phone=True, init=SAVE, ready="!!window.__app", steps=steps(("click", ".gm-chatbtn")), expect=EXPECT),
]
