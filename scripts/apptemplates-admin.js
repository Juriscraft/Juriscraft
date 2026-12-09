import { $, supabase, esc, jcErrMsg, val } from "./app-main.js";

// ======== Application Templates Admin (apptemplates panel) ========
// Fixes a previously-dangling sidebar entry: the nav link, crumb and setPanel()
// branch already referenced "apptemplates" / initAppTemplatesAdmin(), but no
// panel markup or function existed, which threw "initAppTemplatesAdmin is not
// defined" whenever an admin opened this tab. CRUD against the application_templates
// table (read elsewhere by ensureACCats() in the Applications module).
export async function initAppTemplatesAdmin() {
  await aptLoadCategories();
  await aptLoadList();
}
async function aptLoadCategories() {
  const sel = $("#apt-category"); if (!sel) return;
  const { data, error } = await supabase.from("application_categories").select("key,label").order("sort_order");
  if (error) { sel.innerHTML = `<option value="">(failed to load)</option>`; return; }
  sel.innerHTML = `<option value="">Select category…</option>` + (data || []).map(c => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join("");
}
function aptLinesToArray(text) { return (text || "").split("\n").map(s => s.trim()).filter(Boolean); }
function aptClearForm() {
  ["apt-edit-id","apt-name","apt-name-ur","apt-basis","apt-forum","apt-purpose","apt-who","apt-prayer","apt-documents","apt-extra-fields","apt-note"].forEach(id => { const e = document.getElementById(id); if (e) e.value = ""; });
  $("#apt-category").value = ""; $("#apt-sort").value = "0";
  $("#apt-affidavit").checked = false; $("#apt-verification").checked = false;
  $("#apt-form-title").textContent = "New template"; $("#apt-cancel-edit").style.display = "none";
  const msg = $("#apt-msg"); if (msg) msg.textContent = "";
}
async function aptLoadList() {
  const box = $("#apt-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("application_templates")
    .select("id,category_key,name,name_ur,legal_basis,forum,is_active,sort_order,application_categories(label)")
    .order("category_key").order("sort_order");
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">No application templates yet — create one above.</div>`; return; }
  box.innerHTML = `<table class="data-table"><thead><tr><th>Name</th><th>Category</th><th>Legal basis</th><th>Status</th><th></th></tr></thead><tbody>${data.map(t => `
    <tr><td><b>${esc(t.name)}</b>${t.name_ur ? ` <span dir="rtl" style="color:var(--muted)">(${esc(t.name_ur)})</span>` : ""}</td>
    <td>${esc(t.application_categories?.label || t.category_key || "—")}</td>
    <td>${esc(t.legal_basis || "—")}</td>
    <td><span style="text-transform:capitalize">${t.is_active ? "active" : "retired"}</span></td>
    <td style="white-space:nowrap">
      <button class="btn btn-ghost btn-sm" onclick="aptEditTemplate('${t.id}')">Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="aptToggleActive('${t.id}', ${t.is_active})">${t.is_active ? "Retire" : "Reactivate"}</button>
    </td></tr>`).join("")}</tbody></table>`;
}
export async function aptEditTemplate(id) {
  const { data: t, error } = await supabase.from("application_templates").select("*").eq("id", id).single();
  if (error || !t) { toast(jcErrMsg(error) || "Could not load template.", true); return; }
  $("#apt-edit-id").value = t.id;
  $("#apt-category").value = t.category_key || "";
  $("#apt-name").value = t.name || "";
  $("#apt-name-ur").value = t.name_ur || "";
  $("#apt-basis").value = t.legal_basis || "";
  $("#apt-forum").value = t.forum || "";
  $("#apt-sort").value = t.sort_order ?? 0;
  $("#apt-purpose").value = t.purpose || "";
  $("#apt-who").value = Array.isArray(t.who) ? t.who.join("\n") : (t.who || "");
  $("#apt-prayer").value = t.prayer || "";
  $("#apt-documents").value = Array.isArray(t.documents) ? t.documents.join("\n") : "";
  $("#apt-extra-fields").value = t.extra_fields ? JSON.stringify(t.extra_fields) : "";
  $("#apt-note").value = t.note || "";
  $("#apt-affidavit").checked = !!t.requires_affidavit;
  $("#apt-verification").checked = !!t.requires_verification;
  $("#apt-form-title").textContent = "Editing: " + t.name;
  $("#apt-cancel-edit").style.display = "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function aptSaveTemplate() {
  const msg = $("#apt-msg"); if (msg) msg.textContent = "";
  const name = val("apt-name");
  const category_key = $("#apt-category").value;
  if (!name) { if (msg) msg.textContent = "Name is required."; return; }
  if (!category_key) { if (msg) msg.textContent = "Category is required."; return; }
  let extra_fields = null;
  const rawExtra = val("apt-extra-fields");
  if (rawExtra) {
    try { extra_fields = JSON.parse(rawExtra); }
    catch (e) { if (msg) msg.textContent = "Extra fields must be valid JSON (an array of [key,label_en,label_ur,type,required])."; return; }
  }
  const row = {
    category_key, name, name_ur: val("apt-name-ur") || null,
    legal_basis: val("apt-basis") || null, forum: val("apt-forum") || null,
    purpose: val("apt-purpose") || null, who: aptLinesToArray(val("apt-who")),
    prayer: val("apt-prayer") || null, documents: aptLinesToArray(val("apt-documents")),
    extra_fields, note: val("apt-note") || null,
    requires_affidavit: $("#apt-affidavit").checked, requires_verification: $("#apt-verification").checked,
    sort_order: val("apt-sort") ? Number(val("apt-sort")) : 0,
  };
  const editId = val("apt-edit-id");
  const r = editId
    ? await supabase.from("application_templates").update(row).eq("id", editId)
    : await supabase.from("application_templates").insert({ ...row, is_active: true });
  if (r.error) { if (msg) msg.textContent = jcErrMsg(r.error); return; }
  if (msg) msg.textContent = "Saved.";
  acCatsLoaded = false; // invalidate the Applications module's cached template list so it picks up this change
  aptClearForm();
  aptLoadList();
}
export async function aptToggleActive(id, isActive) {
  const r = await supabase.from("application_templates").update({ is_active: !isActive }).eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  acCatsLoaded = false;
  aptLoadList();
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-act='apt-save']")) aptSaveTemplate();
  if (e.target.closest("[data-act='apt-cancel-edit']")) aptClearForm();
});

