-- =====================================================================
-- JLSC Member Identity Card — document_registry wiring
-- APPLIED 2026-12-26 via Supabase MCP migration jlsc_member_id_cards_seat01_and_portal
-- (Seat 01 seeded holder_id NULL bound to founder@juriscraftpakistan.com pending
-- Auth invite; verify_any_public_token + auto-ID trigger + jlsc_card_audit_log live.
-- Historical review draft below kept for audit trail. DO NOT re-run Blocks A-D.)
-- REVIEWABLE ONLY — DO NOT AUTO-RUN. DO NOT APPLY until each block is
-- reviewed and run manually in the Supabase SQL editor, in order:
--   Block A (Seat 01 seed)  -> verify on /verify?id=JLSC-ID-2026-001
--   Block B (unified RPC)   -> only after Block A verifies
--   Block C (auto-ID trigger draft) -> separate review, after B
--   Block D (Seats 02-10)   -> only after Seat 01 verifies (see note)
--
-- Project: uvldpkeomlzzhivfvkef (JurisCraft Pakistan)
-- Terminology: "Law Students Council (JLSC)" only. Never "Associations".
-- Untouched by design: jc_prepublish_gate, jtmSave(), publishBatch,
-- data/pcl-bulk-daily.json, jlsc/offices/, .my-teams-footer,
-- student-photos policies (see student-photos-private.sql), /my-teams.
-- Rollback reference: dpl_DaZQ2hJyUdosx2dh9sjE4eGqkjrH (do not touch).
--
-- Live-schema facts probed read-only on 2026-12-26 (anon PostgREST):
--   * public.document_registry EXISTS (created outside repo migrations).
--     Confirmed columns: id, code, document_number, holder_id,
--     holder_name, status, issue_date, issued_by, field_values,
--     template_file, revoked_at, created_at, updated_at.
--     Confirmed ABSENT: validity, valid_until, document_type/kind,
--     designation_title, site_team_members_id (as a column), qr_url.
--     => "validity = 'Until Revoked'" and the site_team_members link
--        MUST go inside field_values jsonb (Block A does exactly that).
--   * public.verify_jlsc_document(p_document_number text) EXISTS and is
--     anon-callable (returns [] for unknown numbers). It is the public
--     read path used by /verify — it must stay the ONLY anon exposure.
--   * public.next_jlsc_document_number(p_code text) EXISTS and is
--     anon-callable; p_code='ID' returned "JLSC-ID-2026-0001".
--     NOTE: those probe calls may have consumed sequence values 0001
--     for codes ID / __INVALID__ / JLSC-ID. Block A therefore inserts
--     the explicit number JLSC-ID-2026-001 and does NOT call the
--     sequence function. Before Block C, check the live sequence
--     state (Block C, step 0) so auto-numbers never collide/reuse.
--   * public.verify_any_public_token does NOT exist yet (404 PGRST202).
--     Block B creates it; the frontend already tolerates its absence.
--   * document_registry SELECT for anon fails closed (42501 via
--     jlsc_is_admin_or_coordinator in a policy) — correct. Keep it so.
-- =====================================================================

-- ---------------------------------------------------------------------
-- BLOCK A — Seat 01 seed: JLSC-ID-2026-001 (Founder Muhammad Junaid)
-- Corrected INSERT. holder_id is RESOLVED from profiles (never guessed);
-- the guard aborts the whole script if the Founder profile is missing
-- or ambiguous. site_team_members link + validity live in field_values
-- because those columns do not exist on the live table.
-- Run ONLY this block first, then verify /verify?id=JLSC-ID-2026-001.
-- ---------------------------------------------------------------------
do $$
declare
  v_holder_id uuid;
  v_holder_name text;
