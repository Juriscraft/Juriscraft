create table if not exists public.drafting_templates (
  id uuid primary key default gen_random_uuid(),
  category text not null default 'General',
  title text not null,
  description text,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null default 0,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists drafting_templates_active_category_order_idx
  on public.drafting_templates (is_active, category, sort_order, title);

alter table public.drafting_templates enable row level security;

grant select on public.drafting_templates to authenticated;
grant insert, update, delete on public.drafting_templates to authenticated;

drop policy if exists drafting_templates_verified_read on public.drafting_templates;
create policy drafting_templates_verified_read on public.drafting_templates
  for select to authenticated
  using (
    is_active and (
      private.is_admin() or exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.verification_status = 'verified'::verification_status
          and p.role in ('student'::user_role, 'lawyer'::user_role, 'teacher'::user_role)
          and not p.is_blocked
      )
    )
  );

drop policy if exists drafting_templates_admin_write on public.drafting_templates;
create policy drafting_templates_admin_write on public.drafting_templates
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'drafting-templates',
  'drafting-templates',
  false,
  26214400,
  array['application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']::text[]
)
on conflict (id) do nothing;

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
