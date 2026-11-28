// "Tải video 15 giây / Download a 15-second video": a story chapter, a storm replay, the 63→34 merger, the historical
// borders, a fly-along or a timeline sweep of the current theme, filmed frame by frame (render.js) at 9:16 (1080×1920,
// TikTok / Reels / Shorts) or 16:9 (1920×1080), with a title and caption per segment, the source line and a 1.5 s
// end card, encoded with WebCodecs H.264 into an MP4 (mp4.js). Entry: the "Chia sẻ & tải về / Share & download" popover.
// Without WebCodecs H.264 (older Firefox / Safari) the dialog says so instead.
// The app's state (theme, year, mode, story step, camera) is put back after the render.
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { renderVideo, pickConfig, FORMATS } from "./render.js";
import { planFrames, fitScale, fileName, FPS, seriesYears } from "./plan.js";

const VI = lang === "vi";
const MERGE_S = 10.5; // ext/timeline/replay.js MERGE_MS
const waitFor = async (ok, ms = 4000) => { const t0 = Date.now(); while (!ok() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 50)); return ok(); };

export function install(app) {
  const srcById = new Map((app.data.sources || []).map((s) => [s.id, s]));
  const tl = () => app.timeline;

  // --- what can be filmed ----------------------------------------------------------------------------------------
  function stormList() {
    const S = tl()?.data?.storms || [];
    return S.map((s, i) => ({ i, name: s.name && s.name !== "Unnamed" ? s.name : t("Unnamed"), season: s.season, n: s.cells?.length || 0 }))
      .filter((s) => s.n > 0).sort((a, b) => b.season - a.season || b.n - a.n);
  }
  const lensSeries = () => {
    const id = app.state.lens?.id;
    return id && Object.values(tl()?.data?.series || {}).some((s) => s.lens === id) ? app.state.lens : null;
  };
  // the years the current theme has figures for (on the timeline's years)
  const sweepYears = (lens) => {
    const have = new Set(seriesYears(Object.values(tl()?.data?.series || {}).find((s) => s.lens === lens?.id)));
    return (tl()?.data?.years || []).filter((y) => have.has(+y));
  };

  /** Seconds the storm replay of timeline storm `i` lasts at ×1 (ext/timeline/replay.js: 1 day ≈ 1.5 s), or 0. */
  async function stormSeconds(i) {
    const pts = (await app.loadData("storm_tracks"))?.storms?.[i]?.points || [];
    return pts.length < 2 ? 0 : ((Date.parse(pts.at(-1)[0]) - Date.parse(pts[0][0])) / 864e5) * 1.5;
  }

  /** A plan: {subject, fit, segments: [{title, kicker, caption, live, source, scale, weight, start}], done()}. */
  async function makePlan(kind, opt) {
    const oneSeg = planFrames([1])[0]; // frames of a single-segment clip
    if (kind === "story") {
      const ch = app.story.chapters.find((c) => c.id === opt);
      if (!ch) return null;
      const n = ch.steps.length, segF = planFrames(ch.steps.map(() => 1));
      // a step that starts a replay plays it whole within the step (a storm or the merger, sped up)
      const spans = await Promise.all(ch.steps.map((s) => (s.replay === "storm" && s.storm >= 0 ? stormSeconds(s.storm) : s.replay === "merger" ? MERGE_S : 0)));
      return {
        subject: `story-${ch.id}`, fit: "contain",
        segments: ch.steps.map((s, i) => ({
          kicker: `${ch.title} · ${t("{n} of {m}", { n: i + 1, m: n })}`, title: s.title, caption: (s.facts || [])[0] || "",
          source: (s.cite || []).map((c) => c.label).join("; "),
          scale: spans[i] ? fitScale(spans[i] * 1.05, segF[i]) : 1,
          start: async () => {
            app.story.open({ kind: "chapter", ch: ch.id, i });
            await waitFor(() => app.story.view?.ch?.id === ch.id && app.story.view.i === i); // (a chapter's data may load first)
          },
        })),
      };
    }
    if (kind === "storm") {
      const st = tl()?.data?.storms?.[opt];
      const replayS = await stormSeconds(opt);
      if (!st || !replayS) return null;
      const name = st.name && st.name !== "Unnamed" ? st.name : t("Unnamed");
      const frames = oneSeg;
      return {
        subject: `storm-${name}-${st.season}`, fit: "contain",
        segments: [{
          kicker: t("Storm replay"), title: `${name} · ${st.season}`,
          caption: t("Hexes light up when the eye passes within 100 km at 34 kt or more (the lens's rule). Wind: the agency's estimate at each fix."),
          live: () => document.querySelector(".rp-bar:not([hidden]) .rp-read")?.textContent.replace(/\s+/g, " ").trim(),
          source: srcById.has("ibtracs") ? "IBTrACS v04r01 (NOAA NCEI)" : "",
          scale: fitScale(replayS * 1.02, frames), // the track ends on the last frame (+ the opening camera move)
          start: async () => { await tl().replay.storms([opt], st.season); await waitFor(() => tl().replay.kind === "storms"); },
        }],
      };
    }
    if (kind === "merger") {
      return {
        subject: "merger-2025", fit: "contain",
        segments: [{
          kicker: t("Provinces"), title: t("1 July 2025: 63 provinces become 34"),
          caption: t("The 23 new provinces merge their former provinces one after another (in the order Resolution 202/2025/QH15 lists them, per Wikipedia); the 11 that stay as they were pulse once."),
          live: () => document.querySelector(".rp-bar:not([hidden]) .rp-read")?.textContent.trim(),
          source: `${t("Resolution 202/2025/QH15")} (Wikipedia); OCHA COD-AB`,
          scale: MERGE_S / (MERGE_S + 2.5), // the merger, then 2.5 s of the 34 provinces with their names
          start: async () => {
            app.home?.(0);
            tl().setYear(2024);
            await tl().replay.prefetch?.();
            tl().setYear(2025);
            await waitFor(() => tl().replay.kind === "merger");
          },
        }],
      };
    }
    if (kind === "borders") {
      const D = await app.loadData("borders_history");
      if (!D?.frames?.length) return null;
      return {
        subject: `borders-${D.frames[0].id}-${D.frames.at(-1).id}`, fit: "contain",
        segments: D.frames.map((f, i) => ({
          kicker: `${t("Historical boundaries")} · ${f.date.slice(0, 4)}`, title: VI ? f.title_vi || f.title : f.title,
          caption: t(f.line17 ? "{n} province-level units in the North" : "{n} province-level units", { n: f.count }),
          source: (f.legal || []).map((l) => (VI ? l.text_vi || l.text : l.text)).join("; "),
          start: async () => { await app.borders.show(f.id); if (i === 0) app.home?.(0); },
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
    if (kind === "sweep") {
      const lens = lensSeries();
      if (!lens) return null;
      const years = sweepYears(lens);
      if (!years.length) return null;
      const src = lens.source === "nso_yearbook" ? t("NSO, Statistical Yearbooks") : srcById.get(lens.source)?.publisher || "";
      return {
        subject: `${lens.id}-${years[0]}-${years.at(-1)}`, fit: "contain",
        segments: years.map((y) => ({
          kicker: t(lens.name), title: String(y), caption: lens.unit ? t(lens.unit) : "", source: src,
          start: () => { tl().setYear(y); tl().replay.close(); }, // (crossing into 2025 would start the merger replay)
        })),
      };
    }
    return null;
  }

  // --- save and put back ------------------------------------------------------------------------------------------
  function snapshot() {
    const c = app.cam, v = app.story?.view;
    return {
      lens: app.state.lens?.id || null, year: tl()?.year ?? null, mode: app.mode, cam: { x: c.x, y: c.y, s: c.scale },
      story: v?.kind === "chapter" ? { ch: v.ch.id, i: v.i } : null, borders: app.mode === "borders" ? app.borders?.frame : null,
      motion: app.motion.userEnabled,
    };
  }
  function putBack(s) {
    tl()?.replay?.close?.();
    app.explore?.stopFly?.();
    if (s.story) app.story.open({ kind: "chapter", ch: s.story.ch, i: s.story.i });
    else if (s.borders) app.borders.show(s.borders);
    else {
      if (app.mode === "story") app.story.close();
      if (app.mode === "borders") app.borders.close();
      if (app.mode && app.mode !== s.mode) app.setMode(null);
      app.setLens(s.lens);
      if (tl() && tl().year !== s.year) { tl().setYear(s.year); tl().replay.close(); }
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
  function open(restore = document.activeElement) {
    if (document.querySelector(".vd-modal")) return;
    const st = stormList(), def = st.find((s) => s.name === "Yagi" && s.season === 2024) || st[0];
    const curCh = app.story?.view?.kind === "chapter" ? app.story.view.ch.id : null;
    const chapters = app.story?.chapters || [], lens = lensSeries(), sweep = lens ? sweepYears(lens) : [];
    const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(l)}</option>`).join("");
    const rows = [
      ["story", t("A story chapter"), chapters.length ? `<select class="vd-opt" aria-label="${esc(t("Chapter"))}">${opts(chapters.map((c) => [c.id, c.title]), curCh)}</select>` : "", !chapters.length],
      ["storm", t("A storm replay"), st.length ? `<select class="vd-opt" aria-label="${esc(t("Storm"))}">${opts(st.map((s) => [String(s.i), `${s.name} (${s.season})`]), String(def?.i))}</select>` : "", !st.length || !tl()?.replay],
      ["merger", t("1 July 2025: 63 provinces become 34"), "", !tl()?.replay],
      ["borders", t("Historical boundaries"), `<span class="muted">1976 → 2026</span>`, !app.borders],
      ["fly", t("Fly along the route"), app.explore ? `<select class="vd-opt" aria-label="${esc(t("Route to fly"))}">${opts(app.explore.journeys.map((j) => [j.id, j.title]), "rail_ns")}</select>` : "", !app.explore],
      ["sweep", t("The current theme, year by year"), sweep.length ? `<span class="muted">${esc(t(lens.name))} · ${esc(String(sweep[0]))} → ${esc(String(sweep.at(-1)))}</span>`
        : `<span class="muted">${esc(t("Pick a theme with yearly data first"))}</span>`, !sweep.length],
    ];
    const first = curCh ? "story" : rows.find((r) => !r[3])?.[0];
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
    } else if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      status.textContent = t("Reduced motion is on in your system: the video shows each step's end state.");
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
      const { W, H } = FORMATS[fmt];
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
        const plan = await makePlan(kind, kind === "storm" ? +opt : opt);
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
    b.innerHTML = `<span class="emoji" aria-hidden="true">🎬</span><span>${esc(t("Download a 15-second video"))} <span class="muted">MP4</span></span>`;
    b.addEventListener("click", () => { app.share?.close?.(false); open(document.getElementById("btn-more")); });
    embed.before(b);
  }
  injectStyle();
  app.video = { open, plan: makePlan, render: (plan, fmt, o) => renderVideo(app, plan, fmt, o), fps: FPS };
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
