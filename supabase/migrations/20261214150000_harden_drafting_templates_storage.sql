-- Phase 2 / Task 2: make the private Word-template storage configuration
-- repeatable for environments where the catalog table already exists.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'drafting-templates',
  'drafting-templates',
  false,
  26214400,
  array['application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.drafting_templates enable row level security;

drop policy if exists drafting_templates_storage_read on storage.objects;
create policy drafting_templates_storage_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'drafting-templates' and (
      private.is_admin() or exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.verification_status = 'verified'::verification_status
          and p.role in ('student'::user_role, 'lawyer'::user_role, 'teacher'::user_role)
          and not p.is_blocked
      )
    )
  );

drop policy if exists drafting_templates_storage_admin_insert on storage.objects;
create policy drafting_templates_storage_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'drafting-templates' and private.is_admin());

drop policy if exists drafting_templates_storage_admin_update on storage.objects;
create policy drafting_templates_storage_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'drafting-templates' and private.is_admin())
  with check (bucket_id = 'drafting-templates' and private.is_admin());

drop policy if exists drafting_templates_storage_admin_delete on storage.objects;
create policy drafting_templates_storage_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'drafting-templates' and private.is_admin());
