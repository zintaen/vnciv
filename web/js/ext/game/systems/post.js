// The post chain (G1.5): on unless the player turned it off. Glass towers
// reflect the hour's sky: an environment from the sky dome (setDay).
import { BackSide, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, SphereGeometry, Vector2 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { postChain } from "../post.js";
import { MAT } from "../geom.js";
import { wear } from "../look/shade.js";
import { RAINU } from "../world/materials.js";
import { glassMaterial, setVehicleEnv } from "../chars.js";

register("scene", { id: "post", order: 995, build(w) {
  const { renderer, gpu, dome } = w;
  let sky3 = 0, dusk3 = 0, envKey = "";
  const pmrem = gpu ? null : new PMREMGenerator(renderer), envScene = new Scene();
  const DAY_GND = new Color("#8a765c"), DUSK_GND = new Color("#7a5238"), NIGHT_GND = new Color("#231a18");
  let envRT = null, groundG = null, groundM = null;
  if (pmrem) {
    envScene.add(new Mesh(dome.geometry, dome.material));
    // warm earth/street lower-hemisphere bounce so downward-facing PBR normals never reflect bright sky or black
    groundG = new SphereGeometry(850, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    groundM = new MeshBasicMaterial({ color: DAY_GND, side: BackSide, fog: false });
    envScene.add(new Mesh(groundG, groundM));
  }
  function setPost(on) {
    if (!on && w.chain) { w.chain.dispose(); w.chain = null; }
    if (on && !w.chain && !gpu) { w.chain = postChain(renderer); const v = renderer.getSize(new Vector2()); w.chain.setSize(v.x, v.y); w.chain.setNight(sky3, dusk3); }
  }
  setPost(w.opts.post !== false);
  w.setPost = setPost;
  w.glassMats = w.glassMats || [];
  const cg = glassMaterial();
  if (cg && !w.glassMats.includes(cg)) w.glassMats.push(cg);
  w.env = () => envRT?.texture || null;
  return {
    setDay(d) {
      const { night, dusk = 0 } = d;
      w.chain?.setNight(night, dusk);
      sky3 = night; dusk3 = dusk;
      if (pmrem) { // the glass towers reflect this hour's sky and warm street ground bounce
        const key = `${Math.round(night * 1000)}|${Math.round(dusk * 1000)}|${Math.round((d.el ?? 1) * 50)}`;
        if (envRT && key === envKey) return;
        envKey = key;
        groundM.color.copy(DAY_GND).lerp(DUSK_GND, dusk).lerp(NIGHT_GND, night);
        envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0, 1, 1200);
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
      }
    },
    dispose() { setVehicleEnv(null); w.chain?.dispose(); envRT?.dispose(); envRT = null; envKey = ""; pmrem?.dispose(); groundG?.dispose(); groundM?.dispose(); },
  };
} });
