import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
let rows = [];
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
const $ = (selector) => document.querySelector(selector);
const statusLabels = {
  submitted: "Submitted",
  under_review: "Under review",
  shortlisted: "Shortlisted",
  selected: "Selected",
  rejected: "Not selected",
  changes_requested: "Changes requested",
};
const csvCell = (value) => {
  let text = String(value ?? "");
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};
const statusLabel = (value) => statusLabels[value] || String(value || "Status unavailable").replace(/_/g, " ");
const statusClass = (value) => Object.hasOwn(statusLabels, value) ? value : "unknown";
const setText = (selector, value) => {
  const node = $(selector);
  if (node) node.textContent = value;
  return node;
};
const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};

function mount() {
  const existing = $("#jlsc-registration-admin");
  if (existing) return existing;
  const panel = $("#pn-jlscaccounts");
  if (!panel) return null;

  const section = document.createElement("section");
  section.id = "jlsc-registration-admin";
  section.className = "card detail-card jlsc-admin-panel";
  section.style.marginTop = "14px";
  section.innerHTML = `<div class="panel-head"><div><p class="jlsc-admin-kicker">JLSC recruitment</p><h2>Registration submissions &amp; recruitment poster</h2><p class="panel-sub">Admin-only. Applicant records are private and remain subject to the existing account and review permissions.</p></div><span id="jlsc-registration-admin-identity" class="field-msg" role="status"></span></div>
    <div class="card detail-card" style="margin-bottom:14px"><h3>Active recruitment poster</h3><p class="panel-sub">Upload a high-resolution JPG, PNG or WebP poster up to 30 MB. The active poster appears at the top of <a href="/jlsc-registration" target="_blank" rel="noopener noreferrer">the public registration page</a>.</p><div class="field-row jlsc-admin-poster-fields" style="grid-template-columns:1fr 1fr"><div class="field-group"><label class="field-label" for="jlsc-reg-banner-title">Poster title</label><input class="input" id="jlsc-reg-banner-title" maxlength="180" value="National Leadership Team Recruitment — JurisCraft Pakistan Law Students Council"></div><div class="field-group"><label class="field-label" for="jlsc-reg-banner-subtitle">Short subtitle</label><input class="input" id="jlsc-reg-banner-subtitle" maxlength="400" value="Applications are invited for the JurisCraft Pakistan Law Students Council for the positions of National President, General Secretary, and Media Secretary. Step forward. Lead with purpose."></div></div><div class="field-row jlsc-admin-poster-upload" style="grid-template-columns:2fr 1fr"><div class="field-group"><label class="field-label" for="jlsc-reg-banner-file">Poster image</label><input class="input" id="jlsc-reg-banner-file" type="file" accept="image/jpeg,image/png,image/webp"></div><div class="field-group"><label class="field-label" for="jlsc-reg-banner-alt">Alt text</label><input class="input" id="jlsc-reg-banner-alt" maxlength="240" value="JLSC recruitment and office-bearer selection poster"></div></div><div class="form-actions jlsc-admin-actions"><label><input type="checkbox" id="jlsc-reg-banner-active"> Show this poster publicly</label><button type="button" class="btn btn-primary btn-sm" data-act="jlsc-reg-banner-save">Upload / save poster</button><span id="jlsc-reg-banner-msg" class="field-msg" role="status" aria-live="polite"></span></div></div>
    <div class="card detail-card"><div class="panel-head"><div><h3>Unified applicant submissions</h3><p class="panel-sub">Filter by tier, position and review status. Open a row for the complete proforma.</p></div><div class="form-actions jlsc-admin-actions"><button type="button" class="btn btn-ghost btn-sm" data-act="jlsc-reg-refresh">Refresh</button><button type="button" class="btn btn-ghost btn-sm" data-act="jlsc-reg-export">Export CSV</button></div></div><div class="field-row jlsc-admin-filters" style="grid-template-columns:1fr 1fr 1fr"><select class="input" id="jlsc-reg-filter-tier" aria-label="Filter by tier"><option value="">All tiers</option><option value="nationwide">Nationwide</option><option value="provincial">Provincial</option><option value="divisional">Divisional</option><option value="district">District</option><option value="tehsil">Tehsil</option><option value="institutional">Institutional</option></select><input class="input" id="jlsc-reg-filter-position" placeholder="Filter position" aria-label="Filter by position"><select class="input" id="jlsc-reg-filter-status" aria-label="Filter by submission status"><option value="">All statuses</option>${Object.entries(statusLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></div><div class="table-scroll jlsc-reg-table-scroll"><div id="jlsc-reg-submissions-list"><div class="state-msg">Loading…</div></div></div></div>`;
  panel.append(section);
  return section;
}

