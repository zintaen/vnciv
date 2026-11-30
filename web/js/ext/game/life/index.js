// Role-play "playlife" (phase X), loaded by mode.js after the shell: contextual only, no menu or button of its own.
//   C10 interiors: at the door of a pagoda, đình or market of the scene (landmarks.json template) or of a listed garden /
//       stilt house, the E prompt reads "Enter"; inside, the room (./interior.js) replaces the city until "Go outside".
//   C11 seasonal activities: where and when the clock opens one (./logic.js actsHere), the E prompt offers it; each
//       press is one step; the last one notes it in the travel journal (kept on this device).
//   P4 locals remember you: a greeting hook (npc/dialogue.js) from the journal, with a dish of the province to try.
// The mode calls near(best, x, y) from checkNear, and update / draw / use / back while the player is inside.
import { t, lang } from "../../../i18n.js";
import { esc } from "../../../format.js";
import * as K from "../cities.js";
import { toMap, step as walkStep } from "../logic.js";
import * as P from "./logic.js";

const WALK = 1.4, RUN = 3.8; // m/s (live.js)
let lifeP = null;
const loadLife = () => (lifeP ??= fetch(new URL("data/game/life.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).catch(() => { lifeP = null; return null; }));
const TYPE = { pagoda: "the main hall of the pagoda", dinh: "the communal house (đình)", market: "the market hall", garden: "the garden house (nhà rường)", stilt: "the stilt house" };
const ACT = { trungthu: "Carry a lantern for Trung thu", banhchung: "Wrap bánh chưng for Tết", rice_plant: "Help transplant the rice", rice_harvest: "Help bring in the rice harvest", thung: "Row a basket boat (thuyền thúng)", pottery: "Throw a pot at the wheel" };
const wiki = (url) => ({ label: `Wikipedia: ${decodeURIComponent((url || "").replace("https://vi.wikipedia.org/wiki/", "")).replace(/_/g, " ")}`, url });

export function attach(s) { return new Life(s); }

class Life {
  constructor(s) {
    this.s = s; this.doors = []; this.key = null; this.items = new Map(); this.run = null; this.inside = null;
    loadLife().then((l) => { this.life = l; this.key = null; });
    // P4: the greeting hook (the journal and culture.json are read on this device only)
    Promise.all([import("../npc/dialogue.js"), import("../npc/culture-topics.js").then((m) => m.loadCulture()), import("../journal.js")]).then(([dlg, C, jr]) => {
      if (this.dead) return;
      this.offGreet = dlg.registerGreeting((ctx) => this.greet(C, jr, ctx));
    }).catch((e) => console.warn("game: life greeting", e));
  }
  dispose() { this.dead = true; this.leave(); this.offGreet?.(); }

  // --- P4 ----------------------------------------------------------------------------------------------------------
  greet(C, jr, ctx) {
    const day = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
    const r = P.remember(C, jr.loadJ(globalThis.localStorage), ctx, day);
    if (!r) return null;
    const nm = (d) => (lang === "en" && d.en ? d.en : d.vi);
    const text = [r.last ? t("Your journal says you saw {what} lately. Good choice!", { what: r.last.name }) : "", r.dish ? t("Since you came back, try {dish}: people here love it.", { dish: nm(r.dish) }) : ""].filter(Boolean).join(" ");
    return { text, src: r.dish ? wiki(r.dish.wiki || r.dish.url) : { label: t("Your travel journal (on this device)"), url: null } };
  }

  // --- what is near (mode.js checkNear) ----------------------------------------------------------------------------------
  sync() {
    const s = this.s, key = `${s.cityId}|${!!this.life}`;
    if (this.key === key || !s.C || !this.life) return;
    this.key = key; this.doors = []; this.items.clear();
    const id = s.cityId, C = s.C;
    K.loadLandmarks().then((reg) => { if (this.key === key) this.doors = P.doors(this.life, reg?.landmarks, id, C); }).catch(() => {});
  }
  /** The prompt item: a door within reach first (over the landmark's own "Look"), else best, else an activity here. */
  near(best, px, py) {
    if (this.inside) return this.inside.item;
    this.sync();
    let door = null, dd = Infinity;
    for (const d of this.doors) { const k = Math.hypot(d.x - px, d.y - py); if (k < d.r && k < dd) { door = d; dd = k; } }
    const toDoor = () => this.item(`door:${door.type}:${door.x},${door.y}`, () => t("Enter {where}", { where: door.name }), () => this.enter(door));
    if (door && door.type !== "market") return toDoor();
    if (best && best.kind !== "market" && !door) return best; // (a landmark, a station, a vehicle keep their prompt)
    const s = this.s, w = s.clock, C = s.C;
    if (!w || !C || !this.life) return door ? toDoor() : best;
    const m = toMap(C, px, py), cls = s.stream?.classAt?.(m[0], m[1]) ?? null;
    const boat = P.placeNear(this.life.activities.thung, m); // (water is tested only near a named basket-boat place)
    const year = new Date(Date.now() + 7 * 36e5).getUTCFullYear(), done = (a) => !!s.journal?.j.items[P.entryId(a.id, a.place?.name, year)];
    const acts = P.actsHere(this.life, w, { market: best?.kind === "market" || door?.type === "market", cls, map: m, water: !!boat && (cls === 0 || cls === 1 || P.nearWater(C, px, py)) })
      .filter((a) => !done(a)); // (done this year: the market's door, or nothing, again)
    if (this.run && !acts.some((a) => a.id === this.run.id)) this.run = null; // walked away: start again next time
    const a = acts[0];
    if (!a) return door ? toDoor() : best;
    const steps = P.STEPS[a.id], n = this.run?.id === a.id ? this.run.n : 0;
    return this.item(`act:${a.id}:${n}`, () => `${t(steps[n])} (${n + 1}/${steps.length})${n ? "" : ` · ${t(ACT[a.id])}`}`, () => this.stepAct(a));
  }
  /** One stable prompt item per key (mode.js re-renders the prompt when the item's kind changes). */
  item(key, text, use) {
    let it = this.items.get(key);
    if (!it) { it = { kind: `life:${key}`, x: this.s.px, y: this.s.py, get prompt() { return text(); }, use }; this.items.set(key, it); }
    return it;
  }
  refresh() { const s = this.s; s.near = null; s.nearT = 0; s.checkNear?.((Date.now() / 1000) % 86400); }

  // --- C11 -----------------------------------------------------------------------------------------------------------------
  stepAct(a) {
    const s = this.s, steps = P.STEPS[a.id], src = this.life.activities[P.actOf(a.id)];
    if (this.run?.id !== a.id) {
      this.run = { id: a.id, n: 0 };
      const rows = [{ text: t("A short activity in {n} steps: press E for each one.", { n: steps.length }), src: null }];
      if (src.quote) rows.push({ text: `“${src.quote}”`, src: wiki(src.url) });
      if (a.id.startsWith("rice_")) rows.push({ text: t("The rice calendar here: {stage} this month (by region).", { stage: t(a.id === "rice_plant" ? "planting" : "harvest season") }), src: { label: "USDA FAS IPAD crop calendar", url: "https://ipad.fas.usda.gov/rssiws/al/crop_calendar/seasia.aspx" } });
      if (a.place) rows.push({ text: t("Here: {place}.", { place: a.place.name }), src: a.place.url ? { label: a.place.url.includes("openstreetmap") ? "OpenStreetMap" : "Wikipedia", url: a.place.url } : null });
      s.card(t(ACT[a.id]), t("Illustrative: the steps are the game's own, not a guide."), rows);
    }
    const n = this.run.n;
    s.toast(`✔ ${t(steps[n])}`);
    if (n + 1 < steps.length) { this.run.n = n + 1; this.refresh(); return; }
    this.run = null;
    const year = new Date(Date.now() + 7 * 36e5).getUTCFullYear();
    s.journal?.add({ kind: P.KIND[a.id], id: P.entryId(a.id, a.place?.name, year), name: `${t(ACT[a.id])}${a.place ? ` · ${a.place.name}` : ""} (${year})`, url: src.url || null });
    this.refresh();
  }

  // --- C10 -----------------------------------------------------------------------------------------------------------------
  async enter(door) {
    const s = this.s;
    if (this.inside || this.busyIn || !s.world) return;
    this.busyIn = true;
    try {
      const [A, I] = await Promise.all([import("../assets.js"), import("./interior.js")]);
      await A.loadKit(I.PACKS).catch(() => {});
      const real = (s.look?.state?.().tier ?? "real") === "real", info = this.life.interiors[door.type];
      const room = await I.buildRoom(door.type, { getAsset: A.getAsset, real, hour: s.clock?.h ?? 12 });
      if (this.dead || !s.world) { room.dispose(); return; }
      const [, D] = room.size;
      this.inside = { door, room, info, x: 0, y: -(D / 2 - 1.2), yaw0: s.yaw, pitch0: s.pitch, vol: null, at: 0 };
      this.inside.item = this.item(`out:${door.type}`, () => t("Go outside"), () => this.leave());
      s.yaw = 0; s.pitch = 0.34; s.inside = this; s.el.classList.add("gm-in");
      if (info.sacred && s.snd?.on) { this.inside.vol = s.snd.volume; s.snd.setVolume(this.inside.vol * 0.3); }
      s.closeCard?.();
      s.toast(info.sacred ? `🙏 ${t("A place of worship: walk quietly, no running.")}` : `🚪 ${t("You step inside {where}.", { where: door.name })}`);
      s.card(door.name, t("Inside {what}: drawn in one style from its article, not this building's own plan.", { what: t(TYPE[door.type]) }), [
        { text: `“${info.quote}”`, src: wiki(info.url) },
        ...(door.url ? [{ text: t("This place on the map."), src: { label: door.url.includes("wikidata") ? "Wikidata" : door.url.includes("openstreetmap") ? "OpenStreetMap" : "Wikipedia", url: door.url } }] : []),
      ]);
      s.journal?.add({ kind: "architecture", id: `in:${door.type}:${door.name}`.slice(0, 120), name: door.name, url: door.url || info.url });
      this.refresh();
      s.kick?.();
    } catch (e) { console.warn("game: interior", e); s.toast(t("This place could not open. Try again.")); } finally { this.busyIn = false; }
  }
  leave() {
    const s = this.s, I = this.inside;
    if (!I) return;
    this.inside = null; s.inside = null; s.el?.classList.remove("gm-in");
    if (I.vol != null) s.snd?.setVolume(I.vol);
    s.yaw = I.yaw0 + Math.PI; s.pitch = I.pitch0; // (back out of the door, facing away from it)
    I.room.dispose();
    s.closeCard?.();
    this.refresh();
  }
  /** A frame inside: first-person walking (walk only in a sacred hall), the camera at eye height. */
  update(dt) {
    const s = this.s, I = this.inside, k = s.keys;
    const ix = (k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0) + s.stickIn[0], iy = (k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0) + s.stickIn[1];
    const run = !I.info.sacred && (k.has("run") || Math.hypot(...s.stickIn) > 0.95);
    const st = walkStep(I.x, I.y, [ix, iy], s.yaw, run ? RUN : WALK, dt, 1e4);
    if (st) { if (!I.room.solid(st[0], -I.y)) I.x = st[0]; if (!I.room.solid(I.x, -st[1])) I.y = st[1]; }
    const cam = I.room.camera, c = s.canvas;
    cam.aspect = (c.clientWidth || 1) / (c.clientHeight || 1); cam.updateProjectionMatrix();
    cam.position.set(I.x, 1.6, -I.y);
    const look = (0.34 - s.pitch) * 0.9;
    cam.lookAt(I.x + Math.sin(s.yaw), 1.6 + Math.tan(look), -I.y - Math.cos(s.yaw));
    // the prompt: "Go outside" by the door, else nothing (no other prompt inside)
    const atDoor = Math.hypot(I.x - I.room.door[0], -I.y - I.room.door[1]) < 2.2, it = atDoor ? I.item : null;
    if (it !== s.near) { s.near = it; const pr = s.$(".gm-prompt"); pr.hidden = !it; if (it) pr.innerHTML = `<kbd>E</kbd> ${esc(it.prompt)}`; }
  }
  draw() { const I = this.inside; this.s.world.renderer.render(I.room.scene, I.room.camera); }
}
