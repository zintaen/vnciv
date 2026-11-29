// Real photos on place cards: web/data/photos.json (built by pipeline/build/ext_photos.py) holds, per place key
// ("wonders:<id>", "relics:<name>", "regions:<id>", "species:<id>", "sites:<id>", "states:<abbr>", "peaks:<wd or name>",
// "lakes:<name>", "passes:<name>", "scenes:<id>"), a Wikimedia Commons thumbnail at up to three widths, its author and its
// licence (CC0, public domain, CC BY, CC BY-SA only). Images are hot-linked from upload.wikimedia.org, never copied.
// addPhoto(host, key, {name, put}) shows <figure><img srcset loading=lazy> + "Ảnh: author · licence · Commons" in a card,
// after the data has loaded (the file is lazy: it is fetched the first time a card asks); no photo for the key → nothing.
import { t } from "../i18n.js";
import { esc } from "../format.js";

let pending = null;
/** The photos.json items (key → photo), fetched once; {} when offline or the file is missing. */
export function photoItems() {
  pending ||= fetch(new URL("data/photos.json", document.baseURI)).then((r) => (r.ok ? r.json() : null)).then((d) => d?.items || {}).catch(() => ({}));
  return pending;
}

const https = (u) => (/^https:\/\//.test(u || "") ? u : "");
const CSS = `
.ph-fig { margin: 0 0 8px; }
.ph-fig .ph-img { display: block; width: 100%; aspect-ratio: 3 / 2; max-height: 170px; object-fit: cover; border-radius: 4px; background: rgba(127,127,127,.18); }
.ph-fig figcaption { margin-top: 2px; font-size: 10px; line-height: 1.35; color: var(--ink-dim, #8a8a8a); overflow-wrap: anywhere; }
.ph-fig figcaption a { color: inherit; text-decoration: underline; }
@media (max-width: 700px) { .ph-fig .ph-img { max-height: 120px; } }`;

/** The figure element for photo `p` (a photos.json item); alt text is `name` or the file's own title. */
export function photoFigure(p, name) {
  if (!document.getElementById("ph-style")) {
    const s = document.createElement("style");
    s.id = "ph-style";
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  const fig = document.createElement("figure");
  fig.className = "ph-fig";
  const w = Object.keys(p.th).sort((a, b) => a - b);
  const img = document.createElement("img");
  img.className = "ph-img";
  img.src = p.th[w[Math.min(1, w.length - 1)]];
  img.srcset = w.map((k) => `${p.th[k]} ${k}w`).join(", ");
  img.sizes = "(max-width: 700px) 90vw, 330px";
  img.alt = name || p.file.replace(/^File:/, "").replace(/\.\w+$/, "");
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => fig.remove(), { once: true }); // offline or blocked: no broken box
  const cap = document.createElement("figcaption");
  const lic = https(p.lic_url) ? `<a href="${esc(p.lic_url)}" target="_blank" rel="noopener noreferrer">${esc(p.lic)}</a>` : esc(p.lic);
  cap.innerHTML = `${esc(t("Photo"))}: ${esc(p.author)} · ${lic} · <a href="${esc(https(p.page))}" target="_blank" rel="noopener noreferrer">Wikimedia Commons</a>`;
  fig.append(img, cap);
  return fig;
}

/** Add the photo for `key` to `host` (default: first child; `put(fig)` places it elsewhere). Returns the figure or null. */
export async function addPhoto(host, key, { name, put } = {}) {
  if (!host || !key) return null;
  const p = (await photoItems())[key];
  if (!p || !host.isConnected || host.querySelector(`.ph-fig[data-key="${CSS_ESC(key)}"]`)) return null;
  const fig = photoFigure(p, name);
  fig.dataset.key = key;
  if (put) put(fig); else host.prepend(fig);
  return fig;
}
const CSS_ESC = (s) => s.replace(/["\\]/g, "\\$&");
