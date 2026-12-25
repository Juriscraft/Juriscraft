// ======================================================================
// Desktop sidebar collapse/expand (icon-only rail)
// ----------------------------------------------------------------------
// Scope: #app-nav only, and only at the desktop breakpoint (see the
// matching `@media (min-width: 981px)` block in styles/sidebar-collapse.css
// and the `.sidebar-collapse-toggle { display:none }` rule under
// `@media (max-width: 980px)` in styles/jc-global.css). This file is a
// plain, non-module script (see the loading comment in index.html) because
// it defines toggleSidebarCollapsed() as a global for the inline
// onclick="toggleSidebarCollapsed()" on #sidebar-collapse-toggle, the same
// pattern app-part1.js/app-part2.js already use for openAppNav()/
// closeAppNav() etc.
//
// Responsibilities:
//   1. Toggle #app-nav.sidebar-collapsed and persist the choice in
//      localStorage so it survives reloads and new tabs.
//   2. Apply the persisted state on load, before first paint where
//      possible, to avoid a visible flash of the wrong width.
//   3. Keep each .side-link's title/tooltip text (data-tooltip) in sync
//      with its own visible label at runtime, rather than duplicating
//      ~44 nav labels by hand in markup. A MutationObserver covers links
//      that are added, relabelled, or shown/hidden later (role-gated
//      Administration links, etc.) without needing to re-run init.
//   4. Never touch the mobile drawer (#app-nav.open / #app-overlay /
//      openAppNav() / closeAppNav() in scripts/app-part2.js) or
//      nav-groups.js's accordion state — those are separate concerns and
//      this file does not read or write their state.
// ======================================================================
(function () {
  "use strict";

  var STORAGE_KEY = "jc-sidebar-collapsed";
  var NAV_ID = "app-nav";
  var TOGGLE_ID = "sidebar-collapse-toggle";

  function getStoredCollapsed() {
    try {
      return localStorage.getItem(STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function setStoredCollapsed(collapsed) {
    try {
      if (collapsed) localStorage.setItem(STORAGE_KEY, "1");
      else localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
      /* localStorage unavailable (private mode, quota) — fail silently;
         the toggle still works for the current page view. */
    }
  }

  function applyToggleA11y(nav, toggle, collapsed) {
    if (!toggle) return;
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    toggle.setAttribute("title", collapsed ? "Expand sidebar" : "Collapse sidebar");
  }

  function setCollapsed(collapsed, opts) {
    var nav = document.getElementById(NAV_ID);
    if (!nav) return;
    var toggle = document.getElementById(TOGGLE_ID);
    nav.classList.toggle("sidebar-collapsed", collapsed);
    applyToggleA11y(nav, toggle, collapsed);
    if (!opts || !opts.skipPersist) setStoredCollapsed(collapsed);
  }

  // Global — called by the inline onclick on #sidebar-collapse-toggle.
  window.toggleSidebarCollapsed = function toggleSidebarCollapsed() {
    var nav = document.getElementById(NAV_ID);
    if (!nav) return;
    setCollapsed(!nav.classList.contains("sidebar-collapsed"));
  };

  // ---- Tooltip text sync -------------------------------------------------
  // Fills each .side-link's data-tooltip from its own visible label so the
  // CSS (styles/sidebar-collapse.css, .side-link[data-tooltip]::after) has
  // text to show on hover once the link's own label is hidden by the
  // collapsed rail. Reads the link's accessible label rather than assuming
  // a fixed DOM shape, so it keeps working if a link later includes extra
  // markup (e.g. a lock-badge or an Urdu label span).
  function labelForLink(link) {
    var explicit = link.getAttribute("title");
    // Prefer the plain visible text over `title`, which on several links
    // holds a longer explanatory sentence meant for a native title=
    // tooltip rather than a short rail-tooltip label; fall back to title
    // only if there is no usable text content.
    var clone = link.cloneNode(true);
    clone.querySelectorAll(".lock-badge, .ur-label").forEach(function (el) {
      el.remove();
    });
    var text = (clone.textContent || "").replace(/\s+/g, " ").trim();
    if (text) return text;
    return explicit || "";
  }

  function syncTooltip(link) {
    var label = labelForLink(link);
    if (label) link.setAttribute("data-tooltip", label);
    else link.removeAttribute("data-tooltip");
  }

  function syncAllTooltips(root) {
    (root || document)
      .querySelectorAll("#" + NAV_ID + " .side-link")
      .forEach(syncTooltip);
  }

  var tooltipObserver = null;
  function observeTooltips() {
    var nav = document.getElementById(NAV_ID);
    if (!nav || typeof MutationObserver === "undefined") return;
    if (tooltipObserver) tooltipObserver.disconnect();
    tooltipObserver = new MutationObserver(function (mutations) {
      var dirty = false;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === "childList" || m.type === "characterData") {
          dirty = true;
          break;
        }
        if (m.type === "attributes" && m.target.nodeType === 1) {
          var el = m.target;
          if (
            el.classList &&
            el.classList.contains("side-link") &&
            (m.attributeName === "style" || m.attributeName === "class")
          ) {
            // Visibility/role-gating toggles (style.display, class changes)
            // don't change the label text, so no re-sync needed for those —
            // but a freshly-shown link that was added after our first pass
            // (childList case above) still gets covered there.
            continue;
          }
          if (el.classList && el.classList.contains("side-link")) dirty = true;
        }
      }
      if (dirty) syncAllTooltips(nav);
    });
    tooltipObserver.observe(nav, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["style", "class"],
    });
  }

  // ---- Init ---------------------------------------------------------------
  // Apply the persisted collapsed state as early as possible (desktop only
  // in effect, since the CSS gates the collapsed layout to >=981px, but we
  // don't gate the class itself here — the stylesheet's own min-width media
  // query is what keeps this a no-op on mobile without needing a JS width
  // check that could race the mobile drawer's own state).
  function init() {
    setCollapsed(getStoredCollapsed(), { skipPersist: true });
    syncAllTooltips();
    observeTooltips();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
