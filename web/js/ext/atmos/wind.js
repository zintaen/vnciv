// Wind flow: thousands of short fading trails carried by the GFS 10 m wind (now.json u / v), so the monsoon, a
// typhoon's circulation or a föhn wind over the mountains can be seen moving. The direction and the relative speed are
// the model's (bilinear from the 0.5° grid, resampled once onto a map grid: geo.js windField / sampleField); the pace
// on screen is illustrative (SPEED px per second per m/s, the same at every zoom).
// Cheap by design: particles live in world coordinates in preallocated typed arrays, each with a ring of its last
// TRAIL positions; a frame moves them one step and strokes the trails straight onto the map in a few batched paths
// (one per age step and wind class, older steps fainter), so a trail fades out behind its head. Measured on a
// 4x-throttled phone, this beat the first version (fading a small offscreen canvas and blitting it over the screen
// each frame: the full-screen blit cost a third of the frame rate). The trails are in world units, so a pan or zoom
// moves them with the map.
// Density follows the view's size (and halves on phones and in app.motion.lowPower); particles leave when they age
// out, leave the view or the GFS box, and come back at a random point in the view.
// Still state (Effects off, reduced motion): short static streamlines from a jittered grid of seeds, drawn into the
// cached static map by the weather layer (drawStill), so it costs nothing per frame.
import { windField, sampleField } from "./geo.js";

const CELL = 100; // map units (20 km) between wind-field nodes; the GFS points are ~55 km apart
// sparse, long, faint lines: dense short white dashes read as drizzle over the whole country (Anh, 2026-11-29)
const DENSITY = 1 / 2600, DENSITY_PHONE = 1 / 3400; // particles per css px² of the view
const P_MAX = 3200;
const SPEED = 2.6; // css px per second per m/s: illustrative pace
const TRAIL = 16; // positions kept per particle (15 segments)
const LIFE0 = 2.5, LIFE1 = 5; // s
const TRAIL_A = 0.38; // the newest segment's alpha
const FAST = 7; // m/s: faster particles are drawn brighter
const GAP = 84; // css px between the still streamlines' seeds

export function createWind(app) {
  const raw = app.w.raw;
  let field = null;
  const hx = new Float32Array(P_MAX * TRAIL), hy = new Float32Array(P_MAX * TRAIL); // ring of positions per particle
  const age = new Float32Array(P_MAX), life = new Float32Array(P_MAX), fast = new Uint8Array(P_MAX), live = new Uint8Array(P_MAX);
  let n = 0, head = 0, drawn = 0;
  const uv = [0, 0];
  const phone = () => matchMedia("(pointer: coarse)").matches || innerWidth < 700;

  function setDoc(doc) {
    field = windField(doc, raw.width, raw.height, CELL);
    n = 0;
  }
  function spawn(k, v) {
    live[k] = 0;
    age[k] = 0;
    life[k] = LIFE0 + Math.random() * (LIFE1 - LIFE0);
    for (let tries = 0; tries < 3; tries++) {
      const x = v.x0 + Math.random() * (v.x1 - v.x0), y = v.y0 + Math.random() * (v.y1 - v.y0);
      if (sampleField(field, x, y, uv)) {
        hx.fill(x, k * TRAIL, k * TRAIL + TRAIL); hy.fill(y, k * TRAIL, k * TRAIL + TRAIL);
        live[k] = 1;
        return;
      }
    }
  }

  /** One frame of flow. dt: s since the last moving frame (0 = hold still: the trails are drawn where they are). */
  function draw(ctx, cam, f, dt) {
    drawn = 0;
    if (!field) return;
    const W = f.cssW, H = f.cssH, s = cam.scale, v = cam.view();
    const want = Math.min(P_MAX, Math.round(W * H * (phone() ? DENSITY_PHONE : DENSITY) * (f.lowPower ? 0.5 : 1)));
    while (n < want) spawn(n++, v);
    if (n > want) n = want;
    if (dt > 0) {
      const k = (SPEED * dt) / s, prev = head;
      head = (head + 1) % TRAIL;
      for (let i = 0; i < n; i++) {
        age[i] += dt;
        const b = i * TRAIL, x = hx[b + prev], y = hy[b + prev];
        if (!live[i] || age[i] > life[i] || x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1 || !sampleField(field, x, y, uv)) {
          spawn(i, v);
          continue;
        }
        hx[b + head] = x + uv[0] * k; hy[b + head] = y + uv[1] * k;
        fast[i] = uv[0] * uv[0] + uv[1] * uv[1] > FAST * FAST ? 1 : 0;
      }
    }
    const dpr = f.dpr, ox = W / 2 - cam.x * s, oy = H / 2 - cam.y * s;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 1.1;
    ctx.lineCap = "round";
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? "#ffffff" : "#e8f0fa";
      for (let j = 0; j < TRAIL - 1; j++) { // segment j: from j + 1 steps ago to j steps ago
        ctx.globalAlpha = TRAIL_A * (pass ? 1 : 0.55) * (1 - j / (TRAIL - 1));
        const a1 = (head - j + TRAIL) % TRAIL, a0 = (head - j - 1 + TRAIL) % TRAIL;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          if (fast[i] !== pass || !live[i]) continue;
          const b = i * TRAIL, x0 = hx[b + a0], y0 = hy[b + a0], x1 = hx[b + a1], y1 = hy[b + a1];
          if (x0 === x1 && y0 === y1) continue; // (a new particle: no step there yet)
          ctx.moveTo(x0 * s + ox, y0 * s + oy);
          ctx.lineTo(x1 * s + ox, y1 * s + oy);
          if (!j) drawn++;
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** The still state: short streamlines traced from a jittered seed grid (static layer, screen coordinates). */
  function drawStill(ctx, vp, o) {
    if (!field) return;
    const s = vp.s, step = GAP / s;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = "#ffffff";
      ctx.globalAlpha = pass ? 0.75 : 0.32;
      ctx.lineWidth = pass ? 1.6 : 1.2;
      ctx.beginPath();
      const gx0 = Math.floor(vp.x0 / step), gy0 = Math.floor(vp.y0 / step);
      for (let gy = gy0; gy * step < vp.y1; gy++) for (let gx = gx0; gx * step < vp.x1; gx++) {
        const h = Math.imul(gx * 73856093 ^ gy * 19349663, 2654435761) >>> 0;
        let x = (gx + (h & 255) / 255) * step, y = (gy + ((h >>> 8) & 255) / 255) * step;
        // 8 steps of 2.5–6 px along the wind; pass 1 retraces the last 3 (the bright head shows which way it blows)
        let [sx, sy] = o.toScreen(x, y), started = false;
        for (let k = 0; k < 8; k++) {
          if (!sampleField(field, x, y, uv)) break;
          const sp = Math.hypot(uv[0], uv[1]);
          if (sp < 0.3) break;
          const L = (2.5 + Math.min(3.5, sp * 0.3)) / s;
          x += (uv[0] / sp) * L; y += (uv[1] / sp) * L;
          const [nx, ny] = o.toScreen(x, y);
          if (!pass || k >= 5) {
            if (!started) { ctx.moveTo(sx, sy); started = true; }
            ctx.lineTo(nx, ny);
          }
          sx = nx; sy = ny;
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  return {
    setDoc, draw, drawStill, clear: () => { n = 0; },
    get ready() { return !!field; }, get count() { return n; }, get drawn() { return drawn; },
  };
}
