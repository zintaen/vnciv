// The map's water from sourced detail (stream polish2d; web/data/water2d.json, pipeline/build/ext_water2d.py):
//   coast    what each stretch of shore is made of (OpenStreetMap beaches, dunes, shingle, cliffs and rock, mangroves,
//            tidal flats, sea walls; WorldCover / Global Mangrove Watch where nothing is mapped) → w.coastKind, read by
//            render/art/water.js (the shore's rims and shallows, and where the surf washes: not off mangroves or mud)
//   rivers   the measured water width along each river (OpenStreetMap river areas) → w.riverWidths (water.js widths)
//   lagoons  the OpenStreetMap lagoons (Tam Giang – Cầu Hai, Thị Nại, Ô Loan, …), which the 5 km grid draws as land:
//            a static layer (z 45: over the land art, under the rivers and borders) in brackish water with a reed rim
//   lakes    the OpenStreetMap lakes, reservoirs and ponds of 0.1 km² and more (Hồ Tây, Hoàn Kiếm, Trị An, Thác Bà, …; a
//            lazy CDN file, web/assets/map/lakes2d.json.gz, ~340 kB, fetched once the view first reaches the region zoom,
//            LOD_MIN_RPX.mid): drawn like the lagoons in the grid's lake colour, and water for every layer: w.lakeAt (the
//            one land mask, render/art/water.js landAt, so waterDrawnAt and core/rules too) and w.lakePaths (clipLand,
//            fillWater: the "on land only" layers, the city tiles, the scene square's veil); their islands stay land
// Drawing only, no UI (it is the map). Loaded once after the first frame (~16 kB gzipped); until then the map draws as
// before (sand all along, rivers by class).
import { LOD_MIN_RPX } from "../../render/art/lod.js";
import { landCovers } from "../../render/art/terrain.js";

const LAGOON = "#4a93a6", REED = "rgba(92,112,64,.55)", LAKES_RPX = LOD_MIN_RPX.mid; // (the lakes: from the region view, ./lakes.js)

export function install(app) {
  const w = app.w, grid = w.grid;
  let lagoons = null, lakes = null, lakesLoad = null, covered = false;
  // the lakes, from the region zoom on (./lakes.js, its own chunk: a failed fetch, none this visit), published as part
  // of the land mask: w.lakeAt, w.lakePaths
  const loadLakes = () => (lakesLoad ??= import("./lakes.js").then((m) => m.loadLakes()).then((L) => {
    if (!L || covered) { if (covered) lakesLoad = null; return; } // (covered meanwhile: loaded again on restore)
    lakes = L; w.lakeAt = L.lakeAt; w.lakePaths = L.lakePaths;
    w.coastV = (w.coastV || 0) + 1; // (the land mask changed: glyph tiles and the road network are rebuilt, ext/islands2d)
    app.invalidate?.();
  }).catch(() => {}));
  // covered by the role-play or A1 (app.motion releasable): the lakes' index and paths go (~10 MB on a phone); back,
  // fetched again (the browser's cache) before the map draws, with the land mask they make
  app.motion?.releasable?.({
    id: "lakes2d", early: true,
    release() {
      covered = true;
      const had = !!lakes;
      if (had) { lakes = null; lakesLoad = null; w.lakeAt = w.lakePaths = null; }
      return had;
    },
    restore() { const was = covered; covered = false; return was && grid.R * app.cam.scale >= LAKES_RPX ? loadLakes() : null; },
  });
  app.loadData("water2d").then((d) => {
    if (!d?.coast) return;
    const K = new Uint8Array(grid.size).fill(255);
    d.coast.cells.forEach((c, k) => { K[c] = d.coast.kind[k]; });
    w.coastKind = K;
    w.riverWidths = d.rivers || null;
    const q = d.q || 20;
    lagoons = (d.lagoons || []).map((o) => {
      const P = new Path2D(), outer = new Path2D();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      o.r.forEach((ring, j) => {
        let x = 0, y = 0;
        for (let k = 0; k < ring.length; k += 2) {
          x += ring[k]; y += ring[k + 1];
          const X = x / q, Y = y / q;
          for (const p of j ? [P] : [P, outer]) k ? p.lineTo(X, Y) : p.moveTo(X, Y);
          if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
        }
        P.closePath();
        if (!j) outer.closePath();
      });
      return { P, outer, box: [x0, y0, x1, y1] };
    });
    app.invalidate?.();
  }).catch(() => {});

  app.registerStaticLayer({
    id: "lagoons", z: 45, snapshot: true,
    visible: () => !!lagoons?.length,
    draw(ctx, vp, _w, o) {
      const s = vp.s, real = landCovers(vp, o.Rpx); // (on the true land cover: a fine rim, and its water colour, ext/world/land.js COLOR)
      for (const L of lagoons) {
        const b = L.box;
        if (b[2] < vp.x0 || b[0] > vp.x1 || b[3] < vp.y0 || b[1] > vp.y1 || (b[2] - b[0]) * s < 2) continue;
        // a reed and sand rim (its outer half shows), the water over it, then a pale waterline
        ctx.lineJoin = "round";
        if (!o.lens) {
          ctx.strokeStyle = REED;
          ctx.lineWidth = Math.max(2.4 / s, real ? 0 : 0.5);
          ctx.stroke(L.outer);
        }
        ctx.fillStyle = o.lens ? "rgba(120,170,210,.7)" : real ? "#4692c8" : LAGOON;
        ctx.fill(L.P, "evenodd");
        ctx.strokeStyle = "rgba(225,240,240,.55)";
        ctx.lineWidth = 1 / s;
        ctx.stroke(L.P);
      }
    },
  });

  app.registerStaticLayer({
    id: "lakes2d", z: 45, snapshot: true,
    visible: () => { if (!lakes && !covered && grid.R * app.cam.scale >= LAKES_RPX) loadLakes(); return !!lakes; },
    draw: (ctx, vp, _w, o) => lakes.draw(ctx, vp, o),
  });
}
