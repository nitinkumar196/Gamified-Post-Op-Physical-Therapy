// Clinician dashboard: alerts, adherence and form stats, ROM trend charts,
// session log and the protocol editor.
// Two sources: "this device" (the local demo data) or, once a clinician signs
// in, any patient who has linked to them with the clinic code (from Supabase).
import { EXERCISES, byPart } from './exercises.js';
import * as store from './store.js';
import * as cloud from './cloud.js';

// What the page is showing: local data, or a linked patient's cloud data.
const V = { source: 'local', patient: null, data: null, me: null, patients: [], error: '' };

function currentData() {
  if (V.source === 'cloud' && V.data) {
    return {
      profile: { name: V.patient.name || 'Patient' },
      protocol: store.normalizeProtocol(V.data.protocol || {}),
      sessions: [...V.data.sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    };
  }
  return {
    profile: store.getProfile(),
    protocol: store.getProtocol(),
    sessions: store.getSessions().sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
  };
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const FAULT_NAMES = {
  thighLift: 'thigh lifted', lean: 'leaning', chestUp: 'chest dropped', standTall: 'not standing tall',
  heelUp: 'heel lifted', kneeBent: 'knee bent', trunkLean: 'leaning sideways',
  elbowBent: 'elbow bent', leanBack: 'leaning back', elbowDrift: 'elbow drifted forward',
  feetFar: 'feet too far', kneesBent: 'knees bent', sway: 'swaying',
};

function render() {
  const { profile, protocol, sessions } = currentData();
  const st = store.stats(sessions);

  $('d-patient').textContent = profile ? profile.name : 'No patient yet';
  $('d-sub').textContent = V.source === 'cloud'
    ? `Synced patient · ${sessions.length} session${sessions.length === 1 ? '' : 's'} logged`
    : profile
      ? `This device (demo data) · ${sessions.length} session${sessions.length === 1 ? '' : 's'} logged`
      : 'Open the patient app first, or load the demo history.';
  $('d-seed').hidden = V.source === 'cloud';
  renderClinic();

  renderAlerts(sessions);
  renderTiles(sessions, st);
  renderChart($('c-knee'), series(sessions, 'kneeExtension'), protocol.exercises.kneeExtension.target);
  renderChart($('c-squat'), series(sessions, 'miniSquat'), protocol.exercises.miniSquat.target);
  renderTable(sessions);
  renderProtocol(protocol);
}

function lastDays(sessions, n) {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - (n - 1));
  return sessions.filter((s) => new Date(s.startedAt) >= from);
}

function renderAlerts(sessions) {
  const recent = lastDays(sessions, 7);
  const rows = [];
  for (const s of recent.filter((x) => x.stoppedForPain).reverse()) {
    rows.push(`<div class="alert-row"><span class="icon">⚠️</span><div><b>Session stopped for pain</b> on ${fmtDate(s.startedAt)}:
      reported ${s.painEvents.length}× during ${[...new Set(s.painEvents.map((p) => EXERCISES[p.exercise]?.short))].join(', ')}.
      Consider a check-in call.</div></div>`);
  }
  const painCount = recent.reduce((a, s) => a + s.painEvents.length, 0);
  if (painCount >= 3 && !rows.length) {
    rows.push(`<div class="alert-row"><span class="icon">⚠️</span><div><b>${painCount} pain reports this week.</b> Review the targets below.</div></div>`);
  }
  $('d-alerts').innerHTML = rows.join('');
}

function renderTiles(sessions, st) {
  const week = lastDays(sessions, 7);
  const days = new Set(week.map((s) => s.date)).size;
  let reps = 0, good = 0;
  for (const s of sessions) for (const e of s.exercises) { reps += e.reps + e.partials; good += e.goodReps; }
  const knee = series(sessions, 'kneeExtension');
  const first = knee[0]?.value, last = knee.at(-1)?.value;
  const pain = week.reduce((a, s) => a + s.painEvents.length, 0);
  const tiles = [
    { label: 'Adherence (7 days)', value: `${days}/7`, sub: `days with a session · streak ${st.streak}` },
    { label: 'Good form', value: reps ? `${Math.round((good / reps) * 100)}%` : '–', sub: `${good} of ${reps} reps, all sessions` },
    { label: 'Knee extension', value: last != null ? `${last}°` : '–', sub: first != null && knee.length > 1 ? `${last - first >= 0 ? '+' : ''}${last - first}° since ${fmtDate(knee[0].date)}` : 'best angle, latest session' },
    { label: 'Pain reports (7 days)', value: String(pain), sub: pain ? 'see session log' : 'none reported' },
  ];
  $('d-tiles').innerHTML = tiles.map((t) =>
    `<div class="tile"><div class="label">${t.label}</div><div class="value">${t.value}</div><div class="sub">${t.sub}</div></div>`).join('');
}

function series(sessions, id) {
  const out = [];
  for (const s of sessions) {
    const e = s.exercises.find((x) => x.id === id);
    if (e && e.best != null) out.push({ date: s.startedAt, value: e.best, level: e.level });
  }
  return out;
}

// Single-series line chart in SVG with a target reference line and hover tooltip.
function renderChart(el, pts, target) {
  if (!pts.length) { el.innerHTML = '<div class="empty">No sessions yet</div>'; return; }
  const W = 520, H = 230, m = { l: 40, r: 56, t: 14, b: 30 };
  const vals = [...pts.map((p) => p.value), target];
  let lo = Math.floor((Math.min(...vals) - 6) / 10) * 10, hi = Math.ceil((Math.max(...vals) + 4) / 10) * 10;
  if (hi - lo < 20) hi = lo + 20;
  const x = (i) => m.l + (pts.length === 1 ? (W - m.l - m.r) / 2 : (i * (W - m.l - m.r)) / (pts.length - 1));
  const y = (v) => m.t + ((hi - v) * (H - m.t - m.b)) / (hi - lo);
  const ticks = [];
  for (let v = lo; v <= hi; v += 10) ticks.push(v);
  const step = Math.ceil(pts.length / 6);

  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = pts.at(-1);
  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Best angle per session, latest ${last.value}°, target ${target}°">
      <g class="grid">${ticks.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>
      <line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>
      <g class="axis">
        ${ticks.map((v) => `<text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}°</text>`).join('')}
        ${pts.map((p, i) => (i % step === 0 || i === pts.length - 1)
          ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${new Date(p.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</text>` : '').join('')}
      </g>
      <line class="target" x1="${m.l}" x2="${W - m.r}" y1="${y(target)}" y2="${y(target)}"/>
      <text class="target-label" x="${W - m.r + 6}" y="${y(target) + 4}">target</text>
      <path class="series" d="${path}"/>
      ${pts.map((p, i) => `<circle class="dot" cx="${x(i)}" cy="${y(p.value)}" r="4.5"/>`).join('')}
      <text class="end-label" x="${x(pts.length - 1) + 10}" y="${y(last.value) - 8}">${last.value}°</text>
      <line class="crosshair" y1="${m.t}" y2="${H - m.b}" x1="0" x2="0" visibility="hidden"/>
      <rect x="${m.l - 10}" y="0" width="${W - m.l - m.r + 20}" height="${H}" fill="transparent" class="hit"/>
    </svg>
    <div class="tooltip" hidden></div>`;

  const svg = el.querySelector('svg'), tip = el.querySelector('.tooltip'), cross = el.querySelector('.crosshair');
  const hit = el.querySelector('.hit');
  hit.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * W;
    let best = 0;
    pts.forEach((_, i) => { if (Math.abs(x(i) - sx) < Math.abs(x(best) - sx)) best = i; });
    const p = pts[best];
    cross.setAttribute('x1', x(best)); cross.setAttribute('x2', x(best));
    cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.style.left = `${(x(best) / W) * r.width}px`;
    tip.style.top = `${(y(p.value) / H) * r.height}px`;
    tip.textContent = `${fmtDate(p.date)} · ${p.value}°${p.level === 'easier' ? ' (easier)' : ''}`;
  });
  hit.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
}

function renderTable(sessions) {
  const rows = [];
  for (const s of [...sessions].reverse()) {
    s.exercises.forEach((e, i) => {
      const attempts = e.reps + e.partials;
      const faults = Object.entries(e.faults || {}).map(([k, n]) => `${FAULT_NAMES[k] || k} ×${n}`).join(', ') || '–';
      const pain = s.painEvents.filter((p) => p.exercise === e.id).length;
      rows.push(`<tr>
        <td>${i === 0 ? fmtDate(s.startedAt) : ''}</td>
        <td>${esc(EXERCISES[e.id]?.short ?? e.id)}${e.completed ? '' : ' <span class="muted">(stopped)</span>'}</td>
        <td>${e.level === 'easier' ? '<span class="pill easier">easier</span>' : 'normal'}</td>
        <td class="num">${e.reps}/${e.targetReps}${e.partials ? ` <span class="muted">+${e.partials} partial</span>` : ''}</td>
        <td class="num">${attempts ? Math.round((e.goodReps / attempts) * 100) : 0}%</td>
        <td class="num">${e.best != null ? `${e.best}°` : '–'}</td>
        <td>${faults}</td>
        <td>${pain ? `<span class="pill pill-pain">${pain}× pain${s.stoppedForPain ? ', stopped' : ''}</span>` : '–'}</td>
      </tr>`);
    });
  }
  $('d-rows').innerHTML = rows.join('') || '<tr><td colspan="8" class="muted">No sessions yet.</td></tr>';
}

const FIELDS = [
  ['reps', 'Reps', 1, 20, 1],
  ['target', 'Target angle (°)', 'range', 'range', 1],
  ['easierTarget', 'Easier target (°)', 'range', 'range', 1],
  ['holdSec', 'Hold (s)', 0, 10, 0.5],
  ['easierHoldSec', 'Easier hold (s)', 0, 10, 0.5],
];

function renderProtocol(p) {
  const form = $('d-protocol');
  const exHtml = byPart().map(({ part, list }) => `<h3 class="part-head">${part}</h3>` + list.map((def) => {
    const id = def.id;
    const rx = p.exercises[id];
    const extra = rx.safetyLimit != null ? [['safetyLimit', 'Safety limit (°)', 60, 140, 1]] : [];
    return `<fieldset>
      <legend>${def.name}</legend>
      <label class="check"><input type="checkbox" name="${id}.enabled" ${rx.enabled ? 'checked' : ''}> Prescribed</label>
      <div class="row">
        ${[...FIELDS, ...extra].map(([k, label, min, max, step]) => {
          if (min === 'range') [min, max] = def.range;
          return `<label>${label}<input type="number" name="${id}.${k}" value="${rx[k]}" min="${min}" max="${max}" step="${step}" required></label>`;
        }).join('')}
      </div>
      <p class="muted small">${def.view}. ${def.help}</p>
    </fieldset>`;
  }).join('')).join('');
  form.innerHTML = `
    <fieldset>
      <legend>General</legend>
      <div class="row">
        <label>Operated leg
          <select name="side">
            ${['auto', 'left', 'right'].map((s) => `<option value="${s}" ${p.side === s ? 'selected' : ''}>${s === 'auto' ? 'Auto-detect' : s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
          </select>
        </label>
        <label>Stop session after N pain reports<input type="number" name="painStopsAfter" value="${p.painStopsAfter}" min="1" max="5" step="1" required></label>
      </div>
      <label class="check" style="margin-top:12px"><input type="checkbox" name="setupCheck" ${p.setupCheck ? 'checked' : ''}> Safety checklist and footprint position check before each exercise</label>
    </fieldset>
    ${exHtml}
    <div class="actions">
      <button class="btn primary" type="submit">Save protocol</button>
      <button class="btn ghost" type="button" id="d-defaults">Reset to defaults</button>
      <span class="saved" id="d-saved" hidden>Saved ✓</span>
    </div>`;

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const next = structuredClone(currentData().protocol);
    next.side = fd.get('side');
    next.painStopsAfter = +fd.get('painStopsAfter');
    next.setupCheck = fd.get('setupCheck') === 'on';
    for (const id of Object.keys(EXERCISES)) {
      const rx = next.exercises[id];
      rx.enabled = fd.get(`${id}.enabled`) === 'on';
      for (const [k] of [...FIELDS, ['safetyLimit']]) if (fd.has(`${id}.${k}`)) rx[k] = +fd.get(`${id}.${k}`);
    }
    try {
      if (V.source === 'cloud') { await cloud.saveProtocolFor(V.patient.id, next); V.data.protocol = next; }
      else store.saveProtocol(next);
    } catch (err) { alert(`Could not save: ${err.message}`); return; }
    render();
    $('d-saved').hidden = false;
    setTimeout(() => { const s = $('d-saved'); if (s) s.hidden = true; }, 2000);
  };
  $('d-defaults').onclick = async () => {
    if (V.source === 'cloud') { await cloud.saveProtocolFor(V.patient.id, {}); V.data.protocol = {}; }
    else store.saveProtocol({});
    render();
  };
}

$('d-seed').onclick = () => {
  if (store.getSessions().length && !confirm('Replace the session history on this device with demo data?')) return;
  if (!store.getProfile()) store.saveProfile({ name: 'Raju', family: 'Appa' });
  store.seedDemo();
  render();
};

// ───────── Clinic account (Supabase) ─────────

function renderClinic() {
  const box = $('d-clinic');
  if (!V.me) {
    box.innerHTML = `<div class="clinic-row">
      <div><b>☁️ Patients on their own phones</b><br>
      <span class="muted small">Sign in to see the patients who linked to you with your clinic code. Without signing in, this page shows the demo data on this device.</span></div>
      <button class="btn primary small" id="d-signin" type="button">Clinician sign in</button></div>`;
    $('d-signin').onclick = () => { V.error = ''; renderClinicDialog(); $('d-account').showModal(); };
    return;
  }
  const opts = [`<option value="">This device (demo data)</option>`,
    ...V.patients.map((p) => `<option value="${p.id}" ${V.patient?.id === p.id ? 'selected' : ''}>${esc(p.name || 'Unnamed patient')}</option>`)];
  box.innerHTML = `<div class="clinic-row">
      <div><b>${esc(V.me.name || V.me.email)}</b> · clinic code <span class="code">${esc(V.me.clinic_code || '…')}</span><br>
      <span class="muted small">Give patients this code. They enter it in the patient app under ☁️ Sign in.</span></div>
      <label class="small">Patient
        <select id="d-patient-pick">${opts.join('')}</select></label>
      <button class="btn ghost small" id="d-refresh" type="button">↻ Refresh</button>
      <button class="btn ghost small" id="d-signout" type="button">Sign out</button>
    </div>
    ${V.patients.length ? '' : '<p class="muted small">No patients linked yet.</p>'}
    ${V.error ? `<p class="alert">${esc(V.error)}</p>` : ''}`;
  $('d-patient-pick').onchange = (e) => openPatient(e.target.value);
  $('d-refresh').onclick = () => loadClinic(V.patient?.id);
  $('d-signout').onclick = async () => {
    await cloud.signOut('clinician');
    Object.assign(V, { me: null, patients: [], patient: null, data: null, source: 'local' });
    render();
  };
}

async function openPatient(id) {
  V.error = '';
  if (!id) { Object.assign(V, { source: 'local', patient: null, data: null }); render(); return; }
  try {
    V.patient = V.patients.find((p) => p.id === id);
    V.data = await cloud.patientData(id);
    V.source = 'cloud';
  } catch (err) { V.error = err.message; }
  render();
}

async function loadClinic(keepPatient) {
  try {
    if (!(await cloud.currentUser('clinician'))) return;
    V.me = await cloud.ensureProfile('clinician', { name: V.pendingName || '' });
    V.me.clinic_code = await cloud.ensureClinicCode(V.me);
    V.patients = await cloud.listPatients();
    if (keepPatient) await openPatient(keepPatient);
    else render();
  } catch (err) {
    V.error = err.message;
    render();
  }
}

function renderClinicDialog() {
  $('d-account-body').innerHTML = `<h2>Clinician sign in</h2>
    <p class="muted">Use a clinician account, separate from any patient account.</p>
    ${V.error ? `<p class="alert">${esc(V.error)}</p>` : ''}
    <form id="d-acc" class="acc-form">
      <label class="field"><span>Your name (for new accounts)</span><input id="d-name" placeholder="e.g. Dr. Kavya Rao" autocomplete="name"></label>
      <label class="field"><span>Email</span><input id="d-email" type="email" autocomplete="email" required></label>
      <label class="field"><span>Password</span><input id="d-pass" type="password" minlength="6" autocomplete="current-password" required></label>
      <button class="btn primary big" type="submit" data-mode="in">Sign in</button>
      <button class="btn ghost big" type="submit" data-mode="up">Create clinician account</button>
    </form>
    <button class="link" id="d-acc-close" type="button">Cancel</button>`;
  $('d-acc-close').onclick = () => $('d-account').close();
  $('d-acc').onsubmit = async (e) => {
    e.preventDefault();
    const mode = e.submitter?.dataset.mode || 'in';
    V.error = '';
    V.pendingName = $('d-name').value.trim();
    try {
      if (mode === 'up') {
        if (!V.pendingName) throw new Error('Please enter your name for the new account.');
        const r = await cloud.signUp('clinician', $('d-email').value.trim(), $('d-pass').value);
        if (r.needsConfirm) throw new Error('Check your email and click the link to confirm, then sign in here.');
      } else {
        await cloud.signIn('clinician', $('d-email').value.trim(), $('d-pass').value);
      }
      $('d-account').close();
      await loadClinic();
    } catch (err) {
      V.error = /invalid login/i.test(err.message) ? 'Wrong email or password.' : err.message;
      renderClinicDialog();
    }
  };
}

render();
loadClinic();
