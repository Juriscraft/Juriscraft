import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  findTeamByRoute,
  isSafeTeamSlug,
  slugifyTeam,
  teamParentOptions,
  teamRoutePath,
  topLevelTeams,
  validateTeamDraft,
  verifiedBadgeColor,
} from "../scripts/team-directory-utils.js";
import { applyPageSectionRows, cleanPageCopy, SITE_PAGE_HOOKS } from "../scripts/site-page-content.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const teams = [
  { id: "found", name: "Founding Team", slug: "founding-team", parent_team_id: null },
  { id: "core", name: "Core Legal Research", slug: "core-legal-research", parent_team_id: null },
  { id: "chapter", name: "Lahore Chapter", slug: "lahore-chapter", parent_team_id: "core" },
  { id: "province", name: "Punjab Council", slug: "punjab-council", parent_team_id: null },
];

test("team slugs are normalized and strictly validated", () => {
  assert.equal(slugifyTeam("Lahore Chapter / West"), "lahore-chapter-west");
  assert.equal(isSafeTeamSlug("lahore-chapter"), true);
  assert.equal(isSafeTeamSlug("../admin"), false);
  assert.equal(isSafeTeamSlug("two--hyphens"), false);
});

test("core parent options and route resolution enforce a single chapter tier", () => {
  assert.deepEqual(topLevelTeams(teams).map((team) => team.id), ["found", "core", "province"]);
  assert.deepEqual(teamParentOptions(teams).map((team) => team.id), ["core"]);
  assert.equal(teamRoutePath(teams[2], teams), "/teams/core-legal-research/lahore-chapter");
  assert.equal(teamRoutePath(teams[3], teams), "/teams/punjab-council");
  assert.equal(findTeamByRoute(teams, { teamSlug: "punjab-council" })?.id, "province");
  assert.equal(findTeamByRoute(teams, { teamSlug: "lahore-chapter" }), null, "a child cannot masquerade as a root route");
  assert.equal(findTeamByRoute(teams, { parentSlug: "core-legal-research", teamSlug: "lahore-chapter" })?.id, "chapter");
  assert.equal(findTeamByRoute(teams, { parentSlug: "punjab-council", teamSlug: "lahore-chapter" }), null);
});

test("admin input rejects duplicate slugs and non-Core parents", () => {
  const base = { name: "New Chapter", slug: "new-chapter", title: "", description: "", parent_team_id: "core" };
  assert.equal(validateTeamDraft(base, teams), "");
  assert.match(validateTeamDraft({ ...base, slug: "punjab-council" }, teams), /already in use/);
  assert.match(validateTeamDraft({ ...base, parent_team_id: "province" }, teams), /top-level Core Team/);
  assert.equal(validateTeamDraft({ ...base, parent_team_id: "" }, teams), "", "top-level Teams remain creatable");
});

test("Founder verification stays red while other verified roles remain blue", () => {
  assert.equal(verifiedBadgeColor("Founder"), "#d92d20");
  assert.equal(verifiedBadgeColor("Co-Founder"), "#1877f2");
  assert.equal(verifiedBadgeColor("Council Member"), "#1877f2");
  const renderer = read("scripts/my-teams.js");
  assert.match(renderer, /\/\^founder\$\/i/);
  assert.match(renderer, /replace\('#1877f2', '#d92d20'\)/);
});

