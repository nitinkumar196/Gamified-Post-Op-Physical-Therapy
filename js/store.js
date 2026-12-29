// Local persistence (localStorage). In the full product this syncs to the
// backend; for the prototype everything stays on this device.
import { DEFAULT_PROTOCOL, XP } from './config.js';

const K = {
  profile: 'hq.profile',
  protocol: 'hq.protocol',
  sessions: 'hq.sessions',
  settings: 'hq.settings',
};

const clone = (v) => JSON.parse(JSON.stringify(v));
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : clone(fallback);
  } catch { return clone(fallback); }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

export const dayKey = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

export const getProfile = () => read(K.profile, null);
export const saveProfile = (p) => write(K.profile, p);

export const getSettings = () => ({ voice: true, ...read(K.settings, {}) });
export const saveSettings = (s) => write(K.settings, s);

export const getProtocol = () => normalizeProtocol(read(K.protocol, {}));

/** Fill in any missing values from the defaults (also used for prescriptions from the cloud). */
export function normalizeProtocol(saved = {}) {
  const merged = { ...clone(DEFAULT_PROTOCOL), ...saved, exercises: clone(DEFAULT_PROTOCOL.exercises) };
  for (const id in merged.exercises) Object.assign(merged.exercises[id], saved.exercises?.[id] ?? {});
  return merged;
}
export const saveProtocol = (p) => write(K.protocol, p);

export const getSessions = () => read(K.sessions, []);
export function addSession(s) {
  const all = getSessions();
  all.push(s);
  write(K.sessions, all);
}

/** Add sessions from the cloud that this device doesn't have yet (matched by id). */
export function mergeSessions(remote) {
  const local = getSessions();
  const key = (s) => s.id.replace(/^[0-9a-f-]{36}:/, '');
  const have = new Set(local.map(key));
  const added = remote.filter((s) => !have.has(key(s)));
  if (added.length) write(K.sessions, [...local, ...added].sort((a, b) => a.startedAt.localeCompare(b.startedAt)));
  return added.length;
}

export function stats(sessions = getSessions()) {
  const xp = sessions.reduce((a, s) => a + (s.xp || 0), 0);
  const days = new Set(sessions.map((s) => s.date));
  const today = dayKey();
  const d = new Date();
  if (!days.has(today)) d.setDate(d.getDate() - 1); // streak still alive until today ends
  let streak = 0;
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
  return {
    xp,
    level: Math.floor(xp / XP.perLevel) + 1,
    intoLevel: xp % XP.perLevel,
    perLevel: XP.perLevel,
    streak,
    doneToday: days.has(today),
  };
}

/**
 * Plausible history for the presentation: 4 days done, ending yesterday, 80 XP into level 4.
 * Knee angles climb towards (but stay under) the 155° target, so today's session
 * can make the garden's tree bear fruit, and Day 5 brings the first butterfly.
 * Smoothness improves day by day, and three knee pain reports fall close
 * together so the clinician's pain map has a pattern to show. Joint loads are what
 * the estimate gives the demo patient at those angles. All invented.
 */
export function seedDemo() {
  const kneeBest = [132, 138, 143, 148];
  const squatBest = [152, 149, 146, 144];
  const xps = [92, 96, 98, 94];
  const sessions = kneeBest.map((kb, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (4 - i));
    date.setHours(9, 10 + i * 3, 0, 0);
    const [exercise, angle] = [['kneeExtension', 127], ['miniSquat', 147], ['kneeExtension', 131], ['kneeExtension', 129]][i];
    const pain = [{ at: date.toISOString(), exercise, rep: 2 + (i % 2), level: 'normal', angle, phase: 'lifting', estimated: false }];
    const smooth = (score) => ({ score, ldlj: +(-9 + score * 0.04).toFixed(2), n: 6 });
    // Seconds spent in each 10° band, longest where the hold is.
    const bands = (from, to) => Object.fromEntries(Array.from({ length: Math.abs(to - from) / 10 + 1 }, (_, k) =>
      [from + Math.sign(to - from) * k * 10, +(2.6 + ((k + i) % 3) * 0.5 + (from + Math.sign(to - from) * k * 10 === to ? 5 : 0)).toFixed(1)]));
    const load = (peaks) => ({ sec: 13 + i, joints: Object.fromEntries(Object.entries(peaks).map(([k, v]) => [k, { peak: +v.toFixed(3), mean: +(v * 0.7).toFixed(3) }])) });
    const kneeLoad = load({ knee: 0.161 * Math.sin(((kb - 90) * Math.PI) / 180) });
    const squatLoad = load({ hip: [0.222, 0.25, 0.278, 0.295][i], knee: [0.188, 0.205, 0.222, 0.232][i], ankle: [0.209, 0.235, 0.262, 0.28][i] });
    return {
      id: `demo-${i}`,
      date: dayKey(date),
      startedAt: date.toISOString(),
      durationSec: 410 + i * 12,
      xp: xps[i],
      stoppedForPain: false,
      painEvents: pain,
      exercises: [
        { id: 'kneeExtension', level: i === 1 ? 'normal' : 'easier', targetReps: 3, reps: 3, goodReps: 2 + (i > 1 ? 1 : 0), partials: 2 - (i > 1 ? 1 : 0), best: kb, faults: { thighLift: 1 }, completed: true, smooth: smooth([56, 63, 70, 77][i]), exposure: bands(110, Math.floor(kb / 10) * 10), load: kneeLoad },
        { id: 'miniSquat', level: 'easier', targetReps: 3, reps: 3, goodReps: 2 + (i > 2 ? 1 : 0), partials: 1, best: squatBest[i], faults: { chestUp: 1 }, completed: true, smooth: smooth([61, 59, 68, 73][i]), exposure: bands(150, 140), load: squatLoad },
      ],
    };
  });
  write(K.sessions, sessions);
}

export function resetAll() {
  for (const k of Object.values(K)) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
}
