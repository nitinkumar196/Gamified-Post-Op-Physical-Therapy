// Run with:  node --test "tests/*.test.mjs"
// 3D angles: turning the demo patient must not change the measured angle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { angle3D, bodyTurn, depthWeight, blendAngle } from '../js/depth.js';
import { Simulator } from '../js/sim.js';
import { EXERCISES, jointsFor } from '../js/exercises.js';

const front = (def) => ['standingFront', 'upperFront'].includes(def.posture);
const measure = (def, frame) => {
  const flat = def.metric(jointsFor(frame.landmarks.map((p) => ({ x: p.x * 1280, y: p.y * 720, v: p.visibility })), 1));
  const w = jointsFor(frame.world, 1);
  const deep = angle3D(...def.angle.map((k) => w[k]));
  const turn = bodyTurn(frame.world, front(def));
  return { flat, deep, turn, used: blendAngle(flat, deep, turn).value };
};

test('worked example: a 135° knee turned by 45° reads 125° flat but 135° in 3D', () => {
  const h = { x: -2.828, y: 0, z: -2.828 }, k = { x: 0, y: 0, z: 0 }, a = { x: 2.121, y: 3, z: 2.121 };
  const flatten = (p) => ({ ...p, z: 0 });
  assert.ok(Math.abs(angle3D(h, k, a) - 135) < 0.1);
  assert.ok(Math.abs(angle3D(flatten(h), k, flatten(a)) - 125.3) < 0.1);
});

test('depth is ignored near the ideal view and fully used when well turned', () => {
  assert.equal(depthWeight(0), 0);
  assert.equal(depthWeight(20), 0);
  assert.equal(depthWeight(45), 1);
  assert.equal(depthWeight(null), 0);
  assert.equal(blendAngle(120, NaN, 90).value, 120, 'no usable 3D angle: keep the flat one');
});

for (const def of Object.values(EXERCISES).filter((d) => d.angle)) {
  test(`${def.name}: 45° off, the 3D angle stays right throughout the movement`, () => {
    const straight = new Simulator(), turned = new Simulator();
    for (const s of [straight, turned]) { s.setExercise(def.id); s.start(); }
    turned.setTurn(45);
    let flatError = 0;
    for (let ms = 0; ms < 8000; ms += 100) {
      const truth = measure(def, straight.frame(straight.t0 + ms));
      const got = measure(def, turned.frame(turned.t0 + ms));
      assert.ok(Math.abs(got.turn - 45) < 4, `turn read as ${got.turn}`);
      assert.ok(truth.turn < 10);
      assert.ok(Math.abs(got.used - truth.flat) < 1.5, `${ms} ms: ${got.used} vs ${truth.flat}`);
      flatError = Math.max(flatError, Math.abs(got.flat - truth.flat));
    }
    assert.ok(flatError > 5, `the flat angle should have been visibly wrong, but was only ${flatError}° out`);
  });
}
