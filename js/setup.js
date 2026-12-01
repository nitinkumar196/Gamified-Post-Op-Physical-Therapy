// Set-up check ("Floor Portal lite"), run before each exercise:
// 1. a short spoken safety checklist the patient confirms by tapping
// 2. a position check on the live camera: footprints show where the feet
//    should be, and pose tracking confirms the patient is in a spot where
//    the whole movement will stay in view.
// Pure logic, no DOM, so it can be unit-tested.
import { TRACKING } from './config.js';
import { angleAt, angleFromHorizontal, len, sub } from './geometry.js';
import { EXERCISES } from './exercises.js';

export const SAFETY = {
  kneeExtension: [
    'My chair is steady and has no wheels',
    'The floor around my feet is clear of rugs and cables',
    'I am sitting all the way back in the chair',
  ],
  miniSquat: [
    'The floor is clear of rugs, cables and clutter',
    'Something sturdy to hold is within reach',
    'I am wearing grippy shoes or bare feet, not socks',
  ],
  sitToStand: [
    'My chair is steady, has no wheels and is against a wall',
    'The floor in front of me is clear of rugs and cables',
    'Someone is nearby, or I have something to hold if I feel unsteady',
  ],
  heelSlide: [
    'I am lying on a firm bed or mat, not near the edge',
    'My heel can slide easily (sock on, or a towel under it)',
    'I can get up slowly and safely afterwards',
  ],
  slr: [
    'I am lying on a firm bed or mat, not near the edge',
    'My other knee is bent with that foot flat',
    'I will breathe normally and not hold my breath',
  ],
  hipAbduction: [
    'I am holding a steady chair back or counter',
    'The floor is clear of rugs, cables and clutter',
    'There is space to move my leg out to the side',
  ],
  shoulderFlexion: [
    'There is nothing above or in front of me that my arm could hit',
    'I am standing or sitting steadily',
    'I will only lift as far as is comfortable, without sharp pain',
  ],
  shoulderAbduction: [
    'There is space beside me to lift my arm out to the side',
    'I am standing or sitting steadily',
    'I will only lift as far as is comfortable, without sharp pain',
  ],
  elbowFlexion: [
    'I am standing or sitting steadily',
    'Nothing is in the way of my hand',
    'I will move slowly and stop if it hurts sharply',
  ],
  bridge: [
    'I am lying on a firm bed or mat, not near the edge',
    'My feet are flat and close to my hips',
    'I will breathe normally and not hold my breath',
  ],
  calfRaise: [
    'I am holding a steady counter or chair back',
    'The floor is clear of rugs, cables and clutter',
    'I am wearing grippy shoes or bare feet, not socks',
  ],
  balance: [
    'A counter or chair back is right next to me to grab',
    'The floor is clear of rugs, cables and clutter',
    'Someone is nearby, or I can sit down straight away if I wobble',
  ],
};

export const HOLD_STILL_MS = 1500;

const seen = (p) => p && p.v >= TRACKING.minVisibility;

/**
 * Checks whether the patient is in a good starting position.
 * j: joints in display pixels (one side), w/h: frame size.
 * Directions are given relative to the body (forward/back), because the patient
 * is side-on to the camera, where screen left/right means nothing to them.
 * Returns { ok, msg, foot: {x, y} | null, from: {x, y} | null }
 *   foot = where the footprints should be drawn, from = where the foot is now (for an arrow).
 */
