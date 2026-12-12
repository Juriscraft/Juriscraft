# JLSC Elections Edge Function — diagnosis and remediation plan

## Confirmed cause

The live page calls `jlsc-cabinet-elections` through the Supabase client configured in `scripts/core/supabase-client.js`. That client points to project `uvldpkeomlzzhivfvkef`. A read-only `OPTIONS` preflight and a `POST` request to `/functions/v1/jlsc-cabinet-elections` both return HTTP 404 with `NOT_FOUND: Requested function was not found`. The current Vercel production deployment serves the elections page, so this is a missing Supabase Edge Function, not a missing frontend route.

The connected Supabase connector exposes only project `beqxitugfvasrdlvugvo`. That project has no public tables, no migrations, and no Edge Functions. The JurisCraft app itself is configured for `uvldpkeomlzzhivfvkef`, where the existing `jlsc_directory_units` and `profiles` tables are present. The connector denied access when asked to inspect the `uvld` project. Do not point the site at the empty `beq` project or deploy the JLSC migration there as a shortcut.

The production domain `https://juriscraft.vercel.app` is already in the function's default CORS allowlist. No CORS code change is required for that domain. A different custom or preview domain would need its exact origin added through `JLSC_ALLOWED_ORIGINS`.

## Code and configuration locations

- `scripts/core/supabase-client.js`: canonical browser Supabase URL and public anon key. Leave these pointing at `uvld` unless the owner explicitly chooses a different complete app database. Update both values together only when changing the app's Supabase project.
- `supabase/functions/jlsc-cabinet-elections/index.ts`: public bootstrap/options/submission handlers and authenticated Admin phase/review/export handlers. Deploy this function to the same project used by the browser client.
- `supabase/config.toml`: sets `verify_jwt = false` for this function because the handler verifies Admin sessions itself. Keep the function-level JWT setting aligned with the Edge Function auth implementation.
- `supabase/migrations/20261212160000_jlsc_cabinet_elections.sql`: creates the election tables and policies. It references the existing `public.jlsc_directory_units` and `public.profiles` tables, so the target must first be confirmed as the existing JurisCraft database.
- Supabase Function Secrets: configure `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` for the production site. The Supabase runtime also needs its project URL, anon key, and service-role key. Never place the service-role key in browser code or Git.
- `scripts/jlsc-cabinet-elections.js` and `scripts/jlsc-cabinet-admin.js`: call the function through the shared client. They now report missing-function and fetch/CORS diagnostics instead of swallowing the gateway's `message` field.
- `build.mjs`: regenerate `scripts/jlsc-cabinet-elections.bundle.js` and the main app bundle after source changes. Vercel deploys the frontend from the repository's `main` branch.

## Required sequence

1. Authorize the Supabase connector for project `uvldpkeomlzzhivfvkef`, or have the owner identify and authorize the correct project. Verify the project name and reference before making database changes.
2. Confirm that the target has the current JurisCraft baseline schema, including `profiles` and `jlsc_directory_units`. Do not migrate election tables into an empty project that is not the live app database.
3. Check migration history. If `20261212160000_jlsc_cabinet_elections` is not applied, apply it to the confirmed app project. Validate that the RLS and service-role-only access policies are active.
4. Deploy `jlsc-cabinet-elections` from `supabase/functions/jlsc-cabinet-elections/` to that same project. Confirm the deployment returns HTTP 200 for `POST {"action":"bootstrap"}` from `https://juriscraft.vercel.app`.
5. Add the two Turnstile secrets in Supabase Function Secrets. Keep CAPTCHA fail-closed; do not open a phase until both keys work for the production hostname.
6. Ensure at least one approved public district exists under an approved province or territory. The Admin endpoint correctly refuses to open an application phase without one.
7. Test the public bootstrap and location options, a blocked closed-phase submission, a successful CAPTCHA-verified submission, and an authenticated Admin list/review/export request.
8. If source files changed, run `npm test` and `npm run build`, commit to `main`, and verify the new Vercel production deployment. Then repeat the endpoint tests against the live app.

## Current stopping point

The frontend now translates HTTP 404 responses into a clear “function is not deployed” message. The live backend is not repaired yet because the authorized Supabase connection cannot access the app's configured project. A Supabase owner must reconnect/authorize `uvldpkeomlzzhivfvkef` (or explicitly name the intended full app project) before the migration and function deployment can safely proceed.
