// THE SWITCHES of the new people (js/ext/game/people). To see the other side: ?people=new or old, ?player=new or old in the address.
export const NEW_PEOPLE = true; // those near you in the street, else the game's older figures
export const NEW_PLAYER = true; // the player's own figure
const on = (name, set) => { const q = new URLSearchParams(globalThis.location?.search || "").get(name); return q === "new" || (set && q !== "old"); };
export const newPeople = () => on("people", NEW_PEOPLE);
export const newPlayer = () => on("player", NEW_PLAYER);
