import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_SECTIONS, mergeSections, safeHref, cleanText, hubState, isSectionShown, moveSection,
  isHexColor, clampFontSize, sanitizeTheme,
  SECTION_TEXT_KEYS, SECTION_TEXT_HAS_SUB, sanitizeSectionText,
} from "../scripts/homepage-manager.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("default section order follows the blueprint and the gallery is off by default", () => {
  const keys = mergeSections([]).map(s => s.key);
  assert.deepEqual(keys, ["hero", "audiences", "workspace", "ai_spotlight", "library_search", "updates", "cta", "gallery"]);
  assert.equal(DEFAULT_SECTIONS.find(s => s.key === "gallery").is_visible, false);
  assert.equal(DEFAULT_SECTIONS.find(s => s.key === "ai_spotlight").config.status_badge, "Live");
});

test("DB rows override visibility, order and config; unknown keys are ignored", () => {
  const merged = mergeSections([
    { section_key: "cta", is_visible: true, sort_order: 5, config: {} },
    { section_key: "audiences", is_visible: false, sort_order: 20, config: {} },
    { section_key: "ai_spotlight", is_visible: true, sort_order: 40, config: { status_badge: "Beta" } },
    { section_key: "not_a_section", is_visible: true, sort_order: 1, config: {} },
  ]);
  assert.equal(merged[0].key, "cta");
  assert.equal(merged.find(s => s.key === "audiences").is_visible, false);
  assert.equal(merged.find(s => s.key === "ai_spotlight").config.status_badge, "Beta");
  assert.equal(merged.length, DEFAULT_SECTIONS.length);
});

test("auto-hide rule: empty tabs drop out, and the hub disappears when all four are empty", () => {
  assert.deepEqual(hubState({ blog: 2, articles: 0, events: 0, notices: 1 }).tabs, ["blog", "notices"]);
  const none = hubState({ blog: 0, articles: 0, events: 0, notices: 0 });
  assert.equal(none.hasContent, false);
  const updates = { key: "updates", is_visible: true };
  assert.equal(isSectionShown(updates, none), false);
  assert.equal(isSectionShown(updates, hubState(null)), false, "hidden until counts are known");
  assert.equal(isSectionShown(updates, hubState({ blog: 1, articles: 0, events: 0, notices: 0 })), true);
  assert.equal(isSectionShown({ ...updates, is_visible: false }, hubState({ blog: 1 })), false, "admin toggle still wins");
});

test("CTA links reject javascript: and protocol-relative URLs", () => {
  assert.equal(safeHref("/signup"), "/signup");
  assert.equal(safeHref("#research"), "#research");
  assert.equal(safeHref("https://example.com/x"), "https://example.com/x");
  assert.equal(safeHref("javascript:alert(1)"), "");
  assert.equal(safeHref("//evil.example"), "");
  assert.equal(safeHref("data:text/html,x"), "");
  assert.equal(cleanText("  a\n\tb  ", 10), "a b");
});

test("moveSection swaps neighbours and renumbers sort_order", () => {
  const list = mergeSections([]);
  const moved = moveSection(list, "cta", -1);
  assert.deepEqual(moved.slice(5, 7).map(s => s.key), ["cta", "updates"]);
  assert.deepEqual(moved.map(s => s.sort_order), [10, 20, 30, 40, 50, 60, 70, 80]);
  assert.equal(moveSection(list, "hero", -1)[0].key, "hero");
});

test("index.html carries every blueprint section, in blueprint order, with one tabbed updates hub", () => {
  const html = read("index.html");
  const order = ["hero", "audiences", "workspace", "ai_spotlight", "library_search", "updates", "cta"]
    .map(k => html.indexOf(`data-hp-section="${k}"`));
  assert.ok(order.every(i => i > 0), "all sections present");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "document order matches blueprint");
  for (const k of ["blog", "articles", "events", "notices"]) {
    assert.match(html, new RegExp(`data-hp-tab="${k}"`));
    assert.match(html, new RegExp(`data-hp-panel="${k}"`));
  }
  assert.doesNotMatch(html, /id="blog"|id="articles"|id="events"|id="notices"/, "no stacked blocks remain");
  assert.match(html, /Browse all Acts &amp; statutes →/);
  for (const label of ["Constitution", "Federal Acts", "Provincial Acts", "Case Law"]) assert.ok(html.includes(`>${label}</a>`), label);
  assert.match(html, /Verified or Flagged/);
});

