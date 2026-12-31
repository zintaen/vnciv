// The fault report's page side without a page: what goes along by itself, and GitHub's own form as the way out. The window,
// the picture and the brush: tools/regress/checks/307_report.py. Run: node web/js/app/report.test.mjs
import assert from "node:assert/strict";
globalThis.location = { hash: "#lens=income&at=3119,7510,5.05", search: "", hostname: "atlasvn.online", pathname: "/" };
Object.assign(globalThis, { innerWidth: 1440, innerHeight: 900, devicePixelRatio: 2 });
const { facts, device, SITE } = await import("./report.js"), { formUrl } = await import("./reportpanel.js"), { placeOf } = await import("../../../worker/report.js");

const UA = { Chrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", Edge: "Mozilla/5.0 (Windows NT 10.0) Chrome/143.0 Safari/537.36 Edg/143.0", Safari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19.0 Safari/605.1.15", Firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0" };
assert.deepEqual(Object.entries(UA).map(([k, ua]) => [k, device(ua, 0)]).filter(([k, d]) => d.browser !== k), []);
assert.deepEqual([device(UA.Chrome, 0).system, device(UA.Safari, 0).system, device(UA.Safari, 5).system, device(UA.Firefox, 0).system], ["Windows", "macOS", "iPadOS", "Linux"]);

let f = facts({ mode: "2d", at: [3119, 7510] });
assert.equal(f.place, `${SITE}${location.hash}`); assert.equal(placeOf(f.place), f.place, "the Worker takes the page's own link");
assert.match(f.pos, /^\d+\.\d{5}, 10\d\.\d{5}$/);
location.hash = "#pc=words-of-a-friend&at=1,2,3";
assert.equal(facts({ mode: "2d", at: [3119, 7510] }).place, `${SITE}#at=3119.000,7510.000,5`, "a postcard's words stay here");
f = facts({ mode: "play", at: [2101.1234, 3010.5], hour: 17.67, weather: "31°C" });
assert.equal(f.place, `${SITE}#at=2101.123,3010.500,14`); assert.equal(placeOf(f.place), f.place); assert.match(f.time, / 17:40$/); assert.equal(f.weather, "31°C");

for (const m of ["Lỗi ngắn gọn", "Đường bị đứt giữa chừng. ".repeat(80)]) {
  const u = new URL(formUrl(m, f)); assert.ok(u.href.length < 7500, String(u.href.length)); assert.ok(u.href.startsWith("https://github.com/zintaen/vnciv/issues/new?"));
  assert.ok(m.startsWith(u.searchParams.get("body").split("\n\n```")[0]) && u.searchParams.get("body").includes("version: "));
}
console.log("report page ok");
