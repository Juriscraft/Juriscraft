# JLSC Central Cabinet office-profile workflow report

## Implemented on this branch

The Central Cabinet office pages now use stable designation codes (`JLSC-01` through `JLSC-10`) and can render only fields returned by a dedicated public profile endpoint. Public values are inserted as text, not HTML. Portraits stay in a private Storage bucket; public profile photo URLs expire after five minutes and are issued only for a currently active, uniquely assigned Central Cabinet office with a published photo field. The endpoint omits account IDs, assignment IDs, field-version IDs, consent records, assignment-sourced titles and internal review metadata. If an office has no current unique assignment, or duplicate active assignments, the page keeps its no-profile message.

The Admin panel supports one field per version: display name, institution, biography, public commitments or portrait. The workflow is `private draft → holder consent → independent Admin review → explicit publish`. A later draft supersedes earlier unreviewed versions, so stale consent or approval cannot be published. Holders can decline or withdraw consent; publication is withdrawn with that field. No value is copied from a JurisCraft account profile.

The migration is additive and creates no assignments, profile values, people or photos. Row-level security permits Admins to review workflow records, shows holders only live consent requests and versions they personally consented to, and keeps unsent drafts and unrelated history private. A prior consent-giver retains access to their own approved/published record so they can withdraw consent even after the appointment ends. Authenticated security-definer RPCs serialize changes by locking the assignment before field versions. Public reads are handled by the narrowly scoped Edge Function. Existing JurisCraft roles and unrelated tables are unchanged.

## Validation

- `npm run build` completed and regenerated the JLSC office pages and bundles.
- `npm test` passed: 52 tests, 0 failures.
- `node --check scripts/app-main.js`, `node --check scripts/jlsc-office-detail.js`, `node --check tests/jlsc-office-profile-workflow.test.js`, and `git diff --check` passed.
- The Edge Function passed strict TypeScript checking; the migration's 38 top-level statements passed PostgreSQL grammar parsing. This is not a substitute for executing the migration against the intended database.
- No real-person data was inserted, and no database migration or Edge Function was applied/deployed.

## Deployment gate

The repository's application Supabase URL in `scripts/core/supabase-client.js` points to project ref `uvldpkeomlzzhivfvkef`. The connected Supabase project list currently exposes `beqxitugfvasrdlvugvo` instead. To avoid applying the migration or deploying the function to the wrong project, those remote writes were not performed. Confirm/reconnect the intended Supabase project so its ref matches the application configuration before deployment. The repository's existing JLSC policy note also keeps formal governance/privacy policy sign-off as a separate release gate; the technical consent workflow does not replace that approval.

## Branch

`feature/jlsc-office-profiles-20261212`
