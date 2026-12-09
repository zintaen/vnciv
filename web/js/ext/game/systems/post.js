// The post chain (G1.5): on unless the player turned it off; the light variant on phones. Desktop's glass towers
// reflect the hour's sky: an environment from the sky dome (setDay).
import { Mesh, PMREMGenerator, Scene, Vector2 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { postChain } from "../post.js";
import { MAT } from "../geom.js";

register("scene", { id: "post", order: 995, build(w) {
  const { renderer, phone, gpu, dome } = w;
  let sky3 = 0, dusk3 = 0;
  const pmrem = phone || gpu ? null : new PMREMGenerator(renderer), envScene = new Scene();
  let envRT = null;
  if (pmrem) envScene.add(new Mesh(dome.geometry, dome.material));
  function setPost(on) {
    if (!on && w.chain) { w.chain.dispose(); w.chain = null; }
    if (on && !w.chain && !gpu) { w.chain = postChain(renderer, { phone }); const v = renderer.getSize(new Vector2()); w.chain.setSize(v.x, v.y); w.chain.setNight(sky3, dusk3); }
  }
  setPost(w.opts.post !== false);
  w.setPost = setPost;
  w.env = () => envRT?.texture || null;
  return {
    setDay({ night, dusk = 0 }) {
      w.chain?.setNight(night, dusk);
      sky3 = night; dusk3 = dusk;
      if (pmrem) { // the glass towers reflect this hour's sky
        envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0, 1, 1200);
        w.facadeMats[MAT.GLASS].envMap = envRT.texture; w.facadeMats[MAT.GLASS].envMapIntensity = 0.9 - night * 0.6;
      }
    },
    dispose() { w.chain?.dispose(); envRT?.dispose(); pmrem?.dispose(); },
  };
} });
