// Role-play mode (G1.5): the experimental WebGPU path, only with ?gpu=webgpu. three.js WebGPURenderer (it falls back to
// its own WebGL 2 backend where the browser has no WebGPU). The WebGL path's shader patches (onBeforeCompile) and GLSL
// materials do not run there, so nodeify() rebuilds them as node materials (TSL) from the hints world.js / assets.js /
// chars.js / lmdraw.js / ground.js / rain.js / mask.js leave in material.userData.gm.
import { WebGPURenderer, PMREMGenerator, RenderPipeline, PostProcessing, RenderTarget, MeshLambertNodeMaterial, MeshStandardNodeMaterial, MeshBasicNodeMaterial, LineBasicNodeMaterial, PointsNodeMaterial } from "../../vendor/three/three.webgpu.js";
import {
  AdditiveBlending, BufferAttribute, Color, DataArrayTexture, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute, NearestFilter, RGBAFormat, UnsignedByteType,
} from "../../vendor/three/three.module.js";
import {
  Fn, If, OnObjectUpdate, abs, add, attribute, atan, batchIndirectIndex, bitAnd, bool, buffer, cameraPosition,
  cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, dFdx, dFdy, distance, dot, exp, faceDirection, float,
  floor, fract, instanceColor, instanceIndex, instancedBufferAttribute, instancedDynamicBufferAttribute, int, interleavedGradientNoise, inversesqrt, ivec2, length,
  mat3, mat4, max, min, mix, mod, modelWorldMatrix, normalLocal, normalViewGeometry, normalWorldGeometry, normalize,
  not, or, pass, positionGeometry, positionLocal, positionWorld, pow, referenceAttribute, reflect, renderOutput, screenCoordinate, screenUV, select, shiftRight, sin,
  smoothstep, sqrt, step, storage, texture, uniform, uniformArray, uv, varyingProperty, vec2, vec3, vec4, vertexColor,
} from "../../vendor/three/three.tsl.js";
import { KITC_M } from "./geom.js";
import { SEE_R, SEE_TREE, SHORE } from "./world/materials.js";

export { WebGPURenderer, PMREMGenerator, RenderPipeline, PostProcessing, RenderTarget };

const SOFT_WEBGPU_RE = /swiftshader|llvmpipe|softpipe|microsoft basic|warp/i;
/** Detect whether a genuine hardware WebGPU adapter is available (`?gpu=auto` rejects fallback/software adapters). */
export async function detectWebGpu() {
  const gpuApi = globalThis.navigator?.gpu;
  if (!gpuApi || typeof gpuApi.requestAdapter !== "function") return { ok: false, reason: "no-webgpu" };
  try {
    const adapter = await gpuApi.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return { ok: false, reason: "no-adapter" };
    if (adapter.isFallbackAdapter) return { ok: false, reason: "fallback-adapter" };
    const info = adapter.info || (typeof adapter.requestAdapterInfo === "function" ? await adapter.requestAdapterInfo().catch(() => ({})) : {}) || {};
    const sig = `${info.vendor || ""} ${info.architecture || ""} ${info.device || ""} ${info.description || ""}`;
    if (SOFT_WEBGPU_RE.test(sig)) return { ok: false, reason: "software-adapter", info };
    return { ok: true, reason: "hardware", info };
  } catch (e) {
    return { ok: false, reason: e?.message || "probe-error" };
  }
}

/** TSL post-processing chain for WebGPURenderer implementing the exact `postChain` API. */
export function createGpuPostChain(renderer, scene, camera) {
  let drsScale = 1, lastW = 0, lastH = 0, vig = 0.28, nf = 0, df = 0, pipeline = null, scenePass = null, broken = false;
  const uBalance = uniform(new Color(1.03, 1.0, 0.96));
  const uSat = uniform(1.12);
  const uVig = uniform(vig);
  const ensurePipeline = (sc, cam) => {
    if (pipeline || broken) return pipeline;
    try {
      pipeline = new RenderPipeline(renderer);
      pipeline.outputColorTransform = false;
      scenePass = pass(sc, cam);
      const src = scenePass.getTextureNode("output");
      const outCol = Fn(() => {
        const rgb = src.rgb.mul(uBalance);
        const luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
        const satRgb = mix(vec3(luma), rgb, uSat);
        const rad = length(screenUV.sub(0.5));
        const vMask = float(1).sub(smoothstep(0.32, 0.95, rad).mul(uVig));
        return vec4(max(satRgb.mul(vMask), vec3(0)), 1.0);
      })();
      pipeline.outputNode = renderOutput(outCol);
    } catch {
      broken = true;
      pipeline = null;
    }
    return pipeline;
  };
  return {
    setFx({ vignette } = {}) {
      if (vignette != null) { vig = vignette; uVig.value = vignette; }
    },
    setSun(dir, upVal = 1, duskVal = null) {
      if (duskVal != null) df = duskVal;
      void dir; void upVal;
    },
    setNight(f, dusk = 0) {
      nf = f; df = dusk;
      uBalance.value.setRGB(1.03 - f * 0.03 + dusk * 0.1, 1 - f * 0.05 + dusk * 0.02, 0.96 + f * 0.06 - dusk * 0.12);
      uSat.value = 1.12 - f * 0.14 + dusk * 0.10;
    },
    setSize(w, h) {
      if (w > 0 && h > 0) { lastW = w; lastH = h; }
      scenePass?.setResolutionScale?.(drsScale);
    },
    setDrs(s) {
      const next = Math.max(0.5, Math.min(1, +s || 1));
      if (Math.abs(next - drsScale) < 0.004) return false;
      drsScale = next;
      scenePass?.setResolutionScale?.(drsScale);
      if (lastW > 0 && lastH > 0) this.setSize(lastW, lastH);
      return true;
    },
    getDrs() { return drsScale; },
    render(sc, cam, focus, labels = true) {
      cam.layers.set(0);
      if (labels) cam.layers.enable(1); // (in the scene's own pass: a second render() to the canvas goes through the renderer's own frame buffer, which wiped the picture: black but for the labels)
      const p = ensurePipeline(sc, cam);
      if (p && !broken) {
        if (scenePass) { scenePass.scene = sc; scenePass.camera = cam; }
        try { p.render(); } catch { broken = true; renderer.render(sc, cam); }
      } else {
        renderer.render(sc, cam);
      }
      cam.layers.enableAll();
      void focus;
    },
    dispose() {
      pipeline?.dispose?.();
      pipeline = null;
      scenePass = null;
    },
  };
}

