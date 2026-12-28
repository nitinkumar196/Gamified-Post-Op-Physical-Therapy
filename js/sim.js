// Demo mode: a simulated patient that produces MediaPipe-shaped landmarks.
// It drives exactly the same pipeline as the camera, so every feature can be
// shown even without a camera or in poor lighting. Some reps fall short or have
// a form fault on purpose, to show the feedback.
import { rotate, add, scale, sub, unit, len } from './geometry.js';

const W = 1280, H = 720;
const ease = (x) => x * x * (3 - 2 * x);
const M_PER_PX = 0.0025; // the figure is about 1.7 m tall
const HALF_WIDTH = 50;   // near and far side of the body sit this far in front of and behind its middle (px)

// Piecewise cycle: rest → rise → hold → lower → rest. Returns 0..1 of peak.
// hesitate: that rep is lifted in two goes, to show a low smoothness score.
function cycle(t, { rest1, rise, hold, lower, rest2, hesitate = -1 }) {
  const T = rest1 + rise + hold + lower + rest2;
  const k = Math.floor(t / T);
  let u = t - k * T;
  let f;
  if (u < rest1) f = 0;
  else if ((u -= rest1) < rise) {
    const x = u / rise;
    f = k === hesitate ? (x < 0.5 ? 0.5 * ease(2 * x) : 0.5 + 0.5 * ease(2 * x - 1)) : ease(x);
  }
  else if ((u -= rise) < hold) f = 1;
  else if ((u -= hold) < lower) f = 1 - ease(u / lower);
  else f = 0;
  return { rep: k, f };
}

const noise = (t, k) => Math.sin(t * 7.3 + k) * 0.8 + Math.sin(t * 3.1 + k * 2) * 0.5;
const rad = (d) => (d * Math.PI) / 180;

// How far off-position each demo patient starts, so the set-up check has something to fix.
const START_OFFSET = {
  kneeExtension: 380, miniSquat: 460, sitToStand: 0, heelSlide: 500, slr: 500, hipAbduction: 480,
  shoulderFlexion: 460, shoulderAbduction: 480, elbowFlexion: 460, bridge: 600, calfRaise: 460, balance: 480,
};

export class Simulator {
  constructor() { this.turn = 0; this.setExercise('kneeExtension'); }

  /** Turn the demo patient away from the ideal view, to show the 3D angle correction. */
  setTurn(degrees) { this.turn = degrees; }

  // mode: 'wait' (resting in the wrong spot, during the safety checklist),
  //       'arrive' (moving into place, during the position check),
  //       'exercise' (doing reps). Without a set-up check, start() goes straight to reps.
  setExercise(id) { this.id = id; this.mode = 'wait'; this.t0 = performance.now(); }
  arrive() { this.mode = 'arrive'; this.arriveT = performance.now(); }
  start() { if (this.mode !== 'exercise') { this.mode = 'exercise'; this.t0 = performance.now(); } }

