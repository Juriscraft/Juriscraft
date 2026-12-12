import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync("law-students-councils.html", "utf8");
const appShell = fs.readFileSync("index.html", "utf8");
const publicScript = fs.readFileSync("scripts/jls-councils.js", "utf8");
const adminScript = fs.readFileSync("scripts/app-main.js", "utf8");
const adminMigration = fs.readFileSync("supabase/migrations/20261212113000_jlsc_public_governance_documents.sql", "utf8");
const portalMigration = fs.readFileSync("supabase/migrations/20261212130000_jlsc_admin_portal_workflow.sql", "utf8");

test("JLSC public page links each cabinet role to its own office detail route", () => {
  assert.match(page, /href="\/jlsc\/national-president"/);
  assert.match(page, /href="\/jlsc\/senior-national-vice-president"/);
  assert.match(page, /href="\/jlsc\/national-it-audit-compliance-secretary"/);
  assert.match(page, /id="cabinet"/);
  assert.match(publicScript, /id="jlsc-office-\$\{escapeHtml\(officeAnchor\(office\)\)\}"/);
  assert.match(publicScript, /<details class="jlsc-detail-item"\$\{id\}>/);
  assert.match(publicScript, /target\.open = true/);
  assert.doesNotMatch(page, /jlsc-scope-table|jlsc-duty-panel|jlsc-duty-row/);
});

test("Published Constitution and governance content are opened as clickable detail sections", () => {
  assert.match(page, /href="#jlsc-constitution"/);
  assert.match(publicScript, /<details class="jlsc-governance-card" id="jlsc-\$\{escapeHtml\(item\.slug\)\}">/);
  assert.match(publicScript, /renderGovernanceDetails\(item\.table_data, item\.slug\)/);
  assert.doesNotMatch(publicScript, /<table|<thead|<tbody/);
});

test("Public documents list only issued and explicitly public controlled records", () => {
  assert.match(page, /id="documents"/);
  assert.match(page, /id="jlsc-documents-list"/);
  assert.match(publicScript, /from\("jlsc_controlled_documents"\)/);
  assert.match(publicScript, /\.eq\("is_public", true\)/);
  assert.match(publicScript, /\.eq\("lifecycle_status", "issued"\)/);
  assert.match(publicScript, /getPublicUrl\(item\.storage_path\)/);
  assert.match(publicScript, /rel="noopener noreferrer"/);
});

test("Admin upload requires an active admin and explicit public-release confirmation", () => {
  assert.match(adminScript, /Only an active JurisCraft Admin account/);
  assert.match(adminScript, /jlsc-doc-public-confirm/);
  assert.match(adminScript, /25 \* 1024 \* 1024/);
  assert.match(adminScript, /jlsc_controlled_documents"\)\.insert/);
  assert.match(adminScript, /lifecycle_status: "issued", is_public: true/);
  assert.match(adminScript, /\.remove\(\[storagePath\]\)/);
});

test("Anonymous document access is row-filtered and column-limited", () => {
  assert.match(adminMigration, /to anon, authenticated\s+using \(is_public = true and lifecycle_status = 'issued'\)/);
  assert.match(adminMigration, /revoke all privileges on table public\.jlsc_controlled_documents from anon/);
  assert.match(adminMigration, /grant select \([\s\S]*storage_path[\s\S]*\) on public\.jlsc_controlled_documents to anon/);
  assert.doesNotMatch(adminMigration, /grant select \([\s\S]*created_by[\s\S]*\) on public\.jlsc_controlled_documents to anon/);
});

test("JLSC portals are assigned and activated only through platform-Admin RPCs", () => {
  assert.match(appShell, /data-panel="jlscaccounts"/);
  assert.match(appShell, /data-panel="jlscportal"/);
  assert.match(adminScript, /jlsc_admin_create_assignment/);
  assert.match(adminScript, /jlsc_admin_decide_assignment/);
  assert.match(portalMigration, /if not private\.is_admin\(\) then raise exception 'Platform Admin authorization required'/);
  assert.match(portalMigration, /'pending'/);
  assert.match(portalMigration, /'active'/);
  assert.match(portalMigration, /notifications\(owner_id,type,title,body,severity/);
});

test("Portal documents use a private bucket and require a matching active assignment", () => {
  assert.match(portalMigration, /'jlsc-private-documents', 'jlsc-private-documents', false/);
  assert.match(portalMigration, /r\.user_id=auth\.uid\(\) and r\.status='active'/);
  assert.match(portalMigration, /d\.is_public=false and d\.lifecycle_status='issued'/);
  assert.match(adminScript, /createSignedUrl\(d\.storage_path,300\)/);
  assert.match(adminScript, /jlsc_admin_notify_assignment_document/);
});
