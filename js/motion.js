// Movement log for one exercise: smoothness of each lift and lowering, time
// spent at each angle, and where in the movement a pain report belongs.
//
// Smoothness is the log dimensionless jerk (LDLJ) of the joint angle:
//   LDLJ = −ln( T³ / v_peak² · ∫ (d²v/dt²)² dt ),   v = angular speed
// It has no units, so quick and slow, big and small movements compare fairly.
// Closer to zero is smoother; an ideal minimum-jerk movement gives −5.3 in
// theory, and about −4.7 here because the near-still ends are trimmed off.
//
// Differentiating three times amplifies camera jitter, so the angle is
// low-passed first with a Gaussian. Its width grows with the movement's
// length: with a fixed width, jitter would swamp slow movements and mark a
// careful patient as jerky. The filter keeps hesitations and stop-start
// movement but removes fast shaking: this measures control, not tremor.
import { SMOOTHNESS, PAIN_MAP } from './config.js';

const HZ = 50;
const DT = 1 / HZ;

/** Evenly spaced copy of [{t (ms), angle}] around a window; i0–i1 is the window itself. */
function resample(samples, from, to) {
  const s = samples.filter((p) => p.t >= from - 600 && p.t <= to + 600);
  const inside = s.filter((p) => p.t >= from && p.t <= to);
  if (inside.length < 6) return null;
  const a = Math.max(from, s[0].t), b = Math.min(to, s.at(-1).t);
  if (b - a < SMOOTHNESS.minMs) return null;
  if (inside.length / ((b - a) / 1000) < SMOOTHNESS.minFps) return null; // too few frames to judge

  // Linear interpolation onto a grid that keeps some margin for the filter.
  const g0 = s[0].t, n = Math.floor((s.at(-1).t - g0) / 1000 / DT) + 1;
  const grid = new Array(n);
  for (let i = 0, k = 0; i < n; i++) {
    const t = g0 + i * DT * 1000;
    while (k < s.length - 2 && s[k + 1].t < t) k++;
    const p = s[k], q = s[k + 1];
    const u = q.t > p.t ? Math.max(0, Math.min(1, (t - p.t) / (q.t - p.t))) : 0;
    grid[i] = p.angle + (q.angle - p.angle) * u;
  }
  return { grid, i0: Math.max(0, Math.round((a - g0) / 1000 / DT)), i1: Math.min(n - 1, Math.round((b - g0) / 1000 / DT)) };
}

/** Gaussian low-pass; sigmaMs is its width. */
function lowPass(y, sigmaMs) {
  const sigma = sigmaMs / 1000 / DT, half = Math.ceil(3 * sigma);
  return y.map((_, i) => {
    let sum = 0, wsum = 0;
    for (let k = -half; k <= half; k++) {
      if (i + k < 0 || i + k >= y.length) continue;
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      sum += w * y[i + k]; wsum += w;
    }
    return sum / wsum;
  });
}

/** Central-difference derivative. */
const diff = (y) => y.map((_, i) => {
  const a = Math.max(0, i - 1), b = Math.min(y.length - 1, i + 1);
  return b > a ? (y[b] - y[a]) / ((b - a) * DT) : 0;
});

/**
 * LDLJ of the single movement (up or down) inside a time window, or null if
 * it can't be judged: too short, too few frames, or cut off part-way.
 * rising: true if the angle increases during the movement.
 */
export function movementLDLJ(samples, from, to, rising) {
  const raw = resample(samples, from, to);
  if (!raw) return null;
  // First pass finds roughly how long the movement took; the second filters to match.
  const first = analyse(raw, rising, SMOOTHNESS.sigmaMs);
  if (!first) return null;
  return analyse(raw, rising, Math.max(SMOOTHNESS.sigmaMs, first.T * 1000 * SMOOTHNESS.sigmaShare))?.ldlj ?? null;
}

function analyse({ grid, i0, i1 }, rising, sigmaMs) {
  const y = lowPass(grid, sigmaMs).slice(i0, i1 + 1);
  const p = rising ? y : y.map((v) => -v);
  const lo = Math.min(...p), hi = Math.max(...p);
  if (hi - lo < SMOOTHNESS.minRange) return null;
  const at = (k) => (p[k] - lo) / (hi - lo);

  // The movement: from the last time it was near the start until it first gets near the end…
  let end = 0;
  while (end < p.length - 1 && at(end) < 0.9) end++;
  let start = end;
  while (start > 0 && at(start) >= 0.1) start--;
  const v = diff(p);
  const peakIn = (a, b) => { let m = 0; for (let i = a; i <= b; i++) m = Math.max(m, Math.abs(v[i])); return m; };
  const vp = peakIn(start, end);
  if (!vp) return null;
  // …widened to where it is practically still.
  while (start > 0 && Math.abs(v[start]) > 0.05 * vp) start--;
  while (end < p.length - 1 && Math.abs(v[end]) > 0.05 * vp) end++;
  if (Math.abs(v[start]) > 0.2 * vp || Math.abs(v[end]) > 0.2 * vp) return null; // cut off mid-movement

  const T = (end - start) * DT;
  if (T * 1000 < SMOOTHNESS.minMs) return null;
  const jerk = diff(diff(v));
  let integral = 0;
  for (let i = start; i <= end; i++) integral += jerk[i] ** 2 * DT;
  if (!integral) return null;
  return { T, ldlj: -Math.log((T ** 3 / vp ** 2) * integral) };
}

