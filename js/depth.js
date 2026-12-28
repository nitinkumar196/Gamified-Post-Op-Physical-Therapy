// 3D joint angles.
// A flat picture distorts an angle when the limb points partly towards the
// camera (foreshortening). The pose model also estimates each joint's position
// in metres, including depth, so the angle can be taken in 3D instead.
// That depth is a guess from a single camera and is noisier than the picture,
// so it is only used as far as the patient is turned away from the ideal view.
// Pure logic, no DOM, so it can be unit-tested.
import { DEPTH } from './config.js';

const DEG = 180 / Math.PI;
const vec = (a, b) => [b.x - a.x, b.y - a.y, b.z - a.z];
const norm = (v) => Math.hypot(...v);

/** Angle ABC at vertex B in 3D, in degrees (0–180). */
export function angle3D(a, b, c) {
  const u = vec(b, a), v = vec(b, c);
  const m = norm(u) * norm(v);
  if (!m) return NaN;
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / m;
  return DEG * Math.acos(Math.max(-1, Math.min(1, cos)));
}

/**
 * How far the patient is turned away from the view an exercise needs, in
 * degrees: 0 = ideal, 90 = completely wrong way round. Uses the left–right
 * lines through the hips and shoulders: side-on they point along the depth
 * axis, face-on they lie flat in the picture.
 * world: 33 points {x, y, z} in metres; front: true for front-view exercises.
 */
export function bodyTurn(world, front = false) {
  if (!world) return null;
  let flat = 0, deep = 0;
  for (const [l, r] of [[23, 24], [11, 12]]) {
    const [x, y, z] = vec(world[l], world[r]);
    flat += Math.hypot(x, y);
    deep += Math.abs(z);
  }
  if (Math.hypot(flat, deep) < 0.1) return null; // points collapsed together: no usable direction
  return DEG * (front ? Math.atan2(deep, flat) : Math.atan2(flat, deep));
}

/** Share of the 3D angle to use: 0 near the ideal view, rising smoothly to 1. */
export function depthWeight(turn) {
  if (!Number.isFinite(turn)) return 0;
  const k = Math.max(0, Math.min(1, (turn - DEPTH.from) / (DEPTH.full - DEPTH.from)));
  return k * k * (3 - 2 * k);
}

/** Blend the picture angle and the 3D angle: (1 − w)·flat + w·deep. */
export function blendAngle(flat, deep, turn) {
  const w = Number.isFinite(deep) ? depthWeight(turn) : 0;
  return { value: w ? (1 - w) * flat + w * deep : flat, w };
}
