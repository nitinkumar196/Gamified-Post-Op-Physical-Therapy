// Estimated joint load (quasi-static inverse dynamics).
//
// At each joint, gravity on the body parts it carries has a turning effect:
//   torque = Σ mass · g · horizontal distance from the joint
// Masses and centres of mass come from standard body-segment tables (Winter,
// Biomechanics and Motor Control of Human Movement); distances come from the
// pose model's 3D points in metres.
//
// What this is not: it is not stress inside bone or cartilage, and it leaves
// out the force of moving quickly, muscles working against each other, and any
// weight taken by a chair or counter being held. It never changes a target.
// Pure logic, no DOM, so it can be unit-tested.
import { IDX } from './exercises.js';

const G = 9.81;
// Share of body mass, and where its centre lies from the nearer joint (0–1).
const THIGH = { m: 0.100, com: 0.433 };
const SHANK = { m: 0.0465, com: 0.433 };
const SHANK_FOOT = { m: 0.061, com: 0.606 };
const UPPER_ARM = { m: 0.028, com: 0.436 };
const FOREARM_HAND = { m: 0.022, com: 0.682 };
const HAT = { m: 0.678, com: 0.626 }; // head, arms and trunk, measured hip → shoulder

const LEG = [{ joint: 'hip', to: 'knee', ...THIGH }, { joint: 'knee', to: 'ankle', ...SHANK_FOOT }];
const ARM = [{ joint: 'shoulder', to: 'elbow', ...UPPER_ARM }, { joint: 'elbow', to: 'wrist', ...FOREARM_HAND }];

// When standing, what counts as "red", in N·m per kg of body mass. Our own
// display scale, not a medical limit.
const FULL_SCALE = {
  hip: 0.6, knee: 0.6, ankle: 0.8,
  oneLegHip: 1.2,
};

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const mid = (a, b) => lerp(a, b, 0.5);
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/**
 * Horizontal direction the exercise happens in: forwards for a side view,
 * sideways for a front view. Distances are measured along it, so the width of
 * the hips isn't mistaken for load when the patient is turned. Depth is a
 * noisy guess, so the direction follows it only as far as they are turned.
 */
function exerciseAxis(P, front, depth) {
  let x = 0, z = 0; // left → right line through the hips and shoulders
  for (const [l, r] of [IDX.hip, IDX.shoulder]) { x += P[r].x - P[l].x; z += P[r].z - P[l].z; }
  let u = front ? [x, z] : [z, -x];
  const n = Math.hypot(...u);
  if (!depth || !n) return [1, 0];
  u = u.map((v) => (v / n) * (Math.sign(u[0]) || 1));
  const mix = [1 - depth + depth * u[0], depth * u[1]];
  const m = Math.hypot(...mix);
  return mix.map((v) => v / m);
}

/** Signed turning effect about a joint of [{ m, at }], per kg of body mass. */
const moment = (parts, joint, axis) =>
  G * parts.reduce((sum, p) => sum + p.m * ((p.at.x - joint.x) * axis[0] + (p.at.z - joint.z) * axis[1]), 0);

/** A limb held up freely: each joint carries everything beyond it. */
function openChain(chain, P, side, axis) {
  const at = (name) => P[IDX[name][side]];
  const joints = [], limbs = [];
  const parts = chain.map((c) => ({ m: c.m, at: lerp(at(c.joint), at(c.to), c.com) }));
  chain.forEach((c, i) => {
    const perKg = moment(parts.slice(i), at(c.joint), axis);
    // Full scale: the same limb held out straight and level, the hardest position.
    let reach = 0, most = 0;
    for (const d of chain.slice(i)) {
      const l = dist(at(d.joint), at(d.to));
      most += d.m * G * (reach + d.com * l);
      reach += l;
    }
    joints.push({ name: c.joint, at: IDX[c.joint][side], perKg: Math.abs(perKg), share: Math.abs(perKg) / (most || 1) });
  });
  chain.forEach((c, i) => {
    limbs.push({ a: IDX[c.joint][side], b: IDX[c.to][side], from: joints[i].share, to: joints[i + 1]?.share ?? 0, curve: 2 });
  });
  return { joints, limbs };
}

const trunk = (P) => lerp(mid(P[IDX.hip[0]], P[IDX.hip[1]]), mid(P[IDX.shoulder[0]], P[IDX.shoulder[1]]), HAT.com);