export function positionCheck(id, j, w, h) {
  const posture = EXERCISES[id]?.posture ?? 'standing';
  if (posture === 'upper' || posture === 'upperFront') return armCheck(id, j, w, h);
  if (!['hip', 'knee', 'ankle'].every((k) => seen(j[k]))) {
    return { ok: false, msg: 'Make sure your hip, knee and ankle are in view', foot: null, from: null };
  }
  const shin = len(sub(j.knee, j.ankle));
  const leg = len(sub(j.hip, j.knee)) + shin;
  const here = { x: j.ankle.x, y: j.ankle.y };

  if (leg < 0.28 * Math.min(w, h)) {
    return { ok: false, msg: 'Come a little closer to the camera', foot: here, from: null };
  }
  if (j.ankle.y > 0.97 * h) {
    return { ok: false, msg: 'Move a little further from the camera so your feet are in view', foot: here, from: null };
  }

  // The whole leg must be inside the picture.
  const inside = (p) => p.x > 0.02 * w && p.x < 0.98 * w;
  if (!inside(j.hip) || !inside(j.knee) || !inside(j.ankle)) {
    const foot = { x: Math.min(0.75 * w, Math.max(0.25 * w, j.ankle.x)), y: j.ankle.y };
    return { ok: false, msg: 'Move towards the middle of the picture', foot, from: here };
  }

  if (posture === 'lying') {
    if (angleFromHorizontal(j.hip, j.ankle) > 30 && angleAt(j.hip, j.knee, j.ankle) > 150) {
      return { ok: false, msg: 'Lie down on your back with your leg straight to start', foot: null, from: null };
    }
    return { ok: true, msg: 'Perfect, stay there', foot: here, from: null };
  }

  if (posture === 'seated') {
    if (angleFromHorizontal(j.hip, j.knee) > 35) {
      return { ok: false, msg: 'Sit down on the chair to start', foot: null, from: null };
    }
    return { ok: true, msg: 'Perfect, stay there', foot: here, from: null };
  }

  if (posture === 'seatedExtend') {
    if (angleFromHorizontal(j.hip, j.knee) > 35) {
      return { ok: false, msg: 'Sit down on the chair to start', foot: null, from: null };
    }
    // When the knee straightens, the foot swings out in front by about a shin length.
    const dir = Math.sign(j.knee.x - j.hip.x) || 1;
    const margin = 0.03 * w;
    const reachX = j.knee.x + dir * shin * 0.95;
    const over = dir > 0 ? reachX - (w - margin) : margin - reachX;
    if (over > 0) {
      const foot = { x: j.ankle.x - dir * over, y: j.ankle.y };
      return { ok: false, msg: 'Move your chair back a little so your leg has room to straighten', foot, from: here };
    }
    return { ok: true, msg: 'Perfect, stay there', foot: here, from: null };
  }

  // Standing exercises: stand tall, feet in the middle of the picture.
  if (angleAt(j.hip, j.knee, j.ankle) < 155) {
    return { ok: false, msg: 'Stand up tall to start', foot: here, from: null };
  }
  const x0 = 0.2 * w, x1 = 0.8 * w;
  if (j.ankle.x < x0 || j.ankle.x > x1) {
    const target = Math.min(x1, Math.max(x0, j.ankle.x));
    const screenDir = Math.sign(target - j.ankle.x);
    // Which way the patient faces: toes point forward.
    const facing = posture !== 'standingFront' && seen(j.toe) ? Math.sign(j.toe.x - j.ankle.x) : 0;
    const msg = facing === 0 ? 'Move towards the middle of the picture'
      : `Take a small step ${screenDir === facing ? 'forward' : 'back'}`;
    return { ok: false, msg, foot: { x: target, y: j.ankle.y }, from: here };
  }
  return { ok: true, msg: 'Perfect, stay there', foot: here, from: null };
}

/** Arm exercises: shoulder, elbow and hip in view, and room above for a raised arm. */
function armCheck(id, j, w, h) {
  if (!['shoulder', 'elbow', 'hip'].every((k) => seen(j[k]))) {
    return { ok: false, msg: 'Make sure your shoulder, elbow and hip are in view', foot: null, from: null };
  }
  const torso = len(sub(j.shoulder, j.hip));
  const arm = len(sub(j.shoulder, j.elbow)) * 2;
  const here = seen(j.ankle) ? { x: j.ankle.x, y: j.ankle.y } : null;
  if (torso < 0.18 * Math.min(w, h)) return { ok: false, msg: 'Come a little closer to the camera', foot: here, from: null };
  if (j.shoulder.x < 0.2 * w || j.shoulder.x > 0.8 * w) {
    const foot = here ? { x: Math.min(0.75 * w, Math.max(0.25 * w, here.x)), y: here.y } : null;
    return { ok: false, msg: 'Move towards the middle of the picture', foot, from: here };
  }
  if (id !== 'elbowFlexion' && j.shoulder.y - arm < 0.02 * h) {
    return { ok: false, msg: 'Move a little further from the camera so your raised arm stays in view', foot: here, from: null };
  }
  return { ok: true, msg: 'Perfect, stay there', foot: here, from: null };
}
