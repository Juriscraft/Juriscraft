-- Homepage & Visual Manager
-- Additive and idempotent: safe to run more than once in the Supabase SQL Editor.
-- Drives (1) which public homepage sections are visible, (2) their display order,
-- (3) hero copy / CTAs / SEO, and (4) the "AI Legal Research" status badge.
-- Reads are public (the homepage is public); writes require private.is_admin().

create table if not exists public.homepage_sections (
  section_key text primary key
    check (section_key in ('hero','audiences','workspace','ai_spotlight','library_search','updates','cta','gallery')),
  label       text    not null,
  is_visible  boolean not null default true,
  sort_order  integer not null default 100,
  config      jsonb   not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

alter table public.homepage_sections enable row level security;

drop policy if exists homepage_sections_public_read   on public.homepage_sections;
drop policy if exists homepage_sections_admin_insert  on public.homepage_sections;
drop policy if exists homepage_sections_admin_update  on public.homepage_sections;
drop policy if exists homepage_sections_admin_delete  on public.homepage_sections;

create policy homepage_sections_public_read  on public.homepage_sections
  for select to anon, authenticated using (true);
create policy homepage_sections_admin_insert on public.homepage_sections
  for insert to authenticated with check (private.is_admin());
create policy homepage_sections_admin_update on public.homepage_sections
  for update to authenticated using (private.is_admin()) with check (private.is_admin());
create policy homepage_sections_admin_delete on public.homepage_sections
  for delete to authenticated using (private.is_admin());

grant select on public.homepage_sections to anon, authenticated;
grant insert, update, delete on public.homepage_sections to authenticated;

-- Seed the blueprint order. "on conflict do nothing" means re-running never overwrites
-- anything an admin has already edited.
insert into public.homepage_sections (section_key, label, is_visible, sort_order, config) values
  ('hero',           'Hero',                              true,  10, '{}'::jsonb),
  ('audiences',      'Audience cards',                    true,  20, '{}'::jsonb),
  ('workspace',      'What the Workspace Holds',          true,  30, '{}'::jsonb),
  ('ai_spotlight',   'AI Legal Research Spotlight',       true,  40, '{"status_badge":"Coming Soon"}'::jsonb),
  ('library_search', 'Pakistan Legal Library Quick Search', true, 50, '{}'::jsonb),
  ('updates',        'Updates Hub (Blog, Articles, Events, Notices)', true, 60, '{}'::jsonb),
  ('cta',            'Bottom CTA banner',                 true,  70, '{}'::jsonb),
  ('gallery',        'Photo gallery (optional)',          false, 80, '{}'::jsonb)
on conflict (section_key) do nothing;