const live = (get) => uniform(get()).onRenderUpdate(get);
const mkTex = () => { const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat, UnsignedByteType); t.needsUpdate = true; return t; };
const mkFloatTex = () => { const t = new DataTexture(new Float32Array(16), 4, 1, RGBAFormat, FloatType); t.magFilter = t.minFilter = NearestFilter; t.needsUpdate = true; return t; };
const mkArrTex = () => { const t = new DataArrayTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
const slotFallbacks = new Map();
const slotTex = (slot, kind = "2d") => {
  if (!slotFallbacks.has(slot)) slotFallbacks.set(slot, kind === "arr" ? mkArrTex() : kind === "float" ? mkFloatTex() : mkTex());
  return slotFallbacks.get(slot);
};

const texSample = (getTex, uvNode, slot = "map") => {
  const fb = slotTex(slot, "2d");
  const tn = texture(getTex() || fb, uvNode);
  OnObjectUpdate(() => { tn.value = getTex() || fb; });
  return tn;
};
function ensureArrayBytes(t) {
  const d = t?.image?.data;
  if (!t?.isDataArrayTexture || !d || ArrayBuffer.isView(d)) return t;
  const w = t.image.width || 1, h = t.image.height || 1, depth = t.image.depth || 1;
  if (typeof OffscreenCanvas !== "undefined") {
    const cv = new OffscreenCanvas(w, h * depth), cx = cv.getContext("2d");
    cx.drawImage(d, 0, 0);
    const bytes = new Uint8Array(cx.getImageData(0, 0, w, h * depth).data.buffer);
    d.close?.();
    t.image = { data: bytes, width: w, height: h, depth };
    t.needsUpdate = true;
  }
  return t;
}
const texHandle = (getTex, slot = "float", kind = "float") => {
  const fb = slotTex(slot, kind);
  const tn = texture(ensureArrayBytes(getTex()) || fb);
  OnObjectUpdate(({ object }) => { tn.value = ensureArrayBytes(getTex(object)) || fb; });
  return tn;
};

// --- shared TSL noise, weathering, dither & tangent-frame helpers --------------------------------------------------
const gmH = Fn(([p]) => {
  const q = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
  q.addAssign(dot(q, vec3(q.y, q.z, q.x).add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
});
const gmN = Fn(([p]) => {
  const i = floor(p), f = fract(p), u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(
    mix(gmH(i), gmH(i.add(vec2(1, 0))), u.x),
    mix(gmH(i.add(vec2(0, 1))), gmH(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});
const grime = Fn(([c, w]) => {
  const u = w.x.add(w.z);
  const blot = gmN(w.xz.mul(0.11).add(w.y.mul(0.07))).mul(0.6).add(gmN(vec2(u.mul(0.9), w.y.mul(0.45))).mul(0.4));
  const streak = smoothstep(0.62, 0.95, gmN(vec2(u.mul(4.3), w.y.mul(0.12)))).mul(smoothstep(0.35, 0.8, gmN(vec2(u.mul(0.7), w.y.mul(0.6).add(3.1)))));
  const luma = dot(c, vec3(0.3, 0.59, 0.11));
  const k = smoothstep(0.08, 0.45, luma);
  const dirt = vec3(luma).mul(vec3(0.92, 0.88, 0.8));
  return mix(c, dirt, k.mul(float(0.14).add(blot.mul(0.26)))).mul(float(1).sub(k.mul(blot.mul(0.16).add(streak.mul(0.22)))));
});
const bayer4 = () => {
  const p = mod(floor(screenCoordinate.xy), 4);
  return mod(p.x.add(p.y.mul(2)), 4).mul(4).add(mod(p.y, 2).mul(2)).add(mod(p.x, 2)).add(0.5).div(16);
};
const lmH = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
const lmN2 = Fn(([p]) => {
  const i = floor(p), f = fract(p), u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(mix(lmH(i), lmH(i.add(vec2(1, 0))), u.x), mix(lmH(i.add(vec2(0, 1))), lmH(i.add(vec2(1, 1))), u.x), u.y);
});
const lmFbm = (p) => lmN2(p).mul(0.55).add(lmN2(p.mul(2.07).add(3.1)).mul(0.3)).add(lmN2(p.mul(4.3).add(7.7)).mul(0.15));

const groundWet = (vLu, p, y, nw, uMirror, uGeo) => {
  const slope = float(1).sub(clamp(nw.y, 0, 1));
  const blk = floor(p.div(190.0)), a = lmH(blk).mul(1.57);
  const ca = cos(a), sa = sin(a);
  const q = vec2(ca.mul(p.x).sub(sa.mul(p.y)), sa.mul(p.x).add(ca.mul(p.y)));
  const sz = vec2(float(24).add(lmH(blk.add(3)).mul(10)), float(15).add(lmH(blk.add(7)).mul(6)));
  const cell = floor(q.div(sz)), h0 = lmH(cell.add(blk.mul(17)));
  const e = abs(fract(p.div(190)).sub(0.5)).mul(190);
  const canal0 = smoothstep(93.0, 94.2, max(e.x, e.y));
  const band = y.div(1.6), seg = lmH(vec2(floor(band), floor(dot(p, vec2(0.7, 0.7)).div(30))));
  const terr = smoothstep(0.015, 0.05, slope).mul(float(1).sub(uGeo));
  const h = mix(h0, seg, terr), canal = canal0.mul(float(1).sub(terr));
  const flood = uMirror.mul(step(0.35, h));
  return clamp(vLu.w.add(vLu.x.mul(max(flood, canal))), 0, 1);
};

const atlasSample = (texHandleNode, p, k, gradBias = 1) => {
  const sc = vec2(0.25, 0.2);
  const cell = vec2(mod(k, 4.0), floor(k.div(4.0)));
  const tileUv = cell.add(clamp(fract(p), 0.002, 0.998)).mul(sc);
  return texHandleNode.sample(tileUv).grad(dFdx(p).mul(sc).mul(gradBias), dFdy(p).mul(sc).mul(gradBias)).rgb;
};

const fixedGeos = new WeakMap();
/** Promote 8/16-bit itemSize=1 BufferAttributes (e.g. tint, surf) to Float32Array and interleave static per-vertex
 *  attributes when distinct buffer bindings exceed WebGPU's 8-buffer limit (excluding BatchedMesh dynamic targets). */
export function fixGeo(g, o = null) {
  if (!g?.attributes) return g;
  const attrs = g.attributes;
  const keys = Object.keys(attrs);
  const tint = attrs.tint, surf = attrs.surf;
  const needsPromote = (tint && !(tint.array instanceof Float32Array || tint.array instanceof Uint32Array || tint.array instanceof Int32Array))
    || (surf && !(surf.array instanceof Float32Array || surf.array instanceof Uint32Array || surf.array instanceof Int32Array));
  const prevKey = fixedGeos.get(g);
  const sig = keys.length + (o?.isInstancedMesh ? (o.instanceColor ? 2000 : 1000) : 0);
  if (prevKey === sig && !needsPromote) return g;
  for (const name of keys) {
    const a = attrs[name];
    if (!a || a.itemSize !== 1) continue;
    if (a.isInterleavedBufferAttribute) {
      const src = a.data?.array;
      if (!src || src instanceof Float32Array || src instanceof Uint32Array || src instanceof Int32Array) continue;
      const f = new Float32Array(a.count);
      for (let i = 0; i < a.count; i++) f[i] = a.getX(i);
      const next = a.isInstancedInterleavedBuffer ? new InstancedBufferAttribute(f, 1, false, 1) : new BufferAttribute(f, 1, false);
      next.name = a.name;
      g.setAttribute(name, next);
      continue;
    }
    const src = a.array;
    if (!src || src instanceof Float32Array || src instanceof Uint32Array || src instanceof Int32Array) continue;
    const f = new Float32Array(src.length);
    const scale = !a.normalized ? 1
      : src instanceof Uint8Array ? 1 / 255
      : src instanceof Int8Array ? 1 / 127
      : src instanceof Uint16Array ? 1 / 65535
      : src instanceof Int16Array ? 1 / 32767
      : 1;
    if (scale === 1) f.set(src);
    else for (let i = 0; i < src.length; i++) f[i] = src[i] * scale;
    const next = a.isInstancedBufferAttribute
      ? new InstancedBufferAttribute(f, 1, false, a.meshPerAttribute)
      : new BufferAttribute(f, 1, false);
    next.name = a.name;
    g.setAttribute(name, next);
  }
  const bufs = new Set();
  for (const name of Object.keys(attrs)) {
    const a = attrs[name];
    if (a) bufs.add(a.isInterleavedBufferAttribute ? a.data : a);
  }
  const extraBufs = o?.isInstancedMesh ? (o.instanceColor ? 2 : 1) : 0;
  if (bufs.size + extraBufs > 7 && !o?.isBatchedMesh) {
    const packable = [];
    const hasMorphPos = !!g.morphAttributes?.position?.length;
    let stride = 0, count = 0;
    for (const name of Object.keys(attrs)) {
      const a = attrs[name];
      if (!a || a.isInstancedBufferAttribute || a.isInterleavedBufferAttribute || a.usage === DynamicDrawUsage) continue;
      if (name === "skinIndex" || name === "skinWeight") continue;
      if (name === "position" && hasMorphPos) continue;
      if (a.array instanceof Uint32Array || a.array instanceof Int32Array || (a.array instanceof Uint16Array && !a.normalized)) continue;
      if (!count) count = a.count;
      else if (a.count !== count) continue;
      packable.push([name, a, stride]);
      stride += a.itemSize;
    }
    if (packable.length > 1 && count > 0) {
      const buf = new Float32Array(count * stride);
      for (const [, a, off] of packable) {
        const sz = a.itemSize;
        for (let i = 0; i < count; i++) {
          const base = i * stride + off;
          for (let c = 0; c < sz; c++) buf[base + c] = a.getComponent(i, c);
        }
      }
      const ib = new InterleavedBuffer(buf, stride);
      for (const [name, a, off] of packable) {
        const ia = new InterleavedBufferAttribute(ib, a.itemSize, off, false);
        ia.name = a.name;
        g.setAttribute(name, ia);
      }
    }
  }
  fixedGeos.set(g, sig);
  return g;
}

const instMatNodes = new WeakMap();
const instMatrixAt = (builder) => {
  if (instMatNodes.has(builder)) return instMatNodes.get(builder);
  const obj = builder.object, im = obj?.instanceMatrix;
  let node;
  if (!im) {
    node = mat4(1);
  } else if (im.isStorageInstancedBufferAttribute) {
    node = storage(im, "mat4", Math.max(im.count, 1)).element(instanceIndex);
  } else {
    const instanceBuffers = 1 + (obj.instanceColor !== null ? 1 : 0);
    if (builder.renderer?.isRenderer === true && Object.keys(obj.geometry.attributes).length + instanceBuffers <= 8) {
      node = referenceAttribute("instanceMatrix", "mat4");
    } else {
      builder.objectSpecific = true;
      const maxBytes = builder.renderer?.backend?.capabilities?.getUniformBufferLimit?.() ?? 65536;
      const cnt = Math.max(im.count, 1);
      if (builder.renderer?.backend?.isWebGPUBackend && cnt * 64 <= maxBytes) {
        node = buffer(im.array, "mat4", cnt).element(instanceIndex);
      } else {
        const iib = new InstancedInterleavedBuffer(im.array, 16, im.meshPerAttribute || 1);
        iib.usage = im.usage;
        OnObjectUpdate(({ object }) => {
          const m = object?.instanceMatrix;
          if (m) {
            iib.array = m.array;
            iib.version = m.version;
          }
        });
        const bufferFn = im.usage === DynamicDrawUsage ? instancedDynamicBufferAttribute : instancedBufferAttribute;
        node = mat4(...[0, 4, 8, 12].map((off) => bufferFn(new InterleavedBufferAttribute(iib, 4, off))));
      }
    }
  }
  instMatNodes.set(builder, node);
  return node;
};

const done = new WeakMap(), solo = new WeakMap();
/** The node version of a hinted material (cached), e.g. for meshes made after nodeify() (world.js kit modules); `o` =
 * the mesh, when known: a kit material on a plain Mesh (a landmark) gets a version without the instance paints. */
export function nodeOf(m, o = null) {
  if (!m || m.isNodeMaterial) return m;
  if (!m.userData?.gm) {
    if (m.customProgramCacheKey?.() === "sign3d") {
      if (!done.has(m)) done.set(m, clutterSignMat(m));
      return done.get(m);
    }
    if (m.isPointsMaterial) {
      if (!done.has(m)) {
        const N = new PointsNodeMaterial();
        N.copy(m);
        N.map = null;
        N.colorNode = m.map ? texSample(() => m.map, vec2(0.5), "pointMap").rgb.mul(uniform(m.color)) : uniform(m.color);
        N.opacityNode = m.map ? texSample(() => m.map, vec2(0.5), "pointMap").a.mul(live(() => m.opacity)) : live(() => m.opacity);
        done.set(m, N);
      }
      return done.get(m);
    }
    if (!m.isShaderMaterial) return m;
    if (!done.has(m)) done.set(m, rawShaderNode(m));
    return done.get(m);
  }
  const one = !!(o && !o.isInstancedMesh && !o.isBatchedMesh && m.userData.gm.kit), map = one ? solo : done;
  if (!map.has(m)) map.set(m, build(m, one));
  return map.get(m);
}
function rawShaderNode(m) {
  const N = new MeshBasicNodeMaterial({
    transparent: !!m.transparent,
    depthWrite: m.depthWrite !== false,
    depthTest: m.depthTest !== false,
    side: m.side ?? 0,
    blending: m.blending,
    fog: !!m.fog,
  });
  if (m.fragmentShader?.includes("0.78, 0.42")) {
    N.colorNode = Fn((_, builder) => {
      const u = builder.hasGeometryAttribute("uv") ? uv() : vec2(0.5);
      const r = length(u.mul(2.0).sub(1.0));
      return vec4(vec3(1.0, 0.78, 0.42).mul(0.55).mul(pow(max(0.0, float(1.0).sub(r)), 2.2)), 1.0);
    })();
  }
  return N;
}
/** Replace every hinted material of `scene` by its node version (once; again after textures arrive). */
export function nodeify(scene) {
  scene.traverse((o) => {
    if (o.geometry) fixGeo(o.geometry, o);
    if (o.material) o.material = Array.isArray(o.material) ? o.material.map((m) => nodeOf(m, o)) : nodeOf(o.material, o);
  });
}

/** The player's own colours on a figure's baked texture (chars.js repaintable). */
function repaintNode(m, lift) {
  const N = new MeshStandardNodeMaterial(), ud = m.userData;
  m.userData = {};
  try { N.copy(m); } finally { m.userData = ud; }
  N.colorNode = Fn((_, builder) => {
    const c = (m.map ? texSample(() => m.map, uv(), "repaintMap").rgb : vec3(1)).mul(uniform(m.color));
    if (!builder.hasGeometryAttribute("repaint")) return c;
    const p = varyingProperty("vec4", "vGmRepaint");
    return select(p.w.greaterThan(2.5), c.mul(p.rgb), select(p.w.greaterThan(1.5), p.rgb.mul(dot(c, vec3(0.2126, 0.7152, 0.0722)).add(lift)), c));
  })();
  N.positionNode = Fn((_, builder) => {
    if (builder.hasGeometryAttribute("repaint")) varyingProperty("vec4", "vGmRepaint").assign(attribute("repaint", "vec4"));
    return positionLocal;
  })();
  return N;
}

/** materials.js seeGone: how far a tall prop with its foot at o has faded between the camera and the player. */
const seeGone = Fn(([o, eye, focus, r]) => {
  const ab = focus.xz.sub(eye.xz), p = o.xz.sub(eye.xz), L = max(length(ab), 0.001), d = ab.div(L), tp = dot(p, d), t = clamp(tp, 0, L);
  const y = mix(eye.y, focus.y, t.div(L)).sub(o.y);
  return float(1).sub(smoothstep(r.x.add(r.y.mul(t)), r.z.add(r.w.mul(t)), length(p.sub(d.mul(t))))).mul(float(1).sub(smoothstep(L.sub(0.9), L.sub(0.3), tp)))
    .mul(smoothstep(-4.0, -2.5, y)).mul(float(1).sub(smoothstep(7.0, 10.0, y))).mul(smoothstep(1.0, 2.0, L));
});

function build(m, one = false) {
  const g = m.userData.gm;
  if (g.repaint) return repaintNode(m, g.repaint);
  if (g.kind === "sky") return sky(m.uniforms);
  if (g.kind === "water") return water(m.uniforms);
  if (g.kind === "vfx_smoke") return vfxSmoke(g);
  if (g.kind === "vfx_flag") return vfxFlag(g);
  if (g.kind === "vfx_lantern") return vfxLantern(g);
  if (g.kind === "vfx_lamp_cone") return vfxLampCone(g);
  if (g.kind === "vfx_veh_cone") return vfxVehCone(g);
  if (g.kind === "clutter_sign" || g.clutterSign || g.sign) return clutterSignMat(m);
  if (g.rain) return rainMat(m.uniforms);
  if (g.charImpostor) return charImpostorMat(m.uniforms);

  const isStd = !!(m.isMeshStandardMaterial || g.facadePbr || g.surface || g.rm || g.ground || (g.folPbr && !g.imp) || m.map?.userData?.facadePbr || m.map?.userData?.facadePbrInit);
  const N = isStd ? new MeshStandardNodeMaterial() : m.isMeshBasicMaterial ? new MeshBasicNodeMaterial() : new MeshLambertNodeMaterial();
  const prevUd = m.userData;
  m.userData = {};
  try { N.copy(m); } finally { m.userData = prevUd; }
  N.userData = {};
  N.map = null;
  N.emissiveMap = null;
  if (isStd && !m.isMeshStandardMaterial) {
    const p = prevUd?.pbr || {};
    N.roughness = p.roughness ?? 0.88;
    N.metalness = p.metalness ?? 0;
    N.envMapIntensity = p.env ?? 0.75;
  }

  if (g.facadePbr?.init) g.facadePbr.init();
  else if (!g.facadePbr && m.map?.userData?.facadePbrInit) m.map.userData.facadePbrInit();
  const facPbrHint = g.facadePbr
    ? { get pbr() { return g.facadePbr.pbr ?? m.map?.userData?.facadePbr ?? null; }, get nrm() { return g.facadePbr.normal ?? g.facadePbr.nrm ?? m.map?.userData?.facadeNormal ?? null; } }
    : (m.map?.userData?.facadePbr
      ? { get pbr() { return m.map.userData.facadePbr; }, get nrm() { return m.map.userData.facadeNormal; } }
      : null);
  const useFacPbr = !!(isStd && facPbrHint && m.map);
  const useLod = !!(g.lod || g.kit || g.lm);
  const packRm = !!(isStd && g.rm && !g.leafy && !g.wind && !m.roughnessMap && !m.metalnessMap);

  // Packed & lazily allocated varyings to keep fragment input counts safely <= 12 (WebGPU limit 16 incl. front_facing)
  const vAux = (useLod || g.lm || g.wind || g.leafy || packRm) ? varyingProperty("vec4", "vGmLodrm") : null; // x:lodT, y:leaf|rm.x, z:plant|rm.y, w:rust
  const vFolP = (g.folPbr && g.wind && !g.imp) ? varyingProperty("vec3", "vGmFolP") : null;
  const folTex = vFolP ? {
    folNrm: texHandle(() => g.folPbr.uFolNrm.value, "folNrm", "2d"),
    folOrm: texHandle(() => g.folPbr.uFolOrm.value, "folOrm", "2d"),
    barkAlb: texHandle(() => g.folPbr.uBarkAlb.value, "barkAlb", "arr"),
    barkNrm: texHandle(() => g.folPbr.uBarkNrm.value, "barkNrm", "arr"),
    barkOrm: texHandle(() => g.folPbr.uBarkOrm.value, "barkOrm", "arr"),
  } : null;
  const vPaint = (g.tinted || (g.kit && !one) || g.people) ? varyingProperty("vec4", "vGmPaint") : null;
  const vLm0 = (g.lm || g.surface?.kind === "lm") ? varyingProperty("vec4", "vGmLm0") : null; // xyz:F, w:W
  const vLm1 = (g.lm || g.surface?.kind === "lm") ? varyingProperty("vec4", "vGmLm1") : null; // x:Top, y:Fade, z:pos0.y
  const vMaskDrop = g.masked?.how === "inst" ? varyingProperty("float", "vGmMaskDrop") : null;
  const vChar = (g.people || g.char) ? varyingProperty("vec2", "vGmChar") : null; // x:mat, y:fab
  const vLu = g.ground ? varyingProperty("vec4", "vGmLu") : null;
  const vW0 = g.ground ? varyingProperty("vec4", "vGmW0") : null;
  const vW1 = g.ground ? varyingProperty("vec4", "vGmW1") : null;
  const vLamp = g.lamp ? varyingProperty("vec2", "vGmLamp") : null; // x:lamp, y:side
  const vGone = g.see ? varyingProperty("float", "vGmGone") : null; // (a tall prop between the camera and the player: materials.js seePatch)

  const origSetup = N.setupPosition.bind(N);
  N.setupPosition = function (builder) {
    const { object } = builder;
    const pos0 = positionLocal.xyz.toConst();
    if (builder.hasGeometryAttribute("normal")) normalLocal.assign(normalLocal);

    // 1. Character GPU pose-texture skinning (POSE_W = 256)
    if (g.people?.poseUni && builder.hasGeometryAttribute("skinIndex") && builder.hasGeometryAttribute("skinWeight")) {
      const poseTex = texHandle(() => g.people.poseUni.value, "tPose", "float");
      const aPose = g.people.packed ? attribute("aPaintPose", "vec4").w : attribute("aPose", "float");
      const si = attribute("skinIndex", "uvec4");
      const sw = attribute("skinWeight", "vec4");
      const boneAt = (bi, row) => {
        const x = int(bi).mul(4).toConst(), y = int(row.add(0.5)).toConst();
        return mat4(
          poseTex.load(ivec2(x, y)),
          poseTex.load(ivec2(x.add(1), y)),
          poseTex.load(ivec2(x.add(2), y)),
          poseTex.load(ivec2(x.add(3), y)),
        );
      };
      If(aPose.greaterThanEqual(0), () => {
        const sm = add(
          sw.x.mul(boneAt(si.x, aPose)),
          sw.y.mul(boneAt(si.y, aPose)),
          sw.z.mul(boneAt(si.z, aPose)),
          sw.w.mul(boneAt(si.w, aPose)),
        ).toConst();
        positionLocal.assign(sm.mul(vec4(positionLocal, 1)).xyz);
        if (builder.hasGeometryAttribute("normal")) normalLocal.assign(mat3(sm).mul(normalLocal));
      });
    }

    // 2. Foliage wind sway & flutter
    let leafWind = float(0), plantN = float(0), leafN = float(0), rustN = float(0);
    if (g.wind?.uWindTime && g.wind?.uWindStrength && builder.hasGeometryAttribute("wind")) {
      const windA = attribute("wind", "vec2");
      const wt = live(() => g.wind.uWindTime.value);
      const ws = live(() => g.wind.uWindStrength.value);
      let wm = modelWorldMatrix;
      if (object?.isBatchedMesh && object._matricesTexture) {
        const mTex = texHandle((o) => o?._matricesTexture, "matrices", "float");
        const w4 = int(Math.max(1, (object._matricesTexture.image?.width || 4) / 4));
        const id = int(batchIndirectIndex);
        const mx = mod(id, w4).mul(4), my = id.div(w4);
        wm = modelWorldMatrix.mul(mat4(mTex.load(ivec2(mx, my)), mTex.load(ivec2(mx.add(1), my)), mTex.load(ivec2(mx.add(2), my)), mTex.load(ivec2(mx.add(3), my))));
      } else if (object?.isInstancedMesh && object.instanceMatrix) {
        wm = modelWorldMatrix.mul(instMatrixAt(builder));
      }
      const ph = dot(wm[3].xz, vec2(0.37, 0.23));
      const wd = normalize(vec4(live(() => g.wind.uWindDir?.value.x ?? 0.8), 0.0, live(() => g.wind.uWindDir?.value.y ?? 0.6), 0.0).mul(wm).xyz.add(1e-5));
      const sway = float(0.55).add(sin(wt.mul(0.9).add(ph)).mul(0.35)).add(sin(wt.mul(2.1).add(ph.mul(1.7))).mul(0.15));
      positionLocal.addAssign(wd.mul(windA.x).mul(0.6).mul(ws).mul(sway));
      const flut = sin(wt.mul(5.3).add(ph.mul(3.0)).add(dot(pos0, vec3(2.1, 1.3, 1.7))));
      positionLocal.addAssign(vec3(0.4, 1.0, 0.3).mul(windA.y).mul(0.07).mul(ws).mul(flut));
      leafWind = step(0.01, windA.y);
      plantN = float(1);
    }
    if (vFolP) vFolP.assign(pos0);

    // 3. Leaf & red-bang rust detection before vertexColor tinting
    if (g.leafy) {
      const rawC = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
      const isGreen = step(rawC.r.mul(1.1), rawC.g).mul(step(rawC.b.mul(1.1), rawC.g));
      leafN = max(isGreen, leafWind);
      if (object?.isInstancedMesh && object.instanceColor) {
        rustN = step(instanceColor.g.mul(1.3), instanceColor.r).mul(step(0.5, leafN));
      }
    } else if (g.wind) {
      leafN = leafWind;
    }

    // 4. Characters packed/unpacked material & fabric tags
    if (vChar) {
      if (g.people?.packed && builder.hasGeometryAttribute("aTag")) {
        const tag = attribute("aTag", "vec3");
        vChar.assign(vec2(tag.y, tag.z));
      } else {
        vChar.assign(vec2(
          builder.hasGeometryAttribute("mat") ? attribute("mat", "float") : float(4),
          builder.hasGeometryAttribute("_fab") ? attribute("_fab", "float") : float(0),
        ));
      }
    }

    // 4b. Pre-select per-instance paints in vertex shader so fragment only reads 1 vec4 varying instead of tint/paintA/paintB/paintC
    if (vPaint) {
      if (g.tinted) {
        const vc = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
        if (!builder.hasGeometryAttribute("tint")) {
          vPaint.assign(vec4(vc, 0));
        } else {
          const t = attribute("tint", "float");
          const pa = builder.hasGeometryAttribute("paintA") ? attribute("paintA", "vec3") : vec3(1);
          const pb = builder.hasGeometryAttribute("paintB") ? attribute("paintB", "vec3") : vec3(1);
          vPaint.assign(vec4(select(t.lessThan(0.5).or(t.greaterThan(2.5)), vc, select(t.lessThan(1.5), pa, pb)), t));
        }
      } else if (g.kit && !one) {
        if (!builder.hasGeometryAttribute("tint")) {
          vPaint.assign(vec4(1));
        } else {
          const t = attribute("tint", "float");
          if (object?.isBatchedMesh) {
            const bTex = texHandle((o) => o?.userData?.uBatchData ?? o?.userData?.batchData ?? m.userData?.uBatchData ?? g.batch?.uBatchData?.value, "uBatchData", "float");
            const bIdx = int(batchIndirectIndex);
            const bUv = ivec2(bitAnd(bIdx, 1023).mul(4), shiftRight(bIdx, 10));
            const bPA = bTex.load(bUv).rgb, bPB = bTex.load(bUv.add(ivec2(1, 0))).rgb;
            vPaint.assign(vec4(select(t.lessThan(0.5), vec3(1), select(t.lessThan(1.5), bPA, bPB)), 1));
          } else if (object?.isInstancedMesh && builder.hasGeometryAttribute("paintA") && builder.hasGeometryAttribute("paintB")) {
            vPaint.assign(vec4(select(t.lessThan(0.5), vec3(1), select(t.lessThan(1.5), attribute("paintA", "vec3"), attribute("paintB", "vec3"))), 1));
          } else {
            vPaint.assign(vec4(1));
          }
        }
      } else if (g.people) {
        const hasPacked = g.people.packed && builder.hasGeometryAttribute("aTag") && builder.hasGeometryAttribute("aPaintPose");
        const hasTint = !g.people.packed && builder.hasGeometryAttribute("tint");
        if (!hasPacked && !hasTint) {
          vPaint.assign(vec4(1));
        } else {
          const t = hasPacked ? attribute("aTag", "vec3").x : attribute("tint", "float");
          const pa = hasPacked ? attribute("aPaintPose", "vec4").xyz : (builder.hasGeometryAttribute("paintA") ? attribute("paintA", "vec3") : vec3(1));
          const pb = builder.hasGeometryAttribute("paintB") ? attribute("paintB", "vec3") : vec3(1);
          const pc = builder.hasGeometryAttribute("paintC") ? attribute("paintC", "vec3") : vec3(1);
          vPaint.assign(vec4(select(t.lessThan(0.5), vec3(1), select(t.lessThan(1.5), pa, select(t.lessThan(2.5), pb, pc))), 1));
        }
      }
    }

    // 5. Country ground attributes
    if (vLu) {
      vLu.assign(builder.hasGeometryAttribute("lu") ? attribute("lu", "vec4") : vec4(0));
      vW0.assign(builder.hasGeometryAttribute("gw0") ? attribute("gw0", "vec4") : vec4(0));
      vW1.assign(builder.hasGeometryAttribute("gw1") ? attribute("gw1", "vec4") : vec4(0));
    }

    // Run standard morph / skinning / batch / instancedMesh transforms
    const out = origSetup(builder);
    const wp = (vMaskDrop || g.lm || useLod) ? modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toConst() : null;

    // 6. Masked instances ("inst")
    if (vMaskDrop) {
      if (g.masked.det?.uDet && g.masked.det?.uDetN && g.masked.det?.uDetM0 && g.masked.det?.uDetM1 && object?.isInstancedMesh && object.instanceMatrix) {
        const im = instMatrixAt(builder);
        const orig = modelWorldMatrix.mul(im.mul(vec4(0, 0, 0, 1))).xz;
        const D = g.masked.det;
        const uDet = uniformArray(D.uDet.value, "vec4");
        const uDetN = live(() => D.uDetN.value);
        const uDetM0 = uniform(D.uDetM0.value);
        const uDetM1 = uniform(D.uDetM1.value);
        const p3 = vec3(orig, 1);
        const mp = vec2(dot(p3, uDetM0), dot(p3, uDetM1));
        const hit = float(0).toVar();
        for (let i = 0; i < 24; i++) {
          If(int(i).lessThan(int(uDetN)), () => {
            const r = uDet.element(i);
            If(mp.x.greaterThan(r.x).and(mp.x.lessThan(r.z)).and(mp.y.greaterThan(r.y)).and(mp.y.lessThan(r.w)), () => {
              hit.assign(1);
            });
          });
        }
        vMaskDrop.assign(hit);
      } else {
        vMaskDrop.assign(0);
      }
    }

    // 7. Landmark BatchedMesh indirect parameters + LOD crossfade
    let lodTN = float(1);
    if (g.lm) {
      const lm = g.lm;
      if (object?.isBatchedMesh) {
        const bTex = texHandle((o) => o?.userData?.uLmBatch ?? o?.userData?.lmBatch ?? lm.getBatchTex?.() ?? lm.uLmBatch?.value, "uLmBatch", "float");
        const bIdx = int(batchIndirectIndex);
        const bx = bitAnd(bIdx, 511).mul(8), by = shiftRight(bIdx, 9);
        const uLodRest = live(() => lm.uLodRest?.value ?? 0);
        const lmF = bTex.load(ivec2(bx, by)).xyz;
        const lmTop = max(1.0, bTex.load(ivec2(bx.add(1), by)).x);
        const lmW = bTex.load(ivec2(bx.add(2), by)).x;
        const bLod = bTex.load(ivec2(bx.add(3), by));
        const lmFade = bTex.load(ivec2(bx.add(4), by)).x;
        vLm0.assign(vec4(lmF, lmW));
        vLm1.assign(vec4(lmTop, lmFade, pos0.y, 0));
        const pv = bLod.y.lessThan(-1.5).or(bLod.w.lessThan(-1.5));
        const lf = abs(bLod);
        let lo = wp;
        if (object._matricesTexture) {
          const mTex = texHandle((o) => o?._matricesTexture, "matrices", "float");
          const w4 = int(Math.max(1, (object._matricesTexture.image?.width || 4) / 4));
          const mx = mod(bIdx, w4).mul(4), my = bIdx.div(w4);
          const c3 = mTex.load(ivec2(mx.add(3), my));
          lo = select(pv, wp, modelWorldMatrix.mul(vec4(c3.xyz, 1)).xyz);
        }
        const d = distance(cameraPosition, lo);
        const fi0 = select(lf.y.greaterThan(1.5), clamp(d.sub(lf.x).div(lf.y.sub(lf.x)), 0, 1), float(1));
        const fo0 = select(lf.w.greaterThan(1.5), clamp(d.sub(lf.z).div(lf.w.sub(lf.z)), 0, 1), float(0));
        const fi = mix(fi0, step(0.5, fi0), uLodRest), fo = mix(fo0, step(0.5, fo0), uLodRest);
        lodTN = select(fo.greaterThan(0), fo.negate(), fi);
      } else {
        vLm0.assign(vec4(lm.uLmF ? uniform(lm.uLmF.value) : vec3(0), lm.uLmW ? live(() => lm.uLmW.value) : float(0)));
        vLm1.assign(vec4(lm.uLmTop ? live(() => lm.uLmTop.value) : float(1), 1, pos0.y, 0));
        lodTN = float(1);
      }
    } else if (vLm1) {
      vLm0.assign(vec4(0));
      vLm1.assign(vec4(1, 1, pos0.y, 0));
    }
    if ((!g.lm || !object?.isBatchedMesh) && useLod) {
      const uLodRest = live(() => g.lod?.uLodRest?.value ?? g.kit?.uLodRest?.value ?? 0);
      if (!g.lm && object?.isBatchedMesh) {
        const bTex = texHandle((o) => o?.userData?.uBatchData ?? o?.userData?.batchData ?? m.userData?.uBatchData ?? g.batch?.uBatchData?.value, "uBatchData", "float");
        const bIdx = int(batchIndirectIndex);
        const bLod = bTex.load(ivec2(bitAnd(bIdx, 1023).mul(4).add(2), shiftRight(bIdx, 10)));
        const pv = bLod.y.lessThan(-1.5).or(bLod.w.lessThan(-1.5));
        const lf = abs(bLod);
        let lo = wp;
        if (object._matricesTexture) {
          const mTex = texHandle((o) => o?._matricesTexture, "matrices", "float");
          const w4 = int(Math.max(1, (object._matricesTexture.image?.width || 4) / 4));
          const mx = mod(bIdx, w4).mul(4), my = bIdx.div(w4);
          const c3 = mTex.load(ivec2(mx.add(3), my));
          lo = select(pv, wp, modelWorldMatrix.mul(vec4(c3.xyz, 1)).xyz);
        }
        const d = distance(cameraPosition, lo);
        const fi0 = select(lf.y.greaterThan(1.5), clamp(d.sub(lf.x).div(lf.y.sub(lf.x)), 0, 1), float(1));
        const fo0 = select(lf.w.greaterThan(1.5), clamp(d.sub(lf.z).div(lf.w.sub(lf.z)), 0, 1), float(0));
        const fi = mix(fi0, step(0.5, fi0), uLodRest), fo = mix(fo0, step(0.5, fo0), uLodRest);
        lodTN = select(fo.greaterThan(0), fo.negate(), fi);
      } else if (builder.hasGeometryAttribute("lodF")) {
        const lfSrc = attribute("lodF", "vec4");
        const pv = lfSrc.y.lessThan(-1.5).or(lfSrc.w.lessThan(-1.5));
        const lf = abs(lfSrc);
        let lo = select(pv, wp, modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz);
        if (object?.isInstancedMesh && object.instanceMatrix) {
          const im = instMatrixAt(builder);
          lo = select(pv, wp, modelWorldMatrix.mul(im.mul(vec4(0, 0, 0, 1))).xyz);
        }
        const d = distance(cameraPosition, lo);
        const fi0 = select(lf.y.greaterThan(1.5), clamp(d.sub(lf.x).div(lf.y.sub(lf.x)), 0, 1), float(1));
        const fo0 = select(lf.w.greaterThan(1.5), clamp(d.sub(lf.z).div(lf.w.sub(lf.z)), 0, 1), float(0));
        const fi = mix(fi0, step(0.5, fi0), uLodRest), fo = mix(fo0, step(0.5, fo0), uLodRest);
        lodTN = select(fo.greaterThan(0), fo.negate(), fi);
      }
    }

    if (vAux) {
      if (packRm) {
        const rmA = builder.hasGeometryAttribute("rm")
          ? attribute("rm", "vec2")
          : vec2(float(m.roughness ?? 0.8), float(m.metalness ?? 0.0));
        vAux.assign(vec4(lodTN, rmA.x, rmA.y, 0));
      } else {
        vAux.assign(vec4(lodTN, leafN, plantN, rustN));
      }
    }
    if (vLamp) {
      const hasL = g.lamp.uHasLamp ? live(() => g.lamp.uHasLamp.value) : float(1);
      const lAttr = builder.hasGeometryAttribute("lamp") ? attribute("lamp", "float").mul(hasL) : float(0);
      vLamp.assign(vec2(lAttr, pos0.x));
    }
    if (vGone) {
      const on = uniform(1).onObjectUpdate(({ object: o }) => (o?.userData?.see === false ? 0 : 1));
      const im = object?.isInstancedMesh && object.instanceMatrix ? instMatrixAt(builder).mul(vec4(0, 0, 0, 1)) : vec4(0, 0, 0, 1);
      vGone.assign(object?.isBatchedMesh ? float(0) : seeGone(modelWorldMatrix.mul(im).xyz, uniform(g.see.uEye.value), uniform(g.see.uFocus.value), vec4(...(g.leafy || g.wind ? SEE_TREE : SEE_R))).mul(on));
    }

    return out;
  };

  // Pre-compute shared fragment signals lazily via Fn
  const getPaints = (builder) => {
    if (g.tinted) return vPaint.rgb;
    if (g.kit && !one) {
      const vc = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
      return vc.mul(vPaint.rgb);
    }
    if (g.people) {
      const vc = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
      return vc.mul(vPaint.rgb);
    }
    return null;
  };

  // --- Fragment maskNode (cuts, holes, LOD dither, rim discard, face hide, hair cards, masked tiles, roadFade) ----
  const needMask = !!(g.see || g.holed || g.box || g.leafy || g.wind || g.imp || useLod || g.lm || g.hair || g.masked || g.roadFade || g.char?.mode === "hide");
  if (needMask) {
    N.maskNode = Fn((_, builder) => {
      const keep = bool(true).toVar();
      if (vGone) keep.assign(vGone.lessThanEqual(interleavedGradientNoise(screenCoordinate.xy)));

      if (g.masked?.det?.uDet && g.masked.det?.uDetN && g.masked.det?.uDetM0 && g.masked.det?.uDetM1) {
        if (g.masked.how === "inst") {
          keep.assign(keep.and(vMaskDrop.lessThan(0.5)));
        } else {
          const D = g.masked.det;
          const uDet = uniformArray(D.uDet.value, "vec4");
          const uDetN = live(() => D.uDetN.value);
          const uDetM0 = uniform(D.uDetM0.value);
          const uDetM1 = uniform(D.uDetM1.value);
          const mp = vec2(dot(vec3(positionWorld.xz, 1), uDetM0), dot(vec3(positionWorld.xz, 1), uDetM1));
          for (let i = 0; i < 24; i++) {
            If(int(i).lessThan(int(uDetN)), () => {
              const r = uDet.element(i);
              If(mp.x.greaterThan(r.x).and(mp.x.lessThan(r.z)).and(mp.y.greaterThan(r.y)).and(mp.y.lessThan(r.w)), () => {
                keep.assign(false);
              });
            });
          }
        }
      }

      if (g.roadFade) {
        const isPersp = cameraProjectionMatrix[3][3].lessThan(0.5);
        const roadF = float(1).sub(smoothstep(650.0, 1450.0, distance(cameraPosition, positionWorld)));
        keep.assign(keep.and(not(isPersp.and(roadF.lessThan(0.005)))));
      }

      if (g.holed?.uEye && g.holed?.uFocus && g.holed?.uHole) {
        const H = g.holed, eye = uniform(H.uEye.value), focus = uniform(H.uFocus.value), on = live(() => H.uHole.value);
        const ab = focus.sub(eye), L = length(ab), d = ab.div(max(L, 0.001)), tp = dot(positionWorld.sub(eye), d);
        const rr = length(positionWorld.sub(eye).sub(d.mul(tp))), R = tp.mul(0.07).add(1.8);
        const a = smoothstep(R, R.mul(0.55), rr);
        const bay = bayer4();
        const hole = on.greaterThan(0.5).and(tp.greaterThan(0)).and(tp.lessThan(L.sub(1))).and(a.mul(0.92).greaterThan(bay));
        keep.assign(keep.and(not(hole)));
        if (g.box?.uKit && !one && builder.hasGeometryAttribute("kitc")) {
          const K = uniform(g.box.uKit.value), kc = attribute("kitc", "vec2").mul(KITC_M);
          keep.assign(keep.and(length(kc.sub(K.xy)).greaterThanEqual(K.z)));
        }
      }

      if (g.lm && builder.object?.isBatchedMesh) {
        const bay = bayer4();
        keep.assign(keep.and(vLm1.y.greaterThanEqual(float(1).sub(bay))));
        const lodT = vAux.x;
        const lodPass = select(lodT.lessThan(0), lodT.negate().lessThan(float(1).sub(bay)), lodT.greaterThanEqual(float(1).sub(bay)));
        keep.assign(keep.and(lodPass));
      } else if (useLod && (builder.object?.isBatchedMesh || builder.hasGeometryAttribute("lodF"))) {
        const bay = bayer4();
        const lodT = vAux.x;
        const lodPass = select(lodT.lessThan(0), lodT.negate().lessThan(float(1).sub(bay)), lodT.greaterThanEqual(float(1).sub(bay)));
        keep.assign(keep.and(lodPass));
      }

      if (g.leafy || g.wind) {
        const H = g.holed;
        const leafFlag = g.leafy ? vAux.y : float(0);
        const plantFlag = g.wind ? vAux.z : float(0);
        if (g.leafy && !N.flatShading) {
          const lw = positionWorld.mul(2.1);
          const lc = gmN(lw.xz.add(lw.y.mul(1.7))).mul(0.55).add(gmN(lw.zy.mul(1.9).add(lw.x)).mul(0.45));
          const viewDir = normalize(cameraPosition.sub(positionWorld));
          const rim = float(1).sub(abs(dot(normalWorldGeometry, viewDir)));
          const rimKeep = gmN(positionWorld.xy.mul(3.7).add(positionWorld.z.mul(2.3))).mul(0.5).add(lc.mul(0.5)).greaterThanEqual(rim.mul(rim).mul(rim).mul(0.9).sub(0.1));
          keep.assign(keep.and(select(leafFlag.greaterThan(0.5), rimKeep, bool(true))));
        }
        if (H?.uEye && H?.uFocus) {
          const eye = uniform(H.uEye.value), focus = uniform(H.uFocus.value);
          const ab = focus.sub(eye), L = length(ab), d = ab.div(max(L, 0.001)), tp = dot(positionWorld.sub(eye), d), tp0 = max(tp, 0.0);
          const line = select(tp.greaterThan(0).and(tp.lessThan(L.sub(1))), float(1).sub(smoothstep(tp0.mul(0.06).add(1.8), tp0.mul(0.08).add(2.8), length(positionWorld.sub(eye).sub(d.mul(tp))))), float(0));
          const over = select(positionWorld.y.greaterThan(eye.y.add(0.25)), float(1).sub(smoothstep(3.2, 4.8, length(positionWorld.xz.sub(eye.xz)))).mul(smoothstep(eye.y.add(0.25), eye.y.add(1.4), positionWorld.y)), float(0));
          const gone = max(max(float(1).sub(smoothstep(2.6, 4.0, distance(positionWorld, eye))), line), over);
          const ign = interleavedGradientNoise(screenCoordinate.xy);
          const isLeafOrPlant = leafFlag.greaterThan(0.5).or(plantFlag.greaterThan(0.5));
          keep.assign(keep.and(not(isLeafOrPlant.and(gone.greaterThan(ign)))));
        }
      }

      if (g.imp && builder.hasGeometryAttribute("uv")) {
        const mapT = texSample(() => m.map, uv(), "map");
        keep.assign(keep.and(mapT.a.greaterThanEqual(0.45)));
      } else if (m.alphaTest > 0 && (m.map || (g.wind && !g.imp)) && !g.hair && builder.hasGeometryAttribute("uv")) {
        const mapT = texSample(() => m.map, uv(), "map");
        keep.assign(keep.and(mapT.a.greaterThanEqual(m.alphaTest)));
      }

      if (g.char?.mode === "hide") {
        keep.assign(keep.and(not(vChar.x.lessThan(1.5).and(vChar.y.greaterThan(6.0)))));
      }

      if (g.hair?.tex && builder.hasGeometryAttribute("uv")) {
        const T = g.hair.tex;
        const uOn = live(() => T.uOn.value);
        const ht = texSample(() => T.tHair.value, uv(), "tHair");
        const ha = select(uOn.greaterThan(0.5), ht.a, step(0.5, fract(uv().x.mul(40))));
        keep.assign(keep.and(ha.greaterThanEqual(0.42)));
      }

      return keep;
    })();
    if (g.box) N.maskShadowNode = bool(true);
  }

  const surfacePbrCoords = (sf, builder) => {
    const sfTon = sf.kind === "roof" && builder.hasGeometryAttribute("uv") ? uv().x.greaterThan(500.0) : bool(false);
    let sfQ;
    if (sf.kind === "roof" && builder.hasGeometryAttribute("uv")) {
      sfQ = select(sfTon, vec2(uv().y, uv().x.sub(1000.0)).div(sf.alt.tile), uv().div(sf.slot.tile));
    } else if (sf.kind === "wall") {
      const sfCr = cross(dFdx(positionWorld), dFdy(positionWorld));
      const sfCrL = length(sfCr);
      const sfF = select(sfCrL.greaterThan(1e-9), sfCr.div(sfCrL), normalize(normalWorldGeometry));
      const sfH = sfF.xz, sfL = length(sfH);
      sfQ = select(sfL.greaterThan(0.5), vec2(dot(positionWorld.xz, vec2(sfH.y.negate(), sfH.x).div(sfL)), positionWorld.y), vec2(positionWorld.x, positionWorld.z.negate())).div(sf.slot.tile);
    } else {
      sfQ = vec2(positionWorld.x, positionWorld.z.negate()).div(sf.slot.tile);
    }
    const dqX = dFdx(sfQ), dqY = dFdy(sfQ);
    const sfM = sf.kind === "wall" && m.map && builder.hasGeometryAttribute("uv")
      ? smoothstep(0.45, 0.7, dot(texSample(() => m.map, uv(), "map").rgb, vec3(0.3, 0.59, 0.11)))
      : float(1);
    return { sfTon, sfQ, dqX, dqY, sfM };
  };
  const surfacePbrOrm = (sf, builder) => {
    const c0 = surfacePbrCoords(sf, builder);
    const orm0 = texHandle(() => sf.slot.orm.value, "sfOrm", "2d").sample(c0.sfQ).grad(c0.dqX, c0.dqY).rgb;
    const sfOrm = sf.alt ? select(c0.sfTon, texHandle(() => sf.alt.orm.value, "sfAltOrm", "2d").sample(c0.sfQ).grad(c0.dqX, c0.dqY).rgb, orm0) : orm0;
    return { ...c0, sfOn: live(() => sf.pbr.on.value), sfOrm };
  };

  // --- Fragment state shared across color / normal / roughness / metalness / emissive ------------------------------
  const frag = {
    rough: null,
    metal: null,
    normal: null,
    emissive: null,
  };

  // Disable automatic vertexColors multiplication so colorNode has deterministic order
  N.vertexColors = false;

  N.colorNode = Fn((_, builder) => {
    let c;
    const pCol = getPaints(builder);
    if (pCol && g.paintMap && m.map && builder.hasGeometryAttribute("uv")) { // (the albedo's alpha: how much of the paint a texel takes; tools/compose/fleet.py)
      const t = texSample(() => m.map, uv(), "map");
      c = t.rgb.mul(mix(vec3(1), pCol, t.a)).toVar();
    } else if (pCol) {
      c = pCol.toVar();
    } else {
      c = vec3(uniform(m.color)).toVar();
      if (builder.hasGeometryAttribute("color") && m.vertexColors !== false) {
        c.mulAssign(vertexColor().rgb);
      }
    }

    // Apply albedo map unless specialized material handles it directly
    if (g.sign && m.map && builder.hasGeometryAttribute("uv") && builder.hasGeometryAttribute("sgR") && builder.hasGeometryAttribute("aFace")) {
      const sgR = attribute("sgR", "vec4");
      const signUv = uv().mul(sgR.zw).add(sgR.xy);
      const signFace = step(0.5, attribute("aFace", "float"));
      c.mulAssign(mix(vec3(1), texSample(() => m.map, signUv, "map").rgb, signFace));
    } else if (m.map && !g.imp && !g.hair && !(pCol && g.paintMap) && builder.hasGeometryAttribute("uv")) {
      c.mulAssign(texSample(() => m.map, uv(), "map").rgb);
    } else if (g.wind && !g.imp && builder.hasGeometryAttribute("uv")) {
      // Foliage atlas may load lazily via texOf("fol")
      c.mulAssign(texSample(() => m.map, uv(), "map").rgb);
    }

    // Botanical foliage ORM + 4-layer bark PBR albedo/AO
    if (vFolP && builder.hasGeometryAttribute("uv")) {
      const F = g.folPbr, u = uv();
      const isLeaf = vAux ? vAux.y.greaterThan(0.5) : bool(false);
      const isBark = not(isLeaf).and(u.x.greaterThanEqual(0.040)).and(u.x.lessThan(0.063)).and(u.y.lessThan(0.188));
      const barkK = step(0.060, u.y).add(step(0.103, u.y)).add(step(0.145, u.y));
      const bp = vFolP.div(1.15);
      const bn = normalize(cross(dFdx(vFolP), dFdy(vFolP)).add(1e-6));
      const bw0 = pow(abs(bn), vec3(4.0)).toConst(), bw = bw0.div(max(bw0.x.add(bw0.y).add(bw0.z), 1e-5));
      const bux = bp.zy, buy = bp.xz, buz = bp.xy;
      const bAlb = folTex.barkAlb.sample(bux).depth(barkK).grad(dFdx(bux), dFdy(bux)).rgb.mul(bw.x)
        .add(folTex.barkAlb.sample(buy).depth(barkK).grad(dFdx(buy), dFdy(buy)).rgb.mul(bw.y))
        .add(folTex.barkAlb.sample(buz).depth(barkK).grad(dFdx(buz), dFdy(buz)).rgb.mul(bw.z));
      const bOrm = folTex.barkOrm.sample(bux).depth(barkK).grad(dFdx(bux), dFdy(bux)).rgb.mul(bw.x)
        .add(folTex.barkOrm.sample(buy).depth(barkK).grad(dFdx(buy), dFdy(buy)).rgb.mul(bw.y))
        .add(folTex.barkOrm.sample(buz).depth(barkK).grad(dFdx(buz), dFdy(buz)).rgb.mul(bw.z));
      const fOrm = folTex.folOrm.sample(u).rgb;
      const uBarkOn = live(() => F.uBarkOn.value), uFolOn = live(() => F.uFolPbrOn.value);
      const aoBark = select(isBark.and(uBarkOn.greaterThan(0.5)), bAlb.mul(bOrm.r), vec3(1));
      const aoLeaf = select(isLeaf.and(uFolOn.greaterThan(0.5)), vec3(fOrm.r), vec3(1));
      c.mulAssign(aoBark.mul(aoLeaf));
    }

    // KIT_IMP impostor alpha-band paint tint
    if (g.imp && builder.hasGeometryAttribute("uv")) {
      const ta = texSample(() => m.map, uv(), "map").a;
      let pa = vec3(1), pb = vec3(1);
      if (builder.object?.isBatchedMesh) {
        const bTex = texHandle((o) => o?.userData?.uBatchData ?? o?.userData?.batchData ?? m.userData?.uBatchData ?? g.batch?.uBatchData?.value, "uBatchData", "float");
        const bIdx = int(batchIndirectIndex);
        const bUv = ivec2(bitAnd(bIdx, 1023).mul(4), shiftRight(bIdx, 10));
        pa = bTex.load(bUv).rgb;
        pb = bTex.load(bUv.add(ivec2(1, 0))).rgb;
      } else if (builder.object?.isInstancedMesh && builder.hasGeometryAttribute("paintA") && builder.hasGeometryAttribute("paintB")) {
        pa = attribute("paintA", "vec3");
        pb = attribute("paintB", "vec3");
      }
      c.mulAssign(select(ta.greaterThan(0.9), pb, select(ta.greaterThan(0.7), pa, vec3(1))));
    }

    // redBang rust leaf override (counteract post-colorNode instanceColor multiplication)
    if (g.leafy && builder.object?.isInstancedMesh && builder.object.instanceColor) {
      const rawC = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
      const rust = vec3(0.62, 0.2, 0.07).mul(float(0.6).add(dot(rawC, vec3(0.3, 0.59, 0.11)).mul(2.2))).div(max(instanceColor, vec3(0.01)));
      c.assign(select(vAux.w.greaterThan(0.5), rust, c));
    }

    // Grime on holed buildings/props, skipped on leaves
    if (g.holed) {
      const gCol = grime(c, positionWorld);
      c.assign(g.leafy ? select(vAux.y.greaterThan(0.5), c, gCol) : gCol);
    }

    // Leaf cluster brightness modulation
    if (g.leafy && !N.flatShading) {
      const lw = positionWorld.mul(2.1);
      const lc = gmN(lw.xz.add(lw.y.mul(1.7))).mul(0.55).add(gmN(lw.zy.mul(1.9).add(lw.x)).mul(0.45));
      c.mulAssign(select(vAux.y.greaterThan(0.5), float(0.72).add(lc.mul(0.5)), float(1)));
    }

    // Grounded contact AO + grass patches (compute sfGr for SF_GRASS)
    let sfGr = float(0);
    if (g.grounded?.uni?.uGB && g.grounded?.uni?.uGHalf) {
      const G = g.grounded, half = live(() => G.uni.uGHalf.value);
      const gbTex = texHandle(() => G.uni.uGB.value, "uGB", "2d");
      const gb = gbTex.sample(vec2(positionWorld.x.add(half), half.sub(positionWorld.z)).div(half.mul(2)));
      c.mulAssign(float(1).sub(float(G.ao ?? 0.45).mul(float(1).sub(gb.r))));
      if (G.grass && G.uni.uGrass) {
        const nz = gmN(positionWorld.xz.mul(0.045)).mul(0.65).add(gmN(positionWorld.xz.mul(0.19)).mul(0.35));
        const gr = smoothstep(0.35, 0.8, gb.g).mul(smoothstep(0.42, 0.6, nz)).mul(gb.b);
        const grCol = vec3(uniform(G.uni.uGrass.value)).mul(float(0.82).add(gmN(positionWorld.xz.mul(1.3)).mul(0.36))).mul(float(1).sub(float(0.55).mul(float(1).sub(gb.r))));
        c.assign(mix(c, grCol, gr));
        sfGr = gr;
      }
    }

    // Landmark triplanar surface atlas (lmdraw.js lmMaterial surf=true)
    if (g.surface?.kind === "lm" && g.surface.tex && g.surface.tile) {
      const sf = g.surface, T = sf.tex;
      const lmOn = live(() => T.lmOn.value);
      const albTex = texHandle(() => T.lmAlb.value, "lmAlb", "2d");
      const lmS = clamp(int(builder.hasGeometryAttribute("surf") ? attribute("surf", "float").add(0.5) : float(0)), 0, 20);
      const lmK = float(lmS.sub(1));
      const lmTileA = uniformArray(sf.tile, "float");
      const lmP = positionWorld.div(lmTileA.element(lmS));
      const nw = normalize(normalWorldGeometry);
      const lmW0 = pow(abs(nw), vec3(4.0)).toConst();
      const lmW = lmW0.div(max(lmW0.x.add(lmW0.y).add(lmW0.z), 1e-4));
      const triA = atlasSample(albTex, lmP.zy, lmK).mul(lmW.x)
        .add(atlasSample(albTex, lmP.xz, lmK).mul(lmW.y))
        .add(atlasSample(albTex, lmP.xy, lmK).mul(lmW.z))
        .div(0.925);
      c.assign(select(lmOn.greaterThan(0.5).and(lmS.greaterThanEqual(1)), c.mul(triA), c));
      const isPorous = lmS.equal(1).or(lmS.equal(4)).or(lmS.equal(5)).or(lmS.equal(14));
      If(isPorous, () => {
        const nhL = length(nw.xz);
        const nh = select(nhL.greaterThan(1e-3), normalize(nw.xz), vec2(0, 1));
        const u = dot(positionWorld, vec3(nh.y.negate(), 0, nh.x));
        const wk = float(0.95).add(lmFbm(vec2(u.mul(0.35), positionWorld.y.mul(0.12))).mul(0.08)).sub(smoothstep(0.55, 0.85, lmFbm(vec2(u.mul(1.3), positionWorld.y.mul(0.08)))).mul(0.1));
        c.mulAssign(wk.mul(mix(0.8, 1.0, smoothstep(0.3, 1.6, vLm1.z))));
      });
    }

    // Dedicated world, facade & roof PBR triplets (lmdraw.js surfaced)
    if (g.surface?.pbr && isStd) {
      const sf = g.surface;
      const { sfTon, sfQ, dqX, dqY, sfM, sfOn, sfOrm } = surfacePbrOrm(sf, builder);
      const hasMap = !!(m.map && builder.hasGeometryAttribute("uv"));
      if (sf.kind === "wall") {
        const sfA = texHandle(() => sf.slot.albedo.value, "sfAlb", "2d").sample(sfQ).grad(dqX, dqY).rgb.div(0.842);
        c.assign(select(sfOn.greaterThan(0.5), c.mul(mix(vec3(1), sfA.mul(mix(float(1), sfOrm.r, 0.35)), sfM.mul(0.88))), c));
      } else if (hasMap) {
        c.assign(select(sfOn.greaterThan(0.5), c.mul(mix(float(1), sfOrm.r, 0.25)), c));
      } else {
        const alb0 = texHandle(() => sf.slot.albedo.value, "sfAlb", "2d").sample(sfQ).grad(dqX, dqY).rgb.div(0.842);
        const sfA = sf.alt ? select(sfTon, texHandle(() => sf.alt.albedo.value, "sfAltAlb", "2d").sample(sfQ).grad(dqX, dqY).rgb.div(0.842), alb0) : alb0;
        const str = sf.kind === "roof" ? 0.90 : 0.88;
        c.assign(select(sfOn.greaterThan(0.5), c.mul(mix(vec3(1), sfA.mul(mix(float(1), sfOrm.r, 0.35)), str)), c));
      }
      if (sf.wet) {
        const uWet = live(() => sf.wet.uWet.value);
        const sfPn = lmFbm(positionWorld.xz.mul(0.16)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.47).add(5.3)).mul(0.35));
        const sfDamp = smoothstep(0.0, 0.35, uWet);
        const sfPud = smoothstep(float(0.60).sub(uWet.mul(0.34)), float(0.80).sub(uWet.mul(0.26)), sfPn.add(float(1).sub(sfOrm.r).mul(0.20))).mul(smoothstep(0.02, 0.18, uWet));
        c.assign(select(sfOn.greaterThan(0.5), c.mul(mix(float(1), float(0.68), max(sfDamp.mul(0.45), sfPud))), c));
      }
      const isGrassPbr = !sf.alt && sf.cls === 15;
      const isRoadPbr = !sf.alt && (sf.cls === 7 || sf.cls === 16);
      if (isGrassPbr || isRoadPbr) {
        const sfMac = lmFbm(positionWorld.xz.mul(0.085)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.26).add(3.7)).mul(0.35));
        const macCol = isGrassPbr ? mix(vec3(0.76, 0.86, 0.68), vec3(1.00, 1.02, 0.82), sfMac) : vec3(float(0.95).add(sfMac.mul(0.10)));
        c.assign(select(sfOn.greaterThan(0.5), c.mul(macCol), c));
      }
    }

    // Street surface atlas (lmdraw.js surfaced)
    if (g.surface && g.surface.kind !== "lm" && g.surface.tex && g.surface.tile && isStd) {
      const sf = g.surface, T = sf.tex;
      const lmOn = live(() => T.lmOn.value);
      const albTex = texHandle(() => T.lmAlb.value, "lmAlb", "2d");
      const cls = sf.cls, tileCls = sf.tile[cls], tileTon = sf.tile[19], tileSoil = sf.tile[17], tileGrass = sf.tile[15];
      let sfK = float(cls - 1), sfQ;
      if (sf.kind === "roof" && builder.hasGeometryAttribute("uv")) {
        const sfTon = uv().x.greaterThan(500.0);
        sfK = select(sfTon, float(18), float(cls - 1));
        sfQ = select(sfTon, vec2(uv().y, uv().x.sub(1000.0)).div(tileTon), uv().div(tileCls));
      } else if (sf.kind === "wall") {
        const sfF = normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
        const sfH = sfF.xz, sfL = length(sfH);
        sfQ = select(sfL.greaterThan(0.5), vec2(dot(positionWorld.xz, vec2(sfH.y.negate(), sfH.x).div(sfL)), positionWorld.y), positionWorld.xz).div(tileCls);
      } else {
        sfQ = vec2(positionWorld.x, positionWorld.z.negate()).add(cls === 20 ? positionWorld.y : 0).div(tileCls);
      }
      const sfM = sf.kind === "wall" && m.map && builder.hasGeometryAttribute("uv")
        ? smoothstep(0.45, 0.7, dot(texSample(() => m.map, uv(), "map").rgb, vec3(0.3, 0.59, 0.11)))
        : float(1);
      const sfA0 = atlasSample(albTex, sfQ, sfK, 0.85).div(0.925).toVar();
      let sfNotGrass = float(1);
      if (g.grounded?.grass) {
        const sfG = vec2(positionWorld.x, positionWorld.z.negate());
        const sfS = atlasSample(albTex, sfG.div(tileSoil), float(16), 0.85).div(0.925);
        const sfC = atlasSample(albTex, sfG.div(tileGrass), float(14), 0.85).div(0.925);
        const soil = smoothstep(0.0, 0.35, sfGr).mul(float(1).sub(smoothstep(0.35, 0.8, sfGr))).mul(0.75);
        sfA0.assign(mix(sfA0, sfC, smoothstep(0.2, 0.6, sfGr)));
        c.assign(select(lmOn.greaterThan(0.5), mix(c, vec3(0.42, 0.33, 0.24).mul(sfS), soil), c));
        sfNotGrass = float(1).sub(sfGr);
      }
      let sfAlbStr = float(1);
      if (sf.kind === "flat" && cls === 20) {
        const sfNear = float(1).sub(smoothstep(14.0, 42.0, length(cameraPosition.sub(positionWorld))));
        const sfQ2 = vec2(sfQ.x.mul(0.61).sub(sfQ.y.mul(0.39)), sfQ.x.mul(0.39).add(sfQ.y.mul(0.61))).mul(0.63).add(1.7);
        const sfWBlend = smoothstep(0.25, 0.75, lmFbm(positionWorld.xz.mul(0.14).add(2.3))).mul(float(1).sub(sfNear)).mul(0.72).mul(sfNotGrass);
        sfA0.assign(mix(sfA0, atlasSample(albTex, sfQ2, sfK, 0.85).div(0.925), sfWBlend));
        sfAlbStr = mix(mix(0.60, 1.0, sfNear), float(1), float(1).sub(sfNotGrass));
      }
      c.assign(select(lmOn.greaterThan(0.5), c.mul(mix(vec3(1), sfA0, sfM.mul(0.88).mul(sfAlbStr))), c));
      if (sf.kind === "flat") {
        const sfMac = lmFbm(positionWorld.xz.mul(0.075)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.23).add(4.1)).mul(0.35));
        const sfTileJit = lmH(floor(sfQ)).sub(0.5).mul(0.08);
        c.assign(select(lmOn.greaterThan(0.5), c.mul(mix(vec3(1), vec3(float(0.91).add(sfMac.mul(0.18)).add(sfTileJit.mul(sfNotGrass))), sfM)), c));
      }
    }

    // Facade PBR + tangent-space Interior Mapping
    if (useFacPbr && builder.hasGeometryAttribute("uv")) {
      const fPbrTex = texSample(() => facPbrHint.pbr, uv(), "facPbr");
      const fPbr = fPbrTex.rgb;
      const fWin = smoothstep(0.25, 0.65, fPbr.r);
      const dp1 = dFdx(positionWorld), dp2 = dFdy(positionWorld), duv1 = dFdx(uv()), duv2 = dFdy(uv());
      const det = duv1.x.mul(duv2.y).sub(duv1.y.mul(duv2.x));
      const Nw0 = normalize(cross(dp1, dp2).add(1e-9));
      const Vw = positionWorld.sub(cameraPosition);
      const Nw = select(dot(Nw0, Vw).greaterThan(0), Nw0.negate(), Nw0);
      const sg = select(det.greaterThan(0), float(1), float(-1));
      const hasDet = abs(det).greaterThan(1e-8);
      const fTw = select(hasDet, normalize(dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(sg).add(1e-9)), normalize(cross(vec3(0, 1, 0), Nw).add(1e-9)));
      const fBw = select(hasDet, normalize(dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(sg).add(1e-9)), normalize(cross(Nw, fTw)));

      const rd = vec3(dot(Vw, fTw), dot(Vw, fBw), dot(Vw, Nw));
      const isShop = float(1).sub(smoothstep(4.2, 4.8, positionWorld.y));
      const rScale = mix(vec2(8.0, 8.0), vec2(5.5, 4.0), isShop);
      const cellUV = fract(uv().mul(rScale));
      const roomId = floor(uv().mul(rScale)).add(floor(positionWorld.xz.mul(0.17)));
      const rh = gmH(roomId), rh2 = fract(rh.mul(4.3)), depth = float(0.55).add(rh.mul(0.35));
      const tx = select(rd.x.greaterThan(0), float(1), float(0)).sub(cellUV.x).div(select(rd.x.greaterThan(0), max(rd.x, 1e-4), min(rd.x, -1e-4)));
      const ty = select(rd.y.greaterThan(0), float(1), float(0)).sub(cellUV.y).div(select(rd.y.greaterThan(0), max(rd.y, 1e-4), min(rd.y, -1e-4)));
      const tz = depth.negate().div(min(rd.z, -1e-4));
      const tHit = min(min(tx, ty), tz);
      const hp = vec3(cellUV, 0).add(rd.mul(tHit));
      const hitBack = tz.lessThanEqual(tx).and(tz.lessThanEqual(ty));
      const hitCeil = not(hitBack).and(ty.lessThanEqual(tx)).and(rd.y.greaterThan(0));
      const hitFloor = not(hitBack).and(ty.lessThanEqual(tx)).and(rd.y.lessThanEqual(0));
      const aptWall = mix(mix(vec3(0.56, 0.50, 0.43), vec3(0.41, 0.48, 0.55), step(0.35, rh)), vec3(0.47, 0.54, 0.49), step(0.72, rh2));
      const shopWall = mix(vec3(0.68, 0.54, 0.36), vec3(0.76, 0.62, 0.44), rh2);
      const wallCol = mix(aptWall, shopWall, isShop);
      const shopShelf = isShop.mul(step(hp.y, 0.38)).mul(step(0.14, hp.x)).mul(step(hp.x, 0.86));
      const backCol = mix(wallCol.mul(float(0.72).add(smoothstep(0, 0.2, hp.y).mul(0.28))), vec3(0.36, 0.22, 0.14).mul(float(0.8).add(step(0.5, fract(hp.x.mul(8.0))).mul(0.35))), shopShelf.mul(0.72));
      const surfCol0 = select(
        hitBack, backCol,
        select(hitCeil, mix(vec3(0.75, 0.72, 0.66), vec3(0.86, 0.80, 0.68), isShop), select(hitFloor, mix(vec3(0.28, 0.23, 0.19), vec3(0.38, 0.32, 0.25), isShop), wallCol.mul(0.62))),
      );
      const blind = step(0.35, fract(rh.mul(7.3))).mul(step(float(1).sub(float(0.18).add(fract(rh.mul(3.1)).mul(0.22))), hp.y)).mul(float(1).sub(isShop.mul(0.85)));
      const blindCol = mix(vec3(0.78, 0.72, 0.60), vec3(0.84, 0.66, 0.58), step(0.5, fract(rh.mul(9.7))));
      const surfCol = mix(surfCol0, blindCol, blind.mul(0.45));
      const cAO = smoothstep(0.0, 0.18, min(min(hp.x, float(1).sub(hp.x)), min(hp.y, float(1).sub(hp.y))).add(select(hitBack, 0.05, 0.12)));
      const atten = exp(tHit.mul(-0.85)).mul(float(0.55).add(cAO.mul(0.45)));
      const ndotv = clamp(rd.z.negate().div(max(length(rd), 1e-4)), 0, 1);
      const fresnel = pow(float(1).sub(ndotv), 3.0);
      const roomC = mix(surfCol.mul(atten).mul(mix(0.55, 0.65, isShop)), c.mul(0.85), fresnel);
      c.assign(mix(c, roomC, fWin.mul(0.82)));
      if (g.glassPbr) {
        const glOn = live(() => g.glassPbr.on.value), gUv = uv().mul(4.4);
        const gAlb = texHandle(() => g.glassPbr.tex.albedo.value, "glAlb", "2d").sample(gUv).rgb.div(0.925);
        const gAo = texHandle(() => g.glassPbr.tex.orm.value, "glOrm", "2d").sample(gUv).r;
        c.assign(select(glOn.greaterThan(0.5), c.mul(mix(vec3(1), gAlb.mul(mix(float(1), gAo, 0.35)), float(0.25).add(fWin.mul(0.65)))), c));
      }
    }

    // Characters (charMat / crowdMaterial / crowdSkinMaterial)
    if ((g.people || g.char)?.tex && builder.hasGeometryAttribute("uv")) {
      const T = (g.people || g.char).tex;
      const mode = g.char?.mode || "";
      const FT = (mode === "face" && g.char?.faceTex) ? g.char.faceTex : T;
      const uOn = T.uOn ? live(() => T.uOn.value) : float(0);
      const uFace = FT.uFace ? live(() => FT.uFace.value) : float(0);
      const skinOn = mode === "face" ? uFace : uOn;
      const vUv = uv();
      const fabT = mod(floor(vChar.y.add(0.5)), 16.0);
      const fabUv = fract(vUv.mul(10.0)).add(vec2(mod(fabT, 4.0), float(3.0).sub(floor(fabT.div(4.0))))).div(vec2(4.0, 4.0));
      const isSkin = vChar.x.greaterThan(0.5).and(vChar.x.lessThan(1.5));
      const isFab = vChar.x.greaterThan(1.5).and(vChar.x.lessThan(2.5));
      const isHair = vChar.x.greaterThan(2.5).and(vChar.x.lessThan(3.5));

      const sTex = texHandle(() => (mode === "face" ? FT.tFace?.value : T.tSkin?.value), mode === "face" ? "tFace" : "tSkin", "2d").sample(vUv);
      const fTex = texHandle(() => T.tFab?.value, "tFab", "2d").sample(fabUv).grad(dFdx(vUv.mul(10)).div(vec2(4, 4)), dFdy(vUv.mul(10)).div(vec2(4, 4)));
      const cTex = texHandle(() => T.tCloth?.value, "tCloth", "2d").sample(vUv);
      const hTex = texHandle(() => T.tHair?.value, "tHair", "2d").sample(vec2(fract(vUv.x.mul(4)), vUv.y));

      If(isSkin.and(skinOn.greaterThan(0.5)), () => { c.mulAssign(sTex.rgb.mul(1.44)); });
      If(uOn.greaterThan(0.5), () => {
        If(isFab, () => {
          c.mulAssign(fTex.rgb);
          If(vChar.y.lessThan(15.5), () => { c.mulAssign(cTex.rgb); });
        }).ElseIf(isHair, () => {
          c.mulAssign(float(0.75).add(hTex.r.mul(0.35)));
        });
      });
    }

    // Hair cards (cardMaterial)
    if (g.hair?.tex && builder.hasGeometryAttribute("uv")) {
      const T = g.hair.tex;
      const uOn = live(() => T.uOn.value);
      const ht = texSample(() => T.tHair.value, uv(), "tHair");
      const hr = select(uOn.greaterThan(0.5), ht.r, float(1));
      c.mulAssign(float(0.62).add(hr.mul(0.3)));
    }

    // Country terrain ground.js
    if (g.ground?.uni) {
      const G = g.ground, U = G.uni;
      const p = positionWorld.xz;
      const far = clamp(float(1).sub(length(dFdx(p).add(dFdy(p))).div(3.0)), 0, 1);
      const dist = length(cameraPosition.sub(positionWorld));
      const uNear = uniform(U.uNear.value);
      const near = live(() => U.uTex.value).mul(float(1).sub(smoothstep(uNear.x, uNear.y, dist)));
      const uTime = live(() => U.uTime.value);
      const uMirror = live(() => U.uMirror.value);
      const uStubble = live(() => U.uStubble.value);
      const uCover = live(() => U.uCover.value);
      const uRows = uniform(G.rows);
      const uRowSoil = uniform(new Color(G.rowSoil));
      const uGeo = uniform(G.geo ? 1 : 0);

      const nw = normalize(normalWorldGeometry);
      const slope = float(1).sub(clamp(nw.y, 0, 1));
      const blk = floor(p.div(190.0)), a = lmH(blk).mul(1.57);
      const ca = cos(a), sa = sin(a);
      const q = vec2(ca.mul(p.x).sub(sa.mul(p.y)), sa.mul(p.x).add(ca.mul(p.y)));
      const sz = vec2(float(24).add(lmH(blk.add(3)).mul(10)), float(15).add(lmH(blk.add(7)).mul(6)));
      const cell = floor(q.div(sz)), f = fract(q.div(sz)).mul(sz);
      const h0 = lmH(cell.add(blk.mul(17)));
      const bund0 = float(1).sub(smoothstep(0.12, 0.45, min(min(f.x, sz.x.sub(f.x)), min(f.y, sz.y.sub(f.y)))));
      const e = abs(fract(p.div(190)).sub(0.5)).mul(190);
      const canal0 = smoothstep(93.0, 94.2, max(e.x, e.y));
      const band = positionWorld.y.div(1.6), bf = fract(band);
      const seg = lmH(vec2(floor(band), floor(dot(p, vec2(0.7, 0.7)).div(30))));
      const terr = smoothstep(0.015, 0.05, slope).mul(float(1).sub(uGeo));
      const tb = float(1).sub(smoothstep(0.0, 0.14, min(bf, float(1).sub(bf)).mul(1.6)));
      const h = mix(h0, seg, terr), bund = mix(bund0, tb, terr), canal = canal0.mul(float(1).sub(terr));
      const waterC = vec3(0.55, 0.68, 0.72), bundC = vec3(0.36, 0.45, 0.22);
      const flood = uMirror.mul(step(0.35, h)), cut = uStubble.mul(step(0.5, h));
      const h2 = lmH(cell.mul(2.7).add(blk.mul(5)).add(11));
      const rows = lmN2(vec2(q.x.mul(0.06), q.y.mul(1.6))).sub(0.5);
      const sheen = smoothstep(0.5, 0.9, lmN2(p.div(16).add(vec2(uTime.mul(0.7), uTime.mul(0.25)))));
      const riceB = c.mul(float(0.84).add(h.mul(0.3))).mul(mix(vec3(1), vec3(0.9, 1.05, 0.86), h2.mul(h2)))
        .mul(float(1).add(rows.mul(0.07).add(sheen.mul(0.13)).mul(far).mul(float(1).sub(uMirror))));
      const bw = float(0.18).add(max(uMirror, uStubble).mul(0.5));
      const rice0 = mix(mix(riceB, waterC.mul(float(0.9).add(h.mul(0.2))), flood), vec3(0.62, 0.52, 0.34).mul(float(0.78).add(h2.mul(0.4))), cut);
      const rice = mix(mix(rice0, bundC, bund.mul(bw)), waterC.mul(0.8), canal);
      const field0 = c.mul(float(0.78).add(lmH(cell.mul(1.3).add(5)).mul(0.44)));
      const field = mix(mix(field0, field0.mul(float(0.72).add(step(0.5, fract(positionWorld.y.div(0.9))).mul(0.28))), terr), bundC, bund.mul(0.5));

      const cr0 = lmN2(p.div(6)).mul(0.65).add(lmN2(p.div(2.6)).mul(0.35));
      const forest = c.mul(float(0.55).add(smoothstep(0.25, 0.75, cr0).mul(0.75))).mul(float(0.85).add(lmN2(p.div(23)).mul(0.3))).toVar();
      const rowsW = select(uRows.greaterThan(0), float(1).sub(smoothstep(0.012, 0.035, slope)), float(0));
      If(rowsW.greaterThan(0), () => {
        const rq = q.div(uRows), row = floor(rq.y), ay = abs(fract(rq.y).sub(0.5));
        const w = float(0.3).add(lmN2(vec2(rq.x.mul(2.2), row.mul(3.1))).mul(0.13)).sub(step(0.95, lmH(vec2(floor(rq.x.mul(0.7)), row))).mul(0.25));
        const crown = float(1).sub(smoothstep(w, w.add(0.07), ay));
        const aa = clamp(float(1.6).sub(length(dFdx(rq).add(dFdy(rq))).mul(2)), 0, 1);
        const bushC = c.mul(float(0.34).add(lmN2(vec2(rq.x.mul(3), row)).mul(0.26)).add(float(0.22).mul(float(1).sub(ay.div(max(w, 0.05))))));
        const rowsC = mix(mix(uRowSoil.mul(float(0.8).add(lmN2(p.div(7)).mul(0.3))), bushC, mix(0.6, crown, aa)), uRowSoil.mul(float(0.85).add(lmN2(p.div(5)).mul(0.2))), smoothstep(93.4, 94.0, max(e.x, e.y)).mul(0.75));
        forest.assign(mix(forest, rowsC, rowsW));
      });
      const col = mix(c, c.mul(float(1).sub(vLu.x).sub(vLu.y).sub(vLu.z)).add(rice.mul(vLu.x)).add(field.mul(vLu.y)).add(forest.mul(vLu.z)), far).toVar();
      const px = length(dFdx(p).add(dFdy(p))), farF = smoothstep(0.6, 3.0, px), aa2 = float(1).sub(smoothstep(12.0, 45.0, px));
      const st = lmN2(p.div(30)).mul(0.7).add(lmN2(p.div(11)).mul(0.3));
      const forFar = mix(c.mul(mix(0.66, float(0.42).add(st.mul(0.5)), aa2)), mix(uRowSoil, c.mul(0.6), 0.6), rowsW);
      col.assign(mix(col, forFar, vLu.z.mul(farF)));
      const riser = float(1).sub(smoothstep(0.0, 0.22, bf)).mul(terr);
      col.mulAssign(float(1).sub(riser.mul(0.18).mul(vLu.x.add(vLu.y)).mul(far)));

      // Near 8-layer DataArrayTexture blend
      If(near.greaterThan(0), () => {
        const gaTex = texHandle(() => U.uGA.value, "uGA", "arr");
        const uTile = uniformArray(U.uTile.value, "float");
        const gx = dFdx(p), gy = dFdy(p);
        const mv = smoothstep(0.3, 0.7, lmN2(p.div(9)));
        const A = vec4(0).toVar();
        const wArr = [vW0.x, vW0.y, vW0.z, vW0.w, vW1.x, vW1.y, vW1.z, vW1.w];
        for (let i = 0; i < 8; i++) {
          const wi = wArr[i];
          If(wi.greaterThanEqual(0.02), () => {
            const t = float(1).div(uTile.element(i));
            const u1 = p.mul(t), u2 = vec2(p.y, p.x.negate()).mul(t.mul(0.37)).add(0.31);
            const a1 = gaTex.sample(u1).depth(i).grad(gx.mul(t), gy.mul(t));
            const a2 = gaTex.sample(u2).depth(i).grad(gx.mul(t.mul(0.37)), gy.mul(t.mul(0.37)));
            A.addAssign(mix(a1, a2, mv).mul(wi));
          });
        }
        const sw = vW0.x.add(vW0.y).add(vW0.z).add(vW0.w).add(vW1.x).add(vW1.y).add(vW1.z).add(vW1.w);
        If(sw.greaterThan(0.05), () => {
          A.divAssign(sw);
          const alb = A.rgb.mul(float(0.88).add(lmN2(p.div(13)).mul(0.24)));
          const tg = float(1).div(uTile.element(4));
          const gr = gaTex.sample(p.mul(tg)).depth(4).grad(gx.mul(tg), gy.mul(tg)).rgb;
          const grM = max(gaTex.sample(vec2(0.5, 0.5)).depth(4).level(20).rgb, vec3(0.005));
          const forN = mix(alb, forest.mul(gr).div(grM), smoothstep(35.0, 90.0, dist));
          const canopy = select(uCover.greaterThan(0), smoothstep(uCover.mul(0.7), uCover, dist), float(1));
          const riceN0 = mix(alb, riceB.mul(gr).div(grM), canopy.mul(float(1).sub(cut)));
          const riceN1 = mix(riceN0, riceB.mul(vec3(0.95, 0.85, 0.62)).mul(float(0.7).add(gr.mul(0.45).div(grM))), cut.mul(0.85));
          const riceN = mix(riceN1, gr.mul(0.9), bund.mul(bw));
          const fieldN = alb.mul(clamp(dot(field, vec3(0.333)).div(max(dot(c, vec3(0.333)), 0.01)), 0.55, 1.35));
          const nearC = mix(mix(mix(alb, fieldN, vLu.y), forN, vLu.z.div(max(float(1).sub(vLu.x), 0.01))), riceN, vLu.x);
          col.assign(mix(col, nearC, near));
        });
      });

      const wet = clamp(vLu.w.add(vLu.x.mul(max(flood, canal))), 0, 1);
      const uNight = live(() => U.uNight.value);
      const deep = mix(vec3(0.16, 0.2, 0.14), vec3(0.05, 0.07, 0.08), uNight);
      col.assign(mix(col, mix(deep, col.mul(0.5), 0.35), wet));
      c.assign(col);
    }

    return c;
  })();

  // --- Roughness & Metalness nodes (Standard PBR tier) ------------------------------------------------------------
  if (isStd) {
    if (useFacPbr) {
      if (g.glassPbr) {
        N.roughnessNode = Fn((_, builder) => {
          if (!builder.hasGeometryAttribute("uv")) return float(m.roughness ?? 0.85);
          const fPbr = texSample(() => facPbrHint.pbr, uv(), "facPbr").rgb;
          const glOn = live(() => g.glassPbr.on.value);
          const gOrm = texHandle(() => g.glassPbr.tex.orm.value, "glOrm", "2d").sample(uv().mul(4.4)).rgb;
          return clamp(select(glOn.greaterThan(0.5), mix(fPbr.g, fPbr.g.mul(float(0.45).add(gOrm.g.mul(1.1))), 0.85), fPbr.g), 0.04, 1.0);
        })();
        N.metalnessNode = Fn((_, builder) => {
          if (!builder.hasGeometryAttribute("uv")) return float(m.metalness ?? 0.0);
          const fPbr = texSample(() => facPbrHint.pbr, uv(), "facPbr").rgb;
          const fWin = smoothstep(0.25, 0.65, fPbr.r);
          const glOn = live(() => g.glassPbr.on.value);
          const gOrm = texHandle(() => g.glassPbr.tex.orm.value, "glOrm", "2d").sample(uv().mul(4.4)).rgb;
          return clamp(select(glOn.greaterThan(0.5), mix(fPbr.b, max(fPbr.b, gOrm.b.mul(0.65)), float(0.25).add(fWin.mul(0.75))), fPbr.b), 0.0, 1.0);
        })();
      } else {
        N.roughnessNode = Fn((_, builder) => {
          const baseR = builder.hasGeometryAttribute("uv") ? clamp(texSample(() => facPbrHint.pbr, uv(), "facPbr").g, 0.04, 1.0) : float(m.roughness ?? 0.85);
          if (g.surface?.pbr) {
            const { sfOn, sfM, sfOrm } = surfacePbrOrm(g.surface, builder);
            return clamp(select(sfOn.greaterThan(0.5), mix(baseR, sfOrm.g, sfM), baseR), 0.04, 1.0);
          }
          return baseR;
        })();
        N.metalnessNode = Fn((_, builder) => {
          const baseM = builder.hasGeometryAttribute("uv") ? clamp(texSample(() => facPbrHint.pbr, uv(), "facPbr").b, 0.0, 1.0) : float(m.metalness ?? 0.0);
          if (g.surface?.pbr) {
            const { sfOn, sfM, sfOrm } = surfacePbrOrm(g.surface, builder);
            return clamp(select(sfOn.greaterThan(0.5), mix(baseM, sfOrm.b, sfM), baseM), 0.0, 1.0);
          }
          return baseM;
        })();
      }
    } else if (g.surface?.pbr) {
      const sf = g.surface;
      N.roughnessNode = Fn((_, builder) => {
        const { sfM, sfOn, sfOrm } = surfacePbrOrm(sf, builder);
        const isGrass = !sf.alt && sf.cls === 15;
        let r = sf.wet ? mix(float(0.86), float(0.96), clamp(sfOrm.g.sub(0.55).div(0.40), 0.0, 1.0))
          : sf.kind === "wall" ? mix(float(m.roughness ?? 0.85), sfOrm.g, sfM)
            : sfOrm.g;
        if (isGrass) {
          const sfMac = lmFbm(positionWorld.xz.mul(0.085)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.26).add(3.7)).mul(0.35));
          r = r.mul(mix(1.08, 0.90, sfMac));
        }
        if (sf.wet) {
          const uWet = live(() => sf.wet.uWet.value);
          const sfPn = lmFbm(positionWorld.xz.mul(0.16)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.47).add(5.3)).mul(0.35));
          const sfDamp = smoothstep(0.0, 0.35, uWet);
          const sfPud = smoothstep(float(0.60).sub(uWet.mul(0.34)), float(0.80).sub(uWet.mul(0.26)), sfPn.add(float(1).sub(sfOrm.r).mul(0.20))).mul(smoothstep(0.02, 0.18, uWet));
          r = mix(mix(r, r.mul(0.55), sfDamp), float(0.10), sfPud);
        }
        return select(sfOn.greaterThan(0.5), clamp(r, 0.04, 1.0), float(m.roughness ?? 0.85));
      })();
      N.metalnessNode = Fn((_, builder) => {
        const { sfM, sfOn, sfOrm } = surfacePbrOrm(sf, builder);
        const sfB = sf.kind === "wall" ? mix(float(m.metalness ?? 0.0), sfOrm.b, sfM) : sfOrm.b;
        return select(sfOn.greaterThan(0.5), clamp(sfB, 0.0, 1.0), float(m.metalness ?? 0.0));
      })();
    } else if (g.surface?.kind === "lm" && g.surface.tex && g.surface.tile && g.surface.rough && g.surface.metal) {
      const sf = g.surface, T = sf.tex;
      N.roughnessNode = Fn((_, builder) => {
        const lmOn = live(() => T.lmOn.value);
        const nrmTex = texHandle(() => T.lmNrm.value, "lmNrm", "2d");
        const lmS = clamp(int(builder.hasGeometryAttribute("surf") ? attribute("surf", "float").add(0.5) : float(0)), 0, 20);
        const lmK = float(lmS.sub(1));
        const lmTileA = uniformArray(sf.tile, "float");
        const lmRoughA = uniformArray(sf.rough, "float");
        const lmP = positionWorld.div(lmTileA.element(lmS));
        const nw = normalize(normalWorldGeometry);
        const lmW0 = pow(abs(nw), vec3(4.0)).toConst();
        const lmW = lmW0.div(max(lmW0.x.add(lmW0.y).add(lmW0.z), 1e-4));
        const lmR = select(
          lmOn.greaterThan(0.5).and(lmS.greaterThanEqual(1)),
          atlasSample(nrmTex, lmP.zy, lmK).b.mul(lmW.x).add(atlasSample(nrmTex, lmP.xz, lmK).b.mul(lmW.y)).add(atlasSample(nrmTex, lmP.xy, lmK).b.mul(lmW.z)),
          float(0.5),
        );
        return clamp(lmRoughA.element(lmS).mul(float(0.4).add(lmR.mul(1.2))), 0.04, 1.0);
      })();
      N.metalnessNode = Fn((_, builder) => {
        const lmS = clamp(int(builder.hasGeometryAttribute("surf") ? attribute("surf", "float").add(0.5) : float(0)), 0, 20);
        return uniformArray(sf.metal, "float").element(lmS);
      })();
    } else if (g.surface && g.surface.kind !== "lm" && g.surface.tex && g.surface.tile) {
      const sf = g.surface, T = sf.tex;
      N.roughnessNode = Fn((_, builder) => {
        const lmOn = live(() => T.lmOn.value);
        const nrmTex = texHandle(() => T.lmNrm.value, "lmNrm", "2d");
        const cls = sf.cls, tileCls = sf.tile[cls], tileTon = sf.tile[19];
        const sfTon = sf.kind === "roof" && builder.hasGeometryAttribute("uv") ? uv().x.greaterThan(500.0) : bool(false);
        const sfK = select(sfTon, float(18), float(cls - 1));
        const sfQ = sf.kind === "roof" && builder.hasGeometryAttribute("uv")
          ? select(sfTon, vec2(uv().y, uv().x.sub(1000.0)).div(tileTon), uv().div(tileCls))
          : sf.kind === "wall"
            ? (() => { const sfF = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), sfH = sfF.xz, sfL = length(sfH); return select(sfL.greaterThan(0.5), vec2(dot(positionWorld.xz, vec2(sfH.y.negate(), sfH.x).div(sfL)), positionWorld.y), positionWorld.xz).div(tileCls); })()
            : vec2(positionWorld.x, positionWorld.z.negate()).add(cls === 20 ? positionWorld.y : 0).div(tileCls);
        const sfM = sf.kind === "wall" && m.map && builder.hasGeometryAttribute("uv")
          ? smoothstep(0.45, 0.7, dot(texSample(() => m.map, uv(), "map").rgb, vec3(0.3, 0.59, 0.11)))
          : float(1);
        const sfB = atlasSample(nrmTex, sfQ, sfK, 0.85);
        const baseR = float(m.roughness ?? 0.85).mul(mix(1.0, float(0.4).add(sfB.b.mul(1.2)), sfM));
        const r = select(sfTon, float(0.40).mul(float(0.4).add(sfB.b.mul(1.2))), baseR);
        return select(lmOn.greaterThan(0.5), clamp(r, 0.04, 1.0), float(m.roughness ?? 0.85));
      })();
      if (sf.kind === "roof") {
        N.metalnessNode = Fn((_, builder) => {
          const lmOn = live(() => T.lmOn.value);
          const sfTon = builder.hasGeometryAttribute("uv") ? uv().x.greaterThan(500.0) : bool(false);
          return select(lmOn.greaterThan(0.5).and(sfTon), float(0.50), float(m.metalness ?? 0.0));
        })();
      }
    } else if (g.rm) {
      if (packRm && vAux) {
        N.roughnessNode = Fn(() => clamp(vAux.y, 0.04, 1.0))();
        N.metalnessNode = Fn(() => clamp(vAux.z, 0.0, 1.0))();
      } else {
        if (!m.roughnessMap) {
          N.roughnessNode = Fn((_, builder) => {
            if (!builder.hasGeometryAttribute("rm")) return float(m.roughness ?? 0.8);
            return clamp(attribute("rm", "vec2").x, 0.04, 1.0);
          })();
        }
        if (!m.metalnessMap) {
          N.metalnessNode = Fn((_, builder) => {
            if (!builder.hasGeometryAttribute("rm")) return float(m.metalness ?? 0.0);
            return clamp(attribute("rm", "vec2").y, 0.0, 1.0);
          })();
        }
      }
    } else if ((g.people || g.char)?.tex) {
      const T = (g.people || g.char).tex;
      const mode = g.char?.mode || "";
      const FT = (mode === "face" && g.char?.faceTex) ? g.char.faceTex : T;
      N.roughnessNode = Fn((_, builder) => {
        const baseR = select(vChar.x.lessThan(0.5), float(0.18), select(vChar.x.lessThan(1.5), float(0.6), select(vChar.x.lessThan(2.5), float(0.88), select(vChar.x.lessThan(3.5), float(0.95), float(0.82))))).toVar();
        if (!builder.hasGeometryAttribute("uv")) return baseR;
        const uOn = T.uOn ? live(() => T.uOn.value) : float(0), uFace = FT.uFace ? live(() => FT.uFace.value) : float(0), skinOn = mode === "face" ? uFace : uOn;
        const vUv = uv(), fabT = mod(floor(vChar.y.add(0.5)), 16.0);
        const fabUv = fract(vUv.mul(10.0)).add(vec2(mod(fabT, 4.0), float(3.0).sub(floor(fabT.div(4.0))))).div(vec2(4.0, 4.0));
        const sA = texHandle(() => (mode === "face" ? FT.tFace?.value : T.tSkin?.value), mode === "face" ? "tFace" : "tSkin", "2d").sample(vUv).a;
        const fA = texHandle(() => T.tFab?.value, "tFab", "2d").sample(fabUv).a;
        If(vChar.x.greaterThan(0.5).and(vChar.x.lessThan(1.5)).and(skinOn.greaterThan(0.5)), () => { baseR.assign(sA); });
        If(vChar.x.greaterThan(1.5).and(vChar.x.lessThan(2.5)).and(uOn.greaterThan(0.5)), () => { baseR.assign(fA); });
        return baseR;
      })();
    } else if (g.ground?.uni) {
      const G = g.ground, U = G.uni;
      N.roughnessNode = Fn(() => {
        const dist = length(cameraPosition.sub(positionWorld)), uNear = uniform(U.uNear.value);
        const near = live(() => U.uTex.value).mul(float(1).sub(smoothstep(uNear.x, uNear.y, dist)));
        const r = float(0.92).toVar();
        If(near.greaterThan(0), () => {
          const gaTex = texHandle(() => U.uGA.value, "uGA", "arr"), uTile = uniformArray(U.uTile.value, "float");
          const p = positionWorld.xz, gx = dFdx(p), gy = dFdy(p), mv = smoothstep(0.3, 0.7, lmN2(p.div(9)));
          const aSum = float(0).toVar(), wArr = [vW0.x, vW0.y, vW0.z, vW0.w, vW1.x, vW1.y, vW1.z, vW1.w];
          for (let i = 0; i < 8; i++) {
            If(wArr[i].greaterThanEqual(0.02), () => {
              const t = float(1).div(uTile.element(i));
              const u1 = p.mul(t), u2 = vec2(p.y, p.x.negate()).mul(t.mul(0.37)).add(0.31);
              aSum.addAssign(mix(gaTex.sample(u1).depth(i).grad(gx.mul(t), gy.mul(t)).a, gaTex.sample(u2).depth(i).grad(gx.mul(t.mul(0.37)), gy.mul(t.mul(0.37))).a, mv).mul(wArr[i]));
            });
          }
          const sw = vW0.x.add(vW0.y).add(vW0.z).add(vW0.w).add(vW1.x).add(vW1.y).add(vW1.z).add(vW1.w);
          If(sw.greaterThan(0.05), () => { r.assign(mix(r, aSum.div(sw), near)); });
        });
        const wet = groundWet(vLu, positionWorld.xz, positionWorld.y, normalize(normalWorldGeometry), live(() => U.uMirror.value), uniform(G.geo ? 1 : 0));
        return mix(r, float(1.0), wet);
      })();
    } else if (vFolP) {
      N.roughnessNode = Fn((_, builder) => {
        if (!builder.hasGeometryAttribute("uv")) return float(m.roughness ?? 0.65);
        const F = g.folPbr, u = uv();
        const isLeaf = vAux ? vAux.y.greaterThan(0.5) : bool(false);
        const isBark = not(isLeaf).and(u.x.greaterThanEqual(0.040)).and(u.x.lessThan(0.063)).and(u.y.lessThan(0.188));
        const barkK = step(0.060, u.y).add(step(0.103, u.y)).add(step(0.145, u.y));
        const bp = vFolP.div(1.15);
        const bn = normalize(cross(dFdx(vFolP), dFdy(vFolP)).add(1e-6));
        const bw0 = pow(abs(bn), vec3(4.0)).toConst(), bw = bw0.div(max(bw0.x.add(bw0.y).add(bw0.z), 1e-5));
        const bux = bp.zy, buy = bp.xz, buz = bp.xy;
        const bR = folTex.barkOrm.sample(bux).depth(barkK).grad(dFdx(bux), dFdy(bux)).g.mul(bw.x)
          .add(folTex.barkOrm.sample(buy).depth(barkK).grad(dFdx(buy), dFdy(buy)).g.mul(bw.y))
          .add(folTex.barkOrm.sample(buz).depth(barkK).grad(dFdx(buz), dFdy(buz)).g.mul(bw.z));
        const fR = folTex.folOrm.sample(u).g;
        const uBarkOn = live(() => F.uBarkOn.value), uFolOn = live(() => F.uFolPbrOn.value);
        const r = float(m.roughness ?? 0.65).toVar();
        r.assign(select(isLeaf.and(uFolOn.greaterThan(0.5)), fR, r));
        r.assign(select(isBark.and(uBarkOn.greaterThan(0.5)), bR, r));
        return clamp(r, 0.04, 1.0);
      })();
    }
  }

  // --- Normal perturbation node (use normalViewGeometry / normalWorldGeometry to avoid circularity!) ---------------
  const needNormal = !!(useFacPbr || g.leafy || g.wind || g.surface?.pbr || (g.surface?.tex && g.surface?.tile) || (isStd && (g.people || g.char)?.tex) || g.ground?.uni);
  if (needNormal) {
    N.normalNode = Fn((_, builder) => {
      const nView = normalViewGeometry.toVar();
      if (g.wind && m.side === 2) {
        // Keep outward normal on back faces of DoubleSide leaf cards (matches WebGL normal *= faceDirection)
        nView.assign(normalViewGeometry);
      }
      if (vFolP && builder.hasGeometryAttribute("uv")) {
        const F = g.folPbr, u = uv();
        const isLeaf = vAux ? vAux.y.greaterThan(0.5) : bool(false);
        const isBark = not(isLeaf).and(u.x.greaterThanEqual(0.040)).and(u.x.lessThan(0.063)).and(u.y.lessThan(0.188));
        const barkK = step(0.060, u.y).add(step(0.103, u.y)).add(step(0.145, u.y));
        const bp = vFolP.div(1.15);
        const bn = normalize(cross(dFdx(vFolP), dFdy(vFolP)).add(1e-6));
        const bw0 = pow(abs(bn), vec3(4.0)).toConst(), bw = bw0.div(max(bw0.x.add(bw0.y).add(bw0.z), 1e-5));
        const bux = bp.zy, buy = bp.xz, buz = bp.xy;
        const fNrm = folTex.folNrm.sample(u).xyz.mul(2).sub(1);
        const bnx = folTex.barkNrm.sample(bux).depth(barkK).grad(dFdx(bux), dFdy(bux)).xy.mul(2).sub(1);
        const bny = folTex.barkNrm.sample(buy).depth(barkK).grad(dFdx(buy), dFdy(buy)).xy.mul(2).sub(1);
        const bnz = folTex.barkNrm.sample(buz).depth(barkK).grad(dFdx(buz), dFdy(buz)).xy.mul(2).sub(1);
        const bnObj = vec3(float(0), bnx.y, bnx.x).mul(bw.x).add(vec3(bny.x, float(0), bny.y).mul(bw.y)).add(vec3(bnz.x, bnz.y, float(0)).mul(bw.z));
        const dp1 = dFdx(positionWorld), dp2 = dFdy(positionWorld);
        const Nw = normalize(normalWorldGeometry);
        const du1 = dFdx(u), du2 = dFdy(u);
        const det = du1.x.mul(du2.y).sub(du1.y.mul(du2.x));
        const sg = select(det.greaterThan(0), float(1), float(-1));
        const hasDet = abs(det).greaterThan(1e-8);
        const lTw = select(hasDet, normalize(dp1.mul(du2.y).sub(dp2.mul(du1.y)).mul(sg).add(1e-9)), normalize(cross(vec3(0, 1, 0), Nw).add(1e-9)));
        const lBw = select(hasDet, normalize(dp2.mul(du1.x).sub(dp1.mul(du2.x)).mul(sg).add(1e-9)), normalize(cross(Nw, lTw)));
        const leafW = lTw.mul(fNrm.x).add(lBw.mul(fNrm.y)).mul(0.78);
        const fp1 = dFdx(vFolP), fp2 = dFdy(vFolP);
        const r2 = cross(dp2, Nw), r1 = cross(Nw, dp1);
        const bTw = normalize(r2.mul(fp1.x).add(r1.mul(fp2.x)).add(1e-9));
        const bBw = normalize(r2.mul(fp1.y).add(r1.mul(fp2.y)).add(1e-9));
        const bCw = normalize(r2.mul(fp1.z).add(r1.mul(fp2.z)).add(1e-9));
        const barkW = bTw.mul(bnObj.x).add(bBw.mul(bnObj.y)).add(bCw.mul(bnObj.z)).mul(0.85);
        const uBarkOn = live(() => F.uBarkOn.value), uFolOn = live(() => F.uFolPbrOn.value);
        const nOffW = select(isLeaf.and(uFolOn.greaterThan(0.5)), leafW, select(isBark.and(uBarkOn.greaterThan(0.5)), barkW, vec3(0)));
        nView.assign(normalize(nView.add(nOffW.transformNormalByViewMatrix(cameraViewMatrix))));
      }
      if (g.surface?.pbr && isStd) {
        const sf = g.surface, P = sf.pbr, sfOn = live(() => P.on.value);
        const { sfTon, sfQ, dqX, dqY, sfM } = surfacePbrCoords(sf, builder);
        const nrm0 = texHandle(() => sf.slot.normal.value, "sfNrm", "2d").sample(sfQ).grad(dqX, dqY).rgb;
        const sfB = sf.alt ? select(sfTon, texHandle(() => sf.alt.normal.value, "sfAltNrm", "2d").sample(sfQ).grad(dqX, dqY).rgb, nrm0) : nrm0;
        const sfN = normalize(normalWorldGeometry).mul(faceDirection);
        const dp1 = dFdx(positionWorld), dp2 = dFdy(positionWorld);
        const c2 = cross(dp2, sfN), c1 = cross(sfN, dp1);
        const sfT = c2.mul(dqX.x).add(c1.mul(dqY.x)), sfB2 = c2.mul(dqX.y).add(c1.mul(dqY.y));
        const sfI = inversesqrt(max(max(dot(sfT, sfT), dot(sfB2, sfB2)), 1e-12));
        const isGrassN = !sf.alt && sf.cls === 15;
        const isRoadN = !sf.alt && (sf.cls === 7 || sf.cls === 16);
        const sfNear = float(1).sub(smoothstep(16.0, 56.0, length(cameraPosition.sub(positionWorld))));
        const str = sf.kind === "roof" ? float(0.85)
          : sf.kind === "wall" ? float(0.82).mul(mix(0.45, 1.0, sfNear)).mul(sfM)
            : isRoadN ? float(0.82).mul(mix(0.45, 1.0, sfNear))
              : isGrassN ? float(0.80).mul(mix(0.45, 1.0, sfNear))
                : float(0.82);
        const sfW = normalize(sfN.add(sfT.mul(sfI).mul(sfB.x.mul(2).sub(1)).add(sfB2.mul(sfI).mul(sfB.y.mul(2).sub(1))).mul(str))).toVar();
        if (sf.wet) {
          const uWet = live(() => sf.wet.uWet.value), uRain = live(() => sf.wet.uRain.value), uTm = live(() => sf.wet.uTime.value);
          const orm0 = texHandle(() => sf.slot.orm.value, "sfOrm", "2d").sample(sfQ).grad(dqX, dqY).rgb;
          const sfPn = lmFbm(positionWorld.xz.mul(0.16)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.47).add(5.3)).mul(0.35));
          const sfPud = smoothstep(float(0.60).sub(uWet.mul(0.34)), float(0.80).sub(uWet.mul(0.26)), sfPn.add(float(1).sub(orm0.r).mul(0.20))).mul(smoothstep(0.02, 0.18, uWet));
          sfW.assign(normalize(mix(sfW, sfN, sfPud.mul(0.88))));
          const ripFade = smoothstep(65.0, 18.0, length(cameraPosition.sub(positionWorld)));
          const rq = positionWorld.xz.mul(1.45), ri = floor(rq), rf = fract(rq).sub(0.5);
          const rh = lmH(ri), rph = fract(uTm.mul(1.2).add(rh));
          const rdv = rf.sub(vec2(rh, fract(rh.mul(13.7))).sub(0.5).mul(0.5));
          const rd = length(rdv), rrad = rph.mul(0.44);
          const rrng = sin(rd.sub(rrad).mul(42.0)).mul(exp(abs(rd.sub(rrad)).mul(-14.0))).mul(float(1).sub(rph)).mul(smoothstep(0.0, 0.06, rph)).mul(smoothstep(0.45, 0.08, rd));
          const rq2 = positionWorld.xz.mul(2.35).add(vec2(3.7, 7.1)), ri2 = floor(rq2), rf2 = fract(rq2).sub(0.5);
          const rh2 = lmH(ri2), rph2 = fract(uTm.mul(1.45).add(rh2));
          const rdv2 = rf2.sub(vec2(rh2, fract(rh2.mul(17.3))).sub(0.5).mul(0.48));
          const rd2 = length(rdv2), rrad2 = rph2.mul(0.42);
          const rrng2 = sin(rd2.sub(rrad2).mul(38.0)).mul(exp(abs(rd2.sub(rrad2)).mul(-13.0))).mul(float(1).sub(rph2)).mul(smoothstep(0.0, 0.06, rph2)).mul(smoothstep(0.44, 0.08, rd2));
          const rg = rdv.div(max(rd, 1e-4)).mul(rrng).mul(0.65).add(rdv2.div(max(rd2, 1e-4)).mul(rrng2).mul(0.45)).mul(0.25).mul(uRain).mul(sfPud).mul(ripFade);
          sfW.assign(normalize(sfW.add(vec3(rg.x, 0.0, rg.y))));
        }
        nView.assign(select(sfOn.greaterThan(0.5), sfW.transformNormalByViewMatrix(cameraViewMatrix), nView));
      } else if (g.surface?.kind === "lm" && g.surface.tex && g.surface.tile && isStd) {
        const sf = g.surface, T = sf.tex, lmOn = live(() => T.lmOn.value);
        const nrmTex = texHandle(() => T.lmNrm.value, "lmNrm", "2d");
        const lmS = clamp(int(builder.hasGeometryAttribute("surf") ? attribute("surf", "float").add(0.5) : float(0)), 0, 20);
        const lmK = float(lmS.sub(1)), lmTileA = uniformArray(sf.tile, "float"), lmP = positionWorld.div(lmTileA.element(lmS));
        const nw = normalize(normalWorldGeometry);
        const lmW0 = pow(abs(nw), vec3(4.0)).toConst(), lmW = lmW0.div(max(lmW0.x.add(lmW0.y).add(lmW0.z), 1e-4));
        const nx = atlasSample(nrmTex, lmP.zy, lmK).xy.mul(2).sub(1);
        const ny = atlasSample(nrmTex, lmP.xz, lmK).xy.mul(2).sub(1);
        const nz = atlasSample(nrmTex, lmP.xy, lmK).xy.mul(2).sub(1);
        const nW = normalize(nw.add(vec3(0, nx.y, nx.x).mul(lmW.x).add(vec3(ny.x, 0, ny.y).mul(lmW.y)).add(vec3(nz.x, nz.y, 0).mul(lmW.z)).mul(0.8)));
        nView.assign(select(lmOn.greaterThan(0.5).and(lmS.greaterThanEqual(1)), nW.transformNormalByViewMatrix(cameraViewMatrix), nView));
      } else if (g.surface && g.surface.kind !== "lm" && g.surface.tex && g.surface.tile && isStd) {
        const sf = g.surface, T = sf.tex, lmOn = live(() => T.lmOn.value);
        const nrmTex = texHandle(() => T.lmNrm.value, "lmNrm", "2d");
        const cls = sf.cls, tileCls = sf.tile[cls], tileTon = sf.tile[19];
        const sfTon = sf.kind === "roof" && builder.hasGeometryAttribute("uv") ? uv().x.greaterThan(500.0) : bool(false);
        const sfK = select(sfTon, float(18), float(cls - 1));
        const sfQ = sf.kind === "roof" && builder.hasGeometryAttribute("uv")
          ? select(sfTon, vec2(uv().y, uv().x.sub(1000.0)).div(tileTon), uv().div(tileCls))
          : sf.kind === "wall"
            ? (() => { const sfF = normalize(cross(dFdx(positionWorld), dFdy(positionWorld))), sfH = sfF.xz, sfL = length(sfH); return select(sfL.greaterThan(0.5), vec2(dot(positionWorld.xz, vec2(sfH.y.negate(), sfH.x).div(sfL)), positionWorld.y), positionWorld.xz).div(tileCls); })()
            : vec2(positionWorld.x, positionWorld.z.negate()).add(cls === 20 ? positionWorld.y : 0).div(tileCls);
        const sfM = sf.kind === "wall" && m.map && builder.hasGeometryAttribute("uv")
          ? smoothstep(0.45, 0.7, dot(texSample(() => m.map, uv(), "map").rgb, vec3(0.3, 0.59, 0.11)))
          : float(1);
        const sfN = normalize(normalWorldGeometry).mul(faceDirection);
        const sfNearF = float(1).sub(smoothstep(14.0, 42.0, length(cameraPosition.sub(positionWorld))));
        const sfB0 = atlasSample(nrmTex, sfQ, sfK, 0.85);
        const sfB = (sf.kind === "flat" && cls === 20)
          ? (() => { const sfQ2 = vec2(sfQ.x.mul(0.61).sub(sfQ.y.mul(0.39)), sfQ.x.mul(0.39).add(sfQ.y.mul(0.61))).mul(0.63).add(1.7); const sw = smoothstep(0.25, 0.75, lmFbm(positionWorld.xz.mul(0.14).add(2.3))).mul(float(1).sub(sfNearF)).mul(0.72); return mix(sfB0, atlasSample(nrmTex, sfQ2, sfK, 0.85), sw); })()
          : sfB0;
        const dp1 = dFdx(positionWorld), dp2 = dFdy(positionWorld), du1 = dFdx(sfQ), du2 = dFdy(sfQ);
        const c2 = cross(dp2, sfN), c1 = cross(sfN, dp1);
        const sfT = c2.mul(du1.x).add(c1.mul(du2.x)), sfB2 = c2.mul(du1.y).add(c1.mul(du2.y));
        const sfI = inversesqrt(max(max(dot(sfT, sfT), dot(sfB2, sfB2)), 1e-12));
        const sfNStr = sf.kind === "flat"
          ? float(0.80).mul(mix(0.42, 1.0, sfNearF))
          : float(0.8);
        const sfW = normalize(sfN.add(sfT.mul(sfI).mul(sfB.x.mul(2).sub(1)).add(sfB2.mul(sfI).mul(sfB.y.mul(2).sub(1))).mul(sfNStr).mul(sfM)));
        nView.assign(select(lmOn.greaterThan(0.5), sfW.transformNormalByViewMatrix(cameraViewMatrix), nView));
      }
      if (useFacPbr && builder.hasGeometryAttribute("uv")) {
        const fPbr = texSample(() => facPbrHint.pbr, uv(), "facPbr").rgb;
        const fWin = smoothstep(0.25, 0.65, fPbr.r);
        const dp1 = dFdx(positionWorld), dp2 = dFdy(positionWorld), duv1 = dFdx(uv()), duv2 = dFdy(uv());
        const det = duv1.x.mul(duv2.y).sub(duv1.y.mul(duv2.x));
        const Nw0 = normalize(cross(dp1, dp2).add(1e-9));
        const Vw = positionWorld.sub(cameraPosition);
        const Nw = select(dot(Nw0, Vw).greaterThan(0), Nw0.negate(), Nw0);
        const sg = select(det.greaterThan(0), float(1), float(-1));
        const hasDet = abs(det).greaterThan(1e-8);
        const fTw = select(hasDet, normalize(dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(sg).add(1e-9)), normalize(cross(vec3(0, 1, 0), Nw).add(1e-9)));
        const fBw = select(hasDet, normalize(dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(sg).add(1e-9)), normalize(cross(Nw, fTw)));
        const fn0 = texSample(() => facPbrHint.nrm, uv(), "facNrm").xyz.mul(2).sub(1);
        let fn = fn0;
        if (g.glassPbr) {
          const glOn = live(() => g.glassPbr.on.value);
          const gn = texHandle(() => g.glassPbr.tex.normal.value, "glNrm", "2d").sample(uv().mul(4.4)).xyz.mul(2).sub(1);
          fn = select(glOn.greaterThan(0.5), vec3(fn0.xy.add(gn.xy.mul(float(0.45).add(fWin.mul(0.35)))), fn0.z), fn0);
        }
        const fnW = fTw.mul(fn.x).add(fBw.mul(fn.y)).mul(float(0.85).mul(float(1).sub(fWin.mul(0.7))));
        nView.assign(normalize(nView.add(fnW.transformNormalByViewMatrix(cameraViewMatrix))));
      }
      if (g.leafy) {
        const lw = positionWorld.mul(2.1);
        const dapple = vec3(gmN(lw.xy.mul(1.3)), gmN(lw.yz.mul(1.3).add(5.0)), gmN(lw.zx.mul(1.3).add(9.0))).sub(0.5).mul(1.4);
        const nw = normalWorldGeometry;
        const upBias = select(nw.y.lessThan(0.15), vec3(0, 1, 0).transformNormalByViewMatrix(cameraViewMatrix).mul(0.45), vec3(0));
        nView.assign(select(vAux.y.greaterThan(0.5), normalize(nView.add(dapple).add(upBias)), nView));
      }
      if (isStd && (g.people || g.char)?.tex && builder.hasGeometryAttribute("uv")) {
        const T = (g.people || g.char).tex, mode = g.char?.mode || "";
        const FT = (mode === "face" && g.char?.faceTex) ? g.char.faceTex : T;
        const uOn = T.uOn ? live(() => T.uOn.value) : float(0), uFace = FT.uFace ? live(() => FT.uFace.value) : float(0), skinOn = mode === "face" ? uFace : uOn;
        const vUv = uv(), fabT = mod(floor(vChar.y.add(0.5)), 16.0);
        const fabUv = fract(vUv.mul(10.0)).add(vec2(mod(fabT, 4.0), float(3.0).sub(floor(fabT.div(4.0))))).div(vec2(4.0, 4.0));
        const isSkin = vChar.x.greaterThan(0.5).and(vChar.x.lessThan(1.5)).and(skinOn.greaterThan(0.5));
        const isFab = vChar.x.greaterThan(1.5).and(vChar.x.lessThan(2.5)).and(uOn.greaterThan(0.5));
        If(isSkin.or(isFab), () => {
          const skN = texHandle(() => (mode === "face" ? FT.tFaceN?.value : T.tSkinN?.value), mode === "face" ? "tFaceN" : "tSkinN", "2d").sample(vUv).xyz;
          const fbN = texHandle(() => T.tFabN?.value, "tFabN", "2d").sample(fabUv).grad(dFdx(vUv.mul(10)).div(vec2(4, 4)), dFdy(vUv.mul(10)).div(vec2(4, 4))).xyz;
          const mn = select(vChar.x.lessThan(1.5), skN, fbN).mul(2).sub(1).toVar();
          If(isFab.and(vChar.y.lessThan(15.5)), () => {
            const mc = texHandle(() => T.tClothN?.value, "tClothN", "2d").sample(vUv).xyz.mul(2).sub(1);
            mn.assign(normalize(vec3(mn.xy.add(mc.xy.mul(0.85)), max(0.15, mn.z.mul(mc.z)))));
          });
          if (mode === "face") {
            If(vChar.y.greaterThan(2.0), () => {
              const fv = float(1).sub(vUv.y);
              const fh = smoothstep(0.68, 0.74, fv).mul(float(1).sub(smoothstep(0.86, 0.9, fv))).mul(sin(fv.mul(260.0)));
              const ec = vec2(abs(vUv.x.sub(0.5)).sub(0.11), fv.sub(0.55)), r = length(ec), a = atan(ec.y, ec.x);
              const cf = float(1).sub(smoothstep(0.02, 0.06, r)).mul(step(0.0, ec.x)).mul(sin(a.mul(14.0)));
              const ue = float(1).sub(smoothstep(0.0, 0.04, abs(fv.sub(0.505)))).mul(float(1).sub(smoothstep(0.05, 0.1, abs(abs(vUv.x.sub(0.5)).sub(0.06))))).mul(sin(fv.mul(400.0)));
              mn.y.addAssign(fh.mul(0.3).add(ue.mul(0.2)));
              mn.x.addAssign(cf.mul(0.25));
            });
          }
          const p = positionWorld.sub(cameraPosition), dp1 = dFdx(p), dp2 = dFdy(p), du1 = dFdx(vUv), du2 = dFdy(vUv);
          const nW = normalize(normalWorldGeometry);
          const a = cross(dp2, nW), b = cross(nW, dp1);
          const Tt = a.mul(du1.x).add(b.mul(du2.x)), Bt = a.mul(du1.y).add(b.mul(du2.y));
          const k = inversesqrt(max(max(dot(Tt, Tt), dot(Bt, Bt)), 1e-12));
          const pertW = normalize(mat3(Tt.mul(k), Bt.mul(k), nW).mul(normalize(mn.mul(vec3(1, 1, select(vChar.x.lessThan(1.5), 1.15, 1.05))))));
          nView.assign(pertW.transformNormalByViewMatrix(cameraViewMatrix));
        });
      }
      if (g.ground?.uni) {
        const G = g.ground, nw = normalize(normalWorldGeometry).toVar();
        const p = positionWorld.xz, U = G.uni;
        const dist = length(cameraPosition.sub(positionWorld)), uNear = uniform(U.uNear.value);
        const near = live(() => U.uTex.value).mul(float(1).sub(smoothstep(uNear.x, uNear.y, dist)));
        const cr0 = lmN2(p.div(6)).mul(0.65).add(lmN2(p.div(2.6)).mul(0.35));
        const crx = lmN2(p.add(vec2(1.2, 0)).div(6)).mul(0.65).add(lmN2(p.add(vec2(1.2, 0)).div(2.6)).mul(0.35));
        const crz = lmN2(p.add(vec2(0, 1.2)).div(6)).mul(0.65).add(lmN2(p.add(vec2(0, 1.2)).div(2.6)).mul(0.35));
        const crownN = normalize(vec3(crx.sub(cr0).mul(-6), 1.0, crz.sub(cr0).mul(-6)));
        const far = clamp(float(1).sub(length(dFdx(p).add(dFdy(p))).div(3.0)), 0, 1);
        nw.assign(normalize(mix(nw, mix(nw, crownN, 0.85), vLu.z.mul(far))));
        If(near.greaterThan(0), () => {
          const gnTex = texHandle(() => U.uGN.value, "uGN", "arr"), uTile = uniformArray(U.uTile.value, "float");
          const gx = dFdx(p), gy = dFdy(p), nSum = vec3(0).toVar();
          const wArr = [vW0.x, vW0.y, vW0.z, vW0.w, vW1.x, vW1.y, vW1.z, vW1.w];
          for (let i = 0; i < 8; i++) {
            If(wArr[i].greaterThanEqual(0.02), () => {
              const t = float(1).div(uTile.element(i));
              const ns = gnTex.sample(p.mul(t)).depth(i).grad(gx.mul(t), gy.mul(t)).xyz.mul(2).sub(1);
              nSum.addAssign(vec3(ns.x, ns.z, ns.y.negate()).mul(wArr[i]));
            });
          }
          const sw = vW0.x.add(vW0.y).add(vW0.z).add(vW0.w).add(vW1.x).add(vW1.y).add(vW1.z).add(vW1.w);
          If(sw.greaterThan(0.05), () => {
            nw.assign(normalize(mix(nw, normalize(nw.add(vec3(nSum.x, 0, nSum.z).div(sw).mul(1.2))), near)));
          });
        });
        const wet = groundWet(vLu, p, positionWorld.y, normalize(normalWorldGeometry), live(() => U.uMirror.value), uniform(G.geo ? 1 : 0));
        If(wet.greaterThan(0.01), () => {
          const fade = clamp(float(1).sub(dist.div(260.0)), 0, 1), t = live(() => U.uTime.value);
          const dx = cos(p.x.mul(0.9).add(t.mul(1.3))).mul(0.5).add(cos(p.x.add(p.y).mul(2.3).add(t.mul(2.1))).mul(0.35)).add(cos(p.x.sub(p.y).mul(4.1).sub(t.mul(2.9))).mul(0.2));
          const dz = cos(p.y.mul(0.8).sub(t.mul(1.1))).mul(0.5).add(cos(p.x.add(p.y).mul(2.3).add(t.mul(2.1))).mul(0.35)).sub(cos(p.x.sub(p.y).mul(4.1).sub(t.mul(2.9))).mul(0.2));
          const wn = normalize(vec3(dx.mul(-0.05).mul(fade), 1.0, dz.mul(-0.05).mul(fade)));
          nw.assign(normalize(mix(nw, wn, wet)));
        });
        nView.assign(nw.transformNormalByViewMatrix(cameraViewMatrix));
      }
      return nView;
    })();
  }

  // --- Emissive node (lamps, kit windows, lm flood/windows, facadePbr roomGlow, leaf SSS, hair highlight, skin SSS, ground sky reflection, wet night road puddles, signboards)
  const needEmissive = !!(g.tinted || g.lamp || g.sign || (g.kit && !one) || g.lm?.night || useFacPbr || (g.leafy && g.sun) || g.hair?.tex || (isStd && (g.people || g.char)) || (isStd && g.surface?.pbr && g.surface?.wet && g.surface?.lamps) || g.ground?.uni || m.emissiveMap);
  if (needEmissive) {
    N.emissiveNode = Fn((_, builder) => {
      const em = vec3(0).toVar();
      if (m.emissiveMap || m.emissiveIntensity > 0) {
        const ei = live(() => m.emissiveIntensity);
        const ec = uniform(m.emissive);
        const isSign = !!(g.sign && m.emissiveMap && builder.hasGeometryAttribute("uv") && builder.hasGeometryAttribute("sgR") && builder.hasGeometryAttribute("aFace"));
        const signEmUv = isSign ? uv().mul(attribute("sgR", "vec4").zw).add(attribute("sgR", "vec4").xy) : uv();
        const baseE = m.emissiveMap && builder.hasGeometryAttribute("uv")
          ? texSample(() => m.emissiveMap, signEmUv, "emissiveMap").rgb.mul(ec).mul(ei).mul(isSign ? step(0.5, attribute("aFace", "float")) : float(1))
          : vec3(ec).mul(ei);
        if (useFacPbr && builder.hasGeometryAttribute("uv")) {
          const fPbr = texSample(() => facPbrHint.pbr, uv(), "facPbr").rgb;
          const fWin = smoothstep(0.25, 0.65, fPbr.r);
          const dp1 = dFdx(positionWorld), dp2 = dFdy(positionWorld), duv1 = dFdx(uv()), duv2 = dFdy(uv());
          const det = duv1.x.mul(duv2.y).sub(duv1.y.mul(duv2.x));
          const Nw0 = normalize(cross(dp1, dp2).add(1e-9)), Vw = positionWorld.sub(cameraPosition);
          const Nw = select(dot(Nw0, Vw).greaterThan(0), Nw0.negate(), Nw0);
          const sg = select(det.greaterThan(0), float(1), float(-1)), hasDet = abs(det).greaterThan(1e-8);
          const fTw = select(hasDet, normalize(dp1.mul(duv2.y).sub(dp2.mul(duv1.y)).mul(sg).add(1e-9)), normalize(cross(vec3(0, 1, 0), Nw).add(1e-9)));
          const fBw = select(hasDet, normalize(dp2.mul(duv1.x).sub(dp1.mul(duv2.x)).mul(sg).add(1e-9)), normalize(cross(Nw, fTw)));
          const rd = vec3(dot(Vw, fTw), dot(Vw, fBw), dot(Vw, Nw));
          const isShop = float(1).sub(smoothstep(4.2, 4.8, positionWorld.y));
          const rScale = mix(vec2(8.0, 8.0), vec2(5.5, 4.0), isShop);
          const cellUV = fract(uv().mul(rScale)), roomId = floor(uv().mul(rScale)).add(floor(positionWorld.xz.mul(0.17)));
          const rh = gmH(roomId), depth = float(0.55).add(rh.mul(0.35));
          const tx = select(rd.x.greaterThan(0), float(1), float(0)).sub(cellUV.x).div(select(rd.x.greaterThan(0), max(rd.x, 1e-4), min(rd.x, -1e-4)));
          const ty = select(rd.y.greaterThan(0), float(1), float(0)).sub(cellUV.y).div(select(rd.y.greaterThan(0), max(rd.y, 1e-4), min(rd.y, -1e-4)));
          const tz = depth.negate().div(min(rd.z, -1e-4)), tHit = min(min(tx, ty), tz);
          const hp = vec3(cellUV, 0).add(rd.mul(tHit));
          const hitBack = tz.lessThanEqual(tx).and(tz.lessThanEqual(ty)), hitCeil = not(hitBack).and(ty.lessThanEqual(tx)).and(rd.y.greaterThan(0));
          const cAO = smoothstep(0.0, 0.18, min(min(hp.x, float(1).sub(hp.x)), min(hp.y, float(1).sub(hp.y))).add(select(hitBack, 0.05, 0.12)));
          const atten = exp(tHit.mul(-0.85)).mul(float(0.55).add(cAO.mul(0.45)));
          const lamp = select(hitCeil, smoothstep(mix(0.28, 0.38, isShop), 0.12, length(hp.xz.sub(vec2(0.5, depth.mul(-0.5))))), float(0));
          const fRoomGlow = min(1.45, float(0.38).add(atten.mul(0.62)).add(lamp.mul(mix(0.95, 1.05, isShop))));
          em.addAssign(baseE.mul(mix(1.0, fRoomGlow, fWin)));
        } else {
          em.addAssign(baseE);
        }
      }

      if (g.tinted) {
        const t = vPaint.w;
        const lamps = live(() => g.night?.uLamps?.value ?? 0);
        em.addAssign(select(t.greaterThan(3.5), vec3(2.2, 0.15, 0.1), select(t.greaterThan(2.5), vec3(3.0, 2.6, 1.8), vec3(0))).mul(lamps));
      }

      if (g.kit && !one) {
        const uLamps = g.kit.uLamps || g.night?.uLamps;
        if (uLamps) {
          const lamps = live(() => uLamps.value);
          const vc = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
          const kl = dot(vc, vec3(0.3, 0.59, 0.11));
          const cell = floor(positionWorld.xz.div(4)).add(floor(positionWorld.y.div(3)).mul(7.31));
          const lit = step(0.5, fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5))).mul(step(kl, 0.16)).mul(step(vc.r.add(0.04), vc.b));
          em.addAssign(vec3(1.0, 0.72, 0.42).mul(0.6).mul(lamps).mul(lit));
        }
      }

      if (g.lm?.night && g.lm?.uLmN) {
        const uLmN = live(() => g.lm.uLmN.value);
        const lh = clamp(vLm1.z.div(max(vLm1.x, 1.0)), 0, 1);
        const vc = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(1);
        const alb = m.map && builder.hasGeometryAttribute("uv") ? vc.mul(texSample(() => m.map, uv(), "map").rgb) : vc;
        em.addAssign(vLm0.xyz.mul(alb).mul(uLmN).mul(float(1.1).sub(lh.mul(0.75))));
        const kl = dot(vc, vec3(0.3, 0.59, 0.11));
        em.addAssign(vec3(1.0, 0.72, 0.42).mul(0.9).mul(uLmN).mul(vLm0.w).mul(step(kl, 0.16)).mul(step(vc.r.add(0.04), vc.b)));
      }

      if (g.leafy && g.sun?.uSunUp && g.sun?.uSunDir && g.sun?.uSunColor) {
        const uSunUp = live(() => g.sun.uSunUp.value);
        const uSunDir = uniform(g.sun.uSunDir.value);
        const uSunColor = uniform(g.sun.uSunColor.value);
        const sssV = normalize(cameraPosition.sub(positionWorld)), sssNw = normalize(normalWorldGeometry);
        const sssH = normalize(uSunDir.add(sssNw.mul(0.35)));
        const sssBack = pow(clamp(dot(sssV, sssH.negate()), 0, 1), 3.0);
        const sssRim = pow(float(1).sub(abs(dot(sssNw, sssV))), 1.5);
        const sssUp = float(0.5).add(clamp(dot(sssNw, uSunDir).negate().mul(0.5).add(0.5), 0, 1).mul(0.5));
        const rawC = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(0.4, 0.6, 0.25);
        const rustC = vec3(0.62, 0.2, 0.07).mul(float(0.6).add(dot(rawC, vec3(0.3, 0.59, 0.11)).mul(2.2)));
        const leafC = select(vAux.w.greaterThan(0.5), rustC, rawC);
        const sssCol = leafC.mul(select(vAux.w.greaterThan(0.5), vec3(1.25, 0.9, 0.5), vec3(1.15, 1.35, 0.45)));
        const backContrib = sssCol.mul(uSunColor).mul(sssBack.mul(0.28).add(sssRim.mul(sssUp).mul(0.10))).mul(uSunUp);
        const canopyContrib = leafC.mul(select(vAux.w.greaterThan(0.5), vec3(0.65, 0.35, 0.18), vec3(0.45, 0.72, 0.24))).mul(0.25).mul(uSunUp);
        em.addAssign(select(vAux.y.greaterThan(0.5), backContrib.add(canopyContrib), vec3(0)));
      }

      if (g.hair && builder.hasGeometryAttribute("uv")) {
        const p = positionWorld.sub(cameraPosition), vUv = uv();
        const T = normalize(dFdx(p).mul(dFdy(vUv).y).sub(dFdy(p).mul(dFdx(vUv).y)));
        const V = normalize(cameraPosition.sub(positionWorld)), H = normalize(V.add(normalize(vec3(0.3, 1.0, 0.4))));
        const th = dot(T, H);
        em.addAssign(vec3(0.55, 0.5, 0.45).mul(pow(sqrt(max(0.0, float(1).sub(th.mul(th)))), 120.0)).mul(0.035));
      }

      if (isStd && (g.people || g.char)) {
        const lampsU = (g.people || g.char).lamps;
        const uLamps = lampsU?.uLamps ? live(() => lampsU.uLamps.value) : float(0);
        const dayK = float(1).sub(uLamps.mul(0.65));
        const ndv = abs(dot(normalize(cameraPosition.sub(positionWorld)), normalize(normalWorldGeometry)));
        const vc = builder.hasGeometryAttribute("color") ? vertexColor().rgb : vec3(0.8, 0.6, 0.5);
        const rim = pow(float(1).sub(ndv), 2.5);
        const skinGlow = vc.mul(vec3(0.085, 0.036, 0.024).add(vec3(0.18, 0.065, 0.035).mul(float(0.35).add(rim.mul(0.65))))).mul(float(0.65).add(dayK.mul(0.35)));
        const clothGlow = vc.mul(vec3(1.05, 0.99, 0.90)).mul(pow(float(1).sub(ndv), 2.8)).mul(0.14).mul(dayK);
        const hairGlow = vec3(0.035, 0.030, 0.025).mul(pow(float(1).sub(ndv), 3.2)).mul(dayK);
        em.addAssign(select(vChar.x.greaterThan(0.5).and(vChar.x.lessThan(1.5)), skinGlow,
          select(vChar.x.greaterThan(1.5).and(vChar.x.lessThan(2.5)), clothGlow,
            select(vChar.x.greaterThan(2.5).and(vChar.x.lessThan(3.5)), hairGlow, vec3(0)))));
      }

      if (g.ground?.uni) {
        const G = g.ground, U = G.uni, p = positionWorld.xz, dist = length(cameraPosition.sub(positionWorld));
        const fade = clamp(float(1).sub(dist.div(260.0)), 0, 1), t = live(() => U.uTime.value);
        const dx = cos(p.x.mul(0.9).add(t.mul(1.3))).mul(0.5).add(cos(p.x.add(p.y).mul(2.3).add(t.mul(2.1))).mul(0.35)).add(cos(p.x.sub(p.y).mul(4.1).sub(t.mul(2.9))).mul(0.2));
        const dz = cos(p.y.mul(0.8).sub(t.mul(1.1))).mul(0.5).add(cos(p.x.add(p.y).mul(2.3).add(t.mul(2.1))).mul(0.35)).sub(cos(p.x.sub(p.y).mul(4.1).sub(t.mul(2.9))).mul(0.2));
        const wn = normalize(vec3(dx.mul(-0.05).mul(fade), 1.0, dz.mul(-0.05).mul(fade)));
        const v = normalize(cameraPosition.sub(positionWorld));
        const fr = float(0.04).add(pow(float(1).sub(max(dot(wn, v), 0)), 5.0).mul(0.96));
        const r = reflect(v.negate(), wn);
        const uNight = live(() => U.uNight.value);
        const skyIn = mix(uniform(U.uSkyHor.value), uniform(U.uSkyTop.value), smoothstep(0.0, 0.45, r.y))
          .add(uniform(U.uSunC.value).mul(pow(max(dot(r, normalize(uniform(U.uSun.value))), 0), 120.0)).mul(2.0).mul(float(1).sub(uNight)));
        const wet = groundWet(vLu, p, positionWorld.y, normalize(normalWorldGeometry), live(() => U.uMirror.value), uniform(G.geo ? 1 : 0));
        em.addAssign(skyIn.mul(fr).mul(wet).mul(mix(1.0, 0.35, uNight)));
      }

      if (g.lamp) {
        const uLamps = live(() => g.lamp.uLamps?.value ?? 0);
        const uBeac = live(() => g.lamp.uPoliceBeacon?.value ?? 0);
        const lv = vLamp.x, ls = vLamp.y;
        const beac = select(ls.lessThan(0.0), vec3(3.2, 0.12, 0.10).mul(max(0.0, uBeac)), vec3(0.12, 0.45, 3.4).mul(max(0.0, uBeac.negate())));
        const lc = select(lv.lessThan(1.5), vec3(3.0, 2.6, 1.8).mul(uLamps),
          select(lv.lessThan(2.5), vec3(2.2, 0.15, 0.10).mul(uLamps),
            select(lv.lessThan(3.5), vec3(2.4, 1.30, 0.12).mul(uLamps), beac)));
        em.addAssign(select(lv.greaterThan(0.5), lc, vec3(0)));
      }

      if (isStd && g.surface?.pbr && g.surface?.wet && g.surface?.lamps) {
        const sf = g.surface, P = sf.pbr;
        const sfOn = live(() => P.on.value);
        const uWet = live(() => sf.wet.uWet.value);
        const uLamps = live(() => sf.lamps.uLamps.value);
        const sfQ = vec2(positionWorld.x, positionWorld.z.negate()).div(sf.slot.tile);
        const dqX = dFdx(sfQ), dqY = dFdy(sfQ);
        const sfOrm = texHandle(() => sf.slot.orm.value, "sfOrm", "2d").sample(sfQ).grad(dqX, dqY).rgb;
        const sfPn = lmFbm(positionWorld.xz.mul(0.16)).mul(0.65).add(lmFbm(positionWorld.xz.mul(0.47).add(5.3)).mul(0.35));
        const sfPud = smoothstep(float(0.60).sub(uWet.mul(0.34)), float(0.80).sub(uWet.mul(0.26)), sfPn.add(float(1).sub(sfOrm.r).mul(0.20))).mul(smoothstep(0.02, 0.18, uWet));
        If(sfOn.greaterThan(0.5).and(uWet.greaterThan(0.05)).and(uLamps.greaterThan(0.05)).and(sfPud.greaterThan(0.15)), () => {
          const uTime = live(() => sf.wet.uTime.value);
          const sfV = normalize(cameraPosition.sub(positionWorld));
          const sfN = normalize(normalWorldGeometry);
          const sfGr = pow(float(1).sub(clamp(dot(sfN, sfV), 0.0, 1.0)), 3.0);
          const sfRip = sin(positionWorld.x.mul(18.0).add(uTime.mul(6.5))).mul(sin(positionWorld.z.mul(18.0).sub(uTime.mul(5.8)))).mul(0.5).add(0.5);
          const sfBand = fract(positionWorld.x.mul(0.037).add(positionWorld.z.mul(0.023)));
          const sfNeon = mix(vec3(0.22, 0.92, 0.96), vec3(1.0, 0.36, 0.48), smoothstep(0.35, 0.72, sfBand));
          const sfLamp = smoothstep(0.30, 0.85, lmFbm(positionWorld.xz.mul(0.09).add(2.7)));
          const sfRefl = mix(sfNeon.mul(0.45), vec3(1.0, 0.75, 0.40).mul(1.15), sfLamp);
          const sfStr = sfPud.mul(uLamps).mul(float(0.18).add(sfGr.mul(0.82))).mul(float(0.82).add(sfRip.mul(0.32)));
          em.addAssign(sfRefl.mul(sfStr).mul(0.45));
        });
      }

      return em;
    })();
  }

  // Sync dynamic opacity/transparent for fading tiles / landmarks / perspective roadFade
  if (g.roadFade) {
    N.opacityNode = Fn(() => {
      const isPersp = cameraProjectionMatrix[3][3].lessThan(0.5);
      const roadF = float(1).sub(smoothstep(650.0, 1450.0, distance(cameraPosition, positionWorld)));
      return live(() => m.opacity).mul(select(isPersp, roadF, float(1)));
    })();
  } else if (m.transparent) {
    N.opacityNode = live(() => m.opacity);
  }
  return N;
}

