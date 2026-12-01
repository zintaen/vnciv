// Where the player starts (G1.5), and where the local life is planned around (pl: the player's x, y, set by view()).
import { register } from "../registry.js";
import { pathOf } from "../logic.js";
import { ROAD } from "../world/materials.js";

register("scene", { id: "start", order: 700, build(w) {
  const { C, half, roadD, block, wet, treeAt, poles, lamps, bgeo } = w;
  // --- G1.5: where the player starts: on a dry sidewalk of a main street near the scene's centre, facing the most open
  // view, with a landmark in sight when one is near (scored over 16 headings; never in water or inside a building)
  function pickStart(strict = true) {
    const cands = [];
    for (const row of C.roads || []) {
      if (row[0] > 3) continue;
      const len = pathOf(row, 1).len;
      for (let i = 1, run = 0; i + 3 < row.length; run += Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]), i += 2) {
        const d = Math.hypot(row[i], row[i + 1]);
        if (d < 500) cands.push([d + (run > 22 && len - run > 22 ? 0 : 450), row, i]); // (away from a junction first)
      }
    }
    cands.sort((a, b) => a[0] - b[0]);
    const lms = (C.landmarks || []).filter((l) => !wet(l.x, l.y) || /Dragon/.test(l.name));
    // (trees, poles, lamps on 24 m cells: each spot asks its 3 × 3 cells, not all of them: ~50 -> ~25 ms a scene, phone)
    const cell = (list) => { const g = new Map(); for (const q of list) { const k = Math.floor(q[0] / 24) * 4099 + Math.floor(q[1] / 24); (g.get(k) || g.set(k, []).get(k)).push(q); } return g; };
    const near = (g, x, y) => { const out = [], i = Math.floor(x / 24), j = Math.floor(y / 24); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const q of g.get(a * 4099 + b) || []) out.push(q); return out; };
    const treeG = cell(treeAt.flat()), poleG = cell(poles), clutterG = cell([...poles, ...lamps]);
    const shopG = new Map(), gk = (i, j) => i * 4099 + j; // G1.6: a street lined with nhà ống shops (kit houses within 60 m)
    for (const o of bgeo.kit) { const k = gk(Math.floor(o.x / 30), Math.floor(o.y / 30)); shopG.set(k, (shopG.get(k) || 0) + 1); }
    const shops = (x, y, r = 2, full = 40) => { let n = 0; const i0 = Math.floor(x / 30), j0 = Math.floor(y / 30); for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) n += shopG.get(gk(i, j)) || 0; return Math.min(1, n / full); };
    // a crown (centre ~5 m up, ~5.3 m round: the kit bàng) within 16 m of the default camera (15 m back, 6.7 m up, looking
    // at the player's head) and inside its view cone (~0.6 rad half angle) widened by the crown's own angular radius
    const inView = (dx, dy, vx, vy) => {
      const dz = 5 - 6.7, d = Math.hypot(dx, dy, dz);
      if (d > 16) return false;
      const fx = vx * 15, fy = vy * 15, fz = 3.5 - 6.7, fl = Math.hypot(fx, fy, fz);
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy + dz * fz) / (d * fl))));
      return ang < 0.6 + 0.7 * Math.asin(Math.min(1, 5.3 / d));
    };
    let best = null, tried = 0;
    for (const [d, row, i] of cands) {
      if (tried >= (strict ? 400 : 90)) break; // (the nearest dry sidewalk spots, 400 while one free of looming crowns is sought: a scene centred on a bridge has hundreds of wet ones first, Đà Nẵng)
      const hd = Math.atan2(row[i + 3] - row[i + 1], row[i + 2] - row[i]), off = (row.w ?? ROAD[row[0]].w) / 2 + 1.8;
      let dry = false;
      for (const sd of [1, -1]) {
        const x = (row[i] + row[i + 2]) / 2 + Math.sin(hd) * off * sd, y = (row[i + 1] + row[i + 3]) / 2 - Math.cos(hd) * off * sd;
        if (Math.abs(x) > half - 60 || Math.abs(y) > half - 60 || block.hit(x, y, 0.8) || wet(x, y) || roadD(x, y) < off - 0.4) continue; // (not on the other carriageway)
        if (!dry) { dry = true; tried++; }
        const crowns = near(treeG, x, y).filter(([px, py]) => Math.abs(px - x) < 24 && Math.abs(py - y) < 24); // (the default camera, mode.js dist 16 at pitch 0.34: ~15 m back, 6.7 m up, crown height)
        if ([...crowns, ...near(clutterG, x, y)].some(([px, py]) => Math.abs(px - x) < 5 && Math.abs(py - y) < 5)) continue; // not against a pole or a trunk
        const along0 = Math.atan2(Math.cos(hd), Math.sin(hd)), shop = shops(x, y); // the street's bearing as a yaw
        const poleNear = near(poleG, x, y).filter(([px, py]) => Math.abs(px - x) < 20 && Math.abs(py - y) < 20); // (none between the camera and the player)
        for (let k = 0; k < 16; k++) {
          const yaw = (k / 16) * 6.2832, vx = Math.sin(yaw), vy = Math.cos(yaw);
          if (crowns.some(([px, py]) => Math.hypot(px - (x - vx * 15), py - (y - vy * 15)) < 9)) continue; // (the camera inside or against a crown: the kit bàng's is ~10.7 m wide, kit.json)
          if (Math.abs(Math.cos(yaw - along0)) < 0.8) continue; // (cheap tests first: the rays below are the cost)
          if (poleNear.some(([px, py]) => { const t = -((px - x) * vx + (py - y) * vy); return t > 2 && t < 18 && Math.abs((px - x) * vy - (py - y) * vx) < 3; })) continue;
          const looming = crowns.filter(([px, py]) => inView(px - (x - vx * 15), py - (y - vy * 15), vx, vy)).length;
          if (strict && looming) continue;
          const bk = (o) => block.ray(x + vy * o, y - vx * o, 4, x - vx * 18 + vy * o, y - vy * 18 - vx * o, 10); // (a camera-wide corridor: kit balconies stand out of the footprints)
          let back = bk(0); if (back < 0.95 || (back = Math.min(back, bk(-2.2))) < 0.95 || (back = Math.min(back, bk(2.2))) < 0.95) continue; // (the camera would sit in a building, or in the shop fronts' balconies, behind the player; the first ray that fails ends it)
          const open = block.ray(x, y, 3, x + vx * 140, y + vy * 140, 3);
          let see = 0;
          for (const l of lms) {
            const dl = Math.hypot(l.x - x, l.y - y);
            if (dl < 35 || dl > 380) continue;
            const da = Math.abs(((Math.atan2(l.x - x, l.y - y) - yaw + 9.4248) % 6.2832) - 3.1416);
            if (da < 0.55 && block.ray(x, y, 12, l.x, l.y, 12) > 1 - 45 / dl) see = Math.max(see, 1 - da / 0.55); // in sight (the landmark's own building aside)
          }
          const hide = crowns.filter(([px, py]) => { const t = -((px - x) * vx + (py - y) * vy); return t > 3 && t < 16 && Math.abs((px - x) * vy - (py - y) * vx) < 4; }).length;
          const sc = -2 * Math.min(2, looming) - 0.8 * Math.min(3, hide) + open + 0.5 * back + 1.6 * see + 0.5 * Math.abs(Math.cos(yaw - along0)) + 0.6 * shop + 1.6 * (shops(x + vx * 35, y + vy * 35, 1, 14) + shops(x + vx * 75, y + vy * 75, 1, 14)) / 2 - d / 700; // (looking down a street: traffic and people in view; shops along it)
          if (!best || sc > best.sc) best = { x, y, yaw, sc };
        }
      }
    }
    return best || (strict ? pickStart(false) : { x: 0, y: 0, yaw: 0, sc: 0 });
  }
  const start = pickStart();
  // (the local vehicles and sidewalk walkers are planned around here; view() re-plans them 250 m on: lifeAt, lifeN)
  Object.assign(w, { start, pl: [start.x, start.y], lifeAt: [start.x, start.y], lifeN: 0 });
} });
