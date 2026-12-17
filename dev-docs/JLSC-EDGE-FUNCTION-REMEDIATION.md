# JLSC Central Cabinet elections: repair status and launch checklist

**Updated:** 13 December 2026

## Confirmed root cause

The public elections page called `jlsc-cabinet-elections` through the Supabase client in `scripts/core/supabase-client.js`. That client targets project `uvldpkeomlzzhivfvkef`. The project did not have the Edge Function or elections tables, so the function URL returned HTTP 404.

The correct JurisCraft project is `uvldpkeomlzzhivfvkef` (`ACTIVE_HEALTHY`). Do not use the separate empty project `beqxitugfvasrdlvugvo` or change the browser client to point at it.

## Repair completed in production

- Applied the elections migration to `uvldpkeomlzzhivfvkef`. Supabase recorded version `20261212192153` with name `jlsc_cabinet_elections_20261212160000`.
- Synced the repository migration filename to that exact remote version so future Supabase CLI migration checks do not try to apply the same schema again.
- Created the private stage, application, and audit-event tables. RLS is enabled, and direct access is revoked from `anon` and `authenticated`; the function uses the server-side service role.
- Deployed `jlsc-cabinet-elections` to the same project as active function version 1. Gateway JWT verification is disabled because the handler verifies Admin identity and role for Admin actions.
- The production origin `https://juriscraftpakistan.com` is in the function CORS allowlist.
- Verified production `OPTIONS` returns HTTP 204 with the correct origin, POST/OPTIONS methods, and allowed request headers.
- Verified production `POST {"action":"bootstrap"}` returns HTTP 200 and all nine seeded phases.
- Verified production `POST {"action":"options"}` returns HTTP 200 and seven approved public provinces.
- `npm test` passed (52/52), `npm run build` passed, and `git diff --check` passed.

No application was submitted and no phase was opened during the repair.

## Remaining requirements before accepting applications

1. **Configure Turnstile.** Add `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` to the Supabase Edge Function secrets for `uvldpkeomlzzhivfvkef`. The public bootstrap currently reports CAPTCHA disabled because the runtime does not have both keys. The site key is returned to the form by bootstrap; never put the secret key in browser code or Git.
2. **Approve district data.** The live directory currently has an approved national row and seven approved public province/territory rows, but no district rows. Add genuine districts under the correct province/territory and approve them with public visibility through the JLSC directory Admin workflow. Do not invent production geography data.
3. **Open the first phase only after prerequisites.** An active Admin can then open the announced President and Senior National Vice President phase. The backend deliberately rejects opening any phase without both CAPTCHA secrets and at least one approved public district under an approved province.
4. **Run the final workflow checks.** Test CAPTCHA-verified application submission, authenticated Admin phase controls, review/selection/rejection, and CSV export. Do this with a designated test application only after the owner approves the test data and production CAPTCHA is configured.

The phase and application endpoints remain protected by Admin identity/role checks. Public submissions remain fail-closed until CAPTCHA is configured.

## Files and configuration locations

- `scripts/core/supabase-client.js`: canonical browser Supabase project URL and public anon key. Keep it pointed at `uvldpkeomlzzhivfvkef`.
- `supabase/migrations/20261212192153_jlsc_cabinet_elections_20261212160000.sql`: applied elections schema and nine seeded phases; filename matches the live migration history.
- `supabase/functions/jlsc-cabinet-elections/index.ts`: public bootstrap, location options, application submission, Admin phase controls, review, and export.
- `supabase/config.toml`: `verify_jwt = false` for this function. The handler performs its own Admin session and role checks.
- Supabase Edge Function Secrets for `uvldpkeomlzzhivfvkef`: configure `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`; keep all service credentials server-side.
- `scripts/core/edge-function-error.js`: shared missing-function/network failure classifier.
- `scripts/jlsc-cabinet-elections.js` and `scripts/jlsc-cabinet-admin.js`: public and Admin function calls and user-facing error handling.
- `tests/edge-function-error.test.js`: regression tests for missing-function, network, and server-validation failures.
- `JLSC-EDGE-FUNCTION-REMEDIATION.md`: this deployment record and launch checklist.
- `CENTRAL-CABINET-PHASE-2-PLAN.md`: separate National General Secretary schema and frontend plan.

The elections implementation and prior missing-function handling are already on GitHub `main` at commit `9601706`. This repair also requires syncing the migration filename and updating this deployment record on `main`.
