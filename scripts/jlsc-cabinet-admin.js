import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const FUNCTION_NAME = "jlsc-cabinet-elections";
const esc = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
let initialized = false;
let stages = [];
let applications = [];
let editingStageId = null;
let applicationOffset = 0;
let applicationHasMore = false;

async function callAdmin(payload) {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body: payload });
  if (error) {
    let message = error.message || "Cabinet election Admin request failed.";
    if (error.context) {
      try { const response = await error.context.json(); if (response?.error) message = response.error; } catch { /* Keep SDK error. */ }
    }
    throw new Error(message);
  }
  if (!data?.ok) throw new Error(data?.error || "Cabinet election Admin request failed.");
  return data.data;
}

const setAdminMessage = (text, isError = false) => {
  const element = document.querySelector("#jlsc-election-admin-message");
  if (!element) return;
  element.textContent = text;
  element.style.color = isError ? "var(--danger, #a33d36)" : "var(--muted, #65716b)";
};

const localInputDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
const apiDate = (value) => value ? new Date(value).toISOString() : null;

function ensureAdminMarkup() {
  const panel = document.querySelector("#pn-jlsccontent");
  if (!panel) return null;
  let root = document.querySelector("#jlsc-cabinet-election-admin");
  if (root) return root;
  root = document.createElement("section");
  root.id = "jlsc-cabinet-election-admin";
  root.className = "card detail-card jlsc-election-admin";
  root.innerHTML = `
    <div class="panel-head"><div><p class="jlsc-admin-kicker">JLSC Central Cabinet</p><h2>Phased elections &amp; applicant review</h2><p class="panel-sub">Admin-only controls. Changes are checked by the server against your active JurisCraft Admin account. Applicant details remain private and CSV exports contain personal information.</p></div><a class="btn btn-ghost btn-sm" href="/central-cabinet-elections" target="_blank" rel="noopener noreferrer">Open public page</a></div>
    <div class="jlsc-admin-election-grid">
      <div class="jlsc-admin-election-card">
        <h3>Election phases</h3>
        <div class="jlsc-admin-table-wrap" id="jlsc-election-admin-stages"><div class="state-msg">Loading phases…</div></div>
        <div class="jlsc-admin-form">
          <h4 id="jlsc-election-stage-form-title">Create or edit a phase</h4>
          <input type="hidden" id="jlsc-election-stage-id">
          <div class="jlsc-admin-fields">
            <label>URL slug<input class="input" id="jlsc-election-stage-slug" maxlength="100" placeholder="general-secretary"></label>
            <label>Phase order<input class="input" id="jlsc-election-stage-order" type="number" min="1" max="20" value="1"></label>
            <label class="wide">Public title<input class="input" id="jlsc-election-stage-title" maxlength="180" placeholder="National General Secretary Selection"></label>
            <label>Phase status<select class="input" id="jlsc-election-stage-status"><option value="draft">Draft (private)</option><option value="announced">Announced</option><option value="open">Open for applications</option><option value="closed">Closed</option><option value="completed">Completed</option></select></label>
            <label>Opens at<input class="input" id="jlsc-election-stage-opens" type="datetime-local"></label>
            <label>Closes at<input class="input" id="jlsc-election-stage-closes" type="datetime-local"></label>
            <label class="wide">Available office designations (one exact name per line)<textarea class="input" id="jlsc-election-stage-positions" rows="4" placeholder="National President&#10;Senior National Vice President"></textarea><small>Use the existing Central Cabinet designation names shown in the directory.</small></label>
            <label class="wide">Public announcement<textarea class="input" id="jlsc-election-stage-announcement" rows="5" maxlength="6000" placeholder="Eligibility notes, process, dates and applicant instructions"></textarea></label>
          </div>
          <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="jlsc-election-stage-save">Save phase</button><button class="btn btn-ghost btn-sm" data-act="jlsc-election-stage-new">Clear / new phase</button></div>
        </div>
      </div>
      <div class="jlsc-admin-election-card">
        <div class="jlsc-admin-app-heading"><div><h3>Applications</h3><p class="panel-sub">Review applicant information and record a selection outcome.</p></div><button class="btn btn-ghost btn-sm" data-act="jlsc-election-app-refresh">Refresh</button></div>
        <div class="jlsc-admin-filters"><label>Phase<select class="input" id="jlsc-election-app-stage"><option value="">All phases</option></select></label><label>Status<select class="input" id="jlsc-election-app-status"><option value="">All statuses</option><option value="submitted">Submitted</option><option value="under_review">Under review</option><option value="selected">Selected</option><option value="rejected">Rejected</option></select></label></div>
        <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="jlsc-election-app-export">Download CSV</button><span id="jlsc-election-export-status" class="field-msg" role="status" aria-live="polite"></span></div>
        <div class="jlsc-admin-table-wrap" id="jlsc-election-admin-applications"><div class="state-msg">Loading applications…</div></div>
      </div>
    </div>
    <p id="jlsc-election-admin-message" class="field-msg" role="status" aria-live="polite"></p>`;
  panel.append(root);
  return root;
}

