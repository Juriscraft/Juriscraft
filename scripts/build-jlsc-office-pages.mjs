import fs from "node:fs/promises";
import offices from "../data/jlsc-national-offices.json" with { type: "json" };

const ORIGIN = "https://juriscraftpakistan.com";
const OUT = new URL("../jlsc/offices/", import.meta.url);
const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const jsonLd = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

if (offices.length !== 10) throw new Error(`Expected exactly 10 National Cabinet offices; received ${offices.length}.`);
const slugs = new Set();
const titles = new Set();
for (const office of offices) {
  if (!office.slug || !office.title || !office.seoTitle || !office.description || !office.duties || !office.accountability || !office.lead || !office.summary) {
    throw new Error(`Incomplete office metadata for designation ${office.number || "unknown"}.`);
  }
  if (slugs.has(office.slug) || titles.has(office.seoTitle)) throw new Error(`Office slug or SEO title is duplicated: ${office.slug}.`);
  slugs.add(office.slug);
  titles.add(office.seoTitle);
}
await fs.mkdir(OUT, { recursive: true });

function officePage(office) {
  const canonical = `${ORIGIN}/jlsc/${office.slug}`;
  const designationCode = `JLSC-${String(office.number).padStart(2, "0")}`;
  const related = office.related.map((slug) => offices.find((item) => item.slug === slug)).filter(Boolean);
  const duties = office.duties.split(/;\s*/).filter(Boolean).map((d) => /[.!?]$/.test(d) ? d : `${d}.`);
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "JurisCraft", item: `${ORIGIN}/` },
    { "@type": "ListItem", position: 2, name: "Law Students Councils", item: `${ORIGIN}/law-students-councils` },
    { "@type": "ListItem", position: 3, name: "Central Cabinet", item: `${ORIGIN}/central-cabinet` },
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
  <link rel="stylesheet" href="/styles/jc-public-nav.css?v=4">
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
        <a href="/jlsc-registration">JLSC Registration</a>
        <a href="/central-cabinet">Central Cabinet</a>
        <a href="/central-cabinet-elections">Cabinet applications</a>
        <a href="/my-teams">Teams</a>
        <a href="/law-students-councils#documents">Governance documents</a>
      </nav>
      <div class="jlsc-header-actions"><a class="jlsc-primary-btn" href="/login">Sign in</a></div>
    </div>
  </header>
  <main id="main-content">
    <section class="jlsc-office-hero">
      <div class="jlsc-shell">
        <nav class="jlsc-office-breadcrumb" aria-label="Breadcrumb">
          <a href="/">JurisCraft</a><span aria-hidden="true">/</span>
          <a href="/law-students-councils">Law Students Councils</a><span aria-hidden="true">/</span>
          <a href="/central-cabinet">Central Cabinet</a><span aria-hidden="true">/</span>
          <span aria-current="page">${escapeHtml(office.title)}</span>
        </nav>
        <p class="jlsc-kicker">National Central Cabinet · Office ${escapeHtml(office.number)} of 10</p>
        <h1>${escapeHtml(office.title)}</h1>
        <p class="jlsc-office-lead">${escapeHtml(office.lead)}</p>
        <a class="jlsc-secondary-btn" href="/central-cabinet">← Return to the Central Cabinet directory</a>
      </div>
    </section>
    <div class="jlsc-shell jlsc-office-layout">
      <article class="jlsc-office-content" data-office-title="${escapeHtml(office.title)}" data-designation-code="${designationCode}">
        <section aria-labelledby="office-overview-heading">
          <p class="jlsc-kicker">Office mandate</p>
          <h2 id="office-overview-heading">What this office is responsible for</h2>
          <p class="jlsc-office-summary">${escapeHtml(office.summary)}</p>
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
        <section class="jlsc-office-profile" aria-labelledby="office-profile-heading">
          <p class="jlsc-kicker">Current public office-holder</p>
          <h2 id="office-profile-heading">Profile and public record</h2>
          <div class="jlsc-profile-empty" id="jlsc-role-profile" data-designation-code="${designationCode}" role="status">
            <span class="jlsc-profile-status">No public profile is published for this office</span>
            <p>JLSC administration has not published approved person-level profile fields for this designation. An approved profile may include a biography, institution, photograph, public commitments, appointment orders and issued public documents.</p>
            <p>Student portal records, account identifiers, private contact details and review materials remain in authenticated systems.</p>
          </div>
        </section>
        <section class="jlsc-office-boundary" aria-labelledby="authority-heading">
          <p class="jlsc-kicker">Scope and safeguards</p>
          <h2 id="authority-heading">A JLSC designation is not a platform role</h2>
          <p>This office does not grant JurisCraft Admin, Teacher, Lawyer or other platform privileges. Access to member records, approvals and documents remains limited by assigned scope and existing platform controls. Private identity, finance, complaint and review records are not published here.</p>
          <a href="/law-students-councils#jlsc-governance-hub">Read the published JLSC governance hub →</a>
        </section>
      </article>
      <aside class="jlsc-office-aside" aria-label="Related JLSC information">
        <div class="jlsc-office-card"><p class="jlsc-kicker">Central Cabinet</p><h2>Office ${escapeHtml(office.number)}</h2><p>National designation · Pakistan</p><a href="/central-cabinet">View the cabinet directory →</a></div>
        <div class="jlsc-office-card"><p class="jlsc-kicker">Governance</p><h2>Constitution and rules</h2><p>Read the published Constitution, office duties and registration process.</p><a href="/law-students-councils#documents">Open public documents →</a></div>
      </aside>
    </div>
    <section class="jlsc-office-related" aria-labelledby="related-offices-heading">
      <div class="jlsc-shell">
        <div class="jlsc-office-section-heading"><div><p class="jlsc-kicker">Connected responsibilities</p><h2 id="related-offices-heading">Related national offices</h2></div><a href="/central-cabinet">All designations →</a></div>
        <div class="jlsc-office-related-grid">${related.map((item) => `<a class="jlsc-office-related-card" href="/jlsc/${escapeHtml(item.slug)}"><span>${escapeHtml(item.number)}</span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.short)}</small></a>`).join("")}</div>
      </div>
    </section>
  </main>
  <footer class="jlsc-footer"><div class="jlsc-shell"><span>© 2026 Juris Craft Pakistan · JLSC</span><a href="/law-students-councils">JLSC home</a><a href="/contact">Contact</a><a href="/pricing">Pricing</a><a href="/faqs">FAQs</a><a href="/privacy">Privacy Policy</a><a href="/terms">Terms &amp; Conditions</a></div></footer>
  <script type="module" src="/scripts/jlsc-office-detail.bundle.js"></script>
  <script src="/scripts/public-nav.js?v=5" defer></script>