begin
  select p.id, p.full_name into v_holder_id, v_holder_name
    from public.profiles p
   where p.full_name ilike '%Muhammad Junaid%';

  if v_holder_id is null then
    raise exception 'Seat 01 ABORT: no profiles row matches Muhammad Junaid — resolve holder_id manually, do not guess';
  end if;

  if exists (select 1 from public.profiles p
              where p.full_name ilike '%Muhammad Junaid%'
                and p.id <> v_holder_id) then
    raise exception 'Seat 01 ABORT: multiple profiles match Muhammad Junaid — disambiguate holder_id manually';
  end if;

  -- Pre-flight: the linked Teams record must exist and be published.
  if not exists (select 1 from public.site_team_members
                  where id = '89d6f711-ceb5-49fc-b936-16d9acc8ec37'
                    and name ilike '%Muhammad Junaid%') then
    raise exception 'Seat 01 ABORT: site_team_members 89d6f711-... is not Muhammad Junaid — check the Teams record first';
  end if;

  insert into public.document_registry
    (code, document_number, holder_id, holder_name, status,
     issue_date, issued_by, field_values, template_file)
  values
    ('ID', 'JLSC-ID-2026-001', v_holder_id, coalesce(v_holder_name, 'Muhammad Junaid'),
     'valid', '2026-12-26', v_holder_id,
     jsonb_build_object(
       'validity',              'Until Revoked',
       'site_team_members_id',  '89d6f711-ceb5-49fc-b936-16d9acc8ec37',
       'seat',                  '01',
       'designation_title',     'Founder and Founding Chief Officer',
       'organisation',          'Law Students Council (JLSC) — JurisCraft Pakistan',
       'qr_url',                'https://juriscraftpakistan.com/'
     ),
     'jlsc-member-id-card')
  on conflict do nothing;  -- safe re-run; document_number uniqueness is live-enforced (verify in step 0 below)
end $$;

-- Step 0 (run BEFORE Block A if re-running): confirm number uniqueness
-- enforcement exists on the live table; if not, add it in this review:
--   select indexname, indexdef from pg_indexes
--    where schemaname='public' and tablename='document_registry';
--   alter table public.document_registry
--     add constraint document_registry_number_unique unique (document_number);
--
-- Post-check (read-only, admin session):
--   select document_number, holder_name, status, issue_date, field_values
--     from public.document_registry where document_number='JLSC-ID-2026-001';
-- Public check: https://juriscraftpakistan.com/verify?id=JLSC-ID-2026-001
--   -> holder name, "Valid" badge, Issued 12/26/2026 · Until Revoked.
-- Revoke path (the ONLY way "Until Revoked" ends):
--   update public.document_registry
--      set status='revoked', revoked_at=now()
--    where document_number='JLSC-ID-2026-001';
--   -> /verify must then show "Revoked" immediately (frontend does).

