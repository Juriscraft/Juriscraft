-- Private applicant files for the unified JLSC registration workflow.
-- Documents are stored as paths/metadata only; private-bucket signed URLs are minted for authorised reviewers.

alter table public.jlsc_registration_submissions
  add column if not exists cv_file jsonb,
  add column if not exists certificates_files jsonb not null default '[]'::jsonb,
  add column if not exists projects_files jsonb not null default '[]'::jsonb,
  add column if not exists project_link text,
  add column if not exists project_description text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'jlsc_registration_cv_file_object_check') then
    alter table public.jlsc_registration_submissions add constraint jlsc_registration_cv_file_object_check
      check (cv_file is null or jsonb_typeof(cv_file) = 'object');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'jlsc_registration_certificates_array_check') then
    alter table public.jlsc_registration_submissions add constraint jlsc_registration_certificates_array_check
      check (jsonb_typeof(certificates_files) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'jlsc_registration_projects_array_check') then
    alter table public.jlsc_registration_submissions add constraint jlsc_registration_projects_array_check
      check (jsonb_typeof(projects_files) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'jlsc_registration_project_link_check') then
    alter table public.jlsc_registration_submissions add constraint jlsc_registration_project_link_check
      check (project_link is null or (length(project_link) <= 2048 and project_link ~* '^https?://[^[:space:]]+$'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'jlsc_registration_project_description_check') then
    alter table public.jlsc_registration_submissions add constraint jlsc_registration_project_description_check
      check (length(project_description) <= 2000);
  end if;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'jlsc-applicant-documents',
  'jlsc-applicant-documents',
  false,
  26214400,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- An applicant may upload only to a folder scoped to their own existing application.
drop policy if exists jlsc_applicant_documents_insert on storage.objects;
create policy jlsc_applicant_documents_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'jlsc-applicant-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
  and (storage.foldername(name))[3] in ('cv', 'certificates', 'projects')
  and exists (
    select 1 from public.jlsc_registration_submissions s
    where s.id::text = (storage.foldername(name))[2]
      and s.applicant_id = auth.uid()
  )
);

-- The applicant can read their own files; reviewers use short-lived signed URLs.
drop policy if exists jlsc_applicant_documents_select on storage.objects;
create policy jlsc_applicant_documents_select on storage.objects
for select to authenticated
using (
  bucket_id = 'jlsc-applicant-documents'
  and (
    public.jlsc_is_admin_or_coordinator()
    or (
      (storage.foldername(name))[1] = auth.uid()::text
      and exists (
        select 1 from public.jlsc_registration_submissions s
        where s.id::text = (storage.foldername(name))[2]
          and s.applicant_id = auth.uid()
      )
    )
  )
);

drop policy if exists jlsc_applicant_documents_delete on storage.objects;
create policy jlsc_applicant_documents_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'jlsc-applicant-documents'
  and (
    public.jlsc_is_admin_or_coordinator()
    or (
      (storage.foldername(name))[1] = auth.uid()::text
      and exists (
        select 1 from public.jlsc_registration_submissions s
        where s.id::text = (storage.foldername(name))[2]
          and s.applicant_id = auth.uid()
      )
    )
  )
);

