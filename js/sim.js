// Demo mode: a simulated patient that produces MediaPipe-shaped landmarks.
// It drives exactly the same pipeline as the camera, so every feature can be
// shown even without a camera or in poor lighting. Some reps fall short or have
// a form fault on purpose, to show the feedback.
import { rotate, add, scale, sub, unit, len } from './geometry.js';

const W = 1280, H = 720;
const ease = (x) => x * x * (3 - 2 * x);

// Piecewise cycle: rest → rise → hold → lower → rest. Returns 0..1 of peak.
function cycle(t, { rest1, rise, hold, lower, rest2 }) {
  const T = rest1 + rise + hold + lower + rest2;
  const k = Math.floor(t / T);
  let u = t - k * T;
  let f;
  if (u < rest1) f = 0;
  else if ((u -= rest1) < rise) f = ease(u / rise);
  else if ((u -= rise) < hold) f = 1;
  else if ((u -= hold) < lower) f = 1 - ease(u / lower);
  else f = 0;
  return { rep: k, f };
}

const noise = (t, k) => Math.sin(t * 7.3 + k) * 0.8 + Math.sin(t * 3.1 + k * 2) * 0.5;
const rad = (d) => (d * Math.PI) / 180;

// How far off-position each demo patient starts, so the set-up check has something to fix.
const START_OFFSET = { kneeExtension: 380, miniSquat: 460, sitToStand: 0, heelSlide: 500, slr: 500, hipAbduction: 480 };

export class Simulator {
  constructor() { this.setExercise('kneeExtension'); }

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

  /** Returns { landmarks (normalised, 33), figure (pixel points for drawing) }. */
  frame(now) {
    const t = this.mode === 'exercise' ? (now - this.t0) / 1000 : 0;
    const make = {
      miniSquat: (x) => this.#squat(x), sitToStand: (x) => this.#sitToStand(x), heelSlide: (x) => this.#heelSlide(x),
      slr: (x) => this.#slr(x), hipAbduction: (x) => this.#hipAbduction(x),
    }[this.id] ?? ((x) => this.#kneeExt(x));
    const raw = make(t);
    const dx = this.#offset(now);
    const P = { kind: raw.kind, dx, chair: raw.chair, farVis: raw.farVis };
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v === 'object' && 'x' in v) P[k] = { x: v.x + dx, y: v.y };
    }
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
    const set = (i, p, v) => { lm[i] = { x: p.x / W, y: p.y / H, z: 0, visibility: v }; };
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
    return { landmarks: lm, figure: P };
  }

  #kneeExt(t) {
    const { rep, f } = cycle(t, { rest1: 1.2, rise: 1.6, hold: 2.6, lower: 1.4, rest2: 0.8 });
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
