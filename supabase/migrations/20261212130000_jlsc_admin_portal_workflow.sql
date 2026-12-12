-- Admin-controlled JLSC portal assignments and private officer documents.
-- Organizational designations never alter JurisCraft platform roles.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('jlsc-private-documents', 'jlsc-private-documents', false, 26214400,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in ('hearing','task','ingestion','system','jlsc_portal'));

-- Platform Admin can manage all JLSC accounts through one control panel; other officers remain scope-limited.
drop policy if exists jlsc_roles_admin_read on public.jlsc_role_assignments;
create policy jlsc_roles_admin_read on public.jlsc_role_assignments for select to authenticated using (private.is_admin());
drop policy if exists jlsc_membership_admin_read on public.jlsc_membership_applications;
create policy jlsc_membership_admin_read on public.jlsc_membership_applications for select to authenticated using (private.is_admin());
drop policy if exists jlsc_units_admin_read on public.jlsc_unit_applications;
create policy jlsc_units_admin_read on public.jlsc_unit_applications for select to authenticated using (private.is_admin());

create or replace function public.jlsc_admin_create_assignment(
  p_user_id uuid, p_unit_id uuid, p_designation_code text, p_designation_title text,
  p_starts_at date default null, p_ends_at date default null
) returns uuid language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare v_id uuid;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  if p_user_id is null or p_unit_id is null or length(trim(coalesce(p_designation_title,''))) < 3 then raise exception 'Select a user, approved unit, and designation'; end if;
  if p_starts_at is not null and p_ends_at is not null and p_ends_at < p_starts_at then raise exception 'End date must be on or after start date'; end if;
  if not exists (select 1 from public.jlsc_directory_units where id=p_unit_id and status='approved') then raise exception 'Assignment unit must be approved'; end if;
  insert into public.jlsc_role_assignments(user_id, unit_id, designation_code, designation_title, status, starts_at, ends_at, appointed_by)
  values (p_user_id, p_unit_id, upper(trim(p_designation_code)), trim(p_designation_title), 'pending', p_starts_at, p_ends_at, auth.uid())
  returning id into v_id;
  insert into public.notifications(owner_id,type,title,body,severity,dedupe_key)
  values (p_user_id,'jlsc_portal','JLSC portal appointment submitted','Your JLSC designation is pending Admin approval. Portal access activates only after approval.','info','jlsc-assignment-pending:'||v_id::text);
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),'assignment_created','role_assignment',v_id,p_unit_id,jsonb_build_object('status','pending','designation',trim(p_designation_title)));
  return v_id;
end $$;

create or replace function public.jlsc_admin_decide_assignment(p_assignment_id uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare v_assignment public.jlsc_role_assignments%rowtype;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  select * into v_assignment from public.jlsc_role_assignments where id=p_assignment_id for update;
  if not found then raise exception 'JLSC assignment not found'; end if;
  if v_assignment.status <> 'pending' then raise exception 'Only pending assignments can be decided'; end if;
  update public.jlsc_role_assignments set status=case when p_approve then 'active' else 'revoked' end,
    approved_by=case when p_approve then auth.uid() else null end,
    approved_at=case when p_approve then now() else null end
  where id=p_assignment_id;
  insert into public.notifications(owner_id,type,title,body,severity,dedupe_key)
  values(v_assignment.user_id,'jlsc_portal',case when p_approve then 'JLSC portal activated' else 'JLSC appointment not approved' end,
    case when p_approve then 'Your '||v_assignment.designation_title||' portal access is now active for its assigned unit.' else 'Your JLSC appointment was not approved. Contact JLSC Administration for details.' end,
    case when p_approve then 'info' else 'warning' end,'jlsc-assignment-decision:'||p_assignment_id::text);
  insert into public.jlsc_audit_events(actor_id,event_type,entity_type,entity_id,unit_id,payload)
  values(auth.uid(),case when p_approve then 'assignment_approved' else 'assignment_rejected' end,'role_assignment',p_assignment_id,v_assignment.unit_id,jsonb_build_object('from','pending','to',case when p_approve then 'active' else 'revoked' end));
end $$;

grant execute on function public.jlsc_admin_create_assignment(uuid,uuid,text,text,date,date) to authenticated;
grant execute on function public.jlsc_admin_decide_assignment(uuid,boolean) to authenticated;

create or replace function public.jlsc_admin_notify_assignment_document(p_assignment_id uuid, p_document_title text)
returns void language plpgsql security definer set search_path = pg_catalog, public, private as $$
declare v_user_id uuid;
begin
  if not private.is_admin() then raise exception 'Platform Admin authorization required'; end if;
  select user_id into v_user_id from public.jlsc_role_assignments where id=p_assignment_id and status='active';
  if v_user_id is null then raise exception 'The document recipient must have an active approved portal assignment'; end if;
  insert into public.notifications(owner_id,type,title,body,severity)
  values(v_user_id,'jlsc_portal','New JLSC portal document',trim(p_document_title)||' has been securely issued to your approved portal.','info');
end $$;
grant execute on function public.jlsc_admin_notify_assignment_document(uuid,text) to authenticated;

-- Private bucket paths are authorized through matching document metadata and active account assignments.
drop policy if exists jlsc_private_doc_admin_insert on storage.objects;
create policy jlsc_private_doc_admin_insert on storage.objects for insert to authenticated with check (bucket_id='jlsc-private-documents' and private.is_admin());
drop policy if exists jlsc_private_doc_admin_select on storage.objects;
create policy jlsc_private_doc_admin_select on storage.objects for select to authenticated using (bucket_id='jlsc-private-documents' and private.is_admin());
drop policy if exists jlsc_private_doc_admin_delete on storage.objects;
create policy jlsc_private_doc_admin_delete on storage.objects for delete to authenticated using (bucket_id='jlsc-private-documents' and private.is_admin());
drop policy if exists jlsc_private_doc_assignment_read on storage.objects;
create policy jlsc_private_doc_assignment_read on storage.objects for select to authenticated using (
  bucket_id='jlsc-private-documents' and exists (
    select 1 from public.jlsc_controlled_documents d
    join public.jlsc_role_assignments r on r.id=d.role_assignment_id
    where d.storage_path=name and r.user_id=auth.uid() and r.status='active'
      and d.is_public=false and d.lifecycle_status='issued'
  )
);
