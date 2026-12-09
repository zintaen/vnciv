// The 3D role-play is for computers (owner 2026-12-08). A touch-only device (a phone, a tablet without a mouse or a
// trackpad: a coarse primary pointer and no fine one) gets "3D mode is for computers" instead (index.js); the top
// bar's and the phone row's 🎮 hide by the same media query (css/style.css). mm: window.matchMedia (a stub in node).
export const touchOnly = (mm = globalThis.matchMedia) => !!mm && mm("(pointer: coarse)").matches && !mm("(any-pointer: fine)").matches;
