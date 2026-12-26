/* Shared JurisCraft Pakistan public navigation.
 * This is deliberately page-agnostic: every public/JLSC page mounts the same
 * contract, while page-specific breadcrumbs and in-page navigation remain intact.
 */
(() => {
  const NAV_ID = "jc-public-nav";
  const THEME_KEY = "jc-theme-mode";
  const navMarkup = `
    <a class="jc-public-brand" href="/" aria-label="Juris Craft Pakistan home">
      <img src="/assets/juriscraft-logo-transparent.png" alt="Juris Craft Pakistan logo">
      <span>JurisCraft Pakistan</span>
    </a>
    <button class="jc-public-mobile-toggle" type="button" aria-expanded="false" aria-controls="${NAV_ID}-links" aria-label="Open navigation"><span></span><span></span><span></span></button>
    <div class="jc-public-links" id="${NAV_ID}-links">
      <a href="/">Home</a>
      <a href="/about">About</a>
      <a href="/services">Services</a>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Teaching &amp; Training <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/courses">Courses</a><a href="/courses/training">Trainings</a><a href="/courses/webinar">Webinars</a><a href="/courses/workshop">Workshops</a><a href="/courses/seminar">Sessions &amp; Seminars</a><a href="/syllabus-overview">Syllabus</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Law Students Councils <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/law-students-councils">JLSC home</a><a href="/jlsc-registration">JLSC Registration</a><a href="/central-cabinet-elections">Cabinet applications</a><a href="/central-cabinet-terms">Cabinet terms</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Teams <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/teams/founding-team">Founding Team</a><a href="/teams/national-council">National Council</a><a href="/teams/central-cabinet">Central Cabinet</a><a href="/my-teams#national-council">National-wide legacy view</a><a href="/my-teams#provincial-councils">Provincial &amp; Territorial Councils</a><a href="/my-teams#divisional-councils">Divisional Councils</a><a href="/my-teams#local-units">Local Coordination Units</a><a href="/my-teams#campus-councils">Campus Councils</a><a href="/my-teams#core-teams">Core Teams</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Publications <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/notices">Notices &amp; Announcements</a><a href="/my-teams">My Teams</a><a href="/blog">Blog</a><a href="/articles">Articles</a><a href="/events">Events</a><a href="/gallery">Gallery</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Library <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/legal-tools-hub">Legal Tools Hub</a><a href="/legal-research#statutes">Statutes</a><a href="/legal-research#judgments">Judgments &amp; Citations</a><a href="/legal-research#glossary">Glossary</a><a href="/desk">Matter Desk</a><a href="/ict-tools">ICT Court References</a><a href="/quick-references">Quick References</a><a href="/workflows">Research &amp; Drafting Workflows</a><a href="/community">Community Digest</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Contact <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/pricing">Pricing</a><a href="/faqs">FAQs</a><a href="/contact">Contact</a>
      </div></div>
    </div>
    <div class="jc-public-actions"><a href="/login" class="jc-public-signin">Log in</a><a href="/signup" class="jc-public-signup">Sign up</a><div class="jc-theme-control"><button class="jc-theme-trigger" type="button" aria-expanded="false" aria-haspopup="true" aria-controls="jc-theme-menu"><span aria-hidden="true">◐</span><span class="jc-theme-current">Theme</span><span aria-hidden="true">▾</span></button><div class="jc-theme-menu" id="jc-theme-menu" role="menu" aria-label="Theme mode"><button type="button" role="menuitemradio" data-theme-mode="light">Light</button><button type="button" role="menuitemradio" data-theme-mode="dark">Dark</button><button type="button" role="menuitemradio" data-theme-mode="default">Default (system)</button></div></div><button id="language-toggle" class="jc-public-language" type="button" aria-label="Switch to Urdu">اردو</button></div>`;

  function readTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return ["light", "dark", "default"].includes(saved) ? saved : "default";
    } catch { return "default"; }
  }

  function applyTheme(mode) {
    const selected = ["light", "dark", "default"].includes(mode) ? mode : "default";
    document.documentElement.setAttribute("data-theme", selected);
    try { localStorage.setItem(THEME_KEY, selected); } catch { /* storage may be unavailable */ }
    const current = document.querySelector(".jc-theme-current");
    if (current) current.textContent = selected === "default" ? "Default" : selected[0].toUpperCase() + selected.slice(1);
    document.querySelectorAll("[data-theme-mode]").forEach((option) => {
      option.setAttribute("aria-checked", String(option.dataset.themeMode === selected));
    });
  }

  function removeLegacyTopNavigation() {
    document.querySelectorAll("nav.jc-nav, header.jlsc-site-header, nav.mainnav:not(.toc), header.mainnav, header > nav.mainnav, header > nav.jc-nav").forEach((el) => el.remove());
    document.querySelectorAll("header").forEach((header) => {
      if (header.querySelector("nav:not(.toc):not(.jlsc-office-breadcrumb)") && !header.id?.startsWith("app")) header.remove();
      else if (!header.id?.startsWith("app") && !header.textContent.trim() && !header.querySelector("nav")) header.remove();
    });
  }

  function mount() {
    if (document.getElementById(NAV_ID)) return;
    applyTheme(readTheme());
    removeLegacyTopNavigation();
    const nav = document.createElement("nav");
    nav.id = NAV_ID;
    nav.className = "jc-public-nav";
    nav.setAttribute("aria-label", "Primary navigation");
    nav.innerHTML = navMarkup;
    document.body.prepend(nav);

    const mobile = nav.querySelector(".jc-public-mobile-toggle");
    const links = nav.querySelector(".jc-public-links");
    mobile.addEventListener("click", () => {
      const open = links.classList.toggle("is-open");
      mobile.setAttribute("aria-expanded", String(open));
      mobile.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
    });
    // Fine pointer (mouse) vs coarse (touch) — hover-to-open only makes sense
    // for a mouse; on touch it would fire from the tap itself and conflict
    // with the click toggle below.
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let closeHoverTimer = null;
    function setMenuOpen(menu, trigger, open) {
      menu.classList.toggle("is-open", open);
      trigger.setAttribute("aria-expanded", String(open));
    }
    function closeOtherMenus(except) {
      nav.querySelectorAll(".jc-public-menu.is-open").forEach((other) => {
        if (other !== except) setMenuOpen(other, other.querySelector(":scope > button"), false);
      });
    }
    nav.querySelectorAll(".jc-public-menu").forEach((menu) => {
      const trigger = menu.querySelector(":scope > button");
      const dropdown = menu.querySelector(":scope > .jc-public-dropdown");
      trigger.addEventListener("click", (event) => {
        event.preventDefault();
        clearTimeout(closeHoverTimer);
        setMenuOpen(menu, trigger, !menu.classList.contains("is-open"));
        closeOtherMenus(menu);
      });
      if (canHover) {
        // Small open/close delays so a mouse passing over the nav bar, or a
        // brief dip toward the submenu's own edge, doesn't flicker the menu.
        menu.addEventListener("mouseenter", () => {
          clearTimeout(closeHoverTimer);
          setMenuOpen(menu, trigger, true);
          closeOtherMenus(menu);
        });
        menu.addEventListener("mouseleave", () => {
          closeHoverTimer = setTimeout(() => setMenuOpen(menu, trigger, false), 150);
        });
      }
      // Arrow-key navigation once a dropdown is open, so keyboard users can
      // move through its links without tabbing one at a time.
      trigger.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setMenuOpen(menu, trigger, true);
          closeOtherMenus(menu);
          dropdown.querySelector("a")?.focus();
        }
      });
      const dropdownLinks = Array.from(dropdown.querySelectorAll("a"));
      dropdownLinks.forEach((link, i) => {
        link.addEventListener("keydown", (event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); (dropdownLinks[i + 1] || dropdownLinks[0]).focus(); }
          else if (event.key === "ArrowUp") { event.preventDefault(); (dropdownLinks[i - 1] || dropdownLinks[dropdownLinks.length - 1]).focus(); }
          else if (event.key === "Escape") { event.preventDefault(); setMenuOpen(menu, trigger, false); trigger.focus(); }
        });
      });
    });
    const themeTrigger = nav.querySelector(".jc-theme-trigger");
    const themeMenu = nav.querySelector(".jc-theme-menu");
    themeTrigger.addEventListener("click", () => {
      const open = themeMenu.classList.toggle("is-open");
      themeTrigger.setAttribute("aria-expanded", String(open));
    });
    nav.querySelectorAll("[data-theme-mode]").forEach((option) => option.addEventListener("click", () => {
      applyTheme(option.dataset.themeMode);
      themeMenu.classList.remove("is-open");
      themeTrigger.setAttribute("aria-expanded", "false");
    }));
    document.addEventListener("click", (event) => {
      if (!nav.contains(event.target)) {
        nav.querySelectorAll(".jc-public-menu.is-open").forEach((menu) => menu.classList.remove("is-open"));
        links.classList.remove("is-open");
        mobile.setAttribute("aria-expanded", "false");
        mobile.setAttribute("aria-label", "Open navigation");
        themeMenu.classList.remove("is-open");
        themeTrigger.setAttribute("aria-expanded", "false");
      }
    });
    // Clicking any actual navigation link (not a dropdown trigger button,
    // which has no href) closes the mobile drawer and any open submenu
    // immediately, so the menu never stays stuck open over the destination
    // page after navigating or following a same-page anchor.
    nav.querySelectorAll(".jc-public-links a").forEach((a) => {
      a.addEventListener("click", () => {
        nav.querySelectorAll(".jc-public-menu.is-open").forEach((menu) => {
          menu.classList.remove("is-open");
          menu.querySelector(":scope > button")?.setAttribute("aria-expanded", "false");
        });
        links.classList.remove("is-open");
        mobile.setAttribute("aria-expanded", "false");
        mobile.setAttribute("aria-label", "Open navigation");
      });
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") { nav.querySelectorAll(".jc-public-menu.is-open").forEach((menu) => menu.classList.remove("is-open")); links.classList.remove("is-open"); themeMenu.classList.remove("is-open"); themeTrigger.setAttribute("aria-expanded", "false"); mobile.setAttribute("aria-expanded", "false"); } });

    document.querySelectorAll(".yr").forEach((year) => { year.textContent = new Date().getFullYear(); });

    // Mark whichever nav link (or, for a dropdown item, its parent trigger)
    // matches the current page, so visitors always see where they are.
    const herePath = location.pathname.replace(/\/index\.html$/, "/").replace(/\/+$/, "") || "/";
    nav.querySelectorAll(".jc-public-links a[href]").forEach((a) => {
      let linkPath;
      try { linkPath = new URL(a.getAttribute("href"), location.origin).pathname.replace(/\/+$/, "") || "/"; }
      catch { return; }
      if (linkPath !== herePath) return;
      a.setAttribute("aria-current", "page");
      const parentMenu = a.closest(".jc-public-menu");
      if (parentMenu) parentMenu.querySelector(":scope > button")?.setAttribute("aria-current", "true");
    });

    const language = nav.querySelector("#language-toggle");
    language.addEventListener("click", () => {
      const urdu = document.body.classList.toggle("urdu");
      document.documentElement.lang = urdu ? "ur" : "en";
      document.documentElement.dir = urdu ? "rtl" : "ltr";
      language.textContent = urdu ? "English" : "اردو";
      language.setAttribute("aria-label", urdu ? "Switch to English" : "Switch to Urdu");
    });
    applyTheme(readTheme());
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true }); else mount();
})();
