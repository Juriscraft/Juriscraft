-- Public JLSC profile resolver. It exposes only approved, public-safe fields.
create or replace function public.jlsc_get_public_role_profile(p_designation_code text)
returns table (
  role_assignment_id uuid,
  designation_code text,
  designation_title text,
  profile_picture_url text,
  about text,
  responsibilities text[],
  duties text[],
  accountability text,
  safeguard_notice text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select a.id, a.designation_code, a.designation_title, p.profile_picture_url,
    p.about, p.responsibilities, p.duties, p.accountability, p.safeguard_notice
  from public.jlsc_role_assignments a
  join public.jlsc_role_profiles p on p.role_assignment_id = a.id
  where a.designation_code = upper(trim(p_designation_code))
    and a.status = 'active' and p.is_public = true
  order by a.approved_at desc nulls last, a.created_at desc
  limit 1;
$$;
revoke all on function public.jlsc_get_public_role_profile(text) from public;
grant execute on function public.jlsc_get_public_role_profile(text) to anon, authenticated;
