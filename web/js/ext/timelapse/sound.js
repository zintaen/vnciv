// The time-lapse's soundtrack, synthesised with WebAudio (no audio files; the same approach as ext/atmos/sound.js):
// a slow, low-passed pad that changes chord every four years and one soft plucked note per year, climbing a
// pentatonic scale. Quiet (MAX), faded in and out; the AudioContext is made on the first start (a click) and
// suspended after each stop.
const MAX = 0.06;
const FADE = 0.5; // s, setTargetAtTime constant
const C3 = 130.81;
const SCALE = [0, 2, 5, 7, 9]; // semitones above C: C D F G A
const CHORDS = [[0, 7, 16], [-3, 4, 12], [-7, 5, 9], [-5, 2, 11]]; // C, Am, F, G (around C3)
const hz = (semi) => C3 * 2 ** (semi / 12);

export function createTrack() {
  let ac = null, master = null, pad = null, chord = -1, stopTimer = 0;

  function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0; master.connect(ac.destination);
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.Q.value = 0.4;
    const pg = ac.createGain(); pg.gain.value = 0.22;
    lp.connect(pg).connect(master);
    pad = CHORDS[0].map((s, k) => {
      const o = ac.createOscillator();
      o.type = "triangle"; o.frequency.value = hz(s); o.detune.value = (k - 1) * 6;
      o.connect(lp); o.start();
      return o;
    });
    return true;
  }
  function setChord(c) {
    if (c === chord) return;
    chord = c;
    pad.forEach((o, k) => o.frequency.setTargetAtTime(hz(CHORDS[c][k]), ac.currentTime, 0.35));
  }
  function pluck(semi) {
    const now = ac.currentTime;
    for (const [mul, g0] of [[1, 0.5], [2, 0.12]]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "sine"; o.frequency.value = hz(semi + 12) * mul;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(g0, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 1.6);
      o.connect(g).connect(master);
      o.start(now); o.stop(now + 1.7);
    }
  }
  return {
    get playing() { return !!ac && ac.state === "running" && master.gain.value > 0.001; },
    start() {
      clearTimeout(stopTimer);
      if (!ac && !build()) return;
      if (ac.state !== "running") ac.resume();
      master.gain.setTargetAtTime(MAX, ac.currentTime, FADE);
    },
    /** Year k of n: the pad's chord (every 4 years) and one note, higher as the years go by. */
    step(k) {
      if (!ac) return;
      setChord(Math.floor(k / 4) % CHORDS.length);
      pluck(SCALE[k % SCALE.length] + 12 * Math.floor(k / SCALE.length) - 12);
    },
    stop() {
      if (!ac) return;
      master.gain.setTargetAtTime(0, ac.currentTime, FADE / 2);
      clearTimeout(stopTimer);
      stopTimer = setTimeout(() => ac?.state === "running" && ac.suspend(), FADE * 4000);
    },
  };
}
