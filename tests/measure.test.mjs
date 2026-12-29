// Run with:  node --test "tests/*.test.mjs"
// Learning where the patient starts from, and shortcuts that must not count as a rep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES } from '../js/exercises.js';
import { Measure, StartPosition } from '../js/measure.js';
import { limitDepth, planeAngle } from '../js/depth.js';
import { DEFAULT_PROTOCOL, START } from '../js/config.js';
import { counterFor } from './drive.mjs';

const ids = Object.keys(EXERCISES);

/** A measured value moving through [value, ms] steps, straight into the counter. */
function follow(id, easier, steps) {
  const def = { ...EXERCISES[id], angle: null, switchBy: null, pickSide: () => 0 };
  let value = steps[0][0];
  def.metric = () => value;
  const c = counterFor(id, easier), m = new Measure(def, c), ev = [];
  const pts = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 1 }));
  let t = 0, from = value;
  for (const [to, ms] of steps) {
    for (let k = 33; k <= ms; k += 33, t += 33) {
      value = from + ((to - from) * k) / ms;
      m.pick(pts);
      ev.push(...m.count(m.read(pts, null, t), t).map((e) => e.type));
    }
    from = to;
  }
  return { ev, c };
}
const REST = { kneeExtension: 92, miniSquat: 176, sitToStand: 90, heelSlide: 172, slr: 0, hipAbduction: 3, shoulderFlexion: 15,
  shoulderAbduction: 15, elbowFlexion: 168, bridge: 128, calfRaise: 2, balance: 0 };

for (const id of ids) {
  const p = DEFAULT_PROTOCOL.exercises[id];
  for (const easier of [false, true]) {
    const target = (easier ? p.easierTarget : p.target) + (EXERCISES[id].fromStart ? REST[id] : 0);
    const level = easier ? 'easier' : 'normal';
    test(`${id}, ${level}: touching the target and going straight back is not a rep, holding it is`, () => {
      const r = REST[id], hold = 1000 * (easier ? p.easierHoldSec : p.holdSec);
      const touch = follow(id, easier, [[r, 2000], [target, 1000], [target, Math.min(300, hold / 3)], [r, 400], [r, 6000]]);
      assert.ok(!touch.ev.includes('rep'), touch.ev.join());
      const held = follow(id, easier, [[r, 2000], [target, 1000], [target, hold + 500], [r, 1000], [r, 1000]]);
      assert.equal(held.ev.filter((e) => e === 'rep').length, 1, held.ev.join());
    });
    test(`${id}, ${level}: a hold always breaks before the limb is back at rest`, () => {
      const c = counterFor(id, easier);
      assert.ok(c.restN < c.startN && c.startN < c.holdN && c.holdN < c.reachN && c.reachN < c.targetN);
      c.restAt = c.n(c.restN + START.restShare * (c.targetN - c.restN)); // the stiffest start allowed
      assert.ok(c.startN < c.holdN && c.holdN < c.reachN);
      if (EXERCISES[id].fromStart) assert.ok(Math.min(EXERCISES[id].fromStart, START.maxShare * c.target) < c.reachN, 'a crooked start must not reach the target');
    });
  }
  test(`${id}: resting short of the usual position still finishes reps`, () => {
    const c = counterFor(id), start = c.n(c.restN + 0.2 * (c.targetN - c.restN));
    const goal = EXERCISES[id].fromStart ? start + p.target : p.target;
    const { ev } = follow(id, false, [[start, 2000], ...Array(3).fill([[goal, 1200], [goal, 1000 * p.holdSec + 500], [start, 1200], [start, 300]]).flat()]);
    assert.equal(ev.filter((e) => e === 'rep').length, 3, `resting at ${start}: ${ev.join()}`);
  });
  test(`${id}: a rep doesn't hang if the limb comes to rest somewhere else`, () => {
    const c = counterFor(id), r = REST[id], end = EXERCISES[id].fromStart ? 0.9 * EXERCISES[id].fromStart : c.n(c.restN + 0.2 * (c.targetN - c.restN));
    const goal = (from) => (EXERCISES[id].fromStart ? from + p.target : p.target), hold = 1000 * p.holdSec + 500;
    const { ev } = follow(id, false, [[r, 2000], [goal(r), 1200], [goal(r), hold], [end, 1200], [end, 3000], [goal(end), 1200], [goal(end), hold], [end, 1200], [end, 2000]]);
    assert.equal(ev.filter((e) => e === 'rep').length, 2, ev.join());
  });
}

// ───────── 3D ─────────

test('a straight limb reads straight however far the patient is turned', () => {
  for (const turn of [0, 30, 45, 60, 90, null]) {
    assert.ok(Math.abs(planeAngle({ x: 0, y: 0 }, { x: 40, y: 100 }, { x: 80, y: 200 }, turn) - 180) < 0.01);
  }
  assert.equal(limitDepth(154, 180), 172);
  assert.equal(limitDepth(176, 180), 176);
  assert.ok(Number.isNaN(limitDepth(NaN, 180)));
});

// ───────── Learning the start ─────────

test('the starting position follows a limb held still, not one moving slowly', () => {
  const s = new StartPosition();
  for (let t = 0; t < 2000; t += 33) s.learn(5, t);
  assert.ok(Math.abs(s.value - 5) < 0.01);
  for (let t = 2000; t < 4000; t += 33) s.learn(5 + ((t - 2000) / 1000) * 4, t); // 4° a second
  assert.ok(s.value < 6, `a slow lift moved the start to ${s.value}`);
  for (let t = 4000; t < 8000; t += 33) s.learn(8, t);
  assert.ok(Math.abs(s.value - 8) < 0.1);
});
