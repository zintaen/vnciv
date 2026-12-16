// Photo Mode tethered aerial Drone camera & procedural low-poly quadcopter.
// Adapted from OpenGeoWorld (MIT, apps/world/src/lib/drone.ts) for vnciv's x-east / y-north / z-up scene frame.
// Pure state (`createDroneState`) is Node-testable with zero DOM/WebGL imports; `createDroneMesh(THREE)` builds the quadcopter.

export const DRONE_RADIUS = 0.55;
export const DRONE_ROOF_RADIUS = 0.25;
export const DRONE_MAX_RADIUS = 180;
export const DRONE_MIN_ALT = 1.5;
export const DRONE_MAX_ALT = 120;
export const DRONE_ROOF_CLEAR = 0.8;

const H_SPEED = 18;
const H_SPRINT = 36;
const V_SPEED = 10;
const V_SPRINT = 18;
const TAU_ACCEL = 0.16;
const TAU_DECEL = 0.2;
const TAU_VERT = 0.15;
const TAU_TILT = 0.16;
const MAX_TILT = 0.36;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Create pure tethered drone physics state around an anchor position.
 * Coordinates use vnciv local metres: `x` east, `y` north, `z` world elevation (m).
 * `yaw = 0` looks north (`+y`); `pitch` is clamped to `[-1.1, 1.45]` rad (positive = looking downward).
 */
