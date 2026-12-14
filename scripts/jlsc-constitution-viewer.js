import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

const renderRows = (rows) => Array.isArray(rows) && rows.length
  ? `<div class="jlsc-detail-list">${rows.map((row, index) => {
      if (!row || typeof row !== "object") return "";
      const label = row.article || row.heading || row.title || `Article ${index + 1}`;
      const fields = Object.entries(row).filter(([key, value]) => key !== "article" && value != null && String(value).trim());
      return `<details class="jlsc-detail-item"><summary>${escapeHtml(label)}</summary><dl>${fields.map(([key, value]) => `<div><dt>${escapeHtml(key.replaceAll("_", " "))}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl></details>`;
    }).join("")}</div>`
  : "";

export async function initConstitutionViewer() {
  const link = document.getElementById("jlsc-view-constitution");
  const viewer = document.getElementById("jlsc-constitution-pages");
  if (!link || !viewer) return;

  link.addEventListener("click", async (event) => {
    event.preventDefault();
    viewer.hidden = false;
    viewer.innerHTML = `<p class="jlsc-selection-status">Loading the published Constitution…</p>`;
    viewer.scrollIntoView({ behavior: "smooth", block: "start" });
    const { data, error } = await supabase
      .from("jlsc_governance_content")
      .select("title,summary,body,table_data")
      .eq("slug", "constitution")
      .eq("status", "published")
      .eq("is_public", true)
      .maybeSingle();
    if (error || !data) {
      viewer.innerHTML = `<p class="jlsc-selection-status is-error">The published Constitution is temporarily unavailable. Please try again later.</p>`;
      return;
    }
    viewer.innerHTML = `<article class="jlsc-governance-card jlsc-constitution-viewer-card"><div class="jlsc-governance-card-content"><p class="jlsc-kicker">Published Constitution</p><h2>${escapeHtml(data.title)}</h2>${data.summary ? `<p class="jlsc-governance-summary">${escapeHtml(data.summary)}</p>` : ""}${data.body ? `<div class="jlsc-governance-body">${escapeHtml(data.body)}</div>` : ""}${renderRows(data.table_data)}</div></article>`;
    link.setAttribute("aria-expanded", "true");
  }, { once: true });
}