function sky(u) {
  const m = new MeshBasicNodeMaterial({ side: 1, depthWrite: false, fog: false }); // BackSide
  const night = live(() => u.night.value), t = live(() => u.t.value), cov = live(() => u.cov.value);
  const top = uniform(u.top.value), mid = uniform(u.mid.value), hor = uniform(u.hor.value);
  const sun = uniform(u.sun.value), sunC = uniform(u.sunC.value);
  const hs = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
  const vn = (p) => {
    const i = floor(p), f = fract(p), k = f.mul(f).mul(float(3).sub(f.mul(2)));
    return mix(mix(hs(i), hs(i.add(vec2(1, 0))), k.x), mix(hs(i.add(vec2(0, 1))), hs(i.add(1)), k.x), k.y);
  };
  const fbm = (p) => {
    let s = float(0), a = 0.5, q = p;
    for (let i = 0; i < 4; i++) { s = s.add(vn(q).mul(a)); q = q.mul(2.03).add(1.7); a *= 0.5; }
    return s;
  };
  m.colorNode = Fn(() => {
    const d = normalize(positionLocal), h = clamp(d.y, -0.2, 1.0);
    const c = select(h.lessThan(0.18), mix(hor, mid, smoothstep(0.0, 0.18, h)), mix(mid, top, smoothstep(0.18, 0.7, h))).toVar();
    const s = max(dot(d, normalize(sun)), 0.0), low = float(1).sub(smoothstep(0.05, 0.45, sun.y));
    c.addAssign(vec3(sunC).mul(pow(s, 600.0).mul(2.0).add(pow(s, 12.0).mul(float(0.25).add(low.mul(0.35))))).mul(float(1).sub(night.mul(0.8))));
    const q = floor(d.mul(260.0));
    const st = fract(sin(dot(q, vec3(12.99, 78.23, 37.71))).mul(43758.5));
    c.addAssign(vec3(step(0.9975, st).mul(night).mul(smoothstep(0.05, 0.4, h)).mul(float(1).sub(cov))));
    const sd = normalize(sun.xz.add(1e-4));
    const lit = mix(vec3(0.97, 0.97, 0.98), vec3(sunC).mul(1.15).add(vec3(0.12, 0.02, 0.08)), low).mul(float(1).sub(night.mul(0.82)));
    const shade = mix(mix(hor, top, 0.45).mul(0.82), vec3(0.42, 0.40, 0.52), low.mul(0.5)).mul(float(1).sub(night.mul(0.6)));
    const fade = smoothstep(0.0, 0.08, h);
    for (let k = 0; k < 3; k++) {
      const hgt = 0.12 + k * 0.15, sc = 0.3 + k * 0.45, sp = 0.004 + k * 0.003;
      const cuv = d.xz.div(max(h, 0.0).add(hgt)).mul(sc).mul(vec2(1.0, 1.0 + k)).add(vec2(t.mul(sp), t.mul(sp * 0.4))).add(k * 13.1); // (never / 0 under the horizon: one NaN pixel and the bloom whitens the picture)
      const n = fbm(cuv), th = float(0.72 + k * 0.05).sub(cov.mul(0.3));
      const layerW = k === 0 ? float(1).sub(smoothstep(0.1, 0.3, h)) : float(k === 1 ? 0.8 : 0.45);
      const a = smoothstep(th, th.add(0.04 + k * 0.06), n).mul(fade).mul(layerW);
      const sunward = fbm(cuv.add(sd.mul(0.12))).sub(n);
      const cc = mix(shade, lit, clamp(float(0.55).sub(sunward.mul(6.0)).add(s.mul(0.25)), 0.0, 1.0));
      c.assign(mix(c, cc, a));
    }
    return c;
  })();
  return m;
}

