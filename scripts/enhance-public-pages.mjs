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
  html = addMeta(html, "twitter:card", "summary_large_image");
  html = addMeta(html, "twitter:title", title);
  html = addMeta(html, "twitter:description", description);
  html = addMeta(html, "twitter:url", url);
  if (!/<link\b[^>]*\srel=["']canonical["']/i.test(html)) html = html.replace("</head>", `  <link rel="canonical" href="${url}">\n</head>`);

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
  const graph = [{ "@type": "Organization", name: "Juris Craft Pakistan", url: `${site}/`, areaServed: "Pakistan" }, { "@type": "WebPage", name: shortName, url, description, inLanguage: ["en-PK", "ur-PK"] }, { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Juris Craft Pakistan", item: `${site}/` }, { "@type": "ListItem", position: 2, name: breadcrumbName, item: url }] }];
  if (hasFaqContent) graph.push({ "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "What is this Juris Craft Pakistan page?", acceptedAnswer: { "@type": "Answer", text: answer } }] });
  if (!html.includes('id="jc-enhanced-seo"')) html = html.replace("</head>", `  <script id="jc-enhanced-seo" type="application/ld+json">${json({ "@context": "https://schema.org", "@graph": graph })}</script>\n</head>`);
  await writeFile(file, html);
}
console.log(`Enhanced ${pageFiles.length} public HTML files.`);
