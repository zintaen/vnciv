import test from "node:test";
import assert from "node:assert/strict";
import { createSound } from "./sound.js";
import { readTelemetry, vehicleCue } from "./features/sound.js";

function makeMockEnv() {
  const created = {
    contexts: [],
    panners: [],
    gains: [],
    filters: [],
    oscs: [],
    buffers: [],
    sources: [],
    compressors: [],
  };

  function makeParam(initial = 0) {
    const p = {
      value: initial,
      lastTarget: null,
      setTargetAtTime(v) {
        if (!Number.isFinite(v)) throw new TypeError(`Non-finite AudioParam target: ${v}`);
        p.value = v; p.lastTarget = v;
      },
      setValueAtTime(v) {
        if (!Number.isFinite(v)) throw new TypeError(`Non-finite AudioParam value: ${v}`);
        p.value = v;
      },
      linearRampToValueAtTime(v) { p.value = v; },
      exponentialRampToValueAtTime(v) { p.value = v; },
    };
    return p;
  }

  class MockNode {
    constructor() { this.connected = []; this.disconnected = false; }
    connect(dst) { this.connected.push(dst); return dst; }
    disconnect() { this.disconnected = true; }
  }

  class MockAudioContext {
    constructor() {
      this.sampleRate = 48000;
      this.currentTime = 1.0;
      this.state = "running";
      this.destination = { kind: "destination" };
      this.suspended = 0;
      this.resumed = 0;
      this.closed = false;
      this.listener = {
        positionX: makeParam(0), positionY: makeParam(0), positionZ: makeParam(0),
        forwardX: makeParam(0), forwardY: makeParam(0), forwardZ: makeParam(-1),
        upX: makeParam(0), upY: makeParam(1), upZ: makeParam(0),
      };
      created.contexts.push(this);
    }
    createBuffer(ch, len, sr) {
      const data = new Float32Array(len);
      const b = { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => data };
      created.buffers.push(b);
      return b;
    }
    createBufferSource() {
      const s = new MockNode();
      s.buffer = null; s.loop = false; s.loopStart = 0; s.started = false; s.stopped = false;
      s.start = () => { s.started = true; };
      s.stop = () => { s.stopped = true; };
      created.sources.push(s);
      return s;
    }
    createOscillator() {
      const o = new MockNode();
      o.type = "sine"; o.frequency = makeParam(440); o.started = false; o.stopped = false;
      o.start = () => { o.started = true; };
      o.stop = () => { o.stopped = true; };
      created.oscs.push(o);
      return o;
    }
    createGain() {
      const g = new MockNode();
      g.gain = makeParam(1);
      created.gains.push(g);
      return g;
    }
    createBiquadFilter() {
      const f = new MockNode();
      f.type = "lowpass"; f.frequency = makeParam(1000); f.Q = makeParam(0.7);
      created.filters.push(f);
      return f;
    }
    createDynamicsCompressor() {
      const c = new MockNode();
      c.threshold = makeParam(-24); c.knee = makeParam(30); c.ratio = makeParam(12);
      c.attack = makeParam(0.003); c.release = makeParam(0.25);
      created.compressors.push(c);
      return c;
    }
    createPanner() {
      const p = new MockNode();
      p.panningModel = "equalpower"; p.distanceModel = "inverse";
      p.refDistance = 1; p.maxDistance = 10000; p.rolloffFactor = 1;
      p.positionX = makeParam(0); p.positionY = makeParam(0); p.positionZ = makeParam(0);
      created.panners.push(p);
      return p;
    }
    suspend() { this.state = "suspended"; this.suspended++; return Promise.resolve(); }
    resume() { this.state = "running"; this.resumed++; return Promise.resolve(); }
    close() { this.state = "closed"; this.closed = true; return Promise.resolve(); }
  }

  const makeTarget = () => {
    const map = new Map();
    return {
      listeners: map,
      addEventListener(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); },
      removeEventListener(type, fn) { map.get(type)?.delete(fn); },
      emit(type) { for (const fn of [...(map.get(type) || [])]) fn({ type }); },
    };
  };

  const win = makeTarget();
  const doc = Object.assign(makeTarget(), { hidden: false, hasFocus: () => true });
  const kv = new Map();
  const storage = {
    get: (k, d) => (kv.has(k) ? kv.get(k) : d),
    set: (k, v) => kv.set(k, v),
  };

  return { created, MockAudioContext, win, doc, storage, kv };
}

