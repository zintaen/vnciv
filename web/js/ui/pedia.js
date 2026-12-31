// The Almanac's pages: what every number means and exactly where it comes from. Phase J: they are the "Nguồn /
// Sources" tab of 📊 Số liệu (ext/analysis renders them; main.js's app.pedia.open(page) opens that tab on a page).
import { resolveTables } from "../terrain.js";
import { esc, fixed } from "../format.js";
import { parseHex, luminance } from "../color.js";
import { icon, glyph } from "./icon.js";
import { formatLensValue } from "./lenses.js";
import { fmtYear, yearNum } from "./infoPanel.js";
import { t } from "../i18n.js";
import { AGE_CLASS, ageText, healthText } from "../ext/game/age.js";
import { ONLINE } from "../ext/game/online.js";
import { cyberskillUrl, REPO_URL, GITHUB_SVG } from "../app/brand.js";

const COVER_ICON = { forest_deciduous: "l-forest", forest_evergreen: "l-forest", forest_mixed: "l-forest", cropland: "l-farmland", pasture: "l-farmland", urban: "l-developed" };
// Glyph colour that reads on a resource medallion (dark on light faces such as nuclear yellow or silver).
const inkOn = (hex) => {
  try { return /^#[0-9a-f]{6}$/i.test(hex || "") && luminance(parseHex(hex)) > 0.4 ? "#1c1710" : "#f8f0d8"; } catch { return "#f8f0d8"; }
};
const CATEGORY = { energy: "Energy", mineral: "Minerals", agri: "Agriculture" };
// Almanac nav labels that differ from the page key (the key stays for links and pedia.open()).
const PAGE_LABEL = { Resources: "Power plants" };

export function pediaPages(data) {
  const srcName = (id) => data.sources?.find((s) => s.id === id)?.title || id || "";
  const nn = data.nation.nation || {};
  const ny = (f) => fmtYear(nn.years?.[f]);
  // The province lenses NSO publishes only for the 34 provinces of 2025, with their years.
  const only34 = () => (data.lenses?.lenses || []).filter((l) => l.level === "34" && !l.agg) // (agg: a lens repainted on the 34 from a 63-province one)
    .map((l) => (t(l.name).includes(yearNum(l.year)) ? esc(t(l.name)) : `${esc(t(l.name))} (${esc(fmtYear(l.year))})`)).join(", ");
  const YIELD_FIELD = { food: "paddy", production: "employed", gold: "gdp", science: "students", culture: "tourism" };
  const h2 = (ic, fb, text) => `<h2>${icon(ic, fb, { size: 24 })}<span>${esc(text)}</span></h2>`;

  // (an account made while playing together was on: nothing of it is loaded or asked before the press)
  document.addEventListener("click", (e) => { const b = e.target.closest?.("[data-old-account]"); if (b) import("../ext/game/oldaccount.js").then((m) => m.open(b)).catch((x) => console.warn("old account", x)); });

  // Page keys stay English (pedia.open("Yields")); titles and text go through t().
  const pages = {
    "About this map": () => {
      const km = data.world.km_per_unit || 1;
      const g = data.world.grid;
      return `
      ${h2("pedia", "📖", t("About this map"))}
      <p>${t("A living atlas of the real Vietnam. Nothing is invented: every tile, city and number comes from public data, listed under <i>Sources</i>.")}</p>
      <h4>${t("How it's built")}</h4>
      <p>${t("Vietnam is projected (Albers equal-area) and cut into {cols}×{rows} hexes, each {km} km corner to corner (about {area} km²). Each hex belongs to the province and former province under most of its sample points. Terrain comes from elevation samples and land-cover pixels inside each hex. Hoàng Sa (Paracel) and Trường Sa (Spratly) islands, far smaller than a hex, are shown by the hexes at their centres, as part of Đà Nẵng and Khánh Hòa.", {
        cols: g.cols, rows: g.rows, km: Math.round(g.radius * 2 * km), area: Math.round(2.598 * (g.radius * km) ** 2) })}</p>
      <p>${t("<b>Provinces</b> are the 34 provinces and centrally-run cities created on 1 July 2025. The 2025 yearbook publishes most statistics both for them and for the 63 <b>former provinces</b> they were merged from, and some only for the 34 provinces (see <i>Provinces</i>).")}</p>
      <p>${t("<b>Cities</b> are the 63 seats of the former provinces. Like a metro area in a strategy game, each city stands for its whole former province: its banner numbers cover the province, not just the town.")}</p>
      <h4>${t("Years and sources")}</h4>
      <p>${t("The numbers come from the NSO Statistical Yearbook 2025 (published July 2026): its Part I for the 63 former provinces and its appendix for the 34 provinces, where 2025 values are preliminary and GRDP 2025 is an estimate. The 2026 figures (GRDP growth in the first 9 months, industrial jobs on 1 October) are estimates from NSO's monthly reports. A few tables stop earlier (housing and literacy 2024, university students 2023). Every panel shows the year of each figure and compares it only with Vietnam's figure for the same year.")}</p>
      <p>${t("Money is shown in US dollars.")} ${esc(t(data.nation.currency?.note || ""))}</p>
      <h4>${t("Controls")}</h4>
      <p>${t("Drag or arrow keys / WASD to pan · scroll, +/– or double-click to zoom · click a city or a province to open it · / or ⌘K to search places, communes and provinces · L to cycle lenses · <i>Layers</i> for roads, rail, communes and more · R to show or hide power plants · ? for all shortcuts · Esc to close.")}</p>
      <p>${t("The address bar always holds a link to what you're looking at (lens, selection and view); use <i>Share</i> to copy it or to download a picture.")}</p>
      <h4>${esc(t("Role-play (game)"))}</h4>
      <p><b>${AGE_CLASS}</b> ${esc(ageText())}. ${esc(healthText())}. ${esc(t("Many of its vehicles and animals, and the people's faces, were made with the help of AI models."))} <a href="${REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md#models-made-with-the-help-of-ai-models" target="_blank" rel="noopener">${esc(t("Which ones"))}</a></p>
      <h4>${esc(t("Privacy"))}</h4>
      <p>${esc(t("The atlas sets no cookies and keeps no ID in your browser. To find and fix problems it sends anonymous error reports, and it counts a few actions (page views, themes, layers, stories, searches by the kind of result, never what you typed) with no identifier, IP address or user agent. Nothing is sent when your browser has Do Not Track or Global Privacy Control on. The records hold nothing that identifies you and are kept to see how the atlas is used over time."))}${ONLINE ? ` ${esc(t("Once per visit it also sends coarse performance classes (device memory and processor class, screen size class, frame rate, number of slow tasks, memory use, role-play loading time), which are only added to daily counts, with no identifier, IP address or user agent."))}` : ""}</p>
      <p>${esc(t("The contact form keeps your name, email, message, language, the page you wrote from, your browser's type and version and a one-way hash of your IP address, and mails the message to CyberSkill through Resend; all of it only to answer you and to stop abuse. It is kept for 12 months; the copy in our mailbox, until you ask us to delete it."))}</p>
      <p>${esc(t("A fault report (the red bug, or U) becomes public on GitHub at once: your words as you wrote them, the picture if you leave it in, and the details shown in the window before you send it. It never holds your character's name, your saved game or your IP address. The picture is deleted after about 7 months at the latest."))}</p>
      <p>${esc(t("The atlas's files, counts and photos come from and go to services of companies abroad (Cloudflare, Supabase, Wikimedia), which see your IP address, as every website does."))}</p>
      <p>${esc(t("Your notebook (⋯ › My notebook: your places, own photos, postcards, plans and dishes) stays in this browser and is never sent; the position of your own photos is read on your device. It has its own Export, Import and Delete all."))}</p>
      <p>${esc(t("CyberSkill is responsible for this data. Under Vietnam's Law on Personal Data Protection (91/2025/QH15) you may ask what we hold about you, have it corrected, copied or deleted, withdraw your consent, object to its use, and complain or sue. Write to us through the contact form."))} <a href="${REPO_URL}/blob/main/PRIVACY.md" target="_blank" rel="noopener">${esc(t("Everything in detail"))}</a></p>
      <p><button type="button" class="btn" data-old-account>${esc(t("Delete an old account"))}</button></p>
      <h4>${esc(t("Who made this map"))}</h4>
      <p class="pd-maker"><img src="img/brand/cyberskill-logo-primary.svg" width="44" height="44" alt="CyberSkill">${esc(t("This atlas is made by CyberSkill, a software studio in Ho Chi Minh City founded in 2020. It builds web apps, mobile apps and internal systems, and offers AI services."))}</p>
      <p><a href="${esc(cyberskillUrl("almanac"))}" target="_blank" rel="noopener">cyberskill.world</a> ·
        <a href="https://github.com/cyberskill-official?utm_source=atlasvn&amp;utm_medium=referral&amp;utm_campaign=almanac" target="_blank" rel="noopener">github.com/cyberskill-official</a></p>
      <p>${t("The atlas itself is open source under the MIT licence:")} <a href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_SVG} github.com/zintaen/vnciv</a></p>
      <p>${esc(t("Fonts: Be Vietnam Pro and Lora (shown as \"AtlasVN Serif\"), SIL Open Font License 1.1."))} <a href="fonts/FONTS.txt" target="_blank" rel="noopener">${esc(t("Font licences"))}</a></p>`;
    },
    Yields: () => `
      ${h2("y-production", "⚙️", t("Yields"))}
      <p>${t("Civilization's yields mapped onto real measures that Vietnam's statistics office publishes for every province. <b>Gold is GDP</b> (GRDP): output per year, counted where the work is done.")}</p>
      <table>${data.nation.yields.map((y) => `<tr><td class="ic" style="color:${esc(y.color)}">${glyph(y, 26)}</td><td><b style="color:${esc(y.color)}">${esc(t(y.label))}${y.key === "gold" ? " (GRDP)" : ""}</b><br>${esc(t(y.description))}</td></tr>`).join("")}</table>
      <p>${t("Years: {list}.", { list: data.nation.yields.map((y) => `${esc(t(y.label))} ${esc(fmtYear(nn.years?.[YIELD_FIELD[y.key]]))}`).join(", ") })} ${t("Per-resident figures divide by the population of the same year.")} ${esc(t(data.nation.currency?.note || ""))}</p>
      <h4>${t("Work &amp; income")}</h4>
      <p>${t("Unemployment = unemployed ÷ labour force in working age (Labour Force Survey). Income is the average monthly income per person from the Household Living Standards Survey, × 12: per person, not per household.")} ${t("Both are {y}.", { y: esc(ny("unemployment")) })}</p>`,
    Provinces: () => `
      ${h2("terrain", "🗺️", t("Provinces"))}
      <p>${t("Click any land hex without a city to open its province. A province's totals add up its former provinces ({vintage}).", {
        vintage: esc(t(data.nation.vintage)) + (data.nation.gdp_vintage ? `; GRDP: ${esc(t(data.nation.gdp_vintage))}` : "") })}</p>
      <p>${t("<b>Ranks</b> (\"#3 of {n}\") compare the {n} provinces; 1 is the largest.", { n: data.world.states.length })}</p>
      <h4>${t("Years and levels")}</h4>
      <p>${t("Most rates of the 34 provinces (income, poverty, Gini, unemployment, trained workers, GRDP growth, internet, clean water, housing, IT skills) are NSO's own figures from the appendix of the Statistical Yearbook 2025; the urban share and literacy are averages of the former provinces weighted by population.")}</p>
      <p>${t("Since 2025 NSO publishes some indicators only for the 34 provinces: {list}. They appear in a province's <b>Latest (2025–2026)</b> block and as lenses that give every hex of a province its value; the 2026 figures are estimates from NSO's monthly socio-economic reports.", { list: only34() })}</p>
      <p>${t("Cities (the 63 former provinces) keep their last published HDI and FDI, for 2024, and are compared with Vietnam's 2024 figures (HDI {hdi}); provinces and the nation show 2025 (HDI {hdi25}).", { hdi: esc(fixed(nn.cities_basis?.hdi ?? NaN, 3)), hdi25: esc(fixed(nn.hdi ?? NaN, 3)) })}</p>
      ${data.states ? "" : `<p class="muted">${t("This data build has no states.json, so province panels show names and cities only.")}</p>`}`,
    Terrain: () => {
      const tb = data.w?.tables || resolveTables(data.world.tables);
      const hasCover = Array.isArray(data.world.cover);
      const row = (x) => `<tr><td class="nm">${x.color ? `<span class="swatch" style="background:${esc(x.color)}"></span>` : ""}${
        COVER_ICON[x.key] ? icon(COVER_ICON[x.key], "", { size: 15 }) + " " : ""}<b>${esc(t(x.name))}</b></td><td>${esc(t(x.rule || ""))}</td></tr>`;
      return `
      ${h2("terrain", "🗺️", t("Terrain"))}
      <p>${t("Each hex averages the ETOPO1 elevation samples inside it. Relief comes from the mean elevation and roughness (standard deviation) of those samples; shading comes from elevation differences with neighbouring hexes, lit from the north-west.")}</p>
      <h4>${icon("l-forest", "🌲", { size: 16 })} ${t("Land cover")}</h4>
      ${hasCover
        ? `<p>${t("The base colour of each hex is its dominant land-cover group: the largest group among the land samples inside it. Small symbols show the mix: trees scale with the forest share, and fields, reeds, shrubs and grass tufts mark farmland, wetland, scrub and grassland.")}</p>
           <table>${tb.cover.filter((x) => x.id > 0).map(row).join("")}</table>`
        : `<p class="muted">${t("This data build has no land-cover layer yet; land is coloured by elevation.")}</p>`}
      <h4>${t("Relief")}</h4>
      <table>${tb.relief.map(row).join("")}</table>
      <h4>${icon("r-hydro", "💧", { size: 16 })} ${t("Water")}</h4>
      <table>${tb.water.filter((x) => x.id > 0).map(row).join("")}</table>
      <h4>${t("Beyond the borders")}</h4>
      <p class="muted">${t("Neighbouring land (China, Laos, Cambodia, Thailand and beyond) is drawn under a light fog: it is shown for context and not mapped in detail.")}</p>`;
    },
    Lenses: () => !data.lenses.lenses.length ? `${h2("layers", "▤", t("Lenses"))}<p class="muted">${t("Loading…")}</p>` : `
      ${h2("layers", "▤", t("Lenses"))}
      <p>${t("Lenses recolour the map by one measure ({vintage}). Population, land cover, climate, forest loss, low-lying land, typhoons and mapped schools are measured hex by hex from gridded or point data. The other lenses give every hex of a province the province's figure, on the 34 provinces of 2025: NSO's figure where it publishes one for them; else the 63 former provinces' figures combined by a published rule (sums, or ratios weighted by population, workers or area), marked as aggregated; a figure that cannot be combined correctly stays on the 63 former provinces and says so. Each lens says the year of its data; a theme whose data is more than 5 years old is not offered.", { vintage: esc(t(data.lenses.vintage || "")) })}</p>
      <p>${t("The legend shows how many hexes fall at each value. Hover or drag on it to show only that range on the map.")}</p>
      ${(data.lenses.groups || [{ id: null, name: "" }]).map((g) => {
        const ls = data.lenses.lenses.filter((l) => !g.id || l.group === g.id);
        if (!ls.length) return "";
        return `${g.name ? `<h3 class="grp">${icon(`g-${g.id}`, "", { size: 16 })} ${esc(t(g.name))}</h3>` : ""}${ls.map((l) => `
          <div class="lens-entry"><div class="le-ic">${glyph(l, 26)}</div><div>
          <h4>${esc(t(l.name))}</h4><p>${esc(t(l.description))}<br>
          <i class="le-ramp" style="background:linear-gradient(90deg, ${(l.ramp || []).map(esc).join(",")})"></i>
          <span class="muted">${t("Scale: {scale}, {lo}–{hi} {unit}", { scale: esc(t(l.scale)), lo: esc(formatLensValue({ ...l, unit: null }, l.domain[0])), hi: esc(formatLensValue({ ...l, unit: null }, l.domain[1])), unit: esc(t(l.unit)) })}${
            l.higher_is === "good" ? " · " + t("higher is better") : l.higher_is === "bad" ? " · " + t("higher is worse") : ""}${l.source ? " · " + esc(t(srcName(l.source))) : ""}</span></p></div></div>`).join("")}`;
      }).join("")}`,
    Resources: () => {
      const r = data.resources;
      if (!r?.types?.length) return `${h2("resources", "⛏️", t("Power plants"))}<p class="muted">${t("This data build has no power plants layer.")}</p>`;
      const count = new Map();
      for (const it of r.items || []) count.set(it.type, (count.get(it.type) || 0) + 1);
      const cats = [...new Set(r.types.map((ty) => ty.category || "other"))];
      return `
      ${h2("resources", "⛏️", t("Power plants"))}
      <p>${t("This layer marks the country's biggest power plants on the tiles where they are. Only large plants are shown: each type's threshold is in its description. When zoomed out, a hex shows its largest plant; zoom in to see more. Press <b>R</b> to show or hide them.")}</p>
      ${cats.map((c) => `<h4>${esc(t(CATEGORY[c] || c))}</h4><table class="res-table">
        <tr><th></th><th>${t("Type")}</th><th>${t("What counts")}</th><th>${t("Sites")}</th></tr>
        ${r.types.filter((ty) => (ty.category || "other") === c).map((ty) => `<tr>
          <td class="ic"><span class="res-ic" style="background:${esc(ty.color || "#24384f")};color:${inkOn(ty.color)}">${glyph(ty, 20)}</span></td>
          <td class="nm"><b>${esc(t(ty.name))}</b>${ty.unit ? `<br><span class="muted">${t("value in {unit}", { unit: esc(t(ty.unit)) })}</span>` : ""}</td>
          <td>${esc(t(ty.description || ""))}<br><span class="muted">${t("Source: {source}", { source: esc(t(srcName(ty.source))) })}</span></td>
          <td class="num">${count.get(ty.id) || 0}</td></tr>`).join("")}</table>`).join("")}`;
    },
    Sources: () => `
      ${h2("pedia", "📖", t("Sources"))}
      ${data.sources.map((s) => `
        <h4>${esc(t(s.title))}</h4>
        <p>${esc(t(s.description))}<br>
        <span class="muted">${esc(t(s.publisher))} · ${esc(t(s.license))}${s.vintage && !s.title.includes(s.vintage) ? " · " + esc(t(s.vintage)) : ""} ·
        <a href="${/^https?:\/\//i.test(s.homepage || "") ? esc(s.homepage) : "#"}" target="_blank" rel="noopener">${t("homepage")}</a></span></p>
        <table>${(s.files || []).map((f) => `<tr><td><code>${esc(f.url)}</code></td><td class="muted" style="white-space:nowrap">${esc((f.retrieved || "").slice(0, 10))}${f.bytes ? `<br>${fixed(f.bytes / 1e6, 1)} MB` : ""}</td></tr>`).join("")}</table>`).join("")}`,
  };

  const keys = Object.keys(pages);
  // the page asked for: its key ("Yields") or slug ("yields"), else the first page
  const page = (k) => keys.find((x) => x === k || slug(x) === slug(k || "")) || keys[0];
  return {
    keys,
    page,
    slug: (k) => slug(page(k)),
    label: (k) => t(PAGE_LABEL[page(k)] || page(k)),
    html: (k) => pages[page(k)](),
  };
}
const slug = (k) => String(k).toLowerCase().split(" ")[0]; // "About this map" → "about"