-- Accept only metadata paths tied to this applicant and this submission. This RPC avoids
-- granting applicants table-wide UPDATE access to admin review fields.
create or replace function public.jlsc_registration_attach_documents(
  p_submission_id uuid,
  p_cv_file jsonb,
  p_certificates_files jsonb,
  p_projects_files jsonb,
  p_project_link text,
  p_project_description text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_doc jsonb;
  v_total_bytes bigint := 0;
  v_size_text text;
begin
  if v_user_id is null then raise exception 'Sign in is required to save application files'; end if;
  if p_certificates_files is null or jsonb_typeof(p_certificates_files) <> 'array'
     or p_projects_files is null or jsonb_typeof(p_projects_files) <> 'array' then
    raise exception 'Invalid attachment list';
  end if;
  if jsonb_array_length(p_certificates_files) > 8 then raise exception 'At most 8 certificates may be attached'; end if;
  if jsonb_array_length(p_projects_files) > 5 then raise exception 'At most 5 project files may be attached'; end if;
  if p_project_link is not null and (length(p_project_link) > 2048 or p_project_link !~* '^https?://[^[:space:]]+$') then
    raise exception 'Project link must be a valid HTTP or HTTPS URL';
  end if;
  if length(coalesce(p_project_description, '')) > 2000 then raise exception 'Project description is too long'; end if;

  if p_cv_file is not null then
    if jsonb_typeof(p_cv_file) <> 'object'
       or coalesce(p_cv_file->>'path', '') not like v_user_id::text || '/' || p_submission_id::text || '/cv/%'
       or coalesce(p_cv_file->>'content_type', '') not in ('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
       or coalesce(p_cv_file->>'name', '') !~* '\.(pdf|doc|docx)$' then
      raise exception 'Invalid CV attachment metadata';
    end if;
    v_size_text := coalesce(p_cv_file->>'size', '');
    if v_size_text !~ '^[0-9]+$' then raise exception 'Invalid CV file size'; end if;
    if v_size_text::bigint < 1 or v_size_text::bigint > 10485760 then raise exception 'CV exceeds the 10 MB limit'; end if;
    v_total_bytes := v_total_bytes + v_size_text::bigint;
  end if;

  for v_doc in select value from jsonb_array_elements(p_certificates_files) as docs(value) loop
    if jsonb_typeof(v_doc) <> 'object'
       or coalesce(v_doc->>'path', '') not like v_user_id::text || '/' || p_submission_id::text || '/certificates/%'
       or coalesce(v_doc->>'content_type', '') not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
       or coalesce(v_doc->>'name', '') !~* '\.(pdf|jpe?g|png|webp)$' then
      raise exception 'Invalid certificate attachment metadata';
    end if;
    v_size_text := coalesce(v_doc->>'size', '');
    if v_size_text !~ '^[0-9]+$' then raise exception 'Invalid certificate file size'; end if;
    if v_size_text::bigint < 1 or v_size_text::bigint > 10485760 then raise exception 'A certificate exceeds the 10 MB limit'; end if;
    v_total_bytes := v_total_bytes + v_size_text::bigint;
  end loop;

  for v_doc in select value from jsonb_array_elements(p_projects_files) as docs(value) loop
    if jsonb_typeof(v_doc) <> 'object'
       or coalesce(v_doc->>'path', '') not like v_user_id::text || '/' || p_submission_id::text || '/projects/%'
       or coalesce(v_doc->>'content_type', '') not in ('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'image/webp')
       or coalesce(v_doc->>'name', '') !~* '\.(pdf|doc|docx|jpe?g|png|webp)$' then
      raise exception 'Invalid project attachment metadata';
    end if;
    v_size_text := coalesce(v_doc->>'size', '');
    if v_size_text !~ '^[0-9]+$' then raise exception 'Invalid project file size'; end if;
    if v_size_text::bigint < 1 or v_size_text::bigint > 26214400 then raise exception 'A project file exceeds the 25 MB limit'; end if;
    v_total_bytes := v_total_bytes + v_size_text::bigint;
  end loop;
  if v_total_bytes > 52428800 then raise exception 'Combined attachments exceed the 50 MB limit'; end if;

  update public.jlsc_registration_submissions
  set cv_file = p_cv_file,
      certificates_files = p_certificates_files,
      projects_files = p_projects_files,
      project_link = p_project_link,
      project_description = coalesce(p_project_description, '')
  where id = p_submission_id and applicant_id = v_user_id;
  if not found then raise exception 'Application not found for this account'; end if;
end;
$$;

revoke all on function public.jlsc_registration_attach_documents(uuid, jsonb, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.jlsc_registration_attach_documents(uuid, jsonb, jsonb, jsonb, text, text) to authenticated;

-- Keep the existing public form insert workflow, but prevent direct applicant writes to
-- attachment metadata. The RPC above owns those fields; admin review updates remain RLS-scoped.
revoke insert on public.jlsc_registration_submissions from authenticated;
grant insert (
  applicant_id, tier_level, applied_position, applicant_category,
  full_name, fathers_name, cnic, residential_address, email, phone_whatsapp,
  university_or_bar, semester_or_practice, leadership_experience, statement_of_purpose,
  source_attribution, source_other, project_link, project_description
) on public.jlsc_registration_submissions to authenticated;
