// C14: street tiles planned and building geometry built off the main thread (tiles.js planTile; geom.js buildings
// + vertex normals + merge).
// Messages:
//   {type: "config", base, search, host} once;
//   {type: "buildings", id, rows, roads, look, roofs, hv?, H?, N?, rowGround?} → {id, geom | null} (Transferable typed arrays);
//   {id, x, y, hole, cls} → {id, plan (tiles.js packPlan) | null} or {id, error}.
import { configure, planTile } from "./tiles.js";
import { buildings as geomBuildings, roadIndex } from "../geom.js";
import { lookTags } from "../logic.js";
import { free } from "../../../core/util.js";

export function computeNormals(pos, index) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const cbx = pos[c] - pos[b], cby = pos[c + 1] - pos[b + 1], cbz = pos[c + 2] - pos[b + 2];
    const abx = pos[a] - pos[b], aby = pos[a + 1] - pos[b + 1], abz = pos[a + 2] - pos[b + 2];
    const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
    n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
    n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
    n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (l > 0) { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  }
  return n;
}

/** Quantize accumulated vertex normals into an Int8Array [-127, 127], freeing the Float32Array accumulator immediately. */
function computeNormalsQ8(pos, index) {
  const n = computeNormals(pos, index);
  const out = new Int8Array(n.length);
  for (let i = 0; i < n.length; i++) out[i] = Math.max(-127, Math.min(127, Math.round(n[i] * 127)));
  free(n);
  return out;
}

export function mergeParts(parts) {
  if (!parts?.length) return null;
  if (parts.length === 1) { delete parts[0].kitc; return parts[0]; }
  let nv = 0, ni = 0;
  const per = new Array(8).fill(0);
  for (const b of parts) { nv += b.position.length / 3; ni += b.index.length; for (const gq of b.groups) per[gq.mat] += gq.count; }
  const position = new Float32Array(nv * 3), color = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const index = nv <= 65536 ? new Uint16Array(ni) : new Uint32Array(ni), groups = [];
  const at = [];
  for (let mat = 0, q = 0; mat < 8; mat++) { at[mat] = q; if (per[mat]) groups.push({ start: q, count: per[mat], mat }); q += per[mat]; }
  let v = 0;
  for (const b of parts) {
    position.set(b.position, v * 3); color.set(b.color, v * 3); normal.set(b.normal, v * 3); if (b.uv) uv.set(b.uv, v * 2);
    for (const gq of b.groups) { let q = at[gq.mat]; for (let i = gq.start; i < gq.start + gq.count; i++) index[q++] = b.index[i] + v; at[gq.mat] = q; }
    v += b.position.length / 3;
    free(b.position, b.color, b.uv, b.index, b.kitc, b.normal);
  }
  return { position, color, normal, uv, index, groups };
}

export function buildBuildings(m) {
  if (!m?.rows?.length) return null;
  let gr, rows = m.rows;
  if (m.rowGround) {
    if (m.rowGround.length === m.rows.length) {
      const rg = [];
      rows = m.rows.filter((r, idx) => {
        if (((r.length - 2) >> 1) < 3) return false;
        rg.push(m.rowGround[idx] ?? 0);
        return true;
      });
      gr = (_x, _y, idx) => rg[idx] ?? 0;
    } else {
      const rg = m.rowGround;
      rows = m.rows.filter((r) => ((r.length - 2) >> 1) >= 3);
      gr = (_x, _y, idx) => rg[idx] ?? 0;
    }
  } else if (m.hv && m.H && m.N) {
    const hv = m.hv, H = m.H, N = m.N, P1 = N + 1;
    gr = (x, y) => {
      const fi = Math.min(Math.max((x + H) / 100, 0), N - 1e-9), fj = Math.min(Math.max((H - y) / 100, 0), N - 1e-9);
      const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, w = fj - j, k = j * P1 + i;
      return u + w <= 1 ? hv[k] + u * (hv[k + 1] - hv[k]) + w * (hv[k + P1] - hv[k]) : hv[k + P1 + 1] + (1 - u) * (hv[k + P1] - hv[k + P1 + 1]) + (1 - w) * (hv[k + 1] - hv[k + P1 + 1]);
    };
  } else {
    gr = () => 0;
  }
  if (!rows.length) return null;
  const b = geomBuildings(rows, gr, { tags: lookTags(m.look), roadD: roadIndex(m.roads), detail: true, blocks: false, roofs: m.roofs });
  free(b.kitc);
  delete b.kitc;
  if (!b.index.length) {
    free(b.position, b.color, b.uv, b.index);
    return null;
  }
  b.normal = computeNormalsQ8(b.position, b.index);
  return { position: b.position, color: b.color, normal: b.normal, uv: b.uv, index: b.index, groups: b.groups };
}

if (globalThis.WorkerGlobalScope && globalThis instanceof globalThis.WorkerGlobalScope) {
  globalThis.onmessage = async (e) => {
    const m = e.data;
    if (m.type === "config") { configure({ fetch: (...a) => fetch(...a), base: m.base, search: m.search, host: m.host }); return; }
    try {
      if (m.type === "buildings") {
        const geom = buildBuildings(m);
        const xfer = geom ? [...new Set([geom.position.buffer, geom.color.buffer, geom.normal.buffer, geom.uv.buffer, geom.index.buffer].filter(Boolean))] : [];
        /** @type {any} */ (globalThis).postMessage({ id: m.id, geom }, xfer);
        return;
      }
      globalThis.postMessage({ id: m.id, plan: await planTile(m) });
    } catch (err) { globalThis.postMessage({ id: m.id, error: String(err?.message || err) }); }
  };
}
