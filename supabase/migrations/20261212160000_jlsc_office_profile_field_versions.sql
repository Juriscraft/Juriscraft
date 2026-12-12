-- JLSC Central Cabinet public profiles: field-versioned consent and publication.
-- Additive only. No appointment, person, profile, or photo rows are seeded.
-- Public profile reads are served through the jlsc-office-profile Edge Function;
-- this table and its private photo bucket are never directly public.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'jlsc-office-profile-private',
  'jlsc-office-profile-private',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.jlsc_office_profile_field_versions (
  id uuid primary key default gen_random_uuid(),
  role_assignment_id uuid not null references public.jlsc_role_assignments(id) on delete restrict,
  field_key text not null check (field_key in ('display_name','institution','biography','public_commitments','photo')),
  field_value text not null,
  version_no integer not null check (version_no > 0),
  status text not null default 'draft'
    check (status in ('draft','awaiting_consent','consented','approved','published','declined','rejected','withdrawn','superseded')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  holder_responded_by uuid references auth.users(id) on delete restrict,
  holder_responded_at timestamptz,
  consented_by uuid references auth.users(id) on delete restrict,
  consented_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  published_by uuid references auth.users(id) on delete restrict,
  published_at timestamptz,
  unique (role_assignment_id, field_key, version_no),
  check (
    (field_key = 'photo' and field_value ~ '^office-profiles/[0-9a-f-]{36}\.(jpg|png|webp)$')
    or (field_key <> 'photo' and length(btrim(field_value)) between 1 and 2000)
  )
);

comment on table public.jlsc_office_profile_field_versions is
  'Private, versioned Central Cabinet profile fields. Values are public only after holder consent, an independent Admin review, and a separate explicit publish action.';
comment on column public.jlsc_office_profile_field_versions.field_value is
  'Private until status=published and served through the safe public profile Edge Function; photo values are private bucket object paths.';

create index if not exists jlsc_office_profile_assignment_idx
  on public.jlsc_office_profile_field_versions(role_assignment_id, field_key, version_no desc);
create index if not exists jlsc_office_profile_queue_idx
  on public.jlsc_office_profile_field_versions(status, created_at desc)
  where status in ('draft','awaiting_consent','consented','approved');
create unique index if not exists jlsc_office_profile_one_published_field_idx
  on public.jlsc_office_profile_field_versions(role_assignment_id, field_key)
  where status = 'published';

alter table public.jlsc_office_profile_field_versions enable row level security;
revoke all on table public.jlsc_office_profile_field_versions from public, anon, authenticated;
grant select on table public.jlsc_office_profile_field_versions to authenticated, service_role;

drop policy if exists jlsc_office_profile_admin_or_holder_read on public.jlsc_office_profile_field_versions;
create policy jlsc_office_profile_admin_or_holder_read
on public.jlsc_office_profile_field_versions
for select to authenticated
using (
  private.is_admin()
  or (
    status = 'awaiting_consent'
    and exists (
    select 1
    from public.jlsc_role_assignments a
    join public.jlsc_directory_units u on u.id = a.unit_id
    where a.id = jlsc_office_profile_field_versions.role_assignment_id
      and a.user_id = auth.uid()
      and a.status = 'active'
      and a.designation_code ~ '^JLSC-(0[1-9]|10)$'
      and u.slug = 'pakistan' and u.unit_level = 'national' and u.status = 'approved'
      and (a.starts_at is null or a.starts_at <= current_date)
      and (a.ends_at is null or a.ends_at >= current_date)
    )
  )
  or (
    status in ('consented','approved','published')
    and consented_by = auth.uid()
  )
);

-- Only platform Admins can upload/read/delete source photos. Active office-holders may
-- read their own proposed or released photo to review it before consenting.
drop policy if exists jlsc_profile_photo_admin_insert on storage.objects;
create policy jlsc_profile_photo_admin_insert
on storage.objects for insert to authenticated
with check (bucket_id = 'jlsc-office-profile-private' and private.is_admin());

drop policy if exists jlsc_profile_photo_admin_read on storage.objects;
create policy jlsc_profile_photo_admin_read
on storage.objects for select to authenticated
using (bucket_id = 'jlsc-office-profile-private' and private.is_admin());

drop policy if exists jlsc_profile_photo_admin_delete on storage.objects;
create policy jlsc_profile_photo_admin_delete
on storage.objects for delete to authenticated
using (bucket_id = 'jlsc-office-profile-private' and private.is_admin());

drop policy if exists jlsc_profile_photo_holder_review on storage.objects;
create policy jlsc_profile_photo_holder_review
on storage.objects for select to authenticated
using (
  bucket_id = 'jlsc-office-profile-private'
  and exists (
    select 1
    from public.jlsc_office_profile_field_versions f
    join public.jlsc_role_assignments a on a.id = f.role_assignment_id
    join public.jlsc_directory_units u on u.id = a.unit_id
    where f.field_key = 'photo'
      and f.field_value = name
      and (
        (f.status = 'awaiting_consent' and a.user_id = auth.uid() and a.status = 'active'
          and a.designation_code ~ '^JLSC-(0[1-9]|10)$'
          and u.slug = 'pakistan' and u.unit_level = 'national' and u.status = 'approved'
          and (a.starts_at is null or a.starts_at <= current_date)
          and (a.ends_at is null or a.ends_at >= current_date))
        or (f.status in ('consented','approved','published') and f.consented_by = auth.uid())
      )
  )
);

create or replace function public.jlsc_admin_create_office_profile_field(
  p_role_assignment_id uuid,
  p_field_key text,
  p_field_value text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, storage
as $$
declare
  v_assignment public.jlsc_role_assignments%rowtype;
  v_old record;
  v_version integer;
  v_id uuid;
  v_value text := btrim(coalesce(p_field_value, ''));
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  if p_field_key not in ('display_name','institution','biography','public_commitments','photo') then
    raise exception 'Select an approved public profile field';
  end if;
  if length(v_value) < 1 or length(v_value) > 2000 then raise exception 'Profile field value is empty or too long'; end if;

  select a.* into v_assignment
  from public.jlsc_role_assignments a
  join public.jlsc_directory_units u on u.id = a.unit_id
  where a.id = p_role_assignment_id
    and a.designation_code ~ '^JLSC-(0[1-9]|10)$'
    and u.slug = 'pakistan' and u.unit_level = 'national' and u.status = 'approved'
    and a.status = 'active'
    and (a.starts_at is null or a.starts_at <= current_date)
    and (a.ends_at is null or a.ends_at >= current_date)
  for update of a;
  if not found then raise exception 'Select a current, active Central Cabinet assignment'; end if;

  if p_field_key = 'photo' then
    if v_value !~ '^office-profiles/[0-9a-f-]{36}\.(jpg|png|webp)$' then
      raise exception 'Photo path is not valid';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'jlsc-office-profile-private' and o.name = v_value
    ) then raise exception 'Upload the photo to the private profile bucket first'; end if;
  elsif length(v_value) > case p_field_key when 'display_name' then 140 when 'institution' then 200 when 'biography' then 1200 else 1600 end then
    raise exception 'Profile field exceeds its maximum length';
  end if;

  select coalesce(max(version_no), 0) + 1 into v_version
  from public.jlsc_office_profile_field_versions
  where role_assignment_id = p_role_assignment_id and field_key = p_field_key;

  for v_old in
    select id, version_no from public.jlsc_office_profile_field_versions
    where role_assignment_id=p_role_assignment_id and field_key=p_field_key
      and status in ('draft','awaiting_consent','consented','approved')
    for update
  loop
    update public.jlsc_office_profile_field_versions set status='superseded' where id=v_old.id;
    insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
    values(auth.uid(),'office_profile_field_superseded','office_profile_field_version',v_old.id,v_assignment.unit_id,
      jsonb_build_object('field_key',p_field_key,'version_no',v_old.version_no,'status','superseded'));
  end loop;

  insert into public.jlsc_office_profile_field_versions
    (role_assignment_id, field_key, field_value, version_no, status, created_by)
  values
    (p_role_assignment_id, p_field_key, v_value, v_version, 'draft', auth.uid())
  returning id into v_id;

  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),'office_profile_field_drafted','office_profile_field_version',v_id,v_assignment.unit_id,
    jsonb_build_object('field_key',p_field_key,'version_no',v_version,'status','draft'));
  return v_id;
