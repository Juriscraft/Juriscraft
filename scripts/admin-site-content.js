import { slugifyTeam, teamParentOptions, teamRoutePath, validateTeamDraft } from "./team-directory-utils.js";
import { SITE_PAGE_HOOKS, cleanPageCopy } from "./site-page-content.js";

const supabase = window.jcSupabase;
const $ = (selector) => document.querySelector(selector);
const gate = $("#admin-gate");
const gateMessage = $("#admin-gate-message");
const workspace = $("#admin-workspace");
const teamsList = $("#teams-list");
const pagesList = $("#pages-list");
const adminFeedback = $("#admin-feedback");
let teamRows = [];
let pageRows = [];
let currentUserId = "";
let slugTouched = false;

function setMessage(target, text, isError = false) {
  target.textContent = text;
  target.classList.toggle("is-error", isError);
}

function textNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text ?? "";
  return node;
}

function displayStatus(team) {
  if (team.review_status === "approved" && team.is_published) return "Published";
  if (team.review_status === "pending_review") return "Pending review";
  if (team.review_status === "rejected") return "Changes requested";
  return "Draft / hidden";
}

function teamById(id) {
  return teamRows.find((team) => team.id === id) || null;
}

function renderTeams() {
  teamsList.replaceChildren();
  if (!teamRows.length) {
    teamsList.append(textNode("p", "muted", "No team records are available."));
    return;
  }
  const ordered = [...teamRows].sort((a, b) => {
    const parentOrder = String(a.parent_team_id || "").localeCompare(String(b.parent_team_id || ""));
    return parentOrder || Number(a.sort_order || 0) - Number(b.sort_order || 0) || a.name.localeCompare(b.name);
  });
  for (const team of ordered) {
    const card = document.createElement("article");
    card.className = "record-card";
    const main = document.createElement("div");
    main.className = "record-main";
    const parent = team.parent_team_id ? teamById(team.parent_team_id) : null;
    const heading = textNode("h3", "", team.name || "Untitled team");
    main.append(heading);
    const meta = textNode("p", "record-meta", `${parent ? `${parent.name} chapter · ` : "Top-level team · "}${team.slug} · ${displayStatus(team)}`);
    main.append(meta);
    if (team.description) main.append(textNode("p", "record-description", team.description));
    const actions = document.createElement("div");
    actions.className = "record-actions";
    const route = document.createElement("a");
    route.className = "button-link button-secondary";
    route.href = teamRoutePath(team, teamRows);
    route.textContent = "Open public route";
    route.target = "_blank";
    route.rel = "noopener noreferrer";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "button-secondary";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => openTeamForm(team));
    actions.append(route, edit);
    card.append(main, actions);
    teamsList.append(card);
  }
}

function renderParentOptions(selectedId = "", editingId = "") {
  const select = $("#team-parent");
  select.replaceChildren(new Option("Top-level team", ""));
  for (const team of teamParentOptions(teamRows, editingId).sort((a, b) => a.name.localeCompare(b.name))) {
    select.add(new Option(team.name, team.id));
  }
  select.value = selectedId || "";
}

function openTeamForm(team = null) {
  const form = $("#team-form");
  form.hidden = false;
  $("#team-id").value = team?.id || "";
  $("#team-name").value = team?.name || "";
  $("#team-slug").value = team?.slug || "";
  $("#team-title").value = team?.title || "";
  $("#team-order").value = String(team?.sort_order ?? 50);
  $("#team-description").value = team?.description || "";
  $("#team-publish").checked = team?.review_status === "approved" && !!team?.is_published;
  slugTouched = !!team;
  renderParentOptions(team?.parent_team_id || "", team?.id || "");
  const hasChildren = !!team && teamRows.some((row) => row.parent_team_id === team.id);
  $("#team-parent").disabled = hasChildren;
  $("#team-message").textContent = hasChildren ? "Parent is locked because this team already has chapters." : "";
  form.scrollIntoView({ behavior: "smooth", block: "start" });
  $("#team-name").focus({ preventScroll: true });
}

function clearTeamForm() {
  $("#team-form").reset();
  $("#team-id").value = "";
  $("#team-order").value = "50";
  $("#team-parent").disabled = false;
  $("#team-form").hidden = true;
  $("#team-message").textContent = "";
  slugTouched = false;
}

async function loadTeams() {
  const { data, error } = await supabase
    .from("site_teams")
    .select("id,name,slug,title,description,sort_order,is_published,review_status,parent_team_id")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .limit(200);
  if (error) {
    teamsList.replaceChildren(textNode("p", "is-error", `Could not load Teams: ${error.message}`));
    return;
  }
  teamRows = Array.isArray(data) ? data : [];
  renderParentOptions();
  renderTeams();
}

