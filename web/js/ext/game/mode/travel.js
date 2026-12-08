// Role-play session, travel (split from mode.js by concern): the legs of travel.json in the world, the rides (train,
// coach, plane, ferry) and the driven trips with cruise. Mixed into the Session class by mode.js (Object.assign).
import { t } from "../../../i18n.js";
import { esc, int } from "../../../format.js";
import * as L from "../logic.js";
import * as K from "../cities.js";
// drive/cruise.js (the road-leg cruise) is a lazy chunk: fetched only when a leg is driven on a vehicle
const isExpressway = (leg) => /^CT\./.test(leg.via?.[0] || ""); // (as cruise.js isExpressway: an expressway leg's first way is CT.xx)
import { toYaw, KINDS as VKINDS } from "../drive/vehicle.js";
import { current } from "../mode.js";

const ICON = { rail: "🚆", air: "✈️", road: "🚌", ferry: "⛴️" };
const LAW36 = "https://thuvienphapluat.vn/van-ban/Giao-thong-Van-tai/Luat-Trat-tu-an-toan-giao-thong-duong-bo-2024-so-36-2024-QH15-444251.aspx";
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const travel = {
  // --- travel: the legs of travel.json (rail along OSM track, domestic air routes, roads, ferries; distances estimated) --
  async travelDialog() {
    let tr = null;
    try { tr = await K.loadTravel(); } catch { /* offline */ }
    if (!current(this) || !this.world || this.busy()) return;
    const opts = L.legsFrom(tr?.legs, this.cityId, this.man.cities);
    this.trips = opts;
    // G5d: on a vehicle, road legs are driven in the world (drive/cruise.js) instead of taken by coach
    const car = this.live.car, bike = car && VKINDS[car.st.kind].bike;
    const drive = (o) => (car && o.leg.mode === "road" ? `<br><button type="button" class="gm-btn gm-trip gm-drive" data-drive="${opts.indexOf(o)}"${bike && isExpressway(o.leg) ? " disabled" : ""}>${bike ? "🛵" : "🚗"} ${esc(bike && isExpressway(o.leg) ? t("Motorbikes may not use expressways") : t("Drive there yourself"))}</button>` : "");
    const how = (m, km) => ({ rail: t("by train, about {km} km", { km }), air: t("by plane, about {km} km", { km }), road: t("by road, about {km} km", { km }), ferry: t("by ferry, about {km} km", { km }) }[m] || `${km} km`);
    this.dialog(`<h2>🚆 ${esc(t("Travel"))}</h2>
      <p class="gm-muted">${esc(t("Routes to the neighbouring cities: railways along OpenStreetMap track, the domestic air routes listed in Wikipedia's airport articles, main roads and ferries from OpenStreetMap. Distances are estimates. You ride the whole way in the world, time compressed to about a minute. Walking, vehicles and these trips are the only ways to move (no teleport)."))}</p>
      ${car ? `<p class="gm-muted">${esc(t("Riding or driving: on a road route you can drive there yourself, with ⏩ fast-forward (F) on the long stretches. Motorbikes may not use expressways (Law 36/2024/QH15 on road traffic order and safety, Article 25(3))."))} <a href="${LAW36}" target="_blank" rel="noopener">${esc(t("Source"))}</a></p>` : ""}
      <ul class="gm-trips">${opts.map((o, i) => `<li><button type="button" class="gm-btn gm-trip" data-trip="${i}">${ICON[o.leg.mode] || "🚆"} <b>${esc(this.cityName(o.to))}</b> · ${esc(how(o.leg.mode, int(o.leg.km)))}${o.leg.via?.length ? ` · ${esc(o.leg.via.slice(0, 2).join(", "))}` : ""}</button>${drive(o)}</li>`).join("") || `<li>${esc(t("No route found in the data."))}</li>`}</ul>
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`, ".gm-trip");
    this.$(".gm-dialog").querySelectorAll(".gm-trip").forEach((b) => b.addEventListener("click", () => (b.dataset.drive ? this.driveTrip(this.trips[+b.dataset.drive]) : this.trip(this.trips[+b.dataset.trip]))));
  },
  async trip(o) {
    if (!o?.path?.length || this.busy()) return;
    this.riding = true; // until the next scene has settled (or the trip failed)
    try { await this.tripGo(o); } finally { this.riding = false; }
  },
  async tripGo(o) {
    this.hooks("trip", o); // G4b hook: the leader's party is asked to join (features/party.js)
    this.closeDialog(); this.closeCard(); this.live.talking?.close();
    const app = this.app, mode = o.leg.mode;
    this.keys.clear(); // (no keyup arrives while away)
    // G5d: every mode is ridden in the world (ride.js): the train, coach, ferry or plane runs the whole leg on the
    // streamed country layer under a chase camera, and the next scene is built where it stops (no cut, no teleport).
    // The atlas fly-over below is left only for when the ride cannot be built.
    if (this.world) {
      if (this.live.car) { this.live.car.st.v = 0; this.live.getOff(this.me); } // (the vehicle stays parked at the station)
      this.el.classList.add("gm-ride");
      const note = (this.rideNote = document.createElement("div")); note.className = "gm-trip-note"; note.setAttribute("role", "status");
      note.textContent = `${ICON[mode] || "🚆"} ${this.cityName()} → ${this.cityName(o.to)}`; document.body.appendChild(note);
      let end = null;
      try {
        const R = await import("../ride.js");
        const r = await R.createRide({ world: this.world, stream: this.stream, C: this.C, leg: o.leg, path: o.path.flat(), still: !app.motion?.enabled });
        if (!current(this)) { r.dispose(); return; }
        this.me.visible = false;
        r.mode = mode; r.label = note.textContent;
        end = await new Promise((res) => { this.ride = r; this.rideDone = res; this.kick(); });
        this.ride = null; this.rideDone = null; r.dispose();
      } catch (e) { console.warn("game: ride", e); this.ride = null; }
      note.remove(); this.el.classList.remove("gm-ride");
      if (!current(this)) return;
      if (end) { // G3 hook: play.js scores trips along a leg
        this.via = o.leg.id;
        const ok = await this.enter(o.to, { arrive: { x: end.x, y: end.y, yaw: toYaw(end.h) } }).catch(() => false);
        this.via = null;
        if (!ok && current(this)) this.me.visible = true; // the next scene did not load: still here, seen again
        return;
      }
      this.me.visible = true;
    }
    this.stop();
    this.el.classList.add("gm-away"); // the atlas shows through: the camera flies the route
    app.motion?.pause?.(false, "game");
    const xs = o.path.map((p) => p[0]), ys = o.path.map((p) => p[1]);
    app.fitBounds?.(Math.min(...xs) - 30, Math.min(...ys) - 30, Math.max(...xs) + 30, Math.max(...ys) + 30, { ms: 600 });
    const still = !app.motion?.enabled;
    const ms = still ? 1500 : 4200, t0 = performance.now() + 600;
    let p = 0;
    const off = app.motion?.register?.({
      id: "game-trip", z: 150, ambient: false, active: () => p < 1,
      draw(ctx, cam, _a, f) {
        p = still ? 1 : Math.max(0, Math.min(1, (performance.now() - t0) / ms));
        ctx.save(); ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
        const sp = o.path.map(([x, y]) => cam.toScreen(x, y));
        ctx.lineWidth = 3; ctx.strokeStyle = { rail: "#f0c040", air: "#9fd3ff", road: "#ffb070", ferry: "#7fe0d0" }[mode] || "#f0c040"; ctx.setLineDash(mode === "air" || mode === "ferry" ? [8, 6] : []);
        ctx.beginPath(); sp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.setLineDash([]);
        const P = L.pathOf(sp.flat()), at = L.along(P, P.len * p);
        ctx.font = "26px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(ICON[mode] || "🚆", at[0], at[1]);
        ctx.restore();
      },
    });
    app.requestDraw?.();
    const toast = document.createElement("div"); toast.className = "gm-trip-note"; toast.setAttribute("role", "status");
    toast.textContent = `${ICON[mode] || "🚆"} ${this.cityName()} → ${this.cityName(o.to)}`; document.body.appendChild(toast);
    await new Promise((r) => setTimeout(r, ms + 700));
    off?.(); toast.remove();
    if (!current(this)) return; // left during the trip: exit() already gave the atlas back
    app.motion?.pause?.(true, "game");
    this.el.classList.remove("gm-away");
    this.via = o.leg.id; // G3 hook: play.js scores trips along a leg
    await this.enter(o.to);
    this.via = null;
  },

  /** One step of a ride (ride.js) in the loop: the streamed country under it, the chase camera; done → trip() goes on. */
  rideStep(dt) {
    const r = this.ride, st = r.step(dt);
    this.stream.update(st.x, st.y, r.mode === "air" ? "air" : "fast");
    this.occupiedHere(st.x, st.y);
    this.world.tick((Date.now() / 1000) % 86400);
    this.world.draw(80);
    const txt = `${r.label} · ${int(st.km)} km`;
    if (this.rideNote && this.rideNote.textContent !== txt) this.rideNote.textContent = txt;
    if (st.done) this.rideDone?.(st);
  },
  /** G5d: drive a road leg in the world on the current vehicle: the cruise (drive/cruise.js) runs the leg's road at its
   * speed limit, with fast-forward on the long stretches (F); the scene at the end is built where the road arrives. */
  async driveTrip(o) {
    const car = this.live.car;
    if (!car || !o?.path?.length || this.busy()) return;
    if (VKINDS[car.st.kind].bike && isExpressway(o.leg)) { this.toast(t("Motorbikes may not use expressways")); return; }
    this.hooks("trip", o);
    this.closeDialog(); this.closeCard(); this.live.talking?.close(); this.keys.clear();
    let CR = null;
    this.arriving = true; // (busy from here: no second trip while the cruise module loads)
    try { CR = await import("../drive/cruise.js"); } catch (err) { console.warn("game: cruise", err); } finally { this.arriving = false; }
    if (!CR) { this.toast(t("This trip could not start. Try again.")); return; }
    if (!current(this) || !this.live.car) return;
    const leg = CR.orient(o.leg, this.cityId, o.to), C = this.C;
    // the road itself, draped on the terrain (as ride.js draws a coach's), and the heights the vehicle rides on
    let xyz = null;
    this.arriving = true; // (busy while the road is draped: no second trip meanwhile)
    try {
      const CO = await import("../country.js");
      xyz = await Promise.race([CO.drapePath(Array.from(leg.path), { mode: "road", origin: C.map }).catch(() => null), new Promise((r) => setTimeout(() => r(null), 6000))]);
    } catch { /* no draped road: the stream's heights */ } finally { this.arriving = false; }
    if (!current(this) || this.C !== C || !this.live.car) return;
    if (xyz) { const F = L.frameOf(C); for (let i = 0; i + 2 < xyz.length; i += 3) [xyz[i], xyz[i + 1]] = F.toL(xyz[i], xyz[i + 1]); } // (C14: in the scene's frame, as toLocal puts the vehicle)
    const road = xyz && this.SM.roadMesh(xyz, this.world.base);
    if (road) this.world.scene.add(road);
    this.cruise = { o, c: CR.createCruise({ legs: [leg], km: o.leg.km }, { group: VKINDS[car.st.kind].group, ff: true }), km: o.leg.km, xyz, k: 0, road, base: this.world.base };
    this.toast(`${VKINDS[car.st.kind].bike ? "🛵" : "🚗"} ${this.cityName()} → ${this.cityName(o.to)} · ${t("F: fast-forward on / off")}`);
    this.kick();
  },
  /** One cruise step: the vehicle on the leg (local metres of this scene's frame) → the ground height under it. */
  cruiseStep(dt) {
    const cr = this.cruise, st = cr.c.step(dt), [X, Y] = L.toLocal(this.C, st.x, st.y), h = this.C.half_m;
    let g = Math.abs(X) < h && Math.abs(Y) < h ? this.world.surface(X, Y) : null;
    if (g == null && cr.xyz) { // on the draped road: the nearest of its points ahead (a pointer that only moves on)
      const P = cr.xyz, d = (k) => (P[3 * k] - X) ** 2 + (P[3 * k + 1] - Y) ** 2;
      while (3 * cr.k + 5 < P.length && d(cr.k + 1) <= d(cr.k)) cr.k++;
      g = P[3 * cr.k + 2] - cr.base + 0.45;
    }
    g ??= this.stream.heightAt(X, Y) ?? 0;
    this.px = X; this.py = Y; this.ph = this.face = toYaw(st.h);
    this.live.setCar(X, Y, st.h, st.done ? 0 : st.v, dt, g);
    this.yaw += wrapA(this.ph - this.yaw) * Math.min(1, dt * 2);
    const el = this.$(".gm-speed"), txt = `${int(st.km)} / ${int(cr.km)} km · ${Math.round(st.v * 3.6)} km/h${st.factor > 1.5 ? ` · ⏩ ×${Math.round(st.factor)}` : ""}`;
    if (el.textContent !== txt) el.textContent = txt;
    el.hidden = false; el.classList.remove("gm-over"); this.el.classList.toggle("gm-cruise", !st.done);
    if (st.done) { // the road arrives: the next scene where it ends, still riding (no swap, no jump)
      this.cruise = null; this.arriving = true; this.via = cr.o.leg.id; this.el.classList.remove("gm-cruise");
      if (cr.road) { cr.road.removeFromParent(); cr.road.geometry.dispose(); cr.road.material.dispose(); }
      this.enter(cr.o.to, { arrive: { x: st.x, y: st.y, yaw: this.ph }, car: this.live.car?.st.kind }).finally(() => { this.via = null; this.arriving = false; });
    }
    return g;
  },

};