end;
$$;

create or replace function public.jlsc_admin_request_office_profile_consent(p_version_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare
  v_field public.jlsc_office_profile_field_versions%rowtype;
  v_assignment public.jlsc_role_assignments%rowtype;
  v_assignment_id uuid;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  select f.role_assignment_id into v_assignment_id
  from public.jlsc_office_profile_field_versions f where f.id=p_version_id;
  if not found then raise exception 'Profile field version not found'; end if;
  select a.* into v_assignment from public.jlsc_role_assignments a
  join public.jlsc_directory_units u on u.id=a.unit_id
  where a.id=v_assignment_id and a.status='active'
    and a.designation_code ~ '^JLSC-(0[1-9]|10)$' and u.slug='pakistan' and u.unit_level='national' and u.status='approved'
    and (a.starts_at is null or a.starts_at<=current_date) and (a.ends_at is null or a.ends_at>=current_date)
  for update of a;
  if not found then raise exception 'The Central Cabinet assignment is no longer active'; end if;
  select f.* into v_field from public.jlsc_office_profile_field_versions f where f.id=p_version_id for update;
  if not found or v_field.status <> 'draft' then raise exception 'Only a saved profile draft can be sent for consent'; end if;
  update public.jlsc_office_profile_field_versions set status='awaiting_consent' where id=p_version_id;
  insert into public.notifications(owner_id,type,title,body,severity,dedupe_key)
  values(v_assignment.user_id,'jlsc_portal','JLSC profile field consent requested',
    'Review the proposed public profile field in your JLSC portal. It will remain private unless you consent and a different Admin reviews and publishes it.',
    'info','jlsc-profile-consent:'||p_version_id::text);
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),'office_profile_consent_requested','office_profile_field_version',p_version_id,v_assignment.unit_id,
    jsonb_build_object('field_key',v_field.field_key,'status','awaiting_consent'));