function renderPageSections() {
  pagesList.replaceChildren();
  if (!pageRows.length) {
    pagesList.append(textNode("p", "muted", "No page-control sections were returned. Confirm the migration is applied."));
    return;
  }
  for (const row of pageRows) {
    const item = document.createElement("article");
    item.className = "record-card";
    const details = document.createElement("div");
    details.className = "record-main";
    details.append(textNode("h3", "", row.heading || row.label || row.section_key));
    details.append(textNode("p", "record-meta", `${row.page_key} / ${row.section_key} · ${row.is_visible ? "Visible" : "Hidden"}`));
    if (row.body) details.append(textNode("p", "record-description", row.body));
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "button-secondary";
    edit.textContent = "Edit section";
    edit.addEventListener("click", () => loadSectionIntoForm(row));
    item.append(details, edit);
    pagesList.append(item);
  }
}

function currentPageSections(pageKey) {
  return (pageRows || []).filter((row) => row.page_key === pageKey && SITE_PAGE_HOOKS[pageKey]?.includes(row.section_key));
}

function fillPageForm(row) {
  $("#page-eyebrow").value = row?.eyebrow || "";
  $("#page-heading").value = row?.heading || "";
  $("#page-body").value = row?.body || "";
  $("#page-visible").checked = row ? !!row.is_visible : true;
  $("#page-message").textContent = row ? `Editing ${row.label}.` : "";
}

function loadSectionOptions() {
  const pageKey = $("#page-key").value;
  const select = $("#page-section");
  select.replaceChildren();
  for (const row of currentPageSections(pageKey)) {
    select.add(new Option(row.label, row.section_key));
  }
  if (!select.options.length) select.add(new Option("No sections available", ""));
  const chosen = pageRows.find((row) => row.page_key === pageKey && row.section_key === select.value);
  fillPageForm(chosen);
}

function loadSectionIntoForm(row) {
  $("#page-key").value = row.page_key;
  loadSectionOptions();
  $("#page-section").value = row.section_key;
  fillPageForm(row);
}

async function loadPageSections() {
  const { data, error } = await supabase
    .from("site_page_sections")
    .select("page_key,section_key,label,is_visible,eyebrow,heading,body,updated_at,updated_by")
    .order("page_key", { ascending: true })
    .order("section_key", { ascending: true });
  if (error) {
    pagesList.replaceChildren(textNode("p", "is-error", `Could not load page sections: ${error.message}`));
    pageRows = [];
    loadSectionOptions();
    return;
  }
  pageRows = (data || []).filter((row) => SITE_PAGE_HOOKS[row.page_key]?.includes(row.section_key));
  renderPageSections();
  loadSectionOptions();
}

async function initialize() {
  if (!supabase) {
    gateMessage.textContent = "The secure Supabase client is unavailable. Please reload or contact the site administrator.";
    return;
  }
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const user = sessionData?.session?.user;
    if (!user) {
      gateMessage.textContent = "Sign in with an administrator account to manage Teams and public page copy.";
      $("#admin-signin-link").hidden = false;
      return;
    }
    currentUserId = user.id;
    const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError || profile?.role !== "admin") {
      gateMessage.textContent = "This page is limited to platform admins. Database row-level security independently enforces every write.";
      return;
    }
    gate.hidden = true;
    workspace.hidden = false;
    await Promise.all([loadTeams(), loadPageSections()]);
  } catch (_) {
    gateMessage.textContent = "Could not verify your session. Please reload and sign in again.";
  }
}

$("#team-name").addEventListener("input", () => {
  if (!slugTouched) $("#team-slug").value = slugifyTeam($("#team-name").value);
});
$("#team-slug").addEventListener("input", () => { slugTouched = true; });
$("#team-new").addEventListener("click", () => openTeamForm());
$("#team-cancel").addEventListener("click", clearTeamForm);

document.querySelectorAll("[data-admin-tab]").forEach((button) => button.addEventListener("click", () => {
  document.querySelectorAll("[data-admin-tab]").forEach((tab) => {
    const active = tab === button;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
    const active = panel.dataset.adminPanel === button.dataset.adminTab;
    panel.classList.toggle("is-active", active);
    panel.hidden = !active;
  });
}));

