import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const migration = read("supabase/migrations/20261212192153_jlsc_cabinet_elections_20261212160000.sql");
const edge = read("supabase/functions/jlsc-cabinet-elections/index.ts");
const publicPage = read("central-cabinet-elections.html");
const publicScript = read("scripts/jlsc-cabinet-elections.js");
const adminScript = read("scripts/jlsc-cabinet-admin.js");
const terms = read("central-cabinet-terms.html");
const privacy = read("privacy.html");
const vercel = read("vercel.json");
const sitemap = read("sitemap.xml");
const dashboard = read("index.html");
const publicDirectory = read("central-cabinet.html");
const geography = read("law-students-councils.html");
const directoryGenerator = read("scripts/build-jlsc-office-pages.mjs");

test("Central Cabinet phases seed President and Senior VP first, then announce separate offices", () => {
  assert.match(migration, /president-and-vice-president/);
  assert.match(migration, /\["National President","Senior National Vice President"\]/);
  assert.match(migration, /'announced'/);
  assert.match(migration, /'general-secretary'/);
  assert.match(publicScript, /Each office is selected separately/);
});

test("Application and audit records are private behind RLS and service-role-only access", () => {
  for (const table of ["jlsc_cabinet_election_stages", "jlsc_cabinet_election_applications", "jlsc_cabinet_election_events"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(migration, new RegExp(`revoke all on public\\.${table} from anon, authenticated`));
    assert.match(migration, new RegExp(`grant all on public\\.${table} to service_role`));
  }
  assert.match(edge, /profile\?\.role !== "admin" \|\| profile\?\.is_blocked/);
  assert.match(edge, /auth\.getUser\(token\)/);
});

test("Public application enforces open phase, approved district hierarchy, terms, and fail-closed CAPTCHA", () => {
  assert.match(edge, /stage\.status !== "open"/);
  assert.match(edge, /body\.accept_terms !== true/);
  assert.match(edge, /district\.unit_level !== "district"/);
  assert.match(edge, /does not belong to the selected province or territory/);
  assert.match(edge, /if \(!TURNSTILE_SITE_KEY \|\| !TURNSTILE_SECRET_KEY\) fail/);
  assert.match(edge, /!result\.hostname \|\| !ALLOWED_HOSTS\.has\(result\.hostname\)/);
  assert.match(edge, /captcha_token/);
  assert.match(publicPage, /name="full_name"/);
  assert.match(publicPage, /name="email"/);
  assert.match(publicPage, /name="province_unit_id"/);
  assert.match(publicPage, /name="district_unit_id"/);
  assert.match(publicPage, /name="city"/);
  assert.match(publicPage, /id="election-terms" type="checkbox" required/);
  assert.match(publicPage, /id="jlsc-turnstile"/);
});

test("Admin cannot open later phases out of order or have multiple active phases", () => {
  assert.match(edge, /Close or complete the currently open phase/);
  assert.match(edge, /Complete every earlier phase before opening this later phase/);
  assert.match(edge, /hasSelectableDistrict\(\)/);
  assert.match(edge, /Approve at least one public district under an approved province or territory/);
  assert.match(edge, /can_apply: stage\.status === "open"/);
  assert.match(migration, /jlsc_cabinet_only_one_open_phase_idx/);
});

test("Admin decision is server-validated, single-select constrained, paginated, and export is formula-safe", () => {
  assert.match(migration, /where status = 'selected'/);
  assert.match(edge, /admin_review_application/);
  assert.match(edge, /Another applicant is already selected for this office in this phase/);
  assert.match(adminScript, /admin_list_applications.*limit: 200, offset: applicationOffset/);
  assert.match(adminScript, /jlsc-election-app-more/);
  assert.match(adminScript, /admin_export_applications/);
  assert.match(edge, /Number\.isSafeInteger\(requestedOffset\)/);
  assert.doesNotMatch(edge, /Math\.min\(10000, Number\(body\.offset\)/);
  assert.match(adminScript, /\[\\s\\u0000-\\u001f\]\*\[=\+@-\]/);
});

test("Public routes, directory entry points, Control Panel wording, terms and privacy disclosure are connected", () => {
  assert.match(vercel, /"source": "\/central-cabinet-elections"/);
  assert.match(vercel, /"source": "\/central-cabinet-terms"/);
  assert.match(sitemap, /<loc>https:\/\/juriscraft\.vercel\.app\/central-cabinet-elections<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/juriscraft\.vercel\.app\/central-cabinet-terms<\/loc>/);
  assert.match(publicDirectory, /href="\/central-cabinet-elections"/);
  assert.match(directoryGenerator, /href="\/central-cabinet-elections"/);
  assert.match(publicPage, /property="og:title" content="JLSC Central Cabinet Elections &amp; Applications"/);
  assert.match(geography, /Control Panel/);
  assert.match(terms, /non-profit/);
  assert.match(terms, /Constitution is being developed/);
  assert.match(terms, /Office duties and conduct/);
  assert.match(privacy, /JLSC Central Cabinet applications/);
  assert.match(dashboard, /jlsc-cabinet-elections\.css/);
});
