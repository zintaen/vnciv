"""tools/regress checks: role-play (G1)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- role-play (G1) ---
    dict(name="game: a game= link resumes the player's own scene (no teleport); Back closes the card, then leaves to the atlas the link showed",
         url="#at=4588,7227,2&game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.cityId === 'hn' && /game=hn/.test(location.hash)"),
                ("save", "h", "location.hash"), ("js", "history.back()"), ("until", "!!document.querySelector('.gm') && document.querySelector('.gm-card').hidden", 10000), ("save", "card", "!!document.querySelector('.gm') && document.querySelector('.gm-card').hidden"),
                ("js", "history.back()"), ("until", "!document.querySelector('.gm') && !location.hash.includes('game=')", 10000), ("save", "out", "[!!document.querySelector('.gm'), location.hash.includes('game=')]")],
         expect="/game=hn/.test(S.h) && S.card === true && S.out.join() === 'false,false' || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: a first visit asks for the character before any city, then opens the home province centre (Nghệ An → Vinh)",
         steps=[("js", "localStorage.removeItem('vnciv-game'); localStorage.removeItem('vnciv-save')"), ("until", "__app.game"), ("js", "__app.game.open()"), ("until", "document.querySelector('.gm-dialog input[name=name]')"),
                ("save", "w0", "!!__game.world"), ("js", "const f = document.querySelector('.gm-form'); f.name.value = 'Lan'; f.home.value = 'NAN'; f.requestSubmit()"),
                ("until", "__game.world && __game.cityId && document.querySelector('.gm-loading').hidden"), ("save", "c", "__game.cityId"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.w0 === false && S.c === 'vinh' && !document.querySelector('.gm') || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: no teleport: a link to another scene keeps the player where they were and names the trip; no Change city button",
         url="#game=dn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: -125, y: -137, yaw: 1}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),  # (the scene's build under load: 180 s, as camera3d)
                ("until", "/Đà Nẵng/.test(window.__note = document.querySelector('.gm-toast')?.innerText || '')", 30000),  # (the trip's note, read when it shows: a fixed 1.5 s wait read it too early or too late under load)
                ("save", "c", "[__game.cityId, Math.round(__game.px), Math.round(__game.py)]"), ("save", "note", "window.__note"),
                ("save", "btn", "!!document.querySelector('.gm [data-act=city]')"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.c[0] === 'hn' && Math.abs(S.c[1] + 125) < 3 && Math.abs(S.c[2] + 137) < 3 && /Đà Nẵng/.test(S.note) && S.btn === false || (console.log(JSON.stringify(S)), false)"),
    dict(name="game: no frames while the window is unfocused, frames again on focus; walking 4 s never ends inside a building",
         url="#game=hn", init=CLOCK + ";localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden"), ("wait", 1000),
                ("js", "window.dispatchEvent(new Event('blur'))"), ("wait", 500, "the blur's last frames end before the still ones are counted"), ("js", f"({FRAMES})(2000).then((n) => window.__I = n)"), ("until", "window.__I != null", 30000),
                ("js", "window.dispatchEvent(new Event('focus'))"), ("wait", 300), ("js", f"({FRAMES})(1500).then((n) => window.__W = n)"), ("until", "window.__W != null", 30000),
                ("js", "__game.keys.add('f'); __game.kick()"), ("wait", 4000), ("js", "__game.keys.clear()"), ("save", "wall", "!__game.world.block.hit(__game.px, __game.py, 0.39)")],
         expect="window.__I <= 1 && window.__W >= 2 && S.wall || (console.log(__I, __W, S.wall), false)"),  # software GL: a few frames a second
    # (the speaker is pressed by its own click(): CI's runners timed Playwright's pointer click out now and then, on main
    # too (dependabot's run), while the sound logic is what this checks)
    dict(name="game: sound switch (3D-5): a restored 'on' is shown off until a press, the speaker's one click starts it (not off), "
              "a second click stops it; the atlas's own ambient sound is quiet under the game",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'})); localStorage.setItem('vnciv-game-sound', 'on')",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.snd"),
                ("save", "r0", "[__game.snd.on, __game.snd.live, document.querySelector('.gm [data-act=sound]').getAttribute('aria-pressed')]"),
                ("js", "document.querySelector('.gm [data-act=sound]').click()"), ("wait", 400),
                ("save", "r1", "[__game.snd.live, document.querySelector('.gm [data-act=sound]').textContent, localStorage.getItem('vnciv-game-sound')]"),
                ("js", "document.querySelector('.gm [data-act=sound]').click()"), ("wait", 400),
                ("save", "r2", "[__game.snd.live, document.querySelector('.gm [data-act=sound]').getAttribute('aria-pressed'), localStorage.getItem('vnciv-game-sound')]"),
                ("js", "__app.atmos.sound.set(true)"), ("key", "Shift"), ("wait", 1500, "the atlas's sound must stay quiet after a key press under the game: a window"), ("save", "atlas", "__app.atmos.sound.playing"),
                ("js", "__app.atmos.sound.set(false); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.r0.join() === 'true,false,false' && S.r1.join() === 'true,🔊,on' && S.r2.join() === 'false,false,off' && S.atlas === false || (console.log(JSON.stringify(S)), false)"),
    # the 3D's memory budget, desktop only (owner 2026-12-08; ARCHITECTURE): memory B (true JS peak + ArrayBuffers held +
    # DOM side) <= 3072 MB and GPU <= 2048 MB, medians of 5 journeys of tools/perf_heap.py on the desktop profile (1440x900,
    # no touch, no CPU throttle), on direct entry (street tiles, 4 switches, 2 rides) and entering from the 2D map at village
    # zoom; churn (c), V8's full-GC trigger, as a ratchet: main's mean x 1.10 (ci_memory's CHURN_NOISE), re-based on the
    # desktop measurement (2026-12-08, this tree = main's 3D code: direct 494 / 531, mean 512, 2 journeys; map 403-595,
    # mean 515 of 5) → 570 each; B 340 / 322 MB, GPU 152 / 77 MB. CI judges head against main measured the same way.
    dict(name="game: desktop memory within budget, direct entry (tools/perf_heap.py --desktop, median of 5)",
         cmd=["tools/perf_heap.py", "--desktop", "--budget", "3072", "--gpu-budget", "2048", "--runs", "5", "--churn", "570"]),
    dict(name="game: desktop memory within budget, entering from the 2D map (tools/perf_heap.py --desktop --from-map, median of 5)",
         cmd=["tools/perf_heap.py", "--desktop", "--budget", "3072", "--gpu-budget", "2048", "--runs", "5", "--from-map", "4588,7227,6", "--switches", "0", "--rides", "0", "--no-streets", "--churn", "570"]),
    dict(name="game: feet on the drawn street (the player and the rigged locals: none > 3 cm under or > 10 cm over world.surface, the ribbons' top)",
         url="#game=hcm", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 470, y: 318, yaw: 0.6}}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 90000), ("until", f"({FEET}).n >= 3", 60000), ("save", "f", FEET)],  # (the rigged locals have loaded)
         expect="S.f.n >= 3 && S.f.bad === 0 || (console.log(JSON.stringify(S)), false)"),
    dict(name="2D: a click opens the province the tooltip names, also where the real outline and the hex disagree (border cells)",
         steps=[("until", "__app.w.admin"), ("js", "__app.ui.setMapItem('crops', false)"),  # (a crop's own tooltip is not the province's)
                ("js", "__app.flyTo(__app.w.grid.cx(3507), __app.w.grid.cy(3507), 4, 0)"), ("wait", 1500),
                ("mouse", 720, 450), ("mouse", 721, 450), ("wait", 400), ("save", "tip", "document.getElementById('tooltip')?.innerText || ''"),
                ("click", "#map"), ("until", "__app.state.selectedState != null", 10000), ("save", "sel", "__app.state.selectedState == null ? null : __app.w.raw.states[__app.state.selectedState].name"),
                ("save", "hex", "__app.w.raw.states[__app.w.raw.owner[__app.w.grid.cellAt(...__app.cam.toWorld(720, 450))]].name")],
         expect="S.sel === S.hex && S.tip.includes(S.hex) || (console.log(JSON.stringify(S)), false)"),
    dict(name="links: removed keys (travel=, view3d=, measure=) leave the address on desktop; a corrected an= link adds no history entry",
         url="#lens=income&measure=1&travel=2&view3d=1", steps=[("until", "!/measure|travel|view3d/.test(location.hash) && __app.state.lens?.id === 'income'", 20000), ("save", "old", "[location.hash, history.length]"),
                ("goto", "#an=sources&pg=bogus"), ("until", "__app.mode === 'analysis' && !location.hash.includes('bogus')", 20000), ("wait", 1000, "no history entry may follow the rewrite: a window"), ("save", "an", "[location.hash, history.length]")],
         expect="!/measure|travel|view3d/.test(S.old[0]) && S.old[0].includes('lens=income') && S.old[1] === 2 && S.an[1] === 4 && !S.an[0].includes('bogus') || (console.log(JSON.stringify(S)), false)"),
    dict(name="2D: a national park's hexes give its tooltip (outline from OSM), none under a lens",
         steps=[("until", "__app.data?.wonders"), ("js", "window.__pk = __app.data.wonders.wonders.find((w) => w.name === 'Vườn quốc gia Cát Tiên'); window.__pc = __pk.cells.find((c) => c !== __pk.cell && !__app.w.cityByCell.has(c))"),
                ("js", "__app.flyTo(__app.w.grid.cx(__pc), __app.w.grid.cy(__pc), 5, 0)"), ("wait", 1500),
                ("mouse", 720, 450), ("mouse", 721, 450), ("wait", 400), ("save", "tip", "document.getElementById('tooltip')?.innerText || ''"),
                ("js", "__app.setLens('income')"), ("until", "__app.state.lens"), ("wait", 1500),
                ("mouse", 722, 450), ("mouse", 721, 451), ("wait", 400), ("save", "lens", "document.getElementById('tooltip')?.innerText || ''")],
         expect="/Cát Tiên/.test(S.tip) && !/Cát Tiên/.test(S.lens) || (console.log(JSON.stringify(S)), false)"),
    # (KTX2 on, ground.js: the desktop ground layer arrays arrive after the first tiles, behind the detail textures in the
    # one transcoder worker and the scene build's long tasks; they must not fall back to WebP for being slow. The
    # transcoder's wasm is held 25 s here, as a busy main thread held its replies: a per-load 20 s limit gave them up)
    dict(name="game: the ground layer arrays load as KTX2 after a slow first burst (no WebP fallback for a busy transcoder)",
         url="#game=hn", init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}));"
                              "(() => { const f = window.fetch; window.fetch = (u, ...a) => (/basis_transcoder\\.wasm/.test(String(u?.url || u)) ? new Promise((ok) => setTimeout(ok, 25000)).then(() => f(u, ...a)) : f(u, ...a)); })()",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000),
                ("js", "import('./js/ext/game/ground.js').then((m) => { window.__G = m.GROUND; }); import('./js/ext/game/world/ktx2.js').then((m) => { window.__K = m; })"),
                # (300 s: CI's 4-vCPU software-GL runner took 150-160 s here after the 25 s hold, locally 4x-throttled ~35 s;
                # the check is about the format, not the speed)
                ("until", "window.__G && __G.uGA.value", 300000), ("save", "g", "[!!__G.uGA.value.isCompressedArrayTexture, !!__G.uGN.value.isCompressedArrayTexture, __K.ktxOK()]"),
                ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.g.join() === 'true,true,true' || (console.log(JSON.stringify(S)), false)"),
]
