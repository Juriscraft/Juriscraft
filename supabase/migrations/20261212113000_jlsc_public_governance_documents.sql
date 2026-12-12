-- Public-safe JLSC governance document publishing.
-- Admins upload files to the existing public site-assets bucket under jlsc/governance/.
-- Document rows remain RLS-controlled; anonymous access is limited to issued public records
-- and a narrow set of public metadata columns.

alter table public.jlsc_controlled_documents
  drop constraint if exists jlsc_controlled_documents_document_type_check;

alter table public.jlsc_controlled_documents
  add constraint jlsc_controlled_documents_document_type_check
  check (document_type in (
    'appointment', 'rejection', 'oath', 'terms', 'membership', 'card', 'certificate', 'finance',
    'constitution', 'governance', 'rule', 'policy'
  ));

-- Keep non-public documents private, while allowing visitors to read only issued/public rows.
drop policy if exists jlsc_documents_public_published_read on public.jlsc_controlled_documents;
create policy jlsc_documents_public_published_read
  on public.jlsc_controlled_documents
  for select
  to anon, authenticated
  using (is_public = true and lifecycle_status = 'issued');

-- Anonymous visitors can select only fields needed to list and open a public document.
-- In particular, creator/issuer IDs and arbitrary metadata remain unavailable to anon.
revoke all privileges on table public.jlsc_controlled_documents from anon;
grant select (
  id, document_type, title, file_name, mime_type, file_size_bytes,
  storage_path, lifecycle_status, is_public, issued_at
) on public.jlsc_controlled_documents to anon;

comment on policy jlsc_documents_public_published_read on public.jlsc_controlled_documents is
  'Public JLSC governance documents are readable only when lifecycle_status=issued and is_public=true.';
