// scripts/nav-dropdown.js
// Makes the shared public-site nav (styles/nav.css + <nav class="mainnav">,
// used by about/services/library/practice-area/contact/courses/course-track/
// training) work by tap and by keyboard, not only by mouse :hover.
//
// Why this exists: ".dropdown" / ".submenu" in nav.css used to open purely on
// CSS :hover. That is fine with a mouse, but on a phone or tablet there is no
// hover — the first tap on "Services in Practice ▾" just followed the link
// straight to /services, so the submenu (and the "Practice Areas ▸" flyout,
// which is a <span>, not a link, and so was completely unreachable on touch)
// could never be seen or opened at all.
//
// Fix, without editing the markup on every page: at load time, inject one
// small ▾/▸ toggle button next to each dropdown trigger. Tapping or pressing
// Enter/Space on that button toggles an explicit ".open" class (handled in
// nav.css); the original link/label is left completely alone and still
// navigates normally when tapped directly. Hover-to-open on real pointer
// devices (nav.css's "@media (hover:hover) and (pointer:fine)" rule) is
// unaffected by any of this.
(function () {
  function ready(fn) {
    if (document.readyState !== "loading") fn();
    else document.addEventListener("DOMContentLoaded", fn);
  }

  ready(function () {
    var nav = document.querySelector("nav.mainnav");
    if (!nav) return; // this page doesn't use the shared public nav

    // Flags the stylesheet's ".jc-has-dd-js .dd-toggle{display:inline-flex}"
    // rule on, so the toggle buttons are invisible if this script fails to
    // load (CSS hover-to-open still works on a mouse either way).
    document.documentElement.classList.add("jc-has-dd-js");

    function closeAll(except, restoreFocus) {
      nav.querySelectorAll(".dropdown.open, .submenu.open").forEach(function (el) {
        if (el !== except) {
          el.classList.remove("open");
          var btn = el.querySelector(":scope > .dd-toggle");
          if (btn) btn.setAttribute("aria-expanded", "false");
          if (restoreFocus && btn && document.activeElement === document.body) btn.focus();
        }
      });
    }

    var menuId = 0;
    function makeToggle(trigger, host, label) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dd-toggle";
      btn.setAttribute("aria-haspopup", "true");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", label);
      var menu = host.querySelector(":scope > .dropdown-menu, :scope > .submenu-menu");
      if (menu) {
        if (!menu.id) menu.id = "jc-menu-" + (++menuId);
        btn.setAttribute("aria-controls", menu.id);
      }
      btn.textContent = "▾";
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var isOpen = host.classList.contains("open");
        closeAll(isOpen ? null : host);
        host.classList.toggle("open", !isOpen);
        btn.setAttribute("aria-expanded", String(!isOpen));
        if (!isOpen && menu) menu.setAttribute("tabindex", "-1");
      });
      trigger.insertAdjacentElement("afterend", btn);
    }

    nav.querySelectorAll(":scope .dropdown").forEach(function (dd) {
      var trigger = dd.querySelector(":scope > a, :scope > span");
      if (trigger) makeToggle(trigger, dd, "Toggle submenu");
    });
    nav.querySelectorAll(":scope .submenu").forEach(function (sm) {
      var trigger = sm.querySelector(":scope > span");
      if (trigger) makeToggle(trigger, sm, "Toggle submenu");
    });

    // Tapping/clicking anywhere outside the nav closes any open menu.
    document.addEventListener("click", function (e) {
      if (!nav.contains(e.target)) closeAll(null);
    });
    // Esc closes whatever is open — keyboard users get a way out without
    // having to tab all the way through every item.
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        var open = nav.querySelector(".dropdown.open, .submenu.open");
        closeAll(null, true);
        if (open) {
          var toggle = open.querySelector(":scope > .dd-toggle");
          if (toggle) toggle.focus();
        }
      }
    });
  });
})();
