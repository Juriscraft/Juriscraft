import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

const root = process.cwd();
const site = "https://juriscraftpakistan.com";
const pageFiles = [];

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (["node_modules", ".git"].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.isFile() && entry.name.endsWith(".html")) pageFiles.push(full);
  }
}
function htmlDecode(value) { return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">"); }
function esc(value) { return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function json(value) { return JSON.stringify(value).replace(/</g, "\\u003c"); }
function labelFromPath(path) {
  const name = path.split("/").pop().replace(/\.html$/, "").replace(/[-_]+/g, " ");
  return name.split(" ").map((part) => part ? part[0].toUpperCase() + part.slice(1) : part).join(" ");
}
function pageUrl(file) {
  const rel = relative(root, file).replaceAll("\\", "/");
  return `${site}/${rel === "index.html" ? "" : rel}`;
}
function addMeta(html, name, content, attribute = "name") {
  const re = new RegExp(`<meta\\b[^>]*\\s${attribute}=["']${name}["'][^>]*>`, "i");
  return re.test(html) ? html : html.replace("</head>", `  <meta ${attribute}="${name}" content="${esc(content)}">\n</head>`);
}
function addPropertyMeta(html, property, content) {
  const re = new RegExp(`<meta\\b[^>]*\\sproperty=["']${property}["'][^>]*>`, "i");
  return re.test(html) ? html : html.replace("</head>", `  <meta property="${property}" content="${esc(content)}">\n</head>`);
}
function addLinkIfMissing(html, relValue, attrsHtml, hrefToCheck) {
  // A page can legitimately have several <link rel="icon"> tags (one per size),
  // so "already has this rel" isn't enough to decide whether to skip — we check
  // for the specific href instead, otherwise the first icon link added would
  // make every later one (32x32, 16x16, ...) get silently skipped.
  const re = new RegExp(`<link\\b[^>]*\\shref=["']${hrefToCheck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>`, "i");
  return re.test(html) ? html : html.replace("</head>", `  <link rel="${relValue}" ${attrsHtml}>\n</head>`);
}

await walk(root);
for (const file of pageFiles) {
  let html = await readFile(file, "utf8");
  if (!html.includes("<head")) {
    const contentStart = html.search(/<div\s+id=["']v-/i);
    if (contentStart >= 0) html = `<!doctype html>\n<html lang="en" dir="ltr">\n<head>\n${html.slice(0, contentStart)}</head>\n<body>\n${html.slice(contentStart)}\n</body>\n</html>`;
  }
  if (!html.includes("/styles/jc-public-nav.css")) continue;
  const rel = relative(root, file).replaceAll("\\", "/");
  const url = pageUrl(file);
  const rawTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || labelFromPath(rel);
  const title = htmlDecode(rawTitle) || "Juris Craft Pakistan";
  const descMatch = html.match(/<meta\s+name=["']description["']\s+content=(["'])([\s\S]*?)\1/i);
  const description = htmlDecode(descMatch?.[2] || "") || `${title} — a Juris Craft Pakistan resource for people, legal learning, councils, and verified public information across Pakistan.`;
  const shortName = title.split("|")[0].trim().replace(/—$/, "").trim();
  const answer = `Juris Craft Pakistan provides this ${shortName.toLowerCase()} resource for Pakistan-based legal work, learning, and council information; use the page links and published records for the current details.`;

  if (!html.includes("/styles/jc-public-theme.css")) {
    html = html.replace(/(<link[^>]+href=["'][^"']*jc-public-nav\.css[^>]*>)/i, `$1\n  <link rel="stylesheet" href="/styles/jc-public-theme.css?v=3">`);
  }
  html = addMeta(html, "description", description);
  html = addMeta(html, "author", "Juris Craft Pakistan");
  html = addMeta(html, "robots", "index,follow,max-snippet:-1,max-image-preview:large");
  html = addPropertyMeta(html, "og:type", "website");
  html = addPropertyMeta(html, "og:site_name", "Juris Craft Pakistan");
  html = addPropertyMeta(html, "og:title", title);
  html = addPropertyMeta(html, "og:description", description);
  html = addPropertyMeta(html, "og:url", url);
  // og:image / twitter:image were only ever hand-added to 3 pages (index, contact,
  // about); every other page — including desk.html, where the login screen lives —
  // had no share-preview image declared at all. That's what made WhatsApp/Facebook/
  // etc. show no logo (and sometimes raw page text) when a link to those pages was
  // sent: an unfurler with no og:image to read falls back to whatever it can scrape.
  // Reusing the same 1200x630 og-image.png those 3 pages already use.
  const ogImage = `${site}/icons/og-image.png`;
  html = addPropertyMeta(html, "og:image", ogImage);
  html = addPropertyMeta(html, "og:image:secure_url", ogImage);
  html = addPropertyMeta(html, "og:image:type", "image/png");
  html = addPropertyMeta(html, "og:image:width", "1200");
  html = addPropertyMeta(html, "og:image:height", "630");
  html = addMeta(html, "twitter:card", "summary_large_image");
  html = addMeta(html, "twitter:title", title);
  html = addMeta(html, "twitter:description", description);
  html = addMeta(html, "twitter:url", url);
  html = addMeta(html, "twitter:image", ogImage);
  if (!/<link\b[^>]*\srel=["']canonical["']/i.test(html)) html = html.replace("</head>", `  <link rel="canonical" href="${url}">\n</head>`);

  // Official favicon/logo — without these every page silently depended on the
  // browser/Googlebot falling back to /favicon.ico at the domain root, which is
  // unreliable. Declaring them explicitly is what makes the official JurisCraft
  // logo show consistently in the browser tab and next to the official domain
  // in Google search results, on every page, not just the ones that happened
  // to already have them (previously only 8 of 69 pages did).
  html = addLinkIfMissing(html, "icon", `href="/favicon.ico" sizes="any"`, "/favicon.ico");
  html = addLinkIfMissing(html, "icon", `type="image/png" sizes="32x32" href="/icons/icon-32.png"`, "/icons/icon-32.png");
  html = addLinkIfMissing(html, "icon", `type="image/png" sizes="16x16" href="/icons/icon-16.png"`, "/icons/icon-16.png");
  html = addLinkIfMissing(html, "apple-touch-icon", `sizes="180x180" href="/icons/apple-touch-icon.png"`, "/icons/apple-touch-icon.png");
  html = addLinkIfMissing(html, "manifest", `href="/manifest.json"`, "/manifest.json");

  if (!html.includes('id="jc-aeo-answer"')) {
    html = html.replace(/<body([^>]*)>/i, `<body$1>\n  <aside id="jc-aeo-answer" class="jc-aeo-answer" aria-label="Direct answer"><strong>Direct answer:</strong> ${esc(answer)}</aside>`);
  }
  const hasFaqContent = /faq|frequently asked|common questions/i.test(html);
  if (!html.includes('class="jc-footer-note"')) {
    const note = `<div class="jc-footer-note"><strong>Juris Craft Pakistan · Pakistan</strong><span>Published navigation, council notices, and verification links are kept together for clear public reference. <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a> · <a href="/law-students-councils">JurisCraft Law Students Councils</a></span></div>`;
    if (html.includes("</footer>")) html = html.replace("</footer>", `${note}\n</footer>`);
    else html = html.replace(/<\/body>/i, `<footer><div class="container jc-foot"><span>© <span class="yr"></span> Juris Craft Pakistan · Pakistan</span></div>${note}</footer>\n</body>`);
  }
  const breadcrumbName = shortName;
  // "logo" is what Google's Organization/Logo rich result actually keys off of —
  // without it, Google has no declared official logo to show next to this site's
  // results, regardless of what favicon the browser tab shows. icon-512.png is
  // reused here (already square, 512x512, served from the official domain) rather
  // than introducing a separate asset.
  const graph = [{ "@type": "Organization", name: "Juris Craft Pakistan", url: `${site}/`, logo: { "@type": "ImageObject", url: `${site}/icons/icon-512.png`, width: 512, height: 512 }, areaServed: "Pakistan" }, { "@type": "WebPage", name: shortName, url, description, inLanguage: ["en-PK", "ur-PK"] }, { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Juris Craft Pakistan", item: `${site}/` }, { "@type": "ListItem", position: 2, name: breadcrumbName, item: url }] }];
  if (hasFaqContent) graph.push({ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "What is this Juris Craft Pakistan page?", acceptedAnswer: { "@type": "Answer", text: answer } }] });
  const seoScript = `  <script id="jc-enhanced-seo" type="application/ld+json">${json({ "@context": "https://schema.org", "@graph": graph })}</script>`;
  // Regenerate (not skip-if-present): earlier runs already baked an Organization
  // block with no "logo" into 59 pages, and a plain "already has one, leave it"
  // check would keep that stale, logo-less block forever. Replacing the whole
  // <script id="jc-enhanced-seo">...</script> tag means this stays idempotent —
  // re-running the generator again later just re-derives it from the page's
  // current title/description instead of carrying old content forward.
  const existingSeoRe = /\s*<script\s+id=["']jc-enhanced-seo["'][^>]*>[\s\S]*?<\/script>/i;
  html = existingSeoRe.test(html) ? html.replace(existingSeoRe, `\n${seoScript}`) : html.replace("</head>", `${seoScript}\n</head>`);
  await writeFile(file, html);
}
console.log(`Enhanced ${pageFiles.length} public HTML files.`);
