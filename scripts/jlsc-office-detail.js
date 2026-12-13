import { createJurisCraftClient } from "./core/supabase-client.js";

const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const list = (items) => Array.isArray(items) ? items.filter((item) => String(item || "").trim()) : [];
const safeUrl = (value) => { try { const url = new URL(String(value || ""), location.origin); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; } catch { return ""; } };

async function refreshPublishedOfficeDuties(client) {
  const office = document.querySelector("[data-office-title]"), dutyList = document.getElementById("office-duty-list"), status = document.getElementById("office-duty-status");
  if (!office || !dutyList || !status) return;
  try {
    const { data, error } = await client.from("jlsc_governance_content").select("table_data").eq("slug", "office-duties").eq("status", "published").eq("is_public", true).maybeSingle();
    const officeTitle = office.dataset.officeTitle;
    const row = !error && Array.isArray(data?.table_data) ? data.table_data.find((entry) => entry?.office === officeTitle) : null;
    if (row && typeof row.duties === "string" && row.duties.trim()) {
      dutyList.replaceChildren(...row.duties.split(/;\s*/).filter(Boolean).map((point) => { const item = document.createElement("li"); item.textContent = point; return item; }));
      if (row.accountability) document.getElementById("office-accountability").textContent = row.accountability;
      status.textContent = "Synced with the current public JLSC duty record.";
    } else status.textContent = "Showing the published JLSC office record.";
  } catch { status.textContent = "Showing the published JLSC office record."; }
}

function renderDocuments(documents) {
  if (!documents.length) return "<p class=\"jlsc-profile-muted\">No issued public documents have been attached to this profile.</p>";
  return `<div class="jlsc-profile-documents">${documents.map((doc) => { const links = (Array.isArray(doc.attachments) ? doc.attachments : []).map((a) => { const url = safeUrl(a?.url); return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a.label || "Open attachment")}</a>` : ""; }).filter(Boolean).join(""); return `<article class="jlsc-profile-document"><div class="jlsc-document-letterhead"><span class="jlsc-document-logo" aria-hidden="true">JLSC</span><div><strong>JurisCraft Pakistan</strong><span>Juris Students &amp; Legal Council</span></div></div><span class="jlsc-doc-type">${escapeHtml(String(doc.doc_type || "document").replaceAll("_", " "))} · ISSUED</span><h4>${escapeHtml(doc.title)}</h4><p class="jlsc-profile-meta">Recipient: Approved office-holder · Reference: ${escapeHtml(doc.reference_number)} · ${escapeHtml(doc.issued_at ? new Date(doc.issued_at).toLocaleDateString() : "—")}</p><p>${escapeHtml(doc.description || "Official JLSC record")}</p>${links ? `<div class="jlsc-profile-attachments">${links}</div>` : ""}<div class="jlsc-document-verification">✓ Digitally verified · Issued through JLSC Admin review</div></article>`; }).join("")}</div>`;
}

async function loadDynamicRoleProfile(client) {
  // The crawler-visible page snapshot remains available if the dynamic API is unavailable.
  const mount = document.getElementById("jlsc-role-profile"), code = mount?.dataset.designationCode;
  if (!mount || !code) return;
  try {
    const { data: profile, error } = await client.rpc("jlsc_get_public_role_profile", { p_designation_code: code });
    const row = Array.isArray(profile) ? profile[0] : profile;
    if (error || !row) return;
    const { data: documents } = await client.from("jlsc_documents").select("id,doc_type,title,description,attachments,reference_number,issued_at").eq("role_assignment_id", row.role_assignment_id).eq("status", "issued").eq("is_public", true).order("issued_at", { ascending: false }).limit(50);
    const image = safeUrl(row.profile_picture_url), responsibilities = list(row.responsibilities), duties = list(row.duties);
    mount.className = "jlsc-profile-live";
    mount.innerHTML = `<div class="jlsc-profile-header">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(row.designation_title)} profile picture" loading="lazy">` : `<div class="jlsc-profile-avatar" aria-hidden="true">${escapeHtml((row.designation_title || "J").slice(0, 1))}</div>`}<div><span class="jlsc-profile-status">Approved public profile</span><h3>${escapeHtml(row.designation_title)}</h3></div></div>${row.about ? `<section><h4>About</h4><p>${escapeHtml(row.about)}</p></section>` : ""}${responsibilities.length ? `<section><h4>Responsibilities</h4><ul>${responsibilities.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></section>` : ""}${duties.length ? `<section><h4>Duties</h4><ul>${duties.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></section>` : ""}${row.accountability ? `<section><h4>Accountability</h4><p>${escapeHtml(row.accountability)}</p></section>` : ""}<section class="jlsc-profile-safeguard"><h4>Safeguard notice</h4><p>${escapeHtml(row.safeguard_notice)}</p></section><section><h4>Issued public documents</h4>${renderDocuments(documents || [])}</section>`;
  } catch { /* Server-rendered fallback remains visible when the API is unavailable. */ }
}

const client = createJurisCraftClient();
Promise.all([refreshPublishedOfficeDuties(client), loadDynamicRoleProfile(client)]).catch(() => {});
