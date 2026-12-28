// Run with:  node --test "tests/*.test.mjs"
// Smoothness, time at each angle, and where a pain report belongs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { movementLDLJ, smoothnessScore, MotionLog } from '../js/motion.js';
import { painMap, findCluster } from '../js/painMap.js';

const minJerk = (x) => 10 * x ** 3 - 15 * x ** 4 + 6 * x ** 5;
const steps = (n) => (x) => { const k = Math.min(n - 1, Math.floor(x * n)); return (k + minJerk(x * n - k)) / n; };

/** A 90°→165° movement lasting `sec`, with a second of stillness each side and repeatable jitter. */
function movement(shape, sec, { fps = 30, jitter = 0, falling = false } = {}) {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
  const out = [];
  for (let t = 0; t <= sec * 1000 + 2000; t += 1000 / fps) {
    const x = shape(Math.max(0, Math.min(1, (t - 1000) / 1000 / sec)));
    out.push({ t, angle: 90 + 75 * (falling ? 1 - x : x) + jitter * rnd() });
  }
  return out;
}
const score = (shape, sec, o = {}) => smoothnessScore(movementLDLJ(movement(shape, sec, o), 0, sec * 1000 + 2000, !o.falling));

test('an ideal minimum-jerk movement lands near the textbook value', () => {
  const v = movementLDLJ(movement(minJerk, 1.6), 0, 3600, true);
  assert.ok(v > -5.4 && v < -4.4, `got ${v}`); // −5.3 in theory; the trimmed ends raise it slightly
});

test('smooth beats one stop, which beats two stops, at every speed', () => {
  for (const sec of [1, 1.6, 3, 5]) {
    const [a, b, c] = [1, 2, 3].map((n) => score(steps(n), sec, { jitter: 0.5 }));
    assert.ok(a >= 90 && a > b + 30 && b > c, `${sec}s: ${a}, ${b}, ${c}`);
  }
});

test('a slow, careful movement is not marked down for camera jitter', () => {
  assert.ok(score(minJerk, 5, { jitter: 1 }) >= 85);
});

test('lowering is scored the same way, and frame rate barely matters', () => {
  assert.ok(Math.abs(score(minJerk, 1.6, { falling: true }) - score(minJerk, 1.6)) <= 5);
  assert.ok(Math.abs(score(steps(2), 1.6, { fps: 12 }) - score(steps(2), 1.6, { fps: 60 })) <= 10);
});

test('movements that are cut off, tiny or choppy are not judged', () => {
  const s = movement(minJerk, 2);
  assert.equal(movementLDLJ(s, 0, 2000, true), null, 'cut off half-way');
  assert.equal(movementLDLJ(s.map((p) => ({ ...p, angle: 90 + (p.angle - 90) / 10 })), 0, 4000, true), null, 'tiny');
  assert.equal(movementLDLJ(movement(minJerk, 2, { fps: 4 }), 0, 4000, true), null, 'too few frames');
});

test('time at each angle ignores resting and gaps in tracking', () => {
  const log = new MotionLog();
  for (let t = 0; t <= 1000; t += 50) log.push(t, 95, 'rest');
  for (let t = 1050; t <= 3000; t += 50) log.push(t, 125, 'moving');
  log.push(13000, 125, 'moving'); // ten seconds out of sight
  assert.deepEqual(Object.keys(log.exposure()), ['120']);
  assert.ok(Math.abs(log.exposure()[120] - 2.25) < 0.11, String(log.exposure()[120]));
});

test('a pain report looks back about a second', () => {
  const log = new MotionLog();
  for (let t = 0; t <= 3000; t += 50) log.push(t, 100 + t / 50, 'moving');
  assert.deepEqual(log.painAt(3000), { angle: 140, phase: 'lifting', estimated: false });
});

test('a late report uses the furthest point reached before stopping', () => {
  const log = new MotionLog();
  for (let t = 0; t <= 1000; t += 50) log.push(t, 100 + t / 25, 'moving');
  for (let t = 1050; t <= 1400; t += 50) log.push(t, 130, 'returning');
  for (let t = 1450; t <= 8000; t += 50) log.push(t, 95, 'rest');
  assert.deepEqual(log.painAt(8000), { angle: 140, phase: 'lifting', estimated: true });
  assert.equal(log.painAt(60000), null, 'far too late to place');
});

test('pain rate divides by time, so long stays are not blamed', () => {
  const session = (exposure, angles) => ({
    exercises: [{ id: 'kneeExtension', exposure }],
    painEvents: angles.map((angle) => ({ exercise: 'kneeExtension', angle })),
  });
  // Two reports each, but 150° had ten times the time.
  const m = painMap([session({ 120: 6, 150: 60 }, [122, 128, 151, 155]), session({}, [undefined])], 'kneeExtension');
  const bin = (from) => m.bins.find((b) => b.from === from);
  assert.ok(bin(120).perMin > 4 * bin(150).perMin);
  assert.equal(bin(130).perMin, 0, 'no reports means no pain shown');
  assert.equal(m.located, 4);
  assert.equal(m.unlocated, 1);
  assert.deepEqual(painMap([], 'kneeExtension').bins, []);
});

test('a cluster needs at least three reports close together', () => {
  assert.equal(findCluster([120, 125]), null);
  assert.equal(findCluster([95, 125, 160]), null);
  assert.deepEqual(findCluster([122, 128, 131, 165]), { from: 122, to: 131, n: 3, of: 4 });
});
