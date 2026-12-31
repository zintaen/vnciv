// The states of a model (web/data/game/model-states.json) that the asset manager's viewer can show now. The page draws a button for each and greys the rest.
// show() returns false while the model still loads: nothing happens then. States whose `how` is "clip" exclude each other, idle is the way back; all others combine.

const CLIP = { work: "vendor", passenger: "pillion", struck: "fall" }; // (what the people's shared motions call it; all others have the state's own name)
const JOINT = { door: ["door"], boot: ["trunk"], hood: ["bonnet", "seat_lid"], parked: ["stand"], roll: ["spin"], seated: ["seat"], torn: ["strike"] }; // → ids of vehiclesStudio.tryouts()

/** key: the model's address; states: its `states` of /dev-api/standard; `viewerModel`: the kit model it is drawn with, if it is one; `clips`: names of the motions that can be played.
 *  → [{ id, vi, once, show(), hide() }] */
export function tries(key, states, { viewer, people, vehicles, viewerModel, clips = [] }) {
  const out = [], play = key.startsWith("char=") ? people?.play : viewer?.playClip;
  const add = (s, show, hide, once = false) => out.push({ id: s.id, vi: s.vi, once, show, hide });
  for (const s of states) {
    if (s.ok === false) continue;
    const clip = clips.includes(s.id) ? s.id : CLIP[s.id] || s.id; // (an animal's own motions have the states' names)
    if (s.how === "clip" && clips.includes(clip) && play) { add(s, () => (play(clip), true), () => (play("idle"), true)); continue; }
    if (key.startsWith("veh=") && JOINT[s.id]) {
      const set = (v) => { const L = (vehicles?.tryouts() || []).filter((t) => JOINT[s.id].includes(t.id)); for (const t of L) t.set(v); return L.length > 0; };
      add(s, () => set(true), () => set(false), s.id === "torn");
    } else if (s.id === "fallen" && viewerModel && viewer?.strikes(viewerModel)) add(s, () => (viewer.strike(viewerModel), true), () => true, true);
  }
  return out;
}
