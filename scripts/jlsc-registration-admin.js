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

async function signedLinks(files) {
  const list = Array.isArray(files) ? files : (files ? [files] : []);
  const links = await Promise.all(list.map(async (f) => {
    const path = f?.path || f?.storage_path || f;
    if (!path || typeof path !== "string") return null;
    const { data } = await supabase.storage.from(DOCUMENT_BUCKET).createSignedUrl(path, 300);
    return data?.signedUrl ? { url: data.signedUrl, name: f?.name || path.split("/").pop() } : null;
  }));
  return links.filter(Boolean);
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
  const { data, error } = await supabase.from("jlsc_registration_submissions").select("cv_file,certificates_files,projects_files").eq("id", id).single();
  if (error) { box.innerHTML = esc(error.message); return; }
  const [cv, certs, projects] = await Promise.all([
    signedLinks(data.cv_file), signedLinks(data.certificates_files), signedLinks(data.projects_files),
  ]);
  const all = [...cv.map(x => ({ ...x, group: "CV" })), ...certs.map(x => ({ ...x, group: "Certificate" })), ...projects.map(x => ({ ...x, group: "Project" }))];
  box.innerHTML = all.length
    ? all.map(d => `<a href="${esc(d.url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">${esc(d.group)}: ${esc(d.name)}</a>`).join(" ")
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
  const dup = e.target.closest("[data-act='jlsc-reg-fix-duplicate']"); if (dup) { await resolveDuplicateIdentity(dup.dataset.id); return; }
  const inc = e.target.closest("[data-act='jlsc-reg-fix-incomplete']"); if (inc) { await resolveIncompleteProfile(inc.dataset.id); return; }
});

export async function initJlscRegistrationAdmin() {
  if (!ensureContainer()) return;
  await loadJlscRegistrationAdminList();
}
