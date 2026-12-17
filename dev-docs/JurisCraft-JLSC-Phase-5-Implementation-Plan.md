# JurisCraft JLSC Phase 5 implementation plan

## Baseline

Phase 4 is complete at commit `a5950e1`: the additive JLSC schema, Pakistan and seven province/territory roots, RLS scope helper, JWT-protected `jlsc-workflow` Edge Function, and authenticated public submission forms are in place. No test membership, real person, appointment, or private record was inserted.

## Phase 5 objective

Harden the first JLSC vertical slice before adding operational features. Phase 5 makes the workflow safer to operate without changing existing JurisCraft platform roles, authentication, courses, payments, certificates, quiz logic, or unrelated records.

## Implemented in this phase

1. **Workflow transition hardening.** Review decisions now follow an explicit finite state machine: submitted → identity review → unit review → approved, with controlled rejected/changes-requested paths. Terminal states cannot be silently re-opened.
2. **Concurrent-review protection.** Review updates include the previously observed status, so two reviewers cannot overwrite one another without a reload and explicit retry.
3. **Audit integrity.** Approval actions and audit events are append-only at the database trigger boundary. The workflow checks every history insert and does not report success when the audit trail write fails.
4. **Scope-helper exposure reduction.** Anonymous and general public execution of `jlsc_can_review` is revoked. Authenticated reviewers and the service-role workflow retain the minimum required execution paths.
5. **Review-queue performance.** Partial indexes cover active review statuses for membership and unit queues.
6. **Source parity.** The hardened Edge Function is stored in `supabase/functions/jlsc-workflow/index.ts` so deployed behavior and repository review can stay aligned.

## Remaining JLSC milestones

| Priority | Milestone | Status / gate |
|---|---|---|
| P0 | Governance approval, privacy/identity policy, term and appointment rules | Pending policy sign-off; no appointment data should be inserted before approval. |
| P1 | Verified directory import and public-safe unit profiles | Deferred. Only national/province roots are seeded; district/division/tehsil data requires verified source data. |
| P1 | Reviewer dashboard with authenticated queue and scoped actions | Backend queue exists; dashboard UI and browser verification remain next. |
| P2 | Membership approval record and public-safe member directory | Deferred until membership fields, retention, identity evidence and publication rules are approved. |
| P2 | Cabinet appointments, terms, vacancy and delegation workflow | Deferred; `jlsc_role_assignments` is a foundation, not an appointment process. |
| P2 | Society-to-Teaching-Hub links | Deferred until an owner and duplicate-prevention policy are approved; do not duplicate courses, webinars, attendance or certificates. |
| P3 | Cards and certificates | Deferred to the separate cards/certificates phase; requires issuer permission, expiry, revocation and QR verification. |
| P3 | Support/referral and finance | Deferred; requires operational owner, retention policy, dual approval and restricted records. |

## Remaining general project milestones

The broader JurisCraft roadmap still has controlled navigation/IA presentation, page-specific surface redesign, authenticated runtime checks, accessibility checks, responsive screenshot evidence, and final packaging outstanding. These are independent from JLSC backend hardening and should be delivered in separate rollback checkpoints.

## Acceptance criteria

- `jlsc_can_review` is not executable by `anon` or `public`.
- History update/delete attempts are rejected by database triggers.
- Invalid review transitions return a safe error.
- Concurrent review attempts cannot overwrite a newer status.
- No existing platform role, profile, course, payment, certificate, quiz, or unrelated record changes.
- No real/private test records are inserted.
- `npm test`, `npm run build`, `node --check scripts/jls-councils.js`, `git diff --check`, Edge Function deployment/status checks, and bounded migration verification pass.

## Rollback

Revert the Phase 5 local files through a normal Git commit; never force-push. If the migration must be reversed, preserve audit evidence first and use a separately reviewed destructive migration with explicit approval. The Edge Function can be redeployed independently.
