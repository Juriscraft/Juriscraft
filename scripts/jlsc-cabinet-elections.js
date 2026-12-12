import { createJurisCraftClient } from "./core/supabase-client.js";

const supabase = createJurisCraftClient();
const FUNCTION_NAME = "jlsc-cabinet-elections";
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
let electionStages = [];
let captchaSiteKey = null;
let captchaWidgetId = null;
let captchaScriptReady = false;

const callElection = async (payload) => {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body: payload });
  if (error) {
    let message = error.message || "The Central Cabinet service could not be reached.";
    if (error.context) {
      try { const result = await error.context.json(); if (result?.error) message = result.error; } catch { /* Use the SDK message. */ }
    }
    throw new Error(message);
  }
  if (!data?.ok) throw new Error(data?.error || "The Central Cabinet service rejected this request.");
  return data.data;
};

const setMessage = (node, text, kind = "") => {
  if (!node) return;
  node.textContent = text;
  node.classList.toggle("is-error", kind === "error");
  node.classList.toggle("is-success", kind === "success");
};

const dateLabel = (value) => {
  if (!value) return "Date to be announced";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date to be announced" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

const stageLabel = (stage) => ({
  open: stage.can_apply ? "Applications open" : "Open · CAPTCHA setup pending",
  announced: "Announced · not yet open",
  closed: "Applications closed",
  completed: "Phase completed",
  draft: "Draft",
}[stage.status] || "Planned phase");

const renderStages = () => {
  const container = $("#election-stage-list");
  const status = $("#election-stages-status");
  if (!container) return;
  const publicStages = electionStages.filter((item) => item.status !== "draft");
  if (!publicStages.length) {
    container.innerHTML = "";
    setMessage(status, "JLSC Administration is preparing the public phase schedule.");
    return;
  }
  const first = publicStages.find((item) => item.phase_order === 1) || publicStages[0];
  const rest = publicStages.filter((item) => item.id !== first.id);
  const card = (stage, featured = false) => `
    <article class="jlsc-election-stage${featured ? " is-featured" : ""}">
      <div class="jlsc-election-stage-top"><span>Phase ${String(stage.phase_order).padStart(2, "0")}</span><span class="jlsc-election-badge status-${escapeHtml(stage.status)}">${escapeHtml(stageLabel(stage))}</span></div>
      <h3>${escapeHtml(stage.title)}</h3>
      ${featured ? `<p>${escapeHtml(stage.announcement || "JLSC Administration will publish the phase announcement here.")}</p>` : `<p>${escapeHtml((stage.positions || []).join(" · "))}</p>`}
      <div class="jlsc-election-dates">${stage.opens_at ? `Opens ${escapeHtml(dateLabel(stage.opens_at))}` : "Opening date: to be announced"}${stage.closes_at ? ` · Closes ${escapeHtml(dateLabel(stage.closes_at))}` : ""}</div>
      ${stage.can_apply ? `<a class="jlsc-primary-btn" href="#apply" data-apply-stage="${escapeHtml(stage.id)}">Apply for this phase</a>` : `<span class="jlsc-stage-note">${stage.status === "open" ? "Online applications are paused while CAPTCHA protection is configured." : "A separate announcement will confirm when this phase opens."}</span>`}
    </article>`;
  container.innerHTML = `<div class="jlsc-election-featured">${card(first, true)}</div>${rest.length ? `<div class="jlsc-election-upcoming"><div class="jlsc-election-subhead"><div><p class="jlsc-kicker">Later phases</p><h2>Each office is selected separately</h2></div><p>JLSC Administration will open each later phase after the preceding selection is completed.</p></div><div class="jlsc-election-grid">${rest.map((item) => card(item)).join("")}</div></div>` : ""}`;
  setMessage(status, `${publicStages.length} publicly announced phase${publicStages.length === 1 ? "" : "s"}.`);
};

const setupCaptcha = () => {
  const box = $("#jlsc-turnstile");
  const status = $("#jlsc-captcha-status");
  const submit = $("#jlsc-election-submit");
  if (!box || !captchaSiteKey) {
    setMessage(status, "CAPTCHA protection is not configured yet. Applications are paused until the JLSC administrator configures it.", "error");
    if (submit) submit.disabled = true;
    return;
  }
  if (!captchaScriptReady) {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => { captchaScriptReady = true; setupCaptcha(); };
    script.onerror = () => setMessage(status, "CAPTCHA could not load. Please refresh and try again.", "error");
    document.head.append(script);
    setMessage(status, "Loading the CAPTCHA security check…");
    return;
  }
  if (!window.turnstile || captchaWidgetId !== null) return;
  captchaWidgetId = window.turnstile.render(box, {
    sitekey: captchaSiteKey,
    theme: "light",
    callback: () => setMessage(status, "CAPTCHA check completed."),
    "expired-callback": () => setMessage(status, "CAPTCHA expired. Complete the check again.", "error"),
    "error-callback": () => setMessage(status, "CAPTCHA could not be verified. Reload the check.", "error"),
  });
};

const resetCaptcha = () => {
  if (captchaWidgetId !== null && window.turnstile) {
    try { window.turnstile.reset(captchaWidgetId); } catch { /* Widget may have expired already. */ }
  }
};

const loadLocations = async (provinceId = "") => {
  const district = $("#election-district");
  if (!district) return;
  district.innerHTML = `<option value="">${provinceId ? "Loading approved districts…" : "Choose a province first"}</option>`;
  district.disabled = true;
  if (!provinceId) return;
  try {
    const options = await callElection({ action: "options", province_id: provinceId });
    district.innerHTML = `<option value="">${options.districts?.length ? "Select approved district" : "No approved districts are available for this province yet"}</option>`
      + (options.districts || []).map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    district.disabled = !options.districts?.length;
  } catch (error) {
    district.innerHTML = `<option value="">Approved districts unavailable</option>`;
    setMessage($("#election-form-status"), error.message, "error");
  }
};

const fillApplicationForm = () => {
  const phaseSelect = $("#election-phase");
  const officeSelect = $("#election-office");
  const province = $("#election-province");
  const allowedStages = electionStages.filter((stage) => stage.can_apply && stage.status === "open");
  phaseSelect.innerHTML = `<option value="">${allowedStages.length ? "Select an open phase" : "No application phase is open"}</option>`
    + allowedStages.map((stage) => `<option value="${escapeHtml(stage.id)}">${escapeHtml(stage.title)}</option>`).join("");
  officeSelect.innerHTML = `<option value="">Choose a phase first</option>`;
  province.innerHTML = `<option value="">Loading approved provinces / territories…</option>`;
  const submit = $("#jlsc-election-submit");
  if (submit) submit.disabled = allowedStages.length === 0 || !captchaSiteKey;
  if (!allowedStages.length) setMessage($("#election-form-status"), "The first phase announcement is published. Applications will be accepted only after JLSC Administration opens a phase and CAPTCHA protection is active.");
  phaseSelect.addEventListener("change", () => {
    const selected = allowedStages.find((stage) => stage.id === phaseSelect.value);
    officeSelect.innerHTML = `<option value="">Select the office you are applying for</option>`
      + (selected?.positions || []).map((office) => `<option value="${escapeHtml(office)}">${escapeHtml(office)}</option>`).join("");
  });
  province.addEventListener("change", () => loadLocations(province.value));
  $("#election-stage-list")?.addEventListener("click", (event) => {
    const link = event.target.closest("[data-apply-stage]");
    if (!link) return;
    const stage = allowedStages.find((item) => item.id === link.dataset.applyStage);
    if (!stage) return;
    phaseSelect.value = stage.id;
    phaseSelect.dispatchEvent(new Event("change"));
    phaseSelect.focus();
  });
  callElection({ action: "options" }).then((options) => {
    province.innerHTML = `<option value="">Select an approved province or territory</option>`
      + (options.provinces || []).map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("");
    province.disabled = !options.provinces?.length;
    if (!options.provinces?.length) setMessage($("#election-form-status"), "No approved public province options are available yet. JLSC Administration must approve directory locations before applications can be accepted.", "error");
  }).catch((error) => {
    province.innerHTML = `<option value="">Approved provinces unavailable</option>`;
    province.disabled = true;
    setMessage($("#election-form-status"), error.message, "error");
  });
};

const setupForm = () => {
  const form = $("#jlsc-cabinet-application-form");
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const phaseId = $("#election-phase").value;
    const stage = electionStages.find((item) => item.id === phaseId);
    if (!stage?.can_apply) {
      setMessage($("#election-form-status"), "This phase is not accepting applications.", "error");
      return;
    }
    const captchaToken = captchaWidgetId !== null && window.turnstile ? window.turnstile.getResponse(captchaWidgetId) : "";
    if (!captchaToken) {
      setMessage($("#election-form-status"), "Complete the CAPTCHA check before submitting.", "error");
      return;
    }
    const submit = $("#jlsc-election-submit");
    submit.disabled = true;
    setMessage($("#election-form-status"), "Submitting your application securely…");
    try {
      const result = await callElection({
        action: "submit_application",
        stage_id: phaseId,
        office_designation: $("#election-office").value,
        full_name: $("#election-full-name").value.trim(),
        email: $("#election-email").value.trim(),
        province_unit_id: $("#election-province").value,
        district_unit_id: $("#election-district").value,
        city: $("#election-city").value.trim(),
        accept_terms: $("#election-terms").checked,
        captcha_token: captchaToken,
      });
      setMessage($("#election-form-status"), `Application received. Your private reference is ${result.id}. JLSC Administration will review the submission.`, "success");
      form.reset();
      $("#election-district").innerHTML = `<option value="">Choose a province first</option>`;
      $("#election-district").disabled = true;
      resetCaptcha();
    } catch (error) {
      setMessage($("#election-form-status"), error.message || "Your application could not be submitted. Please try again.", "error");
      resetCaptcha();
    } finally {
      submit.disabled = !electionStages.some((item) => item.can_apply) || !captchaSiteKey;
    }
  });
};

const boot = async () => {
  const year = $("#jlsc-election-year");
  if (year) year.textContent = String(new Date().getFullYear());
  setupForm();
  setMessage($("#election-stages-status"), "Loading approved election phases…");
  try {
    const result = await callElection({ action: "bootstrap" });
    electionStages = result.stages || [];
    captchaSiteKey = result.captcha?.enabled ? result.captcha.site_key : null;
    renderStages();
    fillApplicationForm();
    setupCaptcha();
  } catch (error) {
    setMessage($("#election-stages-status"), error.message || "The election information is temporarily unavailable.", "error");
    setMessage($("#election-form-status"), "Applications cannot be submitted until the election service is available.", "error");
    const submit = $("#jlsc-election-submit");
    if (submit) submit.disabled = true;
  }
};

boot();
