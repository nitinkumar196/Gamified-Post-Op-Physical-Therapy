// Patient app: screens, the per-frame form-check loop, pain handling and the
// game layer (XP, levels, streak, avatar, family summary).
import { APP_NAME, XP, TRACKING, DEPTH } from './config.js';
import { LandmarkSmoother } from './filters.js';
import { angle3D, ArmDepth, bodyTurn, blendAngle, depthWeight } from './depth.js';
import { MotionLog, smoothnessScore } from './motion.js';
import { jointLoads } from './load.js';
import { EXERCISES, jointsFor, pickSide, prescription, byPart } from './exercises.js';
import { RepCounter } from './repCounter.js';
import { Smoother } from './geometry.js';
import { initPose, detectPose, toPixels } from './pose.js';
import { drawOverlay, drawFootprints } from './overlay.js';
import { SAFETY, HOLD_STILL_MS, positionCheck } from './setup.js';
import { Simulator, SIM_SIZE } from './sim.js';
import { openCamera, listCameras, setZoom, cameraName } from './camera.js';
import { Coach } from './voice.js';
import { tr, setLang, getLang, LANGS, langInfo, translatePage, countWord } from './i18n.js';
import { heartSVG } from './avatar.js';
import { gardenState, gardenSVG, newMilestones } from './garden.js';
import * as store from './store.js';
import * as cloud from './cloud.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SCREENS = ['onboard', 'home', 'setup', 'session', 'summary'];
function show(name) {
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
  window.scrollTo(0, 0);
}

document.querySelectorAll('[data-app-name]').forEach((el) => { el.textContent = APP_NAME; });
document.title = APP_NAME;
document.querySelectorAll('[data-avatar]').forEach((el) => { el.innerHTML = heartSVG(+el.dataset.avatar); });

const settings = store.getSettings();
setLang(settings.lang || 'en');
const coach = new Coach({ enabled: settings.voice, onCue: showCue });

// ───────────────────────── Language ─────────────────────────

function changeLang(code) {
  setLang(code);
  store.saveSettings({ ...store.getSettings(), lang: code });
  coach.pickVoice();
  translatePage();
  renderLangPickers();
  if (!$('screen-home').hidden) renderHome();
  if (code !== 'en' && !coach.hasVoice) {
    showToast(tr('Voice coaching in {lang} isn’t installed on this device, so cues will show on screen only.', { lang: LANGS[code].label }));
  }
}

function renderLangPickers() {
  $('lang-buttons').innerHTML = Object.entries(LANGS).map(([code, l]) =>
    `<button type="button" class="btn ${code === getLang() ? 'primary' : 'ghost'} small" data-lang="${code}" aria-pressed="${code === getLang()}">${l.label}</button>`).join('');
  for (const b of document.querySelectorAll('[data-lang]')) b.onclick = () => changeLang(b.dataset.lang);
  $('lang-select').innerHTML = Object.entries(LANGS).map(([code, l]) =>
    `<option value="${code}" ${code === getLang() ? 'selected' : ''}>${l.label}</option>`).join('');
  $('lang-select').onchange = (e) => changeLang(e.target.value);
}

let toastTimer = 0;
function showToast(text) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

translatePage();
renderLangPickers();
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
const video = $('video');
const sim = new Simulator();
const lmSmoother = new LandmarkSmoother({ trust: 0.3, holdMs: TRACKING.dropoutGraceMs });
// The same joints in metres. Depth is the noisiest part, so it's smoothed hardest.
const worldSmoother = new LandmarkSmoother({ trust: 0.3, holdMs: TRACKING.dropoutGraceMs, depth: { minCutoff: 0.6, beta: 1.5 } });

const S = {
  profile: null,
  protocol: null,
  plan: [],
  idx: 0,
  source: null,     // { kind: 'camera' | 'file' | 'sim', mirror, stream?, url? }
  running: false,
  session: null,
  ex: null,         // the exercise currently being performed
  lastVideoTime: -1,
  lastLandmarks: null,
};

// ───────────────────────── Home ─────────────────────────

