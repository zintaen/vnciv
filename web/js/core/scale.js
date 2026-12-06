// core/scale: the 2D figures' size law, one for every layer (the catalog's scale; scale.test.mjs keeps them equal).
export const SYMBOL_PX_BY_ZOOM = [[8, 1.0], [25, 1.2], [50, 1.3], [150, 1.45], [300, 2.5], [1000, 8.3], [1500, 10.165], [2000, 11.738], [2500, 13.123], [3000, 14.376], [4000, 16.6], [15000, 13.288], [53613, 10.723]]; // (1000 → 4000: the 2.5D band, growing with the map as zoom^0.5; then the A1 descent to true size)
export const A1_END_RPX = 53613; // (the A1 street view's end: true scale)
/** True scale (css px per metre) at hex radius Rpx. */
export const trueScale = (Rpx) => Rpx / 5000;
/** The least a building or structure is drawn at its true size (css px tall): under it, its layer draws a map symbol. */
export const TRUE_MIN_PX = 4;
/** A building or structure (true height trueM m) a layer asks to draw askPx css px tall at hex radius Rpx: the height to
 *  draw, never over its true size (owner 2026-12-05); 0 = under TRUE_MIN_PX at its true size, so its layer draws a map
 *  symbol, not a building, instead. */
export const buildingPx = (askPx, trueM, Rpx) => { const t = trueM * trueScale(Rpx); return askPx <= t * 1.001 ? askPx : t >= TRUE_MIN_PX ? t : 0; };
/** Css px per metre: max(true scale, the symbol curve). */
export function symbolPxPerM(Rpx, t = SYMBOL_PX_BY_ZOOM) {
  let p = t[t.length - 1][1];
  if (!(Rpx > t[0][0])) p = t[0][1];
  else for (let i = 1; i < t.length; i++) if (Rpx <= t[i][0]) {
    const [r0, p0] = t[i - 1], [r1, p1] = t[i];
    p = p0 * (p1 / p0) ** (Math.log(Rpx / r0) / Math.log(r1 / r0));
    break;
  }
  return Math.max(trueScale(Rpx), p);
}
/** How many people (or animals) one drawn figure stands for when the law draws figures ex times their true size (law
 *  / true scale): ex to REP_POW, 1 at true size (~16 at hex radius 350, TP.HCM at zoom 14). Every layer that draws a
 *  crowd or a population (life at places, the country's plans) draws about n / figureRep(ex) of its n, so the map
 *  reads as a scene, not a swarm (owner 2026-12-03: hundreds of figures packed between Vũng Tàu's houses). */
export const REP_POW = 0.75;
export const figureRep = (ex) => Math.max(1, ex) ** REP_POW;
/** The law's exaggeration over true size at hex radius Rpx (1 at true scale). */
export const exaggeration = (Rpx) => symbolPxPerM(Rpx) / trueScale(Rpx);
/** The 2.5D world (models mode past zoom 40, its tilt tq 0..1 in): the law's px per metre pxPerM eased with the tilt to the
 *  true scale, at least WORLD_MIN_PX for a 1.7 m person: a figure on the 2D law stood as tall as the houses there (16.6
 *  px/m at s 160, a 2-storey house ~5 px; zoom brief, TP.HCM's streets). tq 0: the law as it is. */
export const WORLD_MIN_PX = 6;
export const worldLaw = (pxPerM, Rpx, tq) => (tq > 0 ? pxPerM + (Math.min(pxPerM, Math.max(trueScale(Rpx), WORLD_MIN_PX / 1.7)) - pxPerM) * Math.min(1, tq / 0.4) : pxPerM); // (all the way by 0.4 of the tilt, s ~60: the houses are low there already)
/** The longest a figure is drawn (css px). */
export const FIGURE_MAX_PX = 120;
/** The tallest an upright thing (taller than it is long or wide: a lamp post, a flag, a pole) stands on the size law, in
 *  model metres: a person's law with a 7.5 m lamp on it stood 110 px tall over the city, a black spindle mid-scroll (loop
 *  2D). A thing lower than this, or longer than tall, keeps the law. */
export const UPRIGHT_MAX_M = 2.2;
/** The law's px per metre for a model of size [w, h, l] m: an upright one scaled down to UPRIGHT_MAX_M tall. */
export const uprightFit = (pxPerM, size) => { const h = size?.[1] ?? 0; return h > UPRIGHT_MAX_M && h > Math.max(size[0], size[2] ?? 0) ? (pxPerM * UPRIGHT_MAX_M) / h : pxPerM; };
/** A mover on a carrier (lane, river): its width at most 0.8 of the carrier's drawn width. */
export const carrierFit = (pxPerM, widthM, carrierPx) => (carrierPx > 0 && widthM > 0 ? Math.min(pxPerM, (0.8 * carrierPx) / widthM) : pxPerM);
/** The drawn roads widen with the zoom: 1 to 2 from hex radius 40 to 300. */
export function roadGrowth(Rpx) {
  const u = Math.max(0, Math.min(1, Math.log(Rpx / 40) / Math.log(300 / 40)));
  return 1 + u * u * (3 - 2 * u);
}