-- ---------------------------------------------------------------------
-- BLOCK B — Unified public fallback: verify_any_public_token(p_token)
-- REVIEWABLE ONLY. Run ONLY after Block A verifies on /verify.
-- SECURITY DEFINER, search_path pinned, exposes ONLY the same public
-- fields as verify_jlsc_document. No phone / CNIC / email ever.
-- ---------------------------------------------------------------------
create or replace function public.verify_any_public_token(p_token text)
returns table (
  document_number text,
  holder_name     text,
  status          text,
  issue_date      date,
  code            text,
  field_values    jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select d.document_number, d.holder_name, d.status, d.issue_date,
         d.code, d.field_values
    from public.document_registry d
   where d.document_number = upper(btrim(coalesce(p_token, '')));
$$;

revoke all on function public.verify_any_public_token(text) from public;
grant execute on function public.verify_any_public_token(text) to anon, authenticated;

comment on function public.verify_any_public_token(text) is
  'Public JLSC document check by document number (e.g. JLSC-ID-2026-001). '
  'SECURITY DEFINER; returns only public card fields. Anon-safe by design; '
  'document_registry itself stays closed to anon.';

-- ---------------------------------------------------------------------
-- BLOCK C — Auto-ID trigger DRAFT (REVIEWABLE ONLY — DO NOT APPLY)
-- Goal: newly published site_team_members records (founding-team /
-- Teams) auto-receive a unique, never-reused JLSC-ID serial via the
-- EXISTING next_jlsc_document_number('ID'). Replacement cards for the
-- same member get -B, -C, ... suffixes; old numbers are never reused.
--
-- Step 0 (BEFORE any apply): inspect the live sequence behaviour.
--   The 2026-12-26 probes returned JLSC-ID-2026-0001 for p_code='ID',
--   which suggests a per-call counter, NOT max(existing)+1. Confirm:
--     select public.next_jlsc_document_number('ID');  -- admin session
--   If it can return an already-issued number, DO NOT enable Block C
--   until next_jlsc_document_number is corrected (separate review) to
--   derive from document_registry + a durable counter. A trigger that
--   can collide is worse than no trigger.
--
-- Draft trigger function (guarded: only founding-team publishes):
--
-- create or replace function public.jlsc_assign_member_document_number()
-- returns trigger
-- language plpgsql
-- security definer
-- set search_path = pg_catalog, public
-- as $$
-- declare
--   v_team_id uuid;
--   v_number  text;
--   v_count   int;
-- begin
--   -- Only act when a Teams record becomes published.
--   if new.is_published is distinct from true then return new; end if;
--   if tg_op = 'UPDATE' and old.is_published is true then return new; end if;
--
--   select t.id into v_team_id from public.site_teams t
--    where t.slug in ('founding-team','teams') and t.is_published = true
--    limit 1;
--   if v_team_id is null or new.team_id <> v_team_id then return new; end if;
--
--   -- Already-carded members keep their number (no re-issue on edit).
--   if exists (select 1 from public.document_registry d
--               where d.field_values ->> 'site_team_members_id' = new.id::text
--                 and d.code = 'ID') then
--     return new;
--   end if;
--
--   v_number := public.next_jlsc_document_number('ID');
--   -- Replacement suffixing: -B, -C, ... if this base was ever used
--   -- for a different member (numbers are never reused).
--   select count(*) into v_count from public.document_registry d
--    where d.document_number = v_number
--       or d.document_number like v_number || '-%';
--   if v_count > 0 then
--     v_number := v_number || '-' || chr(66 + v_count - 1);  -- B, C, D...
--   end if;
--
--   insert into public.document_registry
--     (code, document_number, holder_id, holder_name, status,
--      issue_date, field_values, template_file)
--   values
--     ('ID', v_number, null, new.name, 'valid', current_date,
--      jsonb_build_object(
--        'validity',             'Until Revoked',
--        'site_team_members_id', new.id::text,
--        'seat',                 coalesce(new.slug, ''),
--        'designation_title',    coalesce(nullif(new.title,''), new.role),
--        'organisation',         'Law Students Council (JLSC) — JurisCraft Pakistan',
--        'qr_url',               'https://juriscraftpakistan.com/'),
--      'jlsc-member-id-card')
--   on conflict (document_number) do nothing;
--   return new;
-- end;
-- $$;
--
-- drop trigger if exists site_team_members_assign_jlsc_id
--   on public.site_team_members;
-- create trigger site_team_members_assign_jlsc_id
--   after insert or update of is_published on public.site_team_members
--   for each row execute function public.jlsc_assign_member_document_number();
--
-- IMPORTANT: holder_id is intentionally NULL in the draft until the
-- member's Supabase Auth account is provisioned and linked (Block D /
-- portal checklist). Public /verify needs only document_number +
-- holder_name + status, so cards verify correctly before linking.
-- Never backfill holder_id by name-guessing; link by auth.users id.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- BLOCK D — Seats 02–10 seed template (REVIEWABLE ONLY — DO NOT APPLY)
-- Run ONLY after Seat 01 verifies at /verify?id=JLSC-ID-2026-001.
-- Template only: holder_id stays NULL until each member's Auth account
-- exists (portal checklist). Numbers are explicit (never sequence-
-- generated here) so re-runs are idempotent via ON CONFLICT DO NOTHING.
-- QR target for EVERY card is strictly https://juriscraftpakistan.com/
-- Seat 08 is Vacant / Reserved Space: NO card row, NO number consumed.
-- (Live Teams order has a sort_order gap at 8 — Ahmed Ali Zarq is
--  sort_order 9 — which matches reserving Seat 08.)
-- ---------------------------------------------------------------------
insert into public.document_registry
  (code, document_number, holder_id, holder_name, status,
   issue_date, field_values, template_file)
