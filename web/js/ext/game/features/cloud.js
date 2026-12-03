// The end-to-end encrypted cloud save (owner decision 2026-12-01; ../cloud.js, a lazy chunk fetched only for a signed-in
// player where the Worker runs: guests never load it). Its one opener is the 🔑 Account dialog: a box on the sign-in
// forms and a section once signed in.
import { register } from "../registry.js";
import { apiHost } from "../net.js";

const load = (S) => (apiHost() ? (S.cloudP ||= import("../cloud.js").then((m) => m.attach(S)).then((c) => (S.cloud = c)).catch((err) => { console.warn("game: cloud.js", err); S.cloudP = null; return null; })) : null);
register("feature", {
  id: "cloud", order: 20,
  unlock: (S, pin) => load(S)?.then((c) => c?.unlock(pin)), // (a sign-in that ticked the box: mode.js awaits it before signedIn)
  player: (S) => { load(S)?.then((c) => c?.sync()); }, // signed in from an earlier visit: the key kept on this device syncs
  signedOut: (S) => { S.cloud?.forget(); },
  entered: (S) => { S.cloud?.push(); },
  hidden: (S) => { S.cloud?.push(); },
  exit: (S) => { S.cloud?.push(); },
  accountHtml: (S) => S.cloud?.html(),
  account: (S, d) => { S.cloud?.wire(d); },
});
