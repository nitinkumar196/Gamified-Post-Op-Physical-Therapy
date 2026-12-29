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

/** How much wider the picture must be made to undo the turn. */
export const unsquash = (turn) => 1 / Math.cos(Math.min(Number.isFinite(turn) ? turn : 0, DEPTH.warn) / DEG);

/**
 * The angle ABC the picture implies once the turn is allowed for. These movements
 * stay in one plane of the body, and turning squashes that plane sideways by
 * cos(turn), so stretching the picture back undoes it. Depth isn't used at all,
 * so a straight limb always reads straight.
 */
export function planeAngle(a, b, c, turn) {
  const k = unsquash(turn);
  const p = (q) => ({ x: q.x * k, y: q.y, z: 0 });
  return angle3D(p(a), p(b), p(c));
}

/** Keep the 3D angle close to what the picture implies: its depth is a guess and can be well off. */
export function limitDepth(deep, plane) {
  if (!Number.isFinite(deep) || !Number.isFinite(plane)) return deep;
  return Math.max(plane - DEPTH.trust, Math.min(plane + DEPTH.trust, deep));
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

/**
 * Angle at the middle joint of an arm, using depth only as far as the picture
 * allows it. How far the body is turned says little about an arm, which can
 * point anywhere: with the arm held out sideways to the camera the picture is
 * exact, even though the patient isn't side-on. The picture itself tells the
 * two apart, because a segment pointing towards the camera looks shorter:
 *
 *   possible depth = sqrt(full length² − length seen²)
 *
 * The full length is the longest the segment has looked lately.
 */
export class ArmDepth {
  constructor() { this.reset(); }
  reset() { this.full = null; this.t = null; }

  /** flat: three joints {x, y} in pixels; world: the same joints in metres. */
  angle(flat, world, t) {
    const seg = (p, i) => ({ x: p[i + 1].x - p[i].x, y: p[i + 1].y - p[i].y });
    const seen = [0, 1].map((i) => { const s = seg(flat, i); return Math.hypot(s.x, s.y); });
    const keep = this.t == null ? 1 : Math.max(0, 1 - DEPTH.forget * (t - this.t) / 1000);
    this.full = seen.map((l, i) => Math.max(l, (this.full?.[i] ?? 0) * keep));
    this.t = t;

    const p = [{ x: 0, y: 0, z: 0 }];
    for (const i of [0, 1]) {
      const full = DEPTH.spare * Math.max(this.full[i], DEPTH.proportion * this.full[1 - i]);
      const possible = Math.sqrt(Math.max(0, full * full - seen[i] * seen[i]));
      const w = seg(world, i), across = Math.hypot(w.x, w.y);
      const dz = world[i + 1].z - world[i].z;
      const claimed = across > 0 ? Math.abs(dz) * seen[i] / across : Infinity; // metres → pixels
      const s = seg(flat, i);
      p.push({ x: p[i].x + s.x, y: p[i].y + s.y, z: p[i].z + Math.sign(dz) * Math.min(claimed, possible) });
    }
    return angle3D(...p);
  }
}
