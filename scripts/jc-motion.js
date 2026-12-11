/* JurisCraft motion controller — presentation only. Does not own routes, data or business actions. */
(() => {
  "use strict";

  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const revealSelector = [
    ".jc-section", ".pl-card", ".jc-cap-card", ".jlsc-hero", ".jlsc-section",
    ".jlsc-role-card", ".jlsc-feature-card", ".jlsc-document-card",
    ".stat-card", ".section-card", ".form-card", ".detail-card", ".ss-card",
    ".panel-head", ".jlsc-section-heading", ".jlsc-lead", ".hero h1", ".jc-hero-copy"
  ].join(",");
  const stateSelector = [
    "#content > .panel", "#content > .jc-ov", ".modal", ".modal-overlay",
    "[role=dialog]", ".drawer", ".dropdown-menu", ".dd-menu", ".toast"
  ].join(",");

  const markVisible = (el) => {
    if (!el || el.classList.contains("jc-motion-visible")) return;
    el.classList.add("jc-motion-visible");
  };

  const setupReveal = () => {
    const nodes = [...document.querySelectorAll(revealSelector)];
    nodes.forEach((el, index) => {
      el.classList.add("jc-motion-reveal");
      el.style.setProperty("--jc-reveal-delay", `${Math.min(index % 6, 5) * 55}ms`);
      markVisible(el);
    });
    if (reduceMotion || !("IntersectionObserver" in window)) {
      nodes.forEach(markVisible);
      return;
    }
    const observer = new IntersectionObserver((entries, io) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        markVisible(entry.target);
        io.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });
    nodes.forEach((el) => observer.observe(el));
  };

  const isVisible = (el) => {
    if (!el || el.hidden) return false;
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
  };

  const animateState = (el) => {
    if (!isVisible(el)) return;
    if (el.classList.contains("jc-motion-enter") || el.classList.contains("jc-motion-pop")) return;
    el.classList.remove("jc-motion-enter", "jc-motion-pop");
    void el.offsetWidth;
    el.classList.add(el.matches(".modal, .modal-overlay, [role=dialog], .drawer, .dropdown-menu, .dd-menu, .toast") ? "jc-motion-pop" : "jc-motion-enter");
    window.setTimeout(() => el.classList.remove("jc-motion-enter", "jc-motion-pop"), 700);
  };

  const setupStateObserver = () => {
    document.querySelectorAll(stateSelector).forEach(animateState);
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === "class" && (mutation.oldValue?.includes("jc-motion") || mutation.target.classList?.contains("jc-motion"))) return;
        const el = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
        if (!el) return;
        const candidate = el.matches?.(stateSelector) ? el : el.closest?.(stateSelector);
        if (candidate) animateState(candidate);
      });
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["style", "class", "hidden", "aria-hidden"] });
  };

  const setupPageExit = () => {
    if (reduceMotion) return;
    document.addEventListener("click", (event) => {
      const link = event.target.closest?.("a[href]");
      if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.target === "_blank" || link.hasAttribute("download") || link.href.startsWith("mailto:")) return;
      const target = new URL(link.href, location.href);
      if (target.origin !== location.origin || target.pathname === location.pathname && target.hash) return;
      document.body.classList.add("jc-page-exit");
    }, { capture: true });
  };

  const init = () => {
    document.documentElement.classList.add("jc-motion-enabled");
    setupReveal();
    setupStateObserver();
    // Do not fade the document before navigation: content must remain visible even
    // when a browser blocks or delays the next navigation request.
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
