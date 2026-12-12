import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20261212093000_jlsc_phase5_hardening.sql", "utf8");
const workflow = fs.readFileSync("supabase/functions/jlsc-workflow/index.ts", "utf8");
const frontend = fs.readFileSync("scripts/jls-councils.js", "utf8");

test("Phase 5 revokes public JLSC scope-helper execution and grants only required roles", () => {
  assert.match(migration, /revoke execute on function public\.jlsc_can_review\(uuid, uuid\) from anon, public;/);
  assert.match(migration, /grant execute on function public\.jlsc_can_review\(uuid, uuid\) to authenticated, service_role;/);
});

test("Phase 5 protects approval and audit history from mutation", () => {
  assert.match(migration, /jlsc_approval_actions_immutable/);
  assert.match(migration, /jlsc_audit_events_immutable/);
  assert.match(migration, /JLSC history records are immutable/);
});

test("Phase 5 workflow contains explicit transitions and optimistic concurrency", () => {
  assert.match(workflow, /const TRANSITIONS/);
  assert.match(workflow, /Invalid JLSC transition/);
  assert.match(workflow, /\.eq\("status", application\.status\)/);
  assert.match(workflow, /Application changed while being reviewed/);
});

test("Phase 4 frontend remains connected to the JWT workflow boundary", () => {
  assert.match(frontend, /createJurisCraftClient/);
  assert.match(frontend, /functions\.invoke\(WORKFLOW_FUNCTION/);
  assert.match(frontend, /submit_membership/);
  assert.match(frontend, /submit_unit/);
});
