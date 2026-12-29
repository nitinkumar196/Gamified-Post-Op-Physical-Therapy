// Rep state machine: rest → moving → holding → returning → rest.
// Works for exercises where the metric increases toward the target ("up",
// e.g. knee extension) or decreases toward it ("down", e.g. squat depth).
// Pure logic with no DOM access, so it can be unit-tested in Node.

// The most of the way from rest to target that each allowance may take up.
const SHARE = { reach: 0.25, tolerance: 0.25, hysteresis: 0.3 };

export class RepCounter {
  // reach: getting within this many degrees of the target counts as reaching it.
  // tolerance: during a hold, slipping back this far is still a hold.
  // hysteresis: a rep starts once the limb is this far past rest.
  // All three shrink for small movements (see SHARE), so that going back to rest
  // always breaks a hold.
  constructor({ direction = 'up', restAt, target, holdMs = 1000, tolerance = 4, reach = 0, hysteresis = 6,
                encourageAfterMs = 1500, minAttempt = 12 }) {
    Object.assign(this, { direction, restAt, target, holdMs, tolerance, reach, hysteresis, encourageAfterMs, minAttempt });
    this.reset();
  }

  setLevel({ target, holdMs }) {
    if (target != null) this.target = target;
    if (holdMs != null) this.holdMs = holdMs;
    // A rep in progress re-evaluates against the new target on the next frame.
    if (this.state === 'holding') this.state = 'moving';
  }

  reset() {
    this.state = 'rest';
    this.peakN = -Infinity;
    this.holdStart = 0;
    this.repStart = 0;
    this.lastProgressT = 0;
    this.faults = new Set();
    this.encouraged = false;
    this.reached = false;
  }

  // Normalise so that "more" is always a larger number.
  n(m) { return this.direction === 'up' ? m : -m; }
  get restN() { return this.n(this.restAt); }
  get targetN() { return this.n(this.target); }
  get reachN() { return this.targetN - this.#allow('reach'); }
  get holdN() { return this.reachN - this.#allow('tolerance'); } // a hold breaks below this
  get startN() { return this.restN + this.#allow('hysteresis'); }
  #allow(k) { return Math.min(this[k], SHARE[k] * Math.abs(this.targetN - this.restN)); }

  /** 0 at rest, 1 at target. */
  progress(m) {
    const p = (this.n(m) - this.restN) / (this.targetN - this.restN);
    return Math.max(0, Math.min(1, p));
  }

  inTarget(m) { return this.n(m) >= (this.state === 'holding' ? this.holdN : this.reachN); }

  holdProgress(t) {
    if (this.state === 'holding') return Math.min(1, (t - this.holdStart) / this.holdMs);
    return this.state === 'returning' ? 1 : 0;
  }

  /** Feed one smoothed metric sample. Returns a list of events. */
  update(m, t, faultKeys = []) {
    const p = this.n(m);
    const ev = [];
    if (!Number.isFinite(p)) return ev;

    switch (this.state) {
      case 'rest':
        if (p > this.startN) {
          Object.assign(this, { state: 'moving', peakN: p, repStart: t, lastProgressT: t,
                                faults: new Set(), encouraged: false, reached: false });
          ev.push({ type: 'start' });
        }
        break;

      case 'moving':
        if (p > this.peakN + 1) { this.peakN = p; this.lastProgressT = t; }
        if (p >= this.reachN) {
          this.state = 'holding'; this.holdStart = t; this.reached = true;
          ev.push({ type: 'reachedTarget' });
        } else if (p < this.restN) {
          ev.push(this.#finish(t, false));
        } else if (!this.encouraged && t - this.lastProgressT > this.encourageAfterMs &&
                   this.peakN > this.restN + this.minAttempt) {
          this.encouraged = true;
          ev.push({ type: 'encourage' });
        }
        break;

      case 'holding':
        this.peakN = Math.max(this.peakN, p);
        if (t - this.holdStart >= this.holdMs) {
          this.state = 'returning';
          ev.push({ type: 'holdComplete' });
        } else if (p < this.holdN) {
          this.state = 'moving'; this.lastProgressT = t; this.encouraged = true;
          ev.push({ type: 'holdBroken' });
        }
        break;

      case 'returning':
        this.peakN = Math.max(this.peakN, p);
        if (p < this.restN) ev.push(this.#finish(t, true));
        break;
    }

    if (this.state !== 'rest') for (const k of faultKeys) this.faults.add(k);
    return ev;
  }

  /** End the rep where the limb has come to rest. */
  settle(t) { return this.#finish(t, this.state === 'returning'); }

  #finish(t, complete) {
    const peak = this.n(this.peakN);
    const faults = [...this.faults];
    const durationMs = t - this.repStart;
    const attempted = this.peakN - this.restN >= this.minAttempt;
    this.state = 'rest';
    if (complete) return { type: 'rep', peak, faults, quality: faults.length ? 'ok' : 'good', durationMs };
    if (!attempted) return { type: 'cancel' };
    return { type: 'partial', peak, faults, reachedTarget: this.reached, durationMs };
  }
}
