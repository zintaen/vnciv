"""tools/regress checks: the asset manager (web/dev/assets.html, pipeline/devapi.py), a local dev tool. It lists the
entity catalog, opens an entity's 3D viewer, saves an edit (?sandbox=1 sends the save to the server's temporary
copy of the sources, never the repo's files), and exercises dashboard views, theme switching, and rigged characters."""
from regress.common import *  # noqa: F401,F403

ID = "animal.land.buffalo"
CHAR_ID = "person.everyday.base"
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
]
