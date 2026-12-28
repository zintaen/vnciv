// Decoupled 3D visual effects for living-world social events, dizzy stars, hat/sandal fly-offs,
// 4-stage vehicle smoke/fire/explosion blasts, and police pursuit beacons.
// Pure Three.js + Canvas sprites; cleanly disposed on scene exit.
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, NormalBlending, RingGeometry, SphereGeometry, Sprite,
  SpriteMaterial, SRGBColorSpace, Vector3,
} from "../../../vendor/three/three.module.js";
import { reducedMotion } from "../../../app/motion.js";

const MAX_CHATTERS = 4;
const CHATTER_MIN_GAP_M = 4.5;
const MAX_FLINGS = 12;
const MAX_PARTICLES = 64;
const MAX_BLASTS = 6;

const wrapLines = (ctx, text, maxW) => {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  for (const w of words) {
    const last = lines.length - 1;
    if (last >= 0 && ctx.measureText(`${lines[last]} ${w}`).width <= maxW) lines[last] += ` ${w}`;
    else lines.push(w);
  }
  if (lines.length > 2) lines.splice(1, lines.length, `${lines.slice(1).join(" ").slice(0, 32)}…`);
  return lines.length ? lines : ["!"];
};

const NEAR_PX = 20; // the largest a bubble's letters get, in a picture 720 high
const NEAR_M = 6, FAST = 0.28; // nearer than this a bubble that goes faster than FAST (1: half the picture's height in a second) fades
/** How much smaller a bubble d metres before the camera is drawn; focal: the projection's [5]. */
export const nearScale = (d, focal) => Math.min(1, Math.max(0.01, (2 * d * NEAR_PX) / (14 * focal * 0.0062 * 720)));

function makeChatterSprite(text) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  const dpr = 2;
  ctx.font = `600 ${14 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`;
  const lines = wrapLines(ctx, text, 210 * dpr);
  const maxW = Math.max(64 * dpr, ...lines.map((l) => ctx.measureText(l).width));
  const w = Math.ceil(maxW + 24 * dpr);
  const h = Math.ceil((18 * lines.length + 18) * dpr);
  c.width = w;
  c.height = h;

  ctx.font = `600 ${14 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`;
  ctx.textBaseline = "top";
  // Cream bubble with brown outline + small tail
  ctx.fillStyle = "rgba(255, 250, 236, 0.96)";
  ctx.strokeStyle = "#5c3d22";
  ctx.lineWidth = 2 * dpr;
  const bh = h - 7 * dpr;
  ctx.beginPath();
  ctx.roundRect(dpr, dpr, w - 2 * dpr, bh, 9 * dpr);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(w * 0.5 - 6 * dpr, bh);
  ctx.lineTo(w * 0.5, h - dpr);
  ctx.lineTo(w * 0.5 + 6 * dpr, bh);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#2b1d12";
  lines.forEach((l, i) => ctx.fillText(l, 12 * dpr, (7 + i * 18) * dpr));

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const mat = new SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const spr = new Sprite(mat);
  spr.scale.set((w / dpr) * 0.0062, (h / dpr) * 0.0062, 1);
  spr.renderOrder = 10;
  spr.center.y = 0; // (its tail stays where it is, over the head, whatever its size)
  // Near the camera its letters grow no further than NEAR_PX, and it fades while it crosses the picture too fast to be read: dark letters
  // on light, large and drifting by, turned a large part of the picture dark and light more than three times a second (WCAG 2.3.1,
  // tools/regress/checks/299_safety.py)
  const sx = spr.scale.x, sy = spr.scale.y, at = new Vector3(), was = new Vector3(); let t0 = 0, calm = 1, since = 1, shown = true, vis = 1;
  spr.onBeforeRender = (_r, _s, cam) => {
    const focal = cam.projectionMatrix.elements[5], now = performance.now(), dt = (now - t0) / 1000;
    at.setFromMatrixPosition(spr.matrixWorld).applyMatrix4(cam.matrixWorldInverse); const d = -at.z, k = nearScale(d, focal);
    at.applyMatrix4(cam.projectionMatrix); at.x *= focal / cam.projectionMatrix.elements[0]; at.z = 0;
    if (dt > 0.004) {
      calm = t0 && dt < 0.5 && d < NEAR_M && at.distanceTo(was) / dt > FAST ? 0 : calm + dt; since += dt; // (seconds since it last went fast; since it last changed)
      if (since >= 1 && shown === calm < 1) { shown = !shown; since = 0; } // (one change a second at most: at just that speed it must not flicker itself)
      vis = Math.min(1, Math.max(0, vis + (shown ? dt : -dt) * 6)); was.copy(at); t0 = now;
    }
    mat.opacity = spr.userData.op * vis;
    spr.scale.set(sx * k, sy * k, 1); spr.updateMatrixWorld();
  };
  spr.userData.op = 1;
  return { spr, tex, mat, foot: 2.05 - sy / 2 };
}

