// Visible error banner
function jcShow(m){var body=document.body;if(!body)return;var d=document.getElementById("jc-err")||body.appendChild(Object.assign(document.createElement("div"),{id:"jc-err"}));
d.style.cssText="position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#7a1f1f;color:#fff;padding:10px 14px;font:13px/1.4 monospace;white-space:pre-wrap";d.textContent="JurisCraft error: "+m;}
window.addEventListener("error",function(e){jcShow(e.message||"script failed")});
window.addEventListener("unhandledrejection",function(e){
  var reason=e.reason, message=String(reason&&reason.message||reason||"");
  // Browser extension/tooling noise can reject after its message port closes.
  // Suppress only that exact known condition; application promise failures remain visible.
  if(/Attempting to use a disconnected port object/i.test(message)){ e.preventDefault(); return; }
  jcShow(message||"Unhandled promise rejection");
});

// ---- theme ----
function applyThemeIcon(){
  var isDark = document.documentElement.getAttribute("data-theme")==="dark" ||
    (!document.documentElement.getAttribute("data-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelectorAll("#theme-icon,#su-theme,#dash-theme-icon,#toolbar-theme-icon").forEach(function(el){
    el.className = "ic " + (isDark ? "ic-sun" : "ic-moon");
  });
}
function isJcDark(){
  var cur = document.documentElement.getAttribute("data-theme");
  return cur==="dark" || (!cur && window.matchMedia("(prefers-color-scheme: dark)").matches);
}
function toggleTheme(){
  var isDarkNow = isJcDark();
  var next = isDarkNow ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try{ localStorage.setItem("jc-theme", next); }catch(e){}
  applyThemeIcon();
  try{ applyPublicSiteSettings(); }catch(e){} // Step 2: re-pick light/dark logo variant for the new theme
}
(function(){ try{ var saved = localStorage.getItem("jc-theme"); if(saved) document.documentElement.setAttribute("data-theme", saved); }catch(e){} })();
applyThemeIcon();

// ---- user menu dropdown ----
function toggleUserMenu(){
  var menu=document.getElementById("user-dd-menu"), trigger=document.querySelector("#user-dd-wrap .avatar-btn");
  if(!menu) return; var open=menu.classList.toggle("show"); if(trigger) trigger.setAttribute("aria-expanded",String(open));
}

// ---- homepage "Publications" nav dropdown: Blog / Articles / Events / Notices & Announcements / Gallery ----
function togglePubNavMenu(e){ e.preventDefault(); var menu=document.getElementById("pub-nav-menu"); if(menu) menu.classList.toggle("show"); return false; }
function toggleJLSCNavMenu(e, suffix){ e.preventDefault(); const menu = document.getElementById("jlsc-nav-menu-" + (suffix || "home")); if (menu) menu.classList.toggle("show"); return false; }
function toggleTeamsNavMenu(e, suffix){ e.preventDefault(); const menu = document.getElementById("teams-nav-menu-" + (suffix || "home")); if (menu) menu.classList.toggle("show"); return false; }

// ---- "Courses" nav dropdown: LAT / LLB / GAT / Bar Vocational Course / LLM / PhD Law ----
// Appears in every public nav bar (home, about, services, contact, courses-public, track
// pages), each copy keyed by a suffix so opening one never affects the others on the page.
function toggleCoursesNavMenu(e, suffix){
  e.preventDefault();
  const menu = document.getElementById("courses-nav-menu-" + suffix);
  if (!menu) return false;
  const isOpen = menu.classList.contains("show");
  document.querySelectorAll('[id^="courses-nav-menu-"]').forEach(m => m.classList.remove("show"));
  if (!isOpen) menu.classList.add("show");
  return false;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest('[id^="courses-nav-wrap-"]')) {
    document.querySelectorAll('[id^="courses-nav-menu-"]').forEach(m => m.classList.remove("show"));
  }
});

// ---- "Services in Practice" nav dropdown: Case Management / Succession & Inheritance /
// Drafting & Applications / Legal Research, plus the five base Practice Areas (Civil,
// Criminal, Family, Taxation, Corporate & Commercial). Same per-view-suffix pattern as
// the Courses dropdown above, so each copy on the page opens independently.
function toggleServicesNavMenu(e, suffix){
  e.preventDefault();
  const menu = document.getElementById("services-nav-menu-" + suffix);
  if (!menu) return false;
  const isOpen = menu.classList.contains("show");
  document.querySelectorAll('[id^="services-nav-menu-"]').forEach(m => m.classList.remove("show"));
  if (!isOpen) menu.classList.add("show");
  return false;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest('[id^="services-nav-wrap-"]')) {
    document.querySelectorAll('[id^="services-nav-menu-"]').forEach(m => m.classList.remove("show"));
  }
});

