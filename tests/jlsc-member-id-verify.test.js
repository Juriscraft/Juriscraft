import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const main = readFileSync(new URL("../scripts/app-main.js", import.meta.url), "utf8");
const sql = readFileSync(new URL("../supabase/security/jlsc-member-id-registry.sql", import.meta.url), "utf8");
const guide = readFileSync(new URL("../JLSC-MEMBER-PORTAL-PROVISIONING.md", import.meta.url), "utf8");

test("verify keeps student-ID and certificate RPCs first and unchanged", () => {
  const iStudent = main.indexOf('supabase.rpc("verify_student_id", { p_token: cleanToken })');
  const iCert = main.indexOf('supabase.rpc("verify_certificate", { p_token: cleanToken })');
  assert.ok(iStudent > -1 && iCert > -1, "existing RPC calls present and unchanged");
  // Runtime order inside renderVerify: existing lookups run first; the JLSC
  // helpers are only invoked in the `if (!rec)` fallback branch.
  const iFallback = main.indexOf("await verifyJlscDocument(cleanToken)");
  assert.ok(iFallback > iStudent && iFallback > iCert, "JLSC fallback runs only after existing checks miss");
  assert.match(main, /const jlscRec = \(await verifyJlscDocument\(cleanToken\)\) \|\| \(await verifyAnyPublicToken\(cleanToken\)\)/);
});

test("JLSC fallback tolerates missing verify_any_public_token (PGRST202)", () => {
  assert.match(main, /async function verifyAnyPublicToken\(token\)/);
  assert.match(main, /error\.code === "PGRST202"/);
  assert.match(main, /async function verifyJlscDocument\(token\)/);
});

test("revoked JLSC documents render Revoked immediately", () => {
  assert.match(main, /const revoked = status === "revoked"/);
  assert.match(main, /revoked \? "Revoked"/);
  assert.match(main, /Law Students Council \(JLSC\) Member Identity Card/);
});

test("Seat 01 SQL is reviewable-only with resolved holder and Until Revoked", () => {
  assert.match(sql, /REVIEWABLE ONLY — DO NOT AUTO-RUN/);
  assert.match(sql, /JLSC-ID-2026-001/);
  assert.match(sql, /89d6f711-ceb5-49fc-b936-16d9acc8ec37/);
  assert.match(sql, /'Until Revoked'/);
  assert.match(sql, /2026-12-26/);
  assert.match(sql, /public\.verify_any_public_token\(p_token text\)/);
  assert.match(sql, /next_jlsc_document_number\('ID'\)/);
});

test("Seats 02-10 template reserves Seat 08 vacant with root QR", () => {
  for (const n of ["002", "003", "004", "005", "006", "007", "009", "010"]) {
    assert.match(sql, new RegExp(`JLSC-ID-2026-${n}`), `card ${n} present`);
  }
  assert.doesNotMatch(sql, /'JLSC-ID-2026-008',null/, "no Seat 08 card row issued");
  assert.match(sql, /Seat 08: VACANT \/ RESERVED SPACE/);
  assert.match(guide, /https:\/\/juriscraftpakistan\.com\//);
  assert.match(guide, /pn-jlscaccounts/);
  assert.match(guide, /jlsc_role_assignments/);
});

test("guardrails: no forbidden systems touched by this wiring", () => {
  assert.doesNotMatch(main, /getPublicUrl\(["']student-photos["']\)/);
  assert.doesNotMatch(sql, /create table public\.document_registry/i);
});

test("Founder Desk wiring present with labeled controls", () => {
  assert.match(main, /jc-founder-desk/);
  assert.match(main, /Issue \/ restore card/);
  assert.match(main, /Suspend card/);
  assert.match(main, /Revoke card/);
  assert.match(main, /Inspect immutable audit log/);
  assert.match(main, /Export register CSV/);
  assert.match(main, /founder@juriscraftpakistan\.com/);
  assert.match(main, /jlsc_card_revoke/);
});

test("Founder Desk badge is honest about admin-only authorization", () => {
  assert.doesNotMatch(main, /FOUNDER ONLY/);
  assert.match(main, /ADMIN ONLY/);
  assert.match(main, /private\.is_admin\(\)/);
});

test("register loads via admin RPC with public fallback only on PGRST202", () => {
  assert.match(main, /supabase\.rpc\("jlsc_card_list_register"\)/);
  assert.match(main, /error\.code === "PGRST202"/);
  assert.match(sql, /public\.jlsc_card_list_register\(\)/);
  assert.match(sql, /revoke all on function public\.jlsc_card_list_register\(\) from public, anon/);
});

test("approve/reject edits queue follows jc_prepublish_gate sequence", () => {
  assert.match(main, /jc-founder-review-list/);
  assert.match(main, /Approve edit — publish/);
  assert.match(main, /Reject edit/);
  assert.match(main, /review_status: "approved"/);
  assert.match(main, /review_status: "rejected"/);
  assert.match(main, /pending_review/);
});

test("CSV export reloads the full live register first", () => {
  assert.match(main, /async function jcFounderExportCsv/);
  assert.match(main, /await jcFounderLoadCardRegister\(\);\s*const rows = jcFounderCardRows/);
});
