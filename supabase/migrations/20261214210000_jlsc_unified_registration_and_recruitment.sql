-- Unified JLSC leadership and membership registration workflow.
-- Sensitive applicant fields remain private; only active recruitment banner metadata is public.

create table if not exists public.jlsc_registration_submissions (
  id uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references auth.users(id) on delete cascade,
  tier_level text not null check (tier_level in ('nationwide','provincial','divisional','district','tehsil','institutional')),
  applied_position text not null check (length(trim(applied_position)) between 2 and 120),
  applicant_category text not null check (applicant_category in ('law_student','advocate')),
  full_name text not null check (length(trim(full_name)) between 2 and 160),
  fathers_name text not null check (length(trim(fathers_name)) between 2 and 160),
  cnic text not null check (length(trim(cnic)) between 5 and 40),
  residential_address text not null check (length(trim(residential_address)) between 5 and 800),
  email text not null,
  phone_whatsapp text not null check (length(trim(phone_whatsapp)) between 7 and 40),
  university_or_bar text not null check (length(trim(university_or_bar)) between 2 and 240),
  semester_or_practice text not null check (length(trim(semester_or_practice)) between 1 and 120),
  leadership_experience text not null default '',
  statement_of_purpose text not null check (length(trim(statement_of_purpose)) between 20 and 4000),
  source_attribution text not null check (source_attribution in ('whatsapp','facebook','instagram','linkedin','university_bar','friend_referral','other')),
  source_other text,
  status text not null default 'submitted' check (status in ('submitted','under_review','shortlisted','selected','rejected','changes_requested')),
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.jlsc_registration_banner_settings (
  id boolean primary key default true check (id = true),
  title text not null default 'JLSC Recruitment is open',
  subtitle text not null default 'Apply for President and office-bearer selections.',
  storage_path text,
  image_url text,
  alt_text text not null default 'JLSC recruitment and office-bearer selection poster',
  is_active boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.jlsc_registration_banner_settings (id) values (true)
on conflict (id) do nothing;

create index if not exists jlsc_registration_submissions_review_idx
  on public.jlsc_registration_submissions (status, tier_level, applied_position, created_at desc);
create index if not exists jlsc_registration_submissions_applicant_idx
  on public.jlsc_registration_submissions (applicant_id, created_at desc);

create or replace function public.jlsc_registration_touch_updated_at()
returns trigger language plpgsql security invoker set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists jlsc_registration_submissions_touch on public.jlsc_registration_submissions;
create trigger jlsc_registration_submissions_touch before update on public.jlsc_registration_submissions
for each row execute function public.jlsc_registration_touch_updated_at();

drop trigger if exists jlsc_registration_banner_touch on public.jlsc_registration_banner_settings;
create trigger jlsc_registration_banner_touch before update on public.jlsc_registration_banner_settings
for each row execute function public.jlsc_registration_touch_updated_at();

alter table public.jlsc_registration_submissions enable row level security;
alter table public.jlsc_registration_banner_settings enable row level security;

drop policy if exists jlsc_registration_self_insert on public.jlsc_registration_submissions;
create policy jlsc_registration_self_insert on public.jlsc_registration_submissions
for insert to authenticated with check (applicant_id = auth.uid());
drop policy if exists jlsc_registration_self_read on public.jlsc_registration_submissions;
create policy jlsc_registration_self_read on public.jlsc_registration_submissions
for select to authenticated using (applicant_id = auth.uid() or public.jlsc_is_admin_or_coordinator());
drop policy if exists jlsc_registration_admin_update on public.jlsc_registration_submissions;
create policy jlsc_registration_admin_update on public.jlsc_registration_submissions
for update to authenticated using (public.jlsc_is_admin_or_coordinator()) with check (public.jlsc_is_admin_or_coordinator());
drop policy if exists jlsc_registration_admin_read on public.jlsc_registration_submissions;
create policy jlsc_registration_admin_read on public.jlsc_registration_submissions
for select to authenticated using (public.jlsc_is_admin_or_coordinator());

drop policy if exists jlsc_registration_banner_public_read on public.jlsc_registration_banner_settings;
create policy jlsc_registration_banner_public_read on public.jlsc_registration_banner_settings
for select to anon, authenticated using (is_active = true);
drop policy if exists jlsc_registration_banner_admin_write on public.jlsc_registration_banner_settings;
create policy jlsc_registration_banner_admin_write on public.jlsc_registration_banner_settings
for all to authenticated using (public.jlsc_is_admin_or_coordinator()) with check (public.jlsc_is_admin_or_coordinator());

grant insert, select on public.jlsc_registration_submissions to authenticated;
grant update on public.jlsc_registration_submissions to authenticated;
grant select on public.jlsc_registration_banner_settings to anon, authenticated;
grant insert, update, delete on public.jlsc_registration_banner_settings to authenticated;
