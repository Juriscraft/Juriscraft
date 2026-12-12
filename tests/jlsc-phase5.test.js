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

const publicPage = fs.readFileSync("law-students-councils.html", "utf8");
const adminSource = fs.readFileSync("scripts/app-main.js", "utf8");
const adminMarkup = fs.readFileSync("index.html", "utf8");
const governanceMigration = fs.readFileSync("supabase/migrations/20261212103000_jlsc_governance_content_hub.sql", "utf8");

test("Public JLSC page no longer exposes Phase resource materials", () => {
  assert.doesNotMatch(publicPage, /architecture-brief|JLSC-Phase-5-Architecture-and-Status|editable PPTX|PDF · PPTX|8 slides/);
  assert.doesNotMatch(publicPage, /Phase 5 brief/);
});

test("Public JLSC page uses the backend-controlled Central Hub", () => {
  assert.match(publicPage, /id="governance-hub"/);
  assert.match(publicPage, /id="jlsc-governance-content"/);
  assert.match(frontend, /from\("jlsc_governance_content"\)/);
  assert.match(frontend, /\.eq\("status", "published"\)/);
  assert.match(frontend, /\.eq\("is_public", true\)/);
  assert.match(frontend, /escapeHtml/);
});

test("JLSC governance content has RLS and explicit admin publishing control", () => {
  assert.match(governanceMigration, /create table if not exists public\.jlsc_governance_content/);
  assert.match(governanceMigration, /jlsc_governance_content_public_read/);
  assert.match(governanceMigration, /jlsc_governance_content_admin_all/);
  assert.match(governanceMigration, /status = 'published' and is_public = true/);
  assert.match(adminMarkup, /data-panel="jlsccontent"/);
  assert.match(adminSource, /initJlscGovernanceControl/);
  assert.match(adminSource, /from\("jlsc_governance_content"\)/);
});