function greetingWord() {
  const h = new Date().getHours();
  return tr(h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');
}

function enabledPlan() {
  return Object.keys(EXERCISES).filter((id) => S.protocol.exercises[id]?.enabled);
}

function renderHome() {
  S.protocol = store.getProtocol();
  const st = store.stats();
  const name = S.profile.name;
  $('greeting').innerHTML = `${greetingWord()}!<br>${esc(tr('Let’s heal {name} today', { name }))}`;
  const g = garden();
  const gardenName = tr("{name}'s recovery garden", { name });
  $('home-garden').innerHTML = gardenSVG(g, { label: gardenName });
  $('garden-title').textContent = `${gardenName} · ${tr(g.plants.length === 1 ? '1 plant' : '{n} plants', { n: g.plants.length })}`;
  $('garden-next').textContent = g.missed >= 2
    ? tr('🌧️ Your garden misses you. One session today will perk it right up.')
    : st.doneToday ? tr('Watered today ✓  Next: {next}', { next: g.next }) : g.next;
  $('st-level').textContent = st.level;
  $('st-xpbar').style.width = `${(st.intoLevel / st.perLevel) * 100}%`;
  $('st-xp').textContent = tr('{a} / {b} XP to level {c}', { a: st.intoLevel, b: st.perLevel, c: st.level + 1 });
  $('st-streak').textContent = tr('Day {n}', { n: st.streak });
  $('st-streak-sub').textContent = tr(st.doneToday ? 'Done today ✓' : st.streak ? 'Keep it going today!' : 'Start your streak today');
  $('plan-list').innerHTML = enabledPlan().map((id) => {
    const def = EXERCISES[id];
    const rx = prescription(id, S.protocol, 'normal');
    return `<li><span class="plan-icon">${def.icon}</span>
      <span><b>${tr(def.name)}</b><br><span class="muted">${tr('{n} reps', { n: rx.reps })} · ${def.goal(rx.target)} · ${tr('hold {s}s', { s: rx.holdMs / 1000 })}</span></span></li>`;
  }).join('') || `<li class="muted">${tr('No exercises prescribed. Ask your physiotherapist.')}</li>`;
  $('btn-start').disabled = !enabledPlan().length;
  $('practice-list').innerHTML = byPart().map(({ part, list }) => `<div class="practice-group">
      <div class="practice-part">${tr(part)}</div>
      <div class="practice-buttons">${list.map((def) =>
        `<button type="button" class="btn ghost small" data-practice="${def.id}">${def.icon} ${tr(def.short)}</button>`).join('')}</div>
    </div>`).join('');
  for (const b of document.querySelectorAll('[data-practice]')) b.onclick = () => startSession([b.dataset.practice]);
  S.kg = weightKg();
  $('in-weight').value = S.kg ?? '';
  updateVoiceButton();
  updateAccountButton();
  show('home');
}

function updateVoiceButton() {
  $('btn-voice').textContent = tr(coach.enabled ? '🔊 Voice on' : '🔇 Voice off');
  $('btn-voice').setAttribute('aria-pressed', String(coach.enabled));
}

$('btn-voice').onclick = () => {
  coach.enabled = !coach.enabled;
  store.saveSettings({ ...store.getSettings(), voice: coach.enabled });
  updateVoiceButton();
  if (coach.enabled) coach.say('Voice coaching is on', { gap: 0 });
};

$('in-weight').onchange = (e) => {
  const kg = +e.target.value;
  store.saveSettings({ ...store.getSettings(), kg: kg >= 30 && kg <= 250 ? kg : null });
  S.kg = weightKg();
  e.target.value = S.kg ?? '';
};

$('btn-reset').onclick = () => {
  if (confirm(tr('Delete all progress, settings and the clinician protocol on this device?'))) {
    store.resetAll();
    location.reload();
  }
};

$('btn-onboard').onclick = () => {
  const name = $('in-name').value.trim() || 'Raju';
  S.profile = { name, family: $('in-family').value.trim() };
  store.saveProfile(S.profile);
  if ($('in-demo').checked) store.seedDemo();
  renderHome();
};

$('btn-start').onclick = () => startSession(enabledPlan());

function startSession(plan) {
  S.plan = plan;
  S.idx = 0;
  S.session = {
    id: crypto.randomUUID?.() ?? String(Date.now()),
    date: store.dayKey(),
    startedAt: new Date().toISOString(),
    t0: Date.now(),
    painEvents: [],
    results: [],
    painSafe: false,
    stoppedForPain: false,
  };
  goSetup();
}

// ───────────────────────── Setup & sources ─────────────────────────

function goSetup() {
  const id = S.plan[S.idx];
  const def = EXERCISES[id];
  const level = S.session.painSafe ? 'easier' : 'normal';
  const rx = prescription(id, S.protocol, level);
  $('setup-step').textContent = tr('Exercise {i} of {n}', { i: S.idx + 1, n: S.plan.length });
  $('setup-title').textContent = tr(def.name);
  $('setup-view').textContent = tr(def.view);
  $('setup-why').textContent = tr(def.why);
  $('setup-list').innerHTML = def.setup.map((s) => `<li>${esc(tr(s))}</li>`).join('');
  $('setup-target').textContent =
    `${def.goal(rx.target)} · ${tr('hold {s}s', { s: rx.holdMs / 1000 })} · ${tr('{n} reps', { n: rx.reps })}` +
    (level === 'easier' ? ` ${tr('(easier version)')}` : '');
  $('source-choice').hidden = !!S.source;
  $('btn-ready').hidden = !S.source;
  setupStatus('');
  show('setup');
}

function setupStatus(msg) { $('setup-status').textContent = tr(msg); }

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setupStatus('Camera needs a secure page (https or localhost). Try Demo mode.');
    return;
  }
  setupStatus('Starting camera…');
  try {
    await attachCamera(await openCamera());
  } catch (err) {
    console.error(err);
    setupStatus('Could not open the camera. Check the browser permission, or use Demo mode.');
    return;
  }
  if (await loadModel()) beginExercise();
  else stopSource();
}

async function attachCamera(cam) {
  video.srcObject = cam.stream;
  await video.play();
  S.source = { kind: 'camera', mirror: cam.front, stream: cam.stream, cam };
  S.lastVideoTime = -1;
  S.lastLandmarks = null;
  updateCameraControls();
}

function updateCameraControls() {
  const cam = S.source?.kind === 'camera' ? S.source.cam : null;
  $('cam-controls').hidden = !cam;
  $('zoom-wrap').hidden = !cam?.zoom;
  if (cam?.zoom) {
    const z = $('zoom');
    Object.assign(z, { min: cam.zoom.min, max: cam.zoom.max, step: cam.zoom.step });
    z.value = cam.zoom.min;
  }
}

let switching = false;
async function switchCamera() {
  if (switching || S.source?.kind !== 'camera') return;
  switching = true;
  try {
    const cameras = await listCameras();
    if (cameras.length < 2) { showCue('Only one camera found'); return; }
    const current = S.source.cam.deviceId;
    const i = cameras.findIndex((d) => d.deviceId === current);
    const next = cameras[(i + 1) % cameras.length];
    S.source.stream.getTracks().forEach((t) => t.stop()); // many phones can't open two cameras at once
    let cam;
    try {
      cam = await openCamera({ deviceId: next.deviceId });
    } catch (err) {
      console.error(err);
      cam = await openCamera({ deviceId: current });
      showCue('That camera could not be opened');
    }
    await attachCamera(cam);
    if (S.ex) { S.ex.counter.reset(); S.ex.smoother.reset(); S.ex.side = S.ex.fixedSide; }
    lmSmoother.reset();
    worldSmoother.reset();
    const n = cameras.findIndex((d) => d.deviceId === cam.deviceId) + 1;
    showCue(n > 0 ? tr('{cam} ({n} of {m})', { cam: cameraName(cam), n, m: cameras.length }) : cameraName(cam));
  } catch (err) {
    console.error(err);
    showCue('Could not switch camera');
  } finally {
    switching = false;
  }
}

$('btn-switch-cam').onclick = switchCamera;
$('zoom').oninput = (e) => { if (S.source?.cam) setZoom(S.source.cam.track, +e.target.value); };

async function loadModel() {
  try {
    await initPose(setupStatus);
    return true;
  } catch (err) {
    console.error(err);
    setupStatus('Could not load the pose model (no internet?). Run scripts/fetch-offline.ps1 once, or use Demo mode.');
    return false;
  }
}

