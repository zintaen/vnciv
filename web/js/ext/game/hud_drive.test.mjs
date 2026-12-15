// Unit tests for Sunwind driving HUD (hud_drive.js) and HUD plate/vector contracts (hud.js).
// Run: node web/js/ext/game/hud_drive.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDriveHud, formatVnPlate, DRIVE_HUD_CSS } from "./hud_drive.js";
import { CSS as HUD_CSS } from "./hud.js";

function makeMockDoc() {
  const byId = new Map();
  function makeEl(tag) {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      ownerDocument: null,
      parentNode: null,
      children,
      style: {},
      dataset: {},
      hidden: false,
      _id: "",
      _text: "",
      _html: "",
      get id() { return this._id; },
      set id(v) {
        if (this._id) byId.delete(this._id);
        this._id = String(v);
        if (this._id) byId.set(this._id, this);
      },
      get className() { return [...classes].join(" "); },
      set className(v) {
        classes.clear();
        for (const c of String(v).split(/\s+/).filter(Boolean)) classes.add(c);
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => {
          const on = f === undefined ? !classes.has(c) : !!f;
          if (on) classes.add(c); else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ""); },
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v ?? "");
        // Parse lightweight nested tags with class="..." for querySelector in tests
        children.length = 0;
        const re = /<([a-z0-9-]+)([^>]*)>/gi;
        let m;
        while ((m = re.exec(this._html))) {
          if (m[2].endsWith("/")) { /* self-closing still has classes we may query */ }
          const cm = /\bclass="([^"]+)"/.exec(m[2]);
          if (!cm) continue;
          const child = makeEl(m[1]);
          child.className = cm[1];
          const dm = /\bstroke-dashoffset="([^"]+)"/.exec(m[2]);
          if (dm) child.setAttribute("stroke-dashoffset", dm[1]);
          const tm = /\btransform="([^"]+)"/.exec(m[2]);
          if (tm) child.setAttribute("transform", tm[1]);
          child.hidden = /\bhidden\b/.test(m[2]);
          children.push(child);
        }
      },
      appendChild(child) {
        child.parentNode = this;
        children.push(child);
        return child;
      },
      remove() {
        if (this._id) byId.delete(this._id);
        if (this.parentNode) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
          this.parentNode = null;
        }
      },
      querySelector(sel) {
        const cls = sel.startsWith(".") ? sel.slice(1) : null;
        if (!cls) return null;
        for (const c of children) {
          if (c.classList.contains(cls)) return c;
          const nested = c.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      },
    };
    el.ownerDocument = doc;
    return el;
  }

  const doc = {
    head: null,
    body: null,
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => byId.get(id) ?? null,
  };
  doc.head = makeEl("head");
  doc.body = makeEl("body");
  return doc;
}

// 1. formatVnPlate covers VN city codes, vehicle roles, explicit overrides, and unplated rides
{
  const hnCar = formatVnPlate({ kind: "sedan", cityId: "hn", id: "car1" });
  assert.ok(hnCar && hnCar.tone === "white" && /^29[A-Z]-\d{3}\.\d{2}$/.test(hnCar.text), hnCar?.text);

  const hcmMoto = formatVnPlate({ kind: "scooter", cityId: "hcm", id: "m1" });
  assert.ok(hcmMoto && hcmMoto.tone === "white" && /^59[A-Z]\d-\d{3}\.\d{2}$/.test(hcmMoto.text), hcmMoto?.text);

  const bus = formatVnPlate({ kind: "bus", cityId: "dn", id: "b1" });
  assert.ok(bus && bus.tone === "yellow" && /^43B-\d{3}\.\d{2}$/.test(bus.text), bus?.text);

  const cop = formatVnPlate({ kind: "suv", variant: "police", cityId: "hcm", id: "p1" });
  assert.ok(cop && cop.tone === "blue" && /^51A-\d{3}\.\d{2}$/.test(cop.text), cop?.text);

  const custom = formatVnPlate({ kind: "bicycle", plate: "29a-888.88" });
  assert.deepEqual(custom, { text: "29A-888.88", tone: "white" });

  assert.equal(formatVnPlate({ kind: "bicycle", cityId: "hn" }), null);
  assert.equal(formatVnPlate({ kind: "xichlo", cityId: "hue" }), null);
  assert.equal(formatVnPlate({ kind: "xuong", cityId: "can-tho" }), null);
}

