// =====================================================================
// JurisCraft — Case Law Reader: Summary/Raw-Text tabs, PDF preview +
// download, print-clean layout. One judgment per page: /case-law-reader.html?id=...
// =====================================================================
import { $, supabase, esc } from "./app-main.js";

function fmtDate(d) { return d ? new Date(d).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" }) : "—"; }

export async function initCaseLawReader() {
  const id = new URLSearchParams(location.search).get("id");
  const root = $("#cl-reader-root");
  if (!id || !root) { if (root) root.innerHTML = `<p class="state-msg">No case selected.</p>`; return; }

  const { data: row, error } = await supabase
    .from("case_law_judgments")
    .select("id,citation_text,case_title,court_label,province,case_number,decision_date,bench,case_type,subject_tags,summary_short,summary,holding,ratio,raw_text,pdf_url,source_url,verification_status,is_published")
    .eq("id", id).eq("is_published", true).eq("verification_status", "verified")
    .maybeSingle();

  // verification_status is one of 'verified' | 'not_yet_verified' | 'flagged'.
  // The .eq("verification_status","verified") filter above already excludes a
  // 'flagged' row (same as an unpublished one) at both the query and the RLS
  // level — this just gives the person a message rather than a bare blank.
  if (error || !row) { root.innerHTML = `<p class="state-msg">This judgment isn't published, or the link is wrong.</p>`; return; }

  const bench = Array.isArray(row.bench) && row.bench.length ? row.bench.join(", ") : "—";
  const tags = Array.isArray(row.subject_tags) && row.subject_tags.length
    ? `<div class="cl-tags">${row.subject_tags.map(t => `<span class="cl-tag">${esc(t)}</span>`).join("")}</div>` : "";

  root.innerHTML = `
    <header class="cl-reader-head">
      <h1>${esc(row.case_title)}</h1>
      <div class="cl-reader-meta">
        <span>${esc(row.court_label || "")}</span>${row.province ? ` · <span>${esc(row.province)}</span>` : ""}
        · <span>${fmtDate(row.decision_date)}</span>
        ${row.citation_text ? ` · <span>${esc(row.citation_text)}</span>` : ""}
        ${row.case_number ? ` · <span>${esc(row.case_number)}</span>` : ""}
      </div>
      <div class="cl-reader-bench">Bench: ${esc(bench)}</div>
      ${tags}
      <div class="cl-reader-actions no-print">
        ${row.pdf_url ? `
          <button id="cl-print-summary" class="cl-btn">Print Summary</button>
          <button id="cl-print-raw" class="cl-btn">Print Raw Text</button>
          <a class="cl-btn" href="${esc(row.pdf_url)}" download target="_blank" rel="noopener">Download PDF</a>` : `
          <button id="cl-print-summary" class="cl-btn">Print Summary</button>
          <button id="cl-print-raw" class="cl-btn">Print Raw Text</button>`}
      </div>
    </header>

    <div class="cl-tabs no-print" role="tablist">
      <button class="cl-tab active" data-tab="summary" role="tab" aria-selected="true">Summary</button>
      <button class="cl-tab" data-tab="raw" role="tab" aria-selected="false">Full Raw Text</button>
      ${row.pdf_url ? `<button class="cl-tab" data-tab="pdf" role="tab" aria-selected="false">PDF</button>` : ""}
    </div>

    <section id="cl-panel-summary" class="cl-panel" data-print-section="summary">
      ${row.holding ? `<h2>Holding</h2><p>${esc(row.holding)}</p>` : ""}
      ${row.ratio ? `<h2>Ratio Decidendi</h2><p>${esc(row.ratio)}</p>` : ""}
      <h2>Summary</h2>
      <p>${esc(row.summary || row.summary_short || "No summary recorded yet.")}</p>
    </section>

    <section id="cl-panel-raw" class="cl-panel" style="display:none" data-print-section="raw">
      <h2>Full Raw Text</h2>
      <pre class="cl-raw-text">${esc(row.raw_text || "Raw text not yet imported for this judgment. Use the PDF or source link.")}</pre>
    </section>

    ${row.pdf_url ? `
    <section id="cl-panel-pdf" class="cl-panel no-print" style="display:none">
      <iframe class="cl-pdf-frame" src="${esc(row.pdf_url)}" title="Judgment PDF" loading="lazy"></iframe>
    </section>` : ""}
  `;

  root.querySelectorAll(".cl-tab").forEach(tab => tab.addEventListener("click", () => {
    root.querySelectorAll(".cl-tab").forEach(t => { t.classList.remove("active"); t.setAttribute("aria-selected", "false"); });
    tab.classList.add("active"); tab.setAttribute("aria-selected", "true");
    ["summary", "raw", "pdf"].forEach(name => {
      const panel = $(`#cl-panel-${name}`);
      if (panel) panel.style.display = (name === tab.dataset.tab) ? "" : "none";
    });
  }));

  // Print just one section cleanly: toggle a body class the print
  // stylesheet keys off (@media print hides everything except the
  // matching [data-print-section]); see styles/case-law-archive.css.
  $("#cl-print-summary")?.addEventListener("click", () => { document.body.dataset.printSection = "summary"; window.print(); });
  $("#cl-print-raw")?.addEventListener("click", () => { document.body.dataset.printSection = "raw"; window.print(); });
}
