-- Phase B1: additive hardening on public.courses, per Phase B0 read-only findings.
-- This migration is NOT applied here; it is written for review/apply by the owner.
-- It does not touch any existing migration, the courses UI, or any protected file.

-- 1. Extend track_type with 'bar_vocational'.
--    Postgres cannot ADD VALUE and then use that value in the same transaction,
--    so the enum extension is committed on its own before anything below depends on it.
do $$
begin
  if not exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'track_type'
      and e.enumlabel = 'bar_vocational'
  ) then
    alter type public.track_type add value 'bar_vocational';
  end if;
end
$$;

commit;

-- 2. course_category: CHECK-constrained column, nullable, no default, existing rows untouched.
alter table public.courses
  add column if not exists course_category text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'courses_course_category_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_course_category_check
      check (
        course_category is null
        or course_category in (
          'Core Course',
          'General Education',
          'Interdisciplinary',
          'Specialization Elective',
          'Open Track'
        )
      );
  end if;
end
$$;

comment on column public.courses.course_category is
  'One of 5 approved categories; nullable for existing/legacy rows until backfilled.';

-- 3. semester_number only meaningful for LL.B. rows.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'courses_semester_number_llb_only_check'
      and conrelid = 'public.courses'::regclass
  ) then
    alter table public.courses
      add constraint courses_semester_number_llb_only_check
      check (
        semester_number is null
        or track = 'llb_course'
      );
  end if;
end
$$;

-- 4. Hard-delete guard: block deleting a course if dependent records exist anywhere
--    (enrolments, modules, lessons, quizzes, fees, assignments, reviews, certificates,
--    batches, payment requests). Tables are referenced defensively via to_regclass so
--    this migration does not fail if a given dependent table doesn't exist in this env.
create or replace function public.jc_courses_block_delete_if_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  dep record;
  dep_count bigint;
  blocking text[] := array[]::text[];
begin
  for dep in
    select * from (values
      ('course_enrolments',    'course_id'),
      ('enrolments',           'course_id'),
      ('course_modules',       'course_id'),
      ('modules',              'course_id'),
      ('course_lessons',       'course_id'),
      ('lessons',              'course_id'),
      ('course_quizzes',       'course_id'),
      ('quizzes',              'course_id'),
      ('course_fees',          'course_id'),
      ('fees',                 'course_id'),
      ('course_assignments',   'course_id'),
      ('assignments',          'course_id'),
      ('course_reviews',       'course_id'),
      ('reviews',              'course_id'),
      ('course_certificates',  'course_id'),
      ('certificates',         'course_id'),
      ('course_batches',       'course_id'),
      ('batches',              'course_id'),
      ('payment_requests',     'course_id')
    ) as t(table_name, fk_column)
  loop
    if to_regclass('public.' || dep.table_name) is not null then
      execute format(
        'select count(*) from public.%I where %I = $1',
        dep.table_name, dep.fk_column
      )
      into dep_count
      using old.id;

      if dep_count > 0 then
        blocking := array_append(blocking, dep.table_name || ' (' || dep_count || ')');
      end if;
    end if;
  end loop;

  if array_length(blocking, 1) > 0 then
    raise exception
      'Cannot delete course %: dependent records exist in %',
      old.id, array_to_string(blocking, ', ')
      using errcode = '23503';
  end if;

  return old;
end;
$fn$;

drop trigger if exists jc_courses_block_delete_if_dependents on public.courses;

create trigger jc_courses_block_delete_if_dependents
  before delete on public.courses
  for each row
  execute function public.jc_courses_block_delete_if_dependents();

-- 5. Revoke anon write/TRUNCATE grants on public.courses; RLS policies are untouched.
revoke insert, update, delete, truncate on table public.courses from anon;