function water(u) {
  const m = new MeshBasicNodeMaterial({ fog: true, transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const t = live(() => u.t.value), half = live(() => u.uGHalf.value), glow = live(() => u.glow.value), uRain = live(() => (u.uRain ? u.uRain.value : 0)), uOpaque = live(() => (u.uOpaque ? u.uOpaque.value : 0));
  const rainRing = (q, tm) => {
    const i = floor(q), f = fract(q).sub(0.5);
    const h = fract(sin(dot(i, vec2(127.1, 311.7))).mul(43758.5453));
    const ph = fract(tm.add(h));
    const c = vec2(h, fract(h.mul(17.3))).sub(0.5).mul(0.52);
    const dv = f.sub(c), d = length(dv), rad = ph.mul(0.46);
    const ring = sin(d.sub(rad).mul(44.0)).mul(exp(abs(d.sub(rad)).mul(-14.0))).mul(float(1).sub(ph)).mul(smoothstep(0.0, 0.06, ph)).mul(smoothstep(0.46, 0.08, d));
    return dv.div(max(d, 1e-4)).mul(ring);
  };
  m.colorNode = Fn(() => {
    const p = positionWorld.xz;
    const w1 = sin(p.x.mul(0.21).add(t.mul(1.1))).add(sin(p.y.mul(0.17).sub(t.mul(0.9))).mul(0.8)).add(sin(p.x.add(p.y).mul(0.53).add(t.mul(1.7))).mul(0.35)).add(sin(p.x.sub(p.y).mul(1.3).sub(t.mul(2.3))).mul(0.15)).add(sin(p.x.mul(3.1).sub(p.y.mul(2.7)).add(t.mul(2.9))).mul(0.08));
    const dx = cos(p.x.mul(0.21).add(t.mul(1.1))).mul(0.21).add(cos(p.x.add(p.y).mul(0.53).add(t.mul(1.7))).mul(0.18)).add(cos(p.x.sub(p.y).mul(1.3).sub(t.mul(2.3))).mul(0.2)).add(cos(p.x.mul(3.1).sub(p.y.mul(2.7)).add(t.mul(2.9))).mul(0.24));
    const dz = cos(p.y.mul(0.17).sub(t.mul(0.9))).mul(0.14).add(cos(p.x.add(p.y).mul(0.53).add(t.mul(1.7))).mul(0.18)).sub(cos(p.x.sub(p.y).mul(1.3).sub(t.mul(2.3))).mul(0.2)).sub(cos(p.x.mul(3.1).sub(p.y.mul(2.7)).add(t.mul(2.9))).mul(0.21));
    const dist = length(cameraPosition.sub(positionWorld));
    const fade = clamp(float(1).sub(dist.div(260.0)), 0, 1);
    const rFade = clamp(float(1).sub(dist.div(75.0)), 0, 1).mul(uRain);
    const rr = rainRing(p.mul(0.85), t.mul(1.15)).add(rainRing(p.mul(1.42).add(11.3), t.mul(1.35))).mul(rFade).mul(0.32);
    let ripGx = float(0), ripGz = float(0), ripFoam = float(0);
    if (u.uRipples?.value) {
      for (let i = 0; i < 8; i++) {
        const rx = live(() => u.uRipples.value[i].x), rz = live(() => u.uRipples.value[i].y), rt = live(() => u.uRipples.value[i].z), rw = live(() => u.uRipples.value[i].w);
        const age = select(t.greaterThanEqual(rt), t.sub(rt), t.add(3600.0).sub(rt));
        const active = rw.greaterThan(0.01).and(age.greaterThanEqual(0)).and(age.lessThan(3.6));
        const dvx = p.x.sub(rx), dvz = p.y.sub(rz), d = length(vec2(dvx, dvz));
        const rad = float(0.22).add(age.mul(2.35));
        const env = select(active.and(d.lessThan(14.0)), exp(abs(d.sub(rad)).mul(-1.45)).mul(exp(age.mul(-0.85))).mul(smoothstep(0.0, 0.08, age)).mul(rw), float(0));
        const wave = sin(d.sub(rad).mul(9.5)), dWave = cos(d.sub(rad).mul(9.5)), invD = float(1).div(max(d, 1e-4));
        ripGx = ripGx.add(dvx.mul(invD).mul(dWave).mul(env).mul(0.42));
        ripGz = ripGz.add(dvz.mul(invD).mul(dWave).mul(env).mul(0.42));
        ripFoam = ripFoam.add(max(wave, 0).mul(env).mul(0.45));
      }
    }
    const n = normalize(vec3(dx.mul(-0.15).mul(fade).add(rr.x).add(ripGx), 1.0, dz.mul(-0.15).mul(fade).add(rr.y).add(ripGz)));
    const v = normalize(cameraPosition.sub(positionWorld));
    const fr = float(0.04).add(pow(float(1).sub(max(dot(n, v), 0)), 3.6).mul(0.96));
    const gq = vec2(p.x.add(half), half.sub(p.y)).div(half.mul(2.0));
    const go = vec2(float(SHORE.m).div(half.mul(2.0)), 0.0);
    const gbTex = texHandle(() => u.uGB.value, "waterGB", "2d");
    const dry = gbTex.sample(gq).b;
    const near = min(min(gbTex.sample(gq.add(go)).b, gbTex.sample(gq.sub(go)).b), min(gbTex.sample(gq.add(go.yx)).b, gbTex.sample(gq.sub(go.yx)).b));
    const open = smoothstep(SHORE.open[0], SHORE.open[1], min(dry, near));
    const depth = max(smoothstep(0.55, 0.05, dry), float(0.6).mul(float(1).sub(open)));
    let c = mix(uniform(u.shallow.value), uniform(u.deep.value), depth).mul(float(1).add(w1.mul(0.05).mul(fade)));
    const r = reflect(v.negate(), n), ry = max(r.y, 0);
    const uSky = uniform(u.sky.value), uMid = uniform(u.skyMid ? u.skyMid.value : u.sky.value), uTop = uniform(u.skyTop.value), uSunC = uniform(u.sunC.value);
    const sk0 = select(ry.lessThan(0.18), mix(uSky, uMid, smoothstep(0.0, 0.18, ry)), mix(uMid, uTop, smoothstep(0.18, 0.58, ry)));
    const wisp = sin(r.x.mul(5.0).add(t.mul(0.08))).mul(cos(r.z.mul(4.0).add(t.mul(0.05)))).mul(0.5).add(0.5);
    const sk1 = mix(sk0, mix(uSky, uSunC.mul(0.6).add(uMid.mul(0.4)), 0.35), wisp.mul(0.14).mul(float(1).sub(glow.mul(0.7))));
    const band = smoothstep(0.08, 0.42, dry).mul(float(1).sub(smoothstep(0.5, 0.62, dry))).mul(open);
    const ng = smoothstep(0.45, 1.0, glow);
    const skBase = mix(sk1, uniform(u.refl.value), band.mul(0.68)).mul(float(1).sub(ng.mul(0.52)));
    const uReflOn = live(() => u.uReflOn?.value ?? 0);
    const uReflMat = u.uReflMat ? live(() => u.uReflMat.value) : null;
    const reflTex = u.uReflTex ? texHandle(() => u.uReflTex.value, "waterRefl", "2d") : null;
    let sk = skBase, reflW = clamp(float(0.10).add(fr.mul(0.42)).add(band.mul(0.16)), 0.08, 0.56);
    if (uReflMat && reflTex) {
      const rc = uReflMat.mul(vec4(positionWorld, 1.0));
      const ruv = rc.xy.div(max(rc.w, 1e-4)).mul(0.5).add(0.5).add(n.xz.mul(fade.mul(0.042)));
      const inBounds = rc.w.greaterThan(0.01).and(ruv.x.greaterThan(0.002)).and(ruv.x.lessThan(0.998)).and(ruv.y.greaterThan(0.002)).and(ruv.y.lessThan(0.998));
      const plan = reflTex.sample(clamp(vec2(ruv.x, float(1).sub(ruv.y)), 0.004, 0.996)).rgb; // (WebGPU's render targets: the first row on top)
      const skPlan = mix(sk1, plan, 0.82);
      sk = select(uReflOn.greaterThan(0.5).and(inBounds), skPlan, skBase);
      reflW = select(uReflOn.greaterThan(0.5), clamp(float(0.10).add(fr.mul(0.46)), 0.08, 0.58), reflW);
    }
    c = mix(c, sk, reflW);
    const caustic = pow(max(sin(p.x.mul(2.1).add(t.mul(1.8))).mul(cos(p.y.mul(2.3).sub(t.mul(1.5)))), 0), 2.0).mul(smoothstep(0.06, 0.56, dry)).mul(fade).mul(float(1).sub(ng));
    c = c.add(vec3(uSunC).mul(caustic).mul(0.18));
    let body = float(0); // (the swimmer under the surface, as world/materials.js)
    if (u.uBodyMat) {
      const on = live(() => u.uBodyOn.value), bc = live(() => u.uBodyMat.value).mul(vec4(positionWorld, 1.0)), buv = bc.xy.div(bc.w).mul(0.5).add(0.5).add(n.xz.mul(0.012));
      const bt = texHandle(() => u.uBody.value, "waterBody", "2d").sample(vec2(buv.x, float(1).sub(buv.y)));
      body = select(on.greaterThan(0.5), bt.a.mul(0.92), float(0));
      c = mix(c, bt.rgb.div(max(bt.a, 1e-3)).mul(vec3(0.8, 1.0, 1.05)).mul(1.4).add(mix(uniform(u.shallow.value), uniform(u.deep.value), depth).mul(0.06)), body);
    }
    const totFoam = clamp(smoothstep(0.47, 0.56, dry).mul(0.42).mul(open).add(ripFoam), 0, 0.85);
    c = mix(c, vec3(0.92, 0.97, 0.96).mul(float(1).sub(ng.mul(0.85))), totFoam);
    const sd = normalize(uniform(u.sun.value)); // (the sun's glitter as world/materials.js: sparks on fine ripples, a faint sheen)
    const gx = sin(p.x.mul(8.3).add(p.y.mul(3.1)).add(w1.mul(1.7)).add(t.mul(3.1))).add(sin(p.x.mul(14.9).sub(p.y.mul(11.3)).sub(t.mul(4.3))));
    const gz = sin(p.y.mul(9.7).sub(p.x.mul(4.3)).sub(w1.mul(1.3)).sub(t.mul(2.7))).add(sin(p.y.mul(16.1).add(p.x.mul(9.1)).add(t.mul(3.9))));
    const rg = reflect(v.negate(), normalize(n.add(vec3(gx, 0, gz).mul(0.06).mul(clamp(float(1).sub(length(cameraPosition.sub(positionWorld)).div(60)), 0, 1)))));
    c = c.add(vec3(uSunC).mul(pow(max(dot(rg, sd), 0), 700.0).mul(1.9).add(pow(max(dot(r, sd), 0), 14.0).mul(0.08).mul(float(1).sub(body)))));
    const nightShimmer = float(0.6).add(sin(p.x.mul(0.9).add(w1.mul(2))).mul(sin(p.y.mul(0.7).add(t))).mul(0.4));
    c = c.add(vec3(1.0, 0.72, 0.4).mul(glow).mul(mix(0.05, 0.01, ng).mul(fr).add(band.mul(mix(0.18, 0.032, ng)).mul(nightShimmer))));
    const alpha = select(uOpaque.greaterThan(0.5), float(1), max(body, clamp(float(0.46).add(depth.mul(0.30)).add(fr.mul(0.28)).add(totFoam.mul(0.30)), 0.44, 0.94)));
    return vec4(c, alpha);
  })();
  return m;
}

function rainMat(u) {
  const m = new LineBasicNodeMaterial({ transparent: true, depthWrite: false, fog: true });
  const uTime = live(() => u.uTime.value);
  const uCenter = uniform(u.uCenter.value);
  const uWind = uniform(u.uWind.value);
  m.positionNode = Fn(() => {
    const boxW = float(80.0), topH = float(26.0), fall = uTime.mul(14.0), drift = uWind.mul(fall.div(0.9));
    const p = positionLocal.toVar();
    p.x.assign(uCenter.x.sub(40.0).add(mod(p.x.add(drift.x).sub(uCenter.x.sub(40.0)), boxW)));
    p.z.assign(uCenter.z.sub(40.0).add(mod(p.z.add(drift.y).sub(uCenter.z.sub(40.0)), boxW)));
    const baseY = uCenter.y.sub(6.0);
    p.y.assign(baseY.add(mod(p.y.sub(fall).sub(baseY), topH)));
    const end = attribute("aEnd", "float");
    p.addAssign(vec3(uWind.x, -0.9, uWind.y).mul(end));
    return p;
  })();
  m.colorNode = uniform(u.uColor.value);
  m.opacityNode = live(() => u.uOpacity.value);
  return m;
}

function charImpostorMat(u) {
  const m = new MeshBasicNodeMaterial({ fog: true });
  const vRectUv = varyingProperty("vec2", "vImpUv");
  const vPA = varyingProperty("vec3", "vImpA");
  const vPB = varyingProperty("vec3", "vImpB");
  const vPC = varyingProperty("vec3", "vImpC");
  m.positionNode = Fn((_, builder) => {
    const rect = attribute("rect", "vec4");
    const u = builder.hasGeometryAttribute("uv") ? uv() : vec2(0.5);
    vRectUv.assign(rect.xy.add(u.mul(rect.zw)));
    vPA.assign(attribute("pA", "vec3"));
    vPB.assign(attribute("pB", "vec3"));
    vPC.assign(attribute("pC", "vec3"));
    let im = mat4(1);
    if (builder.object?.isInstancedMesh && builder.object.instanceMatrix) im = instMatrixAt(builder);
    const c = im[3].xyz, sc = length(im[0].xyz);
    const right = normalize(vec3(cameraViewMatrix[0].x, cameraViewMatrix[1].x, cameraViewMatrix[2].x).mul(vec3(1, 0, 1)));
    return c.add(right.mul(positionGeometry.x).mul(sc)).add(vec3(0, positionGeometry.y.mul(sc), 0));
  })();
  m.maskNode = Fn(() => texHandle(() => u.tCol.value, "tCol", "2d").sample(vRectUv).a.greaterThanEqual(0.5))();
  m.colorNode = Fn(() => {
    const c = texHandle(() => u.tCol.value, "tCol", "2d").sample(vRectUv).rgb;
    const mk = texHandle(() => u.tMask.value, "tMask", "2d").sample(vRectUv).rgb;
    const k = mix(vec3(1), vPA, mk.r).mul(mix(vec3(1), vPB, mk.g)).mul(mix(vec3(1), vPC, mk.b));
    return c.mul(k);
  })();
  return m;
}

function vfxSmoke(g) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: true });
  const uTime = live(() => g.uTime.value), uWs = live(() => g.uWindStrength.value);
  const vUv = varyingProperty("vec2", "vSmUv"), vLife = varyingProperty("float", "vSmLife"), vFade = varyingProperty("float", "vSmFade");
  m.positionNode = Fn(() => {
    const sd = attribute("aSeed", "vec4"), ph = fract(uTime.mul(0.18).add(sd.w));
    vUv.assign(uv()); vLife.assign(ph);
    const anchor = sd.xyz, fade = smoothstep(132.0, 92.0, length(cameraPosition.sub(anchor))).mul(sin(ph.mul(Math.PI)));
    vFade.assign(fade);
    const rise = ph.mul(4.2), drift = float(0.28).add(uWs.mul(0.55)).mul(ph);
    const center = anchor.add(vec3(sin(uTime.mul(0.9).add(sd.w.mul(12.0)).add(ph.mul(4.0))).mul(0.32).add(drift.mul(0.6)), rise, cos(uTime.mul(0.75).add(sd.w.mul(9.0)).add(ph.mul(3.5))).mul(0.28).add(drift.mul(0.35))));
    const sz = float(0.28).add(ph.mul(1.05)).mul(step(0.005, fade));
    const right = normalize(vec3(cameraViewMatrix[0].x, cameraViewMatrix[1].x, cameraViewMatrix[2].x));
    const up = normalize(vec3(cameraViewMatrix[0].y, cameraViewMatrix[1].y, cameraViewMatrix[2].y));
    return center.add(right.mul(positionGeometry.x).add(up.mul(positionGeometry.y)).mul(sz));
  })();
  m.colorNode = Fn(() => vec3(0.90, 0.87, 0.82))();
  m.opacityNode = Fn(() => {
    const d = vUv.sub(0.5), wisp = float(0.75).add(sin(d.x.mul(14.0).add(vLife.mul(7.0))).mul(cos(d.y.mul(12.0).sub(vLife.mul(5.0)))).mul(0.25));
    return smoothstep(1.0, 0.18, length(d).mul(2.0)).mul(wisp).mul(vFade).mul(0.34);
  })();
  m.alphaTest = 0.01;
  return m;
}

