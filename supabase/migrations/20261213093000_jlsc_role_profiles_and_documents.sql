-- JLSC role profiles and controlled officer-document lifecycle.
-- Additive only: existing JLSC assignments, governance files and private portal files remain intact.

create table if not exists public.jlsc_role_profiles (
  id uuid primary key default gen_random_uuid(),
  role_assignment_id uuid not null unique references public.jlsc_role_assignments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  profile_picture_url text,
  about text not null default '',
  responsibilities text[] not null default '{}',
  duties text[] not null default '{}',
  accountability text not null default '',
  safeguard_notice text not null default 'This profile shows only JLSC-approved public information. Private account, identity, complaint, finance and review records remain protected.',
  is_public boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jlsc_role_profiles_user_idx on public.jlsc_role_profiles(user_id);
create index if not exists jlsc_role_profiles_public_idx on public.jlsc_role_profiles(role_assignment_id, is_public);

create table if not exists public.jlsc_documents (
  id uuid primary key default gen_random_uuid(),
  role_assignment_id uuid not null references public.jlsc_role_assignments(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  doc_type text not null check (doc_type in ('appointment','rejection','leave_application','general_notice')),
  title text not null check (length(trim(title)) between 3 and 180),
  description text not null default '',
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  status text not null default 'draft' check (status in ('draft','pending_review','issued')),
  reference_number text not null unique default ('JLSC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  created_by uuid not null references auth.users(id) on delete restrict,
  reviewed_by uuid references auth.users(id) on delete set null,
  issued_by uuid references auth.users(id) on delete set null,
  review_note text,
  is_public boolean not null default false,
  issued_at timestamptz,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jlsc_documents_recipient_idx on public.jlsc_documents(recipient_id, status, created_at desc);
create index if not exists jlsc_documents_assignment_idx on public.jlsc_documents(role_assignment_id, status, created_at desc);
create index if not exists jlsc_documents_public_idx on public.jlsc_documents(role_assignment_id, is_public, status);

create or replace function public.jlsc_profile_touch_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists jlsc_role_profiles_touch_updated_at on public.jlsc_role_profiles;
create trigger jlsc_role_profiles_touch_updated_at before update on public.jlsc_role_profiles
for each row execute function public.jlsc_profile_touch_updated_at();
drop trigger if exists jlsc_documents_touch_updated_at on public.jlsc_documents;
create trigger jlsc_documents_touch_updated_at before update on public.jlsc_documents
for each row execute function public.jlsc_profile_touch_updated_at();

alter table public.jlsc_role_profiles enable row level security;
alter table public.jlsc_documents enable row level security;

-- Public pages expose only an explicitly public profile attached to an active assignment.
drop policy if exists jlsc_role_profiles_public_read on public.jlsc_role_profiles;
create policy jlsc_role_profiles_public_read on public.jlsc_role_profiles
for select to anon, authenticated using (
  is_public = true and exists (
    select 1 from public.jlsc_role_assignments a
    where a.id = role_assignment_id and a.status = 'active'
  )
);
drop policy if exists jlsc_role_profiles_owner_read on public.jlsc_role_profiles;
create policy jlsc_role_profiles_owner_read on public.jlsc_role_profiles
for select to authenticated using (user_id = auth.uid() or private.is_admin());
drop policy if exists jlsc_role_profiles_admin_write on public.jlsc_role_profiles;
create policy jlsc_role_profiles_admin_write on public.jlsc_role_profiles
for all to authenticated using (private.is_admin()) with check (private.is_admin());

drop policy if exists jlsc_documents_public_read on public.jlsc_documents;
create policy jlsc_documents_public_read on public.jlsc_documents
for select to anon, authenticated using (
  status = 'issued' and is_public = true and exists (
    select 1 from public.jlsc_role_profiles p
    join public.jlsc_role_assignments a on a.id = p.role_assignment_id
    where p.role_assignment_id = jlsc_documents.role_assignment_id
      and p.is_public = true and a.status = 'active'
  )
);
drop policy if exists jlsc_documents_owner_read on public.jlsc_documents;
create policy jlsc_documents_owner_read on public.jlsc_documents
for select to authenticated using (recipient_id = auth.uid() or created_by = auth.uid() or private.is_admin());

-- President can create/edit their own draft and submit it for review; only Admin can issue.
drop policy if exists jlsc_documents_president_insert on public.jlsc_documents;
create policy jlsc_documents_president_insert on public.jlsc_documents
for insert to authenticated with check (
  created_by = auth.uid() and recipient_id = auth.uid()
  and exists (
    select 1 from public.jlsc_role_assignments a
    where a.id = role_assignment_id and a.user_id = auth.uid() and a.status = 'active'
      and a.designation_code in ('JLSC-01','SCOPED-PRESIDENT')
  )
  and status in ('draft','pending_review') and is_public = false
);
drop policy if exists jlsc_documents_president_update on public.jlsc_documents;
create policy jlsc_documents_president_update on public.jlsc_documents
for update to authenticated using (created_by = auth.uid() and status <> 'issued')
with check (created_by = auth.uid() and status in ('draft','pending_review') and is_public = false);
drop policy if exists jlsc_documents_admin_all on public.jlsc_documents;
create policy jlsc_documents_admin_all on public.jlsc_documents
for all to authenticated using (private.is_admin()) with check (private.is_admin());

grant select on public.jlsc_role_profiles, public.jlsc_documents to anon, authenticated;
grant insert, update, delete on public.jlsc_role_profiles, public.jlsc_documents to authenticated;

create or replace function public.jlsc_president_submit_document(p_document_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare v_doc public.jlsc_documents%rowtype;
begin
  select * into v_doc from public.jlsc_documents where id = p_document_id and created_by = auth.uid() for update;
  if not found then raise exception 'JLSC document not found'; end if;
  if v_doc.status <> 'draft' then raise exception 'Only draft documents can be submitted'; end if;
  if not exists (select 1 from public.jlsc_role_assignments where id=v_doc.role_assignment_id and user_id=auth.uid() and status='active' and designation_code in ('JLSC-01','SCOPED-PRESIDENT')) then raise exception 'Only an active JLSC President can submit this document'; end if;
  update public.jlsc_documents set status='pending_review', is_public=false where id=p_document_id;
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  select auth.uid(),'document_submitted','jlsc_document',v_doc.id,a.unit_id,jsonb_build_object('status','pending_review','reference_number',v_doc.reference_number)
  from public.jlsc_role_assignments a where a.id=v_doc.role_assignment_id;
end;
$$;

create or replace function public.jlsc_admin_review_document(p_document_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare v_doc public.jlsc_documents%rowtype;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  select * into v_doc from public.jlsc_documents where id=p_document_id for update;
  if not found or v_doc.status <> 'pending_review' then raise exception 'Only pending JLSC documents can be reviewed'; end if;
  update public.jlsc_documents set status=case when p_approve then 'issued' else 'draft' end,
    is_public=p_approve, reviewed_by=auth.uid(), issued_by=case when p_approve then auth.uid() else null end,
    reviewed_at=now(), issued_at=case when p_approve then now() else null end, review_note=nullif(trim(coalesce(p_note,'')), '')
  where id=p_document_id;
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  select auth.uid(),case when p_approve then 'document_issued' else 'document_changes_requested' end,'jlsc_document',v_doc.id,a.unit_id,
    jsonb_build_object('from','pending_review','to',case when p_approve then 'issued' else 'draft' end,'reference_number',v_doc.reference_number)
  from public.jlsc_role_assignments a where a.id=v_doc.role_assignment_id;
end;
$$;

revoke all on function public.jlsc_president_submit_document(uuid) from public, anon;
grant execute on function public.jlsc_president_submit_document(uuid) to authenticated;
revoke all on function public.jlsc_admin_review_document(uuid,boolean,text) from public, anon;
grant execute on function public.jlsc_admin_review_document(uuid,boolean,text) to authenticated;