test("public visitors never see 'will appear here' placeholders (source and built bundle)", () => {
  for (const f of ["scripts/app-main.js", "scripts/app-bundle.js"]) {
    const src = read(f);
    const fn = src.slice(src.indexOf("async function loadPublicPubSection"), src.indexOf("async function jcOpenPublicArticle"));
    assert.ok(fn.length > 200, f);
    assert.doesNotMatch(fn, /empty-box/, f);
    assert.match(fn, /published_at", "is", null/, f + " filters to published rows");
    assert.match(src, /jc:publications-loaded/, f);
    assert.match(src, /data-sspanel="homeman"/, f);
    assert.match(src, /window\.jcSupabaseClient = supabase/, f);
  }
});

test("migration is additive, RLS-protected and seeds the blueprint", () => {
  const sql = read("supabase/migrations/20261218090000_homepage_sections_manager.sql");
  assert.match(sql, /create table if not exists public\.homepage_sections/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /for select to anon, authenticated using \(true\)/);
  assert.equal((sql.match(/private\.is_admin\(\)/g) || []).length >= 4, true);
  assert.match(sql, /on conflict \(section_key\) do nothing/);
  assert.doesNotMatch(sql, /drop table|truncate|delete from/i);
});

test("Fix #2 — isHexColor accepts only #rgb / #rrggbb", () => {
  assert.equal(isHexColor("#2F6F62"), true);
  assert.equal(isHexColor("#fff"), true);
  assert.equal(isHexColor("red"), false);
  assert.equal(isHexColor("javascript:alert(1)"), false);
  assert.equal(isHexColor(""), false);
});

test("Fix #2 — clampFontSize clamps to each field's bounds and blanks invalid input", () => {
  assert.equal(clampFontSize("200", "fs_hero"), "72");
  assert.equal(clampFontSize("1", "fs_hero"), "28");
  assert.equal(clampFontSize("40", "fs_hero"), "40");
  assert.equal(clampFontSize("not-a-number", "fs_body"), "");
  assert.equal(clampFontSize("", "fs_body"), "");
});

test("Fix #2 — sanitizeTheme drops invalid colors/sizes rather than guessing a value", () => {
  const out = sanitizeTheme({ accent: "#112233", surface: "nope", ink_head: "", fs_hero: "999", fs_body: "15" });
  assert.equal(out.accent, "#112233");
  assert.equal(out.surface, "");
  assert.equal(out.ink_head, "");
  assert.equal(out.fs_hero, "72");
  assert.equal(out.fs_body, "15");
});

test("Home Page — sanitizeSectionText cleans and length-limits, blank stays blank (safe default)", () => {
  const out = sanitizeSectionText({ eyebrow: "  Updates  ", heading: "A".repeat(500), sub: "" });
  assert.equal(out.eyebrow, "Updates");
  assert.equal(out.heading.length, 160);
  assert.equal(out.sub, "");
  assert.deepEqual(sanitizeSectionText(undefined), { eyebrow: "", heading: "", sub: "" });
});

test("Home Page — every SECTION_TEXT_KEYS entry has a matching data-hp-heading hook in index.html, and only cta has a data-hp-sub hook", () => {
  const html = read("index.html");
  for (const key of SECTION_TEXT_KEYS) {
    assert.ok(html.includes(`data-hp-heading="${key}"`), `missing data-hp-heading for ${key}`);
  }
  assert.ok(html.includes('data-hp-sub="cta"'));
  assert.equal(Object.keys(SECTION_TEXT_HAS_SUB).join(","), "cta");
  // "hero" and "audiences" are deliberately excluded (own full field set / no single heading).
  assert.ok(!SECTION_TEXT_KEYS.includes("hero"));
  assert.ok(!SECTION_TEXT_KEYS.includes("audiences"));
});

test("Home Page — the Site Settings nav exposes a dedicated, renamed 'Home Page' tab ahead of the other content tabs", () => {
  const html = read("scripts/app-main.js");
  const navMatch = html.match(/<nav class="ss-sidenav"[\s\S]*?<\/nav>/);
  assert.ok(navMatch, "ss-sidenav block not found");
  const nav = navMatch[0];
  assert.ok(nav.includes('data-sstab="homeman"'));
  assert.ok(nav.includes(">Home Page<"));
  // Must appear before "Homepage Content" (data-sstab="homepage") and well before
  // the tail-end tabs, satisfying "a clear Home Page entry ... show before" the rest.
  assert.ok(nav.indexOf('data-sstab="homeman"') < nav.indexOf('data-sstab="homepage"'));
});
