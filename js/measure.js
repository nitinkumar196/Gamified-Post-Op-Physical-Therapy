// Turns tracked joints into the one number each exercise is counted on, and
// feeds it to the rep counter. The app and the tests both run this file.
// - picks the working side
// - measures the angle, corrected with depth as far as the patient is turned
// - learns where the patient starts from, so a tilted phone, a wide stance or
//   a stiff joint doesn't stop reps from counting
// Pure logic, no DOM, so it can be unit-tested.
import { START, TRACKING } from './config.js';
import { ArmDepth, angle3D, blendAngle, bodyTurn, limitDepth, planeAngle, unsquash } from './depth.js';
import { jointsFor, pickSide } from './exercises.js';
import { Smoother } from './geometry.js';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mean = (a) => a.reduce((s, q) => s + q.x, 0) / a.length;

export const isFrontView = (def) => def.posture === 'standingFront' || def.posture === 'upperFront';

/** The angle a limb rests at. Only learned while it is held still, so a slow lift isn't mistaken for it. */
export class StartPosition {
  constructor() { this.value = null; this.recent = []; this.stillSince = null; }

  /** Note where the limb is, without learning from it. */
  watch(x, t) {
    if (!Number.isFinite(x)) return;
    const q = this.recent;
    if (q.length && t - q.at(-1).t > START.windowMs / 2) { q.length = 0; this.stillSince = null; } // out of view for a while
    q.push({ x, t });
    while (t - q[0].t > START.windowMs) q.shift();
    const half = q.findIndex((p) => p.t >= t - START.windowMs / 2);
    const xs = q.map((p) => p.x);
    const still = t - q[0].t > 0.8 * START.windowMs && half > 0 &&
      Math.abs(mean(q.slice(half)) - mean(q.slice(0, half))) < START.drift &&
      Math.max(...xs) - Math.min(...xs) < START.wobble;
    if (!still) this.stillSince = null;
    else this.stillSince ??= q[0].t;
  }

  learn(x, t) {
    if (!Number.isFinite(x)) return;
    const dt = this.recent.length ? t - this.recent.at(-1).t : 0;
    this.watch(x, t);
    if (this.value == null) this.value = x;
    else if (this.stillSince != null) this.value += (1 - Math.exp(-dt / START.tauMs)) * (mean(this.recent) - this.value);
  }

  stillFor(t) { return this.stillSince == null ? 0 : t - this.stillSince; }
}

const newSide = () => ({ smoother: new Smoother(120), arm: new ArmDepth(), start: new StartPosition(), lift: null });

export class Measure {
  constructor(def, counter, fixedSide = null) {
    Object.assign(this, { def, counter, fixedSide });
    this.reset();
  }

  reset() {
    this.side = this.fixedSide;
    this.sides = [newSide(), newSide()];
    this.turn = new Smoother(500); // how far the patient is turned from the ideal view
  }

  get resting() { return this.counter.state === 'rest'; }

  /** Which side is working. Only changes between reps. */
  pick(pts) {
    if (this.fixedSide != null || !this.resting) return this.side;
    const { def, side, sides } = this;
    if (def.switchBy != null) {
      // Whichever leg has moved further from where it started.
      const other = 1 - (side ?? 0);
      this.side = (sides[other].lift ?? 0) > (sides[1 - other].lift ?? 0) + def.switchBy ? other : 1 - other;
      return this.side;
    }
    const next = def.pickSide ? def.pickSide(jointsFor(pts, 0), jointsFor(pts, 1), side) : pickSide(pts, side);
    if (next !== side) { this.sides[next] = newSide(); this.side = next; }
    return this.side;
  }

  visible(j) { return this.def.required.every((k) => j[k] && j[k].v >= TRACKING.minVisibility); }

  /**
   * Measure one frame. world: joints in metres, or null.
   * m: smoothed value to count on, value: the same unsmoothed, start: where it is counted from.
   */
  read(pts, world, t) {
    const turn = this.turn.next(world ? bodyTurn(world, isFrontView(this.def)) : null, t);
    const r = this.#readSide(this.side, pts, world, turn, t);
    if (this.resting) {
      if (this.def.switchBy != null && this.fixedSide == null) {
        const other = 1 - this.side;
        if (this.visible(jointsFor(pts, other))) this.#readSide(other, pts, world, turn, t);
      }
      if (!this.def.fromStart) this.counter.restAt = this.#restLimit(this.sides[this.side].start.value);
    }
    return { ...r, turn };
  }

  #readSide(side, pts, world, turn, t) {
    const { def } = this, s = this.sides[side];
    const j = jointsFor(pts, side), flat = def.metric(j);
    let raw = flat, weight = 0, deep = null;
    if (def.angle && world) {
      const at = (joints) => def.angle.map((k) => joints[k]);
      const p2 = at(j), p3 = at(jointsFor(world, side));
      deep = def.freeArm ? s.arm.angle(p2, p3, t) : limitDepth(angle3D(...p3), planeAngle(...p2, turn));
      ({ value: raw, w: weight } = blendAngle(flat, deep, turn));
    } else if (def.unsquash) {
      const k = unsquash(turn);
      const wide = Object.fromEntries(Object.entries(j).map(([name, p]) => [name, p && { ...p, x: p.x * k }]));
      raw = blendAngle(flat, def.metric(wide), turn).value;
    }
    const smooth = s.smoother.next(raw, t);
    if (this.resting) s.start.learn(smooth, t);
    else s.start.watch(smooth, t);
    const start = def.fromStart ? clamp(s.start.value ?? 0, -this.#startLimit, this.#startLimit) : 0;
    s.lift = smooth - start;
    return { m: s.lift, value: raw - start, flat, deep, weight, start, raw: smooth };
  }

  /** How far off zero a starting position may be: never enough to reach the target by itself. */
  get #startLimit() { return Math.min(this.def.fromStart, START.maxShare * this.counter.target); }

  #restCap() {
    const c = this.counter, rest = c.n(this.def.restAt);
    return rest + START.restShare * (c.targetN - rest);
  }

  /** Joints that can't get all the way back to the usual resting angle rest a little beyond their own start. */
  #restLimit(start) {
    const c = this.counter;
    if (!Number.isFinite(start)) return this.def.restAt;
    return c.n(Math.max(c.n(this.def.restAt), Math.min(this.#restCap(), c.n(start) + START.margin)));
  }

  /** Count this frame. Returns the rep counter's events. */
  count(r, t, faults = []) {
    const c = this.counter, { start } = this.sides[this.side];
    const events = c.update(r.m, t, faults);
    // The limb has come down and stayed still, but not quite where it began (a foot
    // put down a little further forward, say). That is the new resting position.
    const wait = { returning: START.settleMs, moving: START.stuckMs }[c.state];
    const canRest = this.def.fromStart ? Math.abs(r.raw) <= this.#startLimit : c.n(r.raw) + START.margin / 2 <= this.#restCap();
    if (wait && canRest && start.stillFor(t) >= wait && c.n(r.m) < c.holdN) {
      start.value = r.raw;
      events.push(c.settle(t));
    }
    return events;
  }
}