</body>
  </html>
`;
}

function cabinetDirectoryPage() {
  const canonical = `${ORIGIN}/central-cabinet`;
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "JurisCraft", item: `${ORIGIN}/` },
    { "@type": "ListItem", position: 2, name: "Law Students Councils", item: `${ORIGIN}/law-students-councils` },
    { "@type": "ListItem", position: 3, name: "Central Cabinet", item: canonical },
  ];
  const officeItems = offices.map((office, index) => ({
    "@type": "ListItem", position: index + 1, name: office.title,
    item: { "@type": "WebPage", name: office.seoTitle, url: `${ORIGIN}/jlsc/${office.slug}` },
  }));
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization", "@id": `${ORIGIN}/#jlsc`,
        name: "JurisCraft Law Students Councils (JLSC)", url: `${ORIGIN}/law-students-councils`,
        areaServed: { "@type": "Country", name: "Pakistan" },
      },
      {
        "@type": "WebPage", "@id": `${canonical}#webpage`, url: canonical,
        name: "JLSC Central Cabinet Directory | Pakistan",
        description: "Explore the JLSC Central Cabinet directory, published national office duties, accountability and public profiles approved by JLSC administration.",
        inLanguage: "en-PK", publisher: { "@id": `${ORIGIN}/#jlsc` },
        breadcrumb: { "@id": `${canonical}#breadcrumb` }, mainEntity: { "@id": `${canonical}#offices` },
      },
      { "@type": "BreadcrumbList", "@id": `${canonical}#breadcrumb`, itemListElement: crumbs },
      { "@type": "ItemList", "@id": `${canonical}#offices`, name: "JLSC National Central Cabinet offices", numberOfItems: offices.length, itemListElement: officeItems },
    ],
  };
  const cards = offices.map((office) => `
          <article class="jlsc-cabinet-role-card">
            <div class="jlsc-cabinet-card-top"><span>Office ${escapeHtml(office.number)}</span><span class="jlsc-profile-status">Profile not published</span></div>
            <h2><a href="/jlsc/${escapeHtml(office.slug)}">${escapeHtml(office.title)}</a></h2>
            <p class="jlsc-cabinet-role-summary">${escapeHtml(office.short)}</p>
            <p class="jlsc-cabinet-role-note">Person-level details appear only after separate JLSC approval for public release.</p>
            <a class="jlsc-cabinet-card-link" href="/jlsc/${escapeHtml(office.slug)}">View duties and profile status <span aria-hidden="true">→</span></a>
          </article>`).join("");
  const tableRows = offices.map((office) => `
            <tr>
              <td data-label="Office">${escapeHtml(office.number)}</td>
              <td data-label="Designation"><a href="/jlsc/${escapeHtml(office.slug)}">${escapeHtml(office.title)}</a></td>
              <td data-label="Published responsibility">${escapeHtml(office.short)}</td>
              <td data-label="Public profile"><span class="jlsc-profile-status">Profile not published</span></td>
              <td data-label="Details"><a class="jlsc-table-btn" href="/jlsc/${escapeHtml(office.slug)}">View duties <span aria-hidden="true">→</span></a></td>
            </tr>`).join("");
  const positionOptions = offices.map((office) => `<option value="${escapeHtml(office.title)}">${escapeHtml(office.title)}</option>`).join("");
  return `<!doctype html>
<html lang="en-PK">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>JLSC Central Cabinet Directory | Pakistan</title>
  <meta name="description" content="Explore the JLSC Central Cabinet directory, published national office duties, accountability and public profiles approved by JLSC administration.">
  <meta name="keywords" content="JLSC Central Cabinet, law students councils Pakistan, JLSC office duties, student governance, public cabinet profiles">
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
  <link rel="stylesheet" href="/styles/jc-public-nav.css?v=4">
  <meta property="og:type" content="website">
  <meta property="og:title" content="JLSC Central Cabinet Directory | Pakistan">
  <meta property="og:description" content="Explore JLSC national office duties and public profile status, with personal details shown only after approval.">
  <meta property="og:url" content="${canonical}">
  <meta property="og:site_name" content="JurisCraft AI · JLSC">
  <meta property="og:image" content="${ORIGIN}/icons/og-image.png">
  <meta property="og:image:alt" content="JurisCraft AI — Law Students Councils">
  <meta property="og:locale" content="en_PK">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="JLSC Central Cabinet Directory | Pakistan">
  <meta name="twitter:description" content="Explore JLSC national office duties and public profile status, with personal details shown only after approval.">
  <meta name="twitter:image" content="${ORIGIN}/icons/og-image.png">
  <script type="application/ld+json">${jsonLd(schema)}</script>
  <style id="jlsc-cabinet-table-form-style">
    .jlsc-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
    .jlsc-table-wrap{margin-top:1.5rem;overflow-x:auto;border:1px solid #d9e3e8;border-radius:12px;background:#fff}
    .jlsc-table{width:100%;min-width:720px;border-collapse:collapse}
    .jlsc-table th,.jlsc-table td{text-align:left;padding:.75rem 1rem;border-bottom:1px solid #d9e3e8;font-size:.92rem}
    .jlsc-table th{background:#102c42;color:#fff;font-weight:700}
    .jlsc-table tbody tr:nth-child(even){background:#f4f8f9}
    .jlsc-table-btn{display:inline-flex;align-items:center;gap:.3rem;color:#087f83;font-weight:700;text-decoration:none}
    .jlsc-table-btn:hover{text-decoration:underline}
    .jlsc-cabinet-next-step-section{margin-top:2.5rem}
    .jlsc-cabinet-next-step-form{display:flex;flex-wrap:wrap;align-items:flex-end;gap:1rem;margin-top:1rem}
    .jlsc-cabinet-next-step-form .jlsc-field{display:flex;flex-direction:column;gap:.3rem;min-width:260px;flex:1}
    .jlsc-cabinet-next-step-form label{font-weight:700;font-size:.9rem;color:#172532}
    .jlsc-cabinet-next-step-form select{padding:.68rem .78rem;border:1px solid #b9cbd3;border-radius:8px;color:#172532;background:#fff;font:inherit}
    .jlsc-required{color:#a52a34}
    .jlsc-cabinet-next-step-status{font-size:.85rem;color:#607180;min-height:1.2rem}
    .jlsc-cabinet-next-step-status.is-error{color:#a52a34;font-weight:600}
    @media(max-width:700px){
      .jlsc-table-wrap{border:0;background:transparent}
      .jlsc-table{min-width:0}
      .jlsc-table thead{position:absolute;left:-9999px;top:-9999px}
      .jlsc-table tbody tr{display:block;margin-bottom:1rem;border:1px solid #d9e3e8;border-radius:12px;background:#fff;overflow:hidden}
      .jlsc-table td{display:flex;justify-content:space-between;gap:1rem;border-bottom:1px solid #eef3f5}
      .jlsc-table td:last-child{border-bottom:0}
      .jlsc-table td::before{content:attr(data-label);font-weight:700;color:#607180;padding-right:1rem}
      .jlsc-cabinet-next-step-form{flex-direction:column;align-items:stretch}
      .jlsc-cabinet-next-step-form .jlsc-field{min-width:0}
      .jlsc-cabinet-next-step-form .jlsc-primary-btn{width:100%}
    }
  </style>
</head>
<body class="jlsc-page jlsc-office-page jlsc-cabinet-directory-page">
  <header class="jlsc-site-header">
    <div class="jlsc-shell">
      <a class="jlsc-brand" href="/law-students-councils" aria-label="JurisCraft Law Students Councils home">
        <span class="jlsc-brand-mark">JC</span><span><strong>JurisCraft</strong><small>Law Students Councils</small></span>
      </a>
      <nav class="mainnav jlsc-nav" aria-label="Primary navigation">
        <a href="/law-students-councils">JLSC home</a>
        <a href="/jlsc-registration">JLSC Registration</a>
        <a href="/central-cabinet" aria-current="page">Central Cabinet</a>
        <a href="/central-cabinet-elections">Cabinet applications</a>
        <a href="/my-teams">Teams</a>
        <a href="/law-students-councils#documents">Governance documents</a>
      </nav>
      <div class="jlsc-header-actions"><a class="jlsc-primary-btn" href="/login">Sign in</a></div>
    </div>
  </header>
  <main id="main-content">
    <section class="jlsc-cabinet-hero">
      <div class="jlsc-shell">
        <nav class="jlsc-office-breadcrumb" aria-label="Breadcrumb">
          <a href="/">JurisCraft</a><span aria-hidden="true">/</span>
          <a href="/law-students-councils">Law Students Councils</a><span aria-hidden="true">/</span>
          <span aria-current="page">Central Cabinet</span>
        </nav>
        <div class="jlsc-cabinet-hero-grid">
          <div>
            <p class="jlsc-kicker">National JLSC · Pakistan</p>
            <h1>Central Cabinet directory</h1>
            <p class="jlsc-cabinet-lead">Browse the ten national office designations, their published duties and reporting boundaries. Person-level details appear only after JLSC administration approves them for public release.</p>
            <div class="jlsc-hero-actions">
              <a class="jlsc-primary-btn" href="#cabinet-offices">Explore national offices</a>
              <a class="jlsc-secondary-btn" href="/central-cabinet-elections">Elections &amp; applications</a>
              <a class="jlsc-secondary-btn" href="/law-students-councils#governance-hub">JLSC Central Hub</a>
            </div>
          </div>
          <aside class="jlsc-cabinet-publication-card" aria-label="Public information standard">
            <p class="jlsc-kicker">Public information standard</p>
            <h2>Approved fields only</h2>
            <p>Names, photographs, university details, commitments, orders and documents are shown only when separately approved and published.</p>
            <p class="jlsc-cabinet-private-note">Portal account identifiers, private student records and internal review notes stay in authenticated systems.</p>
          </aside>
        </div>
      </div>
    </section>
    <section class="jlsc-cabinet-directory-section" id="cabinet-offices" aria-labelledby="cabinet-offices-heading">
      <div class="jlsc-shell">
        <div class="jlsc-section-heading">
          <div><p class="jlsc-kicker">National Central Cabinet</p><h2 id="cabinet-offices-heading">Office designations</h2></div>
          <p>Each page explains an office’s published responsibilities and its current public-profile status. A JLSC designation does not grant a JurisCraft platform role.</p>
        </div>
        <div class="jlsc-cabinet-directory-grid">${cards}
        </div>
        <div class="jlsc-table-wrap" role="region" aria-label="Central Cabinet offices, tabular view" tabindex="0">
          <table class="jlsc-table">
            <caption class="jlsc-sr-only">All ten JLSC Central Cabinet national office designations with their published responsibility and public-profile status.</caption>
            <thead><tr><th scope="col">Office</th><th scope="col">Designation</th><th scope="col">Published responsibility</th><th scope="col">Public profile</th><th scope="col">Details</th></tr></thead>
            <tbody>${tableRows}
            </tbody>
          </table>
        </div>
      </div>
    </section>
    <section class="jlsc-cabinet-next-step-section" aria-labelledby="cabinet-next-step-heading">
      <div class="jlsc-shell jlsc-cabinet-policy-card">
        <div><p class="jlsc-kicker">Next step</p><h2 id="cabinet-next-step-heading">Apply for a Central Cabinet office</h2></div>
        <p>Choose a published designation below and continue straight to the secure JLSC registration form. Recruitment positions shown there are always the currently active ones.</p>
        <form id="jlsc-cabinet-next-step-form" class="jlsc-cabinet-next-step-form" novalidate>
          <div class="jlsc-field">
            <label for="jlsc-cabinet-next-step-position">Office designation <span class="jlsc-required">*</span></label>
            <select id="jlsc-cabinet-next-step-position" name="position" required>
              <option value="">Select a designation</option>
              ${positionOptions}
            </select>
          </div>
          <button class="jlsc-primary-btn" type="submit">Continue to registration <span aria-hidden="true">→</span></button>
          <span id="jlsc-cabinet-next-step-status" class="jlsc-cabinet-next-step-status" role="status" aria-live="polite"></span>
        </form>
      </div>
    </section>
    <section class="jlsc-cabinet-policy-section" aria-labelledby="profile-policy-heading">
      <div class="jlsc-shell jlsc-cabinet-policy-card">
        <div><p class="jlsc-kicker">Profile publication</p><h2 id="profile-policy-heading">A public profile requires separate approval</h2></div>
        <p>Appointment authority and public profile approval are separate decisions. Only approved public-safe fields can appear on an office page. Private portal access and student records remain restricted.</p>
        <a href="/law-students-councils#governance-hub">Read JLSC governance information →</a>
      </div>
    </section>
  </main>
  <footer class="jlsc-footer"><div class="jlsc-shell"><span>© 2026 Juris Craft Pakistan · JLSC</span><a href="/law-students-councils">JLSC home</a><a href="/contact">Contact</a><a href="/pricing">Pricing</a><a href="/faqs">FAQs</a><a href="/privacy">Privacy Policy</a><a href="/terms">Terms &amp; Conditions</a></div></footer>
  <script src="/scripts/public-nav.js?v=5" defer></script>
  <script>
    (function () {
      // Every element lookup is null-checked before any .classList access: this page has no
      // authentication, session, RLS, RPC, or edge-function dependency, so a missing element
      // (e.g. a future markup change) must never throw and break the rest of the page.
      document.addEventListener("DOMContentLoaded", function () {
        var form = document.getElementById("jlsc-cabinet-next-step-form");
        var select = document.getElementById("jlsc-cabinet-next-step-position");
        var status = document.getElementById("jlsc-cabinet-next-step-status");
        if (!form || !select) return;
        form.addEventListener("submit", function (event) {
          event.preventDefault();
          var value = select.value ? select.value.trim() : "";
          if (!value) {
            if (status) {
              status.textContent = "Select a designation to continue.";
              status.classList && status.classList.add("is-error");
            }
            select.focus();
            return;
          }
          if (status) {
            status.textContent = "Opening registration…";
            status.classList && status.classList.remove("is-error");
          }
          window.location.href = "/jlsc-registration.html?position=" + encodeURIComponent(value);
        });
      });
    })();
  </script>
</body>
</html>
`;
}

for (const office of offices) {
  await fs.writeFile(new URL(`${office.slug}.html`, OUT), officePage(office));
}
await fs.writeFile(new URL("../central-cabinet.html", import.meta.url), cabinetDirectoryPage());
console.log(`Generated the Central Cabinet directory and ${offices.length} office detail pages.`);