/** LDLJ → an easy 0–100 score for the patient (our own scale, not a clinical one). */
export function smoothnessScore(ldlj) {
  if (!Number.isFinite(ldlj)) return null;
  const { best, worst } = SMOOTHNESS;
  return Math.round(100 * Math.max(0, Math.min(1, (ldlj - worst) / (best - worst))));
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

export class MotionLog {
  /** direction: the exercise's; scored: false for holds and tiny movements. */
  constructor({ direction = 'up', scored = true } = {}) {
    this.up = direction === 'up';
    this.scored = scored;
    this.samples = [];      // { t, angle, state }, last 30 s
    this.seconds = {};      // time spent in each angle bin while moving or holding
    this.values = [];       // LDLJ of every judged movement
    this.rep = null;
    this.pending = null;    // a lowering that hasn't come to rest yet
  }

  /** Feed one frame. state is the rep counter's. */
  push(t, angle, state) {
    if (!Number.isFinite(angle)) return;
    const prev = this.samples.at(-1);
    if (prev && t <= prev.t) return;
    if (state !== 'rest' && prev) {
      const bin = Math.floor(angle / PAIN_MAP.bin) * PAIN_MAP.bin;
      // A gap in tracking isn't time spent at this angle.
      this.seconds[bin] = (this.seconds[bin] || 0) + Math.min(250, t - prev.t) / 1000;
    }
    this.samples.push({ t, angle, state });
    if (this.samples.length % 200 === 0) this.samples = this.samples.filter((p) => t - p.t < 30000);
  }

  /** Rep counter events mark where each movement starts and ends. Returns the lift's LDLJ on a rep. */
  event(type, t) {
    switch (type) {
      case 'start':
        this.#settle(t);
        this.rep = { start: t };
        break;
      case 'reachedTarget': if (this.rep) this.rep.reached ??= t; break;
      case 'holdComplete': if (this.rep) this.rep.released = t; break;
      case 'partial': case 'cancel': this.rep = null; break;
      case 'rep': {
        const r = this.rep;
        this.rep = null;
        if (!r?.reached || !r.released || !this.scored) return null;
        this.pending = { from: r.released - 500, end: t };
        return this.#judge(r.start - 1500, Math.min(r.reached + 1500, r.released), this.up);
      }
    }
    return null;
  }

  #judge(from, to, rising) {
    const v = movementLDLJ(this.samples, from, to, rising);
    if (v != null) this.values.push(v);
    return v;
  }

  /** Judge the last lowering, once the limb has had time to come to rest. */
  #settle(now) {
    if (!this.pending) return;
    this.#judge(this.pending.from, Math.min(now, this.pending.end + 1500), !this.up);
    this.pending = null;
  }

  /** Average over the judged movements: { ldlj, score, n } or null. */
  smoothness() {
    this.#settle(Infinity);
    if (!this.values.length) return null;
    const ldlj = this.values.reduce((a, b) => a + b, 0) / this.values.length;
    return { ldlj: +ldlj.toFixed(2), score: smoothnessScore(ldlj), n: this.values.length };
  }

  /** Seconds per angle bin, rounded for storage. */
  exposure() {
    return Object.fromEntries(Object.entries(this.seconds).map(([k, v]) => [k, +v.toFixed(1)]).filter(([, v]) => v > 0));
  }

  /** Current angular speed in degrees per second. */
  speed() {
    const b = this.samples.at(-1);
    const a = b && this.samples.findLast((p) => p.t <= b.t - 150);
    return a ? (b.angle - a.angle) / ((b.t - a.t) / 1000) : 0;
  }

  /**
   * Where in the movement a pain report at time t belongs.
   * People report late, so this looks back about a second. If they had already
   * stopped by then (someone walked over to the phone), it uses the furthest
   * point of the last attempt, where the movement gave way, and says so.
   * Returns { angle, phase, estimated } or null if there was no recent movement.
   */
  painAt(t) {
    const { lookBackMs, maxAgeMs } = PAIN_MAP;
    const near = this.samples.filter((p) => Math.abs(p.t - (t - lookBackMs)) <= 300 && p.state !== 'rest');
    if (near.length) {
      return { angle: Math.round(median(near.map((p) => p.angle))), phase: PHASE[near[near.length >> 1].state], estimated: false };
    }
    let end = this.samples.length - 1;
    while (end >= 0 && this.samples[end].state === 'rest') end--;
    if (end < 0 || t - this.samples[end].t > maxAgeMs) return null;
    let start = end;
    while (start > 0 && this.samples[start - 1].state !== 'rest') start--;
    const last = this.samples.slice(start, end + 1);
    const far = last.reduce((a, b) => ((this.up ? b.angle > a.angle : b.angle < a.angle) ? b : a));
    return { angle: Math.round(far.angle), phase: PHASE[far.state], estimated: true };
  }
}

const PHASE = { moving: 'lifting', holding: 'holding', returning: 'lowering' };