// ---- "Library" nav dropdown: Succession Calculation / Matter Desk / ICT Court Reference /
// Community Digest / Research & Drafting Workflow / Quick References / Statutes / Judgments
// & Citations / Glossary. Same per-view-suffix pattern as Courses/Services above.
function toggleLibraryNavMenu(e, suffix){
  e.preventDefault();
  const menu = document.getElementById("library-nav-menu-" + suffix);
  if (!menu) return false;
  const isOpen = menu.classList.contains("show");
  document.querySelectorAll('[id^="library-nav-menu-"]').forEach(m => m.classList.remove("show"));
  if (!isOpen) menu.classList.add("show");
  return false;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest('[id^="library-nav-wrap-"]')) {
    document.querySelectorAll('[id^="library-nav-menu-"]').forEach(m => m.classList.remove("show"));
  }
});

// ---- "Contact" dropdown: Pricing / FAQs / Contact ----
function closeContactNavMenus(){
  document.querySelectorAll('[id^="contact-nav-menu-"]').forEach(menu => {
    menu.classList.remove("show");
    const suffix = menu.id.replace("contact-nav-menu-", "");
    const trigger = document.querySelector(`#contact-nav-wrap-${suffix} > a`);
    if (trigger) trigger.setAttribute("aria-expanded", "false");
  });
}
function toggleContactNavMenu(e, suffix){
  e.preventDefault();
  const menu = document.getElementById("contact-nav-menu-" + suffix);
  const trigger = document.querySelector(`#contact-nav-wrap-${suffix} > a`);
  if (!menu) return false;
  const isOpen = menu.classList.contains("show");
  closeContactNavMenus();
  if (!isOpen) {
    menu.classList.add("show");
    if (trigger) trigger.setAttribute("aria-expanded", "true");
  }
  return false;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest('[id^="contact-nav-wrap-"]') || e.target.closest('[id^="contact-nav-menu-"] .dd-item')) closeContactNavMenus();
});

// Mobile hamburger toggle for the public site nav (#site-navlinks). The links list
// is hidden below 900px via CSS (.jc-navlinks); this just reveals it as a dropdown
// panel. Also closes the Publications sub-menu when the panel itself is closed.
function toggleMobileNav(e){
  if (e) e.preventDefault();
  const nav = document.getElementById("site-navlinks");
  if (!nav) return false;
  const nowOpen = nav.classList.toggle("show");
  if (!nowOpen) { const sub = document.getElementById("pub-nav-menu"); if (sub) sub.classList.remove("show"); closeContactNavMenus(); }
  return false;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#pub-nav-wrap")) { const m = document.getElementById("pub-nav-menu"); if (m) m.classList.remove("show"); }
});
document.addEventListener("click", (e) => {
  if (e.target.closest("#pub-nav-menu .dd-item")) { const menu = document.getElementById("pub-nav-menu"); if (menu) menu.classList.remove("show"); }
});

// ======== Notifications (hearings, task due-dates, ingestion review) ========
let NOTIF = { items: [], unread: 0 };
function toggleNotifMenu(){
  const menu=document.getElementById("notif-dd-menu"), trigger=document.querySelector("#notif-dd-wrap > button");
  if(!menu) return; const open = menu.classList.toggle("show");
  if(trigger) trigger.setAttribute("aria-expanded",String(open));
  if (open) loadNotifications();
}
function notifIcon(type){ return type === "hearing" ? "⚖️" : type === "task" ? "✅" : type === "ingestion" ? "🧠" : "🔔"; }
function timeAgo(iso){
  const d = new Date(iso), s = Math.floor((Date.now() - d.getTime())/1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s/60)+"m ago";
  if (s < 86400) return Math.floor(s/3600)+"h ago";
  return Math.floor(s/86400)+"d ago";
}
async function generateDueNotifications(){
  try { await supabase.rpc("generate_due_notifications"); } catch(e) { console.warn("notif gen", e); }
}
async function loadNotifications(){
  const box = document.getElementById("notif-list");
  if (!box) return;
  const { data, error } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(30);
  if (error) { box.innerHTML = `<div class="state-msg jc-notif-state is-error" style="padding:14px">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="loadNotifications()">Try again</button></div>`; return; }
  NOTIF.items = data || [];
  NOTIF.unread = NOTIF.items.filter(n => !n.is_read).length;
  updateNotifBadge();
  box.innerHTML = NOTIF.items.length ? NOTIF.items.map(n => `
    <div class="list-row" data-notif-open="${n.id}" style="cursor:pointer;padding:8px 10px;${n.is_read ? "opacity:.6" : ""}">
      <div style="display:flex;gap:8px;align-items:flex-start">
        <span>${notifIcon(n.type)}</span>
        <div style="flex:1;min-width:0">
          <div style="font-size:12.5px;font-weight:600">${esc(n.title)}</div>
          ${n.body ? `<div style="font-size:11.5px;color:var(--muted)">${esc(n.body)}</div>` : ""}
          <div style="font-size:10.5px;color:var(--faint)">${timeAgo(n.created_at)}</div>
        </div>
        ${!n.is_read ? `<span style="width:7px;height:7px;border-radius:999px;background:var(--accent);margin-top:4px"></span>` : ""}
      </div>
    </div>`).join("") : `<div class="state-msg" style="padding:14px">You're all caught up.</div>`;
}
function updateNotifBadge(){
  const b = document.getElementById("notif-badge");
  if (!b) return;
  if (NOTIF.unread > 0) { b.style.display = ""; b.textContent = NOTIF.unread > 9 ? "9+" : String(NOTIF.unread); }
  else b.style.display = "none";
}
async function markAllNotifsRead(){
  if (window.JC_NOTIF_MARKING) return; window.JC_NOTIF_MARKING = true;
  try { const r = await supabase.from("notifications").update({ is_read: true }).eq("is_read", false).select("id"); if (r.error) throw r.error; loadNotifications(); }
  catch (e) { const box = document.getElementById("notif-list"); if (box) box.innerHTML = `<div class="state-msg jc-notif-state is-error" style="padding:14px">${esc(jcErrMsg(e))}</div>`; }
  finally { window.JC_NOTIF_MARKING = false; }
}
document.addEventListener("click", async (e) => {
  const row = e.target.closest("[data-notif-open]"); if (!row) return;
  const n = NOTIF.items.find(x => x.id === row.dataset.notifOpen); if (!n) return;
  if (!n.is_read) { await supabase.from("notifications").update({ is_read: true }).eq("id", n.id); }
  var notifMenu=document.getElementById("notif-dd-menu"); if(notifMenu) notifMenu.classList.remove("show");
  if (n.case_id) { setPanel("cases"); setTimeout(() => openCase(n.case_id), 150); }
  else if (n.type === "task") setPanel("tasks");
  else if (n.type === "ingestion") setPanel("ingest");
  loadNotifications();
});
document.addEventListener("click", function(e){
  if(!e.target.closest("#user-dd-wrap")){ var menu=document.getElementById("user-dd-menu"); if(menu) menu.classList.remove("show"); var t=document.querySelector("#user-dd-wrap .avatar-btn"); if(t) t.setAttribute("aria-expanded","false"); }
});
document.addEventListener("keydown", function(e){
  var t=e.target.closest && e.target.closest("#user-dd-wrap .avatar-btn");
  if(t && (e.key==="Enter" || e.key===" ")){ e.preventDefault(); toggleUserMenu(); }
});

