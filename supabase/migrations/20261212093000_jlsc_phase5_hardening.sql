-- JLSC Phase 5: workflow hardening and audit integrity.
-- Additive only. Existing platform roles, profiles, records and business logic remain unchanged.

create or replace function public.jlsc_can_review(p_user_id uuid, p_unit_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with recursive ancestors as (
    select id, parent_id
    from public.jlsc_directory_units
    where id = p_unit_id
    union all
    select parent.id, parent.parent_id
    from public.jlsc_directory_units parent
    join ancestors child on child.parent_id = parent.id
  )
  select exists (
    select 1
    from public.jlsc_role_assignments role_assignment
    join ancestors scope on scope.id = role_assignment.unit_id
    where role_assignment.user_id = p_user_id
      and role_assignment.status = 'active'
      and (
        role_assignment.designation_code in ('JLSC-01','JLSC-02','JLSC-03','JLSC-04','JLSC-05','JLSC-06','JLSC-07','JLSC-08','JLSC-09','JLSC-10')
        or role_assignment.designation_code like 'SCOPED-%'
      )
      and (auth.role() = 'service_role' or p_user_id = auth.uid())
  );
$$;

-- This helper is called by the JWT workflow boundary. It must not be an anonymous
-- or general public RPC scope oracle.
revoke execute on function public.jlsc_can_review(uuid, uuid) from anon, public;
grant execute on function public.jlsc_can_review(uuid, uuid) to authenticated, service_role;

create or replace function public.jlsc_reject_history_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'JLSC history records are immutable';
end;
$$;

revoke all on function public.jlsc_reject_history_mutation() from public;

drop trigger if exists jlsc_approval_actions_immutable on public.jlsc_approval_actions;
create trigger jlsc_approval_actions_immutable
before update or delete on public.jlsc_approval_actions
for each row execute function public.jlsc_reject_history_mutation();

drop trigger if exists jlsc_audit_events_immutable on public.jlsc_audit_events;
create trigger jlsc_audit_events_immutable
before update or delete on public.jlsc_audit_events
for each row execute function public.jlsc_reject_history_mutation();

-- Keep review queue reads bounded by the existing workflow limits.
create index if not exists jlsc_membership_open_review_idx
  on public.jlsc_membership_applications(target_unit_id, created_at)
  where status in ('submitted', 'identity_review', 'unit_review', 'changes_requested');

create index if not exists jlsc_unit_open_review_idx
  on public.jlsc_unit_applications(parent_unit_id, created_at)
  where status in ('submitted', 'identity_review', 'unit_review', 'changes_requested');
