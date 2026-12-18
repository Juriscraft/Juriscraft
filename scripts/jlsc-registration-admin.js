// Admin review module for JLSC recruitment registration submissions.
// Rendered inside the "JLSC Accounts, Central Cabinet & Documents" admin panel
// (container element must already exist: #pn-jlscaccounts).
import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
const DOCUMENT_BUCKET = "jlsc-applicant-documents";
const STATUS_LABEL = { submitted: "Submitted", under_review: "Under review", shortlisted: "Shortlisted", selected: "Selected", rejected: "Not selected", changes_requested: "Changes requested" };
const STATUS_OPTIONS = Object.keys(STATUS_LABEL);
let JC_REG_STATUS = "all";
const BANNER_TABLE = "jlsc_registration_banner_settings";
const BANNER_BUCKET = "site-assets";
const BANNER_PREFIX = "jlsc/registration/";
const BANNER_MAX_BYTES = 30 * 1024 * 1024;
const BANNER_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
let JC_REG_BANNER = null;

function ensureContainer() {
  const panel = $("#pn-jlscaccounts");
  if (!panel) return null;
  let wrap = $("#jlsc-registration-admin-wrap");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "jlsc-registration-admin-wrap";
    wrap.className = "card detail-card";
    wrap.style.marginTop = "14px";
    wrap.innerHTML = `
      <h3>Registration applicants</h3>
      <p class="panel-sub">Review recruitment registrations, change status, and resolve a stuck account's duplicate-identity or incomplete-profile error from here.</p>
      <div class="card detail-card" id="jlsc-reg-banner-editor" style="margin-bottom:14px">
        <h4>Recruitment poster</h4>
        <p class="panel-sub">Shown on the public registration page while it is switched on. Poster images (JPG, PNG or WebP) up to 30 MB.</p>
        <div class="field-group"><label for="jlsc-reg-banner-title">Heading</label><input class="input" id="jlsc-reg-banner-title" maxlength="200"></div>
        <div class="field-group"><label for="jlsc-reg-banner-subtitle">Description</label><textarea class="input" id="jlsc-reg-banner-subtitle" rows="3" maxlength="600"></textarea></div>
        <div class="field-group"><label for="jlsc-reg-banner-alt">Image description (alt text)</label><input class="input" id="jlsc-reg-banner-alt" maxlength="200"></div>
        <div class="field-group"><label for="jlsc-reg-banner-file">Poster image</label><input class="input" id="jlsc-reg-banner-file" type="file" accept="image/jpeg,image/png,image/webp"><div class="row-sub" id="jlsc-reg-banner-current"></div></div>
        <label class="check-row"><input type="checkbox" id="jlsc-reg-banner-active"> Show the poster on the public registration page</label>
        <div><button class="btn btn-primary btn-sm" data-act="jlsc-reg-banner-save">Save poster</button> <span class="row-sub" id="jlsc-reg-banner-status" role="status"></span></div>
      </div>
      <div class="field-row" style="grid-template-columns:1fr auto">
        <div class="field-group" style="margin-bottom:0"><input class="input" id="jlsc-reg-search" placeholder="Search by name or CNIC"></div>
        <select class="input" id="jlsc-reg-status-filter" style="width:auto">
          <option value="all">All statuses</option>
          ${STATUS_OPTIONS.map(s => `<option value="${esc(s)}">${esc(STATUS_LABEL[s])}</option>`).join("")}
        </select>
      </div>
      <div id="jlsc-reg-admin-list"><div class="state-msg">Loading…</div></div>`;
    panel.appendChild(wrap);
    $("#jlsc-reg-status-filter").addEventListener("change", (e) => { JC_REG_STATUS = e.target.value; loadJlscRegistrationAdminList(); });
    $("#jlsc-reg-search").addEventListener("input", () => loadJlscRegistrationAdminList());
  }
  return wrap;
}

function documentEntries(files) {
  const list = Array.isArray(files) ? files : (files ? [files] : []);
  return list.map((f) => {
    const path = f?.path || f?.storage_path || f;
    if (!path || typeof path !== "string") return null;
    return { path, name: f?.name || path.split("/").pop() };
  }).filter(Boolean);
}

