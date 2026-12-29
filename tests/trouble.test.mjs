// Run with:  node --test "tests/*.test.mjs"
// Real-life trouble that must not stop reps from counting: tilted phones, wide
// stances, feet out of line, wrong depth. Each demo patient is run through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES } from '../js/exercises.js';
import { drive, H, W } from './drive.mjs';

const ids = Object.keys(EXERCISES);
const LEG = 320; // leg length of the front-view demo patient, in pixels
const plain = Object.fromEntries(ids.map((id) => [id, drive(id)]));
/** As many full reps as with nothing wrong, and the deliberately short one still isn't counted. */
const same = (id, opts, what) => {
  const got = drive(id, opts), want = plain[id];
  assert.ok(Math.abs(got.reps - want.reps) <= 1 && got.partials >= 1,
    `${id}, ${what}: ${got.reps} reps and ${got.partials} short, expected about ${want.reps} and ${want.partials}`);
  return got;
};

for (const id of ids) {
  test(`${id}: counts the same with a tilted phone, facing the other way, and with shaky tracking`, () => {
    for (const roll of [-10, -5, 5, 10]) same(id, { roll }, `phone tilted ${roll}°`);
    same(id, { mirror: true }, 'facing the other way');
    for (const turn of [-45, -30, 30, 45]) {
      assert.ok(Math.abs(drive(id, { turn }).reps - plain[id].reps) <= 1, `turned ${turn}°`);
    }
    same(id, { jitter: 4 }, 'shaky tracking');
    same(id, { setup: false }, 'set-up skipped');
    same(id, { setup: false, roll: 5 }, 'set-up skipped, phone tilted');
  });
}

// ───────── Each exercise's own trouble ─────────

const widen = (knee, ankle, slope) => (lm) => { for (const [i, f] of [[knee, 0.5], [ankle, 1]]) lm[i].x += (f * LEG * slope) / W; };

test('hip abduction: a wide stance counts, crossing the leg inwards does not', () => {
  for (const wide of [4, 7]) {
    const s = Math.tan(wide / 57.2958);
    same('hipAbduction', { edit: (lm) => { widen(26, 28, -s)(lm); widen(25, 27, s)(lm); } }, `feet ${wide}° wider`);
  }
  for (const easier of [false, true]) {
    const inward = drive('hipAbduction', { easier, edit: (lm) => { for (const i of [26, 28, 30, 32]) lm[i].x = 2 * lm[24].x - lm[i].x; } });
    assert.equal(inward.reps, 0);
  }
});

test('straight leg raise: a leg going down does not count', () => {
  const down = drive('slr', { edit: (lm) => { for (const i of [26, 28, 30, 32]) lm[i].y = 2 * lm[24].y - lm[i].y; } });
  assert.equal(down.reps, 0);
});

test('balance: a foot standing nearer the camera counts from there', () => {
  for (const pct of [-5, -2, 2, 5]) {
    same('balance', { edit: (lm) => { for (const i of [27, 29, 31]) lm[i].y += (pct / 100) * LEG / H; } }, `other foot ${pct}% lower`);
  }
});

test('calf raise: a foot that reads tilted when flat counts from there', () => {
  for (const tilt of [-6, 4, 7]) {
    same('calfRaise', { edit: (lm) => { lm[30].y -= (Math.tan(tilt / 57.2958) * 60) / H; } }, `flat foot reads ${tilt}°`);
  }
});

test('the leg that moves is the one counted, whichever it is', () => {
  for (const id of ['hipAbduction', 'balance']) {
    assert.deepEqual([...plain[id].sides], [1]);
    assert.deepEqual([...drive(id, { mirror: true }).sides], [0]);
    assert.ok(drive(id, { side: 1 }).reps >= 3);
    assert.equal(drive(id, { side: 0 }).reps, 0, 'the other leg was prescribed');
  }
});

// ───────── 3D ─────────

for (const id of ids.filter((k) => EXERCISES[k].angle && !EXERCISES[k].freeArm)) {
  test(`${id}: wrong depth while turned 45° does not stop reps`, () => {
    const joint = { hip: 24, knee: 26, shoulder: 12 }[EXERCISES[id].angle[1]];
    for (const off of [-0.1, 0.1]) { // metres: bends a straight limb by about 25°
      for (const turn of [-45, 45]) {
        const got = drive(id, { turn, edit: (_, world) => { world[joint].z += off; } });
        assert.ok(Math.abs(got.reps - plain[id].reps) <= 1, `${off} m, turned ${turn}°: ${got.reps} reps, expected about ${plain[id].reps}`);
      }
    }
  });
}