// ---- mobile nav ----
let JC_APP_NAV_TOGGLE = null;
function openAppNav(){
  var nav = document.getElementById("app-nav"), overlay = document.getElementById("app-overlay");
  if(!nav || !overlay) return;
  JC_APP_NAV_TOGGLE = document.activeElement;
  nav.classList.add("open"); overlay.classList.add("show");
  nav.setAttribute("aria-hidden", "false");
  if (JC_APP_NAV_TOGGLE) JC_APP_NAV_TOGGLE.setAttribute("aria-expanded", "true");
  var first = nav.querySelector("a:not([data-locked]),button"); if (first) setTimeout(function(){ first.focus(); }, 0);
}
function closeAppNav(){
  var nav = document.getElementById("app-nav"), overlay = document.getElementById("app-overlay");
  if(!nav || !overlay) return;
  nav.classList.remove("open"); overlay.classList.remove("show"); nav.setAttribute("aria-hidden", "true");
  if (JC_APP_NAV_TOGGLE) { JC_APP_NAV_TOGGLE.setAttribute("aria-expanded", "false"); JC_APP_NAV_TOGGLE.focus(); }
}
document.addEventListener("keydown", function(e){ if(e.key === "Escape" && document.getElementById("app-nav")?.classList.contains("open")) closeAppNav(); });

// Phase 1 Services & Practice Areas admin surface. Keep the fixed app-bundle.js
// unchanged; this source-side loader mounts the additive Site Settings tab.
(() => {
  const load = () => import("/scripts/services-admin-panel.js").catch((err) => console.warn("Services admin panel unavailable", err));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true }); else load();
})();

// Phase B2 Course Catalog admin surface (Site Settings tab 13). Same additive
// loader pattern as the Services panel above; app-bundle.js stays untouched.
(() => {
  const load = () => import("/scripts/courses-admin-panel.js").catch((err) => console.warn("Course catalog admin panel unavailable", err));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true }); else load();
})();

// ---- toast ----
function toast(msg, isErr){
  var c = document.getElementById("toast-container");
  if(!c) return;
  var t = document.createElement("div");
  t.className = "toast" + (isErr ? " err" : "");
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(function(){ t.remove(); }, 3600);
}

// ---- confirm modal (replaces window.confirm) ----
function confirmModal(title, body){
  return new Promise(function(resolve){
    var m = document.getElementById("confirm-modal"), titleEl=document.getElementById("confirm-title"), bodyEl=document.getElementById("confirm-body"), ok=document.getElementById("confirm-ok"), cancel=document.getElementById("confirm-cancel");
    if(!m || !titleEl || !bodyEl || !ok || !cancel){ resolve(false); return; }
    titleEl.textContent = title;
    bodyEl.textContent = body;
    m.classList.add("show");
    function cleanup(result){ m.classList.remove("show"); ok.removeEventListener("click", onOk); cancel.removeEventListener("click", onCancel); resolve(result); }
    function onOk(){ cleanup(true); } function onCancel(){ cleanup(false); }
    ok.addEventListener("click", onOk); cancel.addEventListener("click", onCancel);
  });
}