function vfxFlag(g) {
  const m = new MeshBasicNodeMaterial({ side: 2, fog: true });
  const uTime = live(() => g.uWindTime.value), uWs = live(() => g.uWindStrength.value);
  const vUv = varyingProperty("vec2", "vFlUv"), vKind = varyingProperty("float", "vFlKind");
  const origSetup = m.setupPosition.bind(m);
  m.setupPosition = function (builder) {
    const af = attribute("aFlag", "vec4"), u = uv().x;
    vUv.assign(uv()); vKind.assign(af.x);
    const wave = sin(uTime.mul(5.4).sub(u.mul(6.8)).add(af.y)).mul(0.14).add(sin(uTime.mul(8.7).sub(u.mul(11.0)).add(af.y.mul(1.7))).mul(0.05));
    positionLocal.z.addAssign(wave.mul(u).mul(float(0.45).add(uWs.mul(0.65))));
    positionLocal.y.subAssign(float(1).sub(cos(u.mul(0.55))).mul(0.08).mul(u));
    return origSetup(builder);
  };
  const star5 = Fn(([pin, r]) => {
    const k1 = vec2(0.809016994, -0.587785252), k2 = vec2(-0.809016994, -0.587785252);
    const p = vec2(abs(pin.x), pin.y).toVar();
    p.subAssign(k1.mul(max(dot(k1, p), 0.0).mul(2.0)));
    p.subAssign(k2.mul(max(dot(k2, p), 0.0).mul(2.0)));
    p.x.assign(abs(p.x));
    p.y.subAssign(r);
    const ba = vec2(0.587785252, 0.809016994).mul(0.381966).sub(vec2(0.0, 1.0));
    const h = clamp(dot(p, ba).div(dot(ba, ba)), float(0.0), r);
    const d = p.sub(ba.mul(h));
    const sg = select(p.y.mul(ba.x).sub(p.x.mul(ba.y)).lessThan(0.0), float(-1.0), float(1.0));
    return length(d).mul(sg);
  });
  m.colorNode = Fn(() => {
    const sp = vUv.sub(0.5).mul(vec2(1.5, 1.0));
    const star = smoothstep(0.02, -0.015, star5(sp, 0.3));
    const vn = mix(vec3(0.84, 0.11, 0.09), vec3(1.0, 0.82, 0.08), star);
    const band = floor(clamp(vUv.y, 0.0, 0.999).mul(5.0));
    const b1 = select(band.lessThan(0.5), vec3(0.86, 0.13, 0.11), select(band.lessThan(1.5), vec3(0.95, 0.71, 0.16), select(band.lessThan(2.5), vec3(0.14, 0.52, 0.25), select(band.lessThan(3.5), vec3(0.16, 0.36, 0.68), vec3(0.94, 0.92, 0.87)))));
    const bt = mix(b1, vec3(0.95, 0.72, 0.18), step(0.90, vUv.x).mul(0.75));
    return select(vKind.lessThan(0.5), vn, bt).mul(float(0.86).add(sin(vUv.x.mul(16.0)).mul(0.14)));
  })();
  return m;
}

