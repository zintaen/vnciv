// Where the player starts (G1.5), and where the local life is planned around (pl: the player's x, y, set by view()).
import { register } from "../registry.js";
import { pathOf, CAM } from "../logic.js";
import { ROAD } from "../world/materials.js";
import { joined } from "../../../core/space.js";

register("scene", { id: "start", order: 700, build(w) { // (after flora, 410: its crowns query)
  const hubs = Object.values(w.hubs || {}), { C, half, roadD, block, wet, treeAt, poles, lamps, bgeo, ground, crowns: crownsAt } = w;
  // --- G1.5: where the player starts: on a dry sidewalk of a main street near the scene's centre, facing the most open
  // view, with a landmark in sight when one is near (scored over 16 headings; never in water or inside a building)
  function pickStart(strict = true) {
    const cands = [];
    for (const row of joined(C.roads || [])) {
      if (row[0] > 3) continue;
      const len = pathOf(row, 1).len;
      for (let i = 1, run = 0; i + 3 < row.length; run += Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]), i += 2) {
        const d = Math.hypot(row[i], row[i + 1]);
        if (d < 500) cands.push([d + (run > 22 && len - run > 22 ? 0 : 450), row, i]); // (away from a junction first)
      }
    }
    cands.sort((a, b) => a[0] - b[0]);
    const lms = C.landmarks || []; // (a landmark on the water counts: Tháp Rùa, Cầu Thê Húc, the Dragon Bridge)
    // (trees, poles, lamps on 24 m cells: each spot asks its 3 × 3 cells, not all of them)
    const cell = (list) => { const g = new Map(); for (const q of list) { const k = Math.floor(q[0] / 24) * 4099 + Math.floor(q[1] / 24); (g.get(k) || g.set(k, []).get(k)).push(q); } return g; };
    const near = (g, x, y) => { const out = [], i = Math.floor(x / 24), j = Math.floor(y / 24); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const q of g.get(a * 4099 + b) || []) out.push(q); return out; };
    const treeG = cell(treeAt.flat()), poleG = cell(poles), clutterG = cell([...poles, ...lamps]);
    const shopG = new Map(), gk = (i, j) => i * 4099 + j; // G1.6: a street lined with nhà ống shops (kit houses within 60 m)
    for (const o of bgeo.kit) { const k = gk(Math.floor(o.x / 30), Math.floor(o.y / 30)); shopG.set(k, (shopG.get(k) || 0) + 1); }
    const shops = (x, y, r = 2, full = 40) => { let n = 0; const i0 = Math.floor(x / 30), j0 = Math.floor(y / 30); for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) n += shopG.get(gk(i, j)) || 0; return Math.min(1, n / full); };
    // the share of the default camera's view (logic.js CAM: BACK m behind, UP m above the feet, looking at the player's
    // chest; FOV by FOV × 1.6 on a 1440 × 900 screen) a crown of flora.js's crowns query covers, within 15 m of the camera:
    // its disc in view angles, its box clipped to the view (what regress 210 measures on a ray grid)
    const TV = Math.tan(CAM.fov * Math.PI / 360), HY = Math.atan(TV), HX = Math.atan(TV * 1.6), DROP = CAM.up - CAM.aim;
    const cover = (c, cx, cy, cz, vx, vy) => {
      const dx = c[0] - cx, dy = c[2] - cy, dz = c[1] - cz, d = Math.hypot(dx, dy, dz);
      if (d > 15 + c[3]) return 0;
      if (d < c[3]) return 1;
      const fl = Math.hypot(CAM.back, DROP), f = [vx * CAM.back / fl, vy * CAM.back / fl, -DROP / fl], rt = [vy, -vx, 0], up = [-f[2] * vx, -f[2] * vy, f[0] * vx + f[1] * vy]; // (up = right × forward)
      const a = dx * rt[0] + dy * rt[1], b = dx * up[0] + dy * up[1] + dz * up[2], z = dx * f[0] + dy * f[1] + dz * f[2];
      if (z <= 0) return 0;
      const ar = Math.asin(Math.min(1, c[3] / d)), ah = Math.atan2(a, z), av = Math.atan2(b, z), hx = HX, hy = HY;
      const sw = Math.max(0, Math.min(hx, ah + ar) - Math.max(-hx, ah - ar)), sh = Math.max(0, Math.min(hy, av + ar) - Math.max(-hy, av - ar));
      return (sw * sh * Math.PI) / 4 / (4 * hx * hy);
    };
    // the share of the default view (logic.js CAM, 1440 × 900)
    // the crowns within 15 m of the camera cover: rays on a 24 × 15 grid against their spheres, as regress 210 measures
    const rayCover = ({ x, y, yaw, gz, crowns }, max = 1) => { // (stops once over max)
      const vx = Math.sin(yaw), vy = Math.cos(yaw), C = [x - vx * CAM.back, y - vy * CAM.back, gz + CAM.up];
      const S = crowns.filter((c) => Math.hypot(c[0] - C[0], c[2] - C[1], c[1] - C[2]) < 15 + c[3]);
      if (!S.length) return 0;
      let f = [x - C[0], y - C[1], gz + CAM.aim - C[2]]; const fl = Math.hypot(...f); f = f.map((v) => v / fl);
      const rl = Math.hypot(f[1], f[0]), rt = [f[1] / rl, -f[0] / rl, 0], up = [rt[1] * f[2] - rt[2] * f[1], rt[2] * f[0] - rt[0] * f[2], rt[0] * f[1] - rt[1] * f[0]];
      const tv = TV, th = tv * 1.6;
      let hit = 0;
      const lim = max * 360;
      for (let i = 0; i < 24; i++) for (let j = 0; j < 15; j++) {
        if (hit > lim) return hit / 360;
        const u = ((i + 0.5) / 12 - 1) * th, v = (1 - (j + 0.5) / 7.5) * tv, d = [0, 1, 2].map((k) => f[k] + rt[k] * u + up[k] * v), dl = Math.hypot(...d);
        if (S.some((c) => { const o = [C[0] - c[0], C[1] - c[2], C[2] - c[1]], b = (o[0] * d[0] + o[1] * d[1] + o[2] * d[2]) / dl, q = b * b - (o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - c[3] ** 2); return q > 0 && -b + Math.sqrt(q) > 0; })) hit++;
      }
      return hit / 360;
    };
    // (a landmark the scene is centred on counts up to 3 ×: the search goes on past the nearest 90 spots until one faces
    // the best of them at least half as well as it could, hn's lake rather than Bắc Bộ Phủ at the edge)
    const seeHalf = Math.max(0.5, ...lms.map((l) => 0.5 * (1 + 2 * Math.max(0, 1 - Math.hypot(l.x, l.y) / 400))));
    // a landmark in sight from the camera's eye: at most its own 45 m in the way, and 40 m clear in front of the player
    // (hcm: not the museum's side wall from across its yard, 2026-12-07)
    const sight = (cx, cy, l, dl) => { const r = block.ray(cx, cy, CAM.up, l.x, l.y, 6, 1.6); return r > 1 - 45 / (dl + CAM.back) && r * (dl + CAM.back) > CAM.back + 40; };
    let best = null, tried = 0;
    for (const [d, row, i] of cands) {
      if (tried >= (strict ? 2000 : 90) || (tried >= 90 && best?.see > seeHalf) || (tried >= 450 && best?.see > 0.5)) break; // (the 90 nearest dry sidewalk spots, then on until one free of looming crowns faces a central landmark: a scene centred on a bridge has hundreds of wet ones first, Đà Nẵng)
      const hd = Math.atan2(row[i + 3] - row[i + 1], row[i + 2] - row[i]), off = (row.w ?? ROAD[row[0]].w) / 2 + 1.8;
      let dry = false;
      const L2 = Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]) / 2 - 2;
      for (const sd of [1, -1]) for (const t of [0, 4, -4, 8, -8]) { // (the middle of the piece, else a few metres along it, where no trunk or post stands near)
        if (t && Math.abs(t) > L2) break;
        const x = (row[i] + row[i + 2]) / 2 + Math.sin(hd) * off * sd + Math.cos(hd) * t, y = (row[i + 1] + row[i + 3]) / 2 - Math.cos(hd) * off * sd + Math.sin(hd) * t;
        if (Math.abs(x) > half - 60 || Math.abs(y) > half - 60 || block.hit(x, y, 0.8) || hubs.some((h) => Math.hypot(h.x - x, h.y - y) < 14) || wet(x, y) || roadD(x, y) < off - 0.4 || w.sp.clear(x, y) < 0.6 || w.sp.rail(x, y) < 2) continue; // (not on the other carriageway, nor on a drawn one wider than its class, nor on a railway track)
        if (!dry) { dry = true; tried++; }
        const gz = w.surface ? w.surface(x, y) : ground(x, y), crowns = crownsAt(x, y, 40); // (around the spot and its cameras)
        if ([...near(treeG, x, y), ...near(clutterG, x, y)].some(([px, py]) => Math.abs(px - x) < 5 && Math.abs(py - y) < 5)) continue; // not against a pole or a trunk
        const along0 = Math.atan2(Math.cos(hd), Math.sin(hd)), shop = shops(x, y); // the street's bearing as a yaw
        const poleNear = near(poleG, x, y).filter(([px, py]) => Math.abs(px - x) < 20 && Math.abs(py - y) < 20); // (none between the camera and the player)
        for (let k = 0; k < 16; k++) {
          const yaw = (k / 16) * 6.2832, vx = Math.sin(yaw), vy = Math.cos(yaw);
          const cx = x - vx * CAM.back, cy = y - vy * CAM.back, cz = gz + CAM.up;
          if (crowns.some((c) => Math.hypot(c[0] - cx, c[2] - cy, c[1] - cz) < c[3] + 2)) continue; // (the camera inside or against a crown)
          const facing = () => lms.some((l) => { const dl = Math.hypot(l.x - x, l.y - y); return dl > 35 && dl < 380 && Math.abs(((Math.atan2(l.x - x, l.y - y) - yaw + 9.4248) % 6.2832) - 3.1416) < 0.4 && sight(cx, cy, l, dl); });
          if (Math.abs(Math.cos(yaw - along0)) < 0.8 && !facing()) continue; // (down the street, or facing a landmark in sight: on a lake walk, the water; cheap tests first, the rays below are the cost)
          if (poleNear.some(([px, py]) => { const t = -((px - x) * vx + (py - y) * vy); return t > 0.5 && t < CAM.back + 1 && Math.abs((px - x) * vy - (py - y) * vx) < 1.5; })) continue;
          const looming = crowns.reduce((t, c) => t + cover(c, cx, cy, cz, vx, vy), 0);
          if (strict && looming > 0.08) continue; // (regress 210 allows 10 %)
          const bk = (o) => block.ray(x + vy * o, y - vx * o, 4, x - vx * (CAM.back + 3) + vy * o, y - vy * (CAM.back + 3) - vx * o, CAM.up + 1); // (a camera-wide corridor: kit balconies stand out of the footprints)
          let back = bk(0); if (back < 0.95 || (back = Math.min(back, bk(-2.2))) < 0.95 || (back = Math.min(back, bk(2.2))) < 0.95) continue; // (the camera would sit in a building, or in the shop fronts' balconies, behind the player; the first ray that fails ends it)
          if (strict) { let m = 1; while (m <= 41 && !block.hit(x + vx * m, y + vy * m, 0)) m++; if (m <= 41) continue; } // (40 m clear ahead wherever the player starts, by the houses' outlines: a landmark whose model is still on its way has no height yet, and the ray below went over Bến Thành market, 34 m off)
          const open = block.ray(x, y, 3, x + vx * 140, y + vy * 140, 3, 2); // (2 m steps: a score, not a wall test)
          let see = 0;
          for (const l of lms) {
            const dl = Math.hypot(l.x - x, l.y - y);
            if (dl < 35 || dl > 380) continue;
            const da = Math.abs(((Math.atan2(l.x - x, l.y - y) - yaw + 9.4248) % 6.2832) - 3.1416);
            if (da < 0.55 && sight(cx, cy, l, dl)) // (seen from the camera's eye, not over the roofs from 12 m up)
            see = Math.max(see, (1 - da / 0.55) * (1 + 2 * Math.max(0, 1 - Math.hypot(l.x, l.y) / 400))); // in sight (the landmark's own building aside); the ones the scene is centred on count up to three times (hn: Hồ Hoàn Kiếm)
          }
          const hide = crowns.filter(([px, , py]) => { const t = -((px - x) * vx + (py - y) * vy); return t > 1 && t < CAM.back + 1 && Math.abs((px - x) * vy - (py - y) * vx) < 4; }).length;
          const sc = -10 * Math.min(0.5, looming) - 0.8 * Math.min(3, hide) + open + 0.5 * back + 3 * see + 0.5 * Math.abs(Math.cos(yaw - along0)) + 0.6 * shop + 1.6 * (shops(x + vx * 35, y + vy * 35, 1, 14) + shops(x + vx * 75, y + vy * 75, 1, 14)) / 2 - d / 700; // (looking down a street: traffic and people in view; shops along it)
          // a central landmark in sight first (hn's lake; it ends the search); a new best only when the near crowns cover at
          // most 8 % of its view by the rays regress 210 casts (the disc estimate above runs under them on tree-lined streets)
          if ((!best || ((see > 0.5) === (best.see > 0.5) ? sc > best.sc : see > 0.5)) && !(strict && rayCover({ x, y, yaw, gz, crowns }, 0.08) > 0.08)) best = { x, y, yaw, sc, see };
        }
        break;
      }
    }
    return best || (strict ? pickStart(false) : { x: 0, y: 0, yaw: 0, sc: 0 });
  }
  const t0 = performance.now(), start = pickStart();
  start.ms = Math.round(performance.now() - t0);
  // (the local vehicles and sidewalk walkers are planned around here; view() re-plans them REPLAN m on: lifeAt, lifeN)
  Object.assign(w, { start, pl: [start.x, start.y], lifeAt: [start.x, start.y], lifeN: 0 });
} });
