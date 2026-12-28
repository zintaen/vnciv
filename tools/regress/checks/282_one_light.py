"""tools/regress checks: one light for the whole game (docs/STREET_COLOURS.md; owner 2026-12-25: "dựng từng đường nhưng mức
độ sáng tối và màu sắc phải ổn định cho toàn game").

- cards: the same grey card in the material of every family (plain, a measured street's things, its walls and its vehicles, a
  landmark, a kit model), one after the other at the same spot of the picture, in the open 180 m over (no tower's shade) the sample street, lying, turned to the sun (29 degrees off, so that no surface mirrors it into the picture) and from it (57 degrees off, so that the sun's own glow is not in the picture), at
  10:00, at dusk, at 20:00 and in rain. A family that brings its own light shows a card of another tone than the plain one:
  at most 8 of 255 apart in light, 8 in red − blue.
- road: the road of the measured street and the one of the street tile it meets, each beside a grey card on the spot (so that
  a house's shade does not count) in a sun that throws no shadow (a leaf's shadow falls on card or road by chance), the middle one of three
  looks a second apart (headlights), and only where the card is truly seen: at most 22 of 255 apart.
"""
from regress.common import *  # noqa: F401,F403

_AX = [[106.7014575, 10.7732605], [106.7015845, 10.7732961], [106.7019531, 10.7733821], [106.7023364, 10.7734873], [106.7028018, 10.7736167], [106.7032608, 10.7740779]]
_LIGHT = """(async () => {
 const G = __game, w = G.world, T = await import('/js/vendor/three/three.module.js'), { street } = await import('/js/ext/game/measured/surfaces.js'), { lmMaterial } = await import('/js/ext/game/lmdraw.js'),
   { kitMaterial } = await import('/js/ext/game/assets.js'), { sunAt } = await import('/js/ext/game/systems/sky.js'), { sweep } = await import('/js/ext/game/look/shade.js'), gl = w.renderer.getContext(), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
 dispatchEvent(new Event('blur')); G.look?.force('real'); G.applyClock = async () => {}; let ts = performance.now(); const step = (n) => { for (let i = 0; i < n; i++) { ts += 1000 / 30; G.update(1 / 30, ts / 1000); } G.render(); G.render(); };
 const C = (await (await fetch('/data/game/hcm.json')).json()).origin, K = 6371000 * Math.PI / 180, P = AXIS.map(([x, y]) => [(x - C.lon) * K * Math.cos(C.lat * Math.PI / 180), (y - C.lat) * K]), at = (a, o) => { for (let i = 0; ; i++) { const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], L = Math.hypot(dx, dy); if (a <= L || i === P.length - 2) return [P[i][0] + dx / L * a - dy / L * o, P[i][1] + dy / L * a + dx / L * o]; a -= L; } };
 const std = () => new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), F = { plain: new T.MeshLambertMaterial({ vertexColors: true }), street: street(std()), wall: street(lmMaterial({ windows: false }, 30, {}, true), true), vehicle: street(std(), false, true), landmark: lmMaterial({ windows: false }, 1e5, {}, true), kit: kitMaterial() };
 const GLARE = new T.MeshBasicMaterial({ color: '#ff0000', toneMapped: false, fog: false }), card = (s) => { const g = new T.PlaneGeometry(s, s), c = new Float32Array(12).fill(0.2159); g.setAttribute('color', new T.BufferAttribute(c, 3)); g.setAttribute('surf', new T.BufferAttribute(new Float32Array(4), 1)); g.setAttribute('tint', new T.BufferAttribute(new Float32Array(4), 1)); return g; };
 let low = 19; while (sunAt(Date.now(), low, C).elev < 4) low -= 0.02;
 const [x0, y0] = at(110, -2.5), z0 = w.surface(x0, y0) + 180, cam = w.camera, S0 = gl.drawingBufferWidth, S1 = gl.drawingBufferHeight, group = new T.Group(), ms = {}; w.scene.add(group);
 const pose = (p, t, up) => { cam.fov = 50; cam.up.set(...(up || [0, 1, 0])); cam.position.set(...p); cam.lookAt(...t); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); };
 const read = (v, r = 6) => { const p = new T.Vector3(...v).project(cam), px = new Uint8Array(4 * r * r); gl.readPixels(Math.round((p.x + 1) / 2 * S0 - r / 2), Math.round((p.y + 1) / 2 * S1 - r / 2), r, r, gl.RGBA, gl.UNSIGNED_BYTE, px); const s = [0, 0, 0]; for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) s[k] += px[i + k] / r / r; return s; };
 const T0 = performance.now(), say = (what) => console.info('ONE_LIGHT ' + what + ' ' + Math.round((performance.now() - T0) / 100) / 10 + ' s'), tone = (s) => [Math.round((0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2]) * 10) / 10, Math.round((s[0] - s[2]) * 10) / 10], out = { cards: {}, road: {} };
 for (const [name, h, rain, cloud] of [['day', 10, 0, 15], ['dusk', low, 0, 15], ['night', 20, 0, 15], ['rain', 10, 0.8, 95]].filter((q) => q[0] === WHEN)) {
  G.rainFix = rain; G.setHour(h); w.setWeather({ rain, cloud }); G.px = x0; G.py = y0; step(12); await wait(300); step(2); say(name);
  const d = w.look.sun.position.clone(); if (!w.look.sun.isSunLight) d.sub(w.look.sun.target.position); d.y = 0; d.normalize(); const az = Math.atan2(d.x, d.z);
  for (const [face, ry, rx] of [['up', 0, -Math.PI / 2], ['sun', az + 0.5, 0], ['away', az + Math.PI + 1, 0]]) {
   group.clear(); group.position.set(x0, z0, -y0); group.rotation.set(0, ry, 0);
   Object.entries(F).forEach(([k, m], i) => { const c = new T.Mesh(card(0.5), m); c.rotation.x = rx; /* (no shadow: what flies past or stands high would tell the cards apart) */ c.position.x = (i - 2.5) * 0.62; group.add(c); ms[k] = c; }); group.updateMatrixWorld(true); sweep(group, true); /* (as the game draws every plain material) */ G.me.visible = false;
   const n = new T.Vector3(0, 0, 1).applyEuler(new T.Euler(rx, 0, 0)).applyQuaternion(group.quaternion), eye = [x0 + n.x * 5, z0 + n.y * 5, -y0 + n.z * 5]; const cc = {};
   /* (wall clock: the cards' materials are being compiled) */ for (let i = 0, t = performance.now(); i < 3 || (face === 'up' && performance.now() - t < 2500); i++) {  pose(eye, [x0, z0, -y0], rx ? [Math.sin(ry), 0, -Math.cos(ry)] : null); G.render(); await wait(60); } G.render(); /* (the frame is gone after a wait) */ if (window.__pics && (name === 'day' || name === 'dusk')) __pics.push(G.canvas.toDataURL('image/jpeg'));
   for (const [k, c] of Object.entries(ms)) { for (const o of Object.values(ms)) o.visible = o === c; c.position.x = 0; group.updateMatrixWorld(true); c.visible = false; G.render(); const bare = tone(read([x0, z0, -y0])); c.visible = true; for (let t = performance.now(); ; await wait(100)) { G.render(); cc[k] = tone(read([x0, z0, -y0])); if (Math.abs(cc[k][0] - bare[0]) + Math.abs(cc[k][1] - bare[1]) >= 1) break; if (performance.now() - t > 30000) { out.off = [...(out.off || []), `${name} ${face}: ${k} is not drawn`]; break; } } } /* (a card whose material was still held back gave the ground's tone behind it, on a busy machine) */ /* (one after the other in the middle of the picture: the sun's glow lies unevenly over it) */ out.cards[name + ' ' + face] = cc;
  }
  const tiles = (G.C.roads || []).filter((r) => r[0] <= 4).map((r) => { const i = 1 + 2 * Math.floor((r.length - 3) / 4); return [(r[i] + r[i + 2]) / 2 + 1, (r[i + 1] + r[i + 3]) / 2 + 1]; }).filter(([x, y]) => !G.C.measured?.inside(x, y, 6) && !w.solidAt?.(x, y)) // (the streets the map builds, nearest first)
   .sort((p, q) => Math.hypot(p[0] - x0, p[1] - y0) - Math.hypot(q[0] - x0, q[1] - y0)).filter((p, i, A) => !A.slice(0, i).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 25)).slice(0, 3);
  group.clear(); group.rotation.set(0, 0, 0); const R = {};
  for (const [side, list] of [['street', [[60, -2.2], [75, -2.2], [120, -2.4]]], ['tile', tiles]]) for (const p of list) {
   const [x, y] = side === 'street' ? at(...p) : p, z = w.surface(x, y); G.px = x; G.py = y; step(4); await wait(100); step(1); G.me.visible = false; group.position.set(0, 0, 0); const c = new T.Mesh(card(0.7), F.plain); c.rotation.x = -Math.PI / 2; c.position.set(x, z + 0.06, -y); group.clear(); group.add(c); group.updateMatrixWorld(true); sweep(group, true); const sun = w.look.sun; sun.shadow.intensity = 0; /* (a leaf's shadow lies on the card or beside it by chance: the sun without shadows on both) */
   const see = () => { pose([x, z + 3, -y], [x, z, -y], [0, 0, -1]); G.render(); return tone(read([x, z + 0.06, -y])); }, three = [];
   for (let i = 0; i < 80 && three.length < 3; i++) { if (i) { step(three.length ? 30 : 5); await wait(60); G.me.visible = false; } c.visible = false; const bare = see(); c.visible = true; c.material = GLARE; see(); const glare = see(); c.material = F.plain; sweep(group, true); see(); const g = see(); if (Math.abs(glare[1] - bare[1]) < 30 || Math.abs(g[0] - bare[0]) + Math.abs(g[1] - bare[1]) < 0.3) continue; /* (a car stands over it, or its material is still being compiled: road was compared with road, and all was well. Whether it is seen a red card tells: the grey one can be as bright as the road by night, and passed for hidden) */
    const q = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => tone(read([x + i * 0.7, z, -y + j * 0.7], 24))).sort((p, r) => p[0] - r[0]); three.push([Math.round((q[1][0] + q[2][0]) / 2 - g[0]), g[0]]); } /* (the middle one of three, a second apart: headlights pass at night) */
   if (three.length === 3) (R[side] ||= []).push(three.sort((p, r) => p[0] - r[0])[1]); sun.shadow.intensity = 1;
  }
  out.road[name] = R; say(name + ' road');
 }
 w.scene.remove(group); cam.up.set(0, 1, 0); const med = (a) => a.map((v) => v[0]).sort((p, q) => p - q)[a.length >> 1];
 out.off = (out.off || []).concat(Object.entries(out.cards).flatMap(([k, c]) => Object.entries(c).filter(([, v]) => Math.abs(v[0] - c.plain[0]) > 8 || Math.abs(v[1] - c.plain[1]) > 8).map(([f, v]) => `${k}: ${f} ${v} against ${c.plain}`)));
 for (const [k, c] of Object.entries(out.cards)) if (!(c.plain[0] > 5)) out.off.push(`${k}: no card seen`);
 for (const [k, r] of Object.entries(out.road)) for (const side of ['street', 'tile']) if ((r[side] || []).length < 2) out.off.push(`${k}: no card seen on the ${side}'s road`);
 out.jump = Object.entries(out.road).filter(([, r]) => r.street && r.tile).filter(([, r]) => Math.abs(med(r.street) - med(r.tile)) > 22).map(([k, r]) => `${k}: road ${med(r.street)} against ${med(r.tile)}`);
 console.log('ONE_LIGHT ' + JSON.stringify(out)); return out; })()""".replace("AXIS", json.dumps(_AX))
CHECKS = [
    dict(name=f"one light, {when}: a grey card has one tone in every family's material (plain, measured street, landmark, kit); the measured road and the tile's do not jump",
         url="#game=hcm", ready="!!window.__app", vp=(640, 400),
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050'}, stamps: {}, city: 'hcm', pos: {city: 'hcm', x: 477.9, y: 107.1, yaw: 0}})); localStorage.setItem('vnciv-game-gfx', 'real')",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 4000, "the street's first levels"), ("save", "r", _LIGHT.replace("WHEN", f"'{when}'")),
                ("js", "dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, "the game's teardown")],
         expect="Object.keys(S.r.cards).length === 3 && S.r.off.length === 0 && S.r.jump.length === 0 || (console.log(JSON.stringify([S.r.off, S.r.jump])), false)")
    for when in ("day", "dusk", "night", "rain")  # (a check for each, on a small picture: the software GL needs over 20 minutes for the four together, 2 to 4 s for a large picture)
]