let _starTex = null;
const _glowTex = new Map();

function makeStarTexture() {
  if (_starTex) return _starTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, "rgba(255, 224, 92, 0.55)");
  g.addColorStop(0.6, "rgba(255, 210, 64, 0.18)");
  g.addColorStop(1, "rgba(255, 210, 64, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);

  ctx.fillStyle = "#ffe45e";
  ctx.strokeStyle = "#b86b08";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 19 : 8.2;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return (_starTex = tex);
}

function makeGlowDotTexture(innerRgb, midRgba) {
  const key = `${innerRgb}|${midRgba}`;
  if (_glowTex.has(key)) return _glowTex.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx && typeof ctx.createRadialGradient === "function") {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 28);
    g.addColorStop(0, innerRgb);
    g.addColorStop(0.35, midRgba);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  _glowTex.set(key, tex);
  return tex;
}

let _smokeTex = null, _fireTex = null;
function makeSoftPuffTexture(fire = false) {
  if (fire ? _fireTex : _smokeTex) return fire ? _fireTex : _smokeTex;
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const ctx = c.getContext("2d");
  if (ctx && typeof ctx.createRadialGradient === "function") {
    const puffs = fire
      ? [[48, 52, 32, 0.95], [42, 38, 24, 0.72], [55, 42, 22, 0.68]]
      : [[48, 48, 36, 0.85], [34, 46, 26, 0.62], [60, 44, 24, 0.60], [46, 34, 22, 0.55]];
    for (const [cx, cy, r, a] of puffs) {
      const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(0.5, `rgba(245,245,245,${a * 0.45})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return fire ? (_fireTex = tex) : (_smokeTex = tex);
}

/**
 * Create a self-contained 3D FX manager bound to a Three.js scene.
 */
export function createLivingFx3d(scene) {
  const root = new Group();
  root.name = "living_fx3d";
  scene.add(root);

  const chatters = [];
  const starsByActor = new Map();
  const beaconsByActor = new Map();
  const umbrellasByActor = new Map();
  const umbrellaMats = new Map();
  const vehicleTimers = new Map();
  const exhaustTimers = new Map();
  const flings = [];
  const blasts = []; let flare = 0; // (s until another blast may flare up: five in a second flashed five times over half the picture; the next ones burst in smoke and dust)
  const particles = [];

  // Shared lightweight geometries & reusable procedural Sprite textures
  const hatGeo = new ConeGeometry(0.24, 0.14, 10);
  const sandalGeo = new BoxGeometry(0.11, 0.04, 0.24);
  const ringGeo = new RingGeometry(0.78, 1.0, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const smokeTex = makeSoftPuffTexture(false);
  const flameTex = makeSoftPuffTexture(true);
  const umbCanopyGeo = new SphereGeometry(0.54, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.44);
  umbCanopyGeo.scale(1, 0.58, 1);
  umbCanopyGeo.translate(0, -0.06, 0);
  const umbShaftGeo = new CylinderGeometry(0.011, 0.011, 0.96, 6);
  umbShaftGeo.translate(0, -0.24, 0);

  let starTex = null, starSprMat = null;
  let beaconTexR = null, beaconTexB = null, beaconSprMatR = null, beaconSprMatB = null;
  const umbShaftMat = new MeshLambertMaterial({ color: 0x26262a });
  const hatMat = new MeshBasicMaterial({ color: 0xd9c27a });
  const sandalMat = new MeshBasicMaterial({ color: 0x2e86c1 });

  const particlePool = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const mat = new SpriteMaterial({ map: smokeTex, color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false });
    const spr = new Sprite(mat);
    spr.visible = false;
    root.add(spr);
    particlePool.push({ mesh: spr, mat, active: false, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 1, s0: 0.4, s1: 1.8, op: 0.7, spin: 0 });
  }

  function spawnParticle({ x, y, z, vx, vy, vz, color, maxAge = 0.9, s0 = 0.4, s1 = 1.8, op = 0.7, fire = false }) {
    let slot = particlePool.find((p) => !p.active);
    if (!slot) {
      slot = particles.shift() || particlePool[0];
    } else {
      particles.push(slot);
    }
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.s0 = s0;
    slot.s1 = s1;
    slot.op = op;
    slot.spin = (Math.random() - 0.5) * 1.8;
    slot.mat.map = fire ? flameTex : smokeTex;
    slot.mat.blending = fire ? AdditiveBlending : NormalBlending;
    slot.mat.rotation = Math.random() * Math.PI * 2;
    slot.mat.color.setHex(color);
    slot.mat.opacity = op;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(s0);
    slot.mesh.visible = true;
  }

  function spawnChatter(actorId, x, y, z, text, ttl = 2.6) {
    if (!text) return;
    // Skip if another bystander already has a fresh bubble right beside this spot so bubbles never overlap
    const tooClose = chatters.find((c) => c.actorId !== actorId && Math.hypot(c.x - x, c.z - z) < CHATTER_MIN_GAP_M && c.age < 1.6);
    if (tooClose) return;
    // Replace existing bubble from same actor to avoid stacking
    const prevIdx = chatters.findIndex((c) => c.actorId === actorId);
    if (prevIdx >= 0) {
      const old = chatters.splice(prevIdx, 1)[0];
      root.remove(old.spr);
      old.tex.dispose();
      old.mat.dispose();
    }
    if (chatters.length >= MAX_CHATTERS) {
      const drop = chatters.shift();
      root.remove(drop.spr);
      drop.tex.dispose();
      drop.mat.dispose();
    }
    const { spr, tex, mat, foot } = makeChatterSprite(text);
    spr.position.set(x, y + foot, z);
    root.add(spr);
    chatters.push({ actorId, spr, tex, mat, foot, age: 0, ttl, x, y, z });
  }

  function trackActor(actorId, x, y, z) {
    for (const c of chatters) {
      if (c.actorId === actorId) {
        c.x = x;
        c.y = y;
        c.z = z;
      }
    }
    const st = starsByActor.get(actorId);
    if (st) st.position.set(x, y + 1.88, z);
    const bc = beaconsByActor.get(actorId);
    if (bc) bc.position.set(x, y + 2.12, z);
    const um = umbrellasByActor.get(actorId);
    if (um) um.position.set(x, y + 1.98, z);
  }

  function setStars(actorId, x, y, z, active) {
    let g = starsByActor.get(actorId);
    if (!active) {
      if (g) {
        root.remove(g);
        starsByActor.delete(actorId);
      }
      return;
    }
    if (!g) {
      if (!starTex) {
        starTex = makeStarTexture();
        starSprMat = new SpriteMaterial({ map: starTex, transparent: true, depthWrite: false });
      }
      g = new Group();
      for (let i = 0; i < 3; i++) {
        const s = new Sprite(starSprMat);
        s.scale.set(0.14, 0.14, 1);
        const a = (i * Math.PI * 2) / 3;
        s.position.set(Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26);
        g.add(s);
      }
      root.add(g);
      starsByActor.set(actorId, g);
    }
    g.position.set(x, y + 1.88, z);
  }

  function setOfficerBeacon(actorId, x, y, z, active) {
    let g = beaconsByActor.get(actorId);
    if (!active) {
      if (g) {
        root.remove(g);
        beaconsByActor.delete(actorId);
      }
      return;
    }
    if (!g) {
      if (!beaconTexR) {
        beaconTexR = makeGlowDotTexture("rgba(255,230,230,0.95)", "rgba(255,48,48,0.68)");
        beaconTexB = makeGlowDotTexture("rgba(225,240,255,0.95)", "rgba(42,138,255,0.68)");
        beaconSprMatR = new SpriteMaterial({ map: beaconTexR, transparent: true, opacity: 0.72, depthWrite: false });
        beaconSprMatB = new SpriteMaterial({ map: beaconTexB, transparent: true, opacity: 0.72, depthWrite: false });
      }
      g = new Group();
      const l = new Sprite(beaconSprMatR);
      const r = new Sprite(beaconSprMatB);
      l.scale.set(0.11, 0.11, 1);
      r.scale.set(0.11, 0.11, 1);
      l.position.x = -0.09;
      r.position.x = 0.09;
      g.add(l, r);
      root.add(g);
      beaconsByActor.set(actorId, g);
    }
    g.position.set(x, y + 2.12, z);
  }

  function setUmbrella(actorId, x, y, z, yaw = 0, hexColor = "#2b6f9e", active = true) {
    let g = umbrellasByActor.get(actorId);
    if (!active) {
      if (g) {
        root.remove(g);
        umbrellasByActor.delete(actorId);
      }
      return;
    }
    if (!g) {
      let cm = umbrellaMats.get(hexColor);
      if (!cm) {
        cm = new MeshLambertMaterial({ color: hexColor, side: DoubleSide });
        umbrellaMats.set(hexColor, cm);
      }
      g = new Group();
      const holder = new Group();
      holder.position.set(-0.16, 0, 0.10);
      holder.rotation.set(0.10, 0, 0.14);
      const canopy = new Mesh(umbCanopyGeo, cm);
      const shaft = new Mesh(umbShaftGeo, umbShaftMat);
      holder.add(canopy, shaft);
      g.add(holder);
      root.add(g);
      umbrellasByActor.set(actorId, g);
    }
    g.position.set(x, y + 1.98, z);
    g.rotation.y = yaw;
  }

  function spawnFling(kind, x, y, z, vx = 1.5, vy = 4.2, vz = -1.2) {
    if (flings.length >= MAX_FLINGS) {
      const old = flings.shift();
      root.remove(old.mesh);
    }
    const mesh = new Mesh(kind === "sandal" ? sandalGeo : hatGeo, kind === "sandal" ? sandalMat : hatMat);
    mesh.position.set(x, y + (kind === "hat" ? 1.65 : 0.2), z);
    root.add(mesh);
    flings.push({ mesh, groundY: y + 0.04, vx, vy, vz, age: 0, maxAge: 2.5 });
  }

  function updateVehicleFx(vid, x, y, z, stage, dt, flames = 2) {
    if (!stage || stage <= 0 || stage >= 4) {
      vehicleTimers.delete(vid);
      return;
    }
    const acc = (vehicleTimers.get(vid) || 0) + dt;
    const interval = stage === 1 ? 0.22 : stage === 2 ? 0.12 : 0.07;
    if (acc < interval) {
      vehicleTimers.set(vid, acc);
      return;
    }
    vehicleTimers.set(vid, 0);

    const jx = (Math.random() - 0.5) * 0.45;
    const jz = (Math.random() - 0.5) * 0.45;
    if (stage === 1) {
      spawnParticle({ x: x + jx, y: y + 0.75, z: z + jz, vx: jx * 0.4, vy: 1.4, vz: jz * 0.4, color: 0xe6e8eb, maxAge: 1.15, s0: 0.35, s1: 1.65, op: 0.50 });
    } else if (stage === 2 || !flames) {
      spawnParticle({ x: x + jx, y: y + 0.75, z: z + jz, vx: jx * 0.5, vy: 2.0, vz: jz * 0.5, color: 0x3b3f45, maxAge: 1.30, s0: 0.45, s1: 2.25, op: 0.72 });
      if (Math.random() < 0.38) {
        spawnParticle({ x: x + jx, y: y + 0.65, z: z + jz, vx: (Math.random() - 0.5) * 2.6, vy: 2.2, vz: (Math.random() - 0.5) * 2.6, color: 0xffa726, maxAge: 0.35, s0: 0.24, s1: 0.08, op: 0.92, fire: true });
      }
    } else if (stage === 3) {
      const flameCol = Math.random() < 0.55 ? 0xff6d00 : 0xffd54f, k = flames > 1 ? 1.35 : 0.6; // (they grow: damage.js flamesOf)
      spawnParticle({ x: x + jx, y: y + 0.8, z: z + jz, vx: jx * 0.8, vy: 2.9, vz: jz * 0.8, color: flameCol, maxAge: 0.52, s0: 0.65 * k, s1: 1.35 * k, op: 0.92, fire: true });
      spawnParticle({ x: x + jx, y: y + 1.25, z: z + jz, vx: jx * 0.5, vy: 2.5, vz: jz * 0.5, color: 0x262626, maxAge: 1.35, s0: 0.62, s1: 2.55, op: 0.70 });
    }
  }

  function emitExhaust(vid, x, y, z, heading, speed, dt) {
    if (Math.abs(speed) < 0.5) {
      exhaustTimers.delete(vid);
      return;
    }
    const acc = (exhaustTimers.get(vid) || 0) + dt;
    const interval = Math.max(0.08, 0.22 - Math.abs(speed) * 0.012);
    if (acc < interval) {
      exhaustTimers.set(vid, acc);
      return;
    }
    exhaustTimers.set(vid, 0);
    const ch = Math.cos(heading), sh = Math.sin(heading);
    spawnParticle({
      x: x - ch * 0.95 + (Math.random() - 0.5) * 0.12,
      y: y + 0.24,
      z: z + sh * 0.95 + (Math.random() - 0.5) * 0.12,
      vx: -ch * 0.55 + (Math.random() - 0.5) * 0.22,
      vy: 0.65 + Math.random() * 0.25,
      vz: sh * 0.55 + (Math.random() - 0.5) * 0.22,
      color: 0xd0d6de,
      maxAge: 0.65,
      s0: 0.16,
      s1: 0.62,
      op: 0.24,
    });
  }

  function spawnExplosion(x, y, z) {
    const dull = flare > 0; if (!dull) flare = 0.8;
    if (blasts.length >= MAX_BLASTS) {
      const old = blasts.shift();
      root.remove(old.ball, old.ring);
      old.ballMat.dispose();
      old.ringMat.dispose();
    }
    const ballMat = new SpriteMaterial({ map: flameTex, color: 0xff8a24, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false });
    const ringMat = new MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.82, side: DoubleSide, depthWrite: false });
    const ball = new Sprite(ballMat);
    const ring = new Mesh(ringGeo, ringMat);
    ball.position.set(x, y + 1.0, z);
    ring.position.set(x, y + 0.12, z);
    ball.scale.setScalar(1.2);
    ring.scale.setScalar(0.8);
    ball.visible = ring.visible = !dull; root.add(ball, ring);
    blasts.push({ ball, ring, ballMat, ringMat, age: 0, maxAge: 0.72 });

    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI * 2) / 16 + Math.random() * 0.25;
      const sp = 2.8 + Math.random() * 4.2;
      const isFire = i % 2 === 0; if (dull && isFire) continue;
      spawnParticle({
        x, y: y + 0.75, z,
        vx: Math.cos(a) * sp, vy: (isFire ? 2.8 : 3.6) + Math.random() * 3.5, vz: Math.sin(a) * sp,
        color: isFire ? 0xff9100 : 0x35373c,
        maxAge: isFire ? 0.72 : 1.35, s0: isFire ? 0.75 : 0.65, s1: isFire ? 1.85 : 2.65, op: 0.88, fire: isFire,
      });
    }
  }

  function spawnHitSpark(x, y, z, heavy = false) {
    const count = heavy ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + (Math.random() - 0.5) * 0.5;
      const sp = (heavy ? 3.2 : 2.1) + Math.random() * 1.6;
      spawnParticle({
        x, y: y + 1.15, z,
        vx: Math.cos(a) * sp,
        vy: 1.0 + Math.random() * 2.2,
        vz: Math.sin(a) * sp,
        color: i % 2 === 0 ? 0xffe066 : 0xffffff,
        maxAge: 0.24,
        s0: heavy ? 0.26 : 0.18,
        s1: 0.04,
        op: 0.95,
        fire: true,
      });
    }
  }

  function update(dt = 0.016, now = performance.now()) {
    flare -= dt;
    // Chatter float & fade
    for (let i = chatters.length - 1; i >= 0; i--) {
      const c = chatters[i];
      c.age += dt;
      if (c.age >= c.ttl) {
        root.remove(c.spr);
        c.tex.dispose();
        c.mat.dispose();
        chatters.splice(i, 1);
      } else {
        const left = c.ttl - c.age;
        c.spr.userData.op = left < 0.4 ? Math.max(0, left / 0.4) : 1;
        c.spr.position.set(c.x, c.y + c.foot + Math.sin(c.age * 3) * 0.04, c.z);
      }
    }

    // Dizzy stars rotation
    for (const g of starsByActor.values()) {
      g.rotation.y += dt * 5.2;
    }

    // Police alternating strobe
    // (2.8 a second, under the three of WCAG 2.3.1; half that where effects are off)
    const flash = Math.floor(now / (reducedMotion.matches ? 360 : 180)) % 2 === 0;
    for (const g of beaconsByActor.values()) {
      if (g.children[0]) g.children[0].visible = flash;
      if (g.children[1]) g.children[1].visible = !flash;
    }

    // Flung hats & sandals ballistic tumble
    for (let i = flings.length - 1; i >= 0; i--) {
      const f = flings[i];
      f.age += dt;
      if (f.age >= f.maxAge) {
        root.remove(f.mesh);
        flings.splice(i, 1);
        continue;
      }
      f.vy -= 9.81 * dt;
      f.mesh.position.x += f.vx * dt;
      f.mesh.position.y += f.vy * dt;
      f.mesh.position.z += f.vz * dt;
      f.mesh.rotation.x += dt * 8.5;
      f.mesh.rotation.z += dt * 6.0;
      if (f.mesh.position.y <= f.groundY) {
        f.mesh.position.y = f.groundY;
        f.vy = Math.abs(f.vy) > 1.2 ? -f.vy * 0.35 : 0;
        f.vx *= 0.65;
        f.vz *= 0.65;
      }
    }

    // Soft sprite smoke/fire particle pool update
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
        particles.splice(i, 1);
      } else {
        const u = p.age / p.maxAge;
        const fadeIn = Math.min(1, u / 0.14);
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(p.s0 + (p.s1 - p.s0) * u);
        p.mat.rotation += p.spin * dt;
        p.mat.opacity = p.op * fadeIn * (1 - u);
      }
    }

    // Blast fireball + shockwave ring
    for (let i = blasts.length - 1; i >= 0; i--) {
      const b = blasts[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        root.remove(b.ball, b.ring);
        b.ballMat.dispose();
        b.ringMat.dispose();
        blasts.splice(i, 1);
      } else {
        const u = b.age / b.maxAge;
        b.ball.scale.setScalar(1.1 + 5.2 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.5));
        b.ballMat.color.lerpColors(new Color(0xffcc66), new Color(0x5c2410), u);
        b.ballMat.opacity = Math.max(0, 0.95 * (1 - u * u));
        b.ring.scale.setScalar(0.8 + 10.2 * u);
        b.ringMat.opacity = Math.max(0, 0.85 * (1 - u));
      }
    }
  }

  function dispose() {
    for (const c of chatters) { root.remove(c.spr); c.tex.dispose(); c.mat.dispose(); }
    chatters.length = 0;
    for (const f of flings) root.remove(f.mesh);
    flings.length = 0;
    for (const b of blasts) { root.remove(b.ball, b.ring); b.ballMat.dispose(); b.ringMat.dispose(); }
    blasts.length = 0;
    for (const p of particlePool) p.mat.dispose();
    umbrellasByActor.clear();
    exhaustTimers.clear();
    for (const m of umbrellaMats.values()) m.dispose();
    umbrellaMats.clear();
    hatGeo.dispose();
    sandalGeo.dispose();
    ringGeo.dispose();
    umbCanopyGeo.dispose();
    umbShaftGeo.dispose();
    umbShaftMat.dispose();
    starSprMat?.dispose();
    beaconSprMatR?.dispose();
    beaconSprMatB?.dispose();
    hatMat.dispose();
    sandalMat.dispose();
    root.removeFromParent();
  }

  return {
    spawnChatter,
    trackActor,
    setStars,
    setOfficerBeacon,
    setUmbrella,
    spawnFling,
    updateVehicleFx,
    emitExhaust,
    spawnExplosion,
    spawnHitSpark,
    update,
    dispose,
  };
}