test("page copy is applied only through fixed fields using textContent", () => {
  assert.deepEqual(SITE_PAGE_HOOKS["my-teams"], ["hero", "directory-heading"]);
  assert.deepEqual(SITE_PAGE_HOOKS["law-students-councils"], ["hero"]);
  assert.equal(cleanPageCopy("x\u0000y", 10), "xy");
  assert.equal(cleanPageCopy("abcdefgh", 5), "abcde");

  const fields = new Map(["eyebrow", "heading", "body"].map((field) => [field, { textContent: "default" }]));
  const section = {
    hidden: false,
    getAttribute: (name) => name === "data-site-section" ? "hero" : null,
    querySelector: (selector) => fields.get(selector.match(/data-site-field="([^"]+)"/)?.[1]) || null,
  };
  const doc = { querySelectorAll: (selector) => selector === "[data-site-section]" ? [section] : [] };
  const attackText = "<img src=x onerror=alert(1)>";
  applyPageSectionRows(doc, "my-teams", [{ section_key: "hero", is_visible: true, eyebrow: "Team", heading: attackText, body: "Copy" }]);
  assert.equal(section.hidden, false);
  assert.equal(fields.get("heading").textContent, attackText, "markup remains literal text");
  assert.equal(fields.get("heading").innerHTML, undefined, "the renderer never writes HTML");
  applyPageSectionRows(doc, "my-teams", []);
  assert.equal(section.hidden, true, "missing/hidden sections disappear after successful read");
});

test("Task 2 migration remains additive, approval-aware and isolated from storage/approval trigger internals", () => {
  const sql = read("supabase/migrations/20261226130000_task2_team_hierarchy_page_control.sql");
  assert.match(sql, /add column if not exists parent_team_id uuid references public\.site_teams\(id\) on delete restrict/i);
  assert.match(sql, /set review_status = case when is_published then 'approved' else 'draft' end\s+where review_status is null/i);
  assert.match(sql, /as restrictive\s+for select to anon, authenticated/i);
  assert.match(sql, /is_published = true and review_status = 'approved'/i);
  assert.match(sql, /primary key \(page_key, section_key\)/i);
  assert.match(sql, /on conflict \(page_key, section_key\) do nothing/i);
  assert.match(sql, /on conflict \(slug\) do nothing/i);
  assert.doesNotMatch(sql, /drop\s+(table|column|policy|trigger)|alter\s+table[^;]*drop/i);
  assert.doesNotMatch(sql, /jc_prepublish_gate|student-photos|storage\.buckets/i);
  assert.doesNotMatch(sql, /Associations/i);
});

test("route config and public markup retain clean paths and the protected footer", () => {
  const config = JSON.parse(read("vercel.json"));
  const rewriteSources = config.rewrites.map((route) => route.source);
  assert.ok(rewriteSources.includes("/teams/:teamSlug"));
  assert.ok(rewriteSources.includes("/teams/:parentSlug/:chapterSlug"));
  assert.ok(rewriteSources.includes("/admin-site-content"));
  const teamsHtml = read("my-teams.html");
  assert.match(read("admin-site-content.html"), /id="admin-feedback" class="admin-feedback" role="status" aria-live="polite"/);
  assert.match(read("scripts/admin-site-content.js"), /setMessage\(adminFeedback, successMessage\)/);
  assert.match(teamsHtml, /class="my-teams-footer"/);
  assert.match(teamsHtml, /id="team-chapter-nav"/);
  assert.match(teamsHtml, /data-site-page="my-teams"/);
  assert.match(read("law-students-councils.html"), /data-site-page="law-students-councils"/);
  assert.match(read("scripts/public-nav.js"), /href="\/teams\/central-cabinet">Central Cabinet/);
});

test("jtmSave() and all ten office-detail source files remain untouched", () => {
  const baseline = execFileSync("git", ["show", "origin/main:scripts/app-main.js"], { encoding: "utf8" });
  const current = read("scripts/app-main.js");
  const extract = (source) => source.slice(source.indexOf("async function jtmSave()"), source.indexOf("async function jtmSetPublished("));
  assert.equal(extract(current), extract(baseline));
  const officeFiles = execFileSync("git", ["ls-files", "jlsc/offices"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  assert.equal(officeFiles.length, 10);
  const changed = execFileSync("git", ["diff", "--name-only", "origin/main"], { encoding: "utf8" });
  assert.equal(changed.split("\n").some((path) => path.startsWith("jlsc/offices/")), false);
});