test("zero-asset sound starts lazily on gesture, updates listener + 6 pooled panners + Doppler, cues, suspends & disposes", () => {
  const env = makeMockEnv();
  const C = {
    markets: [{ name: "Chợ", x: 10, y: 0 }],
    landmarks: [{ name: "Chùa", x: 0, y: 20 }],
    roads: [[0, -100, 0, 100, 0]],
    rivers: [[0, 0, 50, 100, 50]],
    rail: [],
    base: "land",
  };
  let st = {
    C, x: 5, y: 10, yaw: Math.PI / 2, pitch: 0.1, hour: 10,
    rain: 0.8, wind: 0.3, thunder: false, vehicle: "walk", speed: 1.3, shelter: 0,
    nearVehicles: [
      { id: "a1", dx: 12, dz: -4, dist: Math.hypot(12, 4), cls: "bike", speed: 9, radialV: -8 },
      { id: "a2", dx: -18, dz: 6, dist: Math.hypot(18, 6), cls: "car", speed: 11, radialV: 7 },
    ],
    nearTrains: [],
  };

  // Ensure fetch is never called
  const origFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => { fetched++; throw new Error("unexpected fetch"); };

  try {
    let changes = 0;
    const snd = createSound({
      state: () => st,
      onChange: () => changes++,
      win: env.win,
      doc: env.doc,
      AudioContext: env.MockAudioContext,
      storage: env.storage,
    });
    try {
      assert.equal(snd.on, true, "enabled by default");
      assert.equal(snd.playing, false, "not playing before first user gesture");
      assert.equal(env.created.contexts.length, 0, "AudioContext is lazy until gesture");

      // First user gesture builds AudioContext, noise buffers, compressor, beds & 6 pooled panners
      env.win.emit("pointerdown");
      assert.equal(fetched, 0, "zero network fetches");
      assert.equal(env.created.contexts.length, 1);
      assert.equal(env.created.compressors.length, 1);
      assert.equal(env.created.buffers.length, 2, "white and pink procedural noise buffers");
      assert.equal(env.created.panners.length, 6, "pool of 6 spatial panners");
      assert.equal(snd.playing, true);
      assert.ok(changes >= 1);

      const ac = env.created.contexts[0];
      assert.ok(Math.abs(ac.listener.forwardX.value - Math.cos(0.1)) < 1e-4, "listener oriented along yaw=pi/2");
      assert.equal(env.created.panners[0].panningModel, "HRTF");
      assert.equal(env.created.panners[0].positionX.value, 5 + 12);
      assert.equal(env.created.panners[0].positionZ.value, -10 - 4);

      // Subsequent ticks allocate zero new panners / compressors / buffers (suppress stochastic one-shots during check)
      const pannerCount0 = env.created.panners.length;
      const oscCount0 = env.created.oscs.length;
      const origRand = Math.random;
      Math.random = () => 0.99;
      try {
        st = { ...st, shelter: 0.9, yaw: 0 };
        snd.tick();
        assert.equal(env.created.panners.length, pannerCount0, "zero new PannerNode allocations per tick");
        assert.equal(env.created.oscs.length, oscCount0, "zero new bed/emitter OscillatorNode allocations per tick");
      } finally {
        Math.random = origRand;
      }

      // Contextual cues
      assert.equal(snd.cue("step", { surface: "pave" }), true);
      assert.equal(snd.cue("step", { surface: "park", run: true }), true);
      assert.equal(snd.cue("step", { surface: "water" }), true);
      assert.equal(snd.cue("bike_bell"), true);
      assert.equal(snd.cue("bike_whirr", { speed: 8 }), true);
      assert.equal(snd.cue("boat_swish"), true);
      assert.equal(snd.cue("landmark"), true);
      for (const c of ["whiff", "bonk", "crash", "camera", "pho_clink", "horn_jam", "vendor_cry"]) assert.equal(snd.cue(c), true, `cue '${c}' plays cleanly`);

      // Focus/visibility suspend & resume
      env.win.emit("blur");
      assert.equal(ac.suspended, 1);
      assert.equal(snd.playing, false);
      assert.equal(snd.cue("step", { surface: "pave" }), false, "cues silenced while suspended");

      env.win.emit("focus");
      assert.equal(ac.resumed, 1);
      assert.equal(snd.playing, true);

      env.doc.hidden = true;
      env.doc.emit("visibilitychange");
      assert.equal(ac.suspended, 2);

      env.doc.hidden = false;
      env.doc.emit("visibilitychange");
      assert.equal(ac.resumed, 2);

      // Mute toggle & volume persistence
      snd.setVolume(0.25);
      assert.equal(snd.volume, 0.25);
      assert.equal(env.kv.get("vnciv-game-volume"), "0.25");

      assert.equal(snd.toggle(), false);
      assert.equal(snd.on, false);
      assert.equal(env.kv.get("vnciv-game-sound"), "off");
      assert.equal(snd.toggle(), true);
      assert.equal(snd.on, true);

      // Dispose cleans up context, sources, and listeners
      snd.dispose();
      assert.equal(ac.closed, true);
      assert.equal(snd.playing, false);
      assert.equal(env.win.listeners.get("pointerdown")?.size || 0, 0);
      assert.equal(env.win.listeners.get("blur")?.size || 0, 0);
      assert.equal(env.doc.listeners.get("visibilitychange")?.size || 0, 0);
      assert.ok(env.created.oscs.slice(0, oscCount0).every((o) => o.stopped), "all persistent oscillators stopped");

      // Post-dispose set(true) / toggle() / gesture() must NOT resurrect AudioContext
      snd.set(true);
      assert.equal(snd.toggle(), false);
      env.win.emit("pointerdown");
      assert.equal(env.created.contexts.length, 1, "no new AudioContext after dispose");
    } finally {
      snd.dispose();
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("async suspend/resume/close rejections are swallowed, long thunder noiseBurst loops, and NaN params are guarded", async () => {
  const env = makeMockEnv();
  class RejectingAudioContext extends env.MockAudioContext {
    suspend() { return Promise.reject(new Error("AudioContext is closed.")); }
    resume() { return Promise.reject(new Error("AudioContext is closed.")); }
    close() { this.state = "closed"; this.closed = true; return Promise.reject(new Error("already closed")); }
  }
  let unhandled = 0;
  const onUnhandled = () => unhandled++;
  process.on("unhandledRejection", onUnhandled);
  try {
    let st = {
      C: { roads: [], rivers: [], rail: [], markets: [], landmarks: [] },
      x: NaN, y: NaN, yaw: NaN, pitch: NaN, hour: NaN,
      rain: NaN, wind: NaN, thunder: true, vehicle: "walk", speed: NaN, shelter: NaN,
      nearVehicles: [], nearTrains: [],
    };
    const snd = createSound({
      state: () => st,
      win: env.win,
      doc: env.doc,
      AudioContext: RejectingAudioContext,
      storage: env.storage,
    });
    try {
      env.win.emit("pointerdown");
      snd.setVolume(NaN);
      snd.setGain(NaN);
      snd.tick();

      // Trigger thunder noiseBurst (len > 3s) via high thunder rate until a source with loop=true > 3s buffer is created
      const prevSources = env.created.sources.length;
      const origRand = Math.random;
      Math.random = () => 0.0001;
      try {
        snd.tick();
      } finally {
        Math.random = origRand;
      }
      const bursts = env.created.sources.slice(prevSources);
      assert.ok(bursts.some((s) => s.loop === true), "long thunder burst loops past 3 s buffer boundary");

      snd.suspend();
      snd.resume();
    } finally {
      snd.dispose();
    }
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(unhandled, 0, "zero unhandled promise rejections from suspend/resume/close");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("vehicleCue distinguishes bicycle from motorbikes/cars and train telemetry uses live coords", () => {
  assert.equal(vehicleCue("bicycle"), "bike_whirr");
  for (const k of ["scooter", "underbone", "sedan", "suv", "bus"]) assert.equal(vehicleCue(k), "scooter", k);

  const trains = [
    { id: "off", kind: "train", active: false, live: [0, 0, 0], p: { pts: [1, 1, 5, 5] } },
    { id: "se1", kind: "train", active: true, live: [10, 0, 0], p: { pts: [500, 500, 600, 600] } },
  ];
  assert.equal(readTelemetry({ below: true, world: {}, C: {} }), false, "silent under the map");
  const st = readTelemetry({
    C: { roads: [] }, px: 0, py: 0, yaw: 0, pitch: 0, hour: 12,
    world: { weather: () => ({ rain: 0, cloud: 0 }), trains: () => trains },
  });
  assert.equal(st.nearTrains.length, 1);
  assert.equal(st.nearTrains[0].id, "se1");
  assert.equal(Math.round(st.nearTrains[0].dx), 10);
  assert.equal(Math.round(st.nearTrains[0].dist), 10);
});