function vfxLantern(g) {
  const m = new MeshBasicNodeMaterial({ fog: true });
  const uTime = live(() => g.uWindTime.value), uWs = live(() => g.uWindStrength.value), uLamps = live(() => g.uLamps.value);
  const vCol = varyingProperty("vec3", "vLtCol"), vUv = varyingProperty("vec2", "vLtUv");
  const origSetup = m.setupPosition.bind(m);
  m.setupPosition = function (builder) {
    vCol.assign(attribute("aLanternCol", "vec3"));
    vUv.assign(uv());
    const ph = attribute("aPhase", "float");
    const sway = sin(uTime.mul(2.1).add(ph)).mul(0.06).mul(float(0.35).add(uWs.mul(0.65)));
    positionLocal.x.addAssign(sway.mul(float(0.5).sub(positionLocal.y)));
    return origSetup(builder);
  };
  m.colorNode = Fn(() => {
    const ribs = float(0.86).add(sin(vUv.y.mul(28.0)).mul(0.14));
    const cap = step(0.14, vUv.y).mul(float(1).sub(step(0.86, vUv.y)));
    return vCol.mul(ribs).mul(mix(0.35, 1.0, cap)).mul(float(0.45).add(uLamps.mul(1.85))).mul(mix(0.25, 1.0, cap));
  })();
  return m;
}