$("#team-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = $("#team-message");
  const id = $("#team-id").value;
  const prior = id ? teamById(id) : null;
  const sortOrder = Number($("#team-order").value || 0);
  const payload = {
    name: $("#team-name").value.trim(),
    slug: $("#team-slug").value.trim(),
    title: $("#team-title").value.trim(),
    description: cleanPageCopy($("#team-description").value, 2000).trim(),
    sort_order: Number.isFinite(sortOrder) ? Math.max(0, Math.min(9999, Math.trunc(sortOrder))) : 50,
    parent_team_id: $("#team-parent").disabled ? (prior?.parent_team_id || null) : ($("#team-parent").value || null),
  };
  const validation = validateTeamDraft(payload, teamRows, id);
  if (validation) { setMessage(message, validation, true); return; }
  if (prior?.review_status === "approved" && prior.is_published && !window.confirm("Saving changes resubmits this Team for review and can hide it until the approval step completes. Continue?")) {
    setMessage(message, "Save cancelled.");
    return;
  }

  setMessage(message, "Saving content…");
  let result;
  if (id) {
    result = await supabase.from("site_teams").update(payload).eq("id", id).select("id");
  } else {
    result = await supabase.from("site_teams").insert({ ...payload, review_status: "pending_review", is_published: false }).select("id");
  }
  // .select("id") now runs on both branches so a write that RLS silently
  // filters down to zero rows (no error, just no rows touched/returned) is
  // caught here instead of being reported as a success.
  const savedRow = Array.isArray(result.data) ? result.data[0] : null;
  const savedId = savedRow?.id || "";
  if (result.error || !savedId) {
    setMessage(message, `Content save failed: ${result.error?.message || "No record was saved — check your permissions."}`, true);
    return;
  }

  // Match the existing protected member-save flow: content first, then submit
  // to pending_review, then (only when explicitly checked) approve + publish.
  if (id) {
    result = await supabase.from("site_teams").update({ review_status: "pending_review" }).eq("id", savedId).select("id");
    if (result.error || !result.data?.length) {
      setMessage(message, `Content saved, but review submission failed: ${result.error?.message || "No matching row was updated."}`, true);
      await loadTeams();
      return;
    }
  }
  if ($("#team-publish").checked) {
    result = await supabase.from("site_teams").update({ review_status: "approved", is_published: true }).eq("id", savedId).select("id");
  } else {
    result = await supabase.from("site_teams").update({ is_published: false }).eq("id", savedId).select("id");
  }
  if (result.error || !result.data?.length) {
    setMessage(message, `Content saved, but publication status was not changed: ${result.error?.message || "No matching row was updated."}`, true);
    await loadTeams();
    return;
  }
  const successMessage = $("#team-publish").checked ? "Team saved, approved and published." : "Team saved and left unpublished for review.";
  await loadTeams();
  clearTeamForm();
  setMessage(adminFeedback, successMessage);
});

$("#page-key").addEventListener("change", loadSectionOptions);
$("#page-section").addEventListener("change", () => {
  const row = pageRows.find((item) => item.page_key === $("#page-key").value && item.section_key === $("#page-section").value);
  if (row) loadSectionIntoForm(row);
});

$("#page-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = $("#page-message");
  const pageKey = $("#page-key").value;
  const sectionKey = $("#page-section").value;
  if (!SITE_PAGE_HOOKS[pageKey]?.includes(sectionKey)) {
    setMessage(message, "That page section is not in the fixed allowlist.", true);
    return;
  }
  const prior = pageRows.find((row) => row.page_key === pageKey && row.section_key === sectionKey);
  const payload = {
    page_key: pageKey,
    section_key: sectionKey,
    label: prior?.label || `${pageKey} ${sectionKey}`.slice(0, 100),
    is_visible: $("#page-visible").checked,
    eyebrow: cleanPageCopy($("#page-eyebrow").value, 120).trim(),
    heading: cleanPageCopy($("#page-heading").value, 180).trim(),
    body: cleanPageCopy($("#page-body").value, 2000).trim(),
    updated_by: currentUserId || null,
    updated_at: new Date().toISOString(),
  };
  setMessage(message, "Saving section…");
  const result = prior
    ? await supabase.from("site_page_sections").update(payload).eq("page_key", pageKey).eq("section_key", sectionKey).select("page_key")
    : await supabase.from("site_page_sections").insert(payload).select("page_key");
  if (result.error || !result.data?.length) {
    setMessage(message, `Save failed: ${result.error?.message || "No matching row was saved — check your permissions."}`, true);
    return;
  }
  await loadPageSections();
  setMessage(message, "Page section saved. Reload the public page to verify the change.");
});

initialize();
