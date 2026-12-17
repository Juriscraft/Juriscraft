-- Public, guest-facing application tracker for JLSC registration submissions.
-- No table grant is given to anon: lookups go only through this SECURITY DEFINER
-- function, which requires BOTH the reference code and the last 4 characters of
-- the applicant's own CNIC before returning anything, and returns only the
-- non-sensitive status fields (no address, phone, email, or full CNIC).

create or replace function public.jlsc_track_application(
  p_reference_code text,
  p_cnic_last4 text
)
returns table (
  reference_code text,
  full_name text,
  tier_level text,
  applied_position text,
  applicant_category text,
  status text,
  review_note text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref text := upper(trim(coalesce(p_reference_code, '')));
  v_last4 text := regexp_replace(coalesce(p_cnic_last4, ''), '[^0-9A-Za-z]', '', 'g');
begin
  if v_ref = '' or length(v_last4) <> 4 then
    return;
  end if;

  return query
  select
    s.reference_code,
    s.full_name,
    s.tier_level,
    s.applied_position,
    s.applicant_category,
    s.status,
    s.review_note,
    s.created_at,
    s.updated_at
  from public.jlsc_registration_submissions s
  where upper(trim(s.reference_code)) = v_ref
    and right(regexp_replace(s.cnic, '[^0-9A-Za-z]', '', 'g'), 4) = v_last4
  limit 1;
end;
$$;

revoke all on function public.jlsc_track_application(text, text) from public;
grant execute on function public.jlsc_track_application(text, text) to anon, authenticated;