$('btn-camera').onclick = startCamera;
$('btn-demo').onclick = () => { S.source = { kind: 'sim', mirror: false }; beginExercise(); };
$('btn-ready').onclick = () => beginExercise();
$('in-video').onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  setupStatus('Loading video…');
  const url = URL.createObjectURL(file);
  video.srcObject = null;
  video.src = url;
  video.loop = true;
  S.source = { kind: 'file', mirror: false, url };
  if (!(await loadModel())) { stopSource(); return; }
  await video.play();
  beginExercise();
};
$('btn-setup-back').onclick = () => { stopSource(); renderHome(); };

function stopSource() {
  S.running = false;
  if (S.source?.stream) S.source.stream.getTracks().forEach((t) => t.stop());
  if (S.source?.url) URL.revokeObjectURL(S.source.url);
  video.pause();
  video.removeAttribute('src');
  video.srcObject = null;
  S.source = null;
  S.lastLandmarks = null;
  updateCameraControls();
}

// ───────────────────────── Live session ─────────────────────────

function beginExercise() {
  const id = S.plan[S.idx];
  const def = EXERCISES[id];
  const level = S.session.painSafe ? 'easier' : 'normal';
  const rx = prescription(id, S.protocol, level);
  const fixedSide = { left: 0, right: 1 }[S.protocol.side] ?? null;
  S.ex = {
    id, def, level, rx, fixedSide,
    side: fixedSide,
    counter: new RepCounter({
      direction: def.direction, restAt: def.restAt, target: rx.target, holdMs: rx.holdMs,
      reach: TRACKING.reachSlack, tolerance: TRACKING.holdSlack, minAttempt: def.minAttempt ?? 12,
    }),
    smoother: new Smoother(120),
    turn: new Smoother(500),      // how far the patient is turned from the ideal view
    turnedSince: null,
    armDepth: new ArmDepth(),     // for arms, which don't follow the body's direction
    ghostShift: new Smoother(300), // keeps the flat ghost limb in step with the 3D angle
    log: new MotionLog({ direction: def.direction, scored: def.smoothness !== false }),
    lastLift: null,
    reps: [], partials: 0, best: null, faults: {}, faultSince: {}, finalized: false,
    lastGood: -Infinity,
    // Set-up check: 'safety' (checklist) → 'position' (footprints) → 'go' (counting reps)
    phase: S.protocol.setupCheck ? 'safety' : 'go',
    setup: S.protocol.setupCheck ? 'pending' : 'off',
    posSince: null,
  };
  lmSmoother.reset();
  worldSmoother.reset();
  $('hud-3d').hidden = true;
  $('load-legend').hidden = true;
  if (S.source.kind === 'sim') sim.setExercise(id);
  updateCameraControls();
  $('hud-name').textContent = tr(def.short);
  $('hud-total').textContent = rx.reps;
  updateLevelChip();
  updateReps();
  setProgress(0);
  hideModal();
  $('cue').hidden = true;
  show('session');
  if (S.ex.phase === 'safety') showSafetyCheck();
  else startExercising();
  S.running = true;
  S.lastVideoTime = -1;
  requestAnimationFrame(loop);
}

// ───────────────────────── Set-up check (Floor Portal lite) ─────────────────────────

function showSafetyCheck() {
  const items = SAFETY[S.ex.id] ?? [];
  showModal(`<div class="safety-badge" aria-hidden="true">🛡️</div>
    <h2>${tr('Quick safety check')}</h2>
    <p class="muted">${tr('Tap each one when it’s true for you.')}</p>
    <div class="checklist">${items.map((t) =>
      `<button type="button" class="check-item" aria-pressed="false"><span class="box" aria-hidden="true"></span>${esc(tr(t))}</button>`).join('')}</div>
    <button class="btn primary big" id="m-safe" disabled>${tr('All clear, let’s go')}</button>
    <button class="link" id="m-skip-safety" type="button">${tr('Skip set-up')}</button>`);
  coach.say(`${tr('Quick safety check.')} ${items.map((t) => tr(t)).join('. ')}.`, { key: 'safety', gap: 0 });
  const boxes = [...document.querySelectorAll('.check-item')];
  for (const b of boxes) {
    b.onclick = () => {
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
      $('m-safe').disabled = !boxes.every((x) => x.getAttribute('aria-pressed') === 'true');
    };
  }
  $('m-safe').onclick = () => {
    hideModal();
    S.ex.phase = 'position';
    S.ex.posSince = null;
    if (S.source.kind === 'sim') sim.arrive();
    updateLevelChip();
    coach.say('Now let’s get you in position. Follow the footprints.', { key: 'position', gap: 0 });
  };
  $('m-skip-safety').onclick = skipSetup;
}

function skipSetup() {
  if (!S.ex || S.ex.phase === 'go') return;
  S.ex.setup = 'skipped';
  hideModal();
  startExercising();
}
$('btn-skip-setup').onclick = skipSetup;

/** Position phase: footprints, guidance, and a short hold-still before reps start counting. */
function setupFrame(ex, pts, j, w, h, now) {
  drawOverlay(ctx, { pts, w, h, showSkeleton: true });
  if (ex.phase !== 'position') return;
  const r = positionCheck(ex.id, j, w, h);
  if (r.ok) ex.posSince ??= now;
  else ex.posSince = null;
  const progress = r.ok ? Math.min(1, (now - ex.posSince) / HOLD_STILL_MS) : 0;
  drawFootprints(ctx, { ...r, progress, w });
  setStatus(r.ok ? 'Perfect, stay there…' : r.msg);
  setProgress(progress);
  if (!r.ok) coach.say(r.msg, { key: 'setup', gap: 5000 });
  if (progress >= 1) {
    ex.setup = 'passed';
    startExercising(`${tr('Perfect.')} `);
  }
}

function startExercising(prefix = '') {
  const ex = S.ex;
  ex.phase = 'go';
  if (S.source.kind === 'sim') sim.start();
  updateLevelChip();
  setStatus(null);
  setProgress(0);
  coach.say(`${prefix}${tr(ex.def.name)}. ${tr(ex.def.intro)}`, { key: 'intro', gap: 0 });
}

function sizeCanvas(w, h) {
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}

