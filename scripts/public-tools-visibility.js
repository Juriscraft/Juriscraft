// Applies the admin's "Library & Tools Visibility" setting (Site Settings tab 10) on every
// static public page. Two things happen once site_settings loads:
//  1. The matching <a href="..."> for a turned-off tool is hidden in this page's own
//     "Library ▾" dropdown (same effect as applyPublicSiteSettings() gives the SPA nav
//     in index.html, which this file does not touch).
//  2. If THIS page is itself one of the gated tool pages and its flag is off, the page's
//     <main> is replaced with a short notice — so a direct/bookmarked link is blocked too,
//     not just the nav entry.
// Safe to include on any page: with no matching links and not a gated page, it's a no-op.
import "/scripts/jc-supabase.js";

const TOOLS = [
  { field: "tools_public_succession", href: "/succession", gatesPage: "succession.html" },
  { field: "tools_public_desk", href: "/desk.html", gatesPage: "desk.html" },
  { field: "tools_public_ict", href: "/ict-tools.html", gatesPage: "ict-tools.html" },
  { field: "tools_public_community", href: "/community.html", gatesPage: "community.html" },
  { field: "tools_public_workflow", href: "/workflows.html", gatesPage: "workflows.html" },
  { field: "tools_public_quickrefs", href: "/quick-references.html", gatesPage: "quick-references.html" },
];

function hideNavLink(href) {
  document.querySelectorAll(`a[href="${href}"]`).forEach((a) => { a.style.display = "none"; });
}

function blockPage(toolLabel) {
  const main = document.querySelector("main");
  if (!main) return;
  main.innerHTML = `<div class="pl-hero"><p class="jc-eyebrow">Unavailable</p><h1>${toolLabel} is currently unavailable</h1><p>This tool has been turned off for public access. <a href="/#signup">Sign in to the workspace</a> if you have an account, or <a href="/contact">contact us</a> with any questions.</p></div>`;
}

(async function applyToolsVisibility() {
  let s = null;
  try {
    const { data } = await window.jcSupabase.from("site_settings").select(TOOLS.map((t) => t.field).join(",") + ",id").eq("id", 1).maybeSingle();
    s = data;
  } catch (_) { return; } // if the check fails, leave everything visible rather than wrongly blocking
  if (!s) return;

  const thisFile = (location.pathname.split("/").pop() || "index.html");
  TOOLS.forEach((t) => {
    const on = s[t.field] !== false;
    if (!on) hideNavLink(t.href);
    if (!on && t.gatesPage && thisFile === t.gatesPage) {
      const label = document.title.split("|")[0].split("—")[0].trim() || "This tool";
      blockPage(label);
    }
  });
})();
