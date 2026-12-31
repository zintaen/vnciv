// Role-play zero-asset multi-layered spatial sound engine (Web Audio API):
// - Zero network / binary audio file fetches: 100% procedural white & pink noise buffers, filtered oscillators, and formants.
// - Safety limiter (DynamicsCompressorNode) -> master GainNode -> destination.
// - 3D spatialization: AudioListener oriented to camera/player yaw & pitch + reusable pool of 6 HRTF PannerNode channels
//   with Doppler pitch shift (zero per-frame AudioNode allocations).
// - Contextual cues (cue(kind, opts)): surface-typed footsteps (pave/grass/park/soil/water), bike bell/whirr, scooter,
//   boat swish, and soft landmark/UI chimes.
// - Focus/visibility/blur lifecycle: ramps master gain to 0 and suspends AudioContext when unfocused or hidden; full dispose().
import { features, plan, MAX_EMITTERS } from "./sound-plan.js";

const KEY = "vnciv-game-sound"; // "on" (default) | "off"
const VOL = "vnciv-game-volume";
const MAX = 0.5; // master ceiling at volume 1
const TICK = 125; // 8 Hz planner cadence (<= 10 Hz)
const FADE = 0.35;

const clamp = (v, lo = 0, hi = 1) => {
  const n = Number.isFinite(v) ? v : lo;
  return Math.max(lo, Math.min(hi, n));
};

function makeStorage(custom) {
  if (custom) return custom;
  return {
    get(k, d) { try { return globalThis.localStorage?.getItem(k) ?? d; } catch { return d; } },
    set(k, v) { try { globalThis.localStorage?.setItem(k, v); } catch { /* private mode */ } },
  };
}

function setParam(param, value, now, tc = 0.08) {
  if (!param || !Number.isFinite(value) || !Number.isFinite(now)) return;
  if (typeof param.setTargetAtTime === "function") param.setTargetAtTime(value, now, tc);
  else if ("value" in param) param.value = value;
}

