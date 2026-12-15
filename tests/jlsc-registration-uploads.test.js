import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const form = read("../jlsc-registration.html");
const applicant = read("../scripts/jlsc-registration.js");
const admin = read("../scripts/jlsc-registration-admin.js");
const styles = read("../styles/jlsc-registration.css");
const migration = read("../supabase/migrations/20261214210100_jlsc_applicant_document_uploads.sql");
const publicBundle = read("../scripts/jlsc-registration.bundle.js");
const adminBundle = read("../scripts/app-bundle.js");

test("public JLSC registration provides the requested applicant upload fields and portfolio details", () => {
  assert.match(form, /id="jlsc-cv-file"[^>]+accept="[^"]*\.pdf[^\"]*\.doc[^\"]*\.docx/);
  assert.match(form, /id="jlsc-certificates-files"[^>]+multiple[^>]+accept="[^"]*\.jpg[^\"]*\.png[^\"]*\.webp/);
  assert.match(form, /id="jlsc-project-files"[^>]+multiple/);
  assert.match(form, /name="project_link" type="url"/);
  assert.match(form, /name="project_description"/);
  assert.match(form, /id="jlsc-upload-progress"/);
});

test("applicant uploads validate extensions and sizes and report real upload progress", () => {
  assert.match(applicant, /function validateGroup\(/);
  assert.match(applicant, /TOTAL_UPLOAD_LIMIT = 50 \* MIB/);
  assert.match(applicant, /event\.lengthComputable/);
  assert.match(applicant, /xhr\.upload\.addEventListener\("progress"/);
  assert.match(applicant, /jlsc_registration_attach_documents/);
});

test("public recruitment poster renders persisted image and structured recruitment copy", () => {
  assert.match(form, /class="[^"]*jlsc-registration-intro-layout/);
  assert.match(form, /src="\/scripts\/jlsc-registration\.bundle\.js"/);
  assert.match(applicant, /select\("title,subtitle,storage_path,image_url,alt_text,is_active"\)/);
  assert.match(applicant, /getPublicUrl\(storagePath\)/);
  assert.match(applicant, /jlsc-banner-media/);
  assert.match(applicant, /ADVERTISEMENT \/ RECRUITMENT/);
  assert.match(applicant, /National Leadership Team Recruitment — JurisCraft Pakistan Law Students Council/);
  assert.match(applicant, /Applications are invited for the JurisCraft Pakistan Law Students Council/);
  assert.match(publicBundle, /jlsc-banner-media/);
  assert.match(styles, /width:100%;height:auto;max-width:100%;object-fit:contain;border-radius:12px/);
});

test("registration dropdowns are limited to active admin-enabled election positions", () => {
  assert.match(applicant, /functions\.invoke\(ELECTION_FUNCTION, \{ body: \{ action: "bootstrap" \} \}\)/);
  assert.match(applicant, /stage\.status === "open" && stage\.can_apply === true/);
  assert.match(applicant, /activeRecruitment\.positions\.includes\(payload\.applied_position\)/);
  assert.match(applicant, /activeRecruitment = \{ tiers: \["nationwide"\], positions \}/);
  assert.match(applicant, /Deadline:/);
  assert.match(form, /id="jlsc-recruitment-timing"/);
});

test("admin poster save persists the public URL and active visibility state", () => {
  assert.match(admin, /select\("title,subtitle,storage_path,image_url,alt_text,is_active"\)/);
  assert.match(admin, /getPublicUrl\(path\)\.data\?\.publicUrl/);
  assert.match(admin, /is_active: \$\("#jlsc-reg-banner-active"\)\.checked/);
  assert.match(admin, /image_url: imageUrl/);
  assert.match(admin, /up to 30 MB/);
  assert.match(admin, /file\.size > 30 \* 1024 \* 1024/);
});

test("storage migration keeps applicant files private and scopes upload paths by owner and submission", () => {
  assert.match(migration, /'jlsc-applicant-documents',[\s\S]*?false/);
  assert.match(migration, /bucket_id = 'jlsc-applicant-documents'/);
  assert.match(migration, /storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  assert.match(migration, /s\.id::text = \(storage\.foldername\(name\)\)\[2\]/);
  assert.match(migration, /public\.jlsc_is_admin_or_coordinator\(\)/);
  assert.match(migration, /create or replace function public\.jlsc_registration_attach_documents/);
  assert.match(migration, /revoke insert on public\.jlsc_registration_submissions from authenticated/);
  assert.match(migration, /grant insert \([\s\S]*?project_description[\s\S]*?\) on public\.jlsc_registration_submissions/);
});

test("Admin review signs private documents on demand and the rebuilt app bundle includes the controls", () => {
  assert.match(admin, /createSignedUrl\(path, 300\)/);
  assert.match(admin, /View \/ Download CV/);
  assert.match(admin, /certificates_files/);
  assert.match(admin, /projects_files/);
  assert.match(adminBundle, /jlsc-reg-document-open/);
  assert.match(adminBundle, /createSignedUrl\(path, 300\)/);
});
