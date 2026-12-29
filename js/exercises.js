// Exercise definitions. Each exercise is data plus a few small functions:
// - metric(j): the angle that defines the movement
// - fromStart: count from the patient's own starting position, which may be up to
//   this far off zero (phone tilt, stance). The metric is then signed: negative =
//   the wrong way
// - switchBy: the working leg is the one that has moved this much more than the other
// - unsquash: a turned body makes the lift look smaller, so correct the picture for it
// - load: how the body is supported, for the joint load view (left out where the
//   bed takes an unknown share of the weight)
// - angle: the three joints of that angle, for exercises that can be measured in 3D
// - checks(j): form rules that return faults with a spoken cue
// - ghost(j, target): where the correct limb should be, anchored to the patient's own body
// Numbers (targets, reps, holds, limits) come from the clinician protocol.
import { angleAbove, angleAt, angleFromHorizontal, angleFromVertical, pointAtAngle, add, sub, len } from './geometry.js';
import { TRACKING } from './config.js';
import { tr } from './i18n.js';

// MediaPipe landmark indices as [left, right].
/** Body parts, in the order they're listed on screen. */
export const PARTS = ['Knee', 'Hip', 'Shoulder', 'Elbow', 'Ankle & balance'];
export const byPart = () => PARTS.map((part) => ({ part, list: Object.values(EXERCISES).filter((e) => e.part === part) }));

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
    load: 'shank',
    part: 'Knee',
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
    angle: ['hip', 'knee', 'ankle'], // also measured in 3D when the patient is turned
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
    load: 'stance',
    part: 'Knee',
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
    angle: ['hip', 'knee', 'ankle'], // also measured in 3D when the patient is turned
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
    load: 'chair',
    part: 'Knee',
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
    angle: ['hip', 'knee', 'ankle'], // also measured in 3D when the patient is turned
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
    part: 'Knee',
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
    angle: ['hip', 'knee', 'ankle'], // also measured in 3D when the patient is turned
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
    load: 'leg',
    part: 'Knee',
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
    fromStart: 15,
    required: ['hip', 'knee', 'ankle'],
    // Lift: how far the straight leg rises from the bed, in degrees.
    metric: (j) => angleAbove(j.hip, j.ankle),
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
    load: 'oneLeg',
    part: 'Hip',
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
    minAttempt: 5,
    fromStart: 10,
    switchBy: 4,
    unsquash: true,
    required: ['hip', 'knee', 'ankle'],
    // Front view: how far the leg is out to its own side. Negative = crossed inwards.
    metric: (j) => {
      const across = j.hip.x - j.oppHip.x, dx = j.ankle.x - j.hip.x;
      const away = angleFromVertical(j.hip, j.ankle);
      // Without both hips there is no telling which way is out.
      const sided = ok(j.oppHip) && Math.abs(across) > 0.05 * len(sub(j.ankle, j.hip));
      return sided && dx * across < 0 ? -away : away;
    },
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
  // ───────── Shoulder ─────────
  shoulderFlexion: {
    id: 'shoulderFlexion',
    load: 'arm',
    part: 'Shoulder',
    name: 'Shoulder Flexion',
    short: 'Arm Raise Forward',
    view: 'Side view · standing',
    posture: 'upper',
    range: [90, 180],
    why: 'Restores the reach you need to lift your arm overhead, comb your hair or reach a shelf.',
    setup: [
      'Prop the phone side-on, about 2.5 m away, so your arm is visible when raised above your head.',
      'Stand or sit tall with your operated arm nearest the camera, thumb pointing up.',
      'Keeping your elbow straight, raise your arm forwards and up, hold, then lower slowly.',
    ],
    direction: 'up',
    restAt: 35,
    required: ['shoulder', 'elbow', 'hip'],
    pickSide: (j0, j1, current) => pickArm(j0, j1, current, 'visible'),
    angle: ['hip', 'shoulder', 'elbow'], // also measured in 3D when the patient is turned
    metric: (j) => angleAt(j.hip, j.shoulder, j.elbow),
    working: (j) => [[j.shoulder, j.elbow], ok(j.wrist) ? [j.elbow, j.wrist] : null].filter(Boolean),
    joint: (j) => j.shoulder,
    ghost: (j, target) => {
      const hand = ok(j.wrist) ? j.wrist : j.elbow;
      const t = pointAtAngle(j.shoulder, j.hip, hand, target);
      return { lines: [[j.shoulder, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.shoulder, from: ok(j.wrist) ? j.wrist : j.elbow, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.wrist) && angleAt(j.shoulder, j.elbow, j.wrist) < 140) f.push({ key: 'elbowBent', msg: 'Keep your elbow straight' });
      if (angleFromVertical(j.shoulder, j.hip) > 20) f.push({ key: 'leanBack', msg: 'Keep your back straight, don’t lean back' });
      return f;
    },
    cues: {
      more: 'Raise your arm a little higher',
      hold: 'Hold it there',
      lower: 'Good! Now lower your arm slowly',
      holdBroken: 'Keep it up a little longer',
      partial: 'Almost! Reach a little higher next time',
      done: 'Shoulder raises complete. Well done!',
      visibility: 'Make sure your shoulder, elbow and hip are in view',
    },
  },

  shoulderAbduction: {
    id: 'shoulderAbduction',
    load: 'arm',
    part: 'Shoulder',
    name: 'Shoulder Abduction',
    short: 'Arm Raise Sideways',
    view: 'Front view · standing',
    posture: 'upperFront',
    range: [60, 180],
    why: 'Helps you lift your arm out to the side again, for dressing and everyday reaching.',
    setup: [
      'Prop the phone facing you, about 2.5 m away, so both arms are visible when raised.',
      'Stand or sit tall with your arms by your sides, palms facing forward.',
      'Keeping your elbow straight, raise your arm out to the side, hold, then lower slowly.',
    ],
    direction: 'up',
    restAt: 35,
    required: ['shoulder', 'elbow', 'hip'],
    pickSide: (j0, j1, current) => pickArm(j0, j1, current, 'moving'),
    angle: ['hip', 'shoulder', 'elbow'], // also measured in 3D when the patient is turned
    metric: (j) => angleAt(j.hip, j.shoulder, j.elbow),
    working: (j) => [[j.shoulder, j.elbow], ok(j.wrist) ? [j.elbow, j.wrist] : null].filter(Boolean),
    joint: (j) => j.shoulder,
    ghost: (j, target) => {
      const hand = ok(j.wrist) ? j.wrist : j.elbow;
      const t = pointAtAngle(j.shoulder, j.hip, hand, target);
      return { lines: [[j.shoulder, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.shoulder, from: ok(j.wrist) ? j.wrist : j.elbow, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.wrist) && angleAt(j.shoulder, j.elbow, j.wrist) < 140) f.push({ key: 'elbowBent', msg: 'Keep your elbow straight' });
      if (ok(j.oppShoulder) && ok(j.oppHip) && angleFromVertical(mid(j.shoulder, j.oppShoulder), mid(j.hip, j.oppHip)) > 12) {
        f.push({ key: 'trunkLean', msg: 'Keep your body upright' });
      }
      return f;
    },
    cues: {
      more: 'Raise your arm a little higher',
      hold: 'Hold it there',
      lower: 'Good! Now lower your arm slowly',
      holdBroken: 'Keep it up a little longer',
      partial: 'Almost! Lift a little higher next time',
      done: 'Side arm raises complete. Great job!',
      visibility: 'Make sure your shoulders, arms and hips are in view',
    },
  },

  // ───────── Elbow ─────────
  elbowFlexion: {
    id: 'elbowFlexion',
    load: 'arm',
    part: 'Elbow',
    name: 'Elbow Bend and Straighten',
    short: 'Elbow Bends',
    view: 'Side view · standing',
    posture: 'upper',
    range: [30, 110],
    why: 'Restores elbow movement for eating, washing and dressing.',
    setup: [
      'Prop the phone side-on, about 2 m away, with your operated arm nearest the camera.',
      'Stand or sit tall with your arm straight by your side, palm facing forward.',
      'Keeping your elbow by your side, bend it to bring your hand up, hold, then straighten fully.',
    ],
    direction: 'down',
    restAt: 150,
    required: ['shoulder', 'elbow', 'wrist'],
    pickSide: (j0, j1, current) => pickArm(j0, j1, current, 'visible'),
    angle: ['shoulder', 'elbow', 'wrist'], // also measured in 3D when the patient is turned
    // The arm needn't follow the body's direction. True when the upper arm is away from the side.
    freeArm: (j) => ok(j.hip) && angleAt(j.hip, j.shoulder, j.elbow) > 35,
    metric: (j) => angleAt(j.shoulder, j.elbow, j.wrist),
    working: (j) => [[j.shoulder, j.elbow], [j.elbow, j.wrist]],
    joint: (j) => j.elbow,
    ghost: (j, target) => {
      const t = pointAtAngle(j.elbow, j.shoulder, j.wrist, target);
      return { lines: [[j.elbow, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.elbow, from: j.wrist, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (EXERCISES.elbowFlexion.freeArm(j)) f.push({ key: 'elbowDrift', msg: 'Keep your elbow by your side' });
      return f;
    },
    cues: {
      more: 'Bend your elbow a little more',
      hold: 'Hold',
      lower: 'Good! Now straighten your arm fully',
      holdBroken: 'Hold the bend a moment longer',
      partial: 'Almost! Bend a little more next time',
      done: 'Elbow bends complete. Well done!',
      visibility: 'Make sure your shoulder, elbow and wrist are in view',
    },
  },

  // ───────── Hip & back ─────────
  bridge: {
    id: 'bridge',
    part: 'Hip',
    name: 'Bridges',
    short: 'Bridges',
    view: 'Side view · lying down',
    posture: 'lying',
    range: [150, 180],
    minAttempt: 8,
    why: 'Strengthens the buttocks and lower back, which support walking and standing up.',
    setup: [
      'Lie on your back with your knees bent and feet flat. Prop the phone side-on at bed height, about 2 m away.',
      'Keep your arms by your sides and your feet close to your hips.',
      'Squeeze your buttocks and lift your hips until your body is in a straight line, hold, then lower.',
    ],
    direction: 'up',
    restAt: 145,
    required: ['shoulder', 'hip', 'knee'],
    // Straightness of the shoulder–hip–knee line (180° = a straight bridge).
    angle: ['shoulder', 'hip', 'knee'], // also measured in 3D when the patient is turned
    metric: (j) => angleAt(j.shoulder, j.hip, j.knee),
    working: (j) => [[j.shoulder, j.hip], [j.hip, j.knee], ok(j.ankle) ? [j.knee, j.ankle] : null].filter(Boolean),
    joint: (j) => j.hip,
    ghost: (j) => {
      const a = len(sub(j.hip, j.shoulder)), b = len(sub(j.knee, j.hip));
      const t = a / (a + b || 1);
      const dot = add(j.shoulder, { x: (j.knee.x - j.shoulder.x) * t, y: (j.knee.y - j.shoulder.y) * t });
      return { lines: [[j.shoulder, dot], [dot, j.knee]], dot };
    },
    arc: (j, ghost) => ({ center: j.knee, from: j.hip, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.ankle) && angleAt(j.hip, j.knee, j.ankle) > 120) f.push({ key: 'feetFar', msg: 'Keep your feet close to your hips' });
      return f;
    },
    cues: {
      more: 'Lift your hips a little higher',
      hold: 'Hold it up',
      lower: 'Good! Now lower your hips slowly',
      holdBroken: 'Keep your hips up a little longer',
      partial: 'Almost! Lift a little higher next time',
      done: 'Bridges complete. Excellent!',
      visibility: 'Make sure your shoulder, hip and knee are in view',
    },
  },

  // ───────── Ankle & balance ─────────
  calfRaise: {
    id: 'calfRaise',
    load: 'toes',
    part: 'Ankle & balance',
    name: 'Calf Raises',
    short: 'Calf Raises',
    view: 'Side view · standing',
    posture: 'standing',
    range: [10, 45],
    minAttempt: 6,
    why: 'Strengthens the calf and ankle for walking, stairs and balance.',
    setup: [
      'Prop the phone side-on at ankle height, about 2 m away, so your feet are clearly visible.',
      'Stand tall holding a counter or chair back, feet hip-width apart.',
      'Rise up onto your toes, hold, then lower your heels slowly.',
    ],
    direction: 'up',
    restAt: 5,
    fromStart: 10,
    required: ['knee', 'ankle', 'heel', 'toe'],
    // How far the heel lifts: the foot's tilt from flat, in degrees.
    smoothness: false, // too small a movement to judge
    metric: (j) => angleAbove(j.toe, j.heel),
    working: (j) => [ok(j.hip) ? [j.hip, j.knee] : null, [j.knee, j.ankle], [j.heel, j.toe]].filter(Boolean),
    joint: (j) => j.ankle,
    ghost: (j, target) => {
      const r = len(sub(j.heel, j.toe));
      const back = Math.sign(j.heel.x - j.toe.x) || -1;
      const rad = (target * Math.PI) / 180;
      const t = add(j.toe, { x: back * r * Math.cos(rad), y: -r * Math.sin(rad) });
      return { lines: [[j.toe, t]], dot: t };
    },
    arc: (j, ghost) => ({ center: j.toe, from: j.heel, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.hip) && angleAt(j.hip, j.knee, j.ankle) < 160) f.push({ key: 'kneesBent', msg: 'Keep your knees straight' });
      return f;
    },
    cues: {
      more: 'Rise up a little higher',
      hold: 'Hold up on your toes',
      lower: 'Good! Now lower your heels slowly',
      holdBroken: 'Stay up a moment longer',
      partial: 'Almost! Rise a little higher next time',
      done: 'Calf raises complete. Well done!',
      visibility: 'Make sure your knee, ankle and foot are in view',
    },
  },

  balance: {
    id: 'balance',
    load: 'oneLeg',
    part: 'Ankle & balance',
    name: 'Single-Leg Balance',
    short: 'Balance',
    view: 'Front view · standing',
    posture: 'standingFront',
    range: [5, 40],
    smoothness: false, // a hold, not a movement
    unit: '%',
    minAttempt: 4,
    why: 'Improves balance and steadiness, which helps prevent falls.',
    setup: [
      'Prop the phone facing you, about 2.5 m away, so both legs are in view.',
      'Stand next to a counter or chair back, with a hand on it or just above it.',
      'Lift one foot off the floor and balance for as long as the timer asks, then put it down.',
    ],
    direction: 'up',
    restAt: 3,
    fromStart: 8,
    switchBy: 3,
    required: ['hip', 'knee', 'ankle'],
    // How high the foot is lifted, as a % of leg length.
    metric: (j) => {
      if (!ok(j.oppAnkle)) return 0;
      const leg = len(sub(j.hip, j.knee)) + len(sub(j.knee, j.ankle)) || 1;
      return ((j.oppAnkle.y - j.ankle.y) / leg) * 100;
    },
    working: (j) => [[j.hip, j.knee], [j.knee, j.ankle]],
    joint: (j) => j.knee,
    ghost: (j, target) => {
      const leg = len(sub(j.hip, j.knee)) + len(sub(j.knee, j.ankle));
      const ground = ok(j.oppAnkle) ? j.oppAnkle.y : j.ankle.y;
      const t = { x: j.ankle.x, y: ground - (target / 100) * leg };
      return { lines: [[j.knee, t]], dot: t, guideY: t.y };
    },
    arc: (j, ghost) => ({ center: j.knee, from: j.ankle, to: ghost.dot }),
    checks: (j) => {
      const f = [];
      if (ok(j.shoulder) && ok(j.oppShoulder) && ok(j.oppHip) && angleFromVertical(mid(j.shoulder, j.oppShoulder), mid(j.hip, j.oppHip)) > 12) {
        f.push({ key: 'sway', msg: 'Stand tall and steady' });
      }
      return f;
    },
    cues: {
      more: 'Lift your foot a little higher',
      hold: 'Balance… keep steady',
      lower: 'Well balanced! Now put your foot down',
      holdBroken: 'Try to keep your foot up a little longer',
      partial: 'Good try! Hold the balance a little longer next time',
      done: 'Balance practice complete. Great job!',
      visibility: 'Make sure both legs are in view',
    },
  },
};

// Helpers for the arm exercises.
function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
/** Choose the working arm: the one most visible (side view) or the one moving (front view). */
function pickArm(j0, j1, current, mode) {
  const vis = (j) => ((j.shoulder?.v ?? 0) + (j.elbow?.v ?? 0) + (j.wrist?.v ?? 0)) / 3;
  const lift = (j) => (ok(j.hip) && ok(j.shoulder) && ok(j.elbow) ? angleAt(j.hip, j.shoulder, j.elbow) : 0);
  const score = mode === 'moving' ? lift : vis;
  const margin = mode === 'moving' ? 8 : 0.15;
  const s0 = score(j0), s1 = score(j1);
  if (current == null) return s0 >= s1 ? 0 : 1;
  if (current === 0 && s1 > s0 + margin) return 1;
  if (current === 1 && s0 > s1 + margin) return 0;
  return current;
}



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
  shoulderFlexion: { icon: '🙋', goal: (t) => tr('Raise your arm forward to {t}°', { t }), intro: 'Keep your elbow straight and raise your arm forwards.',
    help: 'Angle between your side and your upper arm (180° = straight up).' },
  shoulderAbduction: { icon: '🤸', goal: (t) => tr('Raise your arm out to the side to {t}°', { t }), intro: 'Keep your elbow straight and raise your arm out to the side.',
    help: 'Angle between your side and your upper arm, seen from the front.' },
  elbowFlexion: { icon: '💪', goal: (t) => tr('Bend your elbow to {t}°', { t }), intro: 'Keep your elbow by your side and bend it.',
    help: 'Elbow angle at the full bend (lower = more bend; 180° = straight).' },
  bridge: { icon: '🌉', goal: (t) => tr('Lift your hips until your body is at {t}°', { t }), intro: 'Squeeze your buttocks and lift your hips.',
    help: 'Angle at the hip between shoulder and knee (180° = a straight line).' },
  calfRaise: { icon: '🦶', goal: (t) => tr('Rise on your toes until your foot tilts {t}°', { t }), intro: 'Rise up onto your toes.',
    help: 'How far the foot tilts up from flat as the heel lifts.' },
  balance: { icon: '🧘', goal: (t) => tr('Lift one foot {t}% of your leg length off the floor', { t }), intro: 'Lift one foot and keep your balance.',
    help: 'How high the foot is lifted, as a percentage of leg length. The hold time is the balance time.' },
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
