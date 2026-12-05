"""tools/regress checks: the data hub (phase G: 'Dữ liệu & so sánh')."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- the data hub (phase G: "Dữ liệu & so sánh") ---
    dict(name="data hub: old story=pair / story=split links open the hub's tabs and are rewritten as an=",
         url="#story=pair&pp=DNA,HCM", steps=[("until", "__app.analysis?.view==='pair' && location.hash.includes('an=pair') && !location.hash.includes('story=')", 20000),
             ("save", "pair", "[__app.mode, location.hash.includes('an=pair'), location.hash.includes('pp=DNA%2CHCM') || location.hash.includes('pp=DNA,HCM'), location.hash.includes('story=')]"),
             ("goto", "#story=split&cmp=poverty~2016"), ("until", "__app.analysis?.view==='split' && location.hash.includes('an=split') && !location.hash.includes('story=')", 20000)],
         expect="S.pair.join()==='analysis,true,true,false' && __app.analysis.split.on && __app.analysis.split.right.lens==='poverty' && location.hash.includes('cmp=poverty') && !location.hash.includes('~') "
                "&& location.hash.includes('an=split') && !location.hash.includes('story=') || (console.log(JSON.stringify(S), location.hash), false)"),
    dict(name="data hub: no compare entries left in the journeys library, the Map panel or the legend; no legend link (📊 is the one opener)",
         url="#lens=density", steps=[("settle",), ("click", "#btn-journeys"), ("wait", 300),
             ("save", "pick", "document.querySelectorAll('.jr-card-btn[data-j=split], .jr-card-btn[data-j=pair]').length"), ("key", "Escape")],
         expect="S.pick===0 && !__app.ui.mapToggles().some((x) => ['split','tableview'].includes(x.id)) "
                "&& !document.querySelector('#legend .an-lg, #legend .tv-open, #legend button[data-opens]')"),
    dict(name="data hub: Table view is a sortable table in the rank tab; never on Terrain",
         url="?lang=en#lens=density", steps=[("settle",), ("save", "terrain", "(__app.setLens(null), __app.tableView.open())"), ("wait", 600, "Table view must not open on Terrain: a window, nothing to wait on"),
             ("save", "t0", "__app.mode"), ("js", "__app.setLens('density')"), ("js", "__app.tableView.open()"), ("until", "!!document.querySelector('.an-rt')"),
             ("click", ".an-rt [data-sort=name]"), ("wait", 300)],
         expect="S.t0 !== 'analysis' && __app.analysis.view==='rank' && document.querySelectorAll('.an-rt tbody tr').length===34 "
                "&& document.querySelector('.an-rt th[aria-sort]').getAttribute('aria-sort')==='ascending' && location.hash.includes('tb=1') "
                "|| (console.log(JSON.stringify(S)), false)"),
    dict(name="province panel tabs: Figures, Ask the guide (no figures repeated); no Charts / Compare / Share / Sources openers; 📊 opens its charts, Compare pre-filled",
         url="?lang=en#state=DNA", steps=[("until", "document.querySelectorAll('#city-panel .cp-tab').length > 0", 20000), ("save", "tabs", "[...document.querySelectorAll('#city-panel .cp-tab')].map((b) => b.dataset.tab).join()"),
             ("click", "#city-panel .cp-tab[data-tab=ask]"), ("until", "!!document.querySelector('#city-panel .npc-line')"),
             ("save", "ask", "[document.querySelector('#city-panel .cp-section').getClientRects().length, /\\d/.test([...document.querySelectorAll('#city-panel .npc-line')].map((l) => l.textContent).join(' '))]"),
             ("key", "Escape"), ("wait", 300),
             ("save", "esc", "[!document.getElementById('city-panel').hidden, document.querySelector('#city-panel .cp-tab[data-tab=data]').getAttribute('aria-pressed')]"),
             ("save", "gone", "document.querySelectorAll('#city-panel .cp-share, #city-panel [data-pedia], #city-panel .an-open').length"),
             ("click", "#btn-data"), ("until", "__app.analysis?.view==='chart' && location.hash.includes('an=chart')"), ("save", "chart", "location.hash.includes('p=DNA')"),
             ("click", ".an-tabs [data-view=compare]"), ("wait", 300), ("click", ".an-sub [data-view=pair]"), ("until", "__app.analysis?.view==='pair' && location.hash.includes('pp=')")],
         expect="S.tabs==='data,ask' && S.ask.join()==='0,false' && S.esc.join()==='true,true' && S.gone===0 && S.chart && location.hash.includes('pp=DNA') || (console.log(JSON.stringify(S)), false)"),
    dict(name="Share & download: link, image, video, embed (data downloads: 📊 › Tải về only); no video item in the More menu", url="?lang=en",
         steps=[("settle",), ("click", "#btn-more"), ("click", "#btn-share"), ("wait", 300)],
         expect="!document.getElementById('btn-video') && [...document.querySelectorAll('#share-pop .sp-item')].map((b) => b.dataset.act || b.className.split(' ')[1]).join()==='copy,image,vd-share,embed' "
                "&& document.querySelector('#btn-share .lbl').textContent==='Share & download'"),
]