function filteredRows() {
  const tier = $("#jlsc-reg-filter-tier")?.value || "";
  const position = String($("#jlsc-reg-filter-position")?.value || "").trim().toLowerCase();
  const status = $("#jlsc-reg-filter-status")?.value || "";
  return rows.filter((row) => (!tier || row.tier_level === tier)
    && (!status || row.status === status)
    && (!position || String(row.applied_position || "").toLowerCase().includes(position)));
}

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
}

function documentButton(row, file, label) {
  if (!file || typeof file.path !== "string") return "";
  const filename = String(file.name || "document");
  return `<button type="button" class="btn btn-ghost btn-sm jlsc-reg-document-open" data-id="${esc(row.id)}" data-path="${esc(file.path)}" data-name="${esc(filename)}" aria-label="View or download ${esc(label)} ${esc(filename)}">${esc(label)}${label === "View / Download CV" ? "" : `: ${esc(filename)}`}</button>`;
}

function attachmentCell(row) {
  const certificates = Array.isArray(row.certificates_files) ? row.certificates_files : [];
  const projects = Array.isArray(row.projects_files) ? row.projects_files : [];
  const projectUrl = safeExternalUrl(row.project_link);
  const projectLink = projectUrl ? `<a class="jlsc-reg-project-link" href="${esc(projectUrl)}" target="_blank" rel="noopener noreferrer">Open project link</a>` : "";
  const projectDescription = row.project_description ? `<div class="row-sub jlsc-reg-project-description">${esc(row.project_description)}</div>` : "";
  const controls = [
    documentButton(row, row.cv_file, "View / Download CV"),
    ...certificates.map((file) => documentButton(row, file, "Certificates")),
    ...projects.map((file) => documentButton(row, file, "Projects / Experience")),
  ].filter(Boolean).join("");
  return `<div class="jlsc-reg-docs">${controls || `<span class="row-sub">No files attached</span>`}${projectLink}${projectDescription}<span class="row-sub jlsc-reg-doc-status" role="status" aria-live="polite"></span></div>`;
}

