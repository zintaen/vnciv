"""tools/regress checks: a catalogue vehicle takes its compressed sheets; when they do not come, its own pictures, and nothing goes to
the console (the runner fails on any warning; the browser's own line for a missing file is left out by answering the ask in the page)."""
from regress.common import *  # noqa: F401,F403

MISS = "{ Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); /* (at 4 cores, as on GitHub, the look is the light one, which takes no pictures) */ const f = window.fetch.bind(window); window.__asked = 0; window.fetch = (r, o) => (window.__miss?.test(r.url || String(r)) ? (window.__asked++, Promise.resolve(new Response('no', { status: 404 }))) : f(r, o)); }"
LOAD = """(async () => { const at = (p) => new URL(p, document.baseURI).href, T = await import(at('js/vendor/three/three.module.js')), K = await import(at('js/ext/game/world/ktx2.js')), C = await import(at('js/ext/game/vehicles_catalog.js'));
 if (!window.__r) { window.__r = new T.WebGLRenderer(); K.setKtxRenderer(__r); await C.loadCatalogManifest(); }
 const id = 'trike_ba_gac', on = !!C.catalogEntry(id).ktx, ok = await C.loadCatalogVehicle(id), kinds = new Set(), sizes = new Set(), got = C.acquireCatalogVehicle(id); got.object.traverse((o) => { for (const m of [o.material].flat()) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m?.[k]) { kinds.add(m[k].isCompressedTexture ? 'twin' : 'own'); sizes.add(m[k].image?.width); } });
 got.release(); C.trimCatalogLru(0); return { on, ok: !!ok, kinds: [...kinds].join(), sizes: [...sizes].join(), asked: window.__asked }; })()"""
CHECKS = [dict(name="vehicle sheets: compressed when they are there, the vehicle's own without a word when they are not", url="", init=MISS,
               steps=[("save", "with", LOAD), ("js", "window.__miss = /vehicles\\/tex\\/.*_orm/"), ("save", "one", LOAD), ("js", "window.__miss = /vehicles\\/tex\\//"), ("save", "none", LOAD)],
               expect="(console.log(JSON.stringify(S)), !S.with.on && S.with.ok && S.with.kinds === 'own' /* (no marks in the manifest, as in release 2: the files lie in the store, but no saving showed (tools/ktx2_twins.py)) */ || S.with.on && S.with.ok && S.with.kinds === 'twin' && S.one.asked === 1 && S.none.asked === 2 && [S.one, S.none].every((q) => q.ok && q.kinds === 'own' && q.sizes === '2048'))")]
