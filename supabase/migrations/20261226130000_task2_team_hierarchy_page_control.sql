-- Task 2: explicit team hierarchy and bounded public-page copy controls.
-- Additive only: existing teams, members, approval triggers, and storage policies remain intact.

alter table public.site_teams
  add column if not exists parent_team_id uuid references public.site_teams(id) on delete restrict,
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_at timestamptz;

alter table public.site_team_members
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_at timestamptz;

-- If review_state columns are absent on a clean/older install, preserve the
-- visibility of already-published records while leaving new records as drafts.
-- Existing populated review states are never overwritten.
do $review_state_compat$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_teams' and column_name = 'review_status'
  ) then
    alter table public.site_teams add column review_status text;
  end if;
  update public.site_teams
    set review_status = case when is_published then 'approved' else 'draft' end
    where review_status is null;
  alter table public.site_teams alter column review_status set default 'draft';
  alter table public.site_teams alter column review_status set not null;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_team_members' and column_name = 'review_status'
  ) then
    alter table public.site_team_members add column review_status text;
  end if;
  update public.site_team_members
    set review_status = case when is_published then 'approved' else 'draft' end
    where review_status is null;
  alter table public.site_team_members alter column review_status set default 'draft';
  alter table public.site_team_members alter column review_status set not null;
end
$review_state_compat$;

create index if not exists site_teams_parent_order_idx
  on public.site_teams (parent_team_id, sort_order, name);

-- Keep the team tree acyclic at the direct-self-reference level. The admin UI
-- further restricts parents to top-level core teams, so chapters remain one tier deep.
do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'site_teams_parent_not_self_task2'
      and conrelid = 'public.site_teams'::regclass
  ) then
    alter table public.site_teams
      add constraint site_teams_parent_not_self_task2
      check (parent_team_id is null or parent_team_id <> id);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'site_teams_review_status_task2_check'
      and conrelid = 'public.site_teams'::regclass
  ) then
    alter table public.site_teams
      add constraint site_teams_review_status_task2_check
      check (review_status in ('draft', 'pending_review', 'approved', 'rejected'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'site_team_members_review_status_task2_check'
      and conrelid = 'public.site_team_members'::regclass
  ) then
    alter table public.site_team_members
      add constraint site_team_members_review_status_task2_check
      check (review_status in ('draft', 'pending_review', 'approved', 'rejected'));
  end if;
end
$constraints$;

-- These restrictive policies intersect with the existing permissive policies;
-- they cannot broaden access. Admin access stays available through private.is_admin().
do $policies$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'site_teams'
      and policyname = 'site_teams_approved_read_guard_task2'
  ) then
    execute $policy$
      create policy site_teams_approved_read_guard_task2
      on public.site_teams as restrictive
      for select to anon, authenticated
      using (private.is_admin() or (is_published = true and review_status = 'approved'))
    $policy$;
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'site_team_members'
      and policyname = 'site_team_members_approved_read_guard_task2'
  ) then
    execute $policy$
      create policy site_team_members_approved_read_guard_task2
      on public.site_team_members as restrictive
      for select to anon, authenticated
      using (
        private.is_admin()
        or (
          is_published = true
          and review_status = 'approved'
          and exists (
            select 1 from public.site_teams as parent_team
            where parent_team.id = site_team_members.team_id
              and parent_team.is_published = true
              and parent_team.review_status = 'approved'
          )
        )
      )
    $policy$;
  end if;
end
$policies$;

create table if not exists public.site_page_sections (
  page_key text not null
    check (page_key in ('my-teams', 'law-students-councils')),
  section_key text not null
    check (
      (page_key = 'my-teams' and section_key in ('hero', 'directory-heading'))
      or (page_key = 'law-students-councils' and section_key = 'hero')
    ),
  label text not null check (char_length(label) between 1 and 100),
  is_visible boolean not null default true,
  eyebrow text not null default '' check (char_length(eyebrow) <= 120),
  heading text not null default '' check (char_length(heading) <= 180),
  body text not null default '' check (char_length(body) <= 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key (page_key, section_key)
);

alter table public.site_page_sections enable row level security;
grant select on public.site_page_sections to anon, authenticated;
grant insert, update on public.site_page_sections to authenticated;

do $page_policies$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_page_sections' and policyname = 'site_page_sections_public_read') then
    execute $policy$create policy site_page_sections_public_read on public.site_page_sections for select to anon, authenticated using (is_visible = true or private.is_admin())$policy$;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_page_sections' and policyname = 'site_page_sections_admin_insert') then
    execute $policy$create policy site_page_sections_admin_insert on public.site_page_sections for insert to authenticated with check (private.is_admin())$policy$;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'site_page_sections' and policyname = 'site_page_sections_admin_update') then
    execute $policy$create policy site_page_sections_admin_update on public.site_page_sections for update to authenticated using (private.is_admin()) with check (private.is_admin())$policy$;
  end if;
end
$page_policies$;

-- Seed only known text hooks. Blank/unchanged content retains shipped copy in the browser.
-- Re-running this migration never overwrites edits made by an admin.
insert into public.site_page_sections
  (page_key, section_key, label, is_visible, eyebrow, heading, body)
values
  ('my-teams', 'hero', 'My Teams introduction', true,
   'JURISCRAFT PAKISTAN · OUR PEOPLE', 'My Teams',
   'Meet the published teams working across legal learning, research, technology and community. Each profile is managed from our connected backend and shown only after publication.'),
  ('my-teams', 'directory-heading', 'Teams directory heading', true,
   'TEAMS', 'People behind the work', ''),
  ('law-students-councils', 'hero', 'Law Students Council (JLSC) introduction', true,
   'Law Students Council (JLSC) · Pakistan', 'Law Students Council (JLSC)',
   'Law Students Council (JLSC) under Juris Craft Pakistan connects law students across Pakistan through structured legal research, moot advocacy, civic legal awareness, and transparent council governance.')
on conflict (page_key, section_key) do nothing;

-- A separate, initially unpublished presentation row prevents National Council and
-- Central Cabinet from being forced into one site_teams record. Admins can populate
-- it through the guarded create/edit/publish workflow.
insert into public.site_teams
  (name, slug, title, description, sort_order, is_published, review_status)
values
  ('Central Cabinet', 'central-cabinet', 'Tier 1: Central Cabinet', '', 3, false, 'draft')
on conflict (slug) do nothing;
