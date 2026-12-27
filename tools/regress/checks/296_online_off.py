"""tools/regress checks: playing together, chat and the accounts they need are off (owner 2026-12-26; the one switch:
web/js/ext/game/online.js). A two-minute session on a page that thinks its Worker is there (?api=1): nothing asks one of
their servers, none of their lazy files loads, no key, tab, button or word of them shows. The same session with the switch
on (?online=1) must see all of these, or the check looks at nothing. The Worker's side: worker/worker.test.mjs. What stays: deleting an old account, asked for by the person (web/js/ext/game/oldaccount.js)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# every way out of the page is written down; what goes to the Worker is answered here (the suite's server has none)
INIT = ("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
        " performance.setResourceTimingBufferSize(20000); window.__out = [];"
        " { const api = (u) => /\\/api\\//.test(String(u?.url ?? u)), f = window.fetch, W = window.WebSocket, b = navigator.sendBeacon.bind(navigator);"
        " window.fetch = (u, o) => { if (/quests\\.json/.test(String(u?.url ?? u))) return new Promise((ok) => { window.__late = ok; }).then(() => f(u, o)); if (!api(u)) return f(u, o); __out.push(String(u?.url ?? u)); return Promise.resolve(new Response('{\"ok\":true}', {headers: {'Content-Type': 'application/json'}})); };"
        " window.WebSocket = function (u) { __out.push(String(u)); return { readyState: 0, send() {}, close() {} }; }; window.WebSocket.OPEN = W.OPEN;"
        " window.EventSource = function (u) { __out.push(String(u)); return { close() {} }; };"
        " const open = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...a) { if (api(u)) __out.push(String(u)); return open.call(this, m, u, ...a); };"
        " navigator.sendBeacon = (u, d) => { if (api(u)) { __out.push(String(u)); return true; } return b(u, d); }; }")
WORDS = r"/trò chuyện|\bchat\b|người chơi|trực tuyến|online|đăng nhập|sign in|tài khoản|account|chơi chung|co-op|bảng xếp hạng|leaderboard|khám phá khác|other explorers/i"
# all the mode shows: the HUD, every tab of the settings, the character's and the quests' windows, and the map's own button
SEEN = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), words = [];"
        " const say = (e) => { for (const n of [e, ...e.querySelectorAll('*')]) for (const x of [n.title, n.getAttribute?.('aria-label'), n.placeholder, ...[...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data)]) if (x && " + WORDS + ".test(x)) words.push(x.trim()); };"
        " G.panel(true); const tabs = [...document.querySelectorAll('.gm-tab')].map((b) => b.dataset.tab); for (const id of tabs) { G.renderTab(id); say(G.el); } G.panel(false);"
        " G.charDialog(false); await T(300); say(G.el); G.closeDialog();"
        " G.canvas.focus(); dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true})); await T(300); /* (pressed once, before the quests are in: they open when they come) */ for (let i = 0; i < 200 && G.$('.gm-dialog').hidden; i++) { window.__late?.(); await T(100); }"
        " const quests = !G.$('.gm-dialog').hidden; for (const id of [...document.querySelectorAll('[data-qtab]')].map((b) => b.dataset.qtab)) { document.querySelector(`[data-qtab=${id}]`).click(); await T(200); say(G.el); } G.closeDialog();"
        " const b = document.getElementById('btn-game'); if (b) say(b);"
        " return { tabs: tabs.join(), quests, opens: [...document.querySelectorAll('.gm [data-opens]')].map((x) => x.dataset.opens).filter((x) => /chat|account/.test(x)).join(), words: [...new Set(words)] }; })()")
KEYS = [s for k in ("Enter", "/", "t", "o") for s in (("js", "__game.canvas.focus()"), ("key", k), ("wait", 1500, "a lazy file its key would load"), ("save", f"key {k}", "[...document.querySelectorAll('.gm-chat, .gm-chaseask, .gm-chase, .gm-dialog')].filter((e) => !e.hidden).map((e) => e.className).join() + [...document.querySelectorAll('.gm-toast > div')].map((e) => e.textContent).filter((x) => " + WORDS + ".test(x)).join()"), ("js", "__game.chat?.close(); __game.closeDialog()"))]
LAZY = "performance.getEntriesByType('resource').map((e) => e.name.split('?')[0]).filter((u) => /\\/(chat|coop|vi-chat)\\.js$/.test(u) && !/features/.test(u)).map((u) => u.split('/').pop()).sort().join()"


def session(query):
    return dict(url=f"?api=1{query}#game=hn", init=INIT, ready="!!window.__app",
                steps=[("until", GAME_READY, 180000), ("js", "window.__t0 = performance.now()"), ("save", "seen", SEEN), *KEYS,
                       # (walking about, for two minutes from the arrival)
                       ("js", "window.__walk = setInterval(() => { const k = Math.random() < 0.5 ? 'w' : 'd'; dispatchEvent(new KeyboardEvent('keydown', {key: k})); setTimeout(() => dispatchEvent(new KeyboardEvent('keyup', {key: k})), 1500); }, 2000)"),
                       ("until", "performance.now() - __t0 > 120000", 130000), ("js", "clearInterval(__walk)"),
                       ("save", "lazy", LAZY), ("save", "state", "[__game.online, !!__game.room]"), ("js", "__game.exit()"), ("wait", 7500, "the map's own count of who is online is asked 6 s after the load"),
                       ("save", "out", "[...new Set(__out.map((u) => u.replace(/^.*\\/api\\//, '').split('?')[0]))].sort().join()")])


SHOW = " || (console.log(JSON.stringify(S)), false)"
_OLD = "performance.getEntriesByType('resource').some((e) => /oldaccount\\.js/.test(e.name))"
CHECKS = [
    dict(name="online off: an old account can still be deleted (About this map, Privacy): nothing is loaded or asked before the button is pressed and the form sent",
         url="?api=1", init=INIT + " window.__body = []; { const f = window.fetch; window.fetch = (u, o) => { if (/auth/.test(String(u))) __body.push(o.body); return f(u, o); }; }", ready="!!window.__app?.pedia",
         steps=[("js", "__app.pedia.open('About this map')"), ("until", "!!document.querySelector('[data-old-account]')", 30000), ("wait", 1500, "a request that would leave by itself"), ("save", "before", f"[__out.length, {_OLD}]"),
                ("click", "[data-old-account]"), ("until", "!!document.querySelector('.old-account')", 15000), ("save", "open", f"[__out.length, {_OLD}]"),
                ("js", "(() => { const f = document.querySelector('.old-account'); f.email.value = 'x'; f.pin.value = '12'; f.requestSubmit(); })()"), ("wait", 300, "a wrong form is not sent"), ("save", "wrong", "[__out.length, document.querySelector('.old-account [role=alert]').textContent.length > 0]"),
                ("js", "(() => { const f = document.querySelector('.old-account'); f.email.value = 'mock@example.com'; f.pin.value = '482913'; f.requestSubmit(); })()"), ("until", "!document.querySelector('.old-account')", 30000),
                ("save", "asked", "__out.map((u) => u.replace(/^.*\\/api\\//, ''))"), ("save", "pin", "__body.some((b) => b.includes('482913'))"), ("save", "said", "[...document.querySelectorAll('.pd-body [role=status]')].map((e) => e.textContent).join()")],
         expect="S.before.join() === '0,false' && S.open.join() === '0,true' && S.wrong.join() === '0,true' && S.asked.join() === 'auth/login,auth/delete' && !S.pin && S.said === 'Tài khoản của bạn đã bị xoá.' || (console.log(JSON.stringify(S)), false)"),
    dict(name="online off: two minutes of play ask no game or chat server; no chat, co-op or account file, key, tab, button or word", **session(""),
         expect="S.out === '' && S.lazy === '' && S.state.join() === 'false,false' && S.seen.quests && S.seen.opens === '' && !S.seen.words.length && !S.seen.tabs.includes('online')"
                " && ['Enter', '/', 't', 'o'].every((k) => S['key ' + k] === '')" + SHOW),
    dict(name="online on (?online=1, a developer's page): the same session sees the servers asked, the files, the keys, the tab and the words", **session("&online=1"),
         expect="S.out.includes('auth/me') && S.out.includes('presence') && S.lazy.includes('chat.js') && S.lazy.includes('coop.js') && S.lazy.includes('vi-chat.js') && S.state.join() === 'true,true'"
                " && S.seen.opens.includes('game-chat') && S.seen.opens.includes('game-account') && S.seen.words.includes('Trò chuyện') && S.seen.tabs.includes('online') && S['key Enter'].includes('gm-chat')" + SHOW),
]
