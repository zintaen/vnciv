"""tools/regress checks: the shell of the 3D game (web/js/ext/game/mode.js) and what is lost on the way (web/js/app/refetch.js): Esc on
/travel, a key let go elsewhere, one feature's error, files that come late, a start that fails, a lost graphics context over the city.
Without a browser: web/js/ext/game/session.test.mjs, lost.test.mjs, app/refetch.test.mjs. An old build's visitor: tools/smoke_update.py."""
from regress.common import *  # noqa: F401,F403

SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 200, y: 60, yaw: 1.2}}));"
UP = "Boolean(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)"
STREET = [("js", "__game.flight && dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"), ("until", "!__game.flight", 60000), ("js", "__game.panel(false); __game.canvas.focus()")]
# (the game says on the console what failed, once; these checks make it fail on purpose: kept in __said, not on the console, where the suite counts it)
HEAR = "window.__said = []; for (const k of ['error', 'warn']) { const was = console[k]; console[k] = (...a) => (/^(game|travel|people|life3d|street)/.test(String(a[0])) ? __said.push(String(a[0])) : was.apply(console, a)); }"
# (no answer for what matches, on the page's own thread, as long as __down)
DOWN = "window.__down = true; window.__asked = []; { const f = window.fetch; window.fetch = (u, o) => { const a = String(u?.url ?? u); if (!__down || !%s.test(a)) return f(u, o); __asked.push(a.split('/').pop()); return Promise.reject(new TypeError('down')); }; }"
SMALL = (480, 300) # (drawn in software a frame of the usual size takes 5 s, and a square is built between two frames: 100 s and more before the first stands, with nothing lost at all)
SHOW = " || (console.log(JSON.stringify(S)), false)"
SAID = "[location.pathname, !!document.querySelector('#travel-boot [role=alert]'), !!document.querySelector('#travel-boot button'), !!document.querySelector('#travel-boot a'), !!window.__game?.world].join()"
KEY = "(t, k, e = window) => e.dispatchEvent(new KeyboardEvent(t, {key: k, bubbles: true}))"

