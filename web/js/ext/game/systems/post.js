// The post chain (G1.5): on unless the player turned it off. Glass towers
// reflect the hour's sky: an environment from the sky dome (setDay).
import { BackSide, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, SphereGeometry, Vector2 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { postChain } from "../post.js";
import { MAT } from "../geom.js";
import { wear } from "../look/shade.js";
import { RAINU } from "../world/materials.js";
import { SKYU } from "../look/sky.js";
import { glassMaterial, setVehicleEnv } from "../chars.js";

register("scene", { id: "post", order: 995, build(w) {
  const { renderer, gpu, dome } = w;
  let sky3 = 0, dusk3 = 0, envKey = "", lastDay = null, postWant = w.opts.post !== false;
  let pmrem = gpu ? null : new PMREMGenerator(renderer), envScene = new Scene();
  const DAY_GND = new Color("#8a765c"), DUSK_GND = new Color("#7a5238"), NIGHT_GND = new Color("#231a18");
  const ENV_CLOUD = new Color("#e9eef2"), ENV_COVER = 0.8; // (the light on the surfaces: a plain sky with this much cloud in it, matched to photos in the measured streets; the drawn sky's deeper blue would tint them)
  let envRT = null, groundG = null, groundM = null;
  const setupEnvScene = () => {
    if (groundG) return;
    envScene.add(new Mesh(dome.geometry, dome.material));
    // warm earth/street lower-hemisphere bounce so downward-facing PBR normals never reflect bright sky or black
    groundG = new SphereGeometry(850, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    groundM = new MeshBasicMaterial({ color: DAY_GND, side: BackSide, fog: false });
    envScene.add(new Mesh(groundG, groundM));
  };
  if (pmrem) setupEnvScene();
  const bakeEnv = (d = lastDay) => {
    if (!pmrem || !d || w.disposed) return;
    const { night, dusk = 0 } = d;
    const key = `${Math.round(night * 1000)}|${Math.round(dusk * 1000)}|${Math.round((d.el ?? 1) * 50)}|${d.sunDir?.x > 0}|${Math.round((d.grey || 0) * 10)}`; // (the sun east or west: the same height, another sky)
    if (envRT && key === envKey) return;
    envKey = key;
    groundM.color.copy(DAY_GND).lerp(DUSK_GND, dusk).lerp(NIGHT_GND, night);
    const cloud = ENV_CLOUD.clone().multiplyScalar(d.fill ?? 1), held = Object.entries(SKYU).map(([k, u]) => [k, u.value]), [top, mid, hor] = (d.lit3 || []).map((c) => c.clone().lerp(cloud, ENV_COVER * (d.day ?? 1)));
    if (top) { SKYU.skTop.value = top; SKYU.skMid.value = mid; SKYU.skHor.value = hor; SKYU.skOn.value = 0; }
    envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0, 1, 1200); for (const [k, v] of held) SKYU[k].value = v;
    w.facadeMats[MAT.GLASS].envMap = envRT.texture; w.facadeMats[MAT.GLASS].envMapIntensity = 0.9 - night * 0.6;
    setVehicleEnv(envRT.texture);
    const curGlass = glassMaterial();
    if (curGlass && !w.glassMats.includes(curGlass)) w.glassMats.push(curGlass);
    for (const m of w.glassMats) {
      if (m.isMeshStandardMaterial && m.envMap !== envRT.texture) { m.envMap = envRT.texture; m.needsUpdate = true; }
      const gm = wear(m);
      if (!gm.isMeshStandardMaterial) continue;
      if (gm.envMap !== envRT.texture) { gm.envMap = envRT.texture; gm.needsUpdate = true; }
      gm.envMapIntensity = m.userData?.pbr?.env ?? 1.35;
    }
    const wet = RAINU.uWet.value, dryEnv = 0.38 * (1 - 0.9 * dusk3);
    const wetRamp = Math.min(1, Math.max(0, (wet - 0.005) / 0.25));
    const wetIntensity = wet > 0.005 ? dryEnv + (Math.max(dryEnv, 1.1 * wet) - dryEnv) * wetRamp : dryEnv;
    for (const m of w.wetMats || []) {
      const wm = wear(m);
      if (!wm.isMeshStandardMaterial) continue;
      if (wm.envMap !== envRT.texture) { wm.envMap = envRT.texture; wm.needsUpdate = true; }
      wm.envMapIntensity = wetIntensity;
    }
  };
  function setPost(on) {
    postWant = !!on;
    if (!on && w.chain) { w.chain.dispose(); w.chain = null; }
    SKYU.skMask.value = on && !gpu ? 1 : 0;
    if (on && !w.chain) {
      if (!gpu) { w.chain = postChain(renderer); const v = renderer.getSize(new Vector2()); w.chain.setSize(v.x, v.y); w.chain.setNight(sky3, dusk3); }
      else if (w.gpuInited) { w.chain = gpu.createGpuPostChain(renderer, w.scene, w.camera); const v = renderer.getSize(new Vector2()); w.chain.setSize(v.x, v.y); w.chain.setNight(sky3, dusk3); }
    }
  }
  if (gpu && w.inited) {
    w.inited.then(() => {
      if (w.disposed) return;
      if (!pmrem && gpu.PMREMGenerator) { pmrem = new gpu.PMREMGenerator(renderer); setupEnvScene(); }
      if (postWant && !w.chain) setPost(true);
      if (lastDay) bakeEnv(lastDay);
    }).catch(() => {});
  }
  setPost(postWant);
  w.setPost = setPost;
  w.glassMats = w.glassMats || [];
  const cg = glassMaterial();
  if (cg && !w.glassMats.includes(cg)) w.glassMats.push(cg);
  w.env = () => envRT?.texture || null;
  return {
    setDay(d) {
      lastDay = d;
      const { night, dusk = 0 } = d;
      w.chain?.setNight(night, dusk); SKYU.skMask.value = w.chain && !gpu ? 1 : 0;
      sky3 = night; dusk3 = dusk;
      bakeEnv(d);
    },
    dispose() { setVehicleEnv(null); w.chain?.dispose(); envRT?.dispose(); envRT = null; envKey = ""; pmrem?.dispose(); groundG?.dispose(); groundM?.dispose(); },
  };
} });
