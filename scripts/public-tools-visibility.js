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
  { field: "tools_public_desk", href: "/desk.html", gatesPage: "desk.html", requiresLogin: true },
  { field: "tools_public_ict", href: "/ict-tools.html", gatesPage: "ict-tools.html", requiresLogin: true },
  { field: "tools_public_community", href: "/community.html", gatesPage: "community.html", requiresLogin: true },
  { field: "tools_public_workflow", href: "/workflows.html", gatesPage: "workflows.html", requiresLogin: true },
  { field: "tools_public_quickrefs", href: "/quick-references.html", gatesPage: "quick-references.html", requiresLogin: true },
];

function hideNavLink(href) {
  document.querySelectorAll(`a[href="${href}"]`).forEach((a) => { a.style.display = "none"; });
}

function blockPage(toolLabel) {
  const main = document.querySelector("main");
  if (!main) return;
  main.innerHTML = `<div class="pl-hero"><p class="jc-eyebrow">Unavailable</p><h1>${toolLabel} is currently unavailable</h1><p>This tool has been turned off for public access. <a href="/#signup">Sign in to the workspace</a> if you have an account, or <a href="/contact">contact us</a> with any questions.</p></div>`;
}

function blockLoginPage(toolLabel) {
  const main = document.querySelector("main");
  if (!main) return;
  main.innerHTML = `<div class="pl-hero"><p class="jc-eyebrow">Workspace access</p><h1>Log in to use ${toolLabel}</h1><p>This Library tool is available inside the JurisCraft workspace. <a href="/login">Log in</a> or <a href="/signup">sign up</a> to continue.</p></div>`;
}

(async function applyToolsVisibility() {
  const thisFile = (location.pathname.split("/").pop() || "index.html");
  const currentTool = TOOLS.find((t) => t.gatesPage === thisFile || location.pathname === t.href.replace(/\.html$/, ""));
  if (currentTool?.requiresLogin) {
    try {
      const { data } = await window.jcSupabase.auth.getUser();
      if (!data?.user) {
        blockLoginPage(currentTool.href === "/quick-references.html" ? "Quick References" : currentTool.href.replace(/^\//, "").replace(/\.html$/, "").replaceAll("-", " "));
        return;
      }
    } catch (_) {
      blockLoginPage("this Library tool");
      return;
    }
  }
  let s = null;
  try {
    const { data } = await window.jcSupabase.from("site_settings").select(TOOLS.map((t) => t.field).join(",") + ",id").eq("id", 1).maybeSingle();
    s = data;
  } catch (_) { return; } // if the check fails, leave everything visible rather than wrongly blocking
  if (!s) return;

  TOOLS.forEach((t) => {
    const on = s[t.field] !== false;
    if (!on) hideNavLink(t.href);
    if (!on && t.gatesPage && (thisFile === t.gatesPage || location.pathname === t.href.replace(/\.html$/, ""))) {
      const label = document.title.split("|")[0].split("—")[0].trim() || "This tool";
      blockPage(label);
    }
  });
})();
