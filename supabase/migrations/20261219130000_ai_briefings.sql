-- AI Briefing Compiler: additive table for briefings saved to the private Desk.
-- Does not alter any existing table, function, or policy. Idempotent — safe to
-- re-run (create table/index/policy all use if-not-exists / drop-if-exists guards).

create table if not exists public.ai_briefings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled briefing',
  summary_markdown text not null default '',
  unreadable_items jsonb not null default '[]'::jsonb,
  source_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_briefings_user_id_created_at_idx
  on public.ai_briefings (user_id, created_at desc);

-- Grant hardening: no table-level access for anon at all; authenticated gets
-- exactly select/insert/update/delete (RLS below further restricts those to
-- the caller's own rows). No truncate/references/trigger for anyone.
revoke all on table public.ai_briefings from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_briefings to authenticated;
revoke truncate, references, trigger on table public.ai_briefings from anon, authenticated;

alter table public.ai_briefings enable row level security;
alter table public.ai_briefings force row level security;

drop policy if exists ai_briefings_owner_select on public.ai_briefings;
drop policy if exists ai_briefings_owner_insert on public.ai_briefings;
drop policy if exists ai_briefings_owner_update on public.ai_briefings;
drop policy if exists ai_briefings_owner_delete on public.ai_briefings;

create policy ai_briefings_owner_select
  on public.ai_briefings for select
  to authenticated
  using (auth.uid() = user_id);

create policy ai_briefings_owner_insert
  on public.ai_briefings for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy ai_briefings_owner_update
  on public.ai_briefings for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy ai_briefings_owner_delete
  on public.ai_briefings for delete
  to authenticated
  using (auth.uid() = user_id);