CHECKS = [
    dict(name="game shell: on /travel Esc closes the menu and a dialog, and with nothing open opens the menu; a walk key let go over the menu's button lets the player stand",
         url="travel#game=hcm", ready=UP, ready_s=UP_S, init=SAVE,
         steps=[*STREET, ("key", "Escape"), ("save", "menu", "__game.panelOpen()"), ("key", "Escape"), ("save", "shut", "__game.panelOpen()"),
                ("js", "__game.charDialog(false)"), ("wait", 300, "the window"), ("key", "Escape"), ("save", "dialog", "[__game.dialogOpen(), location.pathname, !!__game.world].join()"),
                ("js", f"__game.canvas.focus(); ({KEY})('keydown', 'w', __game.canvas)"), ("save", "held", "__game.keys.size"),
                ("js", f"const b = document.querySelector('.gm [data-act=settings]'); b.focus(); ({KEY})('keyup', 'w', b)"), ("save", "free", "__game.keys.size")],
         expect="S.menu === true && S.shut === false && S.dialog === 'false,/travel,true' && S.held === 1 && S.free === 0" + SHOW),
    dict(name="game shell: on /travel the name plate has ward and province, none by a border before the outlines are in, then the right one, and the clock runs; the outlines' file, away for a while, is asked for once in 10 s",
         url="travel#game=hcm", ready=UP, ready_s=UP_S, vp=SMALL, init=SAVE + DOWN % r"/data\/admin_geo\.json/",
         steps=[*STREET, ("until", "/., ./.test(document.querySelector('.gm-ward').textContent)", 60000), ("save", "ward", "document.querySelector('.gm-ward').textContent"),
                ("until", "!!__game.stream?.detail", 120000), ("js", "__game.stream.detail.province = () => 'DNI'; __game.px = 15700; __game.py = 27; __asked.length = 0"),  # (by the border: the street square there has one province for all of it, Dong Nai, the spot is TP. Ho Chi Minh's; the plate said the square's until the outlines came. Said for it here: drawn in software the square itself takes minutes)
                ("until", "__asked.length > 0", 60000), ("wait", 2000, "the plate is read again twice a second"), ("save", "border", "document.querySelector('.gm-ward').textContent"), ("js", "__asked.length = 0"), ("until", "__asked.length > 0", 60000), ("save", "asked", "[...Array(50)].map(() => __game.app.loadData('admin_geo').catch(() => 0)) && __asked.length"),
                ("js", "document.querySelector('.gm-clock b').textContent = ''"), ("wait", 10000, "ten seconds of play: the runner counts every error on the console"),
                ("save", "later", "__asked.length"), ("save", "clock", "document.querySelector('.gm-clock b').textContent"), ("js", "__down = false"),
                ("until", "document.querySelector('.gm-ward').textContent", 90000), ("save", "edge", "document.querySelector('.gm-ward').textContent"),
                ("js", "__game.px -= 25000; __game.py += 12000"), ("wait", 3000, "the plate is read again twice a second"), ("save", "far", "document.querySelector('.gm-ward').textContent")],
         expect="/., /.test(S.ward) && S.border === '' && S.edge === S.ward.split(', ')[1] && S.far === S.edge && S.later - S.asked <= 2 && /^\\d\\d:\\d\\d$/.test(S.clock)" + SHOW),
    dict(name="game shell: a feature that throws in every frame is said once and the game goes on",
         url="travel#game=hcm", ready=UP, ready_s=UP_S, init=SAVE + HEAR,
         steps=[*STREET, ("js", "import(new URL('js/ext/game/registry.js', document.baseURI).href).then((R) => { R.register('feature', {id: 'broken', order: -1, frame() { window.__threw = (window.__threw || 0) + 1; throw new Error('on purpose'); }}); __game.kick(); })"),
                ("until", "window.__threw >= 5", 60000), ("save", "said", "__said.filter((x) => /broken/.test(x)).length")],
         expect="S.said === 1" + SHOW),
    dict(name="game shell: the people's and the models' files get no answer for a while: they come once the line is back, without a page load",
         url="travel#game=hcm", ready=UP, ready_s=UP_S, vp=SMALL, init=SAVE + HEAR + DOWN % r"/assets\/game\/(chars\/|kit\.json)/",
         steps=[*STREET, ("js", "window.__page = 1"), ("until", "__asked.length > 0", 60000), ("wait", 12000, "the quick tries and the first later one go by"),
                ("save", "none", "[!!__game.me?.userData.char, __asked.length < 60].join()"), ("js", "__down = false; dispatchEvent(new Event('online'))"),
                ("until", "!!__game.me?.userData.char && !!__game.live.crowd", 180000), ("save", "page", "window.__page")],
         expect="S.none === 'false,true' && S.page === 1" + SHOW),
    dict(name="game shell: the country's squares get no answer for a while: the ground comes to who stands still",
         url="travel#game=hcm", ready=UP, ready_s=UP_S, vp=SMALL, init=SAVE + HEAR + DOWN % r"/_country_[^/]*\.pmtiles/",
         steps=[*STREET, ("until", "__asked.length > 0", 60000), ("wait", 8000, "the quick tries go by"), ("save", "none", "[__game.stream.stats.tiles, __asked.length < 200].join()"),
                ("js", "__down = false; dispatchEvent(new Event('online'))"), ("until", "__game.stream.stats.tiles > 0", 420000),  # (the game asks again 1 ms after the line is back; the first square stands 22 to 69 frames on: 0.4 and 1.2 s on a graphics chip, 167 to 216 s drawn in software, twelve tries, 2026-12-28)
                ("save", "still", "[__game.px, __game.py].every(Number.isFinite)")],
         expect="S.none === '0,true' && S.still" + SHOW),
    dict(name="game shell: /travel that cannot load says so with a way on, and stays there",
         url="travel#game=hcm", ready="!!document.querySelector('#travel-boot [role=alert]')", init=SAVE + HEAR + DOWN % r"/data\/game\/manifest\.json/",
         steps=[("save", "said", SAID)], expect="S.said === '/travel,true,true,true,false'" + SHOW),
    dict(name="game shell: /travel without WebGL 2 says so with a way on",
         url="travel#game=hcm", ready="!!document.querySelector('#travel-boot [role=alert]')",
         init=SAVE + HEAR + "{ const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k === 'webgl2' ? null : g.call(this, k, ...a); }; }",
         steps=[("save", "said", SAID), ("save", "why", "/WebGL 2/.test(document.querySelector('#travel-boot').textContent)")], expect="S.said === '/travel,true,true,true,false' && S.why" + SHOW),
    dict(name="game shell: a lost graphics context while one looks down on the city: the picture goes on after it",
         url="travel", ready=UP, init=SAVE, gpu=True,
         steps=[("save", "above", "!!__game.flight"), ("js", "window.__lose = __game.world.renderer.getContext().getExtension('WEBGL_lose_context'); __lose.loseContext()"), ("until", "!!__game.broken", 60000),
                ("wait", 400, "the game stands still"), ("js", "__lose.restoreContext()"), ("until", "!__game.broken && " + UP, 180000), ("js", "window.__f0 = __game.frames"), ("until", "__game.frames > __f0 + 20", 60000), ("save", "on", "!!__game.flight")],
         expect="S.above && S.on" + SHOW),
]
