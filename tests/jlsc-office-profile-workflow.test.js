import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20261212160000_jlsc_office_profile_field_versions.sql", "utf8");
const endpoint = fs.readFileSync("supabase/functions/jlsc-office-profile/index.ts", "utf8");
const publicScript = fs.readFileSync("scripts/jlsc-office-detail.js", "utf8");
const adminSource = fs.readFileSync("scripts/app-main.js", "utf8");
const pageBuilder = fs.readFileSync("scripts/build-jlsc-office-pages.mjs", "utf8");
const offices = JSON.parse(fs.readFileSync("data/jlsc-national-offices.json", "utf8"));

test("Central Cabinet office pages carry stable designation codes", () => {
  assert.equal(offices.length, 10);
  assert.deepEqual(offices.map((office) => office.designationCode), Array.from({ length: 10 }, (_, i) => `JLSC-${String(i + 1).padStart(2, "0")}`));
  assert.match(pageBuilder, /data-office-code="\$\{escapeHtml\(office\.designationCode\)\}"/);
});

test("profile field versions are private by default and visible only to Admins or the assigned holder", () => {
  assert.match(migration, /create table if not exists public\.jlsc_office_profile_field_versions/);
  assert.match(migration, /alter table public\.jlsc_office_profile_field_versions enable row level security/);
  assert.match(migration, /revoke all on table public\.jlsc_office_profile_field_versions from public, anon, authenticated/);
  assert.match(migration, /grant select on table public\.jlsc_office_profile_field_versions to authenticated, service_role/);
  assert.match(migration, /private\.is_admin\(\)[\s\S]*?a\.user_id = auth\.uid\(\)/);
  assert.match(migration, /create policy jlsc_profile_photo_holder_review/);
  assert.match(migration, /public = false/);
});

test("holders cannot directly read unsent drafts or unrelated historical field versions", () => {
  assert.match(migration, /status = 'awaiting_consent'[\s\S]*?a\.user_id = auth\.uid\(\)[\s\S]*?a\.starts_at <= current_date/);
  assert.match(migration, /status in \('consented','approved','published'\)\s+and consented_by = auth\.uid\(\)/);
  assert.match(migration, /f\.status = 'awaiting_consent'[\s\S]*?a\.ends_at >= current_date/);
});

test("workflow RPCs acquire assignment locks before field-version locks", () => {
  for (const name of [
    "jlsc_admin_request_office_profile_consent",
    "jlsc_office_holder_decide_profile_field",
    "jlsc_admin_review_office_profile_field",
    "jlsc_admin_publish_office_profile_field",
    "jlsc_office_holder_withdraw_profile_field",
  ]) {
    const start = migration.indexOf(`create or replace function public.${name}`);
    const end = migration.indexOf("$$;", start);
    const body = migration.slice(start, end);
    const assignmentLock = body.indexOf("for update");
    const fieldLock = body.indexOf("where f.id=p_version_id for update");
    assert.ok(start >= 0 && end > start && assignmentLock >= 0 && fieldLock > assignmentLock, `${name} must lock the assignment before the field version`);
  }
});

test("publication requires holder consent, a different Admin reviewer, and an explicit publish RPC", () => {
  assert.match(migration, /jlsc_office_holder_decide_profile_field/);
  assert.match(migration, /v_field\.created_by = auth\.uid\(\) then raise exception 'A different Admin must review/);
  assert.match(migration, /Only an approved, holder-consented field can be published/);
  assert.match(migration, /The drafting Admin cannot publish this profile field/);
  assert.match(migration, /set status='published', published_by=auth\.uid\(\), published_at=now\(\)/);
  assert.match(migration, /status in \('draft','awaiting_consent','consented','approved'\)/);
  assert.match(migration, /office_profile_field_superseded/);
});

test("only authenticated users can execute the gated workflow RPCs", () => {
  assert.match(migration, /revoke all on function public\.jlsc_admin_create_office_profile_field\(uuid,text,text\) from public, anon/);
  assert.match(migration, /grant execute on function public\.jlsc_office_holder_decide_profile_field\(uuid,boolean\) to authenticated/);
  assert.match(migration, /grant execute on function public\.jlsc_admin_publish_office_profile_field\(uuid\) to authenticated/);
  assert.match(migration, /office_profile_consent_withdrawn/);
});

test("public endpoint returns published safe fields only and never serializes record IDs", () => {
  assert.match(endpoint, /\.eq\("status", "published"\)/);
  assert.match(endpoint, /\.eq\("designation_code", code\)/);
  assert.match(endpoint, /current\.length !== 1/);
  assert.match(endpoint, /createSignedUrl\(row\.field_value, 300\)/);
  assert.match(endpoint, /Deliberately omit account IDs, assignment IDs, internal field IDs/);
  assert.doesNotMatch(endpoint, /userId\s*:|assignmentId\s*:|roleAssignmentId\s*:/);
  assert.doesNotMatch(endpoint, /designation_title/);
  assert.doesNotMatch(migration, /office-profiles\/\[0-9a-f-\]\{36\}\//);
  assert.match(adminSource, /office-profiles\/\$\{crypto\.randomUUID\(\)\}\.\$\{ext\}/);
  assert.match(endpoint, /"Cache-Control": "no-store"/);
});

test("public profile rendering uses text nodes and validates short-lived same-project photo URLs", () => {
  assert.match(publicScript, /functions\/v1\/jlsc-office-profile/);
  assert.match(publicScript, /designationCode/);
  assert.match(publicScript, /paragraph\.textContent = value/);
  assert.match(publicScript, /photoUrl\.host === expectedHost/);
  assert.match(publicScript, /replaceChildren\(card\)/);
});

test("Admin and office-holder UI expose distinct consent, review, publish, and withdrawal actions", () => {
  assert.match(adminSource, /jlsc_admin_create_office_profile_field/);
  assert.match(adminSource, /jlsc-admin-profile-request-consent/);
  assert.match(adminSource, /jlsc_admin_review_office_profile_field/);
  assert.match(adminSource, /jlsc_admin_publish_office_profile_field/);
  assert.match(adminSource, /jlsc-holder-profile-consent/);
  assert.match(adminSource, /jlsc_office_holder_withdraw_profile_field/);
});
