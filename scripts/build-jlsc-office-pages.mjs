import fs from "node:fs/promises";
import offices from "../data/jlsc-national-offices.json" with { type: "json" };

const ORIGIN = "https://juriscraft.vercel.app";
const OUT = new URL("../jlsc/offices/", import.meta.url);
const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const jsonLd = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

if (offices.length !== 10) throw new Error(`Expected exactly 10 National Cabinet offices; received ${offices.length}.`);
const slugs = new Set();
const titles = new Set();
for (const office of offices) {
  if (!office.slug || !office.title || !office.seoTitle || !office.description || !office.duties || !office.accountability) {
    throw new Error(`Incomplete office metadata for designation ${office.number || "unknown"}.`);
  }
  if (slugs.has(office.slug) || titles.has(office.seoTitle)) throw new Error(`Office slug or SEO title is duplicated: ${office.slug}.`);
  slugs.add(office.slug);
  titles.add(office.seoTitle);
}
await fs.mkdir(OUT, { recursive: true });

function officePage(office) {
  const canonical = `${ORIGIN}/jlsc/${office.slug}`;
  const related = office.related.map((slug) => offices.find((item) => item.slug === slug)).filter(Boolean);
  const duties = office.duties.split(/;\s*/).filter(Boolean);
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "JurisCraft", item: `${ORIGIN}/` },
    { "@type": "ListItem", position: 2, name: "Law Students Councils", item: `${ORIGIN}/law-students-councils` },
    { "@type": "ListItem", position: 3, name: "National Cabinet", item: `${ORIGIN}/law-students-councils#cabinet` },
    { "@type": "ListItem", position: 4, name: office.title, item: canonical },
  ];
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization", "@id": `${ORIGIN}/#jlsc`, "name": "JurisCraft Law Students Councils (JLSC)",
        "url": `${ORIGIN}/law-students-councils`, "parentOrganization": { "@type": "Organization", "name": "JurisCraft AI", "url": ORIGIN },
        "areaServed": { "@type": "Country", "name": "Pakistan" },
      },
      {
        "@type": "WebPage", "@id": `${canonical}#webpage`, "url": canonical, "name": office.seoTitle,
        "description": office.description, "inLanguage": "en-PK", "isPartOf": { "@type": "WebSite", "name": "JurisCraft AI", "url": ORIGIN },
        "about": { "@type": "DefinedTerm", "name": office.title, "description": office.short, "inDefinedTermSet": `${ORIGIN}/law-students-councils#constitution` },
        "publisher": { "@id": `${ORIGIN}/#jlsc` }, "breadcrumb": { "@id": `${canonical}#breadcrumb` },
      },
      { "@type": "BreadcrumbList", "@id": `${canonical}#breadcrumb`, "itemListElement": crumbs },
    ],
  };
  return `<!doctype html>
<html lang="en-PK">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(office.seoTitle)}</title>
  <meta name="description" content="${escapeHtml(office.description)}">
  <meta name="keywords" content="${escapeHtml(office.keywords.join(", "))}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <meta name="author" content="JurisCraft Law Students Councils">
  <meta name="theme-color" content="#173d37">
  <link rel="canonical" href="${canonical}">
  <link rel="icon" href="/favicon.ico">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400;8..60,500;8..60,600;8..60,700&family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/styles/info-page.css">
  <link rel="stylesheet" href="/styles/jc-global.css">
  <link rel="stylesheet" href="/styles/jls-councils.css">
  <link rel="stylesheet" href="/styles/jlsc-office-pages.css">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${escapeHtml(office.seoTitle)}">
  <meta property="og:description" content="${escapeHtml(office.description)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:site_name" content="JurisCraft AI · JLSC">
  <meta property="og:image" content="${ORIGIN}/icons/og-image.png">
  <meta property="og:image:alt" content="JurisCraft AI — Law Students Councils">
  <meta property="og:locale" content="en_PK">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(office.seoTitle)}">
  <meta name="twitter:description" content="${escapeHtml(office.description)}">
  <meta name="twitter:image" content="${ORIGIN}/icons/og-image.png">
  <meta name="twitter:image:alt" content="JurisCraft AI — Law Students Councils">
  <script type="application/ld+json">${jsonLd(schema)}</script>
</head>
<body class="jlsc-page jlsc-office-page">
  <header class="jlsc-site-header">
    <div class="jlsc-shell">
      <a class="jlsc-brand" href="/law-students-councils" aria-label="JurisCraft Law Students Councils home">
        <span class="jlsc-brand-mark">JC</span><span><strong>JurisCraft</strong><small>Law Students Councils</small></span>
      </a>
      <nav class="mainnav jlsc-nav" aria-label="Primary navigation">
        <a href="/law-students-councils">JLSC home</a>
        <a href="/law-students-councils#cabinet" aria-current="page">National Cabinet</a>
        <a href="/law-students-councils#documents">Governance documents</a>
      </nav>
      <div class="jlsc-header-actions"><a class="jlsc-primary-btn" href="/index.html#login">Sign in</a></div>
    </div>
  </header>
  <main id="main-content">
    <section class="jlsc-office-hero">
      <div class="jlsc-shell">
        <nav class="jlsc-office-breadcrumb" aria-label="Breadcrumb">
          <a href="/">JurisCraft</a><span aria-hidden="true">/</span>
          <a href="/law-students-councils">Law Students Councils</a><span aria-hidden="true">/</span>
          <a href="/law-students-councils#cabinet">National Cabinet</a><span aria-hidden="true">/</span>
          <span aria-current="page">${escapeHtml(office.title)}</span>
        </nav>
        <p class="jlsc-kicker">National Central Cabinet · Office ${escapeHtml(office.number)} of 10</p>
        <h1>${escapeHtml(office.title)}</h1>
        <p class="jlsc-office-lead">${escapeHtml(office.short)} This page sets out the published responsibilities, reporting line and scope of the national office.</p>
        <a class="jlsc-secondary-btn" href="/law-students-councils#cabinet">← Return to all 10 national designations</a>
      </div>
    </section>
    <div class="jlsc-shell jlsc-office-layout">
      <article class="jlsc-office-content" data-office-title="${escapeHtml(office.title)}">
        <section aria-labelledby="office-overview-heading">
          <p class="jlsc-kicker">Office mandate</p>
          <h2 id="office-overview-heading">What this office is responsible for</h2>
          <p class="jlsc-office-summary">${escapeHtml(office.short)} The office works within the approved JLSC national scope and its recorded assignment.</p>
        </section>
        <section aria-labelledby="office-duties-heading">
          <div class="jlsc-office-section-heading"><div><p class="jlsc-kicker">Published responsibilities</p><h2 id="office-duties-heading">Core duties</h2></div><span class="jlsc-office-live" id="office-duty-status" role="status" aria-live="polite">Published office duties</span></div>
          <ul class="jlsc-office-duty-list" id="office-duty-list">${duties.map((duty) => `<li>${escapeHtml(duty)}</li>`).join("")}</ul>
        </section>
        <section aria-labelledby="office-accountability-heading">
          <p class="jlsc-kicker">Reporting and accountability</p>
          <h2 id="office-accountability-heading">Accountability</h2>
          <p id="office-accountability">${escapeHtml(office.accountability)}</p>
          <dl class="jlsc-office-facts">
            <div><dt>Organizational level</dt><dd>National · Pakistan</dd></div>
            <div><dt>Reports to</dt><dd id="office-reports-to">${escapeHtml(office.reportsTo)}</dd></div>
            <div><dt>Appointment record</dt><dd>Eligibility, selection method, office, unit, term, approving authority and effective status are recorded under the applicable JLSC process.</dd></div>
          </dl>
        </section>
        <section class="jlsc-office-boundary" aria-labelledby="authority-heading">
          <p class="jlsc-kicker">Scope and safeguards</p>
          <h2 id="authority-heading">A JLSC designation is not a platform role</h2>
          <p>This office does not grant JurisCraft Admin, Teacher, Lawyer or other platform privileges. Access to member records, approvals and documents remains limited by assigned scope and existing platform controls. Private identity, finance, complaint and review records are not published here.</p>
          <a href="/law-students-councils#jlsc-governance-hub">Read the published JLSC governance hub →</a>
        </section>
      </article>
      <aside class="jlsc-office-aside" aria-label="Related JLSC information">
        <div class="jlsc-office-card"><p class="jlsc-kicker">National Cabinet</p><h2>Office ${escapeHtml(office.number)}</h2><p>National designation · Pakistan</p><a href="/law-students-councils#cabinet">View the cabinet directory →</a></div>
        <div class="jlsc-office-card"><p class="jlsc-kicker">Governance</p><h2>Constitution and rules</h2><p>Read the published Constitution, office duties and registration process.</p><a href="/law-students-councils#documents">Open public documents →</a></div>
      </aside>
    </div>
    <section class="jlsc-office-related" aria-labelledby="related-offices-heading">
      <div class="jlsc-shell">
        <div class="jlsc-office-section-heading"><div><p class="jlsc-kicker">Connected responsibilities</p><h2 id="related-offices-heading">Related national offices</h2></div><a href="/law-students-councils#cabinet">All designations →</a></div>
        <div class="jlsc-office-related-grid">${related.map((item) => `<a class="jlsc-office-related-card" href="/jlsc/${escapeHtml(item.slug)}"><span>${escapeHtml(item.number)}</span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.short)}</small></a>`).join("")}</div>
      </div>
    </section>
  </main>
  <footer class="jlsc-footer"><div class="jlsc-shell"><span>© 2026 JurisCraft AI · JLSC</span><a href="/law-students-councils">JLSC home</a><a href="/privacy">Privacy</a><a href="/terms">Platform Terms</a></div></footer>
  <script type="module" src="/scripts/jlsc-office-detail.bundle.js"></script>
</body>
</html>
`;
}

for (const office of offices) {
  await fs.writeFile(new URL(`${office.slug}.html`, OUT), officePage(office));
}
console.log(`Generated ${offices.length} JLSC National Cabinet detail pages.`);