function vfxLampCone(g) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2, fog: false });
  const uLit = live(() => g.uLit?.value ?? 0), uRain = live(() => g.uRain?.value ?? 0);
  const vY = varyingProperty("float", "vLcY"), vIn = varyingProperty("float", "vLcIn");
  const origSetup = m.setupPosition.bind(m);
  m.setupPosition = function (builder) {
    vY.assign(clamp(positionGeometry.y.add(3.3).div(6.6), 0.0, 1.0));
    const co = builder.object?.instanceMatrix ? instMatrixAt(builder).mul(vec4(0, 0, 0, 1)) : vec4(0, 0, 0, 1);
    const ce = cameraPosition.sub(modelWorldMatrix.mul(co).xyz);
    vIn.assign(max(smoothstep(0.0, 2.0, length(ce.xz).sub(clamp(float(3.3).sub(ce.y).div(6.6), 0.0, 1.0).mul(3.4))), smoothstep(3.3, 5.3, abs(ce.y))));
    return origSetup(builder);
  };
  m.colorNode = Fn(() => vec3(1.0, 0.80, 0.48))();
  m.opacityNode = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld));
    const N = normalize(normalWorldGeometry);
    const nv = abs(dot(N, V));
    const edge = pow(clamp(nv, 0.0, 1.0), 1.65);
    const vert = smoothstep(0.0, 0.55, vY).mul(smoothstep(1.0, 0.78, vY));
    const distFade = float(1.0).sub(smoothstep(55.0, 95.0, length(cameraPosition.sub(positionWorld))));
    return min(0.28, edge.mul(vert).mul(distFade).mul(vIn).mul(uLit).mul(float(0.20).add(clamp(uRain, 0.0, 1.0).mul(0.08))));
  })();
  return m;
}

