// The map's water from sourced detail (stream polish2d; web/data/water2d.json, pipeline/build/ext_water2d.py):
//   coast    what each stretch of shore is made of (OpenStreetMap beaches, dunes, shingle, cliffs and rock, mangroves,
//            tidal flats, sea walls; WorldCover / Global Mangrove Watch where nothing is mapped) → w.coastKind, read by
//            render/art/water.js (the shore's rims and shallows, and where the surf washes: not off mangroves or mud)
//   rivers   the measured water width along each river (OpenStreetMap river areas) → w.riverWidths (water.js widths)
//   lagoons  the OpenStreetMap lagoons (Tam Giang – Cầu Hai, Thị Nại, Ô Loan, …), which the 5 km grid draws as land:
//            a static layer (z 45: over the land art, under the rivers and borders) in brackish water with a reed rim
// Drawing only, no UI (it is the map). Loaded once after the first frame (~16 kB gzipped); until then the map draws as
// before (sand all along, rivers by class).
const LAGOON = "#4a93a6", REED = "rgba(92,112,64,.55)";

export function install(app) {
  const w = app.w, grid = w.grid;
  let lagoons = null;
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
      const s = vp.s;
      for (const L of lagoons) {
        const b = L.box;
        if (b[2] < vp.x0 || b[0] > vp.x1 || b[3] < vp.y0 || b[1] > vp.y1 || (b[2] - b[0]) * s < 2) continue;
        // a reed and sand rim (its outer half shows), the water over it, then a pale waterline
        ctx.lineJoin = "round";
        if (!o.lens) {
          ctx.strokeStyle = REED;
          ctx.lineWidth = Math.max(2.4 / s, 0.5);
          ctx.stroke(L.outer);
        }
        ctx.fillStyle = o.lens ? "rgba(120,170,210,.7)" : LAGOON;
        ctx.fill(L.P, "evenodd");
        ctx.strokeStyle = "rgba(225,240,240,.55)";
        ctx.lineWidth = 1 / s;
        ctx.stroke(L.P);
      }
    },
  });
}
