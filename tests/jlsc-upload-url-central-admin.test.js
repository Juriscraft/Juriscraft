import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20261212140000_jlsc_upload_url_central_cabinet_authority.sql", "utf8");
const urlFix = fs.readFileSync("supabase/migrations/20261212143000_correct_jlsc_public_url_pattern.sql", "utf8");
const adminSource = fs.readFileSync("scripts/app-main.js", "utf8");
const publicSource = fs.readFileSync("scripts/jls-councils.js", "utf8");

test("Public JLSC document URLs are persisted and constrained to the project governance bucket", () => {
  assert.match(migration, /add column if not exists public_url text/);
  assert.match(urlFix, /uvldpkeomlzzhivfvkef\[\.\]supabase\[\.\]co\/storage\/v1\/object\/public\/site-assets\/jlsc\/governance\//);
  assert.match(migration, /grant select \(public_url\) on public\.jlsc_controlled_documents to anon, authenticated/);
  assert.match(adminSource, /public_url: publicUrl/);
  assert.match(adminSource, /id,document_type,title,file_name,mime_type,file_size_bytes,storage_path,public_url,lifecycle_status,is_public,issued_at/);
  assert.match(publicSource, /storage_path,public_url,issued_at/);
  assert.match(publicSource, /item\.public_url \|\| supabase\.storage\.from\("site-assets"\)\.getPublicUrl/);
});

test("Admin appointment selector separates Central Cabinet offices from scoped local roles", () => {
  assert.match(adminSource, /id="jlsc-admin-scope"/);
  assert.match(adminSource, /Central Cabinet/);
  assert.match(adminSource, /jlscCentralDesignations/);
  assert.match(adminSource, /u\.unit_level === "national" && u\.slug === "pakistan"/);
  assert.match(adminSource, /u\.unit_level !== "national"/);
  assert.match(adminSource, /p_starts_at:starts,p_ends_at:ends/);
});

test("Database rejects central designations outside the approved National Council", () => {
  assert.match(migration, /v_code ~ '\^JLSC-\(0\[1-9\]\|10\)\$'/);
  assert.match(migration, /slug = 'pakistan'[\s\S]*unit_level = 'national'[\s\S]*status = 'approved'/);
  assert.match(migration, /Central Cabinet offices must be assigned to the approved National Council/);
  assert.match(migration, /when 'JLSC-02' then 'Senior National Vice President'/);
});

test("Central Cabinet appointment remains pending until a separate Admin approval", () => {
  assert.match(migration, /private\.is_admin\(\)/);
  assert.match(migration, /values\s*\(\s*p_user_id,[\s\S]*'pending'/);
  assert.match(migration, /separate Admin approval/);
  assert.match(adminSource, /Create pending appointment/);
  assert.match(adminSource, /Approve \/ activate/);
});

const rpcPermissions = fs.readFileSync("supabase/migrations/20261212150000_restrict_jlsc_admin_rpc_execution.sql", "utf8");

test("JLSC Admin RPCs require an authenticated session", () => {
  assert.match(rpcPermissions, /revoke execute on function public\.jlsc_admin_create_assignment\([\s\S]*?from public, anon/i);
  assert.match(rpcPermissions, /grant execute on function public\.jlsc_admin_create_assignment\([\s\S]*?to authenticated/i);
  assert.match(rpcPermissions, /revoke execute on function public\.jlsc_admin_decide_assignment\([\s\S]*?from public, anon/i);
  assert.match(rpcPermissions, /revoke execute on function public\.jlsc_admin_notify_assignment_document\([\s\S]*?from public, anon/i);
  assert.match(rpcPermissions, /revoke execute on function public\.jlsc_is_admin_or_coordinator\(\) from public, anon/i);
});
