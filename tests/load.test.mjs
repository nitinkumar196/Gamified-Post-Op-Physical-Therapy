// Run with:  node --test "tests/*.test.mjs"
// Joint loads against hand calculations and against how a body really behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jointLoads, loadAlong } from '../js/load.js';
import { Simulator } from '../js/sim.js';
import { EXERCISES } from '../js/exercises.js';

const KG = 70, G = 9.81;
const blank = () => Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
const joint = (r, name) => r.joints.find((j) => j.name === name);

/** Seated leg with the shin at an angle above straight down (0 = hanging, 90 = level). */
function seated(deg) {
  const w = blank(), a = (deg * Math.PI) / 180;
  w[24] = { x: -0.4, y: 0, z: 0 }; w[26] = { x: 0, y: 0, z: 0 };
  w[28] = { x: 0.4 * Math.sin(a), y: 0.4 * Math.cos(a), z: 0 };
  return jointLoads('shank', { world: w, side: 1, kg: KG });
}

test('holding the shin level: about 10 N·m at the knee, matching the hand calculation', () => {
  const byHand = 0.061 * KG * G * 0.606 * 0.4;
  const r = seated(90);
  assert.ok(Math.abs(joint(r, 'knee').nm - byHand) < 0.01);
  assert.ok(byHand > 10 && byHand < 10.5);
  assert.ok(Math.abs(joint(r, 'knee').share - 1) < 0.001, 'level is the hardest position, so full scale');
});

test('a hanging leg loads the knee with nothing; half-way up is half', () => {
  assert.ok(joint(seated(0), 'knee').nm < 0.01);
  assert.ok(Math.abs(joint(seated(30), 'knee').share - 0.5) < 0.001);
});

test('load doubles with body weight, and fades to nothing at the free end', () => {
  const w = blank();
  w[24] = { x: 0, y: 0, z: 0 }; w[26] = { x: 0.4, y: 0, z: 0 }; w[28] = { x: 0.8, y: 0, z: 0 };
  const a = jointLoads('leg', { world: w, side: 1, kg: 50 }), b = jointLoads('leg', { world: w, side: 1, kg: 100 });
  assert.ok(Math.abs(joint(b, 'hip').nm / joint(a, 'hip').nm - 2) < 1e-9);
  assert.ok(joint(a, 'hip').nm > joint(a, 'knee').nm);
  const shin = a.limbs.at(-1);
  assert.equal(loadAlong(shin, 1), 0);
  assert.ok(loadAlong(shin, 0) > loadAlong(shin, 0.5));
});

/** A demo patient at a given moment of its exercise. */
function demo(id, ms) {
  const s = new Simulator();
  s.setExercise(id); s.start();
  return jointLoads(EXERCISES[id].load, { world: s.frame(s.t0 + ms).world, side: 1, kg: KG });
}

test('leaning forward in a squat moves the load from the knees to the hips', () => {
  const T = 6300, atBottom = 1000 + 1500 + 800; // one cycle; the middle of the hold
  const upright = demo('miniSquat', atBottom), leaning = demo('miniSquat', 3 * T + atBottom);
  assert.ok(joint(leaning, 'hip').nm > 1.5 * joint(upright, 'hip').nm, `${joint(upright, 'hip').nm} → ${joint(leaning, 'hip').nm}`);
  // This is an extreme lean: the weight passes in front of the knee, so what is
  // left there pulls the other way. Its size still drops.
  assert.ok(joint(leaning, 'knee').nm < 0.8 * joint(upright, 'knee').nm, `${joint(upright, 'knee').nm} → ${joint(leaning, 'knee').nm}`);
});

test('standing on one leg loads that hip, with no estimate on two feet', () => {
  const s = new Simulator();
  s.setExercise('balance'); s.start();
  const world = s.frame(s.t0 + 4000).world;
  const one = jointLoads('oneLeg', { world, side: 1, kg: KG, front: true, moving: true });
  assert.equal(jointLoads('oneLeg', { world, side: 1, kg: KG, front: true, moving: false }), null);
  assert.equal(one.peak.name, 'hip');
  assert.equal(one.peak.at, 23, 'the standing (left) hip, not the lifted one');
  // By hand: trunk 0.678 × 0.1 m sideways, plus the lifted leg 0.161 × 0.2 m.
  const byHand = KG * G * (0.678 * 0.1 + 0.161 * 0.2);
  assert.ok(Math.abs(one.peak.nm / byHand - 1) < 0.03, `${one.peak.nm} vs ${byHand}`);
});

test('no estimate where the bed or chair takes the weight', () => {
  assert.equal(demo('bridge', 3000), null);
  assert.equal(demo('heelSlide', 3000), null);
  const s = new Simulator();
  s.setExercise('sitToStand'); s.start();
  assert.equal(jointLoads('chair', { world: s.frame(s.t0).world, side: 1, kg: KG, moving: false }), null);
});

test('turning the patient does not change the load much once depth is used', () => {
  for (const [id, front] of [['kneeExtension'], ['miniSquat'], ['shoulderFlexion'], ['shoulderAbduction', true], ['balance', true]]) {
    const at = (turn) => {
      const s = new Simulator();
      s.setExercise(id); s.setTurn(turn); s.start();
      return jointLoads(EXERCISES[id].load, { world: s.frame(s.t0 + 3000).world, side: 1, kg: KG, depth: turn ? 1 : 0, front }).peak.nm;
    };
    assert.ok(Math.abs(at(45) / at(0) - 1) < 0.08, `${id}: ${at(0)} vs ${at(45)}`);
  }
});
