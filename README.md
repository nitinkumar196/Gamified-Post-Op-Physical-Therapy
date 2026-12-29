# Gamified Post-Op Physical Therapy (prototype)

A browser prototype of the app described in [PLAN.md](PLAN.md). It uses the camera to track the patient's pose on-device (MediaPipe), draws a green **ghost limb** showing the correct position, colours the limb as it nears the target, counts reps with a hold timer, coaches by voice, and adds a game layer (a recovery garden that grows with each session, XP and levels, streak, family WhatsApp summary). A clinician page sets the targets and shows progress.

**Exercises (12, grouped by body part):** Knee: Seated Knee Extension, Mini Squat, Sit to Stand, Heel Slides, Straight Leg Raise. Hip: Standing Hip Abduction, Bridges. Shoulder: Arm Raise Forward, Arm Raise Sideways. Elbow: Elbow Bends. Ankle & balance: Calf Raises, Single-Leg Balance (a timed hold). Knee Extension and Mini Squat are prescribed by default. The clinician page switches the others on, and any of them can be tried from "Practise a single exercise" on the home screen.

**Live demo:** https://nitinkumar196.github.io/Gamified-Post-Op-Physical-Therapy/ (works on phones; the clinician page is at `/dashboard.html`)

**Languages:** English, Hindi (हिन्दी) and Kannada (ಕನ್ನಡ) for every patient screen, voice cue and family message. Choose on the first screen or from the menu on the home screen. The clinician page is in English. Spoken cues need the phone to have a voice for that language installed; Android usually has Hindi and Kannada Google voices. Without one, cues show as text. The translations in `js/lang/` were written for the prototype and should be checked by a native speaker, ideally a physiotherapist, before real patients use them.

**Accounts and cloud sync (optional):** patients can sign in from ☁️ on the home screen and enter their physiotherapist's 6-character clinic code. Their sessions then sync, and the clinician page (after "Clinician sign in") shows every linked patient's progress and saves prescriptions back to the patient's phone. Everything still works offline and without an account. Backend: Supabase. Run `supabase/schema.sql` once in the project's SQL editor to create the tables and the row-level security rules, which make sure each person only sees their own data.

## Run it

You need Python (already installed) and Chrome or Edge.

```powershell
cd "C:\Nitin\3rd sem\Gamified_PT"
python scripts/serve.py
```

Then open **http://localhost:8000**. The camera only works on `localhost` or `https`.

- **Patient app:** `index.html`
- **Clinician page:** `dashboard.html` (also linked from the home screen)

### Before the presentation

