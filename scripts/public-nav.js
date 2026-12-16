/* Shared JurisCraft Pakistan public navigation.
 * This is deliberately page-agnostic: every public/JLSC page mounts the same
 * contract, while page-specific breadcrumbs and in-page navigation remain intact.
 */
(() => {
  const NAV_ID = "jc-public-nav";
  const navMarkup = `
    <a class="jc-public-brand" href="/" aria-label="Juris Craft Pakistan home">
      <img src="/assets/juriscraft-logo-transparent.png" alt="Juris Craft Pakistan logo">
      <span>Juris Craft Pakistan</span>
    </a>
    <button class="jc-public-mobile-toggle" type="button" aria-expanded="false" aria-controls="${NAV_ID}-links" aria-label="Open navigation"><span></span><span></span><span></span></button>
    <div class="jc-public-links" id="${NAV_ID}-links">
      <a href="/about">About</a>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Services in Practice <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/case-management">Case Management &amp; Litigation Support</a><a href="/succession">Succession &amp; Inheritance</a><a href="/drafting">Drafting &amp; Applications</a><a href="/legal-research">Legal Research</a><span class="jc-public-label">Practice Areas</span><a href="/practice-area?area=civil-law">Civil Law</a><a href="/practice-area?area=criminal-law">Criminal Law</a><a href="/practice-area?area=family-law">Family Law</a><a href="/practice-area?area=taxation-law">Taxation Law</a><a href="/practice-area?area=corporate-commercial-law">Corporate &amp; Commercial</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Teaching &amp; Training <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/courses">Courses</a><a href="/courses/training">Trainings</a><a href="/courses/webinar">Webinars</a><a href="/courses/workshop">Workshops</a><a href="/courses/seminar">Sessions &amp; Seminars</a><a href="/syllabus-overview">Syllabus</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Law Students Councils <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/law-students-councils">JLSC home</a><a href="/jlsc-registration">JLSC Registration</a><a href="/central-cabinet">Central Cabinet</a><a href="/central-cabinet-elections">Cabinet applications</a><a href="/central-cabinet-terms">Cabinet terms</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Teams <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/my-teams#founders-co-founders">Founders &amp; Co-Founders</a><a href="/my-teams#founder-cabinets">Founder Cabinets</a><a href="/my-teams#national-wide-cabinets">National-Wide Cabinets</a><a href="/my-teams#province-wise-cabinets">Province-Wise Cabinets</a><a href="/my-teams#province-chapters">Province Chapters</a><a href="/my-teams#tehsil-level-cabinets">Tehsil Level Cabinets</a><a href="/my-teams#core-teams">Core Teams</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Publications <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/notices">Notices &amp; Announcements</a><a href="/blog">Blog</a><a href="/articles">Articles</a><a href="/events">Events</a><a href="/gallery">Gallery</a>
      </div></div>
      <div class="jc-public-menu"><button type="button" aria-expanded="false">Library <span aria-hidden="true">▾</span></button><div class="jc-public-dropdown">
        <a href="/legal-tools-hub">Legal Tools Hub</a><a href="/legal-research#statutes">Statutes</a><a href="/legal-research#judgments">Judgments &amp; Citations</a><a href="/legal-research#glossary">Glossary</a><a href="/desk.html">Matter Desk</a><a href="/ict-tools">ICT Court References</a><a href="/quick-references">Quick References</a><a href="/community">Community Digest</a>
      </div></div>
      <a href="/contact">Contact</a>
    </div>
    <div class="jc-public-actions"><a href="/login" class="jc-public-signin">Log in</a><a href="/signup" class="jc-public-signup">Sign up</a><button id="language-toggle" class="jc-public-language" type="button" aria-label="Switch to Urdu">اردو</button></div>`;

  function removeLegacyTopNavigation() {
    document.querySelectorAll("nav.jc-nav, header.jlsc-site-header, nav.mainnav:not(.toc), header.mainnav").forEach((el) => el.remove());
    document.querySelectorAll("header").forEach((header) => {
      if (header.querySelector("nav:not(.toc):not(.jlsc-office-breadcrumb)") && !header.id?.startsWith("app")) header.remove();
    });
  }

  function mount() {
    if (document.getElementById(NAV_ID)) return;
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
    nav.querySelectorAll(".jc-public-menu").forEach((menu) => {
      const trigger = menu.querySelector(":scope > button");
      trigger.addEventListener("click", (event) => {
        event.preventDefault();
        const open = menu.classList.toggle("is-open");
        trigger.setAttribute("aria-expanded", String(open));
        nav.querySelectorAll(".jc-public-menu.is-open").forEach((other) => {
          if (other !== menu) { other.classList.remove("is-open"); other.querySelector(":scope > button")?.setAttribute("aria-expanded", "false"); }
        });
      });
    });
    document.addEventListener("click", (event) => { if (!nav.contains(event.target)) nav.querySelectorAll(".jc-public-menu.is-open").forEach((menu) => menu.classList.remove("is-open")); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") { nav.querySelectorAll(".jc-public-menu.is-open").forEach((menu) => menu.classList.remove("is-open")); links.classList.remove("is-open"); mobile.setAttribute("aria-expanded", "false"); } });

    nav.querySelectorAll(".yr").forEach((year) => { year.textContent = new Date().getFullYear(); });

    const language = nav.querySelector("#language-toggle");
    language.addEventListener("click", () => {
      const urdu = document.body.classList.toggle("urdu");
      document.documentElement.lang = urdu ? "ur" : "en";
      document.documentElement.dir = urdu ? "rtl" : "ltr";
      language.textContent = urdu ? "English" : "اردو";
      language.setAttribute("aria-label", urdu ? "Switch to English" : "Switch to Urdu");
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true }); else mount();
})();