function renderRows() {
  const box = $("#jlsc-reg-submissions-list");
  if (!box) return;
  const visible = filteredRows();
  if (!visible.length) {
    box.innerHTML = `<div class="empty-box">No submissions match the selected filters.</div>`;
    return;
  }
  box.innerHTML = `<table class="table jlsc-reg-admin-table"><thead><tr><th>Applicant</th><th>Tier / position</th><th>Category</th><th>Submitted files</th><th>Status</th><th>Submitted</th><th>Review</th></tr></thead><tbody>${visible.map((row) => `<tr><td><strong>${esc(row.full_name)}</strong><div class="row-sub">${esc(row.email)} · ${esc(row.phone_whatsapp)}</div><details><summary>View proforma</summary><div class="row-sub jlsc-reg-proforma"><b>Father:</b> ${esc(row.fathers_name)}
<b>CNIC:</b> ${esc(row.cnic)}
<b>Address:</b> ${esc(row.residential_address)}
<b>University / Bar:</b> ${esc(row.university_or_bar)}
<b>Semester / practice:</b> ${esc(row.semester_or_practice)}
<b>Leadership:</b> ${esc(row.leadership_experience || "—")}
<b>Vision:</b> ${esc(row.statement_of_purpose)}
<b>Source:</b> ${esc(row.source_attribution)}${row.source_other ? ` (${esc(row.source_other)})` : ""}</div></details></td><td>${esc(row.tier_level)}<div class="row-sub">${esc(row.applied_position)}</div></td><td>${esc(row.applicant_category === "law_student" ? "Law Student" : "Advocate")}</td><td>${attachmentCell(row)}</td><td><span class="jlsc-reg-status jlsc-reg-status-${esc(statusClass(row.status))}">${esc(statusLabel(row.status))}</span></td><td>${esc(formatDate(row.created_at))}</td><td><div class="jlsc-reg-review-controls"><label class="jlsc-reg-sr-only" for="jlsc-reg-status-${esc(row.id)}">Status for ${esc(row.full_name)}</label><select class="input jlsc-reg-row-status" id="jlsc-reg-status-${esc(row.id)}" data-id="${esc(row.id)}">${Object.entries(statusLabels).map(([value, label]) => `<option value="${value}"${value === row.status ? " selected" : ""}>${label}</option>`).join("")}</select><label class="jlsc-reg-sr-only" for="jlsc-reg-note-${esc(row.id)}">Review note for ${esc(row.full_name)}</label><textarea class="input jlsc-reg-row-note" id="jlsc-reg-note-${esc(row.id)}" data-id="${esc(row.id)}" rows="2" placeholder="Review note">${esc(row.review_note || "")}</textarea><button type="button" class="btn btn-primary btn-sm jlsc-reg-row-save" data-id="${esc(row.id)}">Save review</button><span class="jlsc-reg-review-status" role="status" aria-live="polite"></span></div></td></tr>`).join("")}</tbody></table><p class="panel-sub">Showing ${visible.length} of ${rows.length} loaded submissions.</p>`;
}

async function load() {
  const box = $("#jlsc-reg-submissions-list");
  if (box) box.innerHTML = `<div class="state-msg">Loading submissions…</div>`;
  try {
    const result = await supabase.from("jlsc_registration_submissions")
      .select("id,applicant_id,tier_level,applied_position,applicant_category,full_name,fathers_name,cnic,residential_address,email,phone_whatsapp,university_or_bar,semester_or_practice,leadership_experience,statement_of_purpose,source_attribution,source_other,cv_file,certificates_files,projects_files,project_link,project_description,status,review_note,created_at")
      .order("created_at", { ascending: false }).limit(500);
    if (result.error) {
      rows = [];
      if (box) box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(result.error.message)}</div>`;
      return;
    }
    rows = result.data || [];
    renderRows();
  } catch (error) {
    rows = [];
    if (box) box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error?.message || "Could not load submissions.")}</div>`;
  }
}

async function loadBanner() {
  try {
    const result = await supabase.from("jlsc_registration_banner_settings")
      .select("title,subtitle,storage_path,image_url,alt_text,is_active").eq("id", true).maybeSingle();
    if (result.error || !result.data) return;
    const title = $("#jlsc-reg-banner-title");
    const subtitle = $("#jlsc-reg-banner-subtitle");
    const alt = $("#jlsc-reg-banner-alt");
    const active = $("#jlsc-reg-banner-active");
    if (title) title.value = result.data.title || "";
    if (subtitle) subtitle.value = result.data.subtitle || "";
    if (alt) alt.value = result.data.alt_text || "";
    if (active) active.checked = !!result.data.is_active;
  } catch (_) {
    const msg = $("#jlsc-reg-banner-msg");
    if (msg) msg.textContent = "Poster settings could not be loaded. Refresh the Admin panel and try again.";
  }
}

async function getAuthorizedAdmin() {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth?.user) throw new Error("Please sign in as an authorised Admin or Coordinator.");
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("role,is_blocked").eq("id", auth.user.id).maybeSingle();
  if (profileError || !profile || !["admin", "coordinator"].includes(profile.role) || profile.is_blocked) {
    throw new Error("Only an active Admin or Coordinator can manage JLSC recruitment.");
  }
  return auth.user;
}

