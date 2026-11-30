// Facts the story chapters quote that are not in web/data, each copied from a page fetched on 2026-11-28. Values are
// exactly as published; nothing is interpolated. Wikipedia (CC BY-SA 4.0) sentences are paraphrased in the captions;
// the URL is the article.

// Wikipedia articles fetched through the MediaWiki API for the newer chapters (data/raw/wikipedia_events/<raw>, listed in
// data/stats/history/articles.json). `quote` is verbatim from revision `rev`; tests/test_story2.py checks each quote is
// in the cached extract and each number below is in its quote.
const W = (t) => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_")).replace(/%28/g, "(").replace(/%29/g, ")")}`;
export const ARTICLES = {
  highlands: { raw: "story_highlands.json", rev: 1378528282, url: W("Central Highlands (Vietnam)"), basalt_mha: 2, basalt_share: 60, coffee_kha: 290, coffee_share: 80,
    quotes: [
      "The region is home to nearly 2 million hectares of fertile basalt, making up for 60% of the national basalt soil, which is very suitable for industrial crops such as coffee, cocoa, pepper, mulberry, and tea.",
      "The current coffee area here is over 290 thousand hectares, accounting for 80% of the country's coffee area.",
    ] },
  highlands_provinces: { raw: "story_highlands.json", rev: 1378528282, url: W("Central Highlands (Vietnam)"), abbr: ["DLA", "GLA", "LDO", "QNG"],
    quotes: ["Lâm Đồng (before were Lâm Đồng and Đắk Nông)"] },
  coffee: { raw: "story_coffee.json", rev: 1388220226, url: W("Coffee production in Vietnam"), robusta: 97,
    quotes: ["Vietnam is the second largest producer in the world after Brazil, with Robusta coffee accounting to 97 per cent of Vietnam's total output."] },
};
