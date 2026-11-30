// P5: the reader's own photos (📔 notebook › My photos, kept in this browser's IndexedDB, never uploaded) whose EXIF
// position lies in this scene stand there as framed pictures on a post, for this device only (no other player sees
// them: nothing is sent). Built after the scene's first frame; replaced on the next scene.
import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from "../../vendor/three/three.module.js";
import { photos } from "../notebook/store.js";
import { toLocal } from "./logic.js";

const MAX = 24; // frames per scene

export async function hang(s, C) {
  drop(s);
  const list = (await photos()).filter((p) => p.x != null && p.y != null);
  if (s.C !== C || !s.world) return;
  const here = list.map((p) => [p, toLocal(C, p.x, p.y)]).filter(([, [x, y]]) => Math.abs(x) < C.half_m && Math.abs(y) < C.half_m).slice(-MAX);
  const made = [];
  const wood = new MeshLambertMaterial({ color: 0x5a3d22 });
  for (const [p, [x, y]] of here) {
    let bmp;
    try { bmp = await createImageBitmap(p.blob); } catch { continue; }
    if (s.C !== C || !s.world) { bmp.close?.(); break; }
    const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
    const tex = new CanvasTexture(cv); tex.colorSpace = SRGBColorSpace;
    const w = 2.4, h = (w * cv.height) / cv.width, g = new Group(), ground = s.world.ground?.(x, y) ?? 0;
    const pic = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex }));
    const frame = new Mesh(new BoxGeometry(w + 0.24, h + 0.24, 0.08), wood);
    const post = new Mesh(new CylinderGeometry(0.06, 0.06, 1.4, 8), wood);
    const back = new Mesh(pic.geometry, pic.material); // (the same picture on the back: seen from either side)
    pic.position.set(0, 1.4 + h / 2, 0.05); back.position.set(0, 1.4 + h / 2, -0.05); back.rotation.y = Math.PI;
    frame.position.set(0, 1.4 + h / 2, 0); post.position.set(0, 0.7, 0);
    g.add(post, frame, pic, back);
    g.position.set(x, ground, -y);
    g.rotation.y = Math.atan2(-x, y); // facing the scene's centre
    g.userData.myPhoto = p.id;
    s.world.scene.add(g); made.push(g);
  }
  s.myPhotos = { made, wood };
  if (made.length) s.kick?.();
}
export function drop(s) {
  const m = s.myPhotos;
  if (!m) return;
  for (const g of m.made) { g.removeFromParent(); g.traverse((o) => { o.geometry?.dispose(); if (o.material !== m.wood) { o.material?.map?.dispose(); o.material?.dispose(); } }); } // (the shared back twice: dispose is idempotent)
  m.wood.dispose();
  s.myPhotos = null;
}
