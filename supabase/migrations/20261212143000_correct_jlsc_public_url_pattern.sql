-- Correct the project storage URL pattern with [.] so SQL/JSON escaping cannot change it.
alter table public.jlsc_controlled_documents
  drop constraint if exists jlsc_controlled_documents_public_url_check;

alter table public.jlsc_controlled_documents
  add constraint jlsc_controlled_documents_public_url_check
  check (
    public_url is null
    or public_url ~ '^https://uvldpkeomlzzhivfvkef[.]supabase[.]co/storage/v1/object/public/site-assets/jlsc/governance/[A-Za-z0-9._-]+$'
  );
