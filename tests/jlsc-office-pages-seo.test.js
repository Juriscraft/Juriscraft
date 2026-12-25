import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const offices = JSON.parse(fs.readFileSync("data/jlsc-national-offices.json", "utf8"));
const cabinet = fs.readFileSync("law-students-councils.html", "utf8");
const directory = fs.readFileSync("central-cabinet.html", "utf8");
const vercel = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
const sitemap = fs.readFileSync("sitemap.xml", "utf8");
const updater = fs.readFileSync("scripts/jlsc-office-detail.js", "utf8");
const origin = "https://juriscraftpakistan.com";

test("source data contains exactly the eleven National Cabinet offices required by Article III of the Constitution", () => {
  assert.equal(offices.length, 11);
  assert.deepEqual(offices.map((office) => office.number), ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"]);
  assert.equal(new Set(offices.map((office) => office.slug)).size, 11);
});

test("every designation has its own static, indexable detail page with complete SEO metadata", () => {
  const titles = new Set();
  for (const office of offices) {
    const html = fs.readFileSync(`jlsc/offices/${office.slug}.html`, "utf8");
    const canonical = `${origin}/jlsc/${office.slug}`;
    assert.match(cabinet, new RegExp(`href="/jlsc/${office.slug}"`), `${office.title} must link from the cabinet`);
    assert.ok(html.includes(`<title>${office.seoTitle.replaceAll("&", "&amp;")}</title>`));
    assert.ok(office.seoTitle.length >= 30 && office.seoTitle.length <= 60, `${office.title} title should be 30–60 characters`);
    assert.ok(office.description.length >= 50 && office.description.length <= 160, `${office.title} description should be 50–160 characters`);
    assert.ok(!titles.has(office.seoTitle), "SEO titles must be unique");
    titles.add(office.seoTitle);
    assert.ok(office.keywords.length >= 3 && office.keywords.length <= 8);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}">`));
    assert.ok(html.includes(`<meta property="og:url" content="${canonical}">`));
    assert.match(html, /<meta property="og:type" content="article">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/juriscraftpakistan\.com\/icons\/og-image\.png">/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(html, /<meta name="twitter:title"/);
    assert.match(html, /<meta name="twitter:description"/);
    assert.match(html, /<meta name="twitter:image"/);
    assert.match(html, /<meta name="robots" content="index, follow/);
    assert.match(html, /application\/ld\+json/);
    const jsonLdText = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const jsonLd = JSON.parse(jsonLdText || "null");
    assert.ok(jsonLd?.["@graph"]?.some((entry) => entry["@type"] === "WebPage"));
    assert.ok(jsonLd?.["@graph"]?.some((entry) => entry["@type"] === "BreadcrumbList"));
    assert.ok(html.includes(office.title));
    assert.ok(html.includes(office.duties.split(";")[0]));
    assert.match(html, /<h1>/);
    assert.match(html, /Return to the Central Cabinet directory/);
    assert.match(html, /Related national offices/);
    assert.match(html, /JLSC designation is not a platform role/);
    assert.match(html, /Current public office-holder/);
    assert.match(html, /No public profile is published for this office/);
    assert.match(html, /Student portal records, account identifiers, private contact details and review materials remain in authenticated systems/);
  }
});

test("Central Cabinet has a distinct, indexable directory page with role links and publication-safe profile states", () => {
  const canonical = `${origin}/central-cabinet`;
  assert.match(directory, /<title>JLSC Central Cabinet Directory \| Pakistan<\/title>/);
  assert.ok(directory.includes(`<link rel="canonical" href="${canonical}">`));
  assert.ok(directory.includes(`<meta property="og:url" content="${canonical}">`));
  assert.match(directory, /<meta name="robots" content="index, follow/);
  assert.match(directory, /<meta name="description" content=".{50,160}">/);
  assert.match(directory, /Central Cabinet directory/);
  assert.match(directory, /separately approved and published/);
  assert.match(directory, /Portal account identifiers, private student records and internal review notes/);
  for (const office of offices) {
    assert.ok(directory.includes(`href="/jlsc/${office.slug}"`), `${office.title} must link to its office page`);
    assert.ok(directory.includes(office.title), `${office.title} must be visible in the directory`);
  }
  const itemListText = directory.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  const itemListSchema = JSON.parse(itemListText || "null");
  assert.ok(itemListSchema?.["@graph"]?.some((entry) => entry["@type"] === "ItemList" && entry.numberOfItems === 11));
  assert.ok(vercel.rewrites.some((item) => item.source === "/central-cabinet" && item.destination === "/central-cabinet.html"));
  assert.ok(sitemap.includes(`<loc>${canonical}</loc>`));
  assert.ok(cabinet.includes('href="/central-cabinet"'));
});

test("every office slug routes to a static page and appears in the XML sitemap", () => {
  for (const office of offices) {
    const route = `/jlsc/${office.slug}`;
    assert.ok(vercel.rewrites.some((item) => item.source === route && item.destination === `/jlsc/offices/${office.slug}.html`), route);
    assert.ok(sitemap.includes(`<loc>${origin}${route}</loc>`), `sitemap missing ${route}`);
  }
  assert.ok(sitemap.includes(`<loc>${origin}/law-students-councils</loc>`));
  assert.ok(!vercel.rewrites.some((item) => item.source === "/jlsc/:slug*"));
});

test("detail pages refresh only the matching currently published public duty row", () => {
  assert.match(updater, /\.from\("jlsc_governance_content"\)/);
  assert.match(updater, /\.eq\("slug", "office-duties"\)/);
  assert.match(updater, /\.eq\("status", "published"\)/);
  assert.match(updater, /\.eq\("is_public", true\)/);
  assert.match(updater, /entry\?\.office === officeTitle/);
  assert.match(updater, /item\.textContent = point/);
  assert.match(updater, /replaceChildren/);
  assert.match(updater, /crawler-visible page snapshot remains available/);
});
