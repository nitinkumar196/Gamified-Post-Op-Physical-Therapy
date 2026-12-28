// Pain–motion map: where in the movement pain is reported, from saved sessions.
//
//   pain rate at an angle = pain reports there / time spent there
//
// Dividing by time matters: otherwise the angles where the patient spends
// longest would look the most painful. With only a second or two at an angle a
// single report would give a huge rate, so a bin with reports is pulled towards
// the patient's average, as if it had a few extra seconds of average data.
// A bin with no reports is always zero.
// Pure logic, no DOM, so it can be unit-tested.
import { PAIN_MAP } from './config.js';

const { bin: BIN, priorSec, minReports, clusterSpan, clusterShare } = PAIN_MAP;

/** Returns { bins: [{ from, to, reports, seconds, perMin }], located, unlocated, cluster }. */
export function painMap(sessions, exerciseId) {
  const seconds = new Map(), reports = new Map(), angles = [];
  let unlocated = 0;
  const bump = (map, k, v) => map.set(k, (map.get(k) || 0) + v);
  for (const s of sessions) {
    for (const e of s.exercises) {
      if (e.id !== exerciseId) continue;
      for (const [k, v] of Object.entries(e.exposure || {})) bump(seconds, +k, v);
    }
    for (const p of s.painEvents || []) {
      if (p.exercise !== exerciseId) continue;
      if (!Number.isFinite(p.angle)) { unlocated++; continue; }
      angles.push(p.angle);
      bump(reports, Math.floor(p.angle / BIN) * BIN, 1);
    }
  }
  const keys = [...seconds.keys(), ...reports.keys()];
  if (!keys.length) return { bins: [], located: 0, unlocated, cluster: null };

  const total = [...seconds.values()].reduce((a, b) => a + b, 0);
  const average = total ? angles.length / total : 0;
  const bins = [];
  for (let k = Math.min(...keys); k <= Math.max(...keys); k += BIN) {
    const n = reports.get(k) || 0, sec = seconds.get(k) || 0;
    bins.push({ from: k, to: k + BIN, reports: n, seconds: sec, perMin: n ? 60 * ((n + average * priorSec) / (sec + priorSec)) : 0 });
  }
  return { bins, located: angles.length, unlocated, cluster: findCluster(angles) };
}

/** The narrow band of angles that holds most of the reports, if there is one. */
export function findCluster(angles) {
  if (angles.length < minReports) return null;
  const a = [...angles].sort((x, y) => x - y);
  let best = null;
  for (let i = 0; i < a.length; i++) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] - a[i] <= clusterSpan) j++;
    const n = j - i + 1, span = a[j] - a[i];
    if (!best || n > best.n || (n === best.n && span < best.to - best.from)) best = { from: a[i], to: a[j], n };
  }
  return best.n >= minReports && best.n / a.length >= clusterShare ? { ...best, of: a.length } : null;
}