// 2. createDriveHud strict hidden-on-foot contract + Sunwind circular dial updates
{
  const doc = makeMockDoc();
  const root = doc.createElement("div");
  doc.body.appendChild(root);

  const hud = createDriveHud(root);
  assert.ok(hud.el, "creates driving HUD element");
  assert.equal(hud.el.hidden, true);
  assert.equal(hud.el.style.display, "none");
  assert.ok(doc.getElementById("gm-drivehud-css"), "injects drive HUD CSS");

  // Calling update with null keeps it strictly hidden
  hud.update({ car: null });
  assert.equal(hud.el.hidden, true);
  assert.equal(hud.el.style.display, "none");

  // Driving sedan in Hanoi with explicit plate & over speed limit
  hud.update({
    car: { id: "c1", st: { kind: "sedan", v: 20, limit: 50 / 3.6, health: { hp: 80, maxHp: 100, stage: 0 } } },
    cityId: "hn",
    plate: "29A-682.19",
    gear: "Gear 3",
  });
  assert.equal(hud.el.hidden, false);
  assert.equal(hud.el.style.display, "");
  assert.equal(hud.el.querySelector(".gm-dh-spd").textContent, "72");
  assert.equal(hud.el.querySelector(".gm-dh-limit").textContent, "50");
  assert.equal(hud.el.querySelector(".gm-dh-limit").classList.contains("is-over"), true);
  assert.equal(hud.el.dataset.over, "1");
  assert.equal(hud.el.querySelector(".gm-dh-gear").textContent, "Gear 3");
  assert.equal(hud.el.querySelector(".gm-dh-plate").hidden, false);
  assert.equal(hud.el.querySelector(".gm-dh-plate").textContent, "29A-682.19");
  assert.equal(hud.el.querySelector(".gm-dh-fill").style.width, "80%");
  const ticksHtml = hud.el.querySelector(".gm-dh-ticks").innerHTML;
  assert.ok(ticksHtml.includes(">160<") && ticksHtml.includes(">20<") && ticksHtml.includes("gm-dh-tick-min"), "car scale ticks 0..160 with major/minor ticks");
  const ptrRot = hud.el.querySelector(".gm-dh-pointer").getAttribute("transform");
  assert.ok(ptrRot && !ptrRot.startsWith("rotate(135 "), `pointer rotates past 135 deg: ${ptrRot}`);

  // Damaged / on-fire underbone motorbike
  hud.update({
    car: { id: "m2", st: { kind: "underbone", v: 10, health: { hp: 8, maxHp: 100, stage: 3 } } },
    cityId: "hcm",
  });
  assert.equal(hud.el.dataset.state, "fire");
  assert.equal(hud.el.querySelector(".gm-dh-fire").hidden, false);
  assert.equal(hud.el.querySelector(".gm-dh-fill").style.width, "8%");
  assert.match(hud.el.querySelector(".gm-dh-plate").textContent, /^59[A-Z]\d-\d{3}\.\d{2}$/);
  assert.ok(!hud.el.querySelector(".gm-dh-ticks").innerHTML.includes(">160<"), "motorbike dial uses 0..120 scale");

  // Bicycle hides motor plate unless explicitly set
  hud.update({
    car: { id: "b1", st: { kind: "bicycle", v: 6, health: { hp: 70, maxHp: 70, stage: 0 } } },
    cityId: "hn",
  });
  assert.equal(hud.el.querySelector(".gm-dh-plate").hidden, true);
  assert.ok(hud.el.querySelector(".gm-dh-ticks").innerHTML.includes(">60<"), "bicycle dial uses 0..60 scale");

  // Dismount hides immediately and strictly
  hud.update({ car: null });
  assert.equal(hud.el.hidden, true);
  assert.equal(hud.el.style.display, "none");

  hud.dispose();
  assert.equal(doc.getElementById("gm-drivehud-css"), null, "cleans up style when last instance disposed");
}

// 3. HUD source contracts: zero emoji in living bars, FOV cone + casings in hud.js, PhotoMode compatibility
{
  const hudSrc = readFileSync(new URL("./hud.js", import.meta.url), "utf8");
  assert.ok(!hudSrc.includes("🛡"), "shield uses vector SVG instead of emoji");
  assert.ok(hudSrc.includes("SVG_HEART") && hudSrc.includes("SVG_BOLT"), "living bars use SVG micro-icons");
  assert.ok(hudSrc.includes("gm-mini-compass") && hudSrc.includes("coneGrad"), "minimap renders compass ticks and FOV cone");
  assert.ok(hudSrc.includes("roadCase") && hudSrc.includes("majorCase"), "minimap renders two-pass road casings");
  assert.ok(hudSrc.includes("snap.veh?.plate ?? car?.st?.plate"), "hud.js forwards plate to driveHud");
  assert.ok(HUD_CSS.includes(".gm-mini { position: absolute; left: 18px; top: 18px;"), "preserves minimap position contract");
  assert.ok(DRIVE_HUD_CSS.includes(".gm-drivehud[hidden] { display: none !important; }"), "preserves hidden-on-foot CSS");
}

// 4. All 34 provinces & authentic mounted VN model + livery labels in driving HUD
{
  const states = JSON.parse(readFileSync(new URL("../../../data/states.json", import.meta.url), "utf8"));
  for (const s of states) {
    const p = formatVnPlate({ kind: "sedan", stateAbbr: s.abbr, id: `probe_${s.abbr}` });
    assert.ok(p && p.tone === "white" && /^\d{2}[A-Z]-\d{3}\.\d{2}$/.test(p.text), `${s.abbr} plate: ${p?.text}`);
  }
  assert.ok(formatVnPlate({ kind: "sedan", stateAbbr: "DNA", id: "dn1" }).text.startsWith("43"));
  assert.ok(formatVnPlate({ kind: "sedan", stateAbbr: "HUE", id: "h1" }).text.startsWith("75"));
  assert.ok(formatVnPlate({ kind: "sedan", stateAbbr: "CTH", id: "c1" }).text.startsWith("65"));
  assert.ok(formatVnPlate({ kind: "sedan", stateAbbr: "LDO", id: "l1" }).text.startsWith("49"));

  const doc = makeMockDoc();
  const root = doc.createElement("div");
  doc.body.appendChild(root);
  const hud = createDriveHud(root);
  hud.update({
    car: {
      id: "tx_1",
      variant: "taxi",
      st: { kind: "sedan", v: 12, plate: "51G-842.19", modelLabel: "VINFAST VF E34 · XANH SM", health: { hp: 100, maxHp: 100, stage: 0 } },
    },
    cityId: "hcm",
    stateAbbr: "HCM",
  });
  assert.equal(hud.el.querySelector(".gm-dh-name").textContent, "VINFAST VF E34 · XANH SM");
  assert.equal(hud.el.querySelector(".gm-dh-plate").textContent, "51G-842.19");
  assert.equal(hud.el.querySelector(".gm-dh-plate").dataset.tone, "yellow");
  hud.dispose();
}

console.log("hud_drive ok");
