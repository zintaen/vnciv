"""tools/regress checks: review fixes (live deploy): the player's figure, vehicles, trips, sign-in on a new device."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- review fixes (live deploy): the player's figure, vehicles, trips, sign-in on a new device ---
    dict(name="game: a look change keeps the rigged character, also on a vehicle, and getting off still works",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.me.userData.char", 180000),
                # (parked vehicles are planned once the world core's road graph and sim exist, in idle time: wait for them)
                ("until", "__game.live.parked.length > 0", 60000), ("wait", 500), ("js", "window.dispatchEvent(new Event('blur'))"),  # (then no frames: software GL is slow)
                ("js", "__game.setLook('121050')"),
                # (humans: a look whose body part is not loaded yet streams in, then swaps in: wait for it)
                ("until", "__game.me.userData.char && __game.me.parent === __game.world.scene && __game.lookWant === '121050'", 90000), ("save", "rig", "!!__game.me.userData.char && __game.me.parent === __game.world.scene"),
                ("js", "window.__on = __game.live.getOn(__game.live.parked[0], __game.me); __game.setLook('221050')"),
                ("until", "__game.me.userData.char && __game.lookWant === '221050' && __game.me.parent && __game.me.parent !== __game.world.scene", 90000),
                ("save", "seat", "[__on, !!__game.live.car, !!__game.me.userData.char, !!__game.me.parent && __game.me.parent !== __game.world.scene]"),
                ("js", "__game.live.car.st.v = 0; window.__off = __game.live.getOff(__game.me)"),
                ("save", "off", "[!!__off, !__game.live.car, __game.me.parent === __game.world.scene]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.rig && S.seat.join() === 'true,true,true,true' && S.off.join() === 'true,true,true' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: signing in on a new device closes the forced character dialog and opens the home city with the account's look",
         steps=[("js", "localStorage.removeItem('vnciv-game'); localStorage.removeItem('vnciv-save')"), ("until", "__app.game"), ("js", "__app.game.open()"), ("until", "document.querySelector('.gm-dialog input[name=name]')"),
                ("js", "__game.signedIn({name: 'Lan', home: 'HN', look: '121050', email: 'lan@example.com'}, false)"),
                ("until", "__game.world && __game.cityId && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "s", "[document.querySelector('.gm-dialog').hidden, __game.save.char.look, !!__game.mustCreate]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.s.join() === 'true,121050,false' || (console.log(JSON.stringify(S)), false)"),
    # (the download fails until __allow: every try while the scene opens fails, however its loads interleave)
    # (the step that asks init() again waits for its answer; `then` wants it to be true)
    dict(name="game: a failed character download is tried again (rigged figures and vehicles not lost until a reload)",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
                              "(() => { const f = window.fetch, w = console.warn; let n = 0; window.fetch = (u, ...a) => (/chars\\/people-base\\.glb\\.gz/.test(String(u)) && !window.__allow && ++n ? Promise.resolve(new Response(null, {status: 503})) : f(u, ...a));"
                              " console.warn = (...a) => (/^game chars/.test(String(a[0])) ? 0 : w(...a)); })()",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, "every download fails until __allow: the window shows the figure stays missing"),
                ("save", "first", "!!__game.me.userData.char"), ("js", "window.__allow = true; __game.live.init().then((ok) => { window.__ok = ok; })"),
                ("js", "__game.setLook(__game.lookCode())"), ("until", "!!__game.me.userData.char", 30000), ("save", "then", "[__ok, !!__game.me.userData.char]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.first === false && S.then.join() === 'true,true' || (console.log(JSON.stringify(S)), false)"),
    # (the first download hangs until __allow, then fails: an init() asked meanwhile joins that load and must not return
    # its false; the race CI hit when the retry came before the first failing load had settled)
    dict(name="game: a character load asked while a failing one is still pending tries again on its own",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
                              "(() => { const f = window.fetch, w = console.warn; let held = false; window.fetch = (u, ...a) => (/chars\\/people-base\\.glb\\.gz/.test(String(u)) && !held && (held = true)"
                              " ? new Promise((ok) => { const t = setInterval(() => { if (window.__allow) { clearInterval(t); ok(new Response(null, {status: 503})); } }, 50); }) : f(u, ...a));"
                              " console.warn = (...a) => (/^game chars/.test(String(a[0])) ? 0 : w(...a)); })()",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("save", "first", "!!__game.me.userData.char"), ("js", "__game.live.init().then((ok) => { window.__ok = ok; }); window.__allow = true"),
                ("until", "window.__ok !== undefined", 240000), ("save", "ok", "window.__ok")],  # (the whole crowd library is read a second time: over 60 s on a slow machine; one that never tries again never ends)
         expect="S.first === false && S.ok === true || (console.log(JSON.stringify(S)), false)"),
]
