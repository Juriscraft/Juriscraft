-- JLSC Central Cabinet phased elections and public applications.
-- Application records and phase controls are only accessed through the server-side Edge Function.

create table if not exists public.jlsc_cabinet_election_stages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  phase_order integer not null unique check (phase_order between 1 and 20),
  title text not null check (length(trim(title)) between 3 and 180),
  positions jsonb not null check (jsonb_typeof(positions) = 'array' and jsonb_array_length(positions) between 1 and 5),
  announcement text not null default '' check (length(announcement) <= 6000),
  status text not null default 'draft' check (status in ('draft','announced','open','closed','completed')),
  opens_at timestamptz,
  closes_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (opens_at is null or closes_at is null or closes_at > opens_at)
);
create unique index if not exists jlsc_cabinet_only_one_open_phase_idx
  on public.jlsc_cabinet_election_stages(status) where status = 'open';

create table if not exists public.jlsc_cabinet_election_applications (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.jlsc_cabinet_election_stages(id) on delete restrict,
  office_designation text not null check (length(trim(office_designation)) between 3 and 180),
  full_name text not null check (length(trim(full_name)) between 2 and 180),
  email text not null check (length(trim(email)) between 5 and 320),
  province_unit_id uuid not null references public.jlsc_directory_units(id) on delete restrict,
  province_name text not null,
  district_unit_id uuid not null references public.jlsc_directory_units(id) on delete restrict,
  district_name text not null,
  city text not null check (length(trim(city)) between 2 and 120),
  terms_version text not null,
  terms_accepted_at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted','under_review','selected','rejected')),
  decision_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists jlsc_cabinet_application_duplicate_idx
  on public.jlsc_cabinet_election_applications(stage_id, lower(email), office_designation);
create unique index if not exists jlsc_cabinet_one_selected_per_office_idx
  on public.jlsc_cabinet_election_applications(stage_id, office_designation)
  where status = 'selected';
create index if not exists jlsc_cabinet_applications_stage_status_idx
  on public.jlsc_cabinet_election_applications(stage_id, status, submitted_at desc);

create table if not exists public.jlsc_cabinet_election_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  stage_id uuid references public.jlsc_cabinet_election_stages(id) on delete set null,
  application_id uuid references public.jlsc_cabinet_election_applications(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists jlsc_cabinet_election_events_stage_idx
  on public.jlsc_cabinet_election_events(stage_id, created_at desc);

create or replace function public.jlsc_cabinet_elections_touch_updated_at()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists jlsc_cabinet_election_stages_touch_updated_at on public.jlsc_cabinet_election_stages;
create trigger jlsc_cabinet_election_stages_touch_updated_at
before update on public.jlsc_cabinet_election_stages
for each row execute function public.jlsc_cabinet_elections_touch_updated_at();
drop trigger if exists jlsc_cabinet_election_applications_touch_updated_at on public.jlsc_cabinet_election_applications;
create trigger jlsc_cabinet_election_applications_touch_updated_at
before update on public.jlsc_cabinet_election_applications
for each row execute function public.jlsc_cabinet_elections_touch_updated_at();

alter table public.jlsc_cabinet_election_stages enable row level security;
alter table public.jlsc_cabinet_election_applications enable row level security;
alter table public.jlsc_cabinet_election_events enable row level security;

revoke all on public.jlsc_cabinet_election_stages from anon, authenticated;
revoke all on public.jlsc_cabinet_election_applications from anon, authenticated;
revoke all on public.jlsc_cabinet_election_events from anon, authenticated;
grant all on public.jlsc_cabinet_election_stages to service_role;
grant all on public.jlsc_cabinet_election_applications to service_role;
grant all on public.jlsc_cabinet_election_events to service_role;

-- Initial public plan: President and Senior National Vice President first; each later
-- designation is a separately announced phase. Admin opens phases individually.
insert into public.jlsc_cabinet_election_stages
  (slug, phase_order, title, positions, announcement, status)
values
  ('president-and-vice-president', 1, 'President & Senior Vice President Selection',
   '["National President","Senior National Vice President"]'::jsonb,
   'JLSC is beginning the Central Cabinet selection process. The first phase invites applications for National President and Senior National Vice President. Applicants should review the interim Central Cabinet terms before applying. This is a non-profit student-governance initiative. The JLSC Constitution is being developed and will be published through the JLSC governance hub when approved. Applications are accepted only while this phase is marked Open by JLSC Administration.',
   'announced'),
  ('general-secretary', 2, 'National General Secretary Selection', '["National General Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('joint-secretary', 3, 'National Joint Secretary Selection', '["National Joint Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('finance-secretary-treasurer', 4, 'National Finance Secretary / Treasurer Selection', '["National Finance Secretary / Treasurer"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('membership-registration-secretary', 5, 'National Membership & Registration Secretary Selection', '["National Membership & Registration Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('societies-training-secretary', 6, 'National Societies & Training Secretary Selection', '["National Societies & Training Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('student-support-rights-secretary', 7, 'National Student Support & Rights Secretary Selection', '["National Student Support & Rights Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('media-communications-secretary', 8, 'National Media & Communications Secretary Selection', '["National Media & Communications Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced'),
  ('it-audit-compliance-secretary', 9, 'National IT, Audit & Compliance Secretary Selection', '["National IT, Audit & Compliance Secretary"]'::jsonb,
   'This is a separate planned phase. JLSC Administration will announce and open it after the preceding phase is concluded.', 'announced')
on conflict (slug) do nothing;