/** One of two legs carrying the body: each joint carries half of everything above it. */
function standingLeg(P, side, axis, { toes } = {}) {
  const at = (name) => P[IDX[name][side]];
  const above = [{ m: HAT.m / 2, at: trunk(P) }];
  const thigh = { m: THIGH.m, at: lerp(at('hip'), at('knee'), THIGH.com) };
  const shank = { m: SHANK.m, at: lerp(at('knee'), at('ankle'), SHANK.com) };
  const signed = {
    hip: moment(above, at('hip'), axis),
    knee: moment([...above, thigh], at('knee'), axis),
    ankle: moment([...above, thigh, shank], at('ankle'), axis),
  };
  // The floor can only push back within the foot, so the ankle can't carry more
  // than that. Leaning past the toes means a hand is holding on.
  const most = Math.max(...['toe', 'heel'].map((k) => Math.abs(moment([{ m: 0.5, at: at(k) }], at('ankle'), axis))));
  signed.ankle = Math.max(-most, Math.min(most, signed.ankle));
  // Up on the toes, the floor pushes at the ball of the foot, in front of the ankle.
  if (toes) signed.ankle = moment([{ m: 0.5, at: at('toe') }], at('ankle'), axis);
  const s = (name) => signed[name] / FULL_SCALE[name];
  return {
    joints: ['hip', 'knee', 'ankle'].map((name) => ({ name, at: IDX[name][side], perKg: Math.abs(signed[name]), share: Math.abs(s(name)) })),
    limbs: [
      { a: IDX.hip[side], b: IDX.knee[side], from: s('hip'), to: s('knee'), curve: 1 },
      { a: IDX.knee[side], b: IDX.ankle[side], from: s('knee'), to: s('ankle'), curve: 1 },
    ],
  };
}

/**
 * Standing on one leg, seen from the front: the muscles beside that hip hold up
 * the trunk and the other leg. Further down, a balanced body sits over its foot,
 * so the sideways load fades; whatever a hand on the counter takes is unknown.
 */
function oneLegHip(P, side, axis) {
  const o = 1 - side, at = (name, s) => P[IDX[name][s]];
  const perKg = Math.abs(moment([
    { m: HAT.m, at: trunk(P) },
    { m: THIGH.m, at: lerp(at('hip', o), at('knee', o), THIGH.com) },
    { m: SHANK_FOOT.m, at: lerp(at('knee', o), at('ankle', o), SHANK_FOOT.com) },
  ], at('hip', side), axis));
  const share = perKg / FULL_SCALE.oneLegHip;
  return {
    joints: [{ name: 'hip', at: IDX.hip[side], perKg, share }],
    limbs: [{ a: IDX.hip[side], b: IDX.knee[side], from: share, to: 0, curve: 2 }],
  };
}

/**
 * Loads for the current posture, or null where they can't be estimated.
 * mode: the exercise's load setting; world: 33 points in metres; side: working side;
 * kg: body weight; depth: 0–1, how far to trust z; front: true for front-view
 * exercises; moving: false while at rest.
 * Returns { joints: [{ name, at, nm, share }], limbs: [{ a, b, from, to, curve }], peak }.
 * at/a/b are landmark indices; share is 0 (none) to 1 (full scale) and can exceed 1.
 */
export function jointLoads(mode, { world, side, kg, depth = 0, front = false, moving = true }) {
  if (!mode || !world) return null;
  const merge = (...r) => ({ joints: r.flatMap((x) => x.joints), limbs: r.flatMap((x) => x.limbs) });
  const axis = exerciseAxis(world, front, depth);
  const bothLegs = (o) => merge(standingLeg(world, 0, axis, o), standingLeg(world, 1, axis, o));
  let out;
  switch (mode) {
    case 'arm': out = openChain(ARM, world, side, axis); break;
    case 'leg': out = openChain(LEG, world, side, axis); break;
    case 'shank': out = openChain(LEG.slice(1), world, side, axis); break; // the chair holds the thigh
    case 'chair': out = moving ? bothLegs() : null; break;                  // seated: the chair takes the weight
    case 'stance': out = bothLegs(); break;
    case 'toes': out = bothLegs({ toes: moving }); break;
    case 'oneLeg':
      out = moving ? merge(oneLegHip(world, 1 - side, axis), openChain(LEG, world, side, axis)) : null; // on two feet, little sideways load
      break;
  }
  if (!out || out.joints.some((j) => !Number.isFinite(j.perKg))) return null;
  const joints = out.joints.map(({ perKg, ...j }) => ({ ...j, nm: perKg * kg }));
  // Name the hardest-working joint; if two are close, the one carrying more.
  const near = Math.max(...joints.map((j) => j.share)) - 0.1;
  const peak = joints.filter((j) => j.share >= near).reduce((a, b) => (b.nm > a.nm ? b : a));
  return { joints, limbs: out.limbs, peak };
}

/** Load part-way along a limb (u = 0 at a, 1 at b), 0–1. A free limb's load fades to nothing at its end. */
export function loadAlong(limb, u) {
  const v = limb.curve === 2 ? limb.to + (limb.from - limb.to) * (1 - u) ** 2 : limb.from + (limb.to - limb.from) * u;
  return Math.min(1, Math.abs(v));
}