end;
$$;

create or replace function public.jlsc_office_holder_decide_profile_field(p_version_id uuid,p_consent boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare
  v_field public.jlsc_office_profile_field_versions%rowtype;
  v_assignment public.jlsc_role_assignments%rowtype;
  v_assignment_id uuid;
  v_next_status text;
begin
  select f.role_assignment_id into v_assignment_id
  from public.jlsc_office_profile_field_versions f where f.id=p_version_id;
  if not found then raise exception 'Profile field version not found'; end if;
  select a.* into v_assignment from public.jlsc_role_assignments a where a.id=v_assignment_id for update;
  if not found then raise exception 'The Central Cabinet assignment is no longer active'; end if;
  select f.* into v_field from public.jlsc_office_profile_field_versions f where f.id=p_version_id for update;
  if not found or v_field.status <> 'awaiting_consent' then raise exception 'This profile field is not awaiting consent'; end if;
  if v_assignment.user_id <> auth.uid() or v_assignment.status <> 'active' then
    raise exception 'Only the active office-holder can decide this profile field';
  end if;
  if v_assignment.starts_at is not null and v_assignment.starts_at > current_date then raise exception 'This appointment is not yet active'; end if;
  if v_assignment.ends_at is not null and v_assignment.ends_at < current_date then raise exception 'This appointment has ended'; end if;
  v_next_status := case when p_consent then 'consented' else 'declined' end;
  update public.jlsc_office_profile_field_versions
  set status=v_next_status,
      holder_responded_by=auth.uid(), holder_responded_at=now(),
      consented_by=case when p_consent then auth.uid() else null end,
      consented_at=case when p_consent then now() else null end
  where id=p_version_id;
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),case when p_consent then 'office_profile_field_consented' else 'office_profile_field_declined' end,
    'office_profile_field_version',p_version_id,v_assignment.unit_id,
    jsonb_build_object('field_key',v_field.field_key,'status',v_next_status));
end;
$$;

create or replace function public.jlsc_admin_review_office_profile_field(p_version_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare
  v_field public.jlsc_office_profile_field_versions%rowtype;
  v_assignment public.jlsc_role_assignments%rowtype;
  v_assignment_id uuid;
  v_next_status text;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  select f.role_assignment_id into v_assignment_id
  from public.jlsc_office_profile_field_versions f where f.id=p_version_id;
  if not found then raise exception 'Profile field version not found'; end if;
  select a.* into v_assignment from public.jlsc_role_assignments a
  join public.jlsc_directory_units u on u.id=a.unit_id
  where a.id=v_assignment_id and a.status='active'
    and a.designation_code ~ '^JLSC-(0[1-9]|10)$' and u.slug='pakistan' and u.unit_level='national' and u.status='approved'
    and (a.starts_at is null or a.starts_at<=current_date) and (a.ends_at is null or a.ends_at>=current_date)
  for update of a;
  if not found then raise exception 'The Central Cabinet assignment is no longer active'; end if;
  select f.* into v_field from public.jlsc_office_profile_field_versions f where f.id=p_version_id for update;
  if not found or v_field.status <> 'consented' then raise exception 'Only a holder-consented field can be reviewed'; end if;
  if v_field.created_by = auth.uid() then raise exception 'A different Admin must review the profile field'; end if;
  v_next_status := case when p_approve then 'approved' else 'rejected' end;
  update public.jlsc_office_profile_field_versions
  set status=v_next_status, reviewed_by=auth.uid(), reviewed_at=now()
  where id=p_version_id;
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),case when p_approve then 'office_profile_field_approved' else 'office_profile_field_rejected' end,
    'office_profile_field_version',p_version_id,v_assignment.unit_id,
    jsonb_build_object('field_key',v_field.field_key,'status',v_next_status,'created_by_admin',v_field.created_by));
end;
$$;

