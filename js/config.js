// Central configuration. Clinician-editable values live in DEFAULT_PROTOCOL and
// can be overridden per patient from the clinician page (dashboard.html).

export const APP_NAME = 'Gamified Post-Op Physical Therapy';

export const XP = {
  good: 10,          // rep at target, held, no form faults
  ok: 6,             // rep completed but with a form fault
  partial: 2,        // honest attempt that fell short
  exerciseBonus: 20, // finishing all prescribed reps
  perLevel: 100,
};

export const DEFAULT_PROTOCOL = {
  side: 'auto',        // 'auto' | 'left' | 'right'  (operated leg)
  painStopsAfter: 2,   // nth pain report in a session stops it and alerts the clinician
  setupCheck: true,    // safety checklist + footprint position check before each exercise
  exercises: {
    kneeExtension: { enabled: true, reps: 3, target: 155, easierTarget: 140, holdSec: 1, easierHoldSec: 1 },
    miniSquat:     { enabled: true, reps: 3, target: 140, easierTarget: 150, holdSec: 1, easierHoldSec: 1, safetyLimit: 100 },
    // More exercises: off by default, switched on per patient on the clinician page.
    sitToStand:    { enabled: false, reps: 3, target: 160, easierTarget: 150, holdSec: 0.5, easierHoldSec: 0.5 },
    heelSlide:     { enabled: false, reps: 3, target: 100, easierTarget: 120, holdSec: 1, easierHoldSec: 1 },
    slr:           { enabled: false, reps: 3, target: 35, easierTarget: 25, holdSec: 1.5, easierHoldSec: 1 },
    hipAbduction:  { enabled: false, reps: 3, target: 25, easierTarget: 18, holdSec: 1, easierHoldSec: 1 },
    shoulderFlexion:   { enabled: false, reps: 3, target: 150, easierTarget: 120, holdSec: 1, easierHoldSec: 1 },
    shoulderAbduction: { enabled: false, reps: 3, target: 120, easierTarget: 90, holdSec: 1, easierHoldSec: 1 },
    elbowFlexion:      { enabled: false, reps: 3, target: 60, easierTarget: 80, holdSec: 1, easierHoldSec: 1 },
    bridge:            { enabled: false, reps: 3, target: 170, easierTarget: 162, holdSec: 2, easierHoldSec: 1 },
    calfRaise:         { enabled: false, reps: 3, target: 22, easierTarget: 15, holdSec: 1, easierHoldSec: 1 },
    balance:           { enabled: false, reps: 3, target: 15, easierTarget: 10, holdSec: 5, easierHoldSec: 3 },
  },
};

// Tracking tolerances (how forgiving the form check is).
export const TRACKING = {
  minVisibility: 0.35,  // a joint counts as "seen" above this confidence
  dropoutGraceMs: 800,  // a joint can disappear this long before the patient is told
  reachSlack: 5,        // reaching within this many degrees of the target counts
  holdSlack: 8,         // during a hold, wobbling back this many degrees is fine
  faultAfterMs: 500,    // a form fault must last this long before it counts
  nearBand: 15,         // within this many degrees of target, the limb shows cyan
};

// MediaPipe assets. If scripts/fetch-offline.ps1 has been run, the local copies
// in vendor/mediapipe are used instead (works without internet).
export const MEDIAPIPE = {
  cdn: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
  model: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  localDir: 'vendor/mediapipe',
};

// Cloud sync (Supabase). The publishable key is meant to be public in a web
// app; row-level security in supabase/schema.sql decides who can read what.
// Leave url empty to run the app local-only.
export const SUPABASE = {
  url: 'https://cnrjwmmeegjvysgspbnv.supabase.co',
  key: 'sb_publishable_iAPgzeuwuxXf3PLToA4OxQ_EN_gOXlj',
};

// Learning where the patient starts from, see measure.js.
export const START = {
  windowMs: 1000,   // judged over this long
  drift: 0.75,      // still = the average moves less than this between its two halves…
  wobble: 6,        // …and it never strays further than this (degrees)
  tauMs: 400,       // how quickly a still limb becomes the new starting position
  margin: 6,        // back at rest = within this many degrees of the start
  restShare: 0.4,   // resting may use up this much of the way to the target, at most
  maxShare: 0.7,    // a starting offset is at most this share of the target
  settleMs: 1000,   // after a hold: still for this long away from the target counts as put down
  stuckMs: 4000,    // before a hold: the same, but longer, as the patient may just be pausing
};

// 3D joint angles: how far the patient may be turned before depth is used.
export const DEPTH = {
  from: 20,   // up to this many degrees off the ideal view, use the picture alone
  full: 45,   // from here on, use the 3D angle alone
  warn: 60,   // beyond this, ask the patient to turn
  trust: 8,   // the 3D angle may differ this much from what the picture and the turn imply
  // Limits on the estimated depth of a freely moving arm, see ArmDepth in depth.js.
  spare: 1.03,      // tracking noise allowed when judging a segment's full length
  proportion: 0.85, // upper arm and forearm are at least this similar in length
  forget: 0.005,    // share of the remembered length lost per second, in case the patient steps back
};

// Movement smoothness (log dimensionless jerk).
export const SMOOTHNESS = {
  sigmaMs: 100,   // low-pass before differentiating: at least this wide…
  sigmaShare: 0.07, // …and this share of the movement's length, so slow ones aren't penalised
  minMs: 300,     // shorter movements can't be judged
  minFps: 8,      // nor can choppy tracking
  minRange: 15,   // nor very small movements (degrees)
  best: -5,       // about as smooth as an ideal minimum-jerk movement: scores 100
  worst: -9,      // stopping and starting several times: scores 0
};

// Joint load saved with each exercise, see loadLog.js.
export const LOAD_LOG = {
  minSec: 1,        // less time under load than this isn't worth reporting
  peakShare: 0.95,  // the peak is the level it stays under for this share of the time
  least: 0.005,     // N·m per kg: anything smaller is as good as nothing
};

// Pain–motion map.
export const PAIN_MAP = {
  bin: 10,            // width of each angle band
  lookBackMs: 1000,   // people report pain about this late
  maxAgeMs: 20000,    // a report this long after moving isn't tied to an angle
  priorSec: 5,        // steadies the rate where there is little data
  minReports: 3,      // fewer than this isn't a pattern
  clusterSpan: 25,    // a cluster is at most this wide (degrees)…
  clusterShare: 0.6,  // …and holds at least this share of the reports
};
