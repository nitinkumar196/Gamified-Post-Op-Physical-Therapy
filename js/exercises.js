// Exercise definitions. Each exercise is data plus a few small functions:
// - metric(j): the angle that defines the movement
// - checks(j): form rules that return faults with a spoken cue
// - ghost(j, target): where the correct limb should be, anchored to the patient's own body
// Numbers (targets, reps, holds, limits) come from the clinician protocol.
import { angleAt, angleFromHorizontal, angleFromVertical, pointAtAngle, add, sub, len } from './geometry.js';
import { TRACKING } from './config.js';
import { tr } from './i18n.js';

// MediaPipe landmark indices as [left, right].
export const IDX = {
  shoulder: [11, 12], elbow: [13, 14], wrist: [15, 16],
  hip: [23, 24], knee: [25, 26], ankle: [27, 28], heel: [29, 30], toe: [31, 32],
};

export function jointsFor(pts, side) {
  const j = {};
  for (const k in IDX) j[k] = pts[IDX[k][side]];
  // The other side, for front-view exercises (e.g. hip abduction).
  j.oppShoulder = pts[IDX.shoulder[1 - side]];
  j.oppHip = pts[IDX.hip[1 - side]];
  j.oppAnkle = pts[IDX.ankle[1 - side]];
  return j;
}

/** Pick the leg the camera sees best (the one nearest the camera in a side view). */
export function pickSide(pts, current) {
  const score = (s) => (pts[IDX.hip[s]].v + pts[IDX.knee[s]].v + pts[IDX.ankle[s]].v) / 3;
  const l = score(0), r = score(1);
  if (current == null) return l >= r ? 0 : 1;
  const other = 1 - current;
  return score(other) > score(current) + 0.15 ? other : current;
}

const ok = (p) => p && p.v >= TRACKING.minVisibility;

