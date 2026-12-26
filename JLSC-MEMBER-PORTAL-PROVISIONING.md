# JLSC Member Identity Card & Member Portal — Provisioning Checklist

**Scope:** Law Students Council (JLSC) Seats 01–10 only. Built strictly on existing
infrastructure — Supabase Auth (no separate auth system, no hardcoded passwords),
`public.jlsc_role_assignments`, the `pn-jlscaccounts` admin panel
(Dashboard → JLSC Accounts & Documents), the member portal (`jlscportal` panel),
and the existing MFA/OTP second factor in `scripts/app-main.js`
(`sb.auth.mfa.listFactors/challenge/verify`, TOTP or phone factor).

**Untouched:** `/my-teams` (red tick Muhammad Junaid, blue ticks others,
`object-position: top`), `student-photos` (`public = false`, owner +
`private.is_admin()` only — see `supabase/security/student-photos-private.sql`,
still not applied), `jlsc/offices/`, `.my-teams-footer`, `jc_prepublish_gate`,
`jtmSave()`, `publishBatch`, `data/pcl-bulk-daily.json`.
Rollback reference `dpl_DaZQ2hJyUdosx2dh9sjE4eGqkjrH` stays untouched.

**Two different "Seat" systems — do not confuse them:**

| System | Codes | Used for |
|---|---|---|
| Founding Teams seats (this card programme) | Teams sort_order 1–10 (`site_team_members`) | Member Identity Cards `JLSC-ID-2026-001…010` |
| Central Cabinet designations | `JLSC-01…JLSC-10` in `jlsc_role_assignments` | Portal roles (National President, Secretaries…) |

Seat 01 of the card programme is Founder Muhammad Junaid
(`site_team_members.id = 89d6f711-ceb5-49fc-b936-16d9acc8ec37`). His portal
designation, if needed, is created separately via `pn-jlscaccounts` — the card
does not depend on it, and `/verify` does not either.

## Step 0 — Before Seat 01 (one-time)

1. Confirm the `student-photos` SQL is still **not** applied (code already uses
   signed URLs; flipping the bucket is a separate, already-reviewed step).
2. In the Supabase SQL editor (admin session), run the read-only pre-flight in
   `supabase/security/jlsc-member-id-registry.sql` Block A step 0: confirm
   `document_registry.document_number` uniqueness is enforced. If it is not,
   add the unique constraint shown there **before** seeding.
3. Confirm Founder Muhammad Junaid's `profiles` row exists (Block A resolves
   `holder_id` from it and aborts loudly if missing/ambiguous — by design).

## Seat 01 — Founder Muhammad Junaid (APPLIED 2026-12-26, holder_id NULL pending founder@ invite; preserved admins jeek2443@gmail.com + junaidlateefbaloch@yahoo.com intact — do NOT auto-bind legacy emails)

1. Run **Block A only** of `jlsc-member-id-registry.sql`
   (document `JLSC-ID-2026-001`, `status='valid'`, `issue_date='2026-12-26'`,
   `field_values.validity='Until Revoked'`,
   `field_values.site_team_members_id='89d6f711-…'`, QR → `https://juriscraftpakistan.com/`).
2. Open `https://juriscraftpakistan.com/verify?id=JLSC-ID-2026-001` in a private
   window (signed out). Expected: *Law Students Council (JLSC) Member Identity
   Card*, Muhammad Junaid, **Valid** badge, Issued 12/26/2026 · Until Revoked.
3. Negative check: revoke in SQL (`status='revoked', revoked_at=now()`), reload
   `/verify?id=JLSC-ID-2026-001` → must show **Revoked** immediately. Restore
   `status='valid', revoked_at=null` afterwards. (This proves the revoke path.)
4. Portal linking for Seat 01: if Junaid already has a JurisCraft account,
   confirm his `profiles.id` is the `holder_id` written by Block A. If not,
   invite him through normal Supabase Auth sign-up (Dashboard → Authentication
   → Users → Invite, or `/signup`), then set `holder_id` to that `auth.users.id`.
   Never create a shared/hardcoded password account.
5. Optional portal role: in `pn-jlscaccounts`, create the assignment with
   `jlsc_admin_create_assignment(user, pakistan unit, 'JLSC-01' …)` only if a
   Central Cabinet portal role is wanted; approve separately with
   `jlsc_admin_decide_assignment`. The ID card works with or without this.
6. MFA/OTP: ask the member to enrol a TOTP/phone factor in account settings.
   Login then requires the existing 6-digit OTP challenge (`jcMfaPending`
   gate). Do not bypass it, and do not store OTP secrets anywhere in the repo.

**Gate:** Do not seed Seats 02–10 until step 2 (and ideally step 3) pass.

## Seats 02–10 (after Seat 01 verifies)

Per member, in order — repeat the same loop; Seat 08 is skipped (Vacant):