function loop() {
  if (!S.running) return;
  const now = performance.now();
  let landmarks = null;
  let w, h;
  if (S.source.kind === 'sim') {
    ({ w, h } = SIM_SIZE);
    sizeCanvas(w, h);
    const frame = sim.frame(now);
    sim.draw(ctx, frame.figure);
    landmarks = frame; // { landmarks, world }, like detectPose()
  } else {
    if (video.readyState < 2 || !video.videoWidth) { requestAnimationFrame(loop); return; }
    w = video.videoWidth; h = video.videoHeight;
    sizeCanvas(w, h);
    ctx.save();
    if (S.source.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();
    if (video.currentTime !== S.lastVideoTime) {
      S.lastVideoTime = video.currentTime;
      S.lastLandmarks = detectPose(video, now);
    }
    landmarks = S.lastLandmarks;
  }
  try { processFrame(landmarks, w, h, now); } catch (err) { console.error(err); }
  requestAnimationFrame(loop);
}

const isFrontView = (def) => def.posture === 'standingFront' || def.posture === 'upperFront';

function processFrame(raw, w, h, now) {
  const ex = S.ex;
  const def = ex.def;
  const landmarks = lmSmoother.update(raw?.landmarks ?? null, now);
  const world = worldSmoother.update(raw?.world ?? null, now);
  if (!landmarks) { setStatus('Step into view of the camera'); setProgress(0); return; }

  const pts = toPixels(landmarks, w, h, S.source.mirror);
  if (ex.fixedSide == null && ex.counter.state === 'rest') {
    const side = def.pickSide ? def.pickSide(jointsFor(pts, 0), jointsFor(pts, 1), ex.side) : pickSide(pts, ex.side);
    if (side !== ex.side) { ex.side = side; ex.smoother.reset(); ex.armDepth.reset(); }
  }
  const j = jointsFor(pts, ex.side);
  const showSkeleton = S.source.kind !== 'sim';
  if (ex.phase !== 'go') { setupFrame(ex, pts, j, w, h, now); return; }

  if (!def.required.every((k) => j[k] && j[k].v >= TRACKING.minVisibility)) {
    // Brief dropouts are normal (a hand passes in front, a joint leaves the frame).
    // Keep the rep in progress and only speak up if it lasts.
    if (now - ex.lastGood > TRACKING.dropoutGraceMs) {
      setStatus(def.cues.visibility);
      coach.say(def.cues.visibility, { key: 'visibility', gap: 8000 });
    }
    drawOverlay(ctx, { pts, w, h, showSkeleton });
    return;
  }
  ex.lastGood = now;
  setStatus(null);

  // The angle from the flat picture, corrected with depth as far as the patient is turned.
  const turn = ex.turn.next(world ? bodyTurn(world, isFrontView(def)) : null, now);
  const flat = def.metric(j);
  let value = flat, weight = 0, deep = null;
  if (def.angle && world) {
    const w3 = jointsFor(world, ex.side);
    const at = (joints) => def.angle.map((k) => joints[k]);
    deep = def.freeArm ? ex.armDepth.angle(at(j), at(w3), now) : angle3D(...at(w3));
    ({ value, w: weight } = blendAngle(flat, deep, turn));
  }
  const m = ex.smoother.next(value, now);
  const faults = ex.counter.state === 'rest' ? [] : persistentFaults(def.checks(j), now);

  const events = ex.counter.update(m, now, faults.map((f) => f.key));
  ex.log.push(now, value, ex.counter.state);
  for (const e of events) {
    ex.lastLift = ex.log.event(e.type, now) ?? ex.lastLift;
    handleEvent(e);
  }
  if (!S.running) return; // exercise may have just completed

  if (ex.rx.safetyLimit != null && m < ex.rx.safetyLimit) coach.say(def.cues.tooFar, { key: 'tooFar', gap: 3000 });

  const st = ex.counter.state;
  const good = (st === 'holding' || st === 'returning' || ex.counter.inTarget(m)) && faults.length === 0;
  const near = !good && ex.counter.reachN - ex.counter.n(m) <= TRACKING.nearBand;
  // The ghost is drawn on the flat picture, where a turned limb looks shorter and
  // less bent than it is. Shift it so the limb meets it exactly at the real target.
  const shift = def.angle ? ex.ghostShift.next(flat - value, now) : 0;
  const ghost = def.ghost(j, def.angle ? Math.max(5, Math.min(180, ex.rx.target + shift)) : ex.rx.target);
  const loads = S.loadView ? currentLoads(ex, pts, world, st !== 'rest', def.freeArm?.(j) ? 0 : depthWeight(turn)) : null;
  updateLoadLegend(loads, now);
  showTurn(ex, turn, weight, st, now, def.freeArm?.(j));
  if (S.tech) showTech({ turn, weight, flat, deep, value, ex });
  drawOverlay(ctx, {
    pts, w, h, showSkeleton,
    working: def.working(j),
    joint: def.joint(j),
    ghost,
    arc: st === 'returning' ? null : def.arc(j, ghost),
    good,
    near,
    fault: faults.length > 0,
    loads,
    idle: st === 'rest',
    metric: m,
    unit: def.unit ?? '°',
    target: ex.rx.target,
    hold: ex.counter.holdProgress(now),
  });
  setProgress(ex.counter.progress(m));
}

// ───────────────────────── Joint load view ─────────────────────────

const weightKg = () => {
  const kg = +store.getSettings().kg;
  return kg >= 30 && kg <= 250 ? kg : null;
};
const JOINT_NAMES = { hip: 'Hip', knee: 'Knee', ankle: 'Ankle', shoulder: 'Shoulder', elbow: 'Elbow' };

function currentLoads(ex, pts, world, moving, depth) {
  const { load } = ex.def;
  const standing = !['arm', 'leg', 'shank'].includes(load);
  // Standing loads need the trunk's position; don't guess it from hidden shoulders.
  if (standing && [11, 12, 23, 24].some((i) => pts[i].v < TRACKING.minVisibility)) return null;
  return jointLoads(load, { world, side: ex.side, kg: S.kg ?? 70, depth, front: isFrontView(ex.def), moving });
}

let legendAt = 0;
function updateLoadLegend(loads, now) {
  $('load-legend').hidden = !S.loadView || !S.ex.def.load;
  if ($('load-legend').hidden || now - legendAt < 250) return;
  legendAt = now;
  $('load-peak').textContent = loads
    ? tr('{joint}: about {n} N·m', { joint: tr(JOINT_NAMES[loads.peak.name]), n: Math.round(loads.peak.nm) })
    : tr('No load estimate right now');
  $('load-note').textContent = `${tr(S.kg ? 'Estimated from gravity for {kg} kg.' : 'Estimated from gravity, assuming {kg} kg.', { kg: S.kg ?? 70 })} ${tr('Red means more load, not injury.')}`;
}

function toggleLoadView() {
  if (!S.ex?.def.load) return;
  S.loadView = !S.loadView;
  legendAt = 0;
  if (!S.loadView) $('load-legend').hidden = true;
  $('btn-load').setAttribute('aria-pressed', String(S.loadView));
}
$('btn-load').onclick = toggleLoadView;

// ───────────────────────── 3D angle: note, turn prompt, technical details ─────────────────────────

function showTurn(ex, turn, weight, st, now, armOut) {
  const chip = $('hud-3d');
  chip.hidden = !(weight > 0.05);
  if (!chip.hidden) chip.textContent = tr('3D angle · turned {n}°', { n: Math.round(turn / 5) * 5 });
  // Too far round for even the 3D angle to be trusted. Only say so between reps, and only if it lasts.
  // An arm held out to the side is seen well from the front, so turning wouldn't help.
  if (!(turn > DEPTH.warn) || armOut) { ex.turnedSince = null; return; }
  ex.turnedSince ??= now;
  if (st === 'rest' && now - ex.turnedSince > 1500) {
    coach.say(isFrontView(ex.def) ? 'Turn to face the camera' : 'Turn side-on to the camera', { key: 'turn', gap: 9000 });
  }
}

let techAt = 0;
function showTech({ turn, weight, flat, deep, value, ex }) {
  const now = performance.now();
  if (now - techAt < 120) return;
  techAt = now;
  const n = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  const lift = ex.lastLift;
  $('tech').textContent = [
    `body turned   ${n(turn)}°`,
    `2D angle      ${n(flat)}${ex.def.unit ?? '°'}`,
    `3D angle      ${n(deep)}${deep == null ? '' : '°'}`,
    `3D weight w   ${n(weight, 2)}`,
    `angle used    ${n(value)}${ex.def.unit ?? '°'}`,
    `speed         ${n(ex.log.speed())}${ex.def.unit ?? '°'}/s`,
    `last lift     ${lift == null ? '–' : `LDLJ ${n(lift, 2)} → ${smoothnessScore(lift)}/100`}`,
  ].join('\n');
}

function toggleTech() {
  S.tech = !S.tech;
  $('tech').hidden = !S.tech;
}

/** Only faults that have lasted a moment count; one-frame glitches are ignored. */
function persistentFaults(faults, now) {
  const since = S.ex.faultSince;
  const present = new Set(faults.map((f) => f.key));
  for (const k of Object.keys(since)) if (!present.has(k)) delete since[k];
  const lasting = [];
  for (const f of faults) {
    since[f.key] ??= now;
    if (now - since[f.key] >= TRACKING.faultAfterMs) {
      lasting.push(f);
      coach.say(f.msg, { key: f.key, gap: 4000 });
    }
  }
  return lasting;
}

function trackBest(peak) {
  const ex = S.ex;
  if (!Number.isFinite(peak)) return;
  const better = ex.def.direction === 'up' ? peak > (ex.best ?? -Infinity) : peak < (ex.best ?? Infinity);
  if (better) ex.best = peak;
}

function handleEvent(e) {
  const ex = S.ex;
  const cues = ex.def.cues;
  switch (e.type) {
    case 'reachedTarget': coach.say(cues.hold, { key: 'hold', gap: 1500 }); break;
    case 'holdComplete': coach.say(cues.lower, { key: 'lower', gap: 1500 }); break;
    case 'holdBroken': coach.say(cues.holdBroken, { key: 'holdBroken', gap: 3000 }); break;
    case 'encourage': coach.say(cues.more, { key: 'more', gap: 2500 }); break;
    case 'partial':
      ex.partials++;
      trackBest(e.peak);
      coach.say(cues.partial, { key: 'partial', gap: 2000 });
      break;
    case 'rep': {
      ex.reps.push({ peak: e.peak, quality: e.quality, faults: e.faults });
      for (const f of e.faults) ex.faults[f] = (ex.faults[f] || 0) + 1;
      trackBest(e.peak);
      updateReps(true);
      const n = ex.reps.length;
      if (n >= ex.rx.reps) completeExercise();
      else coach.say(e.quality === 'good' ? tr('{n}! Great form', { n: countWord(n) }) : countWord(n), { key: 'rep', gap: 0 });
      break;
    }
  }
}

function updateReps(bump = false) {
  $('hud-reps').textContent = S.ex.reps.length;
  if (bump) {
    const el = $('hud-reps').parentElement;
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
}

function updateLevelChip() {
  const easier = S.ex.level === 'easier';
  const settingUp = S.ex.phase !== 'go';
  $('hud-level').textContent = tr(settingUp ? 'Set-up check' : easier ? 'Easier version' : 'Normal');
  $('hud-level').classList.toggle('easier', easier && !settingUp);
  $('hud-level').classList.toggle('setup', settingUp);
  $('btn-skip-setup').hidden = !settingUp;
  $('btn-load').hidden = settingUp || !S.ex.def.load;
}

function setProgress(p) { $('hud-progress').style.width = `${Math.round(p * 100)}%`; }

let statusShown = null;
function setStatus(msg) {
  if (msg === statusShown) return;
  statusShown = msg;
  $('hud-status').hidden = !msg;
  $('hud-status').textContent = msg ? tr(msg) : '';
}

let cueTimer = 0;
function showCue(text) {
  const el = $('cue');
  el.textContent = tr(text);
  el.hidden = false;
  clearTimeout(cueTimer);
  cueTimer = setTimeout(() => { el.hidden = true; }, 2800);
}

// ───────────────────────── Modals ─────────────────────────

let modalTimer = 0;
function showModal(html, autoHideMs = 0) {
  clearTimeout(modalTimer);
  $('modal-body').innerHTML = html;
  $('modal').hidden = false;
  if (autoHideMs) modalTimer = setTimeout(hideModal, autoHideMs);
}
function hideModal() { clearTimeout(modalTimer); $('modal').hidden = true; }

// ───────────────────────── Pain-safe mode ─────────────────────────

const PAIN_SPOT = {
  lifting: 'Recorded near {n}°, on the way into the movement.',
  holding: 'Recorded near {n}°, during the hold.',
  lowering: 'Recorded near {n}°, on the way back.',
};

function reportPain() {
  if (!S.running) return;
  const ex = S.ex;
  const where = ex.log.painAt(performance.now()); // { angle, phase, estimated } or null
  S.session.painEvents.push({ at: new Date().toISOString(), exercise: ex.id, rep: ex.reps.length + 1, level: ex.level, ...where });
  const spot = where && !ex.def.unit ? `<p class="muted">${tr(PAIN_SPOT[where.phase], { n: where.angle })}</p>` : '';
  if (S.session.painEvents.length >= S.protocol.painStopsAfter) { stopForPain(); return; }

  S.session.painSafe = true;
  if (ex.level === 'normal') {
    const old = ex.rx.target;
    ex.level = 'easier';
    ex.rx = prescription(ex.id, S.protocol, 'easier');
    ex.counter.setLevel({ target: ex.rx.target, holdMs: ex.rx.holdMs });
    updateLevelChip();
    coach.say('Okay. Switching to an easier version. Go gently.', { key: 'pain', gap: 0 });
    showModal(`<div class="pain-badge">${tr('PAIN')}</div>
      <h2>${tr('Pain noted')}</h2>
      <p class="good-text"><b>${tr('Switching to an easier version.')}</b></p>
      <p class="muted">${tr('Target {a}° → {b}°, shorter hold.', { a: old, b: ex.rx.target })}<br>${tr('Logged for your physiotherapist.')}</p>${spot}`, 3000);
  } else {
    coach.say('Pain noted. Go slowly, and rest whenever you need to.', { key: 'pain', gap: 0 });
    showModal(`<div class="pain-badge">${tr('PAIN')}</div><h2>${tr('Pain noted')}</h2><p class="muted">${tr('Logged for your physiotherapist.')}</p>${spot}`, 2500);
  }
}

function stopForPain() {
  S.running = false;
  S.session.stoppedForPain = true;
  finalizeExercise(false);
  coach.say('Let’s stop here for today and rest. Your physiotherapist has been notified.', { key: 'stop', gap: 0 });
  showModal(`<div class="pain-badge">${tr('PAIN')}</div>
    <h2>${tr('Let’s rest for today')}</h2>
    <p>${tr('You reported pain {n} times, so we’ve stopped the session to keep you safe.', { n: S.session.painEvents.length })}</p>
    <p class="alert">${tr('🩺 Your physiotherapist has been alerted.')}</p>
    <button class="btn primary big" id="m-summary">${tr('See summary')}</button>`);
  $('m-summary').onclick = finishSession;
}

$('btn-pain').onclick = reportPain;

// ───────────────────────── Completing ─────────────────────────

function finalizeExercise(completed) {
  const ex = S.ex;
  if (!ex || ex.finalized) return 0;
  ex.finalized = true;
  const good = ex.reps.filter((r) => r.quality === 'good').length;
  const xp = good * XP.good + (ex.reps.length - good) * XP.ok + ex.partials * XP.partial + (completed ? XP.exerciseBonus : 0);
  S.session.results.push({
    id: ex.id, level: ex.level, targetReps: ex.rx.reps, reps: ex.reps.length, goodReps: good,
    partials: ex.partials, best: ex.best == null ? null : Math.round(ex.best), faults: ex.faults, completed, xp,
    setup: ex.setup, smooth: ex.log.smoothness(), exposure: ex.log.exposure(),
  });
  return xp;
}

/** "Smoothness 82/100 · smoother than last time", or nothing if it couldn't be judged. */
function smoothText(r) {
  if (r?.smooth?.score == null) return '';
  const last = store.getSessions().filter((s) => s.id !== S.session.id).findLast((s) => s.exercises.some((e) => e.id === r.id && e.smooth?.score != null))
    ?.exercises.find((e) => e.id === r.id).smooth.score;
  const better = last != null && r.smooth.score >= last + 5 ? ` · ${tr('smoother than last time')}` : '';
  return tr('Smoothness {n}/100', { n: r.smooth.score }) + better;
}
const smoothLine = (r) => { const t = smoothText(r); return t ? `<p>〰️ ${t}</p>` : ''; };

function completeExercise() {
  S.running = false;
  const ex = S.ex;
  const xp = finalizeExercise(true);
  const good = ex.reps.filter((r) => r.quality === 'good').length;
  coach.say(ex.def.cues.done, { key: 'done', gap: 0 });
  const next = S.plan[S.idx + 1];
  showModal(`<div class="tick">✓</div>
    <h2>${tr('{name} complete!', { name: tr(ex.def.short) })}</h2>
    <p>${tr('{n} reps · {g} with great form', { n: ex.reps.length, g: good })}</p>
    ${smoothLine(S.session.results.at(-1))}
    <p class="xp-pop">+${xp} XP</p>
    ${next ? `<button class="btn primary big" id="m-next">${tr('Next: {name}', { name: tr(EXERCISES[next].short) })}</button>`
           : `<button class="btn primary big" id="m-summary">${tr('See my progress')}</button>`}`);
  if (next) $('m-next').onclick = () => { S.idx++; hideModal(); goSetup(); };
  else $('m-summary').onclick = finishSession;
}

$('btn-end').onclick = () => {
  if (!S.ex) return;
  S.running = false;
  finalizeExercise(false);
  if (S.session.results.some((r) => r.reps || r.partials)) finishSession();
  else { stopSource(); coach.stop(); renderHome(); }
};

$('hud-name').onclick = toggleTech; // the same details on a phone, which has no keys

document.addEventListener('keydown', (e) => {
  if ($('screen-session').hidden || e.target.tagName === 'INPUT') return;
  if (e.key === 'p' || e.key === 'P') reportPain();
  if ((e.key === 'n' || e.key === 'N') && S.running) completeExercise(); // presenter shortcut
  if (e.key === 'l' || e.key === 'L') toggleLoadView();
  if (e.key === 'd' || e.key === 'D') toggleTech();
  // Turn the demo patient away from the camera, to show the 3D correction working.
  if ((e.key === 't' || e.key === 'T') && S.source?.kind === 'sim') sim.setTurn({ 0: 30, 30: 45 }[sim.turn] ?? 0);
});

// ───────────────────────── Summary ─────────────────────────

function finishSession() {
  hideModal();
  stopSource();
  const sess = S.session;
  const record = {
    id: sess.id,
    date: sess.date,
    startedAt: sess.startedAt,
    durationSec: Math.round((Date.now() - sess.t0) / 1000),
    xp: sess.results.reduce((a, r) => a + r.xp, 0),
    stoppedForPain: sess.stoppedForPain,
    painEvents: sess.painEvents,
    exercises: sess.results,
  };
  const before = store.stats();
  const gardenBefore = garden();
  store.addSession(record);
  syncUp([record]);
  const after = store.stats();
  renderSummary(record, before, after, gardenBefore, garden());
}

/** Current garden, using this patient's knee-extension target for the tree. */
function garden() {
  return gardenState(store.getSessions(), { kneeTarget: store.getProtocol().exercises.kneeExtension.target });
}

function renderSummary(rec, before, after, gardenBefore, gardenAfter) {
  const total = S.plan.length;
  const done = rec.exercises.filter((r) => r.completed).length;
  const reps = rec.exercises.reduce((a, r) => a + r.reps + r.partials, 0);
  const good = rec.exercises.reduce((a, r) => a + r.goodReps, 0);
  const acc = reps ? Math.round((good / reps) * 100) : 0;

  $('sum-levelup').hidden = after.level <= before.level;
  if (after.level > before.level) $('sum-levelup').textContent = tr('Level up! You’re now level {n}', { n: after.level });
  $('sum-garden').innerHTML = gardenSVG(gardenAfter, { grow: rec.id, label: tr("{name}'s recovery garden", { name: S.profile.name }) });
  const planted = gardenAfter.plants.length - gardenBefore.plants.length;
  const news = newMilestones(gardenBefore, gardenAfter);
  $('sum-garden-news').innerHTML = [
    planted > 0 ? `<li>${tr(planted === 1 ? '🌱 You planted 1 new flower today' : '🌱 You planted {n} new flowers today', { n: planted })}</li>` : '',
    ...news.map((m) => `<li class="milestone">${m.icon} <b>${tr('New in your garden:')}</b> ${tr(m.label)}</li>`),
    `<li class="muted">${gardenAfter.next}</li>`,
  ].join('');
  $('sum-title').textContent = tr(rec.stoppedForPain ? 'Rest well today' : done === total ? 'Session complete!' : 'Good effort today');
  $('sum-xp').textContent = `+${rec.xp}`;
  $('sum-streak').textContent = tr('Day {n}', { n: after.streak });
  $('sum-acc').textContent = `${acc}%`;

  const lines = rec.exercises.map((r) => {
    const def = EXERCISES[r.id];
    const best = r.best != null ? ` · ${tr('best {n}°', { n: r.best })}` : '';
    return `<li>${r.completed ? '✅' : '⏸️'} <b>${tr(def.short)}</b>: ${tr('{a}/{b} reps', { a: r.reps, b: r.targetReps })}${best}${r.level === 'easier' ? ` · ${tr('easier version')}` : ''}${smoothText(r) ? `<br><span class="muted">〰️ ${smoothText(r)}</span>` : ''}</li>`;
  });
  if (rec.painEvents.length) {
    lines.push(`<li>${tr('⚠️ Pain reported {n}×', { n: rec.painEvents.length })} · ${tr(rec.stoppedForPain ? 'session stopped, physio alerted' : 'switched to easier version')}</li>`);
  }
  $('sum-list').innerHTML = lines.join('');

  const msg = familyMessage(rec, done, total, acc, after, gardenAfter);
  $('sum-message').textContent = msg;
  $('btn-whatsapp').href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  $('btn-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(msg); $('btn-copy').textContent = tr('Copied ✓'); } catch { /* ignore */ }
  };
  $('btn-copy').textContent = tr('Copy message');
  const gardenLine = news.length ? ` ${tr('New in your garden:')} ${news.map((m) => tr(m.label).split(':')[0]).join(', ')}.` : '';
  coach.say((after.level > before.level ? tr('Level up! You reached level {n}.', { n: after.level }) : tr('Well done.'))
    + ` ${tr('Streak: day {n}.', { n: after.streak })}` + gardenLine, { key: 'summary', gap: 0 });
  show('summary');
}

function familyMessage(rec, done, total, acc, st, g) {
  const who = S.profile.family || S.profile.name;
  const date = new Date().toLocaleDateString(langInfo().locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const lines = [`🩺 ${tr('{who}: {done}/{total} exercises done', { who, done, total })}${done === total ? ' ✓' : ''} (${date})`];
  for (const r of rec.exercises) {
    lines.push(`${r.completed ? '✅' : '⏸️'} ${tr(EXERCISES[r.id].short)}: ${tr('{a}/{b} reps', { a: r.reps, b: r.targetReps })}${r.best != null ? `, ${tr('best {n}°', { n: r.best })}` : ''}`);
  }
  lines.push(`🎯 ${tr('Good form: {n}%', { n: acc })}`);
  lines.push(`🔥 ${tr('Streak: Day {s} · Level {l}', { s: st.streak, l: st.level })}`);
  lines.push(`🌻 ${tr('Recovery garden: {n} plants', { n: g.plants.length })}${g.tree.fruit ? tr(', and the tree is bearing fruit') : ''}${g.butterflies ? ' 🦋' : ''}`);
  if (rec.stoppedForPain) lines.push(`⚠️ ${tr('Stopped early because of pain. The physio has been alerted.')}`);
  else if (rec.painEvents.length) {
    lines.push(`⚠️ ${rec.painEvents.length === 1 ? tr('Reported pain once, switched to an easier version.')
      : tr('Reported pain {n} times, switched to an easier version.', { n: rec.painEvents.length })}`);
  }
  lines.push(tr('Sent from {app}', { app: APP_NAME }));
  return lines.join('\n');
}

$('btn-home').onclick = () => { coach.stop(); renderHome(); };


// ───────────────────────── Account & cloud sync ─────────────────────────
// Optional: the app works fully offline. Signing in lets the physio see
// progress on the clinician page and send an updated prescription.

const A = { user: null, profile: null, physio: null, syncing: false, error: '' };

async function updateAccountButton() {
  A.user ??= await cloud.currentUser('patient');
  const pending = cloud.outboxSize();
  $('btn-account').textContent = A.user
    ? (pending ? tr('☁️ {n} waiting to sync', { n: pending }) : tr('☁️ Synced'))
    : tr('☁️ Sign in');
}

/** Upload sessions in the background; failures stay in the outbox for later. */
async function syncUp(sessions) {
  if (!A.user && !(A.user = await cloud.currentUser('patient'))) return;
  try { await cloud.pushSessions(sessions); } catch (err) { console.warn('Sync failed, will retry', err); }
  if (!$('screen-home').hidden) updateAccountButton();
}

/** On start-up and sign-in: send anything waiting, fetch the physio's latest prescription and any sessions from other devices. */
async function syncDown() {
  A.user = await cloud.currentUser('patient');
  if (!A.user || A.syncing) return;
  A.syncing = true;
  try {
    A.profile = await cloud.ensureProfile('patient', { name: S.profile?.name ?? '', family: S.profile?.family ?? '' });
    A.physio = await cloud.myClinician(A.profile);
    await cloud.pushSessions([]).catch(() => {});
    const { sessions, protocol } = await cloud.pullPatient();
    store.mergeSessions(sessions);
    if (protocol) store.saveProtocol(protocol);
    if (!S.profile && A.profile.name) { S.profile = { name: A.profile.name, family: A.profile.family_name }; store.saveProfile(S.profile); }
    if (S.profile && !$('screen-home').hidden) renderHome();
  } catch (err) {
    console.warn('Sync failed', err);
  } finally {
    A.syncing = false;
  }
}

function accountView() {
  const msg = A.error ? `<p class="alert">${esc(A.error)}</p>` : '';
  if (!A.user) {
    return `<h2>${tr('Sign in to sync')}</h2>
      <p class="muted">${tr('Optional. Your physiotherapist will see your progress, and can update your exercises.')}</p>
      ${msg}
      <form id="acc-form" class="acc-form">
        <label class="field"><span>${tr('Email')}</span><input id="acc-email" type="email" autocomplete="email" required></label>
        <label class="field"><span>${tr('Password')}</span><input id="acc-pass" type="password" autocomplete="current-password" minlength="6" required></label>
        <button class="btn primary big" type="submit" data-mode="in">${tr('Sign in')}</button>
        <button class="btn ghost big" type="submit" data-mode="up">${tr('Create account')}</button>
      </form>
      <button class="link" id="acc-close" type="button">${tr('Not now')}</button>`;
  }
  const physio = A.physio
    ? `<p class="good-text"><b>✓ ${tr('Linked to {name}', { name: esc(A.physio.name || tr('your physiotherapist')) })}</b></p>`
    : `<form id="acc-link" class="acc-form">
         <label class="field"><span>${tr('Clinic code from your physiotherapist')}</span><input id="acc-code" maxlength="6" autocapitalize="characters" required></label>
         <button class="btn primary big" type="submit">${tr('Link')}</button>
       </form>`;
  return `<h2>☁️ ${tr('Signed in')}</h2>
    <p class="muted">${esc(A.user.email || '')}</p>
    ${msg}
    ${physio}
    <p class="muted small">${tr('Sessions on this phone are synced automatically.')}</p>
    <button class="btn ghost" id="acc-out" type="button">${tr('Sign out')}</button>
    <button class="link" id="acc-close" type="button">${tr('Close')}</button>`;
}

function renderAccount() {
  $('account-body').innerHTML = accountView();
  $('acc-close').onclick = () => $('account').close();
  const form = $('acc-form');
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const mode = e.submitter?.dataset.mode || 'in';
      const email = $('acc-email').value.trim(), pass = $('acc-pass').value;
      A.error = '';
      try {
        if (mode === 'up') {
          const r = await cloud.signUp('patient', email, pass);
          if (r.needsConfirm) { A.error = tr('Check your email and tap the link to confirm, then sign in here.'); renderAccount(); return; }
        } else {
          await cloud.signIn('patient', email, pass);
        }
        A.user = await cloud.currentUser('patient');
        await syncUp(store.getSessions());
        await syncDown();
      } catch (err) {
        A.error = tr(friendlyError(err));
      }
      renderAccount();
      updateAccountButton();
    };
  }
  const link = $('acc-link');
  if (link) {
    link.onsubmit = async (e) => {
      e.preventDefault();
      A.error = '';
      try {
        await cloud.linkToClinician($('acc-code').value);
        await syncDown();
      } catch (err) { A.error = tr(friendlyError(err)); }
      renderAccount();
    };
  }
  const out = $('acc-out');
  if (out) out.onclick = async () => { await cloud.signOut('patient'); Object.assign(A, { user: null, profile: null, physio: null, error: '' }); renderAccount(); updateAccountButton(); };
}

function friendlyError(err) {
  const m = String(err?.message || err);
  if (/invalid login/i.test(m)) return 'Wrong email or password.';
  if (/already registered/i.test(m)) return 'That email already has an account. Sign in instead.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first (check your inbox).';
  if (/No physiotherapist has that code/i.test(m)) return 'No physiotherapist has that code. Check it and try again.';
  if (/clinician account/i.test(m)) return 'This account is a clinician account. Use a separate patient account here.';
  if (/password/i.test(m) && /6/.test(m)) return 'Password must be at least 6 characters.';
  if (/fetch|network|Failed to load/i.test(m)) return 'Can’t reach the server. Check your internet connection.';
  return m;
}

$('btn-account').onclick = () => { A.error = ''; renderAccount(); $('account').showModal(); };
window.addEventListener('online', () => syncUp([]));

// ───────────────────────── Start (last, so everything above is defined) ─────────────────────────

S.profile = store.getProfile();
S.protocol = store.getProtocol();
if (S.profile) renderHome();
else show('onboard');
syncDown();
