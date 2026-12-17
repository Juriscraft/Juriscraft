-- Identity Verification review (lawyer face-liveness selfies + student cards) and
-- Institution Approval (user-submitted college/university names -> institutions table)
-- admin workflows. Backs the "Identity Verifications" and "Institution Approvals"
-- admin panels added in scripts/app-main.js.

-- ---- profiles: columns written by signup / Complete your profile (Google OAuth) ----
alter table public.profiles add column if not exists fathers_name text;
alter table public.profiles add column if not exists cnic text;
alter table public.profiles add column if not exists whatsapp_number text;
alter table public.profiles add column if not exists default_event_category text;
alter table public.profiles add column if not exists institution_pending_name text;
alter table public.profiles add column if not exists student_id_number text;
alter table public.profiles add column if not exists student_card_url text;
alter table public.profiles add column if not exists profile_completed boolean not null default true;

-- ---- institutions: the approved directory searched at signup ----
create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  city text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists institutions_name_city_uidx on public.institutions (lower(name), coalesce(lower(city), ''));

alter table public.profiles add column if not exists institution_id uuid references public.institutions(id) on delete set null;

alter table public.institutions enable row level security;
drop policy if exists institutions_public_read on public.institutions;
create policy institutions_public_read on public.institutions for select to anon, authenticated using (true);
drop policy if exists institutions_admin_write on public.institutions;
create policy institutions_admin_write on public.institutions for all to authenticated using (private.is_admin()) with check (private.is_admin());

-- ---- identity_verifications: lawyer face-liveness capture, reviewed by admin ----
create table if not exists public.identity_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'lawyer',
  method text not null default 'face_liveness',
  liveness_passed boolean not null default false,
  blink_count integer not null default 0,
  selfie_url text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  notes text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists identity_verifications_user_idx on public.identity_verifications (user_id, created_at desc);
create index if not exists identity_verifications_status_idx on public.identity_verifications (status, created_at desc);

alter table public.identity_verifications enable row level security;
drop policy if exists identity_verifications_self_insert on public.identity_verifications;
create policy identity_verifications_self_insert on public.identity_verifications for insert to authenticated with check (user_id = auth.uid());
drop policy if exists identity_verifications_self_read on public.identity_verifications;
create policy identity_verifications_self_read on public.identity_verifications for select to authenticated using (user_id = auth.uid() or private.is_admin());
drop policy if exists identity_verifications_admin_write on public.identity_verifications;
create policy identity_verifications_admin_write on public.identity_verifications for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- ---- Admin RPCs ----

-- Sets profiles.verification_status directly (used by User & Access Management and
-- by the Identity Verifications panel's quick actions). Admin only.
create or replace function public.jc_admin_set_verification(p_user_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not private.is_admin() then raise exception 'Admin authorization required'; end if;
  if p_status not in ('pending', 'verified', 'rejected') then raise exception 'Invalid verification status'; end if;
  update public.profiles set verification_status = p_status::verification_status where id = p_user_id;
end;
$$;
revoke all on function public.jc_admin_set_verification(uuid, text) from public, anon;
grant execute on function public.jc_admin_set_verification(uuid, text) to authenticated;

-- Approves or rejects one identity_verifications row (the face-liveness selfie +
-- blink-count capture) and keeps profiles.verification_status in sync for that user.
create or replace function public.jc_admin_review_identity_verification(p_id uuid, p_approve boolean, p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin authorization required'; end if;
  update public.identity_verifications
    set status = case when p_approve then 'approved' else 'rejected' end,
        notes = coalesce(p_notes, notes),
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = p_id
    returning user_id into v_user_id;
  if v_user_id is null then raise exception 'Identity verification record not found'; end if;
  update public.profiles
    set verification_status = case when p_approve then 'verified'::verification_status else 'rejected'::verification_status end
    where id = v_user_id;
end;
$$;
revoke all on function public.jc_admin_review_identity_verification(uuid, boolean, text) from public, anon;
grant execute on function public.jc_admin_review_identity_verification(uuid, boolean, text) to authenticated;

-- Approves a user-submitted institution name: creates (or reuses) the institutions row
-- and links every profile pending that exact name to it. Admin only.
create or replace function public.jc_admin_approve_institution(p_profile_id uuid, p_short_name text default null, p_city text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_institution_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin authorization required'; end if;
  select institution_pending_name into v_name from public.profiles where id = p_profile_id;
  if v_name is null or length(trim(v_name)) = 0 then raise exception 'No pending institution name on this profile'; end if;

  select id into v_institution_id from public.institutions
    where lower(name) = lower(trim(v_name)) and coalesce(lower(city), '') = coalesce(lower(p_city), '')
    limit 1;
  if v_institution_id is null then
    insert into public.institutions (name, short_name, city, created_by)
      values (trim(v_name), p_short_name, p_city, auth.uid())
      returning id into v_institution_id;
  end if;

  update public.profiles
    set institution_id = v_institution_id, institution_pending_name = null
    where institution_pending_name is not null and lower(trim(institution_pending_name)) = lower(trim(v_name));

  return v_institution_id;
end;
$$;
revoke all on function public.jc_admin_approve_institution(uuid, text, text) from public, anon;
grant execute on function public.jc_admin_approve_institution(uuid, text, text) to authenticated;

-- Rejects a pending institution submission on one profile (clears the free-text name;
-- the user keeps no institution linked until they resubmit). Admin only.
create or replace function public.jc_admin_reject_institution_pending(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not private.is_admin() then raise exception 'Admin authorization required'; end if;
  update public.profiles set institution_pending_name = null where id = p_profile_id;
end;
$$;
revoke all on function public.jc_admin_reject_institution_pending(uuid) from public, anon;
grant execute on function public.jc_admin_reject_institution_pending(uuid) to authenticated;
