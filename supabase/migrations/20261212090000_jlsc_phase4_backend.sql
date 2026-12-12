-- JLSC Phase 4: additive backend foundation.
-- Existing JurisCraft tables, roles, authentication and records are not altered.

create table if not exists public.jlsc_directory_units (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.jlsc_directory_units(id) on delete restrict,
  unit_level text not null check (unit_level in ('national','province','division','district','tehsil','sub_tehsil','institution','society')),
  slug text not null unique,
  name text not null,
  short_name text,
  status text not null default 'draft' check (status in ('draft','submitted','approved','suspended','archived')),
  is_public boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(parent_id, name, unit_level)
);

create table if not exists public.jlsc_membership_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id) on delete cascade,
  target_unit_id uuid not null references public.jlsc_directory_units(id) on delete restrict,
  full_name text not null check (length(trim(full_name)) > 1),
  email text not null,
  law_programme text,
  province text,
  institution_name text,
  membership_category text not null default 'registered_student',
  status text not null default 'draft' check (status in ('draft','submitted','identity_review','unit_review','approved','rejected','changes_requested','withdrawn')),
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.jlsc_unit_applications (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id) on delete cascade,
  parent_unit_id uuid references public.jlsc_directory_units(id) on delete restrict,
  proposed_name text not null check (length(trim(proposed_name)) > 1),
  proposed_level text not null check (proposed_level in ('province','division','district','tehsil','sub_tehsil','institution','society')),
  province text,
  description text,
  status text not null default 'draft' check (status in ('draft','submitted','identity_review','unit_review','approved','rejected','changes_requested','withdrawn')),
  submitted_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.jlsc_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  unit_id uuid not null references public.jlsc_directory_units(id) on delete restrict,
  designation_code text not null,
  designation_title text not null,
  status text not null default 'pending' check (status in ('pending','active','suspended','expired','revoked')),
  starts_at date,
  ends_at date,
  appointed_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (designation_code ~ '^(JLSC-(0[1-9]|10)|SCOPED-[A-Z_]+)$')
);