async function saveBanner() {
  const msg = $("#jlsc-reg-banner-msg");
  const button = $("[data-act='jlsc-reg-banner-save']");
  const title = $("#jlsc-reg-banner-title");
  const subtitle = $("#jlsc-reg-banner-subtitle");
  const alt = $("#jlsc-reg-banner-alt");
  const active = $("#jlsc-reg-banner-active");
  const file = $("#jlsc-reg-banner-file")?.files?.[0];
  if (!title || !subtitle || !alt || !active || !button) {
    if (msg) msg.textContent = "Poster controls are unavailable. Refresh the Admin panel and try again.";
    return;
  }
  if (file && (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 30 * 1024 * 1024)) {
    if (msg) msg.textContent = "Choose a JPG, PNG or WebP image up to 30 MB.";
    return;
  }
  button.disabled = true;
  if (msg) msg.textContent = "Saving poster settings…";
  let path = "";
  try {
    const user = await getAuthorizedAdmin();
    let imageUrl = null;
    if (file) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-100);
      path = `jlsc/recruitment/${crypto.randomUUID()}-${safe}`;
      const upload = await supabase.storage.from("site-assets").upload(path, file, {
        upsert: false, contentType: file.type, cacheControl: "3600",
      });
      if (upload.error) throw upload.error;
      imageUrl = supabase.storage.from("site-assets").getPublicUrl(path).data?.publicUrl || "";
      if (!imageUrl) throw new Error("The uploaded poster URL could not be resolved.");
    }
    const patch = {
      id: true,
      title: title.value.trim(),
      subtitle: subtitle.value.trim(),
      alt_text: alt.value.trim(),
      is_active: $("#jlsc-reg-banner-active").checked,
      updated_by: user.id,
      ...(imageUrl ? { storage_path: path, image_url: imageUrl } : {}),
    };
    const { error } = await supabase.from("jlsc_registration_banner_settings").upsert(patch);
    if (error) throw error;
    if (msg) msg.textContent = "Recruitment poster settings saved and live.";
    path = "";
  } catch (error) {
    if (path) {
      try { await supabase.storage.from("site-assets").remove([path]); } catch (_) { /* Preserve the original save error for the Admin. */ }
    }
    if (msg) msg.textContent = error?.message || "Could not save the poster.";
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

async function openAttachment(button) {
  if (!button) return;
  const row = rows.find((item) => item.id === button.dataset.id);
  const path = button.dataset.path || "";
  const parts = path.split("/");
  const status = button.closest(".jlsc-reg-docs")?.querySelector(".jlsc-reg-doc-status");
  if (!row || parts.length !== 4 || parts[0] !== row.applicant_id || parts[1] !== row.id || !["cv", "certificates", "projects"].includes(parts[2])) {
    if (status) status.textContent = "This attachment reference is invalid.";
    return;
  }
  const tab = window.open("about:blank", "_blank");
  if (tab) {
    tab.opener = null;
    if (tab.document?.body) {
      tab.document.title = "Preparing secure document";
      tab.document.body.textContent = "Preparing secure document…";
    }
  }
  button.disabled = true;
  if (status) status.textContent = "Creating a secure, time-limited link…";
  try {
    const { data, error } = await supabase.storage.from("jlsc-applicant-documents").createSignedUrl(path, 300);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error("A secure link could not be created.");
    if (tab && !tab.closed) {
      tab.location.replace(data.signedUrl);
      if (status) status.textContent = "Secure link expires in 5 minutes.";
    } else {
      const link = document.createElement("a");
      link.href = data.signedUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `Open ${button.dataset.name || "document"}`;
      button.insertAdjacentElement("afterend", link);
      if (status) status.textContent = "Your browser blocked the new tab; use the link beside this button.";
    }
  } catch (error) {
    if (tab && !tab.closed) tab.close();
    if (status) status.textContent = error?.message || "The attachment could not be opened.";
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

async function saveReview(button) {
  if (!button) return;
  const row = rows.find((item) => item.id === button.dataset.id);
  const tr = button.closest("tr");
  const statusInput = tr?.querySelector(".jlsc-reg-row-status");
  const noteInput = tr?.querySelector(".jlsc-reg-row-note");
  const feedback = tr?.querySelector(".jlsc-reg-review-status");
  if (!row || !statusInput || !noteInput) {
    if (feedback) feedback.textContent = "Review controls are unavailable. Refresh the table and try again.";
    return;
  }
  const nextStatus = statusInput.value;
  if (!Object.hasOwn(statusLabels, nextStatus)) {
    if (feedback) feedback.textContent = "Choose a valid review status.";
    return;
  }

  button.disabled = true;
  button.textContent = "Saving…";
  if (feedback) feedback.textContent = "Saving review…";
  try {
    const user = await getAuthorizedAdmin();
    const result = await supabase.from("jlsc_registration_submissions")
      .update({
        status: nextStatus,
        review_note: noteInput.value.trim() || null,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .select("id,status,review_note").single();
    if (result.error) throw result.error;
    if (feedback) feedback.textContent = "Review saved.";
    await load();
  } catch (error) {
    if (feedback) feedback.textContent = error?.message || "Could not save this review.";
    if (button.isConnected) button.textContent = "Retry save";
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

function exportCsv() {
  const columns = [["Reference", "id"], ["Full name", "full_name"], ["Father's name", "fathers_name"], ["CNIC", "cnic"], ["Tier", "tier_level"], ["Position", "applied_position"], ["Category", "applicant_category"], ["Email", "email"], ["Phone / WhatsApp", "phone_whatsapp"], ["University / Bar", "university_or_bar"], ["Semester / practice", "semester_or_practice"], ["Status", "status"], ["Submitted", "created_at"]];
  const csv = [columns.map(([label]) => csvCell(label)).join(","), ...filteredRows().map((row) => columns.map(([, key]) => csvCell(key === "id" ? String(row[key] || "").slice(0, 8).toUpperCase() : row[key])).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `jlsc-registration-submissions-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function initJlscRegistrationAdmin() {
  const root = mount();
  if (!root || root.dataset.jlscRegistrationAdminReady === "true") return;
  try {
    const user = await getAuthorizedAdmin();
    const profileResult = await supabase.from("profiles").select("role,is_blocked").eq("id", user.id).maybeSingle();
    const profile = profileResult.data;
    if (profileResult.error || !profile || !["admin", "coordinator"].includes(profile.role) || profile.is_blocked) {
      root.innerHTML = `<div class="empty-box">Authorised Admin access is required for JLSC recruitment controls.</div>`;
      return;
    }
    const identity = $("#jlsc-registration-admin-identity");
    if (identity) {
      identity.textContent = user.email?.toLowerCase().startsWith("j2443")
        ? `Verified admin account · ${user.email}`
        : `Active ${profile.role} account · ${user.email || "signed in"}`;
    }
    root.dataset.jlscRegistrationAdminReady = "true";
    root.addEventListener("click", async (event) => {
      if (!(event.target instanceof Element)) return;
      const docButton = event.target.closest(".jlsc-reg-document-open");
      if (docButton) { await openAttachment(docButton); return; }
      const review = event.target.closest(".jlsc-reg-row-save");
      if (review) { await saveReview(review); return; }
      const button = event.target.closest("[data-act]");
      if (!button) return;
      if (button.dataset.act === "jlsc-reg-banner-save") await saveBanner();
      else if (button.dataset.act === "jlsc-reg-refresh") await load();
      else if (button.dataset.act === "jlsc-reg-export") exportCsv();
    });
    root.addEventListener("input", (event) => {
      if (event.target instanceof Element && event.target.id === "jlsc-reg-filter-position") renderRows();
    });
    root.addEventListener("change", (event) => {
      if (event.target instanceof Element && event.target.matches("#jlsc-reg-filter-tier,#jlsc-reg-filter-status")) renderRows();
    });
    await Promise.all([loadBanner(), load()]);
  } catch (error) {
    root.innerHTML = `<div class="empty-box">${esc(error?.message || "Authorised Admin access is required for JLSC recruitment controls.")}</div>`;
  }
}
