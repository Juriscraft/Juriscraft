-- JLSC Step 2: persist public URLs for issued governance uploads and scope national offices.
-- Additive change. Existing files and JLSC platform-role boundaries are preserved.

alter table public.jlsc_controlled_documents
  add column if not exists public_url text;

alter table public.jlsc_controlled_documents
  drop constraint if exists jlsc_controlled_documents_public_url_check;

alter table public.jlsc_controlled_documents
  add constraint jlsc_controlled_documents_public_url_check
  check (
    public_url is null
    or public_url ~ '^https://uvldpkeomlzzhivfvkef\.supabase\.co/storage/v1/object/public/site-assets/jlsc/governance/[A-Za-z0-9._-]+$'
  );

comment on column public.jlsc_controlled_documents.public_url is
  'Storage-derived public URL saved when an approved public governance document is uploaded. Only the exact project site-assets JLSC governance path is accepted.';

-- Keep the existing row-level policy; this adds only the public URL column to the
-- already narrow anonymous projection. RLS still requires issued + explicitly public.
grant select (public_url) on public.jlsc_controlled_documents to anon, authenticated;

create or replace function public.jlsc_admin_create_assignment(
  p_user_id uuid, p_unit_id uuid, p_designation_code text, p_designation_title text,
  p_starts_at date default null, p_ends_at date default null
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_id uuid;
  v_code text := upper(trim(coalesce(p_designation_code, '')));
  v_title text;
begin
  if not private.is_admin() then
    raise exception 'Platform Admin authorization required';
  end if;

  if p_user_id is null or p_unit_id is null then
    raise exception 'Select an account and approved JLSC unit';
  end if;

  if p_starts_at is not null and p_ends_at is not null and p_ends_at < p_starts_at then
    raise exception 'End date must be on or after start date';
  end if;

  if v_code ~ '^JLSC-(0[1-9]|10)$' then
    if not exists (
      select 1
      from public.jlsc_directory_units
      where id = p_unit_id
        and slug = 'pakistan'
        and unit_level = 'national'
        and status = 'approved'
    ) then
      raise exception 'Central Cabinet offices must be assigned to the approved National Council';
    end if;

    v_title := case v_code
      when 'JLSC-01' then 'National President'
      when 'JLSC-02' then 'Senior National Vice President'
      when 'JLSC-03' then 'National General Secretary'
      when 'JLSC-04' then 'National Joint Secretary'
      when 'JLSC-05' then 'National Finance Secretary'
      when 'JLSC-06' then 'Membership & Registration Secretary'
      when 'JLSC-07' then 'Societies & Training Secretary'
      when 'JLSC-08' then 'Student Support & Rights Secretary'
      when 'JLSC-09' then 'Media & Communications Secretary'
      when 'JLSC-10' then 'IT, Audit & Compliance Secretary'
    end;
  elsif v_code in ('SCOPED-PRESIDENT', 'SCOPED-SECRETARY', 'SCOPED-MEMBER') then
    if not exists (
      select 1
      from public.jlsc_directory_units
      where id = p_unit_id
        and status = 'approved'
        and unit_level <> 'national'
    ) then
      raise exception 'Scoped appointments require an approved regional, institution, or society unit';
    end if;
    v_title := trim(coalesce(p_designation_title, ''));
    if length(v_title) < 3 then
      raise exception 'Enter a designation title for this scoped appointment';
    end if;
  else
    raise exception 'Select an approved JLSC designation';
  end if;

  insert into public.jlsc_role_assignments
    (user_id, unit_id, designation_code, designation_title, status, starts_at, ends_at, appointed_by)
  values
    (p_user_id, p_unit_id, v_code, v_title, 'pending', p_starts_at, p_ends_at, auth.uid())
  returning id into v_id;

  insert into public.notifications(owner_id, type, title, body, severity, dedupe_key)
  values (
    p_user_id,
    'jlsc_portal',
    'JLSC portal appointment submitted',
    'Your JLSC designation is pending a separate Admin approval. Portal access activates only after approval.',
    'info',
    'jlsc-assignment-pending:' || v_id::text
  );

  insert into public.jlsc_audit_events(actor_id, event_type, entity_type, entity_id, unit_id, payload)
  values (
    auth.uid(),
    'assignment_created',
    'role_assignment',
    v_id,
    p_unit_id,
    jsonb_build_object('status', 'pending', 'designation_code', v_code, 'designation', v_title)
  );

  return v_id;
end;
$$;

comment on function public.jlsc_admin_create_assignment(uuid, uuid, text, text, date, date) is
  'Creates a pending JLSC assignment for an active JurisCraft Admin. National Cabinet designations are restricted to the approved Pakistan/National unit; portal access still requires a separate Admin approval.';