create table if not exists public.jlsc_approval_actions (
  id uuid primary key default gen_random_uuid(),
  application_type text not null check (application_type in ('membership','unit')),
  application_id uuid not null,
  target_unit_id uuid not null references public.jlsc_directory_units(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.jlsc_audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  unit_id uuid references public.jlsc_directory_units(id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists jlsc_directory_units_parent_idx on public.jlsc_directory_units(parent_id);
create index if not exists jlsc_directory_units_level_status_idx on public.jlsc_directory_units(unit_level, status);
create index if not exists jlsc_membership_applications_applicant_idx on public.jlsc_membership_applications(applicant_id, created_at desc);
create index if not exists jlsc_membership_applications_review_idx on public.jlsc_membership_applications(target_unit_id, status, created_at);
create index if not exists jlsc_unit_applications_applicant_idx on public.jlsc_unit_applications(applicant_id, created_at desc);
create index if not exists jlsc_unit_applications_review_idx on public.jlsc_unit_applications(parent_unit_id, status, created_at);
create index if not exists jlsc_role_assignments_user_unit_idx on public.jlsc_role_assignments(user_id, unit_id, status);
create unique index if not exists jlsc_active_assignment_unique on public.jlsc_role_assignments(user_id, unit_id, designation_code) where status = 'active';
create index if not exists jlsc_approval_actions_application_idx on public.jlsc_approval_actions(application_type, application_id, created_at);
create index if not exists jlsc_audit_events_unit_idx on public.jlsc_audit_events(unit_id, created_at desc);

create or replace function public.jlsc_touch_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists jlsc_directory_units_touch_updated_at on public.jlsc_directory_units;
create trigger jlsc_directory_units_touch_updated_at before update on public.jlsc_directory_units for each row execute function public.jlsc_touch_updated_at();
drop trigger if exists jlsc_membership_applications_touch_updated_at on public.jlsc_membership_applications;
create trigger jlsc_membership_applications_touch_updated_at before update on public.jlsc_membership_applications for each row execute function public.jlsc_touch_updated_at();
drop trigger if exists jlsc_unit_applications_touch_updated_at on public.jlsc_unit_applications;
create trigger jlsc_unit_applications_touch_updated_at before update on public.jlsc_unit_applications for each row execute function public.jlsc_touch_updated_at();
drop trigger if exists jlsc_role_assignments_touch_updated_at on public.jlsc_role_assignments;
create trigger jlsc_role_assignments_touch_updated_at before update on public.jlsc_role_assignments for each row execute function public.jlsc_touch_updated_at();

create or replace function public.jlsc_can_review(p_user_id uuid, p_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with recursive ancestors as (
    select id, parent_id from public.jlsc_directory_units where id = p_unit_id
    union all
    select parent.id, parent.parent_id
    from public.jlsc_directory_units parent
    join ancestors child on child.parent_id = parent.id
  )
  select exists (
    select 1
    from public.jlsc_role_assignments role_assignment
    join ancestors scope on scope.id = role_assignment.unit_id
    where role_assignment.user_id = p_user_id
      and role_assignment.status = 'active'
      and (
        role_assignment.designation_code in ('JLSC-01','JLSC-02','JLSC-03','JLSC-04','JLSC-05','JLSC-06','JLSC-07','JLSC-08','JLSC-09','JLSC-10')
        or role_assignment.designation_code like 'SCOPED-%'
      )
  );
$$;

grant execute on function public.jlsc_can_review(uuid, uuid) to authenticated;

alter table public.jlsc_directory_units enable row level security;
alter table public.jlsc_membership_applications enable row level security;
alter table public.jlsc_unit_applications enable row level security;
alter table public.jlsc_role_assignments enable row level security;
alter table public.jlsc_approval_actions enable row level security;
alter table public.jlsc_audit_events enable row level security;

drop policy if exists jlsc_directory_public_read on public.jlsc_directory_units;
create policy jlsc_directory_public_read on public.jlsc_directory_units for select to anon, authenticated using (status = 'approved' and is_public = true);
drop policy if exists jlsc_directory_reviewer_read on public.jlsc_directory_units;
create policy jlsc_directory_reviewer_read on public.jlsc_directory_units for select to authenticated using (created_by = auth.uid() or public.jlsc_can_review(auth.uid(), id));

drop policy if exists jlsc_membership_self_insert on public.jlsc_membership_applications;
create policy jlsc_membership_self_insert on public.jlsc_membership_applications for insert to authenticated with check (applicant_id = auth.uid());
drop policy if exists jlsc_membership_self_read on public.jlsc_membership_applications;
create policy jlsc_membership_self_read on public.jlsc_membership_applications for select to authenticated using (applicant_id = auth.uid() or public.jlsc_can_review(auth.uid(), target_unit_id));

drop policy if exists jlsc_unit_self_insert on public.jlsc_unit_applications;
create policy jlsc_unit_self_insert on public.jlsc_unit_applications for insert to authenticated with check (applicant_id = auth.uid());
drop policy if exists jlsc_unit_self_read on public.jlsc_unit_applications;
create policy jlsc_unit_self_read on public.jlsc_unit_applications for select to authenticated using (applicant_id = auth.uid() or (parent_unit_id is not null and public.jlsc_can_review(auth.uid(), parent_unit_id)));

drop policy if exists jlsc_roles_self_or_scope_read on public.jlsc_role_assignments;
create policy jlsc_roles_self_or_scope_read on public.jlsc_role_assignments for select to authenticated using (user_id = auth.uid() or public.jlsc_can_review(auth.uid(), unit_id));
drop policy if exists jlsc_approval_reviewer_read on public.jlsc_approval_actions;
create policy jlsc_approval_reviewer_read on public.jlsc_approval_actions for select to authenticated using (public.jlsc_can_review(auth.uid(), target_unit_id));
drop policy if exists jlsc_audit_reviewer_read on public.jlsc_audit_events;
create policy jlsc_audit_reviewer_read on public.jlsc_audit_events for select to authenticated using (actor_id = auth.uid() or (unit_id is not null and public.jlsc_can_review(auth.uid(), unit_id)));

-- Public roots only. District and tehsil records are added through approved unit applications.
insert into public.jlsc_directory_units (unit_level, slug, name, short_name, status, is_public)
values ('national','pakistan','Pakistan','Pakistan','approved',true)
on conflict (slug) do nothing;
insert into public.jlsc_directory_units (parent_id, unit_level, slug, name, short_name, status, is_public)
select root.id, seed.unit_level, seed.slug, seed.name, seed.short_name, 'approved', true
from public.jlsc_directory_units root
cross join (values
  ('province','punjab','Punjab','Punjab'),
  ('province','sindh','Sindh','Sindh'),
  ('province','khyber-pakhtunkhwa','Khyber Pakhtunkhwa','KPK'),
  ('province','balochistan','Balochistan','Balochistan'),
  ('province','islamabad-capital-territory','Islamabad Capital Territory','ICT'),
  ('province','azad-jammu-kashmir','Azad Jammu & Kashmir','AJK'),
  ('province','gilgit-baltistan','Gilgit-Baltistan','GB')
) as seed(unit_level, slug, name, short_name)
where root.slug = 'pakistan'
on conflict (slug) do nothing;