export function createDroneState({
  anchorX = 0,
  anchorY = 0,
  anchorZ = 0,
  startX,
  startY,
  startZ,
  yaw = 0,
  pitch = 0.18,
  maxRadius = DRONE_MAX_RADIUS,
  minAlt = DRONE_MIN_ALT,
  maxAlt = DRONE_MAX_ALT,
  radius = DRONE_RADIUS,
} = {}) {
  const ax = Number(anchorX) || 0;
  const ay = Number(anchorY) || 0;
  const az = Number(anchorZ) || 0;
  const maxR = Math.max(1, Number(maxRadius) || DRONE_MAX_RADIUS);
  const loAlt = Math.max(0.5, Number(minAlt) || DRONE_MIN_ALT);
  const hiAlt = Math.max(loAlt + 1, Number(maxAlt) || DRONE_MAX_ALT);
  const colR = Math.max(0.2, Number(radius) || DRONE_RADIUS);

  const state = {
    anchorX: ax,
    anchorY: ay,
    anchorZ: az,
    maxRadius: maxR,
    minAlt: loAlt,
    maxAlt: hiAlt,
    radius: colR,
    x: Number.isFinite(startX) ? startX : ax,
    y: Number.isFinite(startY) ? startY : ay,
    z: Number.isFinite(startZ) ? Math.max(az + loAlt, startZ) : az + Math.max(loAlt, 2.2),
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Number(yaw) || 0,
    pitch: clamp(Number(pitch) || 0, -1.1, 1.45),
    tiltPitch: 0,
    tiltRoll: 0,
    alt: 0,
    dist: 0,
    tethered: false,
    step(dt, input = {}, env = {}) {
      const groundAt = (tx, ty) => {
        const g = env?.ground?.(tx, ty);
        return Number.isFinite(g) ? g : az;
      };
      const roofAt = (tx, ty, r) => {
        const h = env?.top?.(tx, ty, r);
        return Number.isFinite(h) && h > 0 ? h : 0;
      };
      const blockedAt = (tx, ty, cz) => {
        if (!env?.hit?.(tx, ty, colR)) return false;
        if (!env.top) return true;
        const roof = roofAt(tx, ty, colR);
        if (roof <= 0) return false;
        return cz < groundAt(tx, ty) + roof + DRONE_ROOF_CLEAR;
      };
      const clampTether = (tx, ty) => {
        const dx = tx - ax;
        const dy = ty - ay;
        const d = Math.hypot(dx, dy);
        if (d <= maxR || d <= 1e-9) return [tx, ty, false];
        const s = maxR / d;
        return [ax + dx * s, ay + dy * s, true];
      };

      if (input.yaw != null && Number.isFinite(input.yaw)) state.yaw = input.yaw;
      if (input.pitch != null && Number.isFinite(input.pitch)) state.pitch = clamp(input.pitch, -1.1, 1.45);

      const rawDt = Number(dt);
      if (!Number.isFinite(rawDt) || rawDt <= 0) {
        const gNow = groundAt(state.x, state.y);
        state.alt = Math.max(0, state.z - gNow);
        state.dist = Math.hypot(state.x - ax, state.y - ay);
        return state;
      }

      const totalDt = Math.min(0.25, rawDt);
      const subSteps = Math.max(1, Math.ceil(totalDt / 0.05));
      const h = totalDt / subSteps;

      const fwdIn = clamp(Number(input.forward) || 0, -1, 1);
      const rightIn = clamp(Number(input.right) || 0, -1, 1);
      const upIn = clamp(Number(input.up) || 0, -1, 1);
      const hMag = Math.hypot(fwdIn, rightIn);
      const fwd = hMag > 1 ? fwdIn / hMag : fwdIn;
      const rgt = hMag > 1 ? rightIn / hMag : rightIn;

      const sprint = !!input.sprint;
      const hSpeed = sprint ? H_SPRINT : H_SPEED;
      const vSpeed = sprint ? V_SPRINT : V_SPEED;
      const sy = Math.sin(state.yaw);
      const cy = Math.cos(state.yaw);
      // vnciv ground plane: forward = (sin yaw, cos yaw), right = (cos yaw, -sin yaw)
      const tvx = (sy * fwd + cy * rgt) * hSpeed;
      const tvy = (cy * fwd - sy * rgt) * hSpeed;
      const tvz = upIn * vSpeed;

      for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
        const kh = 1 - Math.exp(-h / (hMag > 0.01 ? TAU_ACCEL : TAU_DECEL));
        const kv = 1 - Math.exp(-h / TAU_VERT);
        state.vx += (tvx - state.vx) * kh;
        state.vy += (tvy - state.vy) * kh;
        state.vz += (tvz - state.vz) * kv;

        if (hMag < 0.01 && Math.hypot(state.vx, state.vy) < 0.02) {
          state.vx = 0;
          state.vy = 0;
        }
        if (Math.abs(upIn) < 0.01 && Math.abs(state.vz) < 0.02) {
          state.vz = 0;
        }

        const candX = state.x + state.vx * h;
        const candY = state.y + state.vy * h;
        const [clampedX, clampedY, hitTether] = clampTether(candX, candY);

        // Horizontal wall sliding when below roof height
        if (!blockedAt(clampedX, clampedY, state.z)) {
          state.x = clampedX;
          state.y = clampedY;
        } else {
          const [sx] = clampTether(clampedX, state.y);
          const [, syPt] = clampTether(state.x, clampedY);
          if (!blockedAt(sx, state.y, state.z)) {
            state.x = sx;
            state.vy = 0;
          } else if (!blockedAt(state.x, syPt, state.z)) {
            state.y = syPt;
            state.vx = 0;
          } else {
            state.vx = 0;
            state.vy = 0;
          }
        }

        // Radial tether boundary: keep inside maxRadius and damp outward radial velocity
        const dx = state.x - ax;
        const dy = state.y - ay;
        const d = Math.hypot(dx, dy);
        state.tethered = hitTether || d >= maxR - 1e-4;
        if ((d > maxR || hitTether) && d > 1e-9) {
          const nx = dx / d;
          const ny = dy / d;
          if (d > maxR) {
            state.x = ax + nx * maxR;
            state.y = ay + ny * maxR;
          }
          const vOut = state.vx * nx + state.vy * ny;
          if (vOut > 0) {
            state.vx -= vOut * nx;
            state.vy -= vOut * ny;
          }
        }

        // Vertical motion + ground and roof clearance
        const nextZ = state.z + state.vz * h;
        const gHere = groundAt(state.x, state.y);
        const roofUnder = env?.top ? roofAt(state.x, state.y, Math.min(colR, DRONE_ROOF_RADIUS)) : 0;
        const floorZ = gHere + Math.max(loAlt, roofUnder > 0 ? roofUnder + DRONE_ROOF_CLEAR : 0);
        const ceilZ = Math.max(floorZ, gHere + hiAlt);

        if (nextZ <= floorZ) {
          state.z = floorZ;
          if (state.vz < 0) state.vz = 0;
        } else if (nextZ >= ceilZ) {
          state.z = ceilZ;
          if (state.vz > 0) state.vz = 0;
        } else {
          state.z = nextZ;
        }

        // Exponential attitude tilt into local forward/right velocity
        const vFwd = state.vx * sy + state.vy * cy;
        const vRight = state.vx * cy - state.vy * sy;
        const targetPitch = clamp(vFwd / 32, -1, 1) * MAX_TILT;
        const targetRoll = clamp(vRight / 32, -1, 1) * MAX_TILT;
        const kt = 1 - Math.exp(-h / TAU_TILT);
        state.tiltPitch += (targetPitch - state.tiltPitch) * kt;
        state.tiltRoll += (targetRoll - state.tiltRoll) * kt;
      }

      const gFinal = groundAt(state.x, state.y);
      state.alt = Math.max(0, state.z - gFinal);
      state.dist = Math.hypot(state.x - ax, state.y - ay);
      return state;
    },
  };

  return state;
}

