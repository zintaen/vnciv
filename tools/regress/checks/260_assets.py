"""tools/regress checks: the asset manager (web/dev/assets.html, pipeline/devapi.py), a local dev tool. It lists the
entity catalog, opens an entity's 3D viewer, saves an edit (?sandbox=1 sends the save to the server's temporary
copy of the sources, never the repo's files), and exercises dashboard views, theme switching, and rigged characters."""
from regress.common import *  # noqa: F401,F403

ID = "animal.land.buffalo"
CHAR_ID = "person.everyday.base"
VEH_ID = "car_toyota_vios"
LOOK = "animal.land.buffalo"  # (no vehicle and no person: those are to be built anew, so nobody judges them now)
CHECKS = [
    dict(name="asset manager: lists the catalog, opens a 3D viewer without console errors, saves an edit (sandbox round trip)",
         url="dev/assets.html?sandbox=1", ready="window.__ready === true",
         steps=[("until", "__assets.count > 0"),
                ("js", f"location.hash = '{ID}'"),
                ("until", f"__assets.opened === '{ID}'", 60000),
                ("js", "window.__note = 'regress ' + Date.now(); document.querySelector('#e-note').value = __note; __assets.save()"),
                ("until", "!!__assets.saved", 30000),
                ("js", f"fetch('/dev-api/source?kind=kit&id=buffalo&sandbox=1').then((r) => r.json()).then((j) => {{ window.__back = j.record.note; }})"),
                ("until", "window.__back !== undefined")],
         expect="__assets.count > 300 && document.querySelectorAll('#list .row').length === __assets.count"
                " && __assets.saved.ok && __assets.saved.sandbox === true && __back === __note"
                " || (console.log(JSON.stringify({n: __assets.count, saved: __assets.saved, back: window.__back})), false)"),
    dict(name="asset studio: overview, view tabs, dark theme, and rigged character animation controls",
         url="dev/assets.html?sandbox=1", ready="window.__ready === true",
         steps=[("until", "!!__assets.overview"),
                ("js", "__assets.setView('packs'); __assets.setView('textures'); __assets.setView('pipeline'); document.documentElement.dataset.theme = 'dark';"),
                ("js", f"location.hash = '{CHAR_ID}'"),
                ("until", f"__assets.opened === '{CHAR_ID}' && !!document.querySelector('#anim-clip')", 60000)],
         expect="__assets.overview.packs.length > 50 && document.querySelector('#anim-clip').options.length >= 10 && document.documentElement.dataset.theme === 'dark'"),
    dict(name="asset manager: a vehicle's plate moved by hand and a mark by eye are saved, listed in the history and taken back (sandbox)",
         url=f"dev/assets.html?sandbox=1#veh={VEH_ID}", ready="window.__ready === true",
         steps=[("until", "!!document.querySelector('#veh-edit [data-save]') && !!document.querySelector('#veh-review [data-mark=fix]')", 60000),
                ("js", "window.__set = (v) => { const i = document.querySelector('#ed-plate_R-y'); window.__was = window.__was || i.value; i.value = v; i.oninput(); };"
                       " __set('5'); window.__refused = document.querySelector('#veh-edit [data-save]').disabled;"
                       " __set((Number(__was) + 0.02).toFixed(3)); document.querySelector('#veh-edit [data-save]').click()"),
                ("until", "!!__assets.edited && !!document.querySelector('#veh-edit [data-undo=\"0\"]:not(:disabled)')", 60000),
                ("js", "window.__moved = document.querySelector('#ed-plate_R-y').value; __assets.edited = null; document.querySelector('#veh-edit [data-undo=\"0\"]').click()"),
                ("until", "!!__assets.edited && document.querySelector('#ed-plate_R-y')?.value === __was", 60000),
                ("js", "document.querySelector('#veh-review [data-mark=fix]').click()"),
                ("until", "document.querySelector('#veh-review [data-mark=fix]').getAttribute('aria-pressed') === 'true'")],
         expect="__refused === true && Math.abs(__moved - __was - 0.02) < 0.002 && __assets.edited.sandbox === true"
                " || (console.log(JSON.stringify([__refused, __moved, __was])), false)"),
    dict(name="asset manager, plain view: pictures first, no technical word, search without diacritics, three pages by the address",
         url="dev/assets.html?sandbox=1", ready="window.__ready === true",
         steps=[("until", "document.querySelectorAll('.pl-home canvas[data-pic]').length > 3"),
                ("js", "window.__bad = []; window.__words = (at) => { const t = document.querySelector('#plain').innerText + document.querySelector('.pl-top').innerText; const m = t.match(/\\b(PBR|LOD\\d*|rig|CDN|regen|pipeline|GLB|sprite|tris|manifest|JSON|sandbox|id)\\b/gi); if (m) __bad.push([at, ...m]); if (document.documentElement.scrollWidth > innerWidth) __bad.push([at, 'wide']); }; __words('home'); location.hash = 'kho'"),
                ("until", "!!document.querySelector('#pl-q')"),
                ("js", "__words('kho'); const q = document.querySelector('#pl-q'); q.value = 'cay dau rai'; q.oninput({ target: q })"),
                ("until", "document.querySelectorAll('.pl-all .pl-card').length >= 1"),
                ("js", f"window.__found = [...document.querySelectorAll('.pl-all b')].map((b) => b.textContent.toLowerCase()); location.hash = 'veh={VEH_ID}'"),
                ("until", "!!document.querySelector('[data-try]')", 60000),
                ("js", "__words('model'); location.hash = 'pho'"),
                ("until", "!!document.querySelector('#plain #view-streets:not([hidden]) canvas')", 30000),
                ("js", "document.querySelector('.pl-top [data-tech-switch]').click(); window.__tech = !!document.querySelector('#studio-main #view-streets:not([hidden])')?.offsetParent && !document.querySelector('.pl-top').offsetParent;"
                       " document.querySelector('.studio-topbar [data-tech-switch]').click()")],
         expect="__bad.length === 0 && __found.includes('cây dầu rái') && __tech && !!document.querySelector('.pl-top').offsetParent && !document.querySelector('.studio-topbar').offsetParent"
                " || (console.log(JSON.stringify([__bad, __found, __tech])), false)"),
    dict(name="asset manager, plain view: a spot is pointed at and saved on the model at rest; a builder's hands never make a yes (sandbox)",
         url=f"dev/assets.html?sandbox=1#{LOOK}", ready="window.__ready === true",
         # (the owner is asked only about a model whose steps are all done: first it shows no buttons to judge it, then it counts as done)
         init="(() => { const f = window.fetch; window.fetch = async (u, ...a) => { const r = await f(u, ...a); if (!/dev-api\\/standard/.test(String(u))) return r;"
              f" const d = await r.json(), L = d.models['{LOOK}'].steps, done = sessionStorage.getItem('done'); if (!done) L.at(-1).ok = false; else for (const s of L) if (s.ok === false) s.ok = true; return new Response(JSON.stringify(d), {{ status: 200 }}); }}; }})()",
         steps=[("until", "!!document.querySelector('[data-try],[data-clip]')", 60000),
                ("js", "sessionStorage.setItem('early', document.querySelectorAll('.pl-verdict p').length + ' ' + document.querySelectorAll('[data-do=ok],[data-do=fix]').length); sessionStorage.setItem('done', 1); setTimeout(() => location.reload(), 50)"),
                ("until", "window.__ready === true && !!document.querySelector('[data-try],[data-clip]') && !!document.querySelector('[data-do=ok]')", 60000),
                ("js", "document.querySelector('[data-do=fix]').click()"),
                ("wait", 900, "one frame at rest: the parts that were open are shut"),
                ("js", "document.querySelector('#view3d').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); const t = document.querySelector('[data-note]'); t.value = 'cửa lệch'; t.oninput(); document.querySelector('[data-do=save]').click()"),
                ("until", f"!location.hash.includes('{LOOK}')", 30000),
                ("js", f"const g = () => fetch('/dev-api/doc?name=review&sandbox=1').then((r) => r.json()).then((d) => d.marks['{LOOK}']);"
                       f" g().then(async (m) => {{ window.__fix = m; await fetch('/dev-api/review?sandbox=1&as=builder', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json' }}, body: JSON.stringify({{ marks: {{ '{LOOK}': {{ mark: 'ok' }} }} }}) }}); window.__built = await g(); }})"),
                ("until", "!!window.__built", 30000)],
         expect="sessionStorage.getItem('early') === '1 0' && __fix.mark === 'fix' && __fix.notes[0].text === 'cửa lệch' && __fix.notes[0].at.every((v) => Math.abs(v) < 3) && __built.mark === 'fix' && !__built.by && __built.beside.outside.mark === 'recheck'"
                " || (console.log(JSON.stringify([sessionStorage.getItem('early'), __fix, __built])), false)"),
]
