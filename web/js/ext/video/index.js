// "Tải video 15 giây / Download a 15-second video": a journey (ext/story/journeys.js: a story chapter, the flight over
// Vietnam) or a fly-along, filmed frame by frame (render.js) at 9:16 (1080×1920,
// TikTok / Reels / Shorts) or 16:9 (1920×1080), with a title and caption per segment, the source line and a 1.5 s
// end card, encoded with WebCodecs H.264 into an MP4 (mp4.js). Entry: the "Chia sẻ & tải về / Share & download" popover.
// Without WebCodecs H.264 (older Firefox / Safari) the dialog says so instead.
// The app's state (theme, mode, journey shot, camera) is put back after the render.
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
const R = () => import("./render.js"); // (the renderer and the MP4 muxer load when a video is made, not at startup)
import { planFrames, fitScale, fileName, FPS } from "./plan.js";

const VI = lang === "vi";
const waitFor = async (ok, ms = 4000) => { const t0 = Date.now(); while (!ok() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 50)); return ok(); };

export function install(app) {

  /** A plan: {subject, fit, segments: [{title, kicker, caption, live, source, scale, weight, start}], done()}. */
  async function makePlan(kind, opt) {
    const oneSeg = planFrames([1])[0]; // frames of a single-segment clip
    if (kind === "story") return makePlan("journey", opt); // (the old name)
    if (kind === "journey") {
      const J = app.journeys, j = await J?.prepare(opt);
      if (!j) return null;
      const n = j.shots.length;
      return {
        subject: j.kind === "chapter" ? `story-${j.id}` : `journey-${j.id}`, fit: "contain",
        segments: j.shots.map((s, i) => ({
          kicker: `${j.title} · ${t("{n} of {m}", { n: i + 1, m: n })}`, title: s.title, caption: (s.facts || [])[0] || "",
          source: (s.cite || []).map((c) => c.label).join("; "),
          scale: 1,
          start: async () => {
            await J.open(j.id, { at: i, still: true });
            await waitFor(() => J.current?.id === j.id && J.shot === i);
          },
        })),
      };
    }
    if (kind === "fly") {
      const j = app.explore.journeys.find((x) => x.id === opt);
      if (!j) return null;
      const frames = oneSeg;
      const seg = {
        kicker: t("Fly along the route"), title: `${j.icon} ${j.title}`, caption: j.sub,
        live: () => document.querySelector(".xp-fly:not([hidden]) .xp-fly-cap")?.textContent.trim(),
        source: opt === "rail_ns" ? "© OpenStreetMap contributors" : "© OpenStreetMap contributors, Natural Earth",
        scale: 1, fit: "cover",
        start: async () => {
          if (!(await app.explore.fly(opt))) throw new Error("fly");
          seg.scale = fitScale(app.explore.flyer.seconds || 13.5, frames); // the whole journey in the clip
        },
      };
      return { subject: `fly-${opt}`, fit: "cover", segments: [seg] };
    }
    return null;
  }

  // --- save and put back ------------------------------------------------------------------------------------------
  function snapshot() {
    const c = app.cam, J = app.journeys;
    return {
      lens: app.state.lens?.id || null, mode: app.mode, cam: { x: c.x, y: c.y, s: c.scale },
      journey: J?.current ? { id: J.current.id, k: Math.max(0, J.shot) } : null, motion: app.motion.userEnabled,
    };
  }
  function putBack(s) {
    app.explore?.stopFly?.();
    if (s.journey) app.journeys.open(s.journey.id, { at: s.journey.k, still: true });
    else {
      if (app.journeys?.current) app.journeys.close();
      if (app.mode && app.mode !== s.mode) app.setMode(null);
      app.setLens(s.lens);
      app.cam.stop?.();
      Object.assign(app.cam, { x: s.cam.x, y: s.cam.y, scale: s.cam.s });
      app.markMoved?.();
    }
    if (!s.motion) app.motion.setEnabled(false);
    app.requestDraw();
  }

  // --- the dialog -------------------------------------------------------------------------------------------------
  let busy = null; // {cancelled}
  let closeAfter = false; // the dialog was closed during a render: it goes once the render has stopped
  /** pre: {kind, opt} to pick (the journey player's "Tải video 15 giây": {kind: "journey", opt: id}). */
  function open(restore = document.activeElement, pre = null) {
    if (document.querySelector(".vd-modal")) return;
    const curJ = pre?.kind === "journey" ? pre.opt : app.journeys?.current?.id || null;
    const journeys = app.journeys?.list || [];
    const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(l)}</option>`).join("");
    const rows = [
      ["journey", t("A journey"), journeys.length ? `<select class="vd-opt" aria-label="${esc(t("Journey"))}">${opts(journeys.map((j) => [j.id, j.title]), curJ)}</select>` : "", !journeys.length],
      ["fly", t("Fly along the route"), app.explore ? `<select class="vd-opt" aria-label="${esc(t("Route to fly"))}">${opts(app.explore.journeys.map((j) => [j.id, j.title]), "rail_ns")}</select>` : "", !app.explore],
    ];
    const first = curJ ? "journey" : rows.find((r) => !r[3])?.[0];
    const modal = document.createElement("div");
    modal.className = "modal vd-modal";
    modal.innerHTML = `<div class="vd-card panel" role="dialog" aria-modal="true" aria-labelledby="vd-title" tabindex="-1">
      <button type="button" class="close icon-btn" aria-label="${esc(t("Close"))}">✕</button>
      <h2 id="vd-title">${esc(t("Download a 15-second video"))}</h2>
      <p class="muted">${esc(t("Drawn frame by frame from the map, with a title and caption for each step, the source and an atlasvn.online end card. Ready for TikTok, Reels, Shorts or a post."))}</p>
      <fieldset class="vd-src"><legend>${esc(t("What to film"))}</legend>
        ${rows.map(([id, label, extra, off]) => `<div class="vd-row"><label><input type="radio" name="vd-src" value="${id}"${off ? " disabled" : ""}${id === first ? " checked" : ""}> ${esc(label)}</label>${extra}</div>`).join("")}
      </fieldset>
      ${app.daynight?.on ? `<label class="vd-day"><input type="checkbox" class="vd-daylight" checked> ${esc(t("In daylight (not the clock's time now)"))}</label>` : ""}
      <fieldset class="vd-fmt"><legend>${esc(t("Format"))}</legend>
        <label><input type="radio" name="vd-fmt" value="9x16" checked> ${esc(t("Vertical 9:16"))} <span class="muted">1080×1920 · TikTok, Reels, Shorts</span></label>
        <label><input type="radio" name="vd-fmt" value="16x9"> ${esc(t("Landscape 16:9"))} <span class="muted">1920×1080</span></label>
      </fieldset>
      <div class="vd-go-row"><button type="button" class="btn vd-go">${esc(t("Create the video"))}</button>
        <button type="button" class="btn vd-cancel" hidden>${esc(t("Cancel"))}</button></div>
      <progress class="vd-prog" max="1" value="0" hidden aria-label="${esc(t("Progress"))}"></progress>
      <div class="vd-status" role="status" aria-live="polite"></div>
    </div>`;
    document.body.appendChild(modal);
    const card = modal.querySelector(".vd-card"), q = (s) => modal.querySelector(s);
    const status = q(".vd-status"), prog = q(".vd-prog"), go = q(".vd-go"), cancel = q(".vd-cancel");
    // pick the row whose select is used
    modal.addEventListener("change", (e) => {
      const sel = e.target.closest(".vd-opt");
      if (sel) sel.closest(".vd-row").querySelector("input").checked = true;
    });
    if (!window.VideoEncoder) {
      status.textContent = t("This browser cannot make videos: it has no WebCodecs H.264 encoder. Try a recent Chrome, Edge or Safari (16.4 or newer).");
      go.disabled = true;
    }

    const close = () => {
      if (busy) { busy.cancelled = true; closeAfter = true; status.textContent = t("Cancelling…"); return; }
      modal.remove();
      if (restore && document.contains(restore)) restore.focus();
    };
    modal.addEventListener("click", (e) => {
      if (e.target === modal || e.target.closest(".close")) close();
      else if (e.target.closest(".vd-cancel") && busy) { busy.cancelled = true; status.textContent = t("Cancelling…"); }
      else if (e.target.closest(".vd-go")) run();
    });
    modal.addEventListener("keydown", (e) => {
      e.stopPropagation(); // no map shortcuts behind the dialog
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      const f = [...card.querySelectorAll("button:not([hidden]):not([disabled]), input:not([disabled]), select")];
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    (q("input[name=vd-src]:checked") || go).focus();

    async function run() {
      const kind = q("input[name=vd-src]:checked")?.value, fmt = q("input[name=vd-fmt]:checked").value;
      if (!kind || busy) return;
      const opt = q("input[name=vd-src]:checked").closest(".vd-row").querySelector(".vd-opt")?.value;
      const { renderVideo, pickConfig, FORMATS } = await R(), { W, H } = FORMATS[fmt];
      if (!(await pickConfig(W, H))) {
        status.textContent = t("This browser cannot make videos: it has no WebCodecs H.264 encoder. Try a recent Chrome, Edge or Safari (16.4 or newer).");
        return;
      }
      busy = { cancelled: false };
      app.videoBusy = true; // main.js: no history entries for the steps it films
      const saved = snapshot();
      // a video made at night would be dark: noon today in Vietnam unless the box is unticked
      const day = app.daynight?.on && q(".vd-daylight")?.checked;
      if (day) { const d = new Date(Date.now() + 7 * 36e5); app.daynight.preview(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 5)); }
      go.hidden = true; cancel.hidden = false; prog.hidden = false; prog.value = 0;
      card.querySelectorAll("fieldset, .vd-daylight").forEach((f) => (f.disabled = true));
      status.textContent = t("Preparing…");
      cancel.focus();
      try {
        if (!saved.motion) app.motion.setEnabled(true); // the animations are the point (put back afterwards)
        const plan = await makePlan(kind, opt);
        if (!plan) throw new Error("unavailable");
        const res = await renderVideo(app, plan, fmt, {
          signal: busy,
          onProgress: (n, total) => { prog.value = n / total; status.textContent = t("Drawing frame {n} of {m}…", { n, m: total }); },
        });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(res.blob);
        a.download = fileName(plan.subject, fmt);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        status.textContent = t("Saved {file} ({mb} MB, {s} s to make)", { file: a.download, mb: (res.bytes / 1e6).toFixed(1).replace(".", VI ? "," : "."), s: Math.round(res.ms / 1000) });
        app.videoLast = { ...res, file: a.download, blob: res.blob }; // (checks and automation)
      } catch (err) {
        if (err?.message === "cancelled") status.textContent = t("Cancelled.");
        else {
          console.warn("video:", err);
          status.textContent = err?.message === "no-encoder"
            ? t("This browser cannot make videos: it has no WebCodecs H.264 encoder. Try a recent Chrome, Edge or Safari (16.4 or newer).")
            : t("Could not make the video in this browser.");
        }
      } finally {
        busy = null;
        putBack(saved);
        if (day) app.daynight.preview(null);
        app.videoBusy = false;
        go.hidden = false; cancel.hidden = true; prog.hidden = true;
        card.querySelectorAll("fieldset, .vd-daylight").forEach((f) => (f.disabled = false));
        if (closeAfter) { closeAfter = false; close(); } else go.focus();
      }
    }
    return { close };
  }

  // --- entry: the Share & download popover, after the image ----------------------------------------------------------
  const pop = document.getElementById("share-pop");
  const embed = pop?.querySelector('[data-act="embed"]');
  if (embed) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sp-item vd-share";
    b.dataset.opens = "video";
    b.innerHTML = `<span class="emoji" aria-hidden="true">🎬</span><span>${esc(t("Download a 15-second video"))} <span class="muted">MP4</span></span>`;
    b.addEventListener("click", () => { app.share?.close?.(false); open(document.getElementById("btn-more")); });
    embed.before(b);
  }
  injectStyle();
  app.video = { open, plan: makePlan, render: (plan, fmt, o) => R().then((m) => m.renderVideo(app, plan, fmt, o)), fps: FPS };
}

function injectStyle() {
  if (document.getElementById("vd-style")) return;
  const el = document.createElement("style");
  el.id = "vd-style";
  el.textContent = `
.vd-card { position: relative; width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 24px); overflow: auto; padding: 16px 18px; box-sizing: border-box; font-size: 13px; }
.vd-card h2 { margin: 0 30px 6px 0; font: normal 20px var(--serif); color: var(--gold-bright); }
.vd-card p { margin: 0 0 10px; }
.vd-card .close { position: absolute; top: 12px; right: 12px; }
.vd-card fieldset { border: 1px solid var(--line); border-radius: 6px; margin: 0 0 10px; padding: 6px 10px 8px; }
.vd-card legend { color: var(--ink-dim); padding: 0 4px; }
.vd-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 30px; }
.vd-row label, .vd-fmt label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.vd-fmt label { display: flex; min-height: 28px; }
.vd-card input[type=radio] { accent-color: #c9a45c; width: 16px; height: 16px; }
.vd-card select { max-width: 100%; min-height: 28px; background: rgba(0,0,0,.3); color: var(--ink); border: 1px solid var(--line); border-radius: 4px; font: inherit; }
.vd-card :disabled + * , .vd-row:has(input:disabled) label { opacity: .55; }
.vd-day { display: flex; align-items: center; gap: 6px; min-height: 28px; margin: 0 0 8px; cursor: pointer; }
.vd-day input { accent-color: #c9a45c; width: 16px; height: 16px; }
.vd-go-row { display: flex; gap: 10px; align-items: center; margin-top: 4px; }
.vd-go-row .btn { min-height: 34px; padding: 0 14px; }
.vd-prog { display: block; width: 100%; height: 8px; margin: 10px 0 4px; accent-color: #c9a45c; }
.vd-prog[hidden], .vd-card [hidden] { display: none !important; }
.vd-status { min-height: 18px; color: var(--ink-dim); }
.vd-share .emoji { width: 16px; text-align: center; }`;
  document.head.appendChild(el);
}
