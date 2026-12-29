// Runs a demo patient through the same steps as the app (smoothing, measuring,
// form rules, rep counting), with optional real-life trouble added.
import { Simulator } from '../js/sim.js';
import { EXERCISES, jointsFor } from '../js/exercises.js';
import { LandmarkSmoother } from '../js/filters.js';
import { Measure } from '../js/measure.js';
import { RepCounter } from '../js/repCounter.js';
import { DEFAULT_PROTOCOL, TRACKING } from '../js/config.js';

export const W = 1280, H = 720;
export const toPts = (lm) => lm.map((p) => ({ x: p.x * W, y: p.y * H, v: p.visibility }));

export function counterFor(id, easier = false) {
  const def = EXERCISES[id], p = DEFAULT_PROTOCOL.exercises[id];
  return new RepCounter({
    direction: def.direction, restAt: def.restAt, target: easier ? p.easierTarget : p.target,
    holdMs: 1000 * (easier ? p.easierHoldSec : p.holdSec),
    reach: TRACKING.reachSlack, tolerance: TRACKING.holdSlack, minAttempt: def.minAttempt ?? 12,
  });
}

/** Repeatable random numbers, roughly normal with spread 1. */
export function noiseSource(seed = 7) {
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => (next() + next() + next() + next() - 2) * 1.73;
}

/**
 * easier: the easier level · setup: hold still first, as in the set-up check
 * turn: body turned (degrees) · roll: phone tilted (degrees) · jitter: tracking noise (pixels)
 * side: fixed operated side · mirror: facing the other way
 * edit(landmarks, world, ms): move joints about. World points are in metres.
 */
export function drive(id, { easier, setup = true, turn = 0, roll = 0, jitter = 0, side = null, mirror, edit, ms: length = 45000 } = {}) {
  const def = EXERCISES[id], counter = counterFor(id, easier);
  const measure = new Measure(def, counter, side);
  const lms = new LandmarkSmoother(), worlds = new LandmarkSmoother({ depth: { minCutoff: 1, beta: 2 } });
  const sim = new Simulator(), g = noiseSource();
  sim.setExercise(id);
  sim.start();
  sim.setTurn(turn);
  const events = [], faults = new Set(), values = [], sides = new Set();
  const cos = Math.cos(roll / 57.2958), sin = Math.sin(roll / 57.2958);
  for (let ms = setup ? -1500 : 0; ms < length; ms += 33) {
    const t = sim.t0 + ms, frame = sim.frame(sim.t0 + Math.max(0, ms));
    let lm = frame.landmarks.map((p) => ({ ...p })), world = frame.world.map((p) => ({ ...p }));
    edit?.(lm, world, ms);
    if (mirror) {
      const swap = (a, x) => a.map((_, i) => { const p = a[i > 10 ? (i % 2 ? i + 1 : i - 1) : i]; return { ...p, x: x(p.x) }; });
      lm = swap(lm, (x) => 1 - x);
      world = swap(world, (x) => -x);
    }
    lm = lm.map((p) => {
      const x = (p.x - 0.5) * W, y = (p.y - 0.5) * H;
      return { ...p, x: (x * cos - y * sin + jitter * g()) / W + 0.5, y: (x * sin + y * cos + jitter * g()) / H + 0.5 };
    });
    const pts = toPts(lms.update(lm, t)), w = worlds.update(world, t);
    const s = measure.pick(pts), j = jointsFor(pts, s);
    const r = measure.read(pts, w, t);
    if (ms < 0) continue;
    const f = counter.state === 'rest' ? [] : def.checks(j).map((x) => x.key);
    f.forEach((k) => faults.add(k));
    values.push(r.m);
    if (counter.state !== 'rest') sides.add(s);
    events.push(...measure.count(r, t, f).map((e) => ({ ...e, ms })));
  }
  const count = (type) => events.filter((e) => e.type === type).length;
  return { events, reps: count('rep'), partials: count('partial'), faults, values, sides, counter };
}