// Private applicant files are never given a long-lived URL: a fresh 5-minute link is
// signed every time the reviewer clicks, so an expired link just needs another click.
async function openJlscRegistrationDocument(path) {
  const win = window.open("about:blank", "_blank");
  if (win) win.opener = null;
  const { data, error } = await supabase.storage.from(DOCUMENT_BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) {
    if (win) win.close();
    alert(error?.message || "Could not create a secure link for this document.");
    return;
  }
  if (win) win.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

async function loadJlscRegistrationBanner() {
  const status = $("#jlsc-reg-banner-status");
  const { data, error } = await supabase.from(BANNER_TABLE).select("title,subtitle,storage_path,image_url,alt_text,is_active").eq("id", true).maybeSingle();
  if (error) { if (status) status.textContent = error.message; return; }
  JC_REG_BANNER = data || {};
  $("#jlsc-reg-banner-title").value = JC_REG_BANNER.title || "";
  $("#jlsc-reg-banner-subtitle").value = JC_REG_BANNER.subtitle || "";
  $("#jlsc-reg-banner-alt").value = JC_REG_BANNER.alt_text || "";
  $("#jlsc-reg-banner-active").checked = JC_REG_BANNER.is_active === true;
  const current = $("#jlsc-reg-banner-current");
  if (current) current.textContent = JC_REG_BANNER.image_url ? "A poster image is saved. Choose a file only to replace it." : "No poster image saved yet.";
}

async function saveJlscRegistrationBanner() {
  const status = $("#jlsc-reg-banner-status");
  const say = (text) => { if (status) status.textContent = text; };
  const file = $("#jlsc-reg-banner-file").files?.[0] || null;
  const oldPath = JC_REG_BANNER?.storage_path || "";
  let path = oldPath;
  let imageUrl = JC_REG_BANNER?.image_url || "";
  let uploadedPath = "";
  if (file) {
    const ext = BANNER_TYPES[file.type];
    if (!ext) { say("Poster must be a JPG, PNG or WebP image."); return; }
    if (file.size > 30 * 1024 * 1024) { say("Poster is too large. The limit is 30 MB."); return; }
    path = `${BANNER_PREFIX}poster-${crypto.randomUUID()}.${ext}`;
    say("Uploading poster…");
    const up = await supabase.storage.from(BANNER_BUCKET).upload(path, file, { upsert: false, contentType: file.type, cacheControl: "3600" });
    if (up.error) { say(up.error.message); return; }
    uploadedPath = path;
    imageUrl = supabase.storage.from(BANNER_BUCKET).getPublicUrl(path).data?.publicUrl || "";
    if (!imageUrl) {
      await supabase.storage.from(BANNER_BUCKET).remove([uploadedPath]);
      say("The poster uploaded but its public address could not be created. Nothing was saved.");
      return;
    }
  }
  const { data: userData } = await supabase.auth.getUser();
  const { error } = await supabase.from(BANNER_TABLE).update({
    title: $("#jlsc-reg-banner-title").value.trim(),
    subtitle: $("#jlsc-reg-banner-subtitle").value.trim(),
    alt_text: $("#jlsc-reg-banner-alt").value.trim(),
    storage_path: path || null,
    image_url: imageUrl || null,
    is_active: $("#jlsc-reg-banner-active").checked,
    updated_by: userData?.user?.id || null,
  }).eq("id", true);
  if (error) {
    if (uploadedPath) await supabase.storage.from(BANNER_BUCKET).remove([uploadedPath]);
    say(error.message);
    return;
  }
  // Only clean up posters this panel created; never touch other site-assets files.
  if (uploadedPath && oldPath && oldPath !== uploadedPath && oldPath.startsWith(BANNER_PREFIX)) {
    await supabase.storage.from(BANNER_BUCKET).remove([oldPath]);
  }
  $("#jlsc-reg-banner-file").value = "";
  await loadJlscRegistrationBanner();
  say("Poster saved.");
}

async function loadJlscRegistrationAdminList() {
  const box = $("#jlsc-reg-admin-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  let query = supabase.from("jlsc_registration_submissions").select("*").order("created_at", { ascending: false }).limit(200);
  if (JC_REG_STATUS !== "all") query = query.eq("status", JC_REG_STATUS);
  const { data, error } = await query;
  if (error) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(error.message)}</div>`; return; }
  const q = ($("#jlsc-reg-search")?.value || "").trim().toLowerCase();
  const rows = (data || []).filter(r => !q || (r.full_name || "").toLowerCase().includes(q) || (r.cnic || "").toLowerCase().includes(q));
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No matching registrations.</div>`; return; }

  const cnicList = [...new Set(rows.map(r => r.cnic).filter(Boolean))];
  const { data: linkedProfiles } = cnicList.length
    ? await supabase.from("profiles").select("id,cnic,role,profile_completed,identity_duplicate_allowed,profile_completion_override,member_id").in("cnic", cnicList)
    : { data: [] };
  const profileByCnic = new Map((linkedProfiles || []).map(p => [p.cnic, p]));

  box.innerHTML = `<div class="table-scroll"><table class="table"><thead><tr><th>Applicant</th><th>Position / tier</th><th>Status</th><th>Account status</th><th>Documents</th><th>Submitted</th><th>Actions</th></tr></thead><tbody>${rows.map(r => {
    const linked = profileByCnic.get(r.cnic);
    let accountState = "No linked account found";
    if (linked) {
      const bits = [];
      if (!linked.profile_completed) bits.push("profile incomplete");
      if (linked.identity_duplicate_allowed) bits.push("duplicate-exempt");
      if (linked.profile_completion_override) bits.push("admin override on");
      accountState = (linked.member_id ? linked.member_id + " — " : "") + (bits.length ? bits.join(", ") : "OK");
    }
    return `
    <tr data-reg-id="${esc(r.id)}" data-cnic="${esc(r.cnic || "")}">
      <td><strong>${esc(r.full_name)}</strong><div class="row-sub">${esc(r.reference_code || r.reference_number || "")} · CNIC ${esc(r.cnic || "—")}</div></td>
      <td>${esc(r.applied_position || "")}<div class="row-sub">${esc(r.tier_level || "")}</div></td>
      <td>
        <select class="input jlsc-reg-status-select" style="width:auto">
          ${STATUS_OPTIONS.map(s => `<option value="${esc(s)}" ${s === r.status ? "selected" : ""}>${esc(STATUS_LABEL[s])}</option>`).join("")}
        </select>
      </td>
      <td>${esc(accountState)}</td>
      <td><button class="btn btn-ghost btn-sm" data-act="jlsc-reg-view-docs" data-id="${esc(r.id)}">View documents</button></td>
      <td>${r.created_at ? esc(new Date(r.created_at).toLocaleDateString()) : ""}</td>
      <td>
        <input class="input jlsc-reg-note" style="width:140px;display:inline-block" placeholder="Review note" value="${esc(r.review_note || "")}">
        <button class="btn btn-primary btn-sm" data-act="jlsc-reg-save" data-id="${esc(r.id)}">Save</button>
        ${linked ? `<button class="btn btn-ghost btn-sm" data-act="jlsc-reg-fix-duplicate" data-id="${esc(linked.id)}" title="Exempt this account from the one-CNIC-per-account rule">Allow duplicate ID</button>
        <button class="btn btn-ghost btn-sm" data-act="jlsc-reg-fix-incomplete" data-id="${esc(linked.id)}" title="Unlock the account even though required fields are missing">Force-complete profile</button>` : ""}
      </td>
      <td><div class="jlsc-reg-docs" id="jlsc-reg-docs-${esc(r.id)}" hidden></div></td>
    </tr>`;
  }).join("")}</tbody></table></div>`;
}

