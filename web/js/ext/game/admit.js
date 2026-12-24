// What the GPU has not drawn yet comes in a little at a time (first visit, 2026-12-24: the first frame after the loading
// screen built some 60 programs and pipelines one after the other, 11 s frozen, and each late pack another 1 to 7 s). A
// browser builds a program beside the page (KHR_parallel_shader_compile), but the GPU's pipeline only at the first draw.
// So before a draw, a mesh whose program or pipeline is new is left out (its layers off for that draw) while its program
// builds, and only a few new pipelines are let in per frame: behind the loading screen (world.js warm), then in play.

const LIMIT_MS = 8000; // in play, the longest a mesh is left out: a slow device, or a program that never links, lets it in all the same

/** What a pipeline depends on besides the program: how it blends, and the shape's kind and vertex layout. */
const state = (o, m) => `${m.blending}${m.transparent ? 1 : 0}${m.colorWrite ? 1 : 0}${m.premultipliedAlpha ? 1 : 0}${o.isMesh ? "m" : o.isPoints ? "p" : o.isSprite ? "s" : "l"}${o.isInstancedMesh ? (o.instanceColor ? "I" : "i") : ""}${o.isBatchedMesh ? "b" : ""}${o.isSkinnedMesh ? "k" : ""}|${Object.keys(o.geometry?.attributes || {}).sort()}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}`;

/**
 * @param {import("three").WebGLRenderer} renderer
 * @param {import("three").Scene} scene
 * @returns {{hold(camera, target, many?: number): number, release(): void}} hold: before a draw into target; how many
 *   meshes it leaves out for now. release: after the draw.
 */
export function createAdmit(renderer, scene, now = () => performance.now()) {
  const gl = renderer.getContext();
  const seen = new WeakMap(); // mesh → the material it was let in with
  const since = new WeakMap(); // mesh → left out since (in play)
  const programs = new Map(); // material, mesh kind and vertex layout → its program (null: it could not be asked for)
  const drawn = new Set(); // the pipelines drawn once
  const bad = new Map(); // program → whether it failed to link: it draws nothing but warnings, so its mesh stays out
  const held = [], bare = [], list = []; // this draw's: [mesh, layer mask] left out; the let-in ones, drawn wherever they are; the new ones
  let fence = null, fenceT = 0, letIn = false; // the GPU's mark after the last draw that let something in: the next waits until it is past it
  const find = (o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material && !(o.isInstancedMesh && !o.count) && seen.get(o) !== o.material) list.push(o); };
  /** The program of m on o, asked for once; undefined while this frame's share of the work is used up. */
  const ask = (o, m, k, t0, camera) => {
    let p = programs.get(k);
    if (p === undefined) {
      if (now() - t0 > 8) return p; // (the shaders' text is the page's own work)
      try {
        renderer.compile({ traverse: (f) => f(o), traverseVisible() {} }, camera, scene);
        p = renderer.properties.get(m).currentProgram;
      } catch (err) { console.warn("game: shader", err); }
      programs.set(k, p ||= null);
    }
    return p;
  };
  const failed = (p) => {
    let b = bad.get(p);
    if (b === undefined) {
      bad.set(p, b = !gl.getProgramParameter(p.program, gl.LINK_STATUS));
      if (b && renderer.debug.onShaderError) renderer.debug.onShaderError(gl, p.program, p.vertexShader, p.fragmentShader);
      else if (b) console.error("game: shader", p.name, gl.getProgramInfoLog(p.program), gl.getShaderInfoLog(p.vertexShader), gl.getShaderInfoLog(p.fragmentShader));
    }
    return b;
  };
  return {
    hold(camera, target, many = 1) {
      list.length = 0;
      scene.traverseVisible(find);
      if (!list.length) return 0;
      const rt = renderer.getRenderTarget(), t0 = now(), play = many < 2;
      if (fence && play) {
        if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED || t0 - fenceT > 2000) { gl.deleteSync(fence); fence = null; } else many = 0;
      }
      let left = 0;
      renderer.setRenderTarget(target);
      for (const o of list) {
        const late = play && t0 - (since.get(o) ?? t0) > LIMIT_MS;
        let ok = true, out = false;
        const news = [];
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m) continue;
          const st = state(o, m), k = `${m.uuid}|${m.version}|${st}`, p = late ? programs.get(k) : ask(o, m, k, t0, camera);
          if (!late && (p === undefined || (p && !p.isReady()))) { ok = false; continue; }
          const d = `${p?.id}|${st}`;
          if (bad.get(p)) out = true;
          else if (p && !drawn.has(d)) news.push([d, p]);
        }
        if (news.length && many <= 0 && !late) ok = false;
        if (ok) for (const [, p] of news) if (p.isReady() && failed(p)) out = true; // (asked as it is let in, not before: the answer waits for the GPU)
        if (!ok || out) {
          if (play && !since.has(o)) since.set(o, t0);
          if (!ok) left++;
          held.push([o, o.layers.mask]); o.layers.mask = 0; continue;
        }
        seen.set(o, o.material); since.delete(o);
        if (!news.length) continue;
        many--; letIn = true;
        for (const [d] of news) drawn.add(d);
        if (o.frustumCulled && o.geometry) { // (out of view, its pipeline would only be built at the turn of the head)
          const b = o.boundingSphere === undefined ? o.geometry : o;
          if (!b.boundingSphere) b.computeBoundingSphere(); // (now: the arrays may go as they upload, in the shadow pass)
          o.frustumCulled = false; bare.push(o);
        }
      }
      list.length = 0;
      renderer.setRenderTarget(rt);
      return left;
    },
    release() {
      for (const [o, mask] of held) o.layers.mask |= mask;
      for (const o of bare) o.frustumCulled = true;
      held.length = bare.length = 0;
      if (!letIn) return;
      letIn = false;
      if (fence) gl.deleteSync(fence);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); fenceT = now();
    },
  };
}