values
  ('ID','JLSC-ID-2026-002',null,'Muhammad Zeshan Falak','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','91da4003-6ad1-4583-9875-87ffa3078da6','seat','02','designation_title','Co-Founder — Operations and Governance','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  ('ID','JLSC-ID-2026-003',null,'Muhammad Asif Nawaz','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','957469ba-7e36-462b-8e9c-ff3920553f5e','seat','03','designation_title','Co-Founder — Technology and AI Tools','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  ('ID','JLSC-ID-2026-004',null,'Shazra Arooj','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','7f4a0068-a5ba-4775-aa43-b98eb7354145','seat','04','designation_title','Co-Founder — Legal Education and Teaching Hub','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  ('ID','JLSC-ID-2026-005',null,'Zunaira Shabbir','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','fb9c9d24-d7c4-4bc8-8c8a-05fe363f9ddd','seat','05','designation_title','Co-Founder — Finance and Sustainability','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  ('ID','JLSC-ID-2026-006',null,'Areej Fatima','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','bae1d858-5194-408f-ac51-57b3bf658683','seat','06','designation_title','Co-Founder — Moot, Advocacy and Events','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  ('ID','JLSC-ID-2026-007',null,'Abdul Rahman Chandio','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','9c1d5a2c-2b79-4172-850e-0f9056299514','seat','07','designation_title','Co-Founder — Media, Brand and Community','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  -- Seat 08: VACANT / RESERVED SPACE — intentionally no row here.
  -- JLSC-ID-2026-008 must NOT be issued until a Seat 08 holder is
  -- formally appointed; when appointed, issue -008 to that holder only.
  ('ID','JLSC-ID-2026-009',null,'Ahmed Ali Zarq','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','aa5bf621-1129-47bb-8bf6-7b1cbd8a86e8','seat','09','designation_title','Co-Founder — Student Affairs, Rights and Welfare','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card'),
  ('ID','JLSC-ID-2026-010',null,'Malik Nouman Haider Hami','valid','2026-12-26',
   jsonb_build_object('validity','Until Revoked','site_team_members_id','9e920814-8d61-4d58-8f29-b0ac4d49c334','seat','10','designation_title','Co-Founder — Research, Publications and Compliance','organisation','Law Students Council (JLSC) — JurisCraft Pakistan','qr_url','https://juriscraftpakistan.com/'),'jlsc-member-id-card')
on conflict do nothing;

-- Linking holder_id later (per member, after Auth provisioning):
--   update public.document_registry d
--      set holder_id = (select id from auth.users where email = '<member email>')
--    where d.document_number = 'JLSC-ID-2026-002'
--      and d.holder_id is null;
-- Never link by name similarity. One member = one auth.users row.
-- =====================================================================

-- =====================================================================
-- APPLIED 2026-12-26 (migrations jlsc_card_list_register_admin_rpc +
-- jlsc_card_list_register_revoke_anon): admin-only register listing for
-- the Founder Desk CSV export / register view. Returns rows ONLY when
-- private.is_admin() is true; EXECUTE is granted to authenticated only
-- (anon explicitly revoked). document_registry direct anon reads stay
-- closed by RLS — this RPC is the only full-register read path.
-- =====================================================================
create or replace function public.jlsc_card_list_register()
returns table(document_number text, holder_name text, holder_id uuid, doc_type text, code text, office_course_or_event text, issue_date date, status text, revoked_at timestamptz, revoked_reason text, field_values jsonb, template_file text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path to 'pg_catalog','public','private'
as $function$
  select d.document_number, d.holder_name, d.holder_id, d.doc_type, d.code,
         d.office_course_or_event, d.issue_date, d.status, d.revoked_at,
         d.revoked_reason, d.field_values, d.template_file, d.created_at, d.updated_at
  from public.document_registry d
  where private.is_admin()
  order by d.document_number
  limit 500
$function$;
revoke all on function public.jlsc_card_list_register() from public, anon;
grant execute on function public.jlsc_card_list_register() to authenticated;
