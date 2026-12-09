"""tools/regress checks: phase G: one 'Đo & phạm vi' tool, grouped More menu, fly-alongs in their stories."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- phase G: one "Đo & phạm vi" tool, grouped More menu, fly-alongs in their stories ---
    # --- phase J: the four-button top bar, 📊 Số liệu, measure / 3D gone ---
    dict(name="top bar: four buttons in order (Role-play accent, Journeys, Data, ⋯); the ⋯ menu holds share, help, language, the author",
         url="?lang=en", steps=[("settle",), ("click", "#btn-more"), ("wait", 200)],
         expect="[...document.querySelectorAll('#topbar .tb-primary > button, #topbar .tb-primary > .tb-menu > button')].map((b) => b.id).join()==='btn-game,btn-journeys,btn-data,btn-more' "
                "&& getComputedStyle(document.getElementById('btn-game')).backgroundImage.includes('gradient') && document.getElementById('btn-game').getAttribute('aria-label').startsWith('Role-play') "
                "&& ['btn-share','btn-help','btn-lang','btn-coffee'].every((id) => document.getElementById(id)?.closest('#tb-menu-list') && document.getElementById(id).getClientRects().length) "
                "&& [...document.querySelectorAll('#tb-menu-list .tbm-g:not([hidden])')].map((g) => g.dataset.section).join()==='share,app' "
                "&& !document.querySelector('#btn-pedia, #btn-measure, #btn-view3d, #btn-analysis, #pedia, #yield-report') && !document.querySelector('#topbar .tb-primary .btn-ext')"),
    dict(name="phone bottom row: Map, search, Journeys, More (no Role-play: the 3D is desktop-only); Data in the ⋯ menu", url="?lang=en", vp=(390, 844), phone=True,
         steps=[("click", "#btn-more-b"), ("wait", 300)],
         expect="[...document.querySelectorAll('#lens-dock > button')].filter((b) => b.getClientRects().length).map((b) => b.id).join()==='btn-lenses,btn-search-b,btn-journeys-b,btn-more-b' "
                "&& !!document.getElementById('btn-data-m').getClientRects().length && !document.querySelector('#topbar .tb-primary').getClientRects().length"),
    dict(name="old measure=, travel= and view3d= links are ignored and dropped from the address; no 3D or measure modes",
         url="#state=HN&measure=r50@4000,2000&travel=4100,1500,car&view3d=1", steps=[("settle",), ("js", "__app.setLens('density')"), ("until", "__app.state.lens?.id==='density' && !/measure=|travel=|view3d=/.test(location.hash)", 20000)],
         expect="!/measure=|travel=|view3d=/.test(location.hash) && location.hash.includes('state=HN') && __app.mode===null && !__app.hasMode('measure') && !__app.hasMode('travel') && !__app.view3d && !__app.travel"),
    dict(name="data hub: no yields row in the top bar; 📊 opens the National tab (pressed), a second press closes; Esc returns focus",
         url="?lang=en", steps=[("settle",), ("click", "#btn-data"), ("until", "__app.mode==='analysis' && location.hash.includes('an=')"), ("wait", 400),
             ("save", "a", "[__app.analysis.view, document.getElementById('btn-data').getAttribute('aria-pressed'), location.hash.includes('an=nation'), !!document.querySelector('.yr-root .yr-row')]"),
             ("click", "#btn-data"), ("until", "!__app.mode && document.getElementById('btn-data').getAttribute('aria-pressed')==='false'", 10000), ("save", "b", "[__app.mode, document.getElementById('btn-data').getAttribute('aria-pressed')]"),
             ("focus", "#btn-data"), ("key", "Enter"), ("wait", 600), ("key", "Escape"), ("wait", 300)],
         expect="!document.querySelector('#yields, [data-report]') && S.a.join()==='nation,true,true,true' && S.b.join()===',false' && __app.mode===null "
                "&& document.activeElement.id==='btn-data' || (console.log(JSON.stringify(S)), false)"),
    dict(name="data hub: seven tabs (with Mùa nào đi đâu); Compare holds two themes, two provinces, split; old an=overview and almanac= links redirect",
         url="?lang=en#an=overview", steps=[("until", "__app.analysis?.view==='nation'"), ("wait", 300),
             ("save", "tabs", "[...document.querySelectorAll('.an-tabs [data-view]')].map((b) => b.dataset.view).join()"),
             ("click", ".an-tabs [data-view=compare]"), ("until", "__app.analysis.view==='scatter'", 10000), ("save", "cmp", "[__app.analysis.view, [...document.querySelectorAll('.an-sub [data-view]')].map((b) => b.dataset.view).join()]"),
             ("goto", "?lang=en#almanac=Sources"), ("until", "__app.analysis?.view==='sources'"),
             ("until", "location.hash.includes('an=sources')", 20000), ("wait", 300)],
         expect="S.tabs==='nation,chart,compare,rank,download,sources,when' && S.cmp.join()==='scatter,scatter,pair,split' "
                "&& document.querySelector('.an-pg [aria-pressed=true]').dataset.pg==='sources' && location.hash.includes('an=sources') && !location.hash.includes('almanac=') "
                "|| (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="data hub: Download tab: the province's profile as CSV, latest year only (no every-year table, no year select)", url="?lang=en#state=DNA&an=download",
         steps=[("until", "__app.analysis?.view==='download' && !!document.querySelector('.an-dl [data-what=province][data-fmt=csv]')", 20000), ("save", "none", "!document.querySelector('.an-dl [data-what=series], .an-body select[data-k=year]')"),
                ("download", ".an-dl [data-what=province][data-fmt=csv]")],
         expect="S.none && window.__dl==='atlasvn_province_DNA.csv' || (console.log(window.__dl, JSON.stringify(S)), false)"),
    # owner 2026-11-30: the atlas shows the present: one frame (the 34 provinces), latest figures, stale themes hidden
    dict(name="data hub: Tỉnh is the province profile; an old 63-<iso> / lv= / year= link opens the 2025 province cleanly",
         url="?lang=en#an=chart&p=63-47&lv=63&year=2019", steps=[("until", "__app.analysis?.view==='chart' && document.querySelectorAll('.an-prof .an-prow').length > 60 && location.hash.includes('p=AGI')", 20000),
                ("save", "rows", "document.querySelectorAll('.an-prof .an-prow').length"),
                ("save", "rank", "!!document.querySelector('.an-prof tbody tr td:nth-child(3)') && /\\d+ of 34/.test(document.querySelector('.an-prof').innerText)"),
                ("save", "lit", "/former provinces/.test([...document.querySelectorAll('.an-prof .an-prow')].map((r) => r.innerText).join(' '))"),
                ("save", "dead", "document.querySelectorAll('.an-body select[data-k=year], .an-body [data-lv], .an-card svg').length"),
                ("save", "hash", "[location.hash.includes('p=AGI'), location.hash.includes('lv='), location.hash.includes('63-')]"),
                ("click", ".an-tabs [data-view=rank]"), ("wait", 400), ("save", "rk", "document.querySelectorAll('.an-body select[data-k=year], .an-body [data-lv]').length")],
         expect="S.rows > 60 && S.rank && S.lit && S.dead === 0 && S.rk === 0 && S.hash.join() === 'true,false,false' "
                "|| (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="legend: every theme says its data year; a combined one says 'aggregated from the 63 former provinces', a 63-frame one 'published for the 63 former provinces'",
         url="?lang=en#lens=growth", steps=[("until", "!!document.querySelector('#legend .lg-year')"), ("save", "g", "document.querySelector('#legend .lg-year').innerText"),
                ("js", "__app.setLens(__app.data.lenses.lenses.find((l) => l.id === 'literacy'))"), ("until", "__app.state.lens?.id==='literacy' && /published for/.test(document.querySelector('#legend .lg-year')?.innerText || '')", 20000), ("save", "l", "document.querySelector('#legend .lg-year').innerText"),
                ("js", "__app.setLens(__app.data.lenses.lenses.find((l) => l.id === 'elevation'))"), ("until", "__app.state.lens?.id==='elevation' && /Terrain/.test(document.querySelector('#legend .lg-year')?.innerText || '')", 20000), ("save", "e", "document.querySelector('#legend .lg-year').innerText")],
         expect="/Data: 2019–2025/.test(S.g) && /aggregated from the 63 former provinces/.test(S.g) && /published for the 63 former provinces \\(2024\\)/.test(S.l) && /Terrain/.test(S.e) "
                "|| (console.log(JSON.stringify(S)), false)"),
    dict(name="freshness: a stale theme (census 2019) is not offered: no Map-panel tile, no data-hub theme; its #lens= link opens the default map",
         url="?lang=en#lens=ethnic_largest", steps=[("until", "__app.data.lenses.lenses.length > 0 && !location.hash.includes('ethnic_largest')", 20000), ("save", "lens", "__app.state.lens?.id || null"), ("save", "hash", "location.hash.includes('ethnic_largest')"),
                ("js", "__app.analysis.open('rank')"), ("until", "__app.analysis?.view==='rank'"), ("wait", 300),
                ("save", "hub", "[...document.querySelectorAll('.an-body select[data-k=theme] option')].some((o) => /^ethnic_|^disaster_deaths$|^poverty_rate_income$/.test(o.value))"),
                ("save", "data", "__app.data.lenses.lenses.some((l) => ['ethnic_largest', 'ethnic_minority', 'disaster_deaths'].includes(l.id))")],
         expect="S.lens === null && !S.hash && !S.hub && !S.data || (console.log(JSON.stringify(S)), false)"),
    dict(name="province panel: Getting there (estimate) to Hà Nội and TP. Hồ Chí Minh by train, flight and road, from travel.json",
         url="?lang=en#state=DNA", steps=[("until", "!!document.querySelector('#city-panel .xp-trip')")],
         expect="/To Hà Nội/.test(document.querySelector('.xp-trip').innerText) && /To TP. Hồ Chí Minh/.test(document.querySelector('.xp-trip').innerText) "
                "&& /by train ≈ 791 km/.test(document.querySelector('.xp-trip').innerText) && /direct flight ≈ 630 km/.test(document.querySelector('.xp-trip').innerText) "
                "&& /not a timetable/i.test(document.querySelector('.xp-trip').innerText) || (console.log(document.querySelector('.xp-trip').innerText), false)"),
    dict(name="fly-alongs: the Mekong journey's end flies the route; fly= links still work",
         url="#journey=mekong&js=4", steps=[("until", "__app.journeys?.current?.id==='mekong'"), ("js", "__app.journeys.seek(__app.journeys.total - 1)"),
                ("until", "__app.journeys.ended"), ("click", ".jr-end [data-act=fly]"), ("until", "__app.explore.flyer.active==='mekong'", 20000), ("save", "a", "[__app.explore.flyer.active, __app.mode]"),
                ("key", "Escape"), ("goto", "#fly=rail_ns"), ("until", "__app.explore.flyer.active==='rail_ns'", 20000), ("save", "b", "__app.explore.flyer.active")],
         expect="S.a.join()==='mekong,' && S.b==='rail_ns' || (console.log(JSON.stringify(S)), false)"),
    dict(name="Back to the default layers does not pop up the rice card (only the reader's switch does)",
         steps=[("settle",), ("js", "location.hash='#layers=none'"), ("wait", 1200), ("js", "history.back()"), ("until", "__app.living.on.seasons === true", 10000), ("wait", 500, "the rice card must not pop up once the layers are back: a window"),
                ("save", "back", "[__app.living.on.seasons, document.querySelector('.lv-card').hidden]")],
         expect="S.back.join()==='true,true' || (console.log(JSON.stringify(S)), false)"),
    # owner 2026-11-30: one season calendar (📊 › Mùa nào đi đâu, an=when); the Map panel's Lịch mùa panel is folded in
    dict(name="season calendar: one home (📊 an=when); an old layers=…seasoncal link opens it, no Map-panel row; a picked month drives the rice layer",
         url="#layers=seasoncal", steps=[("until", "__app.analysis?.view === 'when' && !!document.querySelector('.wn-months')"),
                ("save", "row", "!!document.querySelector('[data-toggle=seasoncal]') || !!document.querySelector('.xp-cal')"),
                ("js", "document.querySelector(`.wn-months [data-v='${((new Date(Date.now() + 7 * 36e5)).getUTCMonth() + 1) % 12 + 1}']`).click()"), ("wait", 400),
                ("save", "m", "[__app.living.month(), +document.querySelector('.wn-months [aria-pressed=true]').dataset.v, ((new Date(Date.now() + 7 * 36e5)).getUTCMonth() + 1) % 12 + 1]"),
                ("js", "document.querySelector(`.wn-months [data-v='${((new Date(Date.now() + 7 * 36e5)).getUTCMonth() + 1)}']`).click()"), ("wait", 300)],
         expect="!S.row && S.m[0]===S.m[2] && S.m[1]===S.m[2] || (console.log(JSON.stringify(S)), false)"),
]
