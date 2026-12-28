// The seat behind (or beside) a vehicle's driver: where a passenger sits (features/living.js; coop.js).
/** Mirrors chars.json vehicle `anchors.seat2` and `seats.seat2` clip names. */
export const VEHICLE_SEAT2 = {
  scooter: { pos: [0, 0.779, -0.673], clip: "pillion" },
  underbone: { pos: [0, 0.779, -0.673], clip: "pillion" },
  xichlo: { pos: [0, 0.64, 0.48], clip: "passenger" },
  sedan: { pos: [-0.387, 0.58, 0.12], clip: "passenger" },
  suv: { pos: [-0.409, 0.72, 0.15], clip: "passenger" },
  ambulance: { pos: [-0.42, 0.84, 0.755], clip: "passenger" },
  xuong: { pos: [0, 0.32, 0.35], clip: "passenger" },
  boat_motor: { pos: [0, 0.37, 1.15], clip: "passenger" },
  bicycle: { pos: [0, 0.76, -0.58], clip: "sit" },
  bagac: { pos: [0, 0.76, -0.62], clip: "sit" },
  bus: { pos: [-0.70, 1.05, 3.60], clip: "passenger" },
};

/** Pure: compute world-space (x, y, z, yaw, clip) for a pillion/passenger at `seat2` on `driver` `{x, y, z, r}`. */
export function computeSeat2World(driver, vehKind = "scooter") {
  const entry = VEHICLE_SEAT2[vehKind] || VEHICLE_SEAT2.scooter;
  const [ax, ay, az] = entry.pos;
  const r = Number.isFinite(driver?.r) ? driver.r : 0;
  const c = Math.cos(r), s = Math.sin(r);
  return {
    x: (driver?.x || 0) - ax * c + az * s,
    y: (driver?.y || 0) + ax * s + az * c,
    z: (driver?.z || 0) + ay,
    yaw: r,
    clip: entry.clip,
    anchor: entry.pos,
  };
}
