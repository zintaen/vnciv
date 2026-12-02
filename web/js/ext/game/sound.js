// Role-play ambient sound: CC0 recordings (web/assets/game/sounds/, listed in sounds.json, Opus with an AAC fallback)
// fetched after the first gesture; every sound without a recording, or whose file fails to load, is synthesised with
// WebAudio instead (the same layer, so the planner never knows).
// sound-plan.js decides what should play (place, hour, weather, vehicle); this file makes the noise. Off by default; the
// AudioContext is only created on the first user gesture after the switch is on; silent while the tab is hidden or the
// window unfocused. A 4 Hz timer runs only while the switch is on. Volume and on/off are kept in this browser.
import { features, plan } from "./sound-plan.js";

const KEY = "vnciv-game-sound"; // "on" | "off", and the volume
const VOL = "vnciv-game-volume";
const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: this session only */ } };
const MAX = 0.5; // master ceiling at volume 1
const TICK = 250, FADE = 0.6;

export function createSound({ state, onChange = () => {} }) {
  // state() → {C, x, y, hour, vehicle, speed, rain?, wind?, thunder?} or null (no scene yet); onChange() whenever `live`
  // may have changed (the speaker button reads it: this object is the one source of truth for on / off)
  let on = get(KEY, "off") === "on", vol = Math.min(1, Math.max(0, +get(VOL, 0.6))), ac = null, master = null, beds = null, noise = null;
  let gainK = 1, timer = 0, armed = false, fcache = null, fkey = null, weather = {};
  const rec = {}; // id → {buf (AudioBuffer), g (GainNode, beds only)}: the recordings that loaded
  const rnd = Math.random;

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ac = new AC();
    const n = ac.sampleRate * 3, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let k = 0; k < n; k++) d[k] = rnd() * 2 - 1;
    noise = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = rnd() * 2; s.start(); return s; };
    master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
    const lfo = (hz, depth, target) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(target); o.start(); };
    const filt = (type, f, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const bed = (src, ...chain) => { const g = ac.createGain(); g.gain.value = 0; let n0 = src; for (const c of chain) n0 = n0.connect(c); n0.connect(g).connect(master); return g; };
    const am = (hz, depth, base) => { const g = ac.createGain(); g.gain.value = base; lfo(hz, depth, g.gain); return g; };
    const osc = (type, f) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
    beds = {
      traffic: bed(noise(), filt("lowpass", 260), am(0.25, 0.25, 0.75)),
      market: bed(noise(), filt("bandpass", 1100, 0.6), am(0.7, 0.25, 0.5), am(2.3, 0.2, 0.6)), // a murmur, no voices
      motor: bed(osc("sawtooth", 46), filt("lowpass", 240), am(13, 0.4, 0.6)),
      rain: bed(noise(), filt("highpass", 900), filt("lowpass", 6500)),
      wind: bed(noise(), filt("bandpass", 600, 1.1), am(0.06, 0.3, 0.7)),
      waves: bed(noise(), filt("lowpass", 500), am(0.11, 0.4, 0.6)),
      river: bed(noise(), filt("bandpass", 1600, 0.8), am(6, 0.2, 0.7)),
      insects: bed(noise(), filt("bandpass", 5200, 9), am(38, 0.5, 0.5)),
      boat: bed(osc("sawtooth", 38), filt("lowpass", 170), am(8, 0.4, 0.6)),
      rail: bed(noise(), filt("lowpass", 320), am(4.5, 0.5, 0.5)), // the clatter of a train seen from inside
    };
    return true;
  }

  // --- recordings (best effort: a failed fetch or decode leaves the synthesised layer) ------------------------------------
  async function loadRecordings() {
    try {
      const dir = new URL("assets/game/sounds/", document.baseURI); // the page base, like assets.js (a bundled chunk lives elsewhere)
      const man = await (await fetch(new URL("sounds.json", dir))).json();
      const ext = document.createElement("audio").canPlayType('audio/ogg; codecs="opus"') ? "file" : "file_fallback";
      await Promise.all(man.sounds.filter((x) => x.file).map(async (x) => {
        try {
          const buf = await ac.decodeAudioData(await (await fetch(new URL(x[ext], dir))).arrayBuffer());
          if (x.kind === "bed") {
            const src = ac.createBufferSource(), g = ac.createGain();
            src.buffer = buf; src.loop = true; g.gain.value = 0; src.connect(g).connect(master); src.start();
            rec[x.id] = { buf, g };
          } else rec[x.id] = { buf };
        } catch (e) { console.info("sound: using the synthesised", x.id, e?.name); } // (by design, not a fault: a browser without that codec, CI's headless shell)
      }));
    } catch (e) { console.warn("sound: no recordings", e?.name); }
  }
  function play(id, t0, k) { const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = rec[id].buf; s.playbackRate.value = 0.97 + rnd() * 0.06; g.gain.value = 0.8 * k; s.connect(g).connect(master); s.start(t0); }

  // --- one-shots ---------------------------------------------------------------------------------------------------
  function env(g, t0, a, len, peak) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len); }
  function tone(type, f0, f1, t0, len, peak, a = 0.01, dest = master) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1 || f0, t0 + len);
    env(g, t0, a, len, peak); o.connect(g).connect(dest); o.start(t0); o.stop(t0 + len + 0.05);
  }
  const strike = (f, t0, len, peak, parts = [1, 2.76, 5.4, 8.93]) => parts.forEach((m, i) => tone("sine", f * m, f * m, t0, len / (1 + i * 0.7), peak / (1 + i * 1.3), 0.005));
  function rumble(f, t0, len, peak) {
    const s = noise(), l = ac.createBiquadFilter(), g = ac.createGain();
    l.type = "lowpass"; l.frequency.value = f; env(g, t0, len * 0.25, len, peak);
    s.connect(l).connect(g).connect(master); s.stop(t0 + len + 0.1);
  }
  const SHOT = {
    horn: (t0, k) => { const f = 380 + rnd() * 160; tone("square", f, f, t0, 0.18 + rnd() * 0.15, 0.05 * k); if (rnd() < 0.4) tone("square", f * 1.25, f * 1.25, t0 + 0.26, 0.2, 0.05 * k); },
    bell: (t0, k) => strike(180 + rnd() * 30, t0, 5, 0.18 * k),
    gong: (t0, k) => strike(95, t0, 7, 0.22 * k, [1, 1.5, 2.1, 2.9]),
    church: (t0, k) => { for (let i = 0; i < 3; i++) strike(523, t0 + i * 1.6, 3.5, 0.14 * k, [1, 2, 3, 4.2]); },
    thunder: (t0, k) => rumble(140, t0, 3.5 + rnd() * 2, 0.7 * k),
    birds: (t0, k) => { const f = 2200 + rnd() * 1800; for (let i = 0; i < 2 + (rnd() * 3 | 0); i++) tone("sine", f, f * (1.2 + rnd() * 0.3), t0 + i * 0.13, 0.09, 0.03 * k, 0.01); },
    frogs: (t0, k) => { const f = 480 + rnd() * 250; for (let i = 0; i < 4; i++) tone("triangle", f, f * 0.8, t0 + i * 0.12, 0.08, 0.05 * k, 0.01); },
    rooster: (t0, k) => { const f = 520 + rnd() * 60; tone("sawtooth", f, f * 1.7, t0, 0.35, 0.05 * k, 0.04); tone("sawtooth", f * 1.5, f * 1.1, t0 + 0.42, 0.25, 0.05 * k, 0.03); tone("sawtooth", f * 1.8, f * 1.3, t0 + 0.72, 0.5, 0.05 * k, 0.03); },
    train: (t0, k) => { rumble(260, t0, 7, 0.45 * k); tone("sine", 392, 392, t0 + 2.2, 1.4, 0.05 * k, 0.1); tone("sine", 494, 494, t0 + 2.2, 1.4, 0.05 * k, 0.1); },
  };

  // --- the mix -----------------------------------------------------------------------------------------------------
  const audible = () => on && armed && !document.hidden && document.hasFocus();
  function tick() {
    if (!ac) return;
    const now = ac.currentTime;
    if (!audible()) {
      master.gain.setTargetAtTime(0, now, FADE / 2);
      if (ac.state === "running") setTimeout(() => { if (!audible() && ac?.state === "running") ac.suspend(); }, FADE * 3000);
      return;
    }
    if (ac.state !== "running") ac.resume();
    const s = state();
    if (!s?.C) return;
    if (fkey !== s.C) { fkey = s.C; fcache = features(s.C); }
    const p = plan({ f: fcache, ...s, ...weather });
    master.gain.setTargetAtTime(MAX * vol * gainK, now, FADE);
    for (const k in beds) { const v = p.beds[k] || 0; beds[k].gain.setTargetAtTime(rec[k] ? 0 : v * 0.55, now, FADE); rec[k]?.g.gain.setTargetAtTime(v * 0.8, now, FADE); }
    for (const k in p.events) {
      const r = p.events[k];
      if (r > 0.01 && rnd() < r / 60 * TICK / 1000) (rec[k] ? play(k, now + rnd() * 0.2, Math.min(1, 0.3 + r / 6)) : SHOT[k]?.(now + rnd() * 0.2, Math.min(1, 0.3 + r / 6)));
    }
  }
  // Any press while the switch is on may start audio. pointerup / click / touchend too: a touch's pointerdown is no user
  // activation (HTML spec), so on a phone only those may resume the context (iOS Safari never resumes it from a timer).
  // The speaker button itself ([data-sound-switch]) is not a gesture here: its click is set(), which reads `live` as it
  // was before the press (else a restored "on" was started by the press's pointerdown and switched off by its click).
  function gesture(e) {
    if (!on || e?.target?.closest?.("[data-sound-switch]")) return;
    const was = armed;
    armed = true;
    if (!ac) { if (!build()) return; loadRecordings(); }
    tick();
    if (!was) onChange();
  }
  const EVS = ["pointerdown", "pointerup", "keydown", "touchend", "click"];
  for (const ev of EVS) addEventListener(ev, gesture, { capture: true, passive: true });
  document.addEventListener("visibilitychange", tick);

  function run() { clearInterval(timer); if (on) timer = setInterval(tick, TICK); tick(); }
  run();
  return {
    get on() { return on; },
    get volume() { return vol; },
    get playing() { return !!ac && ac.state === "running" && audible(); },
    /** On and started by a gesture: what the speaker button shows (a restored "on" waits for a first press, silent). */
    get live() { return on && armed; },
    /** The switch, only ever called from a press (the speaker button), so it is the gesture that starts audio. */
    set(v) { on = !!v; put(KEY, on ? "on" : "off"); if (on) gesture(); run(); onChange(); },
    /** The speaker button: what it shows (live) flips. */
    toggle() { this.set(!this.live); return this.live; },
    setVolume(v) { vol = Math.min(1, Math.max(0, +v || 0)); put(VOL, String(vol)); tick(); },
    /** A temporary multiplier (e.g. 0.3 in a sacred hall, playlife): never stored, 1 = as the volume says. */
    setGain(k) { gainK = Math.min(1, Math.max(0, +k || 0)); tick(); },
    /** Weather from outside: {rain 0..1, wind 0..1, thunder bool}. The game has no weather of its own yet. */
    setWeather(w) { weather = w || {}; },
    dispose() { clearInterval(timer); for (const ev of EVS) removeEventListener(ev, gesture, true); document.removeEventListener("visibilitychange", tick); try { ac?.close(); } catch { /* already closed */ } ac = null; },
  };
}
