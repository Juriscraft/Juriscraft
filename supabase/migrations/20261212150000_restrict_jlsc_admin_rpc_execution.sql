-- JLSC Step 2 security follow-up: require an authenticated session before Admin RPCs.
-- Each function still checks the caller's platform Admin permission internally.

revoke execute on function public.jlsc_admin_create_assignment(uuid, uuid, text, text, date, date) from public, anon;
grant execute on function public.jlsc_admin_create_assignment(uuid, uuid, text, text, date, date) to authenticated;

revoke execute on function public.jlsc_admin_decide_assignment(uuid, boolean) from public, anon;
grant execute on function public.jlsc_admin_decide_assignment(uuid, boolean) to authenticated;

revoke execute on function public.jlsc_admin_notify_assignment_document(uuid, text) from public, anon;
grant execute on function public.jlsc_admin_notify_assignment_document(uuid, text) to authenticated;

revoke execute on function public.jlsc_is_admin_or_coordinator() from public, anon;
grant execute on function public.jlsc_is_admin_or_coordinator() to authenticated;