/**
 * Build procedural low-poly quadcopter mesh (octagonal hull + canopy, battery + accent band,
 * 4 X-arms + motors + hubs + spinning rotors + blur discs, skids, gimbal, and blinking nav LEDs).
 * Accepts a `THREE` namespace (or subset with Group, Mesh, Material, Geometry classes).
 */
export function createDroneMesh(THREE) {
  const {
    Group,
    Mesh,
    MeshStandardMaterial,
    MeshBasicMaterial,
    CylinderGeometry,
    BoxGeometry,
    SphereGeometry,
    CircleGeometry,
    DoubleSide,
    Color,
  } = THREE;

  const geos = [];
  const mats = [];
  const trackGeo = (g) => { geos.push(g); return g; };
  const trackMat = (m) => { mats.push(m); return m; };
  const stdMat = (color, opts = {}) =>
    trackMat(new MeshStandardMaterial({
      color,
      flatShading: true,
      metalness: opts.metalness ?? 0.1,
      roughness: opts.roughness ?? 0.6,
    }));

  const root = new Group();
  root.name = "drone";
  const body = new Group();
  body.name = "drone-body";
  root.add(body);

  const shellMat = stdMat(0x2b2f36, { roughness: 0.45 });
  const canopyMat = stdMat(0xd8dce2, { roughness: 0.45 });
  const accentMat = stdMat(0xff7a1a, { roughness: 0.45 });
  const metalMat = stdMat(0x6d7480, { metalness: 0.6, roughness: 0.35 });
  const darkMat = stdMat(0x15171a, { roughness: 0.7 });
  const lensMat = stdMat(0x223355, { metalness: 0.8, roughness: 0.15 });

  // Octagonal fuselage + canopy + top battery with orange accent band
  const hull = new Mesh(trackGeo(new CylinderGeometry(0.17, 0.21, 0.1, 8)), shellMat);
  hull.name = "drone-hull";
  hull.rotation.y = Math.PI / 8;
  body.add(hull);

  const canopy = new Mesh(trackGeo(new CylinderGeometry(0.11, 0.165, 0.06, 8)), canopyMat);
  canopy.name = "drone-canopy";
  canopy.position.y = 0.08;
  canopy.rotation.y = Math.PI / 8;
  body.add(canopy);

  const battery = new Mesh(trackGeo(new BoxGeometry(0.16, 0.05, 0.24)), darkMat);
  battery.name = "drone-battery";
  battery.position.set(0, 0.135, -0.02);
  body.add(battery);

  const band = new Mesh(trackGeo(new BoxGeometry(0.165, 0.018, 0.05)), accentMat);
  band.name = "drone-band";
  band.position.set(0, 0.145, 0.05);
  body.add(band);

  // 4 X-arms, motors, hubs, spinning two-blade rotors & blur discs
  const armLen = 0.42;
  const armGeo = trackGeo(new BoxGeometry(0.04, 0.032, armLen));
  const motorGeo = trackGeo(new CylinderGeometry(0.045, 0.05, 0.06, 8));
  const hubGeo = trackGeo(new CylinderGeometry(0.018, 0.018, 0.03, 6));
  const bladeGeo = trackGeo(new BoxGeometry(0.3, 0.006, 0.035));
  const discGeo = trackGeo(new CircleGeometry(0.3, 16));

  const rotors = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const dx = Math.sin(a);
    const dz = Math.cos(a);

    const arm = new Mesh(armGeo, shellMat);
    arm.name = `drone-arm-${i}`;
    arm.position.set(dx * (armLen / 2 + 0.08), 0, dz * (armLen / 2 + 0.08));
    arm.rotation.y = a;
    body.add(arm);

    const tip = armLen + 0.08;
    const tx = dx * tip;
    const tz = dz * tip;

    const motor = new Mesh(motorGeo, metalMat);
    motor.name = `drone-motor-${i}`;
    motor.position.set(tx, 0.03, tz);
    body.add(motor);

    const hub = new Mesh(hubGeo, darkMat);
    hub.position.set(tx, 0.075, tz);
    body.add(hub);

    const blades = new Group();
    blades.name = `drone-rotor-${i}`;
    blades.position.set(tx, 0.085, tz);
    for (const s of [0, Math.PI]) {
      const blade = new Mesh(bladeGeo, i % 2 ? canopyMat : darkMat);
      blade.position.x = 0.15 * Math.cos(s);
      blade.rotation.set(0.12 * (s ? -1 : 1), s, 0);
      blades.add(blade);
    }
    body.add(blades);

    const discMat = trackMat(new MeshBasicMaterial({
      color: 0x9aa3ad,
      transparent: true,
      opacity: 0.18,
      side: DoubleSide,
      depthWrite: false,
    }));
    const disc = new Mesh(discGeo, discMat);
    disc.name = `drone-blur-${i}`;
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(tx, 0.088, tz);
    body.add(disc);

    rotors.push({ blades, disc, discMat, dir: i % 2 ? 1 : -1 });
  }

  // Landing skids
  const legGeo = trackGeo(new BoxGeometry(0.02, 0.12, 0.02));
  const skidGeo = trackGeo(new CylinderGeometry(0.012, 0.012, 0.3, 6));
  for (const s of [-1, 1]) {
    const leg1 = new Mesh(legGeo, darkMat);
    leg1.position.set(0.11 * s, -0.1, 0.07);
    const leg2 = new Mesh(legGeo, darkMat);
    leg2.position.set(0.11 * s, -0.1, -0.07);
    const skid = new Mesh(skidGeo, darkMat);
    skid.rotation.x = Math.PI / 2;
    skid.position.set(0.11 * s, -0.16, 0);
    body.add(leg1, leg2, skid);
  }

  // Front camera gimbal (+Z nose)
  const gimbal = new Group();
  gimbal.name = "drone-gimbal";
  gimbal.position.set(0, -0.06, 0.15);
  const gimbalHead = new Mesh(trackGeo(new SphereGeometry(0.05, 8, 6)), darkMat);
  const gimbalLens = new Mesh(trackGeo(new CylinderGeometry(0.022, 0.022, 0.02, 8)), lensMat);
  gimbalLens.rotation.x = Math.PI / 2;
  gimbalLens.position.set(0, 0, 0.05);
  gimbal.add(gimbalHead, gimbalLens);
  body.add(gimbal);

  // Blinking navigation LEDs (front green + white, rear red)
  const ledGeo = trackGeo(new SphereGeometry(0.018, 6, 4));
  const leds = [];
  for (const [lx, lz, color, phase] of [
    [0.32, 0.32, 0x7dff9a, 0],
    [-0.32, 0.32, 0xffffff, 0],
    [0.32, -0.32, 0xff3333, 0.5],
    [-0.32, -0.32, 0xff3333, 0.5],
  ]) {
    const mat = trackMat(new MeshBasicMaterial({ color }));
    const led = new Mesh(ledGeo, mat);
    led.name = "drone-led";
    led.position.set(lx, -0.01, lz);
    body.add(led);
    leds.push({ mat, base: new Color(color), phase });
  }

  body.scale.setScalar(1.15);

  let time = 0;
  let visYaw = 0;
  let hasYaw = false;
  let disposed = false;

  return {
    object: root,
    rotors,
    leds,
    update(dt, state) {
      if (disposed || !state) return;
      const stepDt = Math.max(0, Number(dt) || 0);
      time += stepDt;

      const bob = Math.sin(time * 2.4) * 0.025;
      root.position.set(state.x || 0, (state.z || 0) + bob, -(state.y || 0));

      const targetYaw = Number(state.yaw) || 0;
      if (!hasYaw || stepDt <= 0) {
        visYaw = targetYaw;
        hasYaw = true;
      } else {
        visYaw += wrapA(targetYaw - visYaw) * Math.min(1, stepDt * 12);
      }
      root.rotation.y = Math.PI - visYaw;
      body.rotation.set(state.tiltPitch || 0, 0, state.tiltRoll || 0);
      gimbal.rotation.x = clamp((state.pitch || 0) * 0.65, -0.6, 0.9);

      const speed = Math.hypot(state.vx || 0, state.vy || 0, state.vz || 0);
      const spin = 54 + Math.min(60, speed * 1.6);
      const discAlpha = 0.16 + Math.min(0.14, speed * 0.004);
      for (const r of rotors) {
        r.blades.rotation.y += r.dir * spin * stepDt;
        r.discMat.opacity = discAlpha;
      }

      for (const l of leds) {
        const pulse = (time + l.phase) % 1 < 0.18 ? 1 : 0.25;
        l.mat.color.copy(l.base).multiplyScalar(pulse);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent?.();
      for (const g of geos) g.dispose?.();
      for (const m of mats) m.dispose?.();
      geos.length = 0;
      mats.length = 0;
    },
  };
}