| Seat | Member (`site_team_members`) | Card | Designation (card) |
|---|---|---|---|
| 02 | Muhammad Zeshan Falak `91da4003-…` | JLSC-ID-2026-002 | Co-Founder — Operations and Governance |
| 03 | Muhammad Asif Nawaz `957469ba-…` | JLSC-ID-2026-003 | Co-Founder — Technology and AI Tools |
| 04 | Shazra Arooj `7f4a0068-…` | JLSC-ID-2026-004 | Co-Founder — Legal Education and Teaching Hub |
| 05 | Zunaira Shabbir `fb9c9d24-…` | JLSC-ID-2026-005 | Co-Founder — Finance and Sustainability |
| 06 | Areej Fatima `bae1d858-…` | JLSC-ID-2026-006 | Co-Founder — Moot, Advocacy and Events |
| 07 | Abdul Rahman Chandio `9c1d5a2c-…` | JLSC-ID-2026-007 | Co-Founder — Media, Brand and Community |
| 08 | **Vacant / Reserved Space** | *(none — do not issue -008)* | — |
| 09 | Ahmed Ali Zarq `aa5bf621-…` | JLSC-ID-2026-009 | Co-Founder — Student Affairs, Rights and Welfare |
| 10 | Malik Nouman Haider Hami `9e920814-…` | JLSC-ID-2026-010 | Co-Founder — Research, Publications and Compliance |

1. Run **Block D** (all rows at once, idempotent `ON CONFLICT DO NOTHING`;
   `holder_id` starts NULL — public verification does not need it).
2. Verify each card signed-out at `/verify?id=JLSC-ID-2026-00X` (Valid badge).
3. Provision each member's own Supabase Auth account (invite flow only;
   member sets their own password; complete-profile gate applies as usual).
4. Link `document_registry.holder_id` to that member's `auth.users.id`
   (snippet in Block D footer — by email/id, never by name similarity).
5. If a portal role is required, create it in `pn-jlscaccounts`
   (`jlsc_admin_create_assignment` → pending → `jlsc_admin_decide_assignment`
   approve). Portal access (`jlscportal` panel) activates only on `active`.
   Central Cabinet codes map to the approved `pakistan` national unit only.
6. Member enrols MFA (TOTP/phone) at first login; OTP gate then applies.
7. Seat 08 stays vacant: no card, no Auth account, no assignment. When a
   holder is formally appointed, issue `JLSC-ID-2026-008` to them alone and
   tick this row.

## Card printing / QR

- QR payload for every card: `https://juriscraftpakistan.com/`
  (stored in `field_values.qr_url`). The printed verification ID is the
  document number itself (e.g. `JLSC-ID-2026-001`), checked at
  `https://juriscraftpakistan.com/verify?id=JLSC-ID-2026-001`.
- Replacement card (lost/damaged): revoke the old number first, then issue
  the next suffix for that member (`-B`, `-C`, …) per Block C draft rules.
  Never reuse a revoked number for a different person.

## What NOT to do

- Do not run Blocks B/C/D (or the `student-photos` SQL) without the gates above.
- Do not add SQL migrations/RLS edits for this programme beyond the reviewed
  Blocks B–D; do not touch `jc_prepublish_gate` or `jtmSave()`.
- Do not rename terminology: always **Law Students Council (JLSC)** and
  **Teams**. Never "Associations".
- Do not edit `jlsc/offices/` pages or `.my-teams-footer` for card work.

## Founder Desk (pn-jlscaccounts) — live wiring

Distinct Founder layout inside Dashboard → JLSC Accounts & Documents
(`pn-jlscaccounts`), clearly labeled **ADMIN ONLY**: the server gate for
every control is `private.is_admin()` (profiles.role = 'admin'), so the two
preserved admin accounts — jeek2443@gmail.com
(`5bb3145e-1a36-4a25-ab1a-904e9151556a`) and junaidlateefbaloch@yahoo.com
(`3afd0624-630a-4b1e-8b68-a7be2afee3e3`) — keep full access on the existing
`jlsc_role_assignments` / MFA flows. `projectmy828@gmail.com` is **not**
linked to Seat 01; no legacy email is auto-bound.

Controls (all Admin-only server-side, all audited):

- **Issue / restore card — make Valid**, **Suspend card** (status
  `expired` + reason), **Revoke card** (permanent, shows Revoked on
  `/verify`) — via `jlsc_card_restore/suspend/revoke` RPCs, each writing an
  immutable `jlsc_card_audit_log` row. Suspend/revoke require a reason and
  a confirmation dialog.
- **Inspect immutable audit log** — `jlsc_card_list_audit` (Admin-only;
  the audit table has RLS on and no UPDATE/DELETE policies, so rows cannot
  be edited or deleted through the API).
- **Export register CSV** — reloads the full live register through
  `jlsc_card_list_register()` (Admin-only, anon EXECUTE revoked) and
  exports every card row, not just Seat 01.
- **Approve edit — publish / Reject edit** — Team (`site_team_members`)
  edits queue: only `pending_review` rows appear; approve follows the
  `jc_prepublish_gate` sequence (pending_review → approved → publish in a
  separate statement, exactly like `jtmSave()`), reject requires a reason.
  The gate trigger and `jtmSave()` are untouched.

Seat 01 (`JLSC-ID-2026-001`, Muhammad Junaid) stays `holder_id = NULL`
with `field_values.bound_email = founder@juriscraftpakistan.com` and
`binding_status = pending_invite` until that mailbox is provisioned via
the Supabase Auth invite flow (Dashboard → Authentication → Users →
Invite; no hardcoded password, no service-role key in the repo). After
the founder accepts the invite and completes profile + MFA enrolment,
link with: `update public.document_registry set holder_id = (select id
from auth.users where email = 'founder@juriscraftpakistan.com') where
document_number = 'JLSC-ID-2026-001' and holder_id is null;` and flip
`binding_status` to `bound` in `field_values`. Public `/verify` works
before and after linking.
