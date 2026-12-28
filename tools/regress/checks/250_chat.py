"""tools/regress checks: the role-play's free-text chat panel (owner 2026-12-06; web/js/ext/game/chat.js, features/chat.js).
The suite's server has no Worker (no presence rooms): the page is told it is online (__game.online) and the
server's lines are handed to the mode's hook as net.js would. The server's side is worker/chat.test.mjs."""
# (chat ships switched off: ?online=1 turns it on, on this machine only; web/js/ext/game/online.js, check 296)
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
            # the HUD: one chat opener; no emote buttons or greetings panel
            ("save", "hud", "[document.querySelectorAll('.gm [data-opens=game-chat]').length, document.querySelectorAll('.gm-social, [data-emote], [data-greet], [data-act=greets]').length]"),
            ("js", "__game.online = true; __game.player = null; __game.canvas.focus()"),
            open_step,
            ("until", f"__game.chat && !{Q}('.gm-chat').hidden", 60000),
            # a guest: the reference's one "sign in to chat" in the input's place, its line of hints; no notice, no 13+ box
            ("save", "guest", f"[!{Q}('.gm-chat [data-c=signin]').hidden, {Q}('.gm-chat-form input').hidden, /^\\/ /.test({Q}('.gm-chat-hint').textContent),"
                              f" document.querySelectorAll('.gm-chat-notice, .gm-chat-gate, .gm-chat-acts, [data-c=tag], [data-c=near], [data-c=age13]').length]"),
            # signed in: the input, focused
            ("js", "window.__sent = []; __game.room = {send: (m) => __sent.push(m), close() {}}; __game.netState = 'on'; __game.player = {name: 'Lan'}; __game.chat.close(); __game.chat.open()"),
            ("save", "signed", f"[{Q}('.gm-chat [data-c=signin]').hidden, !{Q}('.gm-chat-form input').hidden, document.activeElement === {Q}('.gm-chat-form input')]"),
            # a line starting with / goes to those nearby only; the server's refusal shows on the status line
            ("js", f"{Q}('.gm-chat-form input').value = '/ chào'; {Q}('.gm-chat-form').requestSubmit(); __game.hooks('chatState', {{t: 'chatx', s: 'slow'}}); __game.room = null"),
            ("save", "sent", f"[JSON.stringify(__sent.filter((m) => m.t === 'chat')), !!{Q}('.gm-chat-st').textContent]"),
            # two lines: in the log (escaped), each a bubble over its sender
            ("js", PEER), ("until", "__game.peers.get('zz')?.g.visible", 60000),
            # (the bubbles are counted as the lines come: each lives 6 s of wall time, and CI's software GL can draw a
            # heavy 3D frame in about a second, so a count after the log's wait could find them gone)
            ("js", LINES + "; window.__bubbles = __game.bubbles.length"), ("until", f"document.querySelectorAll('.gm-chat-log li').length === 2", 60000),
            ("save", "lines", "[__bubbles, !document.querySelector('.gm-chat-log b')?.children.length]"),
            # Esc closes the panel, not the game
            ("key", "Escape"), ("wait", 300),
            ("save", "esc", f"[{Q}('.gm-chat').hidden, !!{Q}('.gm')]"),
            ("js", "__game.exit()"), ("wait", 800, TEARDOWN)]


EXPECT = ("S.hud.join() === '1,0' && S.guest.join() === 'true,true,true,0' && S.signed.join() === 'true,true,true'"
          " && S.sent[0] === '[{\"t\":\"chat\",\"text\":\"chào\",\"near\":true}]' && S.sent[1] === true"
          " && S.lines[0] >= 2 && S.lines[1] === true && S.esc.join() === 'true,true' || (console.log(JSON.stringify(S)), false)")
CHECKS = [
    dict(name="chat: Enter opens the reference's compact panel; a guest sees \"sign in to chat\"; / sends to those nearby; lines and bubbles; Esc closes it; no notice, 13+ box, mute or tag button",
         url="?online=1#game=hn", init=SAVE, ready="!!window.__app", steps=steps(("key", "Enter")), expect=EXPECT),
]
