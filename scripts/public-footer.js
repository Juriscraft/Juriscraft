/* Shared JurisCraft Pakistan public footer (Fix #5).
 * Mirrors the public-nav.js pattern: build one unified multi-band footer,
 * then replace every legacy <footer> already on the page with it. index.html
 * is a single-page app with one hidden-view <div id="v-..."> per route, each
 * ending in its own <footer> — all of those get replaced identically, so
 * every view shares the same footer. Static per-route .html files have one
 * <footer> each. Deliberately untouched: #v-auth (its own component), the
 * .my-teams-footer inside my-teams.html/.js, and the .jlsc-footer used by
 * JLSC council sub-pages — none of those are matched by the plain "footer"
 * selector guards below.
 */
(() => {
  const FOOTER_CLASS = "jc-public-footer";

  const footerMarkup = `
    <div class="jc-pf-top">
      <div class="container">
        <div class="jc-pf-brand">
          <span class="jc-pf-mark"><img src="/assets/juriscraft-logo-transparent.png" alt="" aria-hidden="true"><span>JurisCraft Pakistan</span></span>
          <p>Published navigation, council notices, and verification links kept together for clear public reference.</p>
        </div>
        <div class="jc-pf-columns">
          <div class="jc-pf-col">
            <h4>Councils &amp; Teams</h4>
            <ul>
              <li><a href="/law-students-councils">Law Students Council (JLSC)</a></li>
              <li><a href="/central-cabinet">Central Cabinet</a></li>
              <li><a href="/jlsc-registration">JLSC Registration</a></li>
              <li><a href="/my-teams">Teams</a></li>
            </ul>
          </div>
          <div class="jc-pf-col">
            <h4>Learn</h4>
            <ul>
              <li><a href="/courses">Courses</a></li>
              <li><a href="/syllabus-overview">Syllabus</a></li>
              <li><a href="/legal-tools-hub">Legal Tools Hub</a></li>
              <li><a href="/notices">Notices &amp; Announcements</a></li>
            </ul>
          </div>
          <div class="jc-pf-col">
            <h4>Connect</h4>
            <ul>
              <li><a href="/contact">Contact Us</a></li>
              <li><a href="/pricing">Pricing</a></li>
              <li><a href="/faqs">FAQs</a></li>
              <li><a href="/privacy">Privacy Policy</a></li>
            </ul>
          </div>
        </div>
      </div>
    </div>
    <div class="jc-pf-mid">
      <div class="container">
        <div class="jc-pf-contact">
          <span id="jc-foot-contact" style="display:none"></span>
          <span>Secure, role-based access for every workspace</span>
        </div>
        <ul class="jc-pf-social">
          <li class="icon-content" id="jc-foot-social-linkedin"><a href="https://www.linkedin.com/in/juriscraft-pakistan-81b035456/" aria-label="LinkedIn" data-social="linkedin" target="_blank" rel="noopener noreferrer"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" d="M0 1.146C0 .513.526 0 1.175 0h13.65C15.474 0 16 .513 16 1.146v13.708c0 .633-.526 1.146-1.175 1.146H1.175C.526 16 0 15.487 0 14.854zm4.943 12.248V6.169H2.542v7.225zm-1.2-8.212c.837 0 1.358-.554 1.358-1.248-.015-.709-.52-1.248-1.342-1.248S2.4 3.226 2.4 3.934c0 .694.521 1.248 1.327 1.248zm4.908 8.212V9.359c0-.216.016-.432.08-.586.173-.431.568-.878 1.232-.878.869 0 1.216.662 1.216 1.634v3.865h2.401V9.25c0-2.22-1.184-3.252-2.764-3.252-1.274 0-1.845.7-2.165 1.193v.025h-.016l.016-.025V6.169h-2.4c.03.678 0 7.225 0 7.225z"/></svg></a></li>
          <li class="icon-content" id="jc-foot-social-whatsapp"><a href="https://wa.me/923106603523" aria-label="WhatsApp" data-social="whatsapp" target="_blank" rel="noopener noreferrer"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" d="M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93a7.9 7.9 0 0 0-2.327-5.607"/></svg></a></li>
          <li class="icon-content" id="jc-foot-social-facebook"><a href="https://www.facebook.com/share/1HFoED9qxm/" aria-label="Facebook" data-social="facebook" target="_blank" rel="noopener noreferrer"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" d="M16 8.049c0-4.446-3.582-8.05-8-8.05C3.58 0-.002 3.603-.002 8.05c0 4.017 2.926 7.347 6.75 7.951v-5.625h-2.03V8.05H6.75V6.275c0-2.017 1.195-3.131 3.022-3.131.876 0 1.791.157 1.791.157v1.98h-1.009c-.993 0-1.303.621-1.303 1.258v1.51h2.218l-.354 2.326H9.25V16c3.824-.604 6.75-3.934 6.75-7.951"/></svg></a></li>
          <li class="icon-content" id="jc-foot-social-youtube"><a href="https://youtube.com/@juriscraftpakistan" aria-label="YouTube" data-social="youtube" target="_blank" rel="noopener noreferrer"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" d="M8.051 1.999h.089c.822.003 4.987.033 6.11.335a2.01 2.01 0 0 1 1.415 1.42c.101.38.172.883.22 1.402l.01.104.022.26.008.104c.065.914.073 1.77.074 1.957v.075c-.001.194-.01 1.108-.082 2.06l-.008.105-.009.104c-.05.572-.124 1.14-.235 1.558a2.01 2.01 0 0 1-1.415 1.42c-1.16.312-5.569.334-6.18.335h-.142c-.309 0-1.587-.006-2.927-.052l-.17-.006-.087-.004-.171-.007-.171-.007c-1.11-.049-2.167-.128-2.654-.26a2.01 2.01 0 0 1-1.415-1.419c-.111-.417-.185-.986-.235-1.558L.09 9.82l-.008-.104A31 31 0 0 1 0 7.68v-.123c.002-.215.01-.958.064-1.778l.007-.103.003-.052.008-.104.022-.26.01-.104c.048-.519.119-1.023.22-1.402a2.01 2.01 0 0 1 1.415-1.42c.487-.13 1.544-.21 2.654-.26l.17-.007.172-.006.086-.003.171-.007A100 100 0 0 1 7.858 2zM6.4 5.209v4.818l4.157-2.408z"/></svg></a></li>
        </ul>
        <form class="jc-pf-signup" id="jc-pf-signup-form" novalidate>
          <label for="jc-pf-signup-email">Email address</label>
          <input type="email" id="jc-pf-signup-email" name="email" placeholder="Sign up for updates" autocomplete="email" required>
          <button type="submit">Subscribe</button>
          <span class="jc-pf-signup-msg" id="jc-pf-signup-msg" role="status" aria-live="polite"></span>
        </form>
      </div>
    </div>
    <div class="jc-pf-bottom">
      <div class="container">
        <span>© <span class="yr"></span> JurisCraft Pakistan. All Rights Reserved.</span>
        <nav aria-label="Footer links"><a href="/contact">Contact</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/law-students-councils">Councils</a></nav>
      </div>
    </div>`;

  function buildFooter() {
    const footer = document.createElement("footer");
    footer.className = FOOTER_CLASS;
    footer.innerHTML = footerMarkup;
    return footer;
  }

  function wireSignupForm(footer) {
    const form = footer.querySelector("#jc-pf-signup-form");
    const msg = footer.querySelector("#jc-pf-signup-msg");
    if (!form || !msg) return;
    // No subscriber-list backend exists in this codebase yet (no table, no
    // endpoint) and adding one would mean a schema/migration change, which is
    // out of scope here. This only confirms the input client-side so the
    // control isn't a dead end; wiring it to a real list is a separate task.
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const email = form.querySelector("#jc-pf-signup-email")?.value.trim();
      msg.textContent = email ? "Thanks — we’ll be in touch." : "Please enter a valid email.";
      if (email) form.reset();
    });
  }

  function mount() {
    // Exclude .my-teams-footer (my-teams.html's own minimal utility footer —
    // /my-teams isolation) and .jlsc-footer (JLSC council sub-pages' compact
    // single-row footer) — neither is a marketing-page footer this fix covers.
    const legacyFooters = document.querySelectorAll(`footer:not(.${FOOTER_CLASS}):not(.my-teams-footer):not(.jlsc-footer)`);
    legacyFooters.forEach((old) => {
      const replacement = buildFooter();
      old.replaceWith(replacement);
      wireSignupForm(replacement);
    });
    document.querySelectorAll(`.${FOOTER_CLASS} .yr`).forEach((year) => { year.textContent = new Date().getFullYear(); });
    // Site Settings populates #jc-foot-contact / #jc-foot-social-* the same
    // way it already does on the pages that had them before (jcSetFooterSocial
    // in app-main.js just no-ops if it doesn't find an id, so this is additive,
    // not a new contract) — nothing else to wire here.
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true }); else mount();
})();
