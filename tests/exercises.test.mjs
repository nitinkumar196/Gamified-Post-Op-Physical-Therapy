// Run with:  node --test "tests/*.test.mjs"
// Drives each demo patient through the real exercise rules and rep counter,
// the same way the app does, and checks the feedback each one is built to show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulator } from '../js/sim.js';
import { EXERCISES, jointsFor } from '../js/exercises.js';
import { positionCheck } from '../js/setup.js';
import { DEFAULT_PROTOCOL } from '../js/config.js';
import { drive, toPts, W, H } from './drive.mjs';

for (const [id, def] of Object.entries(EXERCISES)) {
  test(`${def.name}: demo patient gets full reps, a short rep and a form fault`, () => {
    const { events, faults } = drive(id, { setup: false });
    const reps = events.filter((e) => e.type === 'rep');
    assert.ok(reps.length >= 3, `expected at least 3 reps, got ${reps.length}`);
    assert.ok(events.some((e) => e.type === 'partial'), 'expected a short rep');
    assert.ok(faults.size >= 1, 'expected at least one form fault');
    assert.ok(reps.some((r) => r.quality === 'good'), 'expected some good-form reps');
  });

  test(`${def.name}: set-up check moves the demo patient into place`, () => {
    const sim = new Simulator();
    sim.setExercise(id);
    const start = positionCheck(id, jointsFor(toPts(sim.frame(sim.t0).landmarks), 1), W, H);
    sim.start();
    const placed = positionCheck(id, jointsFor(toPts(sim.frame(sim.t0).landmarks), 1), W, H);
    assert.equal(placed.ok, true, placed.msg);
    if (id !== 'sitToStand') assert.equal(start.ok, false, 'demo should start off-position');
  });

  test(`${def.name}: has wording, a safety list and a default prescription`, async () => {
    const { SAFETY } = await import('../js/setup.js');
    assert.equal(typeof def.goal(10), 'string');
    assert.ok(def.intro && def.icon && def.help);
    assert.equal(SAFETY[id]?.length, 3);
    const rx = DEFAULT_PROTOCOL.exercises[id];
    assert.ok(rx && rx.target >= def.range[0] && rx.target <= def.range[1]);
  });
}
