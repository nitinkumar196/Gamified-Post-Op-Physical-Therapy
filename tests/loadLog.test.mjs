// Run with:  node --test "tests/*.test.mjs"
// Joint load as saved for the clinician page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES } from '../js/exercises.js';
import { jointLoads } from '../js/load.js';
import { LoadLog, loadHistory } from '../js/loadLog.js';
import { Simulator } from '../js/sim.js';

/** The first 6 s of a demo patient's exercise, as the app records it. */
function record(id, { kg = 70, hide = [], spike = false } = {}) {
  const def = EXERCISES[id], log = new LoadLog(), sim = new Simulator();
  sim.setExercise(id); sim.start();
  for (let ms = 1500; ms < 6000; ms += 33) {
    const { world } = sim.frame(sim.t0 + ms);
    const pts = world.map((_, i) => ({ v: hide.includes(i) ? 0.1 : 0.9 }));
    const loads = jointLoads(def.load, { world, side: 1, kg, front: def.posture.endsWith('Front') });
    if (spike && ms === 3018) loads.joints.forEach((j) => { j.perKg *= 20; });
    log.push(ms, loads, 1, pts, def.load === 'oneLeg');
  }
  return log.summary();
}

test('knee extension: peak and average at the knee, and one bad frame does not set the peak', () => {
  const r = record('kneeExtension');
  assert.deepEqual(Object.keys(r.joints), ['knee']);
  assert.ok(Math.abs(r.joints.knee.peak - 0.16) < 0.01, `${r.joints.knee.peak}`);
  assert.ok(r.joints.knee.mean > 0 && r.joints.knee.mean < r.joints.knee.peak);
  assert.ok(Math.abs(r.sec - 4.5) < 0.1);
  assert.ok(record('kneeExtension', { spike: true }).joints.knee.peak < 0.17);
});

test('what is saved is the same whatever the patient weighs, so it cannot reveal it', () => {
  for (const id of ['kneeExtension', 'miniSquat', 'balance']) assert.deepEqual(record(id, { kg: 45 }), record(id, { kg: 120 }));
});

test('one-leg exercises: the standing hip is kept apart and carries most', () => {
  for (const id of ['hipAbduction', 'balance']) {
    const { joints } = record(id);
    assert.ok(joints.standingHip.peak > 2 * (joints.hip?.peak ?? 0), id);
  }
  assert.deepEqual(Object.keys(record('miniSquat').joints).sort(), ['ankle', 'hip', 'knee']);
});

test('nothing is saved from hidden joints, resting time or a second or less', () => {
  assert.equal(record('shoulderFlexion', { hide: [16] }), null);
  assert.ok(record('miniSquat', { hide: [25, 27] }), 'the far leg may be hidden in a side view');
  const log = new LoadLog(), pts = Array(33).fill({ v: 1 });
  const loads = { joints: [{ name: 'knee', at: 26, perKg: 0.1 }], limbs: [{ a: 26, b: 28 }] };
  log.push(0, loads, 1, pts); log.push(200, loads, 1, pts);
  log.pause();
  log.push(5000, loads, 1, pts); log.push(5200, loads, 1, pts);
  assert.ok(Math.abs(log.sec - 0.4) < 1e-9);
  assert.equal(log.summary(), null);
});

test('history follows one joint across sessions and copes with older or odd data', () => {
  const session = (day, load) => ({ startedAt: `2026-12-0${day}T09:00:00Z`, exercises: [{ id: 'miniSquat', level: 'normal', load }] });
  const h = loadHistory([
    session(1, undefined),
    session(2, null),
    session(3, { sec: 10, joints: { hip: { peak: 0.3, mean: 0.2 }, knee: { peak: 0.2, mean: 0.1 } } }),
    session(4, { sec: 12, joints: { hip: { peak: 0.24, mean: 0.2 }, knee: { peak: 0.25, mean: 0.1 }, '<img>': { peak: 9, mean: 9 }, ankle: { peak: 'x', mean: 1 } } }),
  ], 'miniSquat');
  assert.equal(h.main, 'hip');
  assert.deepEqual(h.points.map((p) => p.value), [0.3, 0.24]);
  assert.deepEqual(h.latest.joints.map((j) => j.name), ['knee', 'hip']);
  assert.equal(loadHistory([session(1, undefined)], 'miniSquat'), null);
});
