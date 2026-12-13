-- Public, admin-managed team directory for the branded My Teams page.
create table if not exists public.site_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  title text not null default '',
  description text not null default '',
  image_url text,
  alt_text text not null default '',
  sort_order integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.site_team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.site_teams(id) on delete cascade,
  name text not null,
  slug text not null unique,
  role text not null default '',
  title text not null default '',
  description text not null default '',
  image_url text,
  alt_text text not null default '',
  sort_order integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists site_teams_public_order_idx
  on public.site_teams (is_published, sort_order, name);
create index if not exists site_team_members_public_order_idx
  on public.site_team_members (team_id, is_published, sort_order, name);

alter table public.site_teams enable row level security;
alter table public.site_team_members enable row level security;

drop policy if exists site_teams_public_read on public.site_teams;
create policy site_teams_public_read on public.site_teams
  for select to anon, authenticated
  using (is_published = true or private.is_admin());

drop policy if exists site_teams_admin_write on public.site_teams;
create policy site_teams_admin_write on public.site_teams
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

drop policy if exists site_team_members_public_read on public.site_team_members;
create policy site_team_members_public_read on public.site_team_members
  for select to anon, authenticated
  using (is_published = true or private.is_admin());

drop policy if exists site_team_members_admin_write on public.site_team_members;
create policy site_team_members_admin_write on public.site_team_members
  for all to authenticated
  using (private.is_admin())
  with check (private.is_admin());

alter table public.homepage_gallery add column if not exists title text not null default '';
alter table public.homepage_gallery add column if not exists description text not null default '';
alter table public.homepage_gallery add column if not exists source_url text;
alter table public.homepage_gallery add column if not exists alt_text text not null default '';

create or replace function public.touch_site_content_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists site_teams_touch_updated_at on public.site_teams;
create trigger site_teams_touch_updated_at
  before update on public.site_teams
  for each row execute function public.touch_site_content_updated_at();

drop trigger if exists site_team_members_touch_updated_at on public.site_team_members;
create trigger site_team_members_touch_updated_at
  before update on public.site_team_members
  for each row execute function public.touch_site_content_updated_at();
