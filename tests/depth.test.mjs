// Run with:  node --test "tests/*.test.mjs"
// 3D angles: turning the demo patient must not change the measured angle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { angle3D, ArmDepth, bodyTurn, depthWeight, blendAngle } from '../js/depth.js';
import { Simulator } from '../js/sim.js';
import { EXERCISES, jointsFor } from '../js/exercises.js';

const front = (def) => ['standingFront', 'upperFront'].includes(def.posture);
const measure = (def, frame, arm, t) => {
  const j = jointsFor(frame.landmarks.map((p) => ({ x: p.x * 1280, y: p.y * 720, v: p.visibility })), 1);
  const flat = def.metric(j);
  const w = jointsFor(frame.world, 1);
  const at = (joints) => def.angle.map((k) => joints[k]);
  const deep = def.freeArm ? arm.angle(at(j), at(w), t) : angle3D(...at(w));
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
    const arms = [new ArmDepth(), new ArmDepth()];
    let flatError = 0;
    for (let ms = 0; ms < 8000; ms += 100) {
      const truth = measure(def, straight.frame(straight.t0 + ms), arms[0], ms);
      const got = measure(def, turned.frame(turned.t0 + ms), arms[1], ms);
      assert.ok(Math.abs(got.turn - 45) < 4, `turn read as ${got.turn}`);
      assert.ok(truth.turn < 10);
      assert.ok(Math.abs(got.used - truth.flat) < 1.5, `${ms} ms: ${got.used} vs ${truth.flat}`);
      flatError = Math.max(flatError, Math.abs(got.flat - truth.flat));
    }
    assert.ok(flatError > 5, `the flat angle should have been visibly wrong, but was only ${flatError}° out`);
  });
}

// From a real recording: facing the camera with the arm held out sideways and the
// elbow folded, the model invented depth and the 3D angle stuck near 85°.
const segment = (from, len, deg, z = 0) => ({ x: from.x + len * Math.cos(deg / 57.2958), y: from.y + len * Math.sin(deg / 57.2958), z });
const armOut = (bend) => {
  const s = { x: 400, y: 300, z: 0 }, e = segment(s, 180, 145), w = segment(e, 168, 145 + 180 - bend);
  return [s, e, w];
};
const inMetres = (p, z) => p.map((q, i) => ({ x: q.x / 1000, y: q.y / 1000, z: z[i] }));

test('an arm held out flat to the camera: invented depth cannot hide a full bend', () => {
  const arm = new ArmDepth();
  let got;
  for (let bend = 170, t = 0; bend >= 15; bend -= 5, t += 50) {
    const p = armOut(bend), claimed = inMetres(p, [0, -0.15, -0.29]);
    if (bend === 15) assert.ok(angle3D(...claimed) > 70, 'the raw depth should reproduce the fault');
    got = arm.angle(p, claimed, t);
    if (bend >= 160) assert.ok(got > 150, `a straight arm must still count as rest, got ${got}`);
  }
  assert.ok(got < 60, `folded to 15°, read as ${got}`);
});

test('a forearm that really points at the camera still gets its depth', () => {
  const arm = new ArmDepth();
  const down = [{ x: 0, y: 0 }, { x: 0, y: 180 }, { x: 0, y: 350 }];
  arm.angle(down, inMetres(down, [0, 0, 0]), 0);
  const bent = [{ x: 0, y: 0 }, { x: 0, y: 180 }, { x: 0, y: 182 }]; // 90°, seen end-on
  assert.ok(Math.abs(arm.angle(bent, inMetres(bent, [0, 0, -0.17]), 500) - 90) < 3);
});
