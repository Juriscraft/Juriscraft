import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
const statusLabel = { submitted: "Submitted", under_review: "Under review", shortlisted: "Shortlisted", selected: "Selected", rejected: "Not selected", changes_requested: "Changes requested" };

function setStatus(text, type = "") {
  const el = $("#jlsc-registration-status");
  if (!el) return;
  el.textContent = text;
  el.className = `jlsc-form-status${type ? ` is-${type}` : ""}`;
}

async function loadBanner() {
  const box = $("#jlsc-recruitment-banner");
  if (!box) return;
  const { data, error } = await supabase.from("jlsc_registration_banner_settings").select("title,subtitle,image_url,alt_text,is_active").eq("id", true).eq("is_active", true).maybeSingle(); // public-safe fields only
  if (error || !data) return;
  box.innerHTML = data.image_url
    ? `<img src="${esc(data.image_url)}" alt="${esc(data.alt_text || data.title)}">`
    : `<div class="jlsc-banner-placeholder"><span class="jlsc-banner-badge">ADVERTISEMENT / RECRUITMENT</span><h2>${esc(data.title)}</h2><p>${esc(data.subtitle)}</p></div>`;
}

async function currentUser() {
  const { data } = await supabase.auth.getUser();
  return data?.user || null;
}

async function loadSummary() {
  const box = $("#jlsc-registration-summary");
  if (!box) return;
  const user = await currentUser();
  if (!user) return;
  const { data, error } = await supabase.from("jlsc_registration_submissions")
    .select("id,tier_level,applied_position,applicant_category,status,created_at,review_note")
    .eq("applicant_id", user.id).order("created_at", { ascending: false }).limit(50);
  if (error) { box.textContent = "Your submission summary is temporarily unavailable."; return; }
  if (!data?.length) { box.textContent = "No registration submissions are connected to this account yet."; return; }
  box.innerHTML = `<table class="jlsc-summary-table"><thead><tr><th>Reference</th><th>Tier</th><th>Position</th><th>Category</th><th>Status</th><th>Submitted</th><th>Review note</th></tr></thead><tbody>${data.map((row) => `<tr><td><strong>${esc(row.id.slice(0, 8).toUpperCase())}</strong></td><td>${esc(row.tier_level)}</td><td>${esc(row.applied_position)}</td><td>${esc(row.applicant_category === "law_student" ? "Law Student" : "Advocate")}</td><td>${esc(statusLabel[row.status] || row.status)}</td><td>${esc(new Date(row.created_at).toLocaleDateString())}</td><td>${esc(row.review_note || "—")}</td></tr>`).join("")}</tbody></table>`;
}

function wireForm() {
  const form = $("#jlsc-registration-form");
  const source = form?.elements.source_attribution;
  const otherWrap = $("#source-other-wrap");
  source?.addEventListener("change", () => { if (otherWrap) otherWrap.hidden = source.value !== "other"; });
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const user = await currentUser();
    if (!user) { setStatus("Please sign in before submitting your registration.", "error"); sessionStorage.setItem("jc_registration_return", "/jlsc-registration"); window.location.href = "/login"; return; }
    const fd = new FormData(form);
    const payload = Object.fromEntries(["tier_level", "applied_position", "applicant_category", "full_name", "fathers_name", "cnic", "residential_address", "email", "phone_whatsapp", "university_or_bar", "semester_or_practice", "leadership_experience", "statement_of_purpose", "source_attribution", "source_other"].map((key) => [key, String(fd.get(key) || "").trim() || null]));
    payload.applicant_id = user.id;
    if (!payload.email) payload.email = user.email;
    const button = $("#jlsc-registration-submit");
    button.disabled = true; setStatus("Submitting securely…");
    const { data, error } = await supabase.from("jlsc_registration_submissions").insert(payload).select("id").single();
    if (error) { setStatus(error.message || "Your registration could not be submitted.", "error"); button.disabled = false; return; }
    form.reset(); if (otherWrap) otherWrap.hidden = true;
    setStatus(`Submitted successfully. Your reference is ${data.id.slice(0, 8).toUpperCase()}.`, "success");
    button.disabled = false; await loadSummary();
  });
}

async function boot() {
  await loadBanner();
  wireForm();
  const user = await currentUser();
  if (user?.email && $("[name=email]")) $("[name=email]").value = user.email;
  await loadSummary();
}
boot();