function renderStageList() {
  const list = document.querySelector("#jlsc-election-admin-stages");
  const filter = document.querySelector("#jlsc-election-app-stage");
  if (!list) return;
  if (!stages.length) {
    list.innerHTML = `<div class="empty-box">No phases exist yet. Create the first phase below.</div>`;
    if (filter) filter.innerHTML = `<option value="">All phases</option>`;
    return;
  }
  list.innerHTML = `<table class="table"><thead><tr><th>Phase</th><th>Status</th><th>Offices</th><th></th></tr></thead><tbody>${stages.map((stage) => `<tr><td><strong>${esc(stage.phase_order)}. ${esc(stage.title)}</strong><div class="row-sub">${esc(stage.slug)}</div></td><td>${esc(stage.status.replaceAll("_", " "))}</td><td>${(stage.positions || []).map(esc).join("<br>")}</td><td><button class="btn btn-ghost btn-sm" data-act="jlsc-election-stage-edit" data-id="${esc(stage.id)}">Edit</button></td></tr>`).join("")}</tbody></table>`;
  if (filter) {
    const selected = filter.value;
    filter.innerHTML = `<option value="">All phases</option>${stages.map((stage) => `<option value="${esc(stage.id)}">${esc(stage.phase_order)}. ${esc(stage.title)}</option>`).join("")}`;
    filter.value = stages.some((stage) => stage.id === selected) ? selected : "";
  }
}

function clearStageForm() {
  editingStageId = null;
  document.querySelector("#jlsc-election-stage-id").value = "";
  document.querySelector("#jlsc-election-stage-slug").value = "";
  document.querySelector("#jlsc-election-stage-order").value = String(stages.length + 1);
  document.querySelector("#jlsc-election-stage-title").value = "";
  document.querySelector("#jlsc-election-stage-status").value = "draft";
  document.querySelector("#jlsc-election-stage-opens").value = "";
  document.querySelector("#jlsc-election-stage-closes").value = "";
  document.querySelector("#jlsc-election-stage-positions").value = "";
  document.querySelector("#jlsc-election-stage-announcement").value = "";
  document.querySelector("#jlsc-election-stage-form-title").textContent = "Create or edit a phase";
}

function editStage(id) {
  const stage = stages.find((item) => item.id === id);
  if (!stage) return;
  editingStageId = stage.id;
  document.querySelector("#jlsc-election-stage-id").value = stage.id;
  document.querySelector("#jlsc-election-stage-slug").value = stage.slug;
  document.querySelector("#jlsc-election-stage-order").value = String(stage.phase_order);
  document.querySelector("#jlsc-election-stage-title").value = stage.title;
  document.querySelector("#jlsc-election-stage-status").value = stage.status;
  document.querySelector("#jlsc-election-stage-opens").value = localInputDate(stage.opens_at);
  document.querySelector("#jlsc-election-stage-closes").value = localInputDate(stage.closes_at);
  document.querySelector("#jlsc-election-stage-positions").value = (stage.positions || []).join("\n");
  document.querySelector("#jlsc-election-stage-announcement").value = stage.announcement || "";
  document.querySelector("#jlsc-election-stage-form-title").textContent = `Edit phase ${stage.phase_order}`;
  document.querySelector("#jlsc-election-stage-title").focus();
}

async function loadStages() {
  const result = await callAdmin({ action: "admin_list_stages" });
  stages = result || [];
  renderStageList();
}