async function saveJlscRegistrationRow(id) {
  const row = document.querySelector(`tr[data-reg-id="${CSS.escape(id)}"]`); if (!row) return;
  const status = row.querySelector(".jlsc-reg-status-select")?.value;
  const review_note = row.querySelector(".jlsc-reg-note")?.value.trim() || null;
  const { data: userData } = await supabase.auth.getUser();
  const { error } = await supabase.from("jlsc_registration_submissions").update({
    status, review_note, reviewed_at: new Date().toISOString(), reviewed_by: userData.user?.id || null,
  }).eq("id", id);
  if (error) { alert(error.message); return; }
  loadJlscRegistrationAdminList();
}

async function viewJlscRegistrationDocuments(id) {
  const box = document.getElementById(`jlsc-reg-docs-${id}`); if (!box) return;
  const showing = !box.hidden;
  if (showing) { box.hidden = true; return; }
  box.hidden = false; box.innerHTML = "Loading…";
  const { data, error } = await supabase.from("jlsc_registration_submissions").select("cv_file,certificates_files,projects_files,project_link,project_description").eq("id", id).single();
  if (error) { box.innerHTML = esc(error.message); return; }
  const button = (entry, label) => `<button type="button" class="btn btn-ghost btn-sm jlsc-reg-document-open" data-act="jlsc-reg-open-doc" data-path="${esc(entry.path)}" title="${esc(entry.name)}">${esc(label)}</button>`;
  const cv = documentEntries(data.cv_file).map((entry) => button(entry, "View / Download CV"));
  const certs = documentEntries(data.certificates_files).map((entry) => button(entry, `Certificate: ${entry.name}`));
  const projects = documentEntries(data.projects_files).map((entry) => button(entry, `Project: ${entry.name}`));
  const link = /^https?:\/\//i.test(data.project_link || "") ? `<a class="jlsc-reg-project-link" href="${esc(data.project_link)}" target="_blank" rel="noopener noreferrer">Project link</a>` : "";
  const description = data.project_description ? `<div class="jlsc-reg-project-description">${esc(data.project_description)}</div>` : "";
  const parts = [...cv, ...certs, ...projects];
  box.innerHTML = parts.length || link || description
    ? `${parts.join("")}${link}${description}<div class="jlsc-reg-doc-status">Each click creates a fresh secure link that expires after 5 minutes.</div>`
    : "No documents attached.";
}

