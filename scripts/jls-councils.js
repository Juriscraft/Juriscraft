import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const WORKFLOW_FUNCTION = "jlsc-workflow";

const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#039;");

const officeAnchor = (value) => String(value ?? "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");

const renderGovernanceDetails = (rows, slug) => {
  if (!Array.isArray(rows) || !rows.length) return "";
  return `<div class="jlsc-detail-list">${rows.map((row, index) => {
    if (!row || typeof row !== "object") return "";
    const office = row.office || row.designation || "";
    const id = office ? ` id="jlsc-office-${escapeHtml(officeAnchor(office))}"` : "";
    const label = office || row.heading || row.unit || row.step || row.level || row.title || row.article || `Details ${index + 1}`;
    const fields = Object.entries(row).filter(([key, value]) => key !== "no" && value != null && String(value).trim());
    return `<details class="jlsc-detail-item"${id}><summary>${escapeHtml(label)}</summary><dl>${fields.map(([key, value]) => `<div><dt>${escapeHtml(key.replaceAll("_", " "))}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl></details>`;
  }).join("")}</div>`;
};

const openHashDetail = () => {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
};

const loadGovernanceHub = async () => {
  const status = document.getElementById("jlsc-governance-status");
  const content = document.getElementById("jlsc-governance-content");
  if (!status || !content) return;
  const { data, error } = await supabase
    .from("jlsc_governance_content")
    .select("slug,content_type,title,summary,body,table_data,sort_order")
    .eq("status", "published")
    .eq("is_public", true)
    .order("sort_order", { ascending: true })
    .limit(50);
  if (error) {
    status.textContent = "The JLSC governance hub is temporarily unavailable. Please try again later.";
    status.classList.add("is-error");
    return;
  }
  if (!data?.length) {
    status.textContent = "JLSC governance content is being prepared by the administration team.";
    content.innerHTML = "";
    return;
  }
  status.textContent = "Published by JLSC administration · public-safe content only";
  status.classList.remove("is-error");
  content.innerHTML = data.map((item) => `
    <details class="jlsc-governance-card" id="jlsc-${escapeHtml(item.slug)}">
      <summary class="jlsc-governance-summary-title">${escapeHtml(item.title)}<span>View details</span></summary>
      <div class="jlsc-governance-card-content">
      <h3>${escapeHtml(item.title)}</h3>
      ${item.summary ? `<p class="jlsc-governance-summary">${escapeHtml(item.summary)}</p>` : ""}
      ${item.body ? `<div class="jlsc-governance-body">${escapeHtml(item.body)}</div>` : ""}
      ${renderGovernanceDetails(item.table_data, item.slug)}
      </div>
    </details>`).join("");
  openHashDetail();
};

const formatFileSize = (bytes) => {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return "File size not listed";
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const loadPublicDocuments = async () => {
  const status = document.getElementById("jlsc-documents-status");
  const list = document.getElementById("jlsc-documents-list");
  if (!status || !list) return;

  const { data, error } = await supabase
    .from("jlsc_controlled_documents")
    .select("id,document_type,title,file_name,mime_type,file_size_bytes,storage_path,public_url,issued_at")
    .eq("is_public", true)
    .eq("lifecycle_status", "issued")
    .like("storage_path", "jlsc/governance/%")
    .order("issued_at", { ascending: false })
    .limit(50);

  if (error) {
    status.textContent = "Issued public files are temporarily unavailable. The Constitution remains available in the governance hub.";
    status.classList.add("is-error");
    return;
  }
  if (!data?.length) {
    status.textContent = "No additional files have been issued for public download yet. The Constitution is available above and in the governance hub.";
    return;
  }

  status.textContent = `${data.length} issued public document${data.length === 1 ? "" : "s"}.`;
  status.classList.remove("is-error");
  list.insertAdjacentHTML("beforeend", data.map((item) => {
    const storagePath = String(item.storage_path || "");
    if (!storagePath.startsWith("jlsc/governance/")) return "";
    const publicUrl = item.public_url || supabase.storage.from("site-assets").getPublicUrl(item.storage_path).data.publicUrl;
    const fileLabel = item.file_name || "Open document";
    return `<article class="jlsc-document-card jlsc-uploaded-document"><span class="jlsc-doc-type">${escapeHtml(item.document_type.replaceAll("_", " "))} · ISSUED</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(fileLabel)} · ${escapeHtml(formatFileSize(item.file_size_bytes))}</p><a href="${escapeHtml(publicUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${escapeHtml(item.title)} in a new tab">Open / download →</a></article>`;
  }).join(""));
};

const provinceNames = [
  "Punjab",
  "Sindh",
  "Khyber Pakhtunkhwa",
  "Balochistan",
  "Islamabad Capital Territory",
  "Azad Jammu & Kashmir",
  "Gilgit-Baltistan",
];

const organizationLevels = new Map([
  ["Institution", "institution"],
  ["Society / Chapter", "society"],
  ["District / Division", "district"],
]);

const membershipCategories = new Map([
  ["Registered Student", "registered_student"],
  ["Society Member", "society_member"],
  ["Executive Volunteer", "executive_volunteer"],
]);

const setOptions = (select, options, placeholder, disabled = false) => {
  if (!select) return;
  select.innerHTML = [
    `<option value="">${placeholder}</option>`,
    ...options.map(({ label, value }) => `<option value="${value}">${label}</option>`),
  ].join("");
  select.disabled = disabled;
};

const setStatus = (message, type = "") => {
  if (!message) return;
  message.classList.toggle("is-error", type === "error");
  message.classList.toggle("is-success", type === "success");
};

const getUser = async () => {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
};

const submitWorkflow = async (body) => {
  const user = await getUser();
  if (!user) {
    throw new Error("Please sign in to JurisCraft before submitting a JLSC application.");
  }
  const requestBody = body.action === "submit_membership" && user.email
    ? { ...body, email: user.email }
    : body;
  const { data, error } = await supabase.functions.invoke(WORKFLOW_FUNCTION, { body: requestBody });
  if (error) {
    let message = error.message || "The JLSC workflow could not be reached.";
    if (error.context) {
      try {
        const payload = await error.context.json();
        if (payload?.error) message = payload.error;
      } catch {
        // Keep the SDK error when the response is not JSON.
      }
    }
    throw new Error(message);
  }
  if (!data?.ok) throw new Error(data?.error || "The JLSC workflow rejected this submission.");
  return data.data;
};

const initialiseDirectory = async () => {
  const province = document.getElementById("jlsc-province");
  const division = document.getElementById("jlsc-division");
  const district = document.getElementById("jlsc-district");
  const tehsil = document.getElementById("jlsc-tehsil");
  const institution = document.getElementById("jlsc-institution");
  const society = document.getElementById("jlsc-society");
  const status = document.getElementById("jlsc-selection-status");
  if (!province || !division || !district || !tehsil || !institution || !society || !status) return;

  const { data: roots, error } = await supabase
    .from("jlsc_directory_units")
    .select("id,name,slug,unit_level,status,is_public")
    .eq("unit_level", "province")
    .eq("status", "approved")
    .eq("is_public", true)
    .order("name")
    .limit(20);

  const rootById = new Map((roots || []).map((root) => [root.id, root]));
  setOptions(province, provinceNames.map((name) => ({
    label: name,
    value: [...rootById.values()].find((root) => root.name === name)?.id || "",
  })), "Select a province or territory", false);

  const resetDescendants = () => {
    setOptions(division, [], "No approved divisions seeded yet", true);
    setOptions(district, [], "No approved districts seeded yet", true);
    setOptions(tehsil, [], "No approved tehsils seeded yet", true);
    setOptions(institution, [], "No approved institutions seeded yet", true);
    setOptions(society, [], "No approved societies seeded yet", true);
  };
  resetDescendants();

  province.addEventListener("change", () => {
    resetDescendants();
    const selected = rootById.get(province.value);
    status.textContent = selected
      ? `${selected.name} is an approved public root. Deeper units are added only through reviewed applications.`
      : "Select an approved province or territory root.";
  });

  if (error || !roots?.length) {
    setOptions(province, [], "Directory temporarily unavailable", true);
    status.textContent = "The approved JLSC directory could not be loaded. Please try again later.";
  }

  return rootById;
};

const setupRegistrationTabs = () => {
  const registrationTabs = [...document.querySelectorAll("[data-reg-tab]")];
  const registrationPanels = [...document.querySelectorAll("[data-reg-panel]")];
  registrationTabs.forEach((tab) => tab.addEventListener("click", () => {
    const target = tab.dataset.regTab;
    registrationTabs.forEach((item) => {
      const active = item === tab;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-selected", String(active));
    });
    registrationPanels.forEach((panel) => { panel.hidden = panel.dataset.regPanel !== target; });
  }));
};

const setupForms = (rootById) => {
  document.querySelectorAll(".jlsc-form-card").forEach((form) => {
    const message = form.querySelector("[data-reg-status]");
    const submitButton = form.querySelector("button[type=submit]");

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const formData = new FormData(form);
      const provinceId = String(formData.get("province") || "").trim();
      const targetRoot = rootById?.get(provinceId);
      const provinceName = targetRoot?.name || "";
      if (!targetRoot) {
        setStatus(message, "error");
        if (message) message.textContent = "Select an approved province or territory before submitting.";
        return;
      }

      const kind = form.dataset.regPanel === "organization" ? "unit" : "membership";
      const body = kind === "membership"
        ? {
            action: "submit_membership",
            target_unit_id: targetRoot.id,
            full_name: String(formData.get("full_name") || "").trim(),
            email: String(formData.get("email") || "").trim(),
            law_programme: String(formData.get("programme") || "").trim(),
            province: provinceName,
            institution_name: String(formData.get("institution") || "").trim(),
            membership_category: membershipCategories.get(String(formData.get("category") || "")) || "registered_student",
          }
        : {
            action: "submit_unit",
            parent_unit_id: targetRoot.id,
            proposed_name: String(formData.get("unit_name") || "").trim(),
            proposed_level: organizationLevels.get(String(formData.get("level") || "")) || "",
            province: provinceName,
            description: String(formData.get("description") || "").trim(),
          };

      if (!body.proposed_level && kind === "unit") {
        if (message) message.textContent = "Select a supported unit level.";
        setStatus(message, "error");
        return;
      }

      if (submitButton) submitButton.disabled = true;
      if (message) message.textContent = "Submitting securely…";
      setStatus(message);
      try {
        const result = await submitWorkflow(body);
        if (message) message.textContent = `Submitted successfully. Reference: ${result.id}`;
        setStatus(message, "success");
        form.reset();
      } catch (error) {
        if (message) message.textContent = error.message || "Submission failed. Please try again.";
        setStatus(message, "error");
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  });
};

const boot = async () => {
  const year = document.getElementById("jlsc-year");
  if (year) year.textContent = String(new Date().getFullYear());
  setupRegistrationTabs();
  window.addEventListener("hashchange", openHashDetail);
  await Promise.all([loadGovernanceHub(), loadPublicDocuments()]);
  const rootById = await initialiseDirectory();
  setupForms(rootById);
};

boot();
