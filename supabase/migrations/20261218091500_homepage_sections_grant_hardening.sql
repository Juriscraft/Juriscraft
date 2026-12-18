-- Phase 1 hardening: keep homepage_sections public-read/admin-write explicit.
-- This migration intentionally does not alter the protected homepage manager migration.

revoke all on table public.homepage_sections from public, anon, authenticated;
grant select on table public.homepage_sections to anon, authenticated;
grant insert, update, delete on table public.homepage_sections to authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.homepage_sections from anon;
revoke truncate, references, trigger on table public.homepage_sections from authenticated;

alter table public.homepage_sections enable row level security;
alter table public.homepage_sections force row level security;

 drop policy if exists homepage_sections_public_read on public.homepage_sections;
 drop policy if exists homepage_sections_admin_insert on public.homepage_sections;
 drop policy if exists homepage_sections_admin_update on public.homepage_sections;
 drop policy if exists homepage_sections_admin_delete on public.homepage_sections;

create policy homepage_sections_public_read
  on public.homepage_sections for select
  to anon, authenticated
  using (is_visible = true or private.is_admin());

create policy homepage_sections_admin_insert
  on public.homepage_sections for insert
  to authenticated
  with check (private.is_admin());

create policy homepage_sections_admin_update
  on public.homepage_sections for update
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

create policy homepage_sections_admin_delete
  on public.homepage_sections for delete
  to authenticated
  using (private.is_admin());
