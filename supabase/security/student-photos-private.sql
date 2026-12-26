-- =====================================================================
-- Task 1: Make student-photos bucket PRIVATE + tighten storage RLS
-- REVIEWABLE SCRIPT — DO NOT AUTO-RUN. Run manually in Supabase SQL
-- editor ONLY after the signed-URL code (branch
-- security/student-photos-signed-urls) is deployed and verified.
-- Rollback: update storage.buckets set public = true where id = 'student-photos';
--           (and re-enable the old permissive policies if dropped)
-- =====================================================================

-- 0. Pre-flight: see current bucket + policies (read-only, safe to run anytime)
select id, name, public from storage.buckets where id = 'student-photos';
select policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
   and qual ilike '%student-photos%';

-- 1. Make the bucket private (public URLs start returning 400/403)
update storage.buckets
   set public = false
 where id = 'student-photos';

-- 2. Drop any existing permissive student-photos policies on storage.objects
--    (names below are placeholders — adjust to the names shown by step 0)
drop policy if exists "student-photos public read"   on storage.objects;
drop policy if exists "student-photos authenticated" on storage.objects;
drop policy if exists "Allow public read student-photos" on storage.objects;

-- 3. Authenticated users: full access ONLY under their own uid/ prefix.
--    Object paths are "<auth.uid()>/<filename>" (see upload code).
create policy "student-photos owner insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "student-photos owner select"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "student-photos owner update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "student-photos owner delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'student-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 4. Admins/coordinators/moderators: read ALL (identity verification review),
--    update/delete all (profile management). Mirrors the app's admin roles
--    stored on public.profiles.role — adjust role list to your convention.
create policy "student-photos staff select"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'student-photos'
    and exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and p.role in ('admin', 'coordinator', 'moderator')
    )
  );

create policy "student-photos staff update delete"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'student-photos'
    and exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and p.role in ('admin', 'coordinator', 'moderator')
    )
  )
  with check (
    bucket_id = 'student-photos'
    and exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and p.role in ('admin', 'coordinator', 'moderator')
    )
  );

create policy "student-photos staff delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'student-photos'
    and exists (
      select 1 from public.profiles p
       where p.id = auth.uid()
         and p.role in ('admin', 'coordinator', 'moderator')
    )
  );

-- 5. Anonymous (anon): NO policy = NO access. Intentionally no anon
--    policies are created here. Signed URLs are generated server-side
--    via createSignedUrl/createSignedUrls with the authenticated
--    user's JWT (or service role in edge functions), which is checked
--    against the policies above.

-- 6. Post-check (read-only): confirm bucket private + policy list
select id, public from storage.buckets where id = 'student-photos';
select policyname, cmd, roles from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
   and qual ilike '%student-photos%';
