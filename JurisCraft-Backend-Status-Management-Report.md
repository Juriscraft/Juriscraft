# JurisCraft backend status management report

**Status:** Existing status controls preserved; no unverified status or migration added.

## Verified backend foundations

Profiles use `pending`, `verified`, and `rejected` verification statuses. Student IDs include the existing `pending_approval` and active issuance workflow. Admin write permissions are enforced by existing Supabase RLS and helper functions. Student-ID issuance and revocation are recorded by the existing `student_id_audit` triggers.

The live audit dataset contains three student-ID issuance records and one certificate issuance record. Some trigger-generated issuance rows have a null `performed_by`, which is consistent with a security-definer trigger that does not receive an authenticated caller identity.

## Frontend safety

This batch does not change status values, transition rules, RLS, or audit writes. The public verifier only reads security-definer verification RPCs. Admin status transition tests, reviewer display, timestamp display, filtering, and zero-row authorization behavior require a real admin session and are therefore BLOCKED in this checkpoint.

## Required next implementation

Before extending the UI, inspect the exact live constraints and permitted transitions. Any application/history extension should be additive, preserve existing records, use real backend values, and reject stale or unauthorized updates when the affected-row count is zero.
