// Keeps the estimated joint load (load.js) of each exercise for the clinician
// page: the peak and average at each joint while moving or holding.
//
// Everything is per kg of body weight (N·m/kg). That is the usual way to compare
// people, and it keeps the patient's weight on their own device: a load in N·m
// next to one per kg would give the weight away.
// Pure logic, no DOM, so it can be unit-tested.
import { LOAD_LOG, TRACKING } from './config.js';

export const LOAD_JOINTS = {
  hip: 'Hip', knee: 'Knee', ankle: 'Ankle', shoulder: 'Shoulder', elbow: 'Elbow',
  standingHip: 'Standing hip', // one-leg exercises: the hip of the leg that stays on the floor
};

const sideOf = (landmark) => (landmark % 2 ? 0 : 1); // odd landmarks are on the left

export class LoadLog {
  constructor() { this.joints = {}; this.sec = 0; this.t = null; }

  /** Feed one frame while working. loads: from jointLoads(); side: working side; pts: tracked joints. */
  push(t, loads, side, pts, oneLeg = false) {
    const dt = this.t == null ? 0 : Math.min(250, Math.max(0, t - this.t)) / 1000; // a gap in tracking isn't time under load
    this.t = t;
    if (!loads || !dt) return;
    // With both feet down each leg is given half the weight, so the working one says it all.
    const used = (landmark) => oneLeg || sideOf(landmark) === side;
    if (loads.limbs.some((l) => used(l.a) && [l.a, l.b].some((i) => !(pts[i].v >= TRACKING.minVisibility)))) return;
    this.sec += dt;
    for (const j of loads.joints) {
      if (!used(j.at)) continue;
      const name = sideOf(j.at) === side ? j.name : 'standingHip';
      (this.joints[name] ??= []).push([j.perKg, dt]);
    }
  }

  /** The patient is resting: time until the next rep doesn't count. */
  pause() { this.t = null; }

  /** { sec, joints: { knee: { peak, mean } } } per kg of body weight, or null if there was too little to judge. */
  summary() {
    if (this.sec < LOAD_LOG.minSec) return null;
    const joints = {};
    for (const [name, values] of Object.entries(this.joints)) {
      const total = values.reduce((s, [, dt]) => s + dt, 0);
      const mean = values.reduce((s, [v, dt]) => s + v * dt, 0) / total;
      // The level passed only 5% of the time, so one bad frame can't set the peak.
      let left = total * (1 - LOAD_LOG.peakShare), peak = 0;
      for (const [v, dt] of [...values].sort((a, b) => b[0] - a[0])) { peak = v; left -= dt; if (left <= 0) break; }
      if (peak >= LOAD_LOG.least) joints[name] = { peak: +peak.toFixed(3), mean: +mean.toFixed(3) };
    }
    return Object.keys(joints).length ? { sec: +this.sec.toFixed(1), joints } : null;
  }
}

/**
 * One exercise across saved sessions, for the clinician page, or null without data.
 * main: the joint that carries most, the same one throughout so sessions compare.
 * Returns { main, points: [{ date, level, value }], latest: { date, level, sec, joints: [{ name, peak, mean }] } }.
 */
export function loadHistory(sessions, exerciseId) {
  const seen = [];
  for (const s of sessions) {
    const e = s.exercises.find((x) => x.id === exerciseId && x.load?.joints);
    if (!e) continue;
    const joints = Object.keys(LOAD_JOINTS).filter((k) => Number.isFinite(e.load.joints[k]?.peak) && Number.isFinite(e.load.joints[k].mean))
      .map((name) => ({ name, peak: e.load.joints[name].peak, mean: e.load.joints[name].mean }));
    if (joints.length) seen.push({ date: s.startedAt, level: e.level, sec: Number(e.load.sec) || 0, joints });
  }
  if (!seen.length) return null;
  const average = (name) => {
    const v = seen.flatMap((s) => s.joints.filter((j) => j.name === name).map((j) => j.peak));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  const main = Object.keys(LOAD_JOINTS).reduce((a, b) => (average(b) > average(a) ? b : a));
  const points = seen.flatMap((s) => s.joints.filter((j) => j.name === main).map((j) => ({ date: s.date, level: s.level, value: j.peak })));
  const latest = seen.at(-1);
  return { main, points, latest: { ...latest, joints: [...latest.joints].sort((a, b) => b.peak - a.peak) } };
}
