// The table of build_level.js by itself, without the language files: for a page that shows a list only (js/catalogue.js).
/** pattern: lines (angle in degrees; gap and width in m on the ground or wall), dots, or none: told apart without colour. */
export const LEVELS = Object.freeze(/** @type {any[]} */ ([
  { id: 0, key: "none", vi: "Chưa có dữ liệu nhà", en: "No house data", short_vi: "Chưa có nhà", short_en: "No houses", color: "#8b8f94", pattern: { kind: "none" } },
  { id: 1, key: "blocks", vi: "Nhà chưa đo: đúng vị trí, chiều cao ước tính, mặt tiền điển hình", en: "Not measured yet: true place, estimated height, typical front", short_vi: "Chưa đo", short_en: "Not measured", color: "#c9a227", pattern: { kind: "lines", angle: 45, gap_m: 0.25, width_m: 0.1 } },
  { id: 2, key: "work", vi: "Đang đo hoặc đang dựng", en: "Being measured or built", short_vi: "Đang dựng", short_en: "In progress", color: "#2b6fd6", pattern: { kind: "lines", angle: 0, gap_m: 0.25, width_m: 0.1 } },
  { id: 3, key: "built", vi: "Đã dựng, đang kiểm tra lại", en: "Built, still being checked", short_vi: "Đang kiểm tra", short_en: "Being checked", color: "#ea5b0c", pattern: { kind: "dots", gap_m: 0.25, width_m: 0.1 } },
  { id: 4, key: "approved", vi: "Đã dựng và kiểm tra xong", en: "Built and checked", short_vi: "Hoàn thành", short_en: "Finished", color: "#2a9d57", pattern: { kind: "none" } },
].map(Object.freeze)));
/** Level 0 too, for whoever plays: house outlines are at hand, but their square is not in the game yet. Its state is 5. */
export const WAIT = Object.freeze({ id: 0, key: "data", vi: "Đã có dữ liệu nhà, chưa dựng", en: "House data at hand, not built yet", short_vi: "Chưa dựng", short_en: "Not built yet", color: "#dccfa4", pattern: { kind: "none" } });
