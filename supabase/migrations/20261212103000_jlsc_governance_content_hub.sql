-- JLSC Central Hub: backend-controlled public Constitution, rules and governance tables.
-- Additive only. Existing JLSC workflow, directory, roles, audit and platform contracts remain unchanged.

create table if not exists public.jlsc_governance_content (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  content_type text not null check (content_type in ('overview','constitution','rule','duty_table','process_table','policy')),
  title text not null,
  summary text,
  body text not null default '',
  table_data jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  is_public boolean not null default false,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jlsc_governance_content_public_idx
  on public.jlsc_governance_content (is_public, status, sort_order);

create or replace function public.jlsc_governance_content_touch_updated_at()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists jlsc_governance_content_touch_updated_at on public.jlsc_governance_content;
create trigger jlsc_governance_content_touch_updated_at
before update on public.jlsc_governance_content
for each row execute function public.jlsc_governance_content_touch_updated_at();

create or replace function public.jlsc_is_admin_or_coordinator()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('admin'::user_role, 'coordinator'::user_role)
      and coalesce(is_blocked, false) = false
  );
$$;

revoke all on function public.jlsc_is_admin_or_coordinator() from public;
grant execute on function public.jlsc_is_admin_or_coordinator() to authenticated;

alter table public.jlsc_governance_content enable row level security;

drop policy if exists jlsc_governance_content_public_read on public.jlsc_governance_content;
create policy jlsc_governance_content_public_read
on public.jlsc_governance_content for select to anon, authenticated
using (status = 'published' and is_public = true);

drop policy if exists jlsc_governance_content_admin_all on public.jlsc_governance_content;
create policy jlsc_governance_content_admin_all
on public.jlsc_governance_content for all to authenticated
using (public.jlsc_is_admin_or_coordinator())
with check (public.jlsc_is_admin_or_coordinator());

grant select on public.jlsc_governance_content to anon, authenticated;
grant insert, update, delete on public.jlsc_governance_content to authenticated;

insert into public.jlsc_governance_content
  (slug, content_type, title, summary, body, table_data, status, is_public, sort_order)
