-- Phase 1: canonical Services & Practice Areas catalog.
-- Public visitors can read published rows; only Platform Admins can write.
-- Existing service/practice URLs remain live and are retained in source_path/route.

create table if not exists public.legal_services (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category text not null default 'Legal service',
  summary text not null default '',
  source_path text not null,
  route text not null,
  is_published boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.legal_services is 'Canonical public Services and Practice Areas catalog; legacy surfaces remain reachable through route.';

alter table public.legal_services enable row level security;
alter table public.legal_services force row level security;

revoke all on table public.legal_services from public, anon, authenticated;
grant select on table public.legal_services to anon, authenticated;
grant insert, update, delete on table public.legal_services to authenticated;
revoke insert, update, delete, truncate, references, trigger on table public.legal_services from anon;
revoke truncate, references, trigger on table public.legal_services from authenticated;

drop policy if exists legal_services_public_read on public.legal_services;
drop policy if exists legal_services_admin_insert on public.legal_services;
drop policy if exists legal_services_admin_update on public.legal_services;
drop policy if exists legal_services_admin_delete on public.legal_services;

create policy legal_services_public_read
  on public.legal_services for select
  to anon, authenticated
  using (is_published = true or private.is_admin());

create policy legal_services_admin_insert
  on public.legal_services for insert
  to authenticated
  with check (private.is_admin());

create policy legal_services_admin_update
  on public.legal_services for update
  to authenticated
  using (private.is_admin())
  with check (private.is_admin());

create policy legal_services_admin_delete
  on public.legal_services for delete
  to authenticated
  using (private.is_admin());

insert into public.legal_services (slug, title, category, summary, source_path, route, sort_order)
values
  ('case-management-overview', 'Case Management Overview', 'Practice service', 'Matter intake, hearings, deadlines, documents and tasks from filing through disposal.', 'case-management-overview.html', '/case-management-overview.html', 10),
  ('case-management', 'Case Management & Litigation Support', 'Legal service', 'Structured case, hearing, party and document support for active litigation matters.', 'case-management.html', '/case-management.html', 20),
  ('course-detail', 'Course Detail', 'Learning service', 'Published course detail, enrolment and learning-content surface.', 'course-detail.html', '/course-detail.html', 30),
  ('course-track', 'Course Tracks', 'Learning service', 'Track-level learning pathways for law students and trainees.', 'course-track.html', '/course-track.html', 40),
  ('courses', 'Courses for Law Students & Trainees', 'Learning service', 'Structured courses, assignments, grading and certification.', 'courses.html', '/courses.html', 50),
  ('drafting-overview', 'Drafting Studio Overview', 'Practice service', 'Reusable drafting starting points with human review first.', 'drafting-overview.html', '/drafting-overview.html', 60),
  ('drafting', 'Drafting & Applications', 'Legal service', 'Notices, petitions, affidavits, bail, injunction and application workflows.', 'drafting.html', '/drafting.html', 70),
  ('ict-tools', 'ICT Courts & Legal Reference Tools', 'Legal tools', 'Official-source references for ICT courts and related legal practice.', 'ict-tools.html', '/ict-tools.html', 80),
  ('jlsc-training', 'JLSC Training Service', 'JLSC service', 'Training and capacity-building information for JurisCraft Law Students Councils.', 'jlsc/offices/national-societies-training-secretary.html', '/jlsc/offices/national-societies-training-secretary.html', 90),
  ('lecture', 'Lectures & Sessions', 'Learning service', 'Published lecture and session content for enrolled learners.', 'lecture.html', '/lecture.html', 100),
  ('legal-calculators', 'Legal Calculators', 'Legal tools', 'Source-aware legal calculations and date utilities.', 'legal-calculators.html', '/legal-calculators.html', 110),
  ('legal-research', 'Pakistan Legal Research', 'Legal service', 'Searchable, sourced and dated Constitution, statute and case-law research.', 'legal-research.html', '/legal-research.html', 120),
  ('legal-tools-hub', 'Legal Research & Practice Tools', 'Legal tools', 'A consolidated entry point for calculators, research, references and workflows.', 'legal-tools-hub.html', '/legal-tools-hub.html', 130),
  ('library-overview', 'Pakistan Legal Library Overview', 'Library service', 'Primary materials, issue-based research and research notes.', 'library-overview.html', '/library-overview.html', 140),
  ('library', 'Pakistan Legal Library', 'Library service', 'Constitution, PPC, CrPC, QSO and other Pakistan legal library materials.', 'library.html', '/library.html', 150),
  ('practice-area', 'Practice Areas', 'Practice service', 'Practice-area overview, procedure, eligibility and enquiry entry point.', 'practice-area.html', '/practice-area.html', 160),
  ('publication', 'Publication Detail', 'Publication service', 'Public article, notice and publication detail surface.', 'publication.html', '/publication.html', 170),
  ('publications-overview', 'Publications', 'Publication service', 'Writing workspace, editorial review and public archive.', 'publications-overview.html', '/publications-overview.html', 180),
  ('services', 'Services in Practice', 'Service directory', 'The canonical directory for JurisCraft Pakistan services and practice areas.', 'services.html', '/services.html', 190),
  ('succession', 'Succession & Inheritance', 'Legal service', 'Muslim Hanafi intestate succession calculation and supporting workflow.', 'succession.html', '/succession.html', 200),
  ('training', 'Training', 'Learning service', 'Training, workshops, webinars and practical legal learning.', 'training.html', '/training.html', 210)
on conflict (slug) do update set
  title = excluded.title,
  category = excluded.category,
  summary = excluded.summary,
  source_path = excluded.source_path,
  route = excluded.route,
  sort_order = excluded.sort_order,
  updated_at = now();