1. Run `scripts\fetch-offline.ps1` once, so the pose model works without internet:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\fetch-offline.ps1
   ```
2. On the first screen, leave **"Load demo history"** ticked. Today's session will then land on *Level up!* and *Day 5* streak, matching the storyboard.
3. Test the camera in the actual room. You want good light, the phone or laptop **side-on** at knee height, and the whole leg in frame.
4. If the camera misbehaves, use **Demo mode (simulated patient)**. Everything works the same way.

**Presenter keys during an exercise:** `P` = pain button, `N` = finish the current exercise now, `L` = load view, `D` = technical details (2D and 3D angle, smoothness), `T` = turn the demo patient 30° or 45° to show the 3D correction. On a phone, tap the exercise name for the technical details and use the 🔥 button for the load view.

### Running on a phone

Phones only allow the camera over **https**, so use the GitHub Pages link above. It redeploys automatically about a minute after every push to `main`.

The app asks for the camera's full 4:3 picture and the lowest zoom available. If you still can't fit in frame, tap **🔄 Camera** during an exercise to cycle through the phone's cameras. The back and ultra-wide cameras see much more of the room, and the voice coach still works when you can't see the screen. Where the phone allows it, a **Zoom** slider also appears.

Progress is saved per browser, so the phone and the laptop each keep their own history. To prepare a phone for the demo, open the link on it once and tick "Load demo history".

## How it works

| File | What it does |
|---|---|
| `js/pose.js` | Loads MediaPipe Pose Landmarker (on-device) and returns 33 body landmarks per frame |
| `js/exercises.js` | Exercise definitions: the angle to measure, form rules and voice cues, and where the ghost limb goes |
| `js/repCounter.js` | Rep state machine (rest → moving → holding → returning). Counts full reps, partials and form faults |
| `js/overlay.js` | Draws the AR layer: ghost limb, coloured limb, motion arc, angle badge, hold ring, joint load heatmap |
| `js/app.js` | Screens, the per-frame loop, pain-safe mode, XP and streak, summary and WhatsApp message |
| `js/sim.js` | Demo mode: a simulated patient (some reps fall short or have a form fault on purpose) |
| `js/garden.js` | Recovery garden: works out plants, tree, sunshine and butterflies from session history, and draws the scene |
| `js/filters.js` | Smooths the tracked joints so the wireframe doesn't shake, and rides out brief dropouts |
| `js/camera.js` | Opens the camera at its widest view, handles zoom and switching between cameras |
| `js/i18n.js`, `js/lang/` | Translations: every phrase is looked up by its English text, so anything untranslated stays in English |
| `js/cloud.js`, `supabase/schema.sql` | Optional Supabase sync: accounts, clinic codes, sessions and prescriptions, with row-level security |
| `js/measure.js` | Turns tracked joints into the number each exercise is counted on, and learns where the patient starts from. The app and the tests both run it |
| `js/depth.js` | 3D joint angles: how far the patient is turned, and how much to trust the estimated depth |
| `js/motion.js` | Movement smoothness (log dimensionless jerk), time at each angle, and where a pain report belongs |
| `js/painMap.js` | Pain–motion map: pain reports per minute at each angle, and whether they cluster |
| `js/load.js` | Joint load estimate from gravity and body-segment tables, for the heatmap |
| `js/loadLog.js` | Saves peak and average joint load per exercise, per kg of body weight, and prepares it for the clinician page |
| `js/setup.js` | Set-up check: the safety checklist for each exercise, and the position check that drives the footprints |
| `js/store.js` | Local storage for profile, protocol and sessions (a backend replaces this later) |
| `js/dashboard.js` | Clinician page: alerts, stats, ROM trend charts, session log, protocol editor |
| `js/config.js` | App name, XP values and default protocol (targets, reps, holds, limits) |

To add an exercise, add an entry to `EXERCISES` in `js/exercises.js` and a default prescription in `js/config.js`.

## Motion analysis: what it does and doesn't tell you

- **Colours are kept apart.** Form feedback is cool: grey at rest, blue while moving, cyan when close, green at the target, purple for a form fault. Joint load is warm: yellow, orange, red. The pain map is magenta.
- **Starting position.** The set-up check also learns where the limb rests, and keeps learning whenever it is held still between reps. Leg raises, hip abduction, calf raises and balance count from there, so a tilted phone or a wide stance doesn't matter. The other exercises keep their target, but a joint that can't return all the way still finishes its rep.
- **3D angles.** The pose model estimates depth from one camera, so it is noisy. Up to 20° off the ideal view the app uses the picture alone, from 45° the 3D angle alone, and a blend between. Beyond 60° it asks the patient to turn. On a real test photo the depth put a nearly straight knee about 20° off, so a proper side-on view is still best. For elbow bends the picture also limits the depth: a forearm that looks full length can't be pointing at the camera, whatever the model claims. For the other joints the 3D angle may differ by at most 8° from what the picture and the turn imply. Leg raises, hip abduction, calf raises and balance are measured against the horizontal, the vertical or the other foot, and stay 2D.
- **Smoothness** is the log dimensionless jerk of the joint angle, scaled to 0–100 by us. It picks up hesitation and stop-start movement. It can't see tremor, because the filter that removes camera jitter removes that too. Compare a patient with their own earlier sessions, not with other people.
- **Pain map.** A report is placed about a second before the button press, or at the furthest point of the last attempt if the patient had already stopped. It suggests, and never changes, a target.
- **Joint load** is the turning effect of gravity at each joint (quasi-static inverse dynamics), using standard body-segment tables (Winter). It is not stress inside bone or cartilage. It leaves out movement forces, muscles working against each other and weight taken by a chair or counter. It isn't shown for heel slides and bridges, where the bed's share is unknown. Red means more load, not injury. Body weight is optional, stays on the device, and 70 kg is assumed without it. The clinician page gets loads per kg of body weight, so the weight itself is never shared.

None of these have been checked against lab equipment or real patients yet.

## Tests

```powershell
node --test "tests/*.test.mjs"
```

## Disclaimer

This is a student prototype for demonstration. It is not a medical device and must not replace a physiotherapist's advice.
