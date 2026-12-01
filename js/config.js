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
  nearBand: 15,         // within this many degrees of target, the limb shows amber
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