create or replace function public.jlsc_admin_publish_office_profile_field(p_version_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare
  v_field public.jlsc_office_profile_field_versions%rowtype;
  v_assignment public.jlsc_role_assignments%rowtype;
  v_assignment_id uuid;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  select f.role_assignment_id into v_assignment_id
  from public.jlsc_office_profile_field_versions f where f.id=p_version_id;
  if not found then raise exception 'Profile field version not found'; end if;
  select a.* into v_assignment from public.jlsc_role_assignments a
  join public.jlsc_directory_units u on u.id=a.unit_id
  where a.id=v_assignment_id and a.status='active'
    and a.designation_code ~ '^JLSC-(0[1-9]|10)$' and u.slug='pakistan' and u.unit_level='national' and u.status='approved'
    and (a.starts_at is null or a.starts_at<=current_date) and (a.ends_at is null or a.ends_at>=current_date)
  for update of a;
  if not found then raise exception 'The Central Cabinet assignment is no longer active'; end if;
  select f.* into v_field from public.jlsc_office_profile_field_versions f where f.id=p_version_id for update;
  if not found or v_field.status <> 'approved' or v_field.consented_by is null or v_field.reviewed_by is null then
    raise exception 'Only an approved, holder-consented field can be published';
  end if;
  if v_field.created_by = auth.uid() then raise exception 'The drafting Admin cannot publish this profile field'; end if;

  update public.jlsc_office_profile_field_versions
  set status='superseded'
  where role_assignment_id=v_field.role_assignment_id and field_key=v_field.field_key
    and status='published' and id<>p_version_id;
  update public.jlsc_office_profile_field_versions
  set status='published', published_by=auth.uid(), published_at=now()
  where id=p_version_id and status='approved';
  if not found then raise exception 'Profile field changed while being published'; end if;
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),'office_profile_field_published','office_profile_field_version',p_version_id,v_assignment.unit_id,
    jsonb_build_object('field_key',v_field.field_key,'version_no',v_field.version_no,'status','published'));
end;
$$;

create or replace function public.jlsc_office_holder_withdraw_profile_field(p_version_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare
  v_field public.jlsc_office_profile_field_versions%rowtype;
  v_assignment public.jlsc_role_assignments%rowtype;
  v_assignment_id uuid;
begin
  select f.role_assignment_id into v_assignment_id
  from public.jlsc_office_profile_field_versions f where f.id=p_version_id;
  if not found then raise exception 'Profile field version not found'; end if;
  select a.* into v_assignment from public.jlsc_role_assignments a where a.id=v_assignment_id for update;
  if not found then raise exception 'The associated Central Cabinet assignment was not found'; end if;
  select f.* into v_field from public.jlsc_office_profile_field_versions f where f.id=p_version_id for update;
  if not found or v_field.status not in ('awaiting_consent','consented','approved','published') then
    raise exception 'This profile field cannot be withdrawn in its current state';
  end if;
  if v_field.status = 'awaiting_consent' then
    if v_assignment.user_id <> auth.uid() or v_assignment.status <> 'active' then
      raise exception 'Only the current office-holder can withdraw this consent request';
    end if;
    if v_assignment.starts_at is not null and v_assignment.starts_at > current_date then raise exception 'This appointment is not yet active'; end if;
    if v_assignment.ends_at is not null and v_assignment.ends_at < current_date then raise exception 'This appointment has ended'; end if;
  elsif v_field.consented_by is distinct from auth.uid() then
    raise exception 'Only the person who consented to this field can withdraw consent';
  end if;
  update public.jlsc_office_profile_field_versions
  set status='withdrawn', holder_responded_by=auth.uid(), holder_responded_at=now()
  where id=p_version_id;
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),'office_profile_consent_withdrawn','office_profile_field_version',p_version_id,v_assignment.unit_id,
    jsonb_build_object('field_key',v_field.field_key,'status','withdrawn'));
end;
$$;

revoke all on function public.jlsc_admin_create_office_profile_field(uuid,text,text) from public, anon;
revoke all on function public.jlsc_admin_request_office_profile_consent(uuid) from public, anon;
revoke all on function public.jlsc_office_holder_decide_profile_field(uuid,boolean) from public, anon;
revoke all on function public.jlsc_admin_review_office_profile_field(uuid,boolean) from public, anon;
revoke all on function public.jlsc_admin_publish_office_profile_field(uuid) from public, anon;
revoke all on function public.jlsc_office_holder_withdraw_profile_field(uuid) from public, anon;
grant execute on function public.jlsc_admin_create_office_profile_field(uuid,text,text) to authenticated;
grant execute on function public.jlsc_admin_request_office_profile_consent(uuid) to authenticated;
grant execute on function public.jlsc_office_holder_decide_profile_field(uuid,boolean) to authenticated;
grant execute on function public.jlsc_admin_review_office_profile_field(uuid,boolean) to authenticated;
grant execute on function public.jlsc_admin_publish_office_profile_field(uuid) to authenticated;
grant execute on function public.jlsc_office_holder_withdraw_profile_field(uuid) to authenticated;
