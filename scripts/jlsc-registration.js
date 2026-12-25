// Public JLSC recruitment registration: applicant form, uploads, poster banner,
// election-driven position options and the application tracker.
import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
const statusLabel = { submitted: "Submitted", under_review: "Under review", shortlisted: "Shortlisted", selected: "Selected", rejected: "Not selected", changes_requested: "Changes requested" };
const SOURCE_ATTRIBUTION_VALUES = new Set(["whatsapp", "facebook", "instagram", "linkedin", "university_bar", "friend_referral", "other"]);
const DOCUMENT_BUCKET = "jlsc-applicant-documents";
const MIB = 1024 * 1024;
const DEFAULT_BANNER_TITLE = "National Leadership Team Recruitment — JurisCraft Pakistan Law Students Council";
const DEFAULT_BANNER_DESCRIPTION = "Applications are invited for the JurisCraft Pakistan Law Students Council for the positions of National President, General Secretary, and Media Secretary. Step forward. Lead with purpose.";
const LEGACY_BANNER_TITLE = "JLSC Recruitment is open";
const LEGACY_BANNER_DESCRIPTION = "Apply for President and office-bearer selections.";
const ELECTION_FUNCTION = "jlsc-cabinet-elections";
const TOTAL_UPLOAD_LIMIT = 50 * MIB;
const MIME_BY_EXTENSION = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
};
const UPLOAD_GROUPS = [
  { key: "cv", input: "#jlsc-cv-file", output: "#jlsc-cv-selected", maxFiles: 1, minFiles: 1, required: true, maxSize: 10 * MIB, extensions: ["pdf", "doc", "docx"], label: "CV / Resume" },
  { key: "certificates", input: "#jlsc-certificates-files", output: "#jlsc-certificates-selected", maxFiles: 8, minFiles: 0, required: false, maxSize: 10 * MIB, extensions: ["pdf", "jpg", "jpeg", "png", "webp"], label: "Certificates & achievements" },
  { key: "projects", input: "#jlsc-project-files", output: "#jlsc-projects-selected", maxFiles: 5, minFiles: 0, required: false, maxSize: 25 * MIB, extensions: ["pdf", "doc", "docx", "jpg", "jpeg", "png", "webp"], label: "Related projects / experience proof" }
];
let activeRecruitment = { tiers: [], positions: [] };
const DRAFT_STORAGE_KEY = "jc_jlsc_registration_draft_v1";
const DRAFT_FIELD_NAMES = ["tier_level", "applied_position", "applicant_category", "full_name", "fathers_name", "cnic", "residential_address", "email", "phone_whatsapp", "university_or_bar", "semester_or_practice", "leadership_experience", "statement_of_purpose", "source_attribution", "source_other", "project_link", "project_description"];
function saveDraft(form) {
  if (!form) return;
  try {
    const draft = {};
    DRAFT_FIELD_NAMES.forEach((name) => {
      const field = form.elements[name];
      if (field) draft[name] = field.value;
    });
    const cvFile = $("#jlsc-cv-file")?.files?.[0];
    if (cvFile) draft.cv_file_name = cvFile.name;
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore
  }
}
function restoreDraft(form) {
  if (!form) return null;
  let draft;
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    draft = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!draft || typeof draft !== "object") return null;
  DRAFT_FIELD_NAMES.forEach((name) => {
    const field = form.elements[name];
    if (field && typeof draft[name] === "string" && draft[name]) field.value = draft[name];
  });
  const source = form.elements.source_attribution;
  const otherWrap = $("#source-other-wrap");
  if (otherWrap && source) otherWrap.hidden = source.value !== "other";
  return draft;
}
function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore
  }
}
function setStatus(text, type = "") {
  const el = $("#jlsc-registration-status");
  if (!el) return;
  el.textContent = text;
  el.className = `jlsc-form-status${type ? ` is-${type}` : ""}`;
}
const AUTH_ALERT_SELECTORS = ["#jlsc-auth-banner-alert", "#jlsc-auth-submit-alert"];
const REGISTRATION_RETURN_KEY = "jc_registration_return";
const REGISTRATION_RETURN_PATH = "/jlsc-registration";
function authAlertMarkup(cvFileName) {
  const fileNote = cvFileName ? ` Your selected CV file (“${esc(cvFileName)}”) will need to be re-attached after you sign in — browsers don't allow files to be restored automatically.` : "";
  return `<p><strong>Please Log in or Sign up to complete your submission and attach your CV. Your form details have been saved automatically.</strong>${fileNote}</p><div class="jlsc-auth-alert-actions"><a class="btn btn-primary" href="/login">Log in</a><a class="btn btn-secondary" href="/signup">Sign up</a></div>`;
}
function showAuthAlert(cvFileName) {
  try {
    sessionStorage.setItem(REGISTRATION_RETURN_KEY, REGISTRATION_RETURN_PATH);
  } catch {
    // ignore
  }
  const markup = authAlertMarkup(cvFileName);
  AUTH_ALERT_SELECTORS.forEach((selector) => {
    const el = $(selector);
    if (!el) return;
    el.innerHTML = markup;
    el.hidden = false;
  });
}
function hideAuthAlert() {
  AUTH_ALERT_SELECTORS.forEach((selector) => {
    const el = $(selector);
    if (!el) return;
    el.hidden = true;
    el.innerHTML = "";
  });
}
function formatBytes(bytes) {
  if (bytes < MIB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / MIB).toFixed(1)} MB`;
}
function validateGroup(group, files) {
  const issues = [];
  if (group.required && files.length < (group.minFiles || 1)) issues.push("This file is required.");
  if (files.length > group.maxFiles) issues.push(`Choose up to ${group.maxFiles} file${group.maxFiles === 1 ? "" : "s"}.`);
  for (const file of files) {
    const extension = file.name.split(".").pop()?.toLowerCase() || "";
    if (!group.extensions.includes(extension)) issues.push(`${file.name}: unsupported format.`);
    if (file.size > group.maxSize) issues.push(`${file.name}: maximum size is ${formatBytes(group.maxSize)}.`);
    if (file.size === 0) issues.push(`${file.name}: empty files are not allowed.`);
  }
  return issues;
}
function renderSelection(group) {
  const files = Array.from($(group.input)?.files || []);
  const output = $(group.output);
  if (!output) return;
  const issues = validateGroup(group, files);
  if (!files.length) {
    output.textContent = group.required ? "No file selected — CV / resume is required" : "No file selected";
    output.classList.toggle("is-error", Boolean(group.required));
    return;
  }
  const summary = files.map((file) => `${file.name} (${formatBytes(file.size)})`).join(" · ");
  output.textContent = issues.length ? `${summary} — ${issues.join(" ")}` : `${summary} selected`;
  output.classList.toggle("is-error", issues.length > 0);
}
async function loadBanner() {
  const box = $("#jlsc-recruitment-banner");
  if (!box) return;
  const { data, error } = await supabase.from("jlsc_registration_banner_settings").select("title,subtitle,storage_path,image_url,alt_text,is_active").eq("id", true).eq("is_active", true).maybeSingle();
  if (error || !data) return;
  const storedTitle = String(data.title || "").trim();
  const storedDescription = String(data.subtitle || "").trim();
  const title = !storedTitle || storedTitle === LEGACY_BANNER_TITLE ? DEFAULT_BANNER_TITLE : storedTitle;
  const description = !storedDescription || storedDescription === LEGACY_BANNER_DESCRIPTION ? DEFAULT_BANNER_DESCRIPTION : storedDescription;
  const storagePath = String(data.storage_path || "").trim().replace(/^\/+/, "");
  const derivedUrl = storagePath ? supabase.storage.from("site-assets").getPublicUrl(storagePath).data?.publicUrl || "" : "";
  const imageUrl = String(data.image_url || "").trim() || derivedUrl;
  const copy = `<div class="jlsc-banner-copy"><span class="jlsc-banner-badge">ADVERTISEMENT / RECRUITMENT</span><h2>${esc(title)}</h2><p>${esc(description)}</p></div>`;
  box.innerHTML = imageUrl ? `<div class="jlsc-banner-media"><img src="${esc(imageUrl)}" alt="${esc(data.alt_text || title)}"></div>${copy}` : `<div class="jlsc-banner-placeholder">${copy}</div>`;
}
function fillRecruitmentSelect(select, placeholder, options) {
  if (!select) return;
  select.replaceChildren(new Option(placeholder, ""), ...options.map((option) => new Option(option.label || option.value || option, option.value || option)));
  select.disabled = options.length === 0;
}
async function loadRecruitmentOptions() {
  const tierSelect = $("[name=tier_level]");
  const positionSelect = $("[name=applied_position]");
  if (!tierSelect || !positionSelect) return;
  try {
    const { data, error } = await supabase.functions.invoke(ELECTION_FUNCTION, { body: { action: "bootstrap" } });
    if (error || !data?.ok) throw error || new Error(data?.error || "Active recruitment options are unavailable.");
    const openStages = (data.data?.stages || []).filter((stage) => stage.status === "open" && stage.can_apply === true && Array.isArray(stage.positions));
    const positions = [...new Set(openStages.flatMap((stage) => stage.positions.map((position) => String(position).trim()).filter(Boolean)))];
    const positionOptions = positions.map((value) => ({ value, label: value.replace(/^National\s+/, "") }));
    activeRecruitment = { tiers: ["nationwide"], positions };
    fillRecruitmentSelect(tierSelect, "Select an active national tier", [{ value: "nationwide", label: "Nationwide" }]);
    fillRecruitmentSelect(positionSelect, positions.length ? "Select an active recruitment position" : "No active recruitment position", positionOptions);
    const timing = $("#jlsc-recruitment-timing");
    if (timing) {
      const stage = openStages[0];
      const deadline = stage?.closes_at ? new Date(stage.closes_at).toLocaleString(void 0, { dateStyle: "long", timeStyle: "short" }) : "To be announced";
      timing.innerHTML = `<strong>${esc(stage?.title || "Recruitment timing")}</strong><span>${esc(stage?.announcement || "Applications are currently open nationwide.")}</span><b>Deadline: ${esc(deadline)}</b>`;
    }
    if (!positions.length) setStatus("No recruitment seats are currently open. JLSC Administration must activate a phase before applications can be submitted.", "error");
  } catch (error) {
    activeRecruitment = { tiers: [], positions: [] };
    fillRecruitmentSelect(tierSelect, "Active recruitment options unavailable", []);
    fillRecruitmentSelect(positionSelect, "Active recruitment options unavailable", []);
    const timing = $("#jlsc-recruitment-timing");
    if (timing) timing.innerHTML = "<strong>Recruitment timing</strong><span>Active recruitment timing is temporarily unavailable.</span>";
    setStatus(error.message || "Active recruitment options are temporarily unavailable.", "error");
  }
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
  const { data, error } = await supabase.from("jlsc_registration_submissions").select("id,reference_code,tier_level,applied_position,applicant_category,status,created_at,review_note,cv_file").eq("applicant_id", user.id).order("created_at", { ascending: false }).limit(50);
  if (error) {
    box.textContent = "Your submission summary is temporarily unavailable.";
    return;
  }
  const complete = (data || []).filter((row) => row.cv_file);
  if (!complete.length) {
    box.textContent = "No registration submissions are connected to this account yet.";
    return;
  }
  box.innerHTML = `<table class="jlsc-summary-table"><thead><tr><th>Reference</th><th>Tier</th><th>Position</th><th>Category</th><th>Status</th><th>Submitted</th><th>Review note</th></tr></thead><tbody>${complete.map((row) => `<tr><td><strong>${esc(row.reference_code || row.id.slice(0, 8).toUpperCase())}</strong></td><td>${esc(row.tier_level)}</td><td>${esc(row.applied_position)}</td><td>${esc(row.applicant_category === "law_student" ? "Law Student" : "Advocate")}</td><td>${esc(statusLabel[row.status] || row.status)}</td><td>${esc(new Date(row.created_at).toLocaleDateString())}</td><td>${esc(row.review_note || "—")}</td></tr>`).join("")}</tbody></table>`;
}
function uploadPath(userId, submissionId, group, file) {
  const safeName = file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-").slice(-100) || "document";
  return `${userId}/${submissionId}/${group}/${crypto.randomUUID()}-${safeName}`;
}
function uploadWithProgress(path, file, contentType, accessToken, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/${DOCUMENT_BUCKET}/${encodedPath}`);
    xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
    xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    });
    xhr.addEventListener("load", () => {
      let body = {};
      try {
        body = JSON.parse(xhr.responseText || "{}");
      } catch {
    // ignore
  }
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(body.message || body.error || `Upload failed (${xhr.status}).`));
    });
    xhr.addEventListener("error", () => reject(new Error("Network error while uploading the file.")));
    xhr.addEventListener("abort", () => reject(new Error("File upload was cancelled.")));
    xhr.send(file);
  });
}
function updateProgress(label, percent) {
  const bar = $("#jlsc-upload-progress");
  const text = $("#jlsc-upload-progress-label");
  if (bar) {
    bar.hidden = false;
    bar.value = Math.max(0, Math.min(100, percent));
  }
  if (text) text.textContent = label;
}
async function wireAttachments(user, submissionId, fileGroups, payload) {
  const allFiles = fileGroups.flatMap(({ group, files }) => files.map((file) => ({ group, file })));
  const totalBytes = allFiles.reduce((sum, item) => sum + item.file.size, 0);
  const attachmentData = { cv: null, certificates: [], projects: [] };
  const failures = [];
  let completedBytes = 0;
  let uploadedCount = 0;
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (allFiles.length && !accessToken) throw new Error("Your sign-in session expired. Sign in again before uploading files.");
  for (let index = 0; index < allFiles.length; index += 1) {
    const { group, file } = allFiles[index];
    const path = uploadPath(user.id, submissionId, group.key, file);
    const contentType = MIME_BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() || ""];
    updateProgress(`Uploading ${group.label}: ${file.name} (${index + 1} of ${allFiles.length})`, totalBytes ? completedBytes / totalBytes * 100 : 0);
    try {
      await uploadWithProgress(path, file, contentType, accessToken, (loaded) => {
        updateProgress(`Uploading ${group.label}: ${file.name} (${index + 1} of ${allFiles.length})`, totalBytes ? (completedBytes + loaded) / totalBytes * 100 : 0);
      });
      const metadata = { path, name: file.name, size: file.size, content_type: contentType };
      if (group.key === "cv") attachmentData.cv = metadata;
      else attachmentData[group.key].push(metadata);
      uploadedCount += 1;
    } catch (error2) {
      failures.push(`${file.name}: ${error2.message || "upload failed"}`);
    }
    completedBytes += file.size;
  }
  if (allFiles.length) updateProgress(failures.length ? `Uploaded ${uploadedCount} of ${allFiles.length} file(s).` : "All files uploaded.", failures.length ? completedBytes / totalBytes * 100 : 100);
  const { error } = await supabase.rpc("jlsc_registration_attach_documents", {
    p_submission_id: submissionId,
    p_cv_file: attachmentData.cv,
    p_certificates_files: attachmentData.certificates,
    p_projects_files: attachmentData.projects,
    p_project_link: payload.project_link,
    p_project_description: payload.project_description
  });
  if (error) throw error;
  return { uploadedCount, totalCount: allFiles.length, failures };
}
// ---- Shared empty-field check: top-centre warning, highlight and focus ----
// fields: [elementId, label] pairs. Returns false while any of them is empty.
function jcRequireFields(fields) {
  const empty = fields.map(([id, label]) => ({ el: document.getElementById(id), label })).filter(({ el }) => {
    if (!el) return false;
    if (el.type === "checkbox") return !el.checked;
    if (el.type === "file") return !el.files?.length;
    return !el.value.trim();
  });
  if (!empty.length) { jcHideFieldBanner(); return true; }
  for (const { el } of empty) {
    el.setAttribute("aria-invalid", "true");
    el.style.setProperty("outline", "2px solid #b42318", "important");
    const clear = () => {
      el.removeAttribute("aria-invalid"); el.style.outline = "";
      el.removeEventListener("input", clear); el.removeEventListener("change", clear);
      if (el.id === jcFieldBannerFor) jcHideFieldBanner();
    };
    el.addEventListener("input", clear); el.addEventListener("change", clear);
  }
  const first = empty[0];
  jcShowFieldBanner(`Please fill in: ${first.label}` + (empty.length > 1 ? ` (and ${empty.length - 1} more)` : ""), first.el.id);
  first.el.scrollIntoView({ block: "center" });
  first.el.focus({ preventScroll: true });
  return false;
}
var jcFieldBannerTimer = null, jcFieldBannerFor = "";
function jcShowFieldBanner(text, fieldId) {
  let bar = document.getElementById("jc-field-banner");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "jc-field-banner";
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:50%;top:calc(12px + env(safe-area-inset-top,0px));z-index:100000;box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);padding:12px 18px;border-radius:10px;border:1px solid #f0b429;background:#fff7e0;color:#5c3b00;font:600 13px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.18);pointer-events:none;transition:transform .25s ease,opacity .25s ease;opacity:0;transform:translate(-50%,-140%)";
    document.body.appendChild(bar);
    bar.getBoundingClientRect();
  }
  jcFieldBannerFor = fieldId;
  bar.textContent = "⚠ " + text;
  bar.style.opacity = "1"; bar.style.transform = "translate(-50%,0)";
  clearTimeout(jcFieldBannerTimer);
  jcFieldBannerTimer = setTimeout(jcHideFieldBanner, 5000);
}
function jcHideFieldBanner() {
  const bar = document.getElementById("jc-field-banner");
  if (bar) { bar.style.opacity = "0"; bar.style.transform = "translate(-50%,-140%)"; }
}
// Every [required] control of a form, named by its own label.
function jcRequiredIn(form) {
  return Array.from(form.querySelectorAll("[required]")).map((el) => [el.id, (el.labels?.[0]?.textContent || el.name).replace("*", "").trim()]);
}
function wireForm() {
  const form = $("#jlsc-registration-form");
  if (!form) return;
  const source = form.elements.source_attribution;
  const otherWrap = $("#source-other-wrap");
  source?.addEventListener("change", () => {
    if (otherWrap) otherWrap.hidden = source.value !== "other";
  });
  UPLOAD_GROUPS.forEach((group) => $(group.input)?.addEventListener("change", () => {
    renderSelection(group);
    if (group.key === "cv") {
      const notice = $("#jlsc-cv-reattach-notice");
      if (notice) {
        notice.hidden = true;
        notice.textContent = "";
      }
    }
  }));
  form.addEventListener("reset", () => setTimeout(() => UPLOAD_GROUPS.forEach(renderSelection), 0));
  const restoredDraft = restoreDraft(form);
  if (restoredDraft?.cv_file_name) {
    const notice = $("#jlsc-cv-reattach-notice");
    if (notice) {
      notice.hidden = false;
      notice.textContent = `Reminder: please re-attach your CV (${restoredDraft.cv_file_name}) — it could not be restored automatically — then click submit.`;
    }
  }
  form.addEventListener("input", () => saveDraft(form));
  form.addEventListener("change", () => saveDraft(form));
  Array.from(form.elements).forEach((field) => {
    if (!field.name) return;
    const wrapper = field.closest(".field");
    if (!wrapper) return;
    field.addEventListener("invalid", () => wrapper.classList.add("field-invalid"));
    field.addEventListener("input", () => wrapper.classList.remove("field-invalid"));
    field.addEventListener("change", () => wrapper.classList.remove("field-invalid"));
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const signedInUser = await currentUser();
    if (!signedInUser) {
      saveDraft(form);
      const cvFileName = $("#jlsc-cv-file")?.files?.[0]?.name || "";
      showAuthAlert(cvFileName);
      setStatus("");
      $("#jlsc-auth-submit-alert")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    hideAuthAlert();
    if (!jcRequireFields(jcRequiredIn(form))) return;
    if (!form.reportValidity()) return;
    const fileGroups = UPLOAD_GROUPS.map((group) => ({ group, files: Array.from($(group.input)?.files || []) }));
    const fileIssues = fileGroups.flatMap(({ group, files }) => validateGroup(group, files).map((issue) => `${group.label}: ${issue}`));
    const totalBytes = fileGroups.flatMap(({ files }) => files).reduce((sum, file) => sum + file.size, 0);
    if (fileIssues.length) {
      setStatus(fileIssues.join(" "), "error");
      UPLOAD_GROUPS.forEach(renderSelection);
      return;
    }
    if (totalBytes > TOTAL_UPLOAD_LIMIT) {
      setStatus("Combined attachments must be 50 MB or less.", "error");
      return;
    }
    const user = signedInUser;
    const fd = new FormData(form);
    const payload = Object.fromEntries(["tier_level", "applied_position", "applicant_category", "full_name", "fathers_name", "cnic", "residential_address", "email", "phone_whatsapp", "university_or_bar", "semester_or_practice", "statement_of_purpose", "source_attribution", "source_other"].map((key) => [key, String(fd.get(key) || "").trim() || null]));
    payload.leadership_experience = String(fd.get("leadership_experience") || "").trim();
    payload.project_link = String(fd.get("project_link") || "").trim() || null;
    payload.project_description = String(fd.get("project_description") || "").trim();
    if (!SOURCE_ATTRIBUTION_VALUES.has(payload.source_attribution)) {
      setStatus("Select a valid source for how you heard about JLSC.", "error");
      return;
    }
    if (!activeRecruitment.tiers.includes(payload.tier_level) || !activeRecruitment.positions.includes(payload.applied_position)) {
      setStatus("Select a currently active recruitment tier and position.", "error");
      return;
    }
    const lengthRules = [
      ["full_name", 2, 160, "Full name"],
      ["fathers_name", 2, 160, "Father's name"],
      ["cnic", 5, 40, "CNIC / identification"],
      ["residential_address", 5, 800, "Residential address"],
      ["phone_whatsapp", 7, 40, "Phone / WhatsApp"],
      ["university_or_bar", 2, 240, "University / bar"],
      ["semester_or_practice", 1, 120, "Semester / practice"],
      ["statement_of_purpose", 20, 4e3, "Statement of purpose"]
    ];
    const invalidLength = lengthRules.find(([key, min, max]) => {
      const length = String(payload[key] || "").length;
      return length < min || length > max;
    });
    if (invalidLength) {
      setStatus(`${invalidLength[3]} must be between ${invalidLength[1]} and ${invalidLength[2]} characters.`, "error");
      return;
    }
    if (payload.project_link) {
      if (payload.project_link.length > 2048) {
        setStatus("Project link must be 2048 characters or fewer.", "error");
        return;
      }
      try {
        const link = new URL(payload.project_link);
        if (!["http:", "https:"].includes(link.protocol)) throw new Error();
      } catch {
        setStatus("Project link must be a valid HTTP or HTTPS URL.", "error");
        return;
      }
    }
    payload.applicant_id = user.id;
    if (!payload.email) payload.email = user.email;
    const button = $("#jlsc-registration-submit");
    const progress = $("#jlsc-upload-progress");
    if (progress) {
      progress.hidden = true;
      progress.value = 0;
    }
    const originalButtonLabel = button.textContent;
    button.disabled = true;
    button.textContent = "Submitting registration…";
    setStatus("Saving your registration securely…");
    let submission = null;
    try {
      const inserted = await supabase.from("jlsc_registration_submissions").insert(payload).select("id,reference_code").single();
      if (inserted.error) throw inserted.error;
      submission = inserted.data;
      const reference = submission.reference_code || submission.id.slice(0, 8).toUpperCase();
      setStatus(fileGroups.some(({ files }) => files.length) ? `Registration ${reference} saved. Uploading your CV and attachments…` : `Registration ${reference} saved. Uploading your CV…`);
      const result = await wireAttachments(user, submission.id, fileGroups, payload);
      form.reset();
      if (otherWrap) otherWrap.hidden = true;
      UPLOAD_GROUPS.forEach(renderSelection);
      clearDraft();
      if (result.failures.length) {
        setStatus(`Registration ${reference} was received, but your CV could not be confirmed: ${result.failures.join(" ")} Please try submitting again.`, "error");
      } else {
        setStatus(`Submitted successfully. Your permanent reference is ${reference}${result.uploadedCount ? `; ${result.uploadedCount} attachment(s) uploaded` : ""}. Keep this reference for your records.`, "success");
      }
      await loadSummary();
    } catch (error) {
      if (submission?.id) {
        try {
          await supabase.from("jlsc_registration_submissions").delete().eq("id", submission.id).is("cv_file", null);
        } catch {
    // ignore
  }
      }
      setStatus(error?.message || "Your registration could not be submitted. Please try again.", "error");
    } finally {
      button.disabled = false;
      button.textContent = originalButtonLabel;
    }
  });
}
let trackerCooldownUntil = 0;
function wireTracker() {
  const form = $("#jlsc-tracker-form");
  if (!form) return;
  const statusEl = $("#jlsc-tracker-status");
  const resultEl = $("#jlsc-tracker-result");
  const setTrackerStatus = (message, type) => {
    if (!statusEl) return;
    statusEl.textContent = message || "";
    statusEl.className = `jlsc-form-status${type ? ` is-${type}` : ""}`;
  };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const now = Date.now();
    if (now < trackerCooldownUntil) {
      setTrackerStatus("Please wait a few seconds before trying again.", "error");
      return;
    }
    if (!jcRequireFields(jcRequiredIn(form))) return;
    const reference = ($("#tracker-reference")?.value || "").trim();
    const cnicLast4 = ($("#tracker-cnic")?.value || "").trim();
    if (!reference || cnicLast4.length !== 4) {
      setTrackerStatus("Enter both your reference code and the last 4 characters of your CNIC.", "error");
      return;
    }
    const button = $("#jlsc-tracker-submit");
    const originalLabel = button?.textContent;
    if (button) {
      button.disabled = true;
      button.textContent = "Checking…";
    }
    resultEl.hidden = true;
    resultEl.innerHTML = "";
    setTrackerStatus("Checking your application…", "");
    trackerCooldownUntil = now + 4e3;
    try {
      const { data, error } = await supabase.rpc("jlsc_track_application", {
        p_reference_code: reference,
        p_cnic_last4: cnicLast4
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        setTrackerStatus("No application matches that reference code and CNIC combination. Double-check both and try again.", "error");
        return;
      }
      setTrackerStatus("", "");
      resultEl.hidden = false;
      resultEl.innerHTML = `<table class="jlsc-summary-table"><thead><tr><th>Reference</th><th>Applicant</th><th>Tier</th><th>Position</th><th>Status</th><th>Submitted</th><th>Review note</th></tr></thead><tbody><tr><td><strong>${esc(row.reference_code)}</strong></td><td>${esc(row.full_name)}</td><td>${esc(row.tier_level)}</td><td>${esc(row.applied_position)}</td><td>${esc(statusLabel[row.status] || row.status)}</td><td>${esc(new Date(row.created_at).toLocaleDateString())}</td><td>${esc(row.review_note || "—")}</td></tr></tbody></table>`;
    } catch (error) {
      setTrackerStatus(error?.message || "Your application status is temporarily unavailable. Please try again shortly.", "error");
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    }
  });
}
function preselectPositionFromQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("position");
    const select = $("[name=applied_position]");
    if (!requested || !select) return;
    const match = Array.from(select.options || []).find((option) => option.value === requested);
    if (match) select.value = requested;
  } catch {
    // ignore
  }
}
async function boot() {
  await Promise.all([loadBanner(), loadRecruitmentOptions()]);
  wireForm();
  wireTracker();
  preselectPositionFromQuery();
  const user = await currentUser();
  const emailField = $("[name=email]");
  if (user?.email && emailField && !emailField.value) emailField.value = user.email;
  await loadSummary();
}
boot();