async function loadApplications({ append = false } = {}) {
  const list = document.querySelector("#jlsc-election-admin-applications");
  if (!list) return;
  if (!append) {
    applicationOffset = 0;
    applications = [];
    list.innerHTML = `<div class="state-msg">Loading applications…</div>`;
  }
  try {
    const stageId = document.querySelector("#jlsc-election-app-stage")?.value || "";
    const status = document.querySelector("#jlsc-election-app-status")?.value || "";
    const result = await callAdmin({ action: "admin_list_applications", stage_id: stageId, status, limit: 200, offset: applicationOffset });
    const rows = result.rows || [];
    applications = append ? [...applications, ...rows] : rows;
    applicationOffset += rows.length;
    applicationHasMore = rows.length === 200 && applicationOffset < 10000;
    renderApplications();
  } catch (error) {
    list.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error.message)}</div>`;
  }
}

function renderApplications() {
  const list = document.querySelector("#jlsc-election-admin-applications");
  if (!list) return;
  if (!applications.length) {
    list.innerHTML = `<div class="empty-box">No applications match these filters.</div>`;
    return;
  }
  const stageName = (id) => stages.find((stage) => stage.id === id)?.title || "Phase";
  list.innerHTML = `<table class="table"><thead><tr><th>Applicant</th><th>Phase / office</th><th>Location</th><th>Status</th><th>Submitted</th><th>Decision / action</th></tr></thead><tbody>${applications.map((row) => {
    const final = ["selected", "rejected"].includes(row.status);
    const date = row.submitted_at ? new Date(row.submitted_at).toLocaleString() : "—";
    const buttons = final ? "" : `<div class="jlsc-election-admin-actions"><button class="btn btn-ghost btn-sm" data-act="jlsc-election-review" data-id="${esc(row.id)}" data-status="under_review">Review</button><button class="btn btn-primary btn-sm" data-act="jlsc-election-review" data-id="${esc(row.id)}" data-status="selected">Select</button><button class="btn btn-ghost btn-sm" data-act="jlsc-election-review" data-id="${esc(row.id)}" data-status="rejected">Reject</button></div>`;
    return `<tr><td><strong>${esc(row.full_name)}</strong><div><a href="mailto:${esc(row.email)}">${esc(row.email)}</a></div></td><td>${esc(stageName(row.stage_id))}<div class="row-sub">${esc(row.office_designation)}</div></td><td>${esc([row.city, row.district_name, row.province_name].filter(Boolean).join(", "))}</td><td>${esc(row.status.replaceAll("_", " "))}</td><td>${esc(date)}</td><td>${row.decision_note ? `<div class="row-sub">${esc(row.decision_note)}</div>` : ""}${buttons}</td></tr>`;
  }).join()}</tbody></table><p class="jlsc-admin-result-count">Showing ${applications.length} application${applications.length === 1 ? "" : "s"}${applicationOffset >= 10000 ? " (10,000-record display cap; CSV export can retrieve further records)" : ""}.</p>${applicationHasMore ? `<div class="form-actions"><button class="btn btn-ghost btn-sm" data-act="jlsc-election-app-more">Load next 200</button></div>` : ""}`;
}

async function saveStage() {
  const button = document.querySelector("[data-act='jlsc-election-stage-save']");
  const payload = {
    action: "admin_save_stage",
    id: editingStageId,
    slug: document.querySelector("#jlsc-election-stage-slug").value.trim(),
    phase_order: Number(document.querySelector("#jlsc-election-stage-order").value),
    title: document.querySelector("#jlsc-election-stage-title").value.trim(),
    status: document.querySelector("#jlsc-election-stage-status").value,
    opens_at: apiDate(document.querySelector("#jlsc-election-stage-opens").value),
    closes_at: apiDate(document.querySelector("#jlsc-election-stage-closes").value),
    positions: document.querySelector("#jlsc-election-stage-positions").value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
    announcement: document.querySelector("#jlsc-election-stage-announcement").value.trim(),
  };
  if (!payload.slug || !payload.title || !payload.positions.length) {
    setAdminMessage("Phase slug, title and at least one designation are required.", true);
    return;
  }
  if (button) button.disabled = true;
  setAdminMessage("Saving phase through the secure Admin service…");
  try {
    await callAdmin(payload);
    await loadStages();
    clearStageForm();
    setAdminMessage("Phase saved. Public visibility follows its current status and dates.");
  } catch (error) {
    setAdminMessage(error.message, true);
  } finally { if (button) button.disabled = false; }
}

async function reviewApplication(button) {
  const id = button.dataset.id;
  const status = button.dataset.status;
  const row = applications.find((item) => item.id === id);
  if (!row) return;
  if (["selected", "rejected"].includes(status)
      && !window.confirm(`Record a final ${status} decision for ${row.full_name} (${row.office_designation})? This final decision cannot be changed from this panel.`)) return;
  let note = "";
  if (status === "rejected") {
    note = window.prompt("Add a brief reason for rejection:", "") || "";
    if (note.trim().length < 3) return setAdminMessage("A brief rejection reason is required.", true);
  } else if (status === "selected") {
    note = window.prompt(`Optional selection note for ${row.full_name}:`, "") || "";
  }
  button.disabled = true;
  try {
    await callAdmin({ action: "admin_review_application", id, status, decision_note: note.trim() });
    setAdminMessage(`Application marked ${status.replaceAll("_", " ")}.`);
    await loadApplications();
  } catch (error) {
    setAdminMessage(error.message, true);
  } finally { button.disabled = false; }
}

const csvCell = (value) => {
  let safe = String(value ?? "");
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(safe)) safe = `'${safe}`;
  return `"${safe.replaceAll('"', '""')}"`;
};
async function exportApplications() {
  const status = document.querySelector("#jlsc-election-app-status")?.value || "";
  const stageId = document.querySelector("#jlsc-election-app-stage")?.value || "";
  const message = document.querySelector("#jlsc-election-export-status");
  const button = document.querySelector("[data-act='jlsc-election-app-export']");
  if (button) button.disabled = true;
  if (message) message.textContent = "Preparing protected export…";
  try {
    const rows = [];
    let offset = 0;
    while (offset < 10000) {
      const result = await callAdmin({ action: "admin_export_applications", stage_id: stageId, status, offset, limit: 500 });
      rows.push(...(result.rows || []));
      if (!result.rows?.length || result.rows.length < 500) break;
      offset += 500;
    }
    if (rows.length >= 10000) throw new Error("The export reached the 10,000-record safety limit. Apply a phase or status filter and export again.");
    const columns = [
      ["Reference", "id"], ["Phase", "stage_id"], ["Office", "office_designation"], ["Full name", "full_name"],
      ["Email", "email"], ["Province", "province_name"], ["District", "district_name"], ["City", "city"],
      ["Status", "status"], ["Decision note", "decision_note"], ["Submitted at", "submitted_at"],
      ["Reviewed at", "reviewed_at"], ["Terms version", "terms_version"], ["Terms accepted at", "terms_accepted_at"],
    ];
    const csv = [columns.map(([title]) => csvCell(title)).join(","), ...rows.map((row) => columns.map(([, key]) => csvCell(key === "stage_id" ? stages.find((stage) => stage.id === row.stage_id)?.title || row.stage_id : row[key])).join(","))].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `jlsc-central-cabinet-applications-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    if (message) message.textContent = `${rows.length} application record${rows.length === 1 ? "" : "s"} downloaded. Keep this file private.`;
  } catch (error) {
    if (message) message.textContent = error.message || "Export failed.";
    setAdminMessage(error.message, true);
  } finally { if (button) button.disabled = false; }
}

export async function initJlscCabinetElectionAdmin() {
  const root = ensureAdminMarkup();
  if (!root) return;
  if (!initialized) {
    initialized = true;
    root.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-act]");
      if (!button) return;
      if (button.dataset.act === "jlsc-election-stage-save") await saveStage();
      else if (button.dataset.act === "jlsc-election-stage-new") clearStageForm();
      else if (button.dataset.act === "jlsc-election-app-refresh") await loadApplications();
      else if (button.dataset.act === "jlsc-election-app-more") await loadApplications({ append: true });
      else if (button.dataset.act === "jlsc-election-app-export") await exportApplications();
      else if (button.dataset.act === "jlsc-election-stage-edit") editStage(button.dataset.id);
      else if (button.dataset.act === "jlsc-election-review") await reviewApplication(button);
    });
    root.addEventListener("change", async (event) => {
      if (["jlsc-election-app-stage", "jlsc-election-app-status"].includes(event.target.id)) await loadApplications();
    });
  }
  setAdminMessage("Loading the JLSC election administration panel…");
  try {
    await loadStages();
    await loadApplications();
    if (!editingStageId) clearStageForm();
    setAdminMessage("Election phases and private applications are loaded.");
  } catch (error) {
    setAdminMessage(error.message || "Could not load JLSC election administration.", true);
  }
}
