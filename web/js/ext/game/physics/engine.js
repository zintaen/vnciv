// The rigid-body engine (Jolt Physics, web/js/vendor/jolt) behind a small face of plain arrays: no DOM, no three.js, no
// game. Frame: the scene's (x east, y up, z south), metres, kilograms, seconds. Bodies are asleep until something
// touches them, and a sleeping body costs nothing.
const FIXED = 0, MOVING = 1, PERSON = 2, OWN = 3, LIMB = 4, HELD = 5, GROUND = 6, VEHICLE = 7; // (layers: the ground carries things and limbs; the player and the vehicles (OWN) are set on it by the game's own rule every frame, up and down any edge, so to them it is no wall, or the slab at their heels pushed them back; what never moves is not tested against its like; the people of the street against things alone: the player (OWN, with the vehicles) meets them by the game's own rules; the limbs of who falls (doll.js) against ground and things and the limbs of others who fell, not their own; what time carries back (hold()) against who may stand in its way alone: it goes where it came from, and pushes nothing)
export const STEP = 1 / 60;

/** @param J the engine's module (await Jolt()); see make() for a body's shape. */
export function createEngine(J, { gravity = 9.81, bodies = 1024 } = {}) {
  const st = new J.JoltSettings(), pair = new J.ObjectLayerPairFilterTable(8), bp = new J.BroadPhaseLayerInterfaceTable(8, 2), L = [new J.BroadPhaseLayer(0), new J.BroadPhaseLayer(1)];
  for (const [a, b] of [[FIXED, MOVING], [MOVING, MOVING], [FIXED, OWN], [MOVING, OWN], [OWN, OWN], [MOVING, PERSON], [FIXED, LIMB], [MOVING, LIMB], [HELD, OWN], [HELD, LIMB], [GROUND, MOVING], [GROUND, LIMB], [LIMB, LIMB], [PERSON, LIMB], [VEHICLE, LIMB]]) pair.EnableCollision(a, b);
  [FIXED, MOVING, PERSON, OWN, LIMB, HELD, GROUND, VEHICLE].forEach((l) => bp.MapObjectToBroadPhaseLayer(l, L[l && l !== GROUND ? 1 : 0])); L.forEach((l) => J.destroy(l));
  st.mMaxBodies = bodies; st.mMaxBodyPairs = Math.max(8192, bodies * 8); st.mMaxContactConstraints = Math.max(4096, bodies * 4); st.mObjectLayerPairFilter = pair; st.mBroadPhaseLayerInterface = bp;
  st.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bp, 2, pair, 8);
  const jolt = new J.JoltInterface(st), sys = jolt.GetPhysicsSystem(), B = sys.GetBodyInterface(); J.destroy(st);
  const v = new J.Vec3(0, 0, 0), v2 = new J.Vec3(0, 0, 0), r = new J.RVec3(0, 0, 0), q = new J.Quat(0, 0, 0, 1);
  v.Set(0, -gravity, 0); sys.SetGravity(v);
  const V = (a, o = v) => (o.Set(a[0], a[1], a[2]), o), R = (a) => (r.Set(a[0], a[1], a[2]), r), Q = (a) => (a ? q.Set(a[0], a[1], a[2], a[3]) : q.Set(0, 0, 0, 1), q);
  const shapes = new Map(), all = new Set();
  const folk = new J.GroupFilterTable(3); folk.AddRef(); folk.DisableCollision(0, 1); folk.DisableCollision(0, 2); // (the limbs of one person do not meet one another, but a forearm (1) meets the trunk (2): he lay with his arm in his belly and a hand out of his chest; those of two do all)
  let over = false;

  /** A shape from a list of parts {box: [half x, y, z] | ball: r | rod: [half length (y), r] | disc: [half thickness (y), r] | hull: [[x, y, z], …], at: [x, y, z], q},
   *  kept by key; com: its centre of mass (without it: the volume's). */
  function shape(key, parts, com = null) {
    if (key && shapes.has(key)) return shapes.get(key);
    const one = (p) => {
      if (p.ball) return new J.SphereShapeSettings(p.ball);
      if (p.rod) return new J.CapsuleShapeSettings(p.rod[0], p.rod[1]);
      if (p.disc) return new J.CylinderShapeSettings(p.disc[0], p.disc[1], Math.min(0.02, p.disc[0] * 0.8));
      if (p.hull) { const h = new J.ConvexHullShapeSettings(); for (const a of p.hull) h.mPoints.push_back(V(a)); h.mMaxConvexRadius = 0.01; return h; }
      return new J.BoxShapeSettings(V(p.box), Math.min(0.015, Math.min(...p.box) * 0.8));
    };
    let s = new J.StaticCompoundShapeSettings();
    for (const p of parts) s.AddShape(V(p.at || [0, 0, 0], v2), Q(p.q), one(p), 0);
    if (parts.length === 1) s = new J.RotatedTranslatedShapeSettings(V(parts[0].at || [0, 0, 0], v2), Q(parts[0].q), one(parts[0]));
    let res = s.Create(); if (res.HasError()) throw new Error(`shape ${key}: ${res.GetError().c_str()}`);
    let out = res.Get();
    if (com) { const c = out.GetCenterOfMass(); out = new J.OffsetCenterOfMassShape(out, V([com[0] - c.GetX(), com[1] - c.GetY(), com[2] - c.GetZ()])); }
    out.AddRef(); if (key) shapes.set(key, out); return out;
  }

  const wrap = (body, o) => { const h = { body, id: body.GetID(), p: [0, 0, 0], q: [0, 0, 0, 1], ...o }; all.add(h); return h; };
  /** A thing that moves: {shape, kg, p, q, friction, restitution, awake, drag (1/s: air and joints), spin (1/s), upright: it stays upright and turns not (a person, a vehicle's body), solid: fast ones are swept, kinematic, vehicle: only who falls meets it (with things it has a body of its own)}. → its handle {p, q (after read())}. */
  function make(o) {
    const c = new J.BodyCreationSettings(o.shape, R(o.p), Q(o.q), o.kinematic ? J.EMotionType_Kinematic : J.EMotionType_Dynamic, o.limb ? LIMB : o.vehicle ? VEHICLE : o.kinematic ? PERSON : o.upright ? OWN : MOVING);
    c.mFriction = o.friction ?? 0.6; c.mRestitution = o.restitution ?? 0.05; c.mLinearDamping = o.drag ?? 0.05; c.mAngularDamping = o.spin ?? 0.15;
    if (o.kg) { c.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; c.mMassPropertiesOverride.mMass = o.kg; }
    if (o.upright) { c.mAllowedDOFs = J.EAllowedDOFs_TranslationX | J.EAllowedDOFs_TranslationZ | (o.upright === "turns" ? J.EAllowedDOFs_RotationY : 0); c.mGravityFactor = 0; }
    if (o.solid) c.mMotionQuality = J.EMotionQuality_LinearCast;
    if (o.limb) { const g = new J.CollisionGroup(folk, o.limb, o.own || 0); c.mCollisionGroup = g; J.destroy(g); }
    const b = B.CreateBody(c); J.destroy(c); if (!b || !J.getPointer(b)) return null;
    B.AddBody(b.GetID(), o.awake || o.upright ? J.EActivation_Activate : J.EActivation_DontActivate);
    return wrap(b, { kg: o.kg, shape: o.shape, p: [...o.p], q: o.q ? [...o.q] : [0, 0, 0, 1] });
  }
  /** What never moves: a shape at p. */
  function fix(sh, p = [0, 0, 0], friction = 0.7, layer = FIXED) {
    if (all.size > bodies * 0.75) return null; // (a dense wood: the rest is for what moves; the player's own body once found none left)
    const c = new J.BodyCreationSettings(sh, R(p), Q(null), J.EMotionType_Static, layer); c.mFriction = friction;
    const b = B.CreateBody(c); J.destroy(c); if (!b || !J.getPointer(b)) return null; B.AddBody(b.GetID(), J.EActivation_DontActivate); return wrap(b, { fixed: true, shape: sh });
  }
  /** Boxes [[half x, y, z], [x, y, z], turned?] that never move, as one body at p: a square's houses, many when a roof goes in steps (a body each ran out of bodies beside a church). */
  function fixBoxes(list, p) {
    const s = new J.StaticCompoundShapeSettings(); for (const [b, a, t] of list) s.AddShape(V(a, v2), Q(t || null), new J.BoxShapeSettings(V(b), 0.015), 0);
    const res = s.Create(); if (res.HasError()) throw new Error(`boxes: ${res.GetError().c_str()}`); const h = fix(res.Get(), p); J.destroy(s); return h;
  }
  /** The ground as n × n heights, step m apart, from (x, z) on. */
  function ground(x, z, n, step, H, friction = 0.7) {
    const s = new J.HeightFieldShapeSettings(); s.mOffset = V([0, 0, 0]); s.mScale = V([step, 1, step]); s.mSampleCount = n; s.mHeightSamples.resize(n * n);
    J.HEAPF32.set(H, J.getPointer(s.mHeightSamples.data()) >> 2);
    const res = s.Create(); if (res.HasError()) throw new Error(`ground: ${res.GetError().c_str()}`);
    const h = fix(res.Get(), [x, 0, z], friction, GROUND); J.destroy(s); return h;
  }
  /** Joins b to a at pa, pb (each in its own frame, from its origin). hinge: [min, max] rad about x; else it swings to `cone` [about z, about x] rad round
   *  the direction `out` of a (b's own is -y; up: +y) and twists ± twist. tone: N·m a muscle holds against it; steps: of the solver for its speed and its place, if the engine's own 10 and 2 are too few. → what drop() of either takes along. */
  function joint(a, b, { pa, pb, hinge, cone, out = [0, -1, 0], up = false, twist = 0.3, tone = 2, steps = null }) {
    const com = (h, p) => { const c = h.shape.GetCenterOfMass(); return [p[0] - c.GetX(), p[1] - c.GetY(), p[2] - c.GetZ()]; }, P = new J.RVec3(0, 0, 0), s = hinge ? new J.HingeConstraintSettings() : new J.SwingTwistConstraintSettings(), at = (k, h, p) => { P.Set(...com(h, p)); s[k] = P; };
    s.mSpace = J.EConstraintSpace_LocalToBodyCOM; at(hinge ? "mPoint1" : "mPosition1", a, pa); at(hinge ? "mPoint2" : "mPosition2", b, pb);
    if (hinge) { s.mHingeAxis1 = V([1, 0, 0]); s.mHingeAxis2 = V([1, 0, 0]); s.mNormalAxis1 = V([0, -1, 0]); s.mNormalAxis2 = V([0, -1, 0]); s.mLimitsMin = hinge[0]; s.mLimitsMax = hinge[1]; s.mMaxFrictionTorque = tone; }
    else { s.mTwistAxis1 = V(out); s.mTwistAxis2 = V([0, up ? 1 : -1, 0]); s.mPlaneAxis1 = V([1, 0, 0]); s.mPlaneAxis2 = V([1, 0, 0]); s.mNormalHalfConeAngle = cone[0]; s.mPlaneHalfConeAngle = cone[1]; s.mTwistMinAngle = -twist; s.mTwistMaxAngle = twist; s.mMaxFrictionTorque = tone; }
    const c = s.Create(a.body, b.body); if (steps) { c.SetNumVelocityStepsOverride(steps[0]); c.SetNumPositionStepsOverride(steps[1]); } /* (a person's limbs, 14 and 3: at the engine's own 10 and 2 a foot of 1 kg under a body of 70 went 0.3 to 0.5 rad past its end as it struck the road, in 1 of 14 falls; so in 1 of 60, no worse than at 20 and 4, for less than half of their price: 0.06 ms a step for each who falls) */ sys.AddConstraint(c); J.destroy(s); J.destroy(P); const j = { c, a, b }; (a.joints ||= new Set()).add(j); (b.joints ||= new Set()).add(j); return j;
  }
  function drop(h) { if (!h || !all.delete(h)) return; for (const j of h.joints || []) { sys.RemoveConstraint(j.c); j.a.joints.delete(j); j.b.joints.delete(j); } B.RemoveBody(h.id); B.DestroyBody(h.id); h.gone = true; }

  const read = (h) => { const a = h.body.GetPosition(), b = h.body.GetRotation(); h.p[0] = a.GetX(); h.p[1] = a.GetY(); h.p[2] = a.GetZ(); h.q[0] = b.GetX(); h.q[1] = b.GetY(); h.q[2] = b.GetZ(); h.q[3] = b.GetW(); return h; };
  const xyz = (a) => [a.GetX(), a.GetY(), a.GetZ()];
  const api = {
    J, shape, make, fix, fixBoxes, ground, joint, drop, read,
    get size() { return all.size; }, get awake() { return sys.GetNumActiveBodies(J.EBodyType_RigidBody); },
    active: (h) => h.body.IsActive(),
    velocity: (h) => xyz(h.body.GetLinearVelocity()), spin: (h) => xyz(h.body.GetAngularVelocity()),
    /** Sets a body down at p (and q) with velocity vel, spin w. */
    place(h, p, rot = null, vel = null, w = null, wake = true) {
      for (let i = 0; i < 3; i++) h.p[i] = p[i]; if (rot) for (let i = 0; i < 4; i++) h.q[i] = rot[i];
      B.SetPositionAndRotation(h.id, R(p), rot ? Q(rot) : h.body.GetRotation(), wake ? J.EActivation_Activate : J.EActivation_DontActivate);
      if (vel) B.SetLinearVelocity(h.id, V(vel)); if (w) B.SetAngularVelocity(h.id, V(w)); if (!wake) B.DeactivateBody(h.id);
    },
    setVelocity(h, vel) { B.SetLinearVelocity(h.id, V(vel)); }, setSpin(h, w) { B.SetAngularVelocity(h.id, V(w)); },
    /** A push of j N·s at point p (scene), or at its centre. */
    hit(h, j, p = null) { if (p) B.AddImpulse(h.id, V(j), R(p)); else B.AddImpulse(h.id, V(j)); },
    /** A force of f N for the next step, at its centre. */
    force(h, f) { h.body.AddForce(V(f)); },
    /** Another shape for the same body, its weight as it was; null: the one it began with. */
    reshape(h, sh) { h.first ||= h.shape; h.shape = sh || h.first; B.SetShape(h.id, h.shape, false, sh ? J.EActivation_Activate : J.EActivation_DontActivate); },
    wake(h) { B.ActivateBody(h.id); }, sleep(h) { B.DeactivateBody(h.id); },
    /** Set down for good: nothing moves it any more, what comes against it stops there. */
    set(h) { B.SetLinearVelocity(h.id, V([0, 0, 0])); B.SetAngularVelocity(h.id, V([0, 0, 0])); B.SetMotionType(h.id, J.EMotionType_Kinematic, J.EActivation_DontActivate); },
    /** Carried (on): moved by carry() alone, it pushes and is not pushed; off: a thing with its weight again, asleep unless `wake`. */
    hold(h, on, wake = false) { B.SetObjectLayer(h.id, on ? HELD : MOVING); B.SetMotionType(h.id, on ? J.EMotionType_Kinematic : J.EMotionType_Dynamic, on || wake ? J.EActivation_Activate : J.EActivation_DontActivate); h.held = on; if (!on && !wake) { B.SetLinearVelocity(h.id, V([0, 0, 0])); B.SetAngularVelocity(h.id, V([0, 0, 0])); B.DeactivateBody(h.id); } },
    carry(h, p, rot, dt) { for (let i = 0; i < 3; i++) h.p[i] = p[i]; for (let i = 0; i < 4; i++) h.q[i] = rot[i]; B.MoveKinematic(h.id, R(p), Q(rot), dt); },
    /** Kinetic and potential energy (J) of a body. */
    energy(h, g0 = 0) {
      const a = xyz(h.body.GetLinearVelocity()), y = h.body.GetCenterOfMassPosition().GetY(), o = xyz(h.body.GetInverseInertia().Inversed3x3().Multiply3x3(h.body.GetAngularVelocity())), u = xyz(h.body.GetAngularVelocity());
      return 0.5 * h.kg * (a[0] ** 2 + a[1] ** 2 + a[2] ** 2) + 0.5 * (u[0] * o[0] + u[1] * o[1] + u[2] * o[2]) + h.kg * gravity * (y - g0);
    },
    step(dt = STEP) { jolt.Step(dt, 1); },
    dispose() { if (over) return; over = true; for (const h of [...all]) drop(h); for (const s of shapes.values()) s.Release(); shapes.clear(); folk.Release(); for (const x of [v, v2, r, q]) J.destroy(x); J.destroy(jolt); },
    /** It broke (out of memory, a trap): nothing is asked of it any more, whoever still holds its bodies can let them go. */
    kill() { over = true; all.clear(); for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(api))) if (typeof d.value === "function") api[k] = () => null; },
  };
  return api;
}