values
('how-jlsc-works', 'overview', 'How JLSC works', 'A central, accountable student-council system with clear scope, review and public-safe information.', 'JLSC connects law students, approved institutions and councils through a defined hierarchy. Public visitors can understand the structure and published rules; members submit applications through an authenticated workflow; reviewers act only within their assigned unit scope; and every approval decision remains auditable. A JLSC designation does not change a person’s existing JurisCraft platform role.', '[{"heading":"Public hub","detail":"Read the published Constitution, rules, duties and approved governance tables."},{"heading":"Registration","detail":"Submit a membership or unit application after signing in; the server records it for review."},{"heading":"Selection and review","detail":"Appointments and approvals follow the applicable unit scope, status checks and audit trail."},{"heading":"Privacy boundary","detail":"Identity, complaints, finance and internal review records remain private to authorised users."}]'::jsonb, 'published', true, 10),
('constitution', 'constitution', 'JLSC Constitution', 'The governing document for identity, objectives, councils, offices, elections, meetings, conduct, privacy and amendments.', 'The Constitution establishes JLSC as a structured law-student governance network. It defines the central council, provincial and local units, membership categories, office terms, appointment and selection principles, meeting discipline, financial accountability, conduct expectations, data protection and a controlled amendment process. The published version is informational; any private record or decision is handled through the authorised JLSC workflow.', '[{"article":"I","heading":"Identity and objectives","rule":"Promote legal education, student representation, professional ethics and access-to-justice learning."},{"article":"II","heading":"Council structure","rule":"National, provincial, district/division, institution and society units operate within recorded reporting lines."},{"article":"III","heading":"Membership","rule":"Membership is recorded against an approved unit and remains subject to identity and unit review."},{"article":"IV","heading":"Offices and terms","rule":"President, Vice President, Secretary and other designations have defined scope, term dates and status."},{"article":"V","heading":"Meetings and decisions","rule":"Meetings, resolutions and delegated decisions must remain within the unit’s authority and be recorded."},{"article":"VI","heading":"Conduct, privacy and amendments","rule":"Conflicts, complaints, personal data and amendments follow the applicable policy and approval trail."}]'::jsonb, 'published', true, 20),
('office-duties', 'duty_table', 'Offices and duties', 'What the principal JLSC offices are responsible for and where their authority stops.', 'Each office coordinates work at its assigned level. Office bearers do not receive unrestricted access to other units, private member records or JurisCraft administration merely because of a JLSC designation.', '[{"office":"President","duties":"Lead the council within scope; chair approved meetings; represent the unit; ensure resolutions are implemented.","accountability":"Reports to the appointing/approving authority and the council record."},{"office":"Vice President","duties":"Support the President; coordinate delegated programmes; act only under recorded delegation when the President is unavailable.","accountability":"Reports to the President and the same unit-level governance record."},{"office":"General Secretary","duties":"Maintain notices, agendas, minutes, correspondence and the official action register.","accountability":"Keeps an auditable administrative record for the assigned unit."},{"office":"Membership Secretary","duties":"Coordinate membership intake, renewals and referrals without deciding outside the authorised review scope.","accountability":"Follows identity, unit-review and privacy controls."},{"office":"Finance / Treasurer","duties":"Maintain approved budgets, receipts and dual-approval records where applicable.","accountability":"Finance records remain restricted to authorised reviewers."}]'::jsonb, 'published', true, 30),
('registration-and-selection', 'process_table', 'Registration and selection', 'The public-facing path from joining a unit to reviewed membership or office selection.', 'Registration is not automatic appointment. An applicant submits through the authenticated form; the server validates the account and target unit; the relevant reviewer checks identity and scope; and only an approved status can become public. Office selection or appointment must be recorded against the correct unit, designation, term and approving authority.', '[{"step":"1. Choose an approved unit","owner":"Applicant","explanation":"Select the public council, institution or society that is the correct target for the application."},{"step":"2. Submit registration","owner":"Applicant","explanation":"Sign in and submit accurate identity, programme, institution and membership details."},{"step":"3. Identity review","owner":"Authorised reviewer","explanation":"Confirm the applicant and request changes where evidence or information is incomplete."},{"step":"4. Unit review","owner":"Unit reviewer","explanation":"Check eligibility, unit fit, duplicate records and the applicable membership category."},{"step":"5. Selection / appointment","owner":"Approving authority","explanation":"For an office, record the designation, term, appointing method and approval before activation."},{"step":"6. Publish safe fields","owner":"JLSC administration","explanation":"Only approved, public-safe directory or role information is exposed on the frontend."}]'::jsonb, 'published', true, 40),
('privacy-and-boundaries', 'policy', 'Privacy and governance boundaries', 'What remains public and what stays inside authorised JLSC workflows.', 'The frontend is a public explanation and directory surface, not a private case-management screen. Public content is deliberately selected by an administrator. Member identity documents, complaints, finance details, internal review notes, appointment evidence and audit payloads remain protected by Supabase RLS and the existing JWT workflow.', '[{"area":"Public","rule":"Published Constitution, explanations, selected duties/process tables and approved public directory fields."},{"area":"Authenticated","rule":"Own application status and workflows permitted by the user’s account and JLSC scope."},{"area":"Reviewer-only","rule":"Review queues, decisions, identity evidence, private notes and audit records within assigned scope."},{"area":"Admin-only","rule":"Publishing controls for this hub and platform administration; JLSC designation never grants platform Admin access."}]'::jsonb, 'published', true, 50)
on conflict (slug) do update set
  content_type = excluded.content_type,
  title = excluded.title,
  summary = excluded.summary,
  body = excluded.body,
  table_data = excluded.table_data,
  status = excluded.status,
  is_public = excluded.is_public,
  sort_order = excluded.sort_order,
  updated_at = now();
