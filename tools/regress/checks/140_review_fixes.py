"""tools/regress checks: review fixes (live deploy): the player's figure, vehicles, trips, sign-in on a new device."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- review fixes (live deploy): the player's figure, vehicles, trips, sign-in on a new device ---
    dict(name="game: a look change keeps the rigged character, also on a vehicle, and getting off still works",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.me.userData.char"),
                # (parked vehicles are planned once the world core's road graph and sim exist, in idle time: wait for them)
                ("until", "__game.live.parked.length > 0"), ("wait", 500), ("js", "window.dispatchEvent(new Event('blur'))"),  # (then no frames: software GL is slow)
                ("js", "__game.setLook('121050')"),
                # (humans: a look whose body part is not loaded yet streams in, then swaps in: wait for it)
                ("until", "__game.me.userData.char && __game.me.parent === __game.world.scene && __game.lookWant === '121050'", 30000), ("save", "rig", "!!__game.me.userData.char && __game.me.parent === __game.world.scene"),
                ("js", "window.__on = __game.live.getOn(__game.live.parked[0], __game.me); __game.setLook('221050')"),
                ("save", "seat", "[__on, !!__game.live.car, !!__game.me.userData.char, !!__game.me.parent && __game.me.parent !== __game.world.scene]"),
                ("js", "__game.live.car.st.v = 0; window.__off = __game.live.getOff(__game.me)"),
                ("save", "off", "[!!__off, !__game.live.car, __game.me.parent === __game.world.scene]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.rig && S.seat.join() === 'true,true,true,true' && S.off.join() === 'true,true,true' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: a trip stays busy until the next scene settles; a destination that fails to load shows the player again",
         url="#game=hn", reduced=True, init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 500), ("js", "window.dispatchEvent(new Event('blur'))"),
                ("js", "__game.travelDialog().then(() => { const o = __game.trips[0]; __game.closeDialog(); __game.enter = () => new Promise((r) => setTimeout(() => r(false), 2500)); __game.trip(o); })"),
                ("until", "!!__game.ride", 20000), ("save", "rode", "!!__game.ride"), ("js", "__game.rideDone(__game.ride.step(0))"), ("wait", 300),  # (the ride's end, without its frames)
                ("save", "mid", "__game.riding"), ("js", "__game.travelDialog()"), ("wait", 400), ("save", "dlg", "__game.dialogOpen()"),
                ("until", "!__game.riding && __game.me.visible", 20000), ("save", "end", "[!!__game.riding, __game.me.visible, __game.cityId]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.rode && S.mid === true && S.dlg === false && S.end.join() === 'false,true,hn' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: signing in on a new device closes the forced character dialog and opens the home city with the account's look",
         steps=[("js", "localStorage.removeItem('vnciv-game'); localStorage.removeItem('vnciv-save')"), ("until", "__app.game"), ("js", "__app.game.open()"), ("until", "document.querySelector('.gm-dialog input[name=name]')"),
                ("js", "__game.signedIn({name: 'Lan', home: 'HN', look: '121050', email: 'lan@example.com'}, false)"),
                ("until", "__game.world && __game.cityId && document.querySelector('.gm-loading').hidden"),
                ("save", "s", "[document.querySelector('.gm-dialog').hidden, __game.save.char.look, !!__game.mustCreate]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.s.join() === 'true,121050,false' || (console.log(JSON.stringify(S)), false)"),
    # (the download fails until __allow: every try while the scene opens fails, however its loads interleave)
    dict(name="game: a failed character download is tried again (rigged figures and vehicles not lost until a reload)",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
                              "(() => { const f = window.fetch, w = console.warn; let n = 0; window.fetch = (u, ...a) => (/chars\\/people-base\\.glb\\.gz/.test(String(u)) && !window.__allow && ++n ? Promise.resolve(new Response(null, {status: 503})) : f(u, ...a));"
                              " console.warn = (...a) => (/^game chars/.test(String(a[0])) ? 0 : w(...a)); })()",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 1500, "every download fails until __allow: the window shows the figure stays missing"),
                ("save", "first", "!!__game.me.userData.char"), ("js", "window.__allow = true; __game.live.init().then((ok) => { window.__ok = ok; })"), ("until", "window.__ok !== undefined"),
                ("js", "__game.setLook(__game.lookCode())"), ("until", "!!__game.me.userData.char", 30000), ("save", "then", "[__ok, !!__game.me.userData.char]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.first === false && S.then.join() === 'true,true' || (console.log(JSON.stringify(S)), false)"),
    # (the first download hangs until __allow, then fails: an init() asked meanwhile joins that load and must not return
    # its false; the race CI hit when the retry came before the first failing load had settled)
    dict(name="game: a character load asked while a failing one is still pending tries again on its own",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
                              "(() => { const f = window.fetch, w = console.warn; let held = false; window.fetch = (u, ...a) => (/chars\\/people-base\\.glb\\.gz/.test(String(u)) && !held && (held = true)"
                              " ? new Promise((ok) => { const t = setInterval(() => { if (window.__allow) { clearInterval(t); ok(new Response(null, {status: 503})); } }, 50); }) : f(u, ...a));"
                              " console.warn = (...a) => (/^game chars/.test(String(a[0])) ? 0 : w(...a)); })()",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"),
                ("save", "first", "!!__game.me.userData.char"), ("js", "__game.live.init().then((ok) => { window.__ok = ok; }); window.__allow = true"),
                ("until", "window.__ok !== undefined", 60000), ("save", "ok", "window.__ok")],
         expect="S.first === false && S.ok === true || (console.log(JSON.stringify(S)), false)"),
]
