-- Gamified Post-Op Physical Therapy: database setup.
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste all of this → Run.
-- Safe to run again (it drops and recreates the policies and function).

-- ───────── Tables ─────────

-- One row per signed-in person.
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  role          text not null default 'patient' check (role in ('patient', 'clinician')),
  name          text not null default '',
  family_name   text not null default '',
  clinic_code   text unique,                          -- clinicians only: patients type this to link
  clinician_id  uuid references public.profiles (id) on delete set null,  -- patients only
  created_at    timestamptz not null default now()
);

-- Finished exercise sessions (the same JSON the app stores locally).
create table if not exists public.sessions (
  id          text primary key,
  patient_id  uuid not null references public.profiles (id) on delete cascade,
  started_at  timestamptz not null,
  data        jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists sessions_patient_idx on public.sessions (patient_id, started_at);

-- The clinician's prescription for a patient.
create table if not exists public.protocols (
  patient_id  uuid primary key references public.profiles (id) on delete cascade,
  data        jsonb not null,
  updated_by  uuid references public.profiles (id),
  updated_at  timestamptz not null default now()
);

-- ───────── Helper ─────────

-- Is the signed-in user the clinician of this patient?
create or replace function public.is_my_patient(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and clinician_id = auth.uid());
$$;

-- The signed-in patient's physio (used by a policy without recursing into profiles).
create or replace function public.my_clinician()
returns uuid language sql stable security definer set search_path = public as $$
  select clinician_id from profiles where id = auth.uid();
$$;

-- A patient links to their physio by typing the clinic code.
create or replace function public.link_to_clinician(code text)
returns text language plpgsql security definer set search_path = public as $$
declare cid uuid; cname text;
begin
  select id, name into cid, cname from profiles
   where role = 'clinician' and clinic_code = upper(trim(code));
  if cid is null then raise exception 'No physiotherapist has that code'; end if;
  update profiles set clinician_id = cid where id = auth.uid() and role = 'patient';
  return cname;
end $$;

-- Clinicians get a random 6-character clinic code.
create or replace function public.new_clinic_code()
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  loop
    c := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when length(c) = 6 and not exists (select 1 from profiles where clinic_code = c);
  end loop;
  update profiles set clinic_code = c where id = auth.uid() and role = 'clinician';
  return c;
end $$;

-- ───────── Row-level security: each person only sees their own data ─────────

alter table public.profiles  enable row level security;
alter table public.sessions  enable row level security;
alter table public.protocols enable row level security;

drop policy if exists "profiles: read own or my patients" on public.profiles;
drop policy if exists "profiles: create own"              on public.profiles;
drop policy if exists "profiles: update own"              on public.profiles;
drop policy if exists "profiles: patient sees own physio" on public.profiles;
create policy "profiles: read own or my patients" on public.profiles
  for select using (id = auth.uid() or clinician_id = auth.uid());
create policy "profiles: patient sees own physio" on public.profiles
  for select using (id = public.my_clinician());
create policy "profiles: create own" on public.profiles
  for insert with check (id = auth.uid());
create policy "profiles: update own" on public.profiles
  for update using (id = auth.uid());

drop policy if exists "sessions: patient writes own" on public.sessions;
drop policy if exists "sessions: patient reads own"  on public.sessions;
drop policy if exists "sessions: clinician reads"    on public.sessions;
create policy "sessions: patient writes own" on public.sessions
  for insert with check (patient_id = auth.uid());
create policy "sessions: patient reads own" on public.sessions
  for select using (patient_id = auth.uid());
create policy "sessions: clinician reads" on public.sessions
  for select using (public.is_my_patient(patient_id));

drop policy if exists "protocols: patient reads own"   on public.protocols;
drop policy if exists "protocols: clinician manages"   on public.protocols;
drop policy if exists "protocols: clinician updates"   on public.protocols;
create policy "protocols: patient reads own" on public.protocols
  for select using (patient_id = auth.uid());
create policy "protocols: clinician manages" on public.protocols
  for all using (public.is_my_patient(patient_id)) with check (public.is_my_patient(patient_id));

grant execute on function public.link_to_clinician(text) to authenticated;
grant execute on function public.new_clinic_code() to authenticated;
grant execute on function public.is_my_patient(uuid) to authenticated;
grant execute on function public.my_clinician() to authenticated;
