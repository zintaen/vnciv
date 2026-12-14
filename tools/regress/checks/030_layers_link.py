"""tools/regress checks: map layers in the link."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

CHECKS = [
    # --- map layers in the link ---
    dict(name="empty layers= means the defaults, layers=none turns every layer off", url="#layers=",
         steps=[("settle",), ("save", "empty", f"[{ON}('roads'), location.hash.includes('layers'), __app.state.showResources]"),
                ("goto", "#layers=none"), ("until", f"location.hash.includes('layers=none') && {ON}('roads')===false", 15000), ("settle",)],
         expect=f"S.empty[0]===true && S.empty[1]===false && S.empty[2]===false && {ON}('roads')===false && location.hash.includes('layers=none')"),
    dict(name="each preset sets exactly its documented set, leaves military alone, one history entry; a switch after it is Custom",
         url="#layers=roads,rail", steps=preset_steps(), expect=PRESET_EXPECT),
    dict(name="collapsed groups: the four sections, header aria, remembered, and the filter opens a matching collapsed group", url="?lang=en",
         steps=[("settle",), ("click", "#btn-lenses"), ("wait", 300),
                ("save", "a", "[...document.querySelectorAll('.ml-sec')].map((b) => b.dataset.group + ':' + b.getAttribute('aria-expanded')).join()"),
                ("save", "ctl", "[...document.querySelectorAll('.ml-sec')].every((b) => document.getElementById(b.getAttribute('aria-controls'))?.hidden === (b.getAttribute('aria-expanded') === 'false'))"),
                ("save", "n", "[document.querySelectorAll('#lens-picker .ml-row, #lens-picker .ml-radio').length, document.querySelectorAll('#lens-picker [data-overlay]').length]"),
                ("click", ".ml-sec[data-group='places']"), ("key", "Escape"), ("reload",), ("settle",),
                ("click", "#btn-lenses"), ("wait", 300),
                ("save", "b", "['places','infra'].map((g) => document.querySelector(`.ml-sec[data-group=${g}]`).getAttribute('aria-expanded')).join()"),
                ("js", "(() => { const f = document.querySelector('.bp-filter'); f.value = 'battle'; f.dispatchEvent(new Event('input', {bubbles: true})); })()"),
                ("wait", 300)],
         expect="S.a==='now:true,places:true,infra:true,display:true' && S.ctl && S.n[0]<=40 && S.n[1]>=8 && S.b==='false,true' "
                "&& document.querySelector('.ml-sec[data-group=places]').getAttribute('aria-expanded')==='true' "
                "&& !!document.querySelector('.ml-row[data-toggle=relics]').getClientRects().length || (console.log(JSON.stringify(S)), false)"),
    dict(name="default layers are the Lively set; every switch has a tier; a shared layers= link (old ids too) overrides them and round-trips",
         steps=[("settle",), ("save", "def", f"[{ONSET}, __app.ui.mapPreset(), location.hash.includes('layers'), {ON}('military'), "
                                          "__app.ui.mapToggles().filter((x) => !['clean','lively','everything','analysis','display','live'].includes(x.tier)).map((x) => x.id).join(), "
                                          "__app.ui.mapItems().filter((x) => !['analysis','live'].includes(x.tier)).length, "
                                          "__app.ui.mapToggles().filter((x) => x.tier === 'live' && x.on).map((x) => x.id).join()]"),
                ("js", "__app.ui.applyPreset('everything')"), ("wait", 300),
                ("save", "all", "__app.ui.mapToggles().filter((x) => !x.on && !['analysis','display','live'].includes(x.tier) && x.id !== 'military').map((x) => x.id).join() + '|' + __app.ui.mapToggles().filter((x) => x.tier === 'live' && x.on).map((x) => x.id).join()"),
                ("goto", "#layers=resources,traffic,daynight"), ("settle",),
                ("save", "link", f"[{ON}('resources'), __app.state.showResources, {ON}('land-power'), {ON}('traffic'), {ON}('street'), {ON}('daynight'), {ON}('roads')]"),
                ("js", "__app.ui.setMapToggle('rail', true)"), ("wait", 600), ("js", "__app.hash.flush()")],
         expect=f"S.def[0]==={','.join(sorted(LIVELY)) + '|'!r} && S.def[1]==='lively' && !S.def[2] && S.def[3]===true && S.def[4]==='' && S.def[5]<=40 && S.def[6]==='' && S.all==='|' "
                "&& S.link.join()==='true,true,true,true,true,true,false' "
                "&& new URLSearchParams(location.hash.slice(1)).get('layers').split(',').sort().join()==='daynight,energy,rail,traffic' "
                "|| (console.log(JSON.stringify(S)), false)"),
]