  /** Horizontal offset: starts too far right so the position check has something to fix. */
  #offset(now) {
    if (this.mode === 'exercise') return 0;
    const far = START_OFFSET[this.id] ?? 0;
    if (this.mode === 'wait') return far;
    const k = Math.min(1, Math.max(0, (now - this.arriveT - 1800) / 2200));
    return far * (1 - k * k * (3 - 2 * k));
  }

  /** Returns { landmarks (normalised, 33), world (metres, 33), figure (pixel points for drawing) }. */
  frame(now) {
    const t = this.mode === 'exercise' ? (now - this.t0) / 1000 : 0;
    const make = {
      miniSquat: (x) => this.#squat(x), sitToStand: (x) => this.#sitToStand(x), heelSlide: (x) => this.#heelSlide(x),
      slr: (x) => this.#slr(x), hipAbduction: (x) => this.#hipAbduction(x),
      shoulderFlexion: (x) => this.#shoulderFlexion(x), shoulderAbduction: (x) => this.#shoulderAbduction(x),
      elbowFlexion: (x) => this.#elbowFlexion(x), bridge: (x) => this.#bridge(x),
      calfRaise: (x) => this.#calfRaise(x), balance: (x) => this.#balance(x),
    }[this.id] ?? ((x) => this.#kneeExt(x));
    const raw = make(t);
    const dx = this.#offset(now);
    const P = { kind: raw.kind, dx, chair: raw.chair, farVis: raw.farVis };
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v === 'object' && 'x' in v) P[k] = { x: v.x + dx, y: v.y };
    }
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
    const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
    // Give the flat figure depth, then turn it about a vertical axis through the hip.
    // The camera only sees the turned x and y; world points keep the depth too.
    const cos = Math.cos(rad(this.turn)), sin = Math.sin(rad(this.turn));
    const cx = P.hip.x, cy = P.hip.y, side = P.kind === 'front' ? 0 : HALF_WIDTH;
    const spin = (p, z) => ({ x: cx + (p.x - cx) * cos + z * sin, y: p.y, z: z * cos - (p.x - cx) * sin });
    const set = (i, p, v) => {
      const q = spin(p, i === 0 ? 0 : i % 2 ? side : -side); // odd = far (left) side, even = near side
      lm[i] = { x: q.x / W, y: q.y / H, z: 0, visibility: v };
      world[i] = { x: (q.x - cx) * M_PER_PX, y: (q.y - cy) * M_PER_PX, z: q.z * M_PER_PX, visibility: v };
    };
    // Near side = anatomical right (12, 14, 16, 24, 26, 28, 30, 32); far side = left.
    set(0, P.head, 0.99);
    set(12, P.shoulder, 0.97);
    set(11, P.farShoulder ?? add(P.shoulder, { x: -6, y: 2 }), P.farShoulder ? 0.95 : 0.6);
    set(14, P.elbow, 0.9); set(16, P.wrist, 0.9);
    set(13, P.farElbow ?? add(P.elbow, { x: -6, y: 2 }), P.farElbow ? 0.9 : 0.5);
    set(15, P.farWrist ?? add(P.wrist, { x: -6, y: 2 }), P.farWrist ? 0.9 : 0.5);
    set(24, P.hip, 0.97); set(26, P.knee, 0.97); set(28, P.ankle, 0.96);
    set(30, P.heel, 0.9); set(32, P.toe, 0.9);
    const fv = P.farVis ?? [0.6, 0.55, 0.5];
    set(23, P.farHip, fv[0]); set(25, P.farKnee, fv[1]); set(27, P.farAnkle, fv[2]);
    set(29, add(P.farAnkle, { x: -10, y: 8 }), 0.4); set(31, add(P.farAnkle, { x: 35, y: 10 }), 0.4);
    let figure = P;
    if (this.turn) {
      figure = { ...P };
      for (const [k, v] of Object.entries(P)) {
        if (v && typeof v === 'object' && 'x' in v) figure[k] = spin(v, k === 'head' || k === 'torsoDir' ? 0 : k.startsWith('far') ? side : -side);
      }
      if (P.chair) {
        const seat = (x) => spin({ x: x + dx, y: 0 }, 0).x - dx;
        figure.chair = { ...P.chair, x0: seat(P.chair.x0), x1: seat(P.chair.x1) };
      }
    }
    return { landmarks: lm, world, figure };
  }

  #kneeExt(t) {
    const { rep, f } = cycle(t, { rest1: 1.2, rise: 1.6, hold: 2.6, lower: 1.4, rest2: 0.8, hesitate: 1 });
    const peaks = [170, 168, 148, 171, 167, 166, 169];
    const peak = peaks[rep % peaks.length];
    const knee = 92 + (peak - 92) * f + noise(t, 1);
    const lean = rep % peaks.length === 3 ? 50 * f : 4; // rep 4 leans back: form fault

    const hip = { x: 560, y: 430 };
    const kneeP = { x: 735, y: 442 };
    const uKH = { x: (hip.x - kneeP.x) / 175.4, y: (hip.y - kneeP.y) / 175.4 };
    const shinDir = rotate(uKH, -knee);
    const ankle = add(kneeP, scale(shinDir, 185));
    const footDir = rotate(shinDir, -90);
    const toe = add(ankle, scale(footDir, 48));
    const heel = add(ankle, scale(footDir, -12));
    const torsoDir = rotate({ x: 0, y: -1 }, -lean);
    const shoulder = add(hip, scale(torsoDir, 230));
    const head = add(shoulder, scale(rotate(torsoDir, 8), 62));
    const elbow = add(shoulder, { x: 40, y: 120 });
    const wrist = add(elbow, { x: 70, y: 40 });
    const farKnee = { x: 725, y: 446 };
    return {
      kind: 'seated', chair: { x0: 470, x1: 700, y: 462 }, head, shoulder, elbow, wrist, hip, knee: kneeP, ankle, toe, heel,
      farHip: { x: 552, y: 434 }, farKnee, farAnkle: { x: 728, y: 630 },
    };
  }

  #squat(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.5, hold: 1.6, lower: 1.4, rest2: 0.8 });
    const peaks = [56, 54, 32, 55, 58, 53, 57]; // knee flexion in degrees
    const r = rep % peaks.length;
    const flex = peaks[r] * f + Math.abs(noise(t, 2)) * 0.6;
    const a = 0.45 * flex, b = 0.55 * flex;
    const lean = 0.5 * flex + (r === 3 ? 34 * f : 0); // rep 4 leans too far: "chest up"

    const ankle = { x: 660, y: 640 };
    const knee = add(ankle, scale(rotate({ x: 0, y: -1 }, a), 160));
    const hip = add(knee, scale(rotate({ x: 0, y: -1 }, -b), 160));
    const torsoDir = rotate({ x: 0, y: -1 }, lean);
    const shoulder = add(hip, scale(torsoDir, 200));
    const head = add(shoulder, scale(torsoDir, 55));
    const elbow = add(shoulder, scale(rotate(torsoDir, 135), 100));
    const wrist = add(elbow, scale(rotate(torsoDir, 100), 95));
    return {
      kind: 'standing', head, shoulder, elbow, wrist, hip, knee, ankle,
      toe: add(ankle, { x: 50, y: 4 }), heel: add(ankle, { x: -14, y: 6 }),
      farHip: add(hip, { x: -8, y: 3 }), farKnee: add(knee, { x: -10, y: 2 }), farAnkle: add(ankle, { x: -10, y: 0 }),
    };
  }


  #sitToStand(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.8, hold: 1.4, lower: 1.8, rest2: 0.8 });
    const peaks = [172, 170, 142, 171, 169]; // knee angle at the top
    const r = rep % peaks.length;
    const kneeAng = 90 + (peaks[r] - 90) * f + noise(t, 3) * 0.5;
    const flex = 180 - kneeAng;
    const a = Math.min(flex * 0.2, 18), b = flex - a;
    const ankle = { x: 700, y: 640 };
    const knee = add(ankle, scale(rotate({ x: 0, y: -1 }, a), 165));
    const hip = add(knee, scale(rotate({ x: 0, y: -1 }, -b), 165));
    const lean = 8 + Math.sin(Math.PI * f) * 28 + (r === 3 ? 40 * f : 0); // rep 4: doesn't stand tall
    const torsoDir = rotate({ x: 0, y: -1 }, lean);
    const shoulder = add(hip, scale(torsoDir, 210));
    const head = add(shoulder, scale(torsoDir, 58));
    const elbow = add(shoulder, scale(rotate(torsoDir, 160), 100));
    const wrist = add(elbow, scale(rotate(torsoDir, 120), 85));
    return {
      kind: 'seated', chair: { x0: 500, x1: 680, y: 462 }, head, shoulder, elbow, wrist, hip, knee, ankle,
      toe: add(ankle, { x: 50, y: 4 }), heel: add(ankle, { x: -14, y: 6 }),
      farHip: add(hip, { x: -8, y: 3 }), farKnee: add(knee, { x: -10, y: 2 }), farAnkle: add(ankle, { x: -10, y: 0 }),
    };
  }

  /** Shared lying-down body: head to the left, legs to the right, on a bed. */
  #lyingBody(hip) {
    const shoulder = add(hip, { x: -240, y: -4 });
    return {
      shoulder, head: add(shoulder, { x: -62, y: -10 }),
      elbow: add(shoulder, { x: 95, y: 24 }), wrist: add(shoulder, { x: 185, y: 30 }),
    };
  }

  #heelSlide(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.8, hold: 1.4, lower: 1.6, rest2: 0.8 });
    const peaks = [95, 98, 128, 96, 99]; // smallest knee angle (most bend)
    const r = rep % peaks.length;
    const kneeAng = 175 - (175 - peaks[r]) * f + noise(t, 4) * 0.4;
    const L = 170;
    const hip = { x: 470, y: 520 };
    const d = 2 * L * Math.sin(rad(kneeAng) / 2);
    const lift = r === 3 ? 70 * f : 0; // rep 4: heel comes off the bed
    const ankle = { x: hip.x + d, y: hip.y - lift };
    const mid = scale(add(hip, ankle), 0.5);
    const u = unit(sub(ankle, hip));
    const half = len(sub(ankle, hip)) / 2;
    const up = Math.sqrt(Math.max(0, L * L - half * half));
    const knee = add(mid, scale({ x: u.y, y: -u.x }, up));
    return {
      kind: 'lying', hip, knee, ankle, ...this.#lyingBody(hip),
      toe: add(ankle, { x: 12, y: -44 }), heel: add(ankle, { x: -6, y: 8 }),
      farHip: add(hip, { x: 4, y: 3 }), farKnee: add(hip, { x: 172, y: 4 }), farAnkle: add(hip, { x: 342, y: 4 }),
    };
  }

  #slr(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.6, hold: 2.0, lower: 1.6, rest2: 0.8 });
    const peaks = [38, 37, 24, 37, 36]; // leg lift in degrees
    const r = rep % peaks.length;
    const e = rad(peaks[r] * f + noise(t, 5) * 0.4);
    const hip = { x: 470, y: 520 };
    const dir = { x: Math.cos(e), y: -Math.sin(e) };
    const ankle = add(hip, scale(dir, 340));
    const bend = r === 3 ? 48 * f : 0; // rep 4: knee bends
    const knee = add(add(hip, scale(dir, 170)), scale({ x: Math.sin(e), y: Math.cos(e) }, bend));
    return {
      kind: 'lying', hip, knee, ankle, ...this.#lyingBody(hip),
      toe: add(ankle, scale({ x: dir.y, y: -dir.x }, 45)), heel: add(ankle, { x: 6, y: 6 }),
      // Other knee bent, foot flat, as instructed
      farHip: add(hip, { x: 4, y: 3 }), farKnee: add(hip, { x: 120, y: -110 }), farAnkle: add(hip, { x: 230, y: 4 }),
    };
  }

  #hipAbduction(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.4, hold: 1.6, lower: 1.4, rest2: 0.8 });
    const peaks = [28, 27, 15, 28, 26]; // leg out from vertical
    const r = rep % peaks.length;
    const a = rad(3 + (peaks[r] - 3) * f + noise(t, 6) * 0.3);
    // Facing the camera: the patient's right side appears on the left of the picture.
    const hip = { x: 600, y: 340 }, farHip = { x: 680, y: 340 };
    const legDir = { x: -Math.sin(a), y: Math.cos(a) };
    const knee = add(hip, scale(legDir, 160));
    const ankle = add(hip, scale(legDir, 320));
    const lean = r === 3 ? 70 * f : 0; // rep 4: leans the body over
    const shoulder = { x: 575 + lean, y: 140 }, farShoulder = { x: 705 + lean, y: 140 };
    return {
      kind: 'front', hip, knee, ankle, shoulder, farShoulder,
      head: { x: 640 + lean * 1.2, y: 78 },
      elbow: add(shoulder, { x: -18, y: 100 }), wrist: add(shoulder, { x: -26, y: 195 }),
      farElbow: add(farShoulder, { x: 70, y: 85 }), farWrist: add(farShoulder, { x: 150, y: 95 }),
      toe: add(ankle, { x: -4, y: 20 }), heel: add(ankle, { x: 0, y: 6 }),
      farHip, farKnee: add(farHip, { x: 0, y: 160 }), farAnkle: add(farHip, { x: 0, y: 320 }),
      farVis: [0.95, 0.95, 0.95],
    };
  }


  /** Standing side-on body (facing right) with a given torso lean; arms are filled in by the caller. */
  #standingSide(lean = 0) {
    const ankle = { x: 640, y: 650 };
    const knee = add(ankle, { x: 0, y: -140 });
    const hip = add(knee, { x: 0, y: -140 });
    const torsoDir = rotate({ x: 0, y: -1 }, -lean); // positive lean = leaning back
    const shoulder = add(hip, scale(torsoDir, 170));
    const head = add(shoulder, scale(torsoDir, 48));
    return {
      kind: 'standing', ankle, knee, hip, shoulder, head, torsoDir,
      toe: add(ankle, { x: 45, y: 4 }), heel: add(ankle, { x: -12, y: 6 }),
      farHip: add(hip, { x: -8, y: 3 }), farKnee: add(knee, { x: -10, y: 2 }), farAnkle: add(ankle, { x: -10, y: 0 }),
    };
  }

  #shoulderFlexion(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.6, hold: 1.6, lower: 1.4, rest2: 0.8 });
    const peaks = [160, 158, 105, 160, 156];
    const r = rep % peaks.length;
    const a = 15 + (peaks[r] - 15) * f + noise(t, 7) * 0.4;
    const B = this.#standingSide(r === 3 ? 30 * f : 0); // rep 4: leans back
    const down = scale(B.torsoDir, -1);
    const armDir = rotate(down, -a);
    return { ...B, elbow: add(B.shoulder, scale(armDir, 90)), wrist: add(B.shoulder, scale(armDir, 175)) };
  }

  #elbowFlexion(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.4, hold: 1.4, lower: 1.4, rest2: 0.8 });
    const peaks = [55, 58, 100, 56, 60]; // smallest elbow angle
    const r = rep % peaks.length;
    const theta = 170 - (170 - peaks[r]) * f + noise(t, 8) * 0.4;
    const B = this.#standingSide(0);
    const upper = rotate({ x: 0, y: 1 }, -(r === 3 ? 45 * f : 4)); // rep 4: elbow drifts forward
    const elbow = add(B.shoulder, scale(upper, 90));
    const fore = rotate(scale(upper, -1), theta);
    return { ...B, elbow, wrist: add(elbow, scale(fore, 85)) };
  }

  /** Front-facing body sized so raised arms stay in view. */
  #frontArms(lean) {
    const hip = { x: 600, y: 400 }, farHip = { x: 680, y: 400 };
    const shoulder = { x: 575 + lean, y: 220 }, farShoulder = { x: 705 + lean, y: 220 };
    return {
      kind: 'front', hip, farHip, shoulder, farShoulder, head: { x: 640 + lean * 1.2, y: 160 },
      knee: add(hip, { x: 0, y: 140 }), ankle: add(hip, { x: 0, y: 280 }),
      farKnee: add(farHip, { x: 0, y: 140 }), farAnkle: add(farHip, { x: 0, y: 280 }),
      toe: add(hip, { x: -4, y: 298 }), heel: add(hip, { x: 0, y: 286 }),
      farElbow: add(farShoulder, { x: 10, y: 90 }), farWrist: add(farShoulder, { x: 12, y: 175 }),
      farVis: [0.95, 0.95, 0.95],
    };
  }

  #shoulderAbduction(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.6, hold: 1.6, lower: 1.4, rest2: 0.8 });
    const peaks = [128, 126, 80, 127, 124];
    const r = rep % peaks.length;
    const a = 12 + (peaks[r] - 12) * f + noise(t, 9) * 0.4;
    const B = this.#frontArms(r === 3 ? 60 * f : 0); // rep 4: leans the body over
    const dir = rotate({ x: 0, y: 1 }, a); // the patient's right arm goes out to the left of the picture
    return { ...B, elbow: add(B.shoulder, scale(dir, 90)), wrist: add(B.shoulder, scale(dir, 175)) };
  }

  #bridge(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.4, hold: 2.4, lower: 1.4, rest2: 0.8 });
    const peaks = [86, 84, 40, 85, 83]; // hip lift in pixels
    const r = rep % peaks.length;
    const lift = peaks[r] * f + noise(t, 10) * 0.4;
    const shoulder = { x: 230, y: 516 };
    const hip = { x: 470, y: 520 - lift };
    const knee = { x: 630, y: 380 };
    const slide = r === 3 ? f : 0; // rep 4: feet slide away
    const ankle = { x: 700 + 220 * slide, y: 525 - 85 * slide };
    return {
      kind: 'lying', shoulder, hip, knee, ankle,
      head: { x: 168, y: 506 }, elbow: { x: 320, y: 540 }, wrist: { x: 410, y: 546 },
      toe: add(ankle, { x: 48, y: 4 }), heel: add(ankle, { x: -10, y: 8 }),
      farHip: add(hip, { x: 4, y: 3 }), farKnee: add(knee, { x: -6, y: 4 }), farAnkle: add(ankle, { x: -6, y: 0 }),
    };
  }

  #calfRaise(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.2, hold: 1.4, lower: 1.2, rest2: 0.8 });
    const peaks = [28, 27, 15, 28, 26]; // foot tilt in degrees
    const r = rep % peaks.length;
    const e = rad(3 + (peaks[r] - 3) * f + noise(t, 11) * 0.3);
    const toe = { x: 700, y: 640 };
    const heel = add(toe, { x: -60 * Math.cos(e), y: -60 * Math.sin(e) });
    const ankle = add(heel, { x: 12, y: -18 });
    const knee = add(ankle, { x: r === 3 ? 40 * f : 0, y: -150 }); // rep 4: knees bend
    const hip = add(ankle, { x: 0, y: -300 });
    const shoulder = add(hip, { x: 0, y: -180 });
    const elbow = add(shoulder, { x: 60, y: 80 });
    return {
      kind: 'standing', toe, heel, ankle, knee, hip, shoulder, head: add(shoulder, { x: 0, y: -50 }),
      elbow, wrist: add(elbow, { x: 85, y: 10 }),
      farHip: add(hip, { x: -8, y: 3 }), farKnee: add(knee, { x: -10, y: 2 }), farAnkle: add(ankle, { x: -10, y: 0 }),
    };
  }

  #balance(t) {
    const { rep, f } = cycle(t, { rest1: 1.0, rise: 1.2, hold: 5.8, lower: 1.0, rest2: 0.8 });
    const peaks = [80, 78, 27, 80, 76]; // how far the foot lifts, in pixels
    const r = rep % peaks.length;
    const dy = peaks[r] * f + Math.abs(noise(t, 12)) * 0.3;
    const lean = r === 3 ? 60 * f : 0; // rep 4: sways over
    const hip = { x: 600, y: 340 }, farHip = { x: 680, y: 340 };
    const shoulder = { x: 575 + lean, y: 140 }, farShoulder = { x: 705 + lean, y: 140 };
    const ankle = { x: 600, y: 660 - dy };
    return {
      kind: 'front', hip, farHip, shoulder, farShoulder, head: { x: 640 + lean * 1.2, y: 78 },
      knee: { x: 600, y: 500 - dy * 0.15 }, ankle,
      toe: add(ankle, { x: -4, y: 20 }), heel: add(ankle, { x: 0, y: 6 }),
      farKnee: add(farHip, { x: 0, y: 160 }), farAnkle: add(farHip, { x: 0, y: 320 }),
      elbow: add(shoulder, { x: -40, y: 90 }), wrist: add(shoulder, { x: -60, y: 170 }),
      farElbow: add(farShoulder, { x: 70, y: 85 }), farWrist: add(farShoulder, { x: 150, y: 95 }),
      farVis: [0.95, 0.95, 0.95],
    };
  }

  /** Paint a simple room and a storyboard-style stick figure as the "camera" image. */
  draw(ctx, P) {
    ctx.fillStyle = '#eef3f8'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#dfe7ef'; ctx.fillRect(0, 660, W, 60);
    ctx.strokeStyle = '#c9d4df'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 660); ctx.lineTo(W, 660); ctx.stroke();
    // Window
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#c9d4df'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.roundRect(120, 90, 220, 170, 8); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(230, 90); ctx.lineTo(230, 260); ctx.moveTo(120, 175); ctx.lineTo(340, 175); ctx.stroke();
    ctx.fillStyle = '#ffd43b'; ctx.beginPath(); ctx.arc(290, 130, 22, 0, Math.PI * 2); ctx.fill();

    const stroke = (pts, w = 16, c = '#1f2a37') => {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    const c = P.dx || 0; // furniture moves with the patient
    if (P.kind === 'seated') {
      const { x0, x1, y } = P.chair;
      stroke([{ x: x0 + c, y: y - 202 }, { x: x0 + 10 + c, y: y - 2 }, { x: x0 + 10 + c, y: 655 }], 14, '#8a5a3b');
      stroke([{ x: x0 + c, y }, { x: x1 + c, y }], 14, '#8a5a3b');
      stroke([{ x: x1 - 10 + c, y }, { x: x1 - 10 + c, y: 655 }], 14, '#8a5a3b');
    } else if (P.kind === 'lying') {
      ctx.fillStyle = '#c9d8ea';
      ctx.beginPath(); ctx.roundRect(110 + c, 540, 980, 34, 10); ctx.fill();
      stroke([{ x: 130 + c, y: 574 }, { x: 130 + c, y: 655 }], 14, '#8a5a3b');
      stroke([{ x: 1070 + c, y: 574 }, { x: 1070 + c, y: 655 }], 14, '#8a5a3b');
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.roundRect(120 + c, 505, 120, 36, 14); ctx.fill();
    } else if (P.kind === 'front') {
      stroke([{ x: 830 + c, y: 235 }, { x: 830 + c, y: 655 }], 14, '#8a5a3b');
      stroke([{ x: 830 + c, y: 235 }, { x: 900 + c, y: 235 }], 14, '#8a5a3b');
    } else {
      // Support counter
      stroke([{ x: 990, y: 215 }, { x: 990, y: 655 }], 14, '#8a5a3b');
      stroke([{ x: 810, y: 215 }, { x: 1010, y: 215 }], 14, '#8a5a3b');
    }
    if (P.kind === 'front') {
      const midS = scale(add(P.shoulder, P.farShoulder), 0.5), midH = scale(add(P.hip, P.farHip), 0.5);
      stroke([P.farHip, P.farKnee, P.farAnkle]);
      stroke([P.hip, P.knee, P.ankle]);
      stroke([P.hip, P.farHip]);
      stroke([midS, midH]);
      stroke([P.shoulder, P.farShoulder]);
      stroke([P.shoulder, P.elbow, P.wrist], 13);
      stroke([P.farShoulder, P.farElbow, P.farWrist], 13);
    } else {
      stroke([P.farHip, P.farKnee, P.farAnkle], 13, '#5b6673');
      stroke([P.shoulder, P.elbow, P.wrist], 13);
      stroke([P.shoulder, P.hip, P.knee, P.ankle, P.toe]);
    }
    // Head with a face (looking at the camera when facing it, otherwise to the side)
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1f2a37'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.arc(P.head.x, P.head.y, 40, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const fx = P.kind === 'front' ? -16 : P.kind === 'lying' ? 0 : 0;
    const fy = P.kind === 'lying' ? -6 : 0;
    ctx.fillStyle = '#1f2a37';
    ctx.beginPath(); ctx.arc(P.head.x + 8 + fx, P.head.y - 8 + fy, 4.5, 0, Math.PI * 2); ctx.arc(P.head.x + 24 + fx, P.head.y - 8 + fy, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(P.head.x + 14 + fx, P.head.y + 4 + fy, 13, 0.2, Math.PI - 0.6); ctx.stroke();
  }
}

export const SIM_SIZE = { w: W, h: H };
