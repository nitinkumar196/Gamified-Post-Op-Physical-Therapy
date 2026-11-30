// Cloud sync with Supabase (accounts, sessions, prescriptions).
// The app works fully without it: everything is saved locally first, and
// synced when the person is signed in. The Supabase library is only loaded
// when needed, so the app still opens offline.
import { SUPABASE } from './config.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
const OUTBOX = 'hq.outbox';

const clients = {};

/**
 * One client per role, each with its own saved sign-in, so a patient and a
 * clinician can both be signed in on the same demo laptop.
 */
export async function client(role) {
  if (!SUPABASE.url || !SUPABASE.key) throw new Error('Cloud sync is not configured');
  clients[role] ??= import(LIB).then(({ createClient }) =>
    createClient(SUPABASE.url, SUPABASE.key, { auth: { persistSession: true, storageKey: `gpt-auth-${role}` } }));
  return clients[role];
}

const check = ({ data, error }) => { if (error) throw error; return data; };

// ───────── Accounts ─────────

export async function currentUser(role) {
  try {
    const sb = await client(role);
    const { data } = await sb.auth.getSession();
    return data.session?.user ?? null;
  } catch { return null; }
}

/** Returns { user } when signed in straight away, or { needsConfirm: true } if Supabase emailed a link. */
export async function signUp(role, email, password) {
  const sb = await client(role);
  const data = check(await sb.auth.signUp({ email, password }));
  return data.session ? { user: data.user } : { needsConfirm: true };
}

export async function signIn(role, email, password) {
  const sb = await client(role);
  return check(await sb.auth.signInWithPassword({ email, password })).user;
}

export async function signOut(role) {
  const sb = await client(role);
  await sb.auth.signOut();
}

/** The signed-in person's profile, created on first sign-in. */
export async function ensureProfile(role, { name = '', family = '' } = {}) {
  const sb = await client(role);
  const user = (await sb.auth.getUser()).data.user;
  if (!user) throw new Error('Not signed in');
  let row = check(await sb.from('profiles').select('*').eq('id', user.id).maybeSingle());
  if (!row) {
    row = check(await sb.from('profiles').insert({ id: user.id, role, name, family_name: family }).select().single());
  } else if (name && row.name !== name) {
    row = check(await sb.from('profiles').update({ name, family_name: family }).eq('id', user.id).select().single());
  }
  if (row.role !== role) {
    throw new Error(role === 'clinician'
      ? 'This account is a patient account. Use a separate clinician account here.'
      : 'This account is a clinician account. Use a separate patient account here.');
  }
  return { ...row, email: user.email };
}

// ───────── Patient side ─────────

export async function linkToClinician(code) {
  const sb = await client('patient');
  return check(await sb.rpc('link_to_clinician', { code }));
}

export async function myClinician(profile) {
  if (!profile?.clinician_id) return null;
  const sb = await client('patient');
  return check(await sb.from('profiles').select('name').eq('id', profile.clinician_id).maybeSingle());
}

const readOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX)) || []; } catch { return []; } };
const writeOutbox = (v) => { try { localStorage.setItem(OUTBOX, JSON.stringify(v)); } catch { /* ignore */ } };

/** Upload sessions (skipping ones already there). Failed uploads wait in an outbox. */
export async function pushSessions(sessions) {
  const pending = [...readOutbox(), ...sessions];
  if (!pending.length) return 0;
  try {
    const sb = await client('patient');
    const user = (await sb.auth.getUser()).data.user;
    if (!user) throw new Error('Not signed in');
    const rows = [...new Map(pending.map((s) => [s.id, s])).values()].map((s) => ({
      // Prefix with the user id so two patients' demo sessions never collide.
      id: s.id.startsWith(user.id) ? s.id : `${user.id}:${s.id}`,
      patient_id: user.id, started_at: s.startedAt, data: s,
    }));
    check(await sb.from('sessions').upsert(rows, { onConflict: 'id', ignoreDuplicates: true }));
    writeOutbox([]);
    return rows.length;
  } catch (err) {
    writeOutbox(pending);
    throw err;
  }
}

/** Everything the patient needs from the cloud: their sessions and their physio's prescription. */
export async function pullPatient() {
  const sb = await client('patient');
  const user = (await sb.auth.getUser()).data.user;
  const sessions = check(await sb.from('sessions').select('data').eq('patient_id', user.id).order('started_at'));
  const protocol = check(await sb.from('protocols').select('data').eq('patient_id', user.id).maybeSingle());
  return { sessions: sessions.map((r) => r.data), protocol: protocol?.data ?? null };
}

export const outboxSize = () => readOutbox().length;

// ───────── Clinician side ─────────

export async function ensureClinicCode(profile) {
  if (profile.clinic_code) return profile.clinic_code;
  const sb = await client('clinician');
  return check(await sb.rpc('new_clinic_code'));
}

export async function listPatients() {
  const sb = await client('clinician');
  const me = (await sb.auth.getUser()).data.user;
  return check(await sb.from('profiles').select('id, name, family_name, created_at').eq('clinician_id', me.id).order('name'));
}

export async function patientData(patientId) {
  const sb = await client('clinician');
  const sessions = check(await sb.from('sessions').select('data').eq('patient_id', patientId).order('started_at'));
  const protocol = check(await sb.from('protocols').select('data').eq('patient_id', patientId).maybeSingle());
  return { sessions: sessions.map((r) => r.data), protocol: protocol?.data ?? null };
}

export async function saveProtocolFor(patientId, protocol) {
  const sb = await client('clinician');
  const me = (await sb.auth.getUser()).data.user;
  check(await sb.from('protocols').upsert({ patient_id: patientId, data: protocol, updated_by: me.id, updated_at: new Date().toISOString() }));
}