export const EXERCISES = {
  kneeExtension: {
    id: 'kneeExtension',
    name: 'Seated Knee Extension',
    short: 'Knee Extension',
    view: 'Side view · seated',
    posture: 'seatedExtend',
    range: [120, 180],
    why: 'Strengthens the quadriceps and restores full knee straightening.',
    setup: [
      'Prop the phone side-on, about 2 m away, at knee height.',
      'Sit tall on a chair with your operated leg nearest the camera.',
      'Keep your thigh on the chair. Slowly straighten your knee, hold, then lower.',
    ],
    direction: 'up',
    restAt: 110,
    required: ['hip', 'knee', 'ankle'],
    metric: (j) => angleAt(j.hip, j.knee, j.ankle),
    working: (j) => [[j.hip, j.knee], [j.knee, j.ankle], ok(j.toe) ? [j.ankle, j.toe] : null].filter(Boolean),
    joint: (j) => j.knee,
    ghost: (j, target) => {
      const t = pointAtAngle(j.knee, j.hip, j.ankle, target);
      return { lines: [[j.knee, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.knee, from: j.ankle, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (angleFromHorizontal(j.hip, j.knee) > 40) f.push({ key: 'thighLift', msg: 'Keep your thigh resting on the chair' });
      if (ok(j.shoulder) && angleFromVertical(j.shoulder, j.hip) > 40) f.push({ key: 'lean', msg: 'Sit up tall' });
      return f;
    },
    cues: {
      more: 'Lift a little higher',
      hold: 'Hold it there',
      lower: 'Great! Now slowly lower your foot',
      holdBroken: 'Keep it up a little longer',
      partial: 'Almost! Straighten a little more next time',
      done: 'Knee extensions complete. Well done!',
      visibility: 'Make sure your hip, knee and ankle are all visible',
    },
  },

  miniSquat: {
    id: 'miniSquat',
    name: 'Mini Squat',
    short: 'Mini Squat',
    view: 'Side view · standing',
    posture: 'standing',
    range: [100, 160],
    why: 'Builds strength for standing up, sitting down and climbing stairs.',
    setup: [
      'Prop the phone side-on, about 2.5 m away. Hip, knee and ankle must be in view.',
      'Stand tall, feet hip-width apart. Hold a counter or chair back for support.',
      'Bend your knees a little, keeping your chest up. Hold, then stand back up.',
    ],
    direction: 'down',
    restAt: 162,
    required: ['hip', 'knee', 'ankle'], // shoulder is optional: only used for the chest-up check
    metric: (j) => angleAt(j.hip, j.knee, j.ankle),
    working: (j) => [ok(j.shoulder) ? [j.shoulder, j.hip] : null, [j.hip, j.knee], [j.knee, j.ankle]].filter(Boolean),
    joint: (j) => j.knee,
    ghost: (j, target) => {
      const hipTarget = pointAtAngle(j.knee, j.ankle, j.hip, target);
      return { lines: [[j.knee, hipTarget]], dot: hipTarget, guideY: hipTarget.y };
    },
    arc: (j, ghost) => ({ center: j.knee, from: j.hip, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.shoulder) && angleFromVertical(j.shoulder, j.hip) > 55) f.push({ key: 'chestUp', msg: 'Keep your chest up' });
      return f;
    },
    cues: {
      more: 'Bend a little more',
      hold: 'Hold',
      lower: 'Good! Now stand up tall',
      holdBroken: 'Stay down a moment longer',
      partial: 'Almost! Bend a little deeper next time',
      tooFar: "That's deep enough. Come up a little",
      done: 'Mini squats complete. Great job!',
      visibility: 'Make sure your hip, knee and ankle are in view',
    },
  },

  sitToStand: {
    id: 'sitToStand',
    name: 'Sit to Stand',
    short: 'Sit to Stand',
    view: 'Side view · seated',
    posture: 'seated',
    range: [140, 180],
    why: 'Practises getting up from a chair safely, one of the most important everyday movements.',
    setup: [
      'Prop the phone side-on, about 2.5 m away, so you can be seen sitting and standing.',
      'Sit near the front of a steady chair with your feet flat and slightly behind your knees.',
      'Lean forward, push through your heels and stand up tall. Then slowly sit back down.',
    ],
    direction: 'up',
    restAt: 115,
    required: ['hip', 'knee', 'ankle'],
    metric: (j) => angleAt(j.hip, j.knee, j.ankle),
    working: (j) => [ok(j.shoulder) ? [j.shoulder, j.hip] : null, [j.hip, j.knee], [j.knee, j.ankle]].filter(Boolean),
    joint: (j) => j.knee,
    ghost: (j, target) => {
      const hipTarget = pointAtAngle(j.knee, j.ankle, j.hip, target);
      return { lines: [[j.knee, hipTarget]], dot: hipTarget };
    },
    arc: (j, ghost) => ({ center: j.knee, from: j.hip, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.shoulder) && angleAt(j.hip, j.knee, j.ankle) > 150 && angleFromVertical(j.shoulder, j.hip) > 30) {
        f.push({ key: 'standTall', msg: 'Stand up tall at the top' });
      }
      return f;
    },
    cues: {
      more: 'Push through your heels and stand up a little more',
      hold: 'Stand tall',
      lower: 'Great! Now slowly sit back down',
      holdBroken: 'Stay standing a moment longer',
      partial: 'Almost! Try to stand all the way up next time',
      done: 'Sit to stands complete. Excellent!',
      visibility: 'Make sure your hip, knee and ankle are in view',
    },
  },

  heelSlide: {
    id: 'heelSlide',
    name: 'Heel Slides',
    short: 'Heel Slides',
    view: 'Side view · lying down',
    posture: 'lying',
    range: [70, 150],
    why: 'Gently restores knee bending in the early weeks after surgery.',
    setup: [
      'Lie on your back on a bed or mat. Prop the phone side-on at bed height, about 2 m away.',
      'Keep your operated leg nearest the camera, straight to start.',
      'Slide your heel towards you along the bed, hold, then slide it back.',
    ],
    direction: 'down',
    restAt: 160,
    required: ['hip', 'knee', 'ankle'],
    metric: (j) => angleAt(j.hip, j.knee, j.ankle),
    working: (j) => [[j.hip, j.knee], [j.knee, j.ankle], ok(j.toe) ? [j.ankle, j.toe] : null].filter(Boolean),
    joint: (j) => j.knee,
    ghost: (j, target) => {
      const t = pointAtAngle(j.knee, j.hip, j.ankle, target);
      return { lines: [[j.knee, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.knee, from: j.ankle, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      const thigh = len(sub(j.hip, j.knee));
      if (j.hip.y - j.ankle.y > 0.25 * thigh) f.push({ key: 'heelUp', msg: 'Keep your heel on the bed' });
      return f;
    },
    cues: {
      more: 'Slide your heel a little closer',
      hold: 'Hold',
      lower: 'Good! Now slide it back out',
      holdBroken: 'Hold the bend a moment longer',
      partial: 'Almost! Bend a little more next time',
      done: 'Heel slides complete. Well done!',
      visibility: 'Make sure your hip, knee and ankle are in view',
    },
  },

  slr: {
    id: 'slr',
    name: 'Straight Leg Raise',
    short: 'Leg Raise',
    view: 'Side view · lying down',
    posture: 'lying',
    range: [15, 60],
    why: 'Strengthens the thigh while keeping the knee protected.',
    setup: [
      'Lie on your back. Prop the phone side-on at bed height, about 2 m away.',
      'Bend your other knee and keep the operated leg straight, nearest the camera.',
      'Tighten your thigh and lift the straight leg, hold, then lower slowly.',
    ],
    direction: 'up',
    restAt: 10,
    minAttempt: 8,
    required: ['hip', 'knee', 'ankle'],
    // Lift: how far the straight leg rises from the bed, in degrees.
    metric: (j) => angleFromHorizontal(j.hip, j.ankle),
    working: (j) => [[j.hip, j.knee], [j.knee, j.ankle]],
    joint: (j) => j.hip,
    ghost: (j, target) => {
      const r = len(sub(j.ankle, j.hip));
      const dir = Math.sign(j.ankle.x - j.hip.x) || 1;
      const rad = (target * Math.PI) / 180;
      const t = add(j.hip, { x: dir * r * Math.cos(rad), y: -r * Math.sin(rad) });
      return { lines: [[j.hip, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.hip, from: j.ankle, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (angleAt(j.hip, j.knee, j.ankle) < 160) f.push({ key: 'kneeBent', msg: 'Keep your knee straight' });
      return f;
    },
    cues: {
      more: 'Lift a little higher',
      hold: 'Hold it up',
      lower: 'Good! Now lower it slowly',
      holdBroken: 'Keep it up a little longer',
      partial: 'Almost! Lift a little higher next time',
      done: 'Leg raises complete. Great work!',
      visibility: 'Make sure your hip, knee and ankle are in view',
    },
  },

  hipAbduction: {
    id: 'hipAbduction',
    name: 'Standing Hip Abduction',
    short: 'Hip Abduction',
    view: 'Front view · standing',
    posture: 'standingFront',
    range: [10, 45],
    why: 'Strengthens the hip muscles that keep you steady when walking.',
    setup: [
      'Prop the phone facing you, about 2.5 m away, so both legs are in view.',
      'Stand tall and hold a chair back or counter with one hand.',
      'Keeping your toes pointing forward, lift the leg out to the side, hold, then lower.',
    ],
    direction: 'up',
    restAt: 6,
    minAttempt: 6,
    required: ['hip', 'knee', 'ankle'],
    // Front view: the working leg is whichever one is moving out.
    pickSide: (j0, j1, current) => {
      const a0 = angleFromVertical(j0.hip, j0.ankle), a1 = angleFromVertical(j1.hip, j1.ankle);
      if (current == null) return a0 >= a1 ? 0 : 1;
      if (current === 0 && a1 > a0 + 4) return 1;
      if (current === 1 && a0 > a1 + 4) return 0;
      return current;
    },
    metric: (j) => angleFromVertical(j.hip, j.ankle),
    working: (j) => [[j.hip, j.knee], [j.knee, j.ankle]],
    joint: (j) => j.hip,
    ghost: (j, target) => {
      const r = len(sub(j.ankle, j.hip));
      const out = ok(j.oppHip) ? Math.sign(j.hip.x - j.oppHip.x) || 1 : Math.sign(j.ankle.x - j.hip.x) || 1;
      const rad = (target * Math.PI) / 180;
      const t = add(j.hip, { x: out * r * Math.sin(rad), y: r * Math.cos(rad) });
      return { lines: [[j.hip, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.hip, from: j.ankle, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.shoulder) && ok(j.oppShoulder) && ok(j.oppHip)) {
        const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        if (angleFromVertical(mid(j.shoulder, j.oppShoulder), mid(j.hip, j.oppHip)) > 15) {
          f.push({ key: 'trunkLean', msg: 'Keep your body upright' });
        }
      }
      return f;
    },
    cues: {
      more: 'Lift a little further out',
      hold: 'Hold',
      lower: 'Good! Now bring it back in slowly',
      holdBroken: 'Hold it out a little longer',
      partial: 'Almost! Lift a little further next time',
      done: 'Hip abductions complete. Well done!',
      visibility: 'Make sure both legs are in view',
    },
  },
};


// Wording used on screens and by the voice coach.
const TEXT = {
  kneeExtension: { icon: '🦵', goal: (t) => tr('Straighten your knee to {t}°', { t }), intro: 'Slowly straighten your knee.',
    help: 'Knee angle when straightening (180° = fully straight).' },
  miniSquat: { icon: '🧍', goal: (t) => tr('Bend your knees to {t}°', { t }), intro: 'Slowly bend your knees.',
    help: 'Knee angle at the bottom of the squat (lower = deeper). The safety limit is the deepest allowed.' },
  sitToStand: { icon: '🪑', goal: (t) => tr('Stand up until your knee reaches {t}°', { t }), intro: 'Lean forward, push through your heels and stand up.',
    help: 'Knee angle when standing (180° = fully straight).' },
  heelSlide: { icon: '🛏️', goal: (t) => tr('Bend your knee to {t}°', { t }), intro: 'Slowly slide your heel towards you.',
    help: 'Knee angle at the full bend (lower = more bend).' },
  slr: { icon: '⬆️', goal: (t) => tr('Lift your straight leg {t}° off the bed', { t }), intro: 'Tighten your thigh and lift your straight leg.',
    help: 'How far the straight leg lifts off the bed, in degrees.' },
  hipAbduction: { icon: '↔️', goal: (t) => tr('Lift your leg {t}° out to the side', { t }), intro: 'Lift your leg out to the side.',
    help: 'How far the leg moves out from pointing straight down, in degrees.' },
};
for (const [id, t] of Object.entries(TEXT)) Object.assign(EXERCISES[id], t);

/** Merge the exercise definition with the clinician's numbers for this patient. */
export function prescription(id, protocol, level) {
  const p = protocol.exercises[id];
  const easier = level === 'easier';
  return {
    reps: p.reps,
    target: easier ? p.easierTarget : p.target,
    holdMs: (easier ? p.easierHoldSec : p.holdSec) * 1000,
    safetyLimit: p.safetyLimit ?? null,
  };
}
