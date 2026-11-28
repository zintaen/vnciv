// The first frame's data, asked for as soon as this tiny module arrives (index.html loads it async, beside main.js's
// module tree), not after that tree has run. Not <link rel="preload" as="fetch">: WebKit never hands a preload to
// fetch(), so Safari downloaded each of these files twice. main.js takes each response once (bootFetch) and fetches
// anything missing or failed itself. main.js imports this module too: whichever loads it first, it runs once, before
// main.js's body.
export const BOOT = ["data/world.bin", "data/cities.json", "data/nation.json", "data/states.json", "data/resources.json", "data/lenses_index.json"];
globalThis.__vnBoot ||= Object.fromEntries(BOOT.map((u) => [u, fetch(u).catch(() => null)]));