async function resolveDuplicateIdentity(profileId) {
  if (!window.confirm("Allow this account to share its CNIC with another account? This is an admin-only exception.")) return;
  const { error } = await supabase.from("profiles").update({ identity_duplicate_allowed: true }).eq("id", profileId);
  if (error) { alert(error.message); return; }
  loadJlscRegistrationAdminList();
}

async function resolveIncompleteProfile(profileId) {
  if (!window.confirm("Force this account's profile to be treated as complete, even though required fields are missing?")) return;
  const { error } = await supabase.from("profiles").update({ profile_completion_override: true }).eq("id", profileId);
  if (error) { alert(error.message); return; }
  loadJlscRegistrationAdminList();
}

document.addEventListener("click", async (e) => {
  const save = e.target.closest("[data-act='jlsc-reg-save']"); if (save) { await saveJlscRegistrationRow(save.dataset.id); return; }
  const view = e.target.closest("[data-act='jlsc-reg-view-docs']"); if (view) { await viewJlscRegistrationDocuments(view.dataset.id); return; }
  const open = e.target.closest("[data-act='jlsc-reg-open-doc']"); if (open) { await openJlscRegistrationDocument(open.dataset.path); return; }
  const banner = e.target.closest("[data-act='jlsc-reg-banner-save']"); if (banner) { await saveJlscRegistrationBanner(); return; }
  const dup = e.target.closest("[data-act='jlsc-reg-fix-duplicate']"); if (dup) { await resolveDuplicateIdentity(dup.dataset.id); return; }
  const inc = e.target.closest("[data-act='jlsc-reg-fix-incomplete']"); if (inc) { await resolveIncompleteProfile(inc.dataset.id); return; }
});

export async function initJlscRegistrationAdmin() {
  if (!ensureContainer()) return;
  await Promise.all([loadJlscRegistrationBanner(), loadJlscRegistrationAdminList()]);
}
