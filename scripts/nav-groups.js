// ======== Collapsible sidebar nav groups ========
// Each .nav-section remembers its open/closed state in localStorage so the
// sidebar stays the way the user left it between visits. Whatever panel is
// active always gets its group auto-expanded so the highlighted link is
// never hidden inside a collapsed section.
const NAV_GROUP_STORAGE_KEY = "jc-nav-groups-collapsed";
function getCollapsedNavGroups() {
  try { return JSON.parse(localStorage.getItem(NAV_GROUP_STORAGE_KEY)) || {}; } catch (_) { return {}; }
}
function setNavGroupCollapsed(group, collapsed) {
  const state = getCollapsedNavGroups();
  if (collapsed) state[group] = true; else delete state[group];
  try { localStorage.setItem(NAV_GROUP_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  const section = document.querySelector('#app-navigation .nav-section[data-group="' + group + '"]');
  if (section) {
    section.classList.toggle("collapsed", collapsed);
    const toggle = section.querySelector("[data-nav-toggle]");
    if (toggle) toggle.setAttribute("aria-expanded", String(!collapsed));
  }
}
function toggleNavGroup(group) {
  const section = document.querySelector('#app-navigation .nav-section[data-group="' + group + '"]');
  if (!section) return;
  setNavGroupCollapsed(group, !section.classList.contains("collapsed"));
}
function expandNavGroupForPanel(name) {
  const link = document.querySelector('#app-navigation .side-link.active');
  const section = link && link.closest(".nav-section");
  if (section && section.classList.contains("collapsed")) setNavGroupCollapsed(section.dataset.group, false);
}
function initNavGroups() {
  const collapsed = getCollapsedNavGroups();
  document.querySelectorAll("#app-navigation .nav-section").forEach(section => {
    section.classList.toggle("collapsed", !!collapsed[section.dataset.group]);
    const toggle = section.querySelector("[data-nav-toggle]");
    if (toggle) toggle.setAttribute("aria-expanded", String(!collapsed[section.dataset.group]));
  });
  document.querySelectorAll("#app-navigation [data-nav-toggle]").forEach(btn => {
    btn.addEventListener("click", () => toggleNavGroup(btn.dataset.navToggle));
  });
  expandNavGroupForPanel();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initNavGroups); else initNavGroups();
