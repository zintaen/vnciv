// The end-to-end encrypted cloud save (cloud.js) in node: seal / unseal round trip, a wrong PIN or share opens nothing,
// and the sync engine between two devices against a fake server with worker/save.js's revision rule.
// Run: node web/js/ext/game/cloud.test.mjs
import assert from "node:assert/strict";
import * as C from "./cloud.js";
import * as GS from "../../core/gamestate.js";
import * as N from "./net.js";

const share = "5e".repeat(32), salt = C.newSalt();
assert.match(salt, /^[0-9a-f]{32}$/); assert.notEqual(salt, C.newSalt());
const state = { ...GS.empty(), at: 5, char: { name: "Lan", home: "HN", former: "Huế", look: "021050" }, stamps: { "city:hn": 1 } };

// --- crypto: round trip; a wrong PIN, share or salt, or a changed byte, opens nothing ---------------------------------
{
  const key = await C.deriveKey("246813", share, salt);
  assert.equal(key.extractable, false);
  const data = await C.seal(key, state);
  assert.match(data, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.ok(!Buffer.from(data, "base64").toString("latin1").includes("Lan"), "no plaintext in the ciphertext");
  assert.notEqual(data, await C.seal(key, state), "a fresh IV per write");
  assert.deepEqual(await C.unseal(key, data), state);
  assert.equal(await C.unseal(await C.deriveKey("246814", share, salt), data), null, "wrong PIN");
  assert.equal(await C.unseal(await C.deriveKey("246813", "00".repeat(32), salt), data), null, "wrong share (the database alone)");
  assert.equal(await C.unseal(await C.deriveKey("246813", share, C.newSalt()), data), null, "wrong salt");
  const u = Buffer.from(data, "base64"); u[20] ^= 1;
  assert.equal(await C.unseal(key, u.toString("base64")), null, "tampered");
  assert.equal(await C.unseal(key, "%%%"), null);
  assert.ok(C.ITER >= 600000);
}

// --- the sync engine ----------------------------------------------------------------------------------------------------
const server = { row: null, calls: 0 };
const call = async (method, body) => { // worker/save.js's rule: a write lands only over the revision stored
  server.calls++;
  if (method === "GET") return { ok: true, status: 200, body: { ok: true, save: server.row && { ...server.row }, share } };
  if (method === "DELETE") { server.row = null; return { ok: true, status: 200, body: { ok: true } }; }
  if ((server.row?.rev ?? 0) !== body.base) return { ok: false, status: 409, body: { ok: false, rev: server.row?.rev ?? 0 } };
  server.row = { data: body.data, salt: body.salt, v: body.v, rev: body.base + 1, at: 0 };
  return { ok: true, status: 200, body: { ok: true, rev: body.base + 1 } };
};
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const keepMem = () => { let v = null; return { get: async () => v, put: async (x) => { v = x; }, drop: async () => { v = null; } }; };
const device = (seed) => { const storage = mem(), gs = GS.store(storage); if (seed) gs.replace(seed); const keep = keepMem(); return { storage, gs, keep, c: C.createCloud({ gs, call, keep, storage }) }; };

const A = device(state), B = device({ ...GS.empty(), at: 9, stamps: { "city:dn": 2 } });
assert.equal(await A.c.push(), "off", "no key yet");
assert.equal(await A.c.unlock("246813"), "pushed"); assert.equal(server.row.rev, 1);
assert.equal(await A.c.sync(), "same"); assert.equal(await A.c.push(), "same");
// B signs in: the cloud copy comes in; B's own copy is the backup
assert.equal(await B.c.unlock("246813"), "pulled");
assert.deepEqual(B.gs.get().stamps, { "city:hn": 1 });
assert.deepEqual(B.c.backup().state.stamps, { "city:dn": 2 });
// B plays on and writes; A had changed too: A's write conflicts, so A takes B's copy and keeps its own as the backup
B.gs.dispatch({ t: "quest", id: "q1" }, 100); assert.equal(await B.c.push(), "pushed"); assert.equal(server.row.rev, 2);
A.gs.dispatch({ t: "stamp", k: "ps:x" }, 90);
assert.equal(await A.c.push(), "pulled");
assert.ok(A.gs.get().done.q1 && !A.gs.get().stamps["ps:x"]); assert.ok(A.c.backup().state.stamps["ps:x"], "A's copy kept locally");
// A puts its backup back: it becomes the current copy and writes over the server's
assert.ok(A.c.restore()); assert.ok(A.gs.get().stamps["ps:x"]);
assert.equal(await A.c.push(), "pushed"); assert.equal(server.row.rev, 3);
assert.equal(await B.c.sync(), "pulled"); assert.ok(B.gs.get().stamps["ps:x"]);
// the key survives a reload (kept on the device), and goes with sign-out
const B2 = { c: C.createCloud({ gs: B.gs, call, keep: B.keep, storage: B.storage }) };
assert.equal(await B2.c.sync(), "same");
await B2.c.forget(); assert.equal(await C.createCloud({ gs: B.gs, call, keep: B.keep, storage: B.storage }).sync(), "off");
// a wrong PIN can only come from outside a sign-in; its key opens nothing, so the sync never takes the copy
const W = device(state), wk = await C.deriveKey("111111", share, server.row.salt);
await W.keep.put({ key: wk, salt: server.row.salt, rev: -1, at: -1 });
assert.equal(await C.createCloud({ gs: W.gs, call, keep: W.keep, storage: W.storage }).sync(), "locked");
assert.equal(server.row.rev, 3, "not overwritten");
// a copy written by a newer page is left alone
server.row.v = GS.V + 1; assert.equal(await A.c.sync(), "newer"); server.row.v = GS.V;
// a server copy made with another salt (re-created by another device) needs a sign-in
server.row.salt = C.newSalt(); assert.equal(await A.c.sync(), "locked"); server.row.salt = A.keep && (await A.keep.get()).salt;
// delete: the server copy goes and this device stops syncing
assert.equal(await A.c.remove(), "removed"); assert.equal(server.row, null); assert.equal(await A.c.push(), "off");
// no server: errors, never throws
assert.equal(await C.createCloud({ gs: A.gs, call: async () => ({ ok: false, status: 0, body: null }), keep: keepMem() }).unlock("246813"), "error");
// --- the sign-in's key (net.js): the raw PIN never leaves the device; per account (the email); not the save key -------
{
  const k = await N.pinKey(" Lan@Example.com ", "246813", 1000);
  assert.match(k, /^[0-9a-f]{64}$/); assert.ok(!k.includes("246813"));
  assert.equal(k, await N.pinKey("lan@example.com", "246813", 1000), "the same account (email as the Worker cleans it)");
  assert.notEqual(k, await N.pinKey("an@example.com", "246813", 1000), "another account: another salt");
  assert.notEqual(k, await N.pinKey("lan@example.com", "246814", 1000));
  assert.ok(N.PIN_ITER >= 600000);
  for (const w of ["000000", "123456", "987654", "456789"]) assert.ok(N.weakPin(w), w);
  for (const s of ["135790", "202611", "120934"]) assert.ok(!N.weakPin(s), s);
}
// one device: two pushes at once do not conflict with each other; a lost answer (a reload) is not "another device"
{
  const D = device(); assert.equal(await D.c.unlock("246813"), "pushed");
  D.gs.dispatch({ t: "stamp", k: "ps:a" }, 200); const p1 = D.c.push(); D.gs.dispatch({ t: "stamp", k: "ps:b" }, 201);
  assert.deepEqual([await p1, await D.c.push()], ["pushed", "same"], "the queued push wrote both"); assert.equal(D.c.backup(), null);
  const k = await D.keep.get(); await D.keep.put({ ...k, rev: k.rev - 1 }); // the PUT landed, its answer did not
  assert.equal(await C.createCloud({ gs: D.gs, call, keep: D.keep, storage: D.storage }).sync(), "same"); assert.equal(D.c.backup(), null);
  const k2 = await D.keep.get(); await D.keep.put({ ...k2, rev: k2.rev - 1 }); D.gs.dispatch({ t: "stamp", k: "ps:c" }, 300); // and a change after it
  assert.equal(await C.createCloud({ gs: D.gs, call, keep: D.keep, storage: D.storage }).sync(), "pushed"); assert.equal(D.c.backup(), null);
}
console.log("cloud tests ok");