export function createSound({
  state,
  onChange = () => {},
  win = globalThis.window ?? globalThis,
  doc = globalThis.document ?? null,
  AudioContext: AudioContextOverride = null,
  storage = null,
} = {}) {
  const store = makeStorage(storage);
  let on = store.get(KEY, "on") !== "off";
  const rawVol = +store.get(VOL, "0.6");
  let vol = clamp(Number.isFinite(rawVol) ? rawVol : 0.6);
  let ac = null, master = null, limiter = null, beds = null, rainFilter = null, panners = null;
  let whiteBuf = null, pinkBuf = null;
  let gainK = 1, timer = 0, suspendTimer = 0, armed = false, manualSuspend = false, disposed = false;
  let fcache = null, fkey = null, weather = {};
  let winFocused = typeof doc?.hasFocus === "function" ? doc.hasFocus() : true;
  const sources = new Set();
  const scratchEmitters = [];
  const rnd = () => Math.random();

  // Ready while the game loads, so that the first key press costs no picture: 3 s of noise, and the browser's sound service, which it
  // starts at the first context (0.2 to 0.8 s in which the page stands still) or, without anybody waiting, when asked for the devices.
  const RATE = 48000, wd = new Float32Array(RATE * 3), pd = new Float32Array(RATE * 3);
  // Paul Kellet's refined pink-noise filter
  for (let i = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0; i < wd.length; i++) {
    const white = Math.random() * 2 - 1;
    wd[i] = white;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    pd[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
    b6 = white * 0.115926;
  }
  if (on) try { win?.navigator?.mediaDevices?.enumerateDevices?.().catch(() => {}); } catch { /* not allowed here: the first key starts it */ }

  function makeNoiseBuffers() {
    const put = (d) => { const b = ac.createBuffer(1, d.length, RATE); b.getChannelData(0).set(d); return b; };
    whiteBuf = put(wd); pinkBuf = put(pd);
  }

  function track(node, persistent = true) {
    sources.add(node);
    if (!persistent) {
      const cleanup = () => {
        sources.delete(node);
        try { node.disconnect?.(); } catch { /* ignore */ }
      };
      if ("onended" in node) node.onended = cleanup;
    }
    return node;
  }

  function noise(pink = true, loop = true) {
    const s = ac.createBufferSource();
    s.buffer = pink ? pinkBuf : whiteBuf;
    s.loop = loop;
    if (loop) s.loopStart = rnd() * 2;
    s.start();
    return track(s, loop);
  }

  function osc(type, f, persistent = true) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.start();
    return track(o, persistent);
  }

  function filt(type, f, q = 0.7) {
    const b = ac.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  function lfo(hz, depth, target) {
    const o = osc("sine", hz, true);
    const g = ac.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    return o;
  }

  function am(hz, depth, base) {
    const g = ac.createGain();
    g.gain.value = base;
    lfo(hz, depth, g.gain);
    return g;
  }

  function bed(src, ...chain) {
    const g = ac.createGain();
    g.gain.value = 0;
    let cur = src;
    for (const c of chain) cur = cur.connect(c);
    cur.connect(g).connect(limiter);
    return g;
  }

  function build() {
    const AC = AudioContextOverride || win?.AudioContext || win?.webkitAudioContext;
    if (!AC) return false;
    ac = new AC();
    makeNoiseBuffers();

    master = ac.createGain();
    master.gain.value = 0;
    master.connect(ac.destination);

    if (typeof ac.createDynamicsCompressor === "function") {
      limiter = ac.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 12;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.005;
      limiter.release.value = 0.15;
      limiter.connect(master);
    } else {
      limiter = master;
    }

    rainFilter = filt("lowpass", 6500);
    const windBp = filt("bandpass", 520, 1.2);
    lfo(0.09, 140, windBp.frequency);
    const sirenOsc = osc("sawtooth", 820);
    lfo(1.35, 220, sirenOsc.frequency);
    const sirenTrim = ac.createGain();
    sirenTrim.gain.value = 0.22;

    beds = {
      traffic: bed(noise(true), filt("lowpass", 280), am(0.25, 0.22, 0.78)),
      market: bed(noise(true), filt("bandpass", 1050, 0.65), am(0.7, 0.22, 0.55), am(2.1, 0.18, 0.62)),
      motor: bed(osc("sawtooth", 46), filt("lowpass", 240), am(13, 0.35, 0.6)),
      rain: bed(noise(true), filt("highpass", 700), rainFilter),
      tin_rain: bed(noise(false), filt("bandpass", 2250, 1.9), am(14, 0.34, 0.66)),
      wind: bed(noise(true), windBp, am(0.06, 0.28, 0.7)),
      waves: bed(noise(true), filt("lowpass", 460), am(0.11, 0.4, 0.6)),
      river: bed(noise(true), filt("bandpass", 1500, 0.8), am(5.5, 0.2, 0.7)),
      insects: bed(noise(false), filt("bandpass", 5200, 9), am(38, 0.5, 0.5)),
      boat: bed(osc("sawtooth", 38), filt("lowpass", 170), am(8, 0.4, 0.6)),
      rail: bed(noise(true), filt("lowpass", 320), am(4.5, 0.48, 0.52)),
      siren: bed(sirenOsc, filt("bandpass", 1050, 1.4), sirenTrim),
    };

    // Reusable pool of 6 spatial PannerNode channels (zero per-frame AudioNode allocations)
    panners = [];
    for (let i = 0; i < MAX_EMITTERS; i++) {
      const p = typeof ac.createPanner === "function" ? ac.createPanner() : null;
      if (p) {
        try { p.panningModel = "HRTF"; } catch { p.panningModel = "equalpower"; }
        p.distanceModel = "inverse";
        p.refDistance = 4;
        p.maxDistance = 85;
        p.rolloffFactor = 1.4;
      }
      const o = osc("sawtooth", 70, true);
      const f = filt("lowpass", 420, 0.8);
      const g = ac.createGain();
      g.gain.value = 0;
      o.connect(f).connect(g);
      if (p) { g.connect(p); p.connect(limiter); }
      else g.connect(limiter);
      panners.push({ panner: p, osc: o, filter: f, gain: g });
    }
    return true;
  }

  // --- Spatial listener & emitter updates ---------------------------------------------------------------------------
  function updateListener(s, now) {
    const L = ac?.listener;
    if (!L) return;
    const lx = Number.isFinite(s.x) ? s.x : 0;
    const ly = 1.6;
    const lz = Number.isFinite(s.y) ? -s.y : 0;
    const yaw = Number.isFinite(s.yaw) ? s.yaw : 0;
    const pitch = Number.isFinite(s.pitch) ? clamp(s.pitch, -1.3, 1.3) : 0;
    const fx = Math.sin(yaw) * Math.cos(pitch);
    const fy = -Math.sin(pitch);
    const fz = -Math.cos(yaw) * Math.cos(pitch);

    if (L.positionX) {
      setParam(L.positionX, lx, now, 0.05);
      setParam(L.positionY, ly, now, 0.05);
      setParam(L.positionZ, lz, now, 0.05);
    } else if (typeof L.setPosition === "function") {
      L.setPosition(lx, ly, lz);
    }

    if (L.forwardX) {
      setParam(L.forwardX, fx, now, 0.05);
      setParam(L.forwardY, fy, now, 0.05);
      setParam(L.forwardZ, fz, now, 0.05);
      setParam(L.upX, 0, now, 0.05);
      setParam(L.upY, 1, now, 0.05);
      setParam(L.upZ, 0, now, 0.05);
    } else if (typeof L.setOrientation === "function") {
      L.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  function updateEmitters(emitters, s, now) {
    if (!panners) return;
    const lx = Number.isFinite(s.x) ? s.x : 0;
    const lz = Number.isFinite(s.y) ? -s.y : 0;
    for (let i = 0; i < panners.length; i++) {
      const ch = panners[i];
      const e = emitters?.[i];
      if (!e || e.gain <= 0.005) {
        ch.gain.gain.setTargetAtTime(0, now, 0.08);
        continue;
      }
      const baseHz = e.cls === "bike" || e.cls === "motorbike" ? 95 + e.speed * 5
        : e.cls === "big" || e.cls === "bus" || e.cls === "truck" ? 44 + e.speed * 2.5
        : e.cls === "train" ? 52 + e.speed * 2.0
        : 68 + e.speed * 3.5;
      const cutHz = e.cls === "bike" || e.cls === "motorbike" ? 680 : e.cls === "big" ? 320 : 480;
      setParam(ch.osc.frequency, baseHz * (e.pitch || 1), now, 0.06);
      setParam(ch.filter.frequency, cutHz, now, 0.08);
      setParam(ch.gain.gain, e.gain * 0.22, now, 0.08);
      const p = ch.panner;
      if (p) {
        const px = lx + e.dx, py = 1.6, pz = lz + e.dz;
        if (p.positionX) {
          setParam(p.positionX, px, now, 0.06);
          setParam(p.positionY, py, now, 0.06);
          setParam(p.positionZ, pz, now, 0.06);
        } else if (typeof p.setPosition === "function") {
          p.setPosition(px, py, pz);
        }
      }
    }
  }

  // --- One-shots & contextual player cues ---------------------------------------------------------------------------
  function env(g, t0, a, len, peak) {
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  }

  function tone(type, f0, f1, t0, len, peak, a = 0.01, dest = limiter) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(10, f1 || f0), t0 + len);
    env(g, t0, a, len, peak);
    o.connect(g).connect(dest);
    track(o, false);
    o.start(t0);
    o.stop(t0 + len + 0.05);
  }

  const strike = (f, t0, len, peak, parts = [1, 2.76, 5.4, 8.93]) =>
    parts.forEach((m, i) => tone("sine", f * m, f * m, t0, len / (1 + i * 0.7), peak / (1 + i * 1.3), 0.005));

  function noiseBurst(filterType, freq, q, t0, len, peak, pink = true) {
    const s = ac.createBufferSource();
    const buf = pink ? pinkBuf : whiteBuf;
    s.buffer = buf;
    const dur = Math.max(0.02, Number.isFinite(len) ? len : 0.1);
    const loop = dur > 1;
    s.loop = loop;
    const maxOff = Math.max(0, (buf?.duration || 3) - (loop ? 0.5 : dur + 0.1));
    const offset = rnd() * Math.min(2, maxOff);
    const f = filt(filterType, freq, q);
    const g = ac.createGain();
    env(g, t0, Math.min(0.012, dur * 0.2), dur, peak);
    s.connect(f).connect(g).connect(limiter);
    track(s, false);
    if (loop) {
      s.loopStart = 0;
      s.loopEnd = buf?.duration || 3;
      s.start(t0, offset);
    } else {
      s.start(t0, offset, dur + 0.05);
    }
    s.stop(t0 + dur + 0.06);
  }

  function vocalPhrase(notes, formantHz, t0, k) {
    let t = t0;
    for (let i = 0; i < notes.length; i++) {
      const [f0, f1, dur, gap] = notes[i];
      const o = ac.createOscillator(), f = filt("bandpass", formantHz, 3.0), g = ac.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
      env(g, t, Math.min(0.03, dur * 0.2), dur, 0.045 * k);
      o.connect(f).connect(g).connect(limiter);
      track(o, false);
      o.start(t);
      o.stop(t + dur + 0.05);
      t += dur + gap;
    }
  }

  const VENDOR_CONTOURS = {
    // North: Hà Nội "bánh mì nóng / xôi sáng" rising-falling crisp formant
    north: { formant: 1250, notes: [[290, 340, 0.18, 0.04], [360, 260, 0.30, 0.05], [310, 420, 0.24, 0.04], [380, 250, 0.40, 0]] },
    // Central: Huế / Đà Nẵng "bún bò / chè" lilting dip-and-rise warm formant
    central: { formant: 980, notes: [[260, 215, 0.22, 0.05], [220, 330, 0.28, 0.06], [310, 240, 0.34, 0.05], [245, 295, 0.38, 0]] },
    // South: TP.HCM / Mekong "hủ tiếu gõ / bánh giò" bright sing-song contour
    south: { formant: 1420, notes: [[330, 390, 0.20, 0.04], [390, 310, 0.25, 0.04], [285, 360, 0.24, 0.05], [340, 230, 0.42, 0]] },
  };

  const SHOT = {
    horn: (t0, k) => {
      if (rnd() < 0.65) {
        const f = 500 + rnd() * 120;
        tone("square", f, f, t0, 0.095, 0.045 * k, 0.005);
        tone("square", f, f, t0 + 0.145, 0.115, 0.045 * k, 0.005);
      } else {
        const f = 320 + rnd() * 80;
        tone("square", f, f, t0, 0.18 + rnd() * 0.12, 0.05 * k);
        if (rnd() < 0.4) tone("square", f * 1.25, f * 1.25, t0 + 0.24, 0.18, 0.05 * k);
      }
    },
    horn_jam: (t0, k) => {
      const n = 3 + ((rnd() * 3) | 0);
      let off = 0;
      for (let i = 0; i < n; i++) {
        const f = 460 + rnd() * 200;
        tone("square", f, f * 0.99, t0 + off, 0.065 + rnd() * 0.04, 0.036 * k, 0.004);
        off += 0.08 + rnd() * 0.09;
      }
    },
    moto_pass: (t0, k) => {
      const o = ac.createOscillator(), f = filt("lowpass", 520, 1.1), g = ac.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(90, t0);
      o.frequency.linearRampToValueAtTime(175, t0 + 0.28);
      o.frequency.exponentialRampToValueAtTime(108, t0 + 0.65);
      env(g, t0, 0.08, 0.65, 0.032 * k);
      o.connect(f).connect(g).connect(limiter);
      track(o, false);
      o.start(t0);
      o.stop(t0 + 0.68);
    },
    bike_chime: (t0, k) => strike(1560 + rnd() * 140, t0, 0.42, 0.045 * k, [1, 2.02, 3.01]),
    cafe_clink: (t0, k) => {
      const f = 2950 + rnd() * 550;
      strike(f, t0, 0.16, 0.025 * k, [1, 1.48]);
      if (rnd() < 0.45) strike(f * 1.07, t0 + 0.12, 0.13, 0.018 * k, [1, 1.48]);
    },
    pho_clink: (t0, k) => {
      const f = 2350 + rnd() * 650;
      strike(f, t0, 0.20, 0.032 * k, [1, 2.15, 3.45]);
      if (rnd() < 0.7) strike(f * 1.18, t0 + 0.09 + rnd() * 0.08, 0.15, 0.024 * k, [1, 1.9]);
      if (rnd() < 0.4) strike(f * 0.88, t0 + 0.24, 0.18, 0.02 * k, [1, 2.3]);
    },
    vendor_cry: (t0, k, p) => {
      const reg = p?.region && VENDOR_CONTOURS[p.region] ? p.region : "north";
      const spec = VENDOR_CONTOURS[reg];
      vocalPhrase(spec.notes, spec.formant, t0, k);
      if (reg === "south") {
        // Iconic southern "hủ tiếu gõ" bamboo clack
        strike(920, t0 + 0.04, 0.06, 0.028 * k, [1, 2.4]);
        strike(960, t0 + 0.18, 0.06, 0.028 * k, [1, 2.4]);
      }
    },
    siren: (t0, k) => {
      tone("sawtooth", 660, 1140, t0, 0.26, 0.052 * k, 0.015);
      tone("sawtooth", 1140, 660, t0 + 0.26, 0.26, 0.052 * k, 0.015);
    },
    cicada: (t0, k) => noiseBurst("bandpass", 4400, 12, t0, 1.1 + rnd() * 0.7, 0.03 * k, false),
    bell: (t0, k) => strike(180 + rnd() * 30, t0, 4.5, 0.16 * k),
    gong: (t0, k) => strike(95, t0, 6.5, 0.2 * k, [1, 1.5, 2.1, 2.9]),
    church: (t0, k) => { for (let i = 0; i < 3; i++) strike(523, t0 + i * 1.6, 3.2, 0.13 * k, [1, 2, 3, 4.2]); },
    thunder: (t0, k) => noiseBurst("lowpass", 140, 0.7, t0, 3.2 + rnd() * 1.8, 0.65 * k, true),
    birds: (t0, k) => {
      const f = 2200 + rnd() * 1800;
      for (let i = 0; i < 2 + ((rnd() * 3) | 0); i++) tone("sine", f, f * (1.2 + rnd() * 0.3), t0 + i * 0.13, 0.09, 0.03 * k, 0.01);
    },
    frogs: (t0, k) => {
      const f = 480 + rnd() * 250;
      for (let i = 0; i < 4; i++) tone("triangle", f, f * 0.8, t0 + i * 0.12, 0.08, 0.045 * k, 0.01);
    },
    rooster: (t0, k) => {
      const f = 520 + rnd() * 60;
      tone("sawtooth", f, f * 1.7, t0, 0.35, 0.045 * k, 0.04);
      tone("sawtooth", f * 1.5, f * 1.1, t0 + 0.42, 0.25, 0.045 * k, 0.03);
      tone("sawtooth", f * 1.8, f * 1.3, t0 + 0.72, 0.5, 0.045 * k, 0.03);
    },
    train: (t0, k) => {
      noiseBurst("lowpass", 260, 0.7, t0, 6.5, 0.42 * k, true);
      tone("sine", 392, 392, t0 + 2.2, 1.4, 0.045 * k, 0.1);
      tone("sine", 494, 494, t0 + 2.2, 1.4, 0.045 * k, 0.1);
    },
  };

  function cue(kind, opts = {}) {
    if (disposed || !ac || ac.state === "closed" || !audible() || ac.state !== "running") return false;
    const t0 = ac.currentTime;
    if (kind === "step") {
      const surf = opts.surface || "pave";
      const runMul = opts.run ? 1.25 : 1.0;
      if (surf === "water") {
        noiseBurst("bandpass", 1250 + rnd() * 350, 1.1, t0, 0.065, 0.1 * runMul, true);
      } else if (surf === "grass" || surf === "park" || surf === "soil") {
        noiseBurst("bandpass", 520 + rnd() * 140, 0.9, t0, 0.058, 0.06 * runMul, true);
      } else {
        noiseBurst("bandpass", 1050 + rnd() * 250, 1.2, t0, 0.044, 0.07 * runMul, false);
      }
      return true;
    }
    if (kind === "bike_bell") {
      strike(1320, t0, 0.45, 0.085, [1, 2.0, 3.02]);
      return true;
    }
    if (kind === "bike_whirr" || kind === "scooter") {
      const spd = clamp((opts.speed || 5) / 14, 0.2, 1);
      noiseBurst("bandpass", kind === "scooter" ? 280 + spd * 240 : 650 + spd * 400, 1.6, t0, 0.14, 0.045 * spd, true);
      return true;
    }
    if (kind === "boat_swish") {
      noiseBurst("lowpass", 750, 0.8, t0, 0.22, 0.075, true);
      return true;
    }
    if (kind === "landmark" || kind === "chime" || kind === "ui") {
      const notes = kind === "ui" ? [587.33, 783.99] : [523.25, 659.25, 783.99];
      notes.forEach((f, i) => tone("sine", f, f, t0 + i * 0.075, 0.34, 0.055, 0.01));
      return true;
    }
    if (kind === "punch") {
      tone("triangle", 170, 58, t0, 0.11, 0.22, 0.004);
      noiseBurst("bandpass", 900, 1.2, t0, 0.07, 0.14, false);
      return true;
    }
    if (kind === "kick") {
      tone("sine", 130, 42, t0, 0.16, 0.28, 0.004);
      noiseBurst("lowpass", 600, 0.9, t0, 0.1, 0.18, true);
      return true;
    }
    if (kind === "block") {
      noiseBurst("bandpass", 1400, 2.0, t0, 0.06, 0.12, false);
      tone("square", 260, 180, t0, 0.05, 0.06, 0.003);
      return true;
    }
    if (kind === "horn") {
      const [k, v] = opts.hoarse ? [0.72, 0.045] : [1, 0.08]; // (hoarse after a blow: the same tones, lower, weaker and sagging)
      tone("square", 440 * k, 435 * k * k ** 0.2, t0, 0.12, v, 0.01);
      tone("square", 554 * k, 550 * k * k ** 0.2, t0 + 0.16, 0.14, v, 0.01);
      return true;
    }
    if (kind === "screech") {
      noiseBurst("bandpass", 2400, 4.5, t0, 0.28, 0.09, false);
      return true;
    }
    if (kind === "freewheel") {
      strike(1900, t0, 0.03, 0.025, [1, 1.7]);
      return true;
    }
    if (kind === "gear_shift") {
      tone("sawtooth", 140, 210, t0, 0.09, 0.04, 0.01);
      return true;
    }
    if (kind === "paddle") {
      noiseBurst("lowpass", 650, 0.9, t0, 0.2, 0.08, true);
      return true;
    }
    if (kind === "whistle") {
      for (let i = 0; i < 3; i++) {
        const f = 2700 + i * 75;
        tone("sine", f, f + 220, t0 + i * 0.13, 0.10, 0.085, 0.008);
      }
      return true;
    }
    if (kind === "siren") {
      tone("sawtooth", 640, 1120, t0, 0.30, 0.068, 0.02);
      tone("sawtooth", 1120, 640, t0 + 0.30, 0.30, 0.068, 0.02);
      tone("sine", 1480, 1820, t0 + 0.10, 0.12, 0.035, 0.01);
      return true;
    }
    if (kind === "fire") {
      noiseBurst("bandpass", 1100, 1.4, t0, 0.18, 0.08, true);
      return true;
    }
    if (kind === "explode") {
      tone("sine", 110, 26, t0, 0.55, 0.36, 0.005);
      noiseBurst("lowpass", 420, 0.7, t0, 0.75, 0.42, true);
      return true;
    }
    if (kind === "ambulance") {
      tone("sine", 670, 670, t0, 0.19, 0.075, 0.01);
      tone("sine", 920, 920, t0 + 0.20, 0.20, 0.075, 0.01);
      tone("sine", 670, 670, t0 + 0.41, 0.19, 0.07, 0.01);
      return true;
    }
    if (kind === "eat") {
      tone("sine", 523.25, 659.25, t0, 0.12, 0.06, 0.01);
      tone("sine", 659.25, 783.99, t0 + 0.12, 0.16, 0.06, 0.01);
      return true;
    }
    if (kind === "whiff") {
      noiseBurst("bandpass", 1600, 1.8, t0, 0.09, 0.09, true);
      tone("sine", 340, 140, t0, 0.08, 0.06, 0.005);
      return true;
    }
    if (kind === "bonk") {
      tone("triangle", 320, 130, t0, 0.12, 0.24, 0.004);
      tone("sine", 240, 420, t0 + 0.04, 0.09, 0.11, 0.005);
      return true;
    }
    if (kind === "crash") {
      tone("sawtooth", 145, 38, t0, 0.22, 0.26, 0.004);
      noiseBurst("bandpass", 1850, 1.4, t0, 0.18, 0.18, false);
      noiseBurst("lowpass", 480, 0.8, t0, 0.24, 0.22, true);
      return true;
    }
    if (kind === "camera") {
      noiseBurst("bandpass", 2800, 2.2, t0, 0.032, 0.11, false);
      noiseBurst("bandpass", 1600, 1.8, t0 + 0.042, 0.038, 0.085, false);
      tone("triangle", 950, 420, t0, 0.025, 0.045, 0.002);
      return true;
    }
    if (kind === "pho_clink" || kind === "horn_jam" || kind === "vendor_cry") {
      SHOT[kind](t0, 0.85, opts);
      return true;
    }
    return false;
  }

  // --- Lifecycle, focus & mix ---------------------------------------------------------------------------------------
  const audible = () => !disposed && on && armed && !manualSuspend && !doc?.hidden && winFocused && (typeof doc?.hasFocus !== "function" || doc.hasFocus());

  const safeSuspend = () => {
    if (!ac || ac.state === "closed" || ac.state === "suspended") return;
    try { Promise.resolve(ac.suspend?.()).catch(() => {}); } catch { /* closed */ }
  };
  const safeResume = () => {
    if (disposed || !ac || ac.state === "closed" || ac.state === "running") return;
    try { Promise.resolve(ac.resume?.()).catch(() => {}); } catch { /* closed */ }
  };
  const safeClose = (ctx) => {
    if (!ctx || ctx.state === "closed") return;
    try { Promise.resolve(ctx.close?.()).catch(() => {}); } catch { /* closed */ }
  };

  function suspend() {
    manualSuspend = true;
    if (disposed || !ac || ac.state === "closed") return;
    const now = ac.currentTime;
    setParam(master?.gain, 0, now, FADE / 3);
    safeSuspend();
  }

  function resume() {
    if (disposed) return;
    manualSuspend = false;
    winFocused = typeof doc?.hasFocus === "function" ? doc.hasFocus() : true;
    if (!ac || ac.state === "closed") return;
    if (audible()) {
      safeResume();
      tick();
    }
  }

  function tick() {
    if (disposed || !ac || ac.state === "closed") return;
    const now = ac.currentTime;
    if (!audible()) {
      setParam(master?.gain, 0, now, FADE / 2);
      if (ac.state === "running" && !suspendTimer) {
        suspendTimer = setTimeout(() => {
          suspendTimer = 0;
          if (!disposed && !audible()) safeSuspend();
        }, Math.round(FADE * 1200));
        suspendTimer.unref?.();
      }
      return;
    }
    if (suspendTimer) { clearTimeout(suspendTimer); suspendTimer = 0; }
    safeResume();
    const s = state();
    if (s === false) setParam(master?.gain, 0, now, FADE); // (the map lies over the scene: features/sound.js)
    if (!s?.C) return;
    if (fkey !== s.C) { fkey = s.C; fcache = features(s.C); }
    const p = plan({ f: fcache, ...s, ...weather }, scratchEmitters);
    setParam(master?.gain, MAX * vol * gainK, now, FADE);
    if (rainFilter) setParam(rainFilter.frequency, 6500 - 5000 * (p.shelter || 0), now, FADE);
    for (const k in beds) {
      const v = p.beds[k] || 0;
      setParam(beds[k].gain, v * 0.55, now, FADE);
    }
    updateListener(s, now);
    updateEmitters(p.emitters, s, now);
    for (const k in p.events) {
      const r = p.events[k];
      if (r > 0.01 && rnd() < (r / 60) * (TICK / 1000)) {
        SHOT[k]?.(now + rnd() * 0.15, Math.min(1, 0.3 + r / 6), p);
      }
    }
  }

  function gesture() {
    if (disposed || !on) return;
    const was = armed;
    armed = true;
    winFocused = typeof doc?.hasFocus === "function" ? doc.hasFocus() : true;
    if (!ac && !build()) return;
    tick();
    if (!was) onChange();
  }

  const onBlur = () => { winFocused = false; suspend(); };
  const onFocus = () => { winFocused = true; resume(); };
  const onVis = () => { if (doc?.hidden) suspend(); else resume(); };

  const EVS = ["pointerdown", "pointerup", "keydown", "touchend", "click"];
  for (const ev of EVS) win?.addEventListener?.(ev, gesture, { capture: true, passive: true });
  win?.addEventListener?.("blur", onBlur);
  win?.addEventListener?.("focus", onFocus);
  doc?.addEventListener?.("visibilitychange", onVis);

  function run() {
    clearInterval(timer);
    timer = 0;
    if (disposed) return;
    if (on) {
      timer = setInterval(tick, TICK);
      timer.unref?.();
    }
    tick();
  }
  run();

  return {
    get on() { return on; },
    get volume() { return vol; },
    get playing() { return !disposed && !!ac && ac.state === "running" && audible(); },
    get live() { return !disposed && on && armed && !manualSuspend; },
    set(v) {
      if (disposed) return;
      on = !!v;
      store.set(KEY, on ? "on" : "off");
      if (on) { manualSuspend = false; gesture(); }
      run();
      onChange();
    },
    toggle() {
      if (disposed) return false;
      this.set(!on);
      return on;
    },
    setVolume(v) {
      vol = clamp(+v);
      store.set(VOL, String(vol));
      if (!disposed) tick();
    },
    setGain(k) {
      gainK = clamp(+k);
      if (!disposed) tick();
    },
    setWeather(w) { weather = w || {}; },
    cue,
    tick,
    suspend,
    resume,
    dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(timer); timer = 0;
      clearTimeout(suspendTimer); suspendTimer = 0;
      for (const ev of EVS) win?.removeEventListener?.(ev, gesture, true);
      win?.removeEventListener?.("blur", onBlur);
      win?.removeEventListener?.("focus", onFocus);
      doc?.removeEventListener?.("visibilitychange", onVis);
      for (const n of sources) {
        try { n.stop?.(); } catch { /* already stopped */ }
        try { n.disconnect?.(); } catch { /* ignore */ }
      }
      sources.clear();
      try { master?.disconnect?.(); } catch { /* ignore */ }
      try { limiter?.disconnect?.(); } catch { /* ignore */ }
      if (panners) for (const ch of panners) { try { ch.panner?.disconnect?.(); ch.gain?.disconnect?.(); } catch { /* ignore */ } }
      const ctx = ac;
      ac = null; beds = null; panners = null; master = null; limiter = null; rainFilter = null;
      whiteBuf = null; pinkBuf = null; scratchEmitters.length = 0;
      safeClose(ctx);
    },
  };
}