/** TSL node material matching veh_lights.js volumetric Fresnel headlight cone. */
function vfxVehCone(g) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2, fog: false });
  const uRain = live(() => g.uRain?.value ?? 0);
  const vVcZ = varyingProperty("float", "vVcZ");
  const origSetup = m.setupPosition.bind(m);
  m.setupPosition = function (builder) {
    vVcZ.assign(clamp(positionGeometry.z, 0.0, 1.0));
    return origSetup(builder);
  };
  m.colorNode = Fn(() => vec3(1.0, 0.91, 0.72))();
  m.opacityNode = Fn(() => {
    const V = normalize(cameraPosition.sub(positionWorld));
    const N = normalize(normalWorldGeometry);
    const nv = abs(dot(N, V));
    const edge = pow(clamp(nv, 0.0, 1.0), 1.85);
    const zFade = smoothstep(0.0, 0.08, vVcZ).mul(float(1.0).sub(smoothstep(0.32, 1.0, vVcZ)));
    const distFade = float(1.0).sub(smoothstep(38.0, 72.0, length(cameraPosition.sub(positionWorld))));
    return min(0.18, edge.mul(zFade).mul(distFade).mul(float(0.11).add(clamp(uRain, 0.0, 1.0).mul(0.07))));
  })();
  return m;
}

/** TSL node material matching world/clutter.js signMat(tex) (sgR atlas rect + aFace night-lit front). */
export function clutterSignMat(m) {
  const N = new MeshLambertNodeMaterial();
  const prevUd = m.userData;
  m.userData = {};
  try { N.copy(m); } finally { m.userData = prevUd; }
  N.userData = {};
  N.map = null;
  N.emissiveMap = null;
  N.vertexColors = false;
  const vSign = varyingProperty("vec3", "vClSign");
  N.positionNode = Fn((_, builder) => {
    const sgR = attribute("sgR", "vec4"), aFace = attribute("aFace", "float");
    const u = builder.hasGeometryAttribute("uv") ? uv() : vec2(0.5);
    vSign.assign(vec3(u.mul(sgR.zw).add(sgR.xy), aFace));
    return positionLocal;
  })();
  N.colorNode = Fn((_, builder) => {
    const c = vec3(uniform(m.color)).toVar();
    if (builder.hasGeometryAttribute("color") && m.vertexColors !== false) c.mulAssign(vertexColor().rgb);
    const samp = texSample(() => m.map, vSign.xy, "clutterSign");
    c.mulAssign(mix(vec3(1.0), samp.rgb, step(0.5, vSign.z)));
    return c;
  })();
  N.emissiveNode = Fn(() => {
    const samp = texSample(() => m.emissiveMap || m.map, vSign.xy, "clutterSign");
    return samp.rgb.mul(step(0.5, vSign.z)).mul(uniform(m.emissive)).mul(live(() => m.emissiveIntensity));
  })();
  return N;
}
