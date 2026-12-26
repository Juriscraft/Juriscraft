import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  createJurisCraftClient,
  getAnonymousLibraryId,
} from "./core/supabase-client.js";
import { getAuthCaptchaToken, mountAuthCaptcha, resetAuthCaptcha } from "./core/auth-turnstile.js";
// Moot Court Memorial lives in its own module now — imported here because the
// central router (route()) and the central click-dispatcher below still call
// these 7 functions by name. moot-court.js imports $/esc/supabase/etc. back
// from this file, which is a safe circular import: neither side touches the
// other's bindings until an event actually fires, well after both modules
// have finished loading.
import { initMoot, mootGenerate, mootCopy, mootSaveSession, mootToggleSessionsList, mootOpenSession, mootDeleteSession } from "./moot-court.js";
import { initAppTemplatesAdmin, initWordTemplatesAdmin, aptEditTemplate, aptToggleActive } from "./apptemplates-admin.js";
import { initLibrary, initLibraryReaderModal, libReaderItem } from "./legal-library.js";
import { SUCC_RELATIONS, SUCC_RELATION_LABEL, fmtPKR, calcMuslimIntestate, computeSuccessionEstate } from "./features/succession-calculator.js";
import { initJlscCabinetElectionAdmin } from "./jlsc-cabinet-admin.js";
import { initJlscRegistrationAdmin } from "./jlsc-registration-admin.js";
// Pakistan Case Law Integration moved to /scripts/pcl-case-law.js (loaded as its
// own <script type="module"> in index.html, same pattern as nav-groups.js etc).
export { SUPABASE_URL, SUPABASE_ANON_KEY };
// Keep user-facing links on the verified custom domain, not a protected Vercel alias.
export const JC_PUBLIC_ORIGIN = "https://juriscraftpakistan.com";
// A stable per-browser id for anonymous visitors to the Legal Library (highlights/comments without
// an account). Sent as a request header so the database's RLS policies can verify ownership server-side
// — a client-supplied anon_id *column* alone can't be trusted, since any anonymous request could claim
// any id; the header is checked against the row by Postgres, not by the client.
window.JC_ANON_ID = getAnonymousLibraryId();
export const supabase = createJurisCraftClient(window.JC_ANON_ID);
// Lets the standalone Homepage Manager (scripts/homepage-manager.js) reuse the signed-in admin session.
window.jcSupabaseClient = supabase;
// Keep auth-specific Supabase calls under the requested `sb` client name; the rest
// of the app continues to use its existing shared `supabase` binding.
const sb = supabase;

// ---- /api/* compatibility shim ----
// This app used to be served by Vercel with a Node api/ folder (api/generate-draft.js,
// api/correct-grammar.js, etc). That Vercel deployment was never actually purchased/live, so
// every fetch("/api/...") below was silently failing. These same features are now implemented
// as two Supabase Edge Functions in this same project: "legal-tools" (public, no login needed —
// grammar correction, label translation, OCR, docx export) and "ai-services" (requires a signed-in
// verified lawyer/admin session — fact extraction, citation research, draft generation, citation
// verification, and legal-content bulk import). Rather than rewrite every call site below, this
// shim transparently redirects any fetch("/api/<name>", {body}) to the matching Edge Function
// with { action: "<name>", ...body }, preserving the exact request/response shape the rest of
// this file already expects (JSON or binary blob, same status codes, same error fields).
(function () {
  const AI_SERVICES_ACTIONS = new Set(["extract-facts", "research-citations", "generate-draft", "verify-citation", "import-legal-content", "ingest-notes"]);
  const LEGAL_TOOLS_URL = SUPABASE_URL + "/functions/v1/legal-tools";
  const AI_SERVICES_URL = SUPABASE_URL + "/functions/v1/ai-services";
  const __origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (!url.startsWith("/api/")) return __origFetch(input, init);
    const action = url.slice(5);
    let bodyObj = {};
    try { bodyObj = init && init.body ? JSON.parse(init.body) : {}; } catch (_) { bodyObj = {}; }
    let target = LEGAL_TOOLS_URL;
    let token = SUPABASE_ANON_KEY;
    if (AI_SERVICES_ACTIONS.has(action)) {
      target = AI_SERVICES_URL;
      try {
        const { data } = await supabase.auth.getSession();
        if (data && data.session && data.session.access_token) token = data.session.access_token;
      } catch (_) { /* fall back to anon key — ai-services will correctly reject with 401 */ }
    }
    return __origFetch(target, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token },
      body: JSON.stringify({ action: action, ...bodyObj }),
    });
  };
})();
// Expose on window: the notification bell (loadNotifications/markAllNotifsRead) and the
// Junaid AI Assistant (jkStudioSaveAs) are defined in the earlier *classic* <script> blocks,
// which run in global scope and cannot see a `const` declared inside this ES module — without
// this, calling either throws "supabase is not defined" the moment it runs.
window.supabase = supabase;
export const $ = (s) => document.querySelector(s);

// ---------------------------------------------------------------------------
// Notes Management System — Tiptap rich-text editor, loaded via pinned ESM CDN
// imports (no build step / no React). Used for Admin's manual course/unit notes
// and to render the same content read-only in the Student notes viewer.
// ---------------------------------------------------------------------------
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import TextStyle from "@tiptap/extension-text-style";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Extension } from "@tiptap/core";

// Small custom mark-attribute extension for font size (Tiptap's starter kit has
// no font-size control out of the box) — adds a `fontSize` attribute to textStyle
// and a setFontSize/unsetFontSize command pair.
const FontSize = Extension.create({
  name: "fontSize",
  addOptions() { return { types: ["textStyle"] }; },
  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        fontSize: {
          default: null,
          parseHTML: el => el.style.fontSize || null,
          renderHTML: attrs => attrs.fontSize ? { style: `font-size:${attrs.fontSize}` } : {},
        },
      },
    }];
  },
  addCommands() {
    return {
      setFontSize: (size) => ({ chain }) => chain().setMark("textStyle", { fontSize: size }).run(),
      unsetFontSize: () => ({ chain }) => chain().setMark("textStyle", { fontSize: null }).run(),
    };
  },
});

// ---------------------------------------------------------------------------
// Universal voice-dictation mic button for facts/field textareas.
// Any textarea[data-mic="1"] anywhere in the app (Drafting Studio, Applications,
// Moot) gets a small mic button AND a grammar-fix button wrapped in automatically —
// no per-field wiring needed. The mic reuses the same browser SpeechRecognition
// pattern already used by the Jaarvis Studio quick-draft box (jkStudioToggleMic) and
// the voice-split tool, generalized so it works on any textarea. The grammar-fix
// button reuses the existing /api/correct-grammar endpoint (same one behind the
// Jaarvis "Grammar Correction" tab) so every facts/grounds/prayer/argument field in
// the app gets one-click grammar correction without opening that separate modal.
let __micActiveRec = null, __micActiveTa = null;
export function attachMicButtons(scope) {
  const root = scope || document;
  const list = root.matches && root.matches("textarea[data-mic]") ? [root] : root.querySelectorAll("textarea[data-mic]");
  list.forEach(ta => {
    if (ta.dataset.micWired) return; // already wrapped
    ta.dataset.micWired = "1";
    if (ta.parentElement && ta.parentElement?.classList?.contains("mic-wrap")) return;
    const wrap = document.createElement("div");
    wrap.className = "mic-wrap";
    wrap.style.position = "relative";
    ta.parentNode.insertBefore(wrap, ta);
    wrap.appendChild(ta);
    ta.style.paddingRight = "60px";
    const micBtn = document.createElement("button");
    micBtn.type = "button"; micBtn.className = "btn-icon mic-btn"; micBtn.title = "Dictate with your microphone — مائیک سے بولیں";
    micBtn.style.cssText = "position:absolute;top:6px;right:30px;border:1px solid var(--border);background:var(--surface);z-index:2";
    micBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 19v3"/></svg>';
    const grammarBtn = document.createElement("button");
    grammarBtn.type = "button"; grammarBtn.className = "btn-icon grammar-btn"; grammarBtn.title = "Fix grammar/spelling with AI — گرامر درست کریں";
    grammarBtn.style.cssText = "position:absolute;top:6px;right:6px;border:1px solid var(--border);background:var(--surface);z-index:2;font-size:13px;line-height:1";
    grammarBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    const status = document.createElement("span");
    status.className = "field-msg mic-status"; status.style.cssText = "display:block;margin-top:2px";
    wrap.appendChild(micBtn); wrap.appendChild(grammarBtn);
    wrap.parentNode.insertBefore(status, wrap.nextSibling);
    micBtn.addEventListener("click", () => toggleMicFor(ta, micBtn, status));
    grammarBtn.addEventListener("click", () => fixGrammarFor(ta, grammarBtn, status));
  });
}
function toggleMicFor(ta, btn, status) {
  if (__micActiveRec && __micActiveTa === ta) { __micActiveRec.stop(); return; }
  if (__micActiveRec) { __micActiveRec.stop(); } // only one mic active at a time
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { status.style.color = "var(--danger)"; status.textContent = "This browser has no speech recognition. Use Chrome or Edge, or type instead."; return; }
  const rec = new SR();
  rec.lang = "ur-PK"; rec.interimResults = true; rec.continuous = true;
  const baseText = ta.value;
  rec.onstart = () => { btn.style.background = "var(--danger)"; btn.style.color = "#fff"; btn.style.borderColor = "var(--danger)"; status.style.color = "var(--danger)"; status.textContent = "● Listening… click the mic again to stop."; };
  rec.onresult = (e) => {
    let finalText = "", interim = "";
    for (let i = 0; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    ta.value = (baseText ? baseText + " " : "") + finalText + interim;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  };
  rec.onerror = () => { status.style.color = "var(--danger)"; status.textContent = "Microphone error — please try again or type instead."; };
  rec.onend = () => {
    __micActiveRec = null; __micActiveTa = null;
    btn.style.background = "var(--surface)"; btn.style.color = ""; btn.style.borderColor = "var(--border)";
    status.style.color = "var(--muted)"; status.textContent = "Stopped.";
  };
  try { rec.start(); __micActiveRec = rec; __micActiveTa = ta; } catch (_) { status.style.color = "var(--danger)"; status.textContent = "Could not start the microphone."; }
}
async function fixGrammarFor(ta, btn, status) {
  const text = ta.value.trim();
  if (!text) { status.style.color = "var(--danger)"; status.textContent = "پہلے کچھ لکھیں — Nothing to correct yet."; return; }
  const prevHTML = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = "…"; status.style.color = "var(--muted)"; status.textContent = "گرامر درست کی جا رہی ہے… (checking grammar)";
  try {
    const r = await fetch("/api/correct-grammar", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      status.style.color = "var(--danger)";
      status.textContent = ((data.error || "") + (Array.isArray(data.attempts) && data.attempts.length ? " — " + data.attempts.join(" | ") : "")) || ("Request failed (" + r.status + ").");
      return;
    }
    ta.value = data.correctedText || text;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    status.style.color = "var(--ok)"; status.textContent = "گرامر درست کر دی گئی — Grammar corrected. Please re-check before filing.";
  } catch (err) {
    status.style.color = "var(--danger)"; status.textContent = "سرور تک رسائی ممکن نہیں — Could not reach the server. (" + (err && err.message || err) + ")"; console.error(err);
  } finally {
    btn.disabled = false; btn.innerHTML = prevHTML;
  }
}
window.attachMicButtons = attachMicButtons;

document.querySelectorAll(".yr").forEach(e => e.textContent = new Date().getFullYear());
const VIEWS = { home: "#v-home", login: "#v-auth", signup: "#v-auth", dashboard: "#v-app", "complete-profile": "#v-auth", privacy: "#v-privacy", terms: "#v-terms", verify: "#v-verify", about: "#v-about", services: "#v-services", contact: "#v-contact", "courses-public": "#v-courses-public", track: "#v-track" };

// ---- Course tracks — single source of truth, verified directly against Supabase's
// public.courses.track column, which is a Postgres enum (track_type) with exactly these
// six values: llb_course, judiciary_prep, lat, gat, llm, phd_law. Any track value read
// from Supabase that somehow isn't listed here still displays (title-cased fallback)
// instead of being mislabeled or silently dropped, so a future enum addition never
// breaks the UI — but the dropdown below only offers these six, since the database
// will reject anything else.
//
// Note: "judiciary_prep" is used here as the Bar Vocational Course track (the Bar/judicial
// vocational training track in this deployment) — the DB enum value is fixed, the label
// and nav key are what changed to match the new Courses menu.
const TRACK_LABELS = {
  llb_course: "LL.B Course",
  judiciary_prep: "Bar Vocational Course",
  lat: "LAT",
  gat: "GAT",
  llm: "LL.M",
  phd_law: "PhD Law",
};
const TRACK_LABELS_UR = {
  llb_course: "ایل ایل بی کورس",
  judiciary_prep: "بار وکیشنل کورس",
  lat: "لیٹ",
  gat: "گیٹ",
  llm: "ایل ایل ایم",
  phd_law: "پی ایچ ڈی لا",
};
const TRACK_ORDER = ["lat", "llb_course", "gat", "judiciary_prep", "llm", "phd_law"];

// ---- Teaching & Training nav (replaces the old Courses ▾ track dropdown) — one shared
// catalog (public.courses) split by its "format" column instead of a separate table per
// kind, so enrollment (student_enrollments), modules/units/lectures and course notes
// (note_targets.course_id) all keep working unchanged for every format below. Reachable
// via #courses-public/<format>; bare #courses-public still means format="course" so
// existing links/bookmarks keep working exactly as before.
const FORMAT_KEYS = ["course", "training", "webinar", "workshop", "seminar"];
const FORMAT_LABELS = {
  course: "Courses",
  training: "Trainings",
  webinar: "Webinars",
  workshop: "Workshops",
  seminar: "Sessions & Seminars",
};

// ---- Course track detail pages (overview + live published courses + "Enroll Now" CTA),
// reachable via the Courses nav dropdown as #track/<key>. TRACK_KEYS keys map 1:1 to the
// DB enum values above (via DB_TRACK_BY_KEY) so the same identifiers drive the dropdown,
// the .trk-tab-btn buttons inside v-track, AND the Supabase query for that track's
// published courses — one source of truth instead of three.
const TRACK_KEYS = ["lat", "llb", "gat", "bar-vocational", "llm", "phd-law"];
const DB_TRACK_BY_KEY = {
  "lat": "lat",
  "llb": "llb_course",
  "gat": "gat",
  "bar-vocational": "judiciary_prep",
  "llm": "llm",
  "phd-law": "phd_law",
};
const TRACK_PAGE_TITLES = {
  "lat": "LAT — Law Admission Test Syllabus",
  "llb": "LLB — 5-Year Law Degree Syllabus",
  "gat": "GAT — Graduate Assessment Test Syllabus",
  "bar-vocational": "Bar Vocational Course",
  "llm": "LLM — Master of Laws Program",
  "phd-law": "PhD Law Program",
};
function trkShow(key) {
  if (!TRACK_KEYS.includes(key)) key = TRACK_KEYS[0];
  document.querySelectorAll(".trk-panel").forEach(p => p.style.display = (p.id === "trk-panel-" + key) ? "block" : "none");
  document.querySelectorAll(".trk-tab-btn").forEach(b => b?.classList?.toggle("active", b.dataset.trkTab === key));
  // Per-track browser tab title — the standalone, crawlable /courses/<key> pages carry
  // the real SEO metadata (title/description/canonical/JSON-LD); this just keeps the tab
  // title and any share/bookmark made from inside the SPA meaningful instead of showing
  // the generic site title for every track.
  if (TRACK_PAGE_TITLES[key]) document.title = TRACK_PAGE_TITLES[key] + " | JurisCraft AI";
  loadTrackCourses(key);
  return false;
}
window.trkShow = trkShow;

// Loads this track's published courses from Supabase (courses.status='published' is
// publicly SELECT-able via RLS, same as renderPublicCourses) and renders them into the
// track page's own "Available Courses / دستیاب کورسز" section, right above the Enroll CTA.
// Cached per key for the life of the page load so re-clicking a tab doesn't re-query.
const _trkCoursesCache = {};
async function loadTrackCourses(key) {
  const box = document.getElementById("trk-live-courses-" + key);
  if (!box) return;
  const dbTrack = DB_TRACK_BY_KEY[key];
  if (_trkCoursesCache[key]) { renderTrackCourses(box, _trkCoursesCache[key], key); return; }
  box.innerHTML = `<div class="state-msg">Loading… — لوڈ ہو رہا ہے…</div>`;
  const { data, error } = await supabase.from("courses")
    .select("id,title,title_ur,description,semester_number,created_at")
    .eq("status", "published").eq("track", dbTrack)
    .order("semester_number", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error.message)}</div>`; return; }
  _trkCoursesCache[key] = data || [];
  renderTrackCourses(box, _trkCoursesCache[key], key);
}
// Renders this track's published courses grouped by semester instead of one long flat
// list: Track (the page itself) → Semester (collapsible header) → Subjects (the courses
// in that semester). A course with no semester_number set falls into a single
// "General / عمومی" bucket shown first, so nothing silently disappears.
function renderTrackCourses(box, items, key) {
  if (!items.length) {
    box.innerHTML = `<div class="empty-box">No published courses on this track yet — check back soon.<br><span dir="rtl" lang="ur">اس ٹریک میں ابھی کوئی شائع شدہ کورس موجود نہیں — جلد چیک کریں۔</span></div>`;
    return;
  }
  const bySem = {};
  items.forEach(c => { const k = c.semester_number || 0; (bySem[k] = bySem[k] || []).push(c); });
  const semKeys = Object.keys(bySem).map(Number).sort((a, b) => a - b);
  box.innerHTML = semKeys.map(sem => {
    const subjects = bySem[sem];
    const semId = `trk-sem-${key}-${sem}`;
    const label = sem === 0
      ? `General <span dir="rtl" lang="ur" style="font-weight:400">— عمومی</span>`
      : `Semester ${sem} <span dir="rtl" lang="ur" style="font-weight:400">— سمسٹر ${sem}</span>`;
    return `<div class="card" style="padding:0;margin-bottom:10px;overflow:hidden">
      <div style="padding:12px 16px;font-weight:600;font-size:14.5px;cursor:pointer;display:flex;justify-content:space-between;align-items:center" onclick="trkToggleSemester('${semId}')">
        <span>${label}</span>
        <span class="panel-sub">${subjects.length} subject${subjects.length === 1 ? "" : "s"} ›</span>
      </div>
      <div id="${semId}" style="display:none;padding:0 16px 12px">
        ${subjects.map(c => `
          <div class="card" style="padding:12px;margin-top:8px">
            <div style="font-weight:600;font-size:14px">${esc(c.title)}</div>
            ${c.title_ur ? `<div dir="rtl" lang="ur" style="font-weight:600;font-size:14px;margin-top:2px">${esc(c.title_ur)}</div>` : ""}
            ${c.description ? `<div style="color:var(--muted);font-size:13px;margin-top:6px">${esc(c.description)}</div>` : ""}
          </div>`).join("")}
      </div>
    </div>`;
  }).join("");
}
function trkToggleSemester(semId) {
  const el = document.getElementById(semId); if (!el) return;
  el.style.display = el.style.display === "none" ? "" : "none";
}
window.trkToggleSemester = trkToggleSemester;
function trackLabel(t) {
  if (!t) return "—";
  return TRACK_LABELS[t] || t.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}
// Groups a list of courses (each with a .track) into track-ordered buckets so every
// view (public list, admin list) can render courses organized by track instead of one
// flat, unlabeled list.
function groupCoursesByTrack(list) {
  const groups = {};
  (list || []).forEach((c) => { const k = c.track || "other"; (groups[k] = groups[k] || []).push(c); });
  const knownFirst = TRACK_ORDER.filter((k) => groups[k]);
  const rest = Object.keys(groups).filter((k) => !TRACK_ORDER.includes(k)).sort();
  return [...knownFirst, ...rest].map((k) => ({ track: k, label: trackLabel(k), items: groups[k] }));
}
export let session = null;
let jcGalleryActive = 0;
let jcGalleryImages = []; // cached rows from public.homepage_gallery: metadata + public image URL
let jcGalleryIsAdmin = false;
const JC_GALLERY_BUCKET = "homepage-gallery";
// Gallery is backend-driven (Supabase table `homepage_gallery` + storage bucket `homepage-gallery`),
// replacing the old browser-only localStorage version. Reads are public; writes are admin-only
// (enforced both by Postgres RLS and by hiding the upload/remove UI from non-admins here).
async function jcGalleryCheckAdmin() {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { jcGalleryIsAdmin = false; return; }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    jcGalleryIsAdmin = profile?.role === "admin";
  } catch { jcGalleryIsAdmin = false; }
}
async function jcGalleryFetch() {
  const { data, error } = await supabase.from("homepage_gallery")
    .select("id, storage_path, image_url, title, description, source_url, alt_text, caption")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) { console.warn("homepage_gallery load", error); return []; }
  return data || [];
}
function jcGalleryRenderFromCache() {
  const main = $("#jc-gallery-main"), thumbs = $("#jc-gallery-thumbs");
  const uploadWrap = document.querySelector(".jc-gallery-upload");
  if (!main || !thumbs) return;
  if (uploadWrap) uploadWrap.style.display = jcGalleryIsAdmin ? "" : "none";
  if (!jcGalleryImages.length) {
    main.innerHTML = `<div class="empty">No images yet — add the first one below.</div>`;
    thumbs.innerHTML = "";
    return;
  }
  if (jcGalleryActive >= jcGalleryImages.length) jcGalleryActive = 0;
  main.innerHTML = jcGalleryImages.map((img, i) => {
    const label = img.title || img.caption || `JurisCraft AI workspace photo ${i + 1}`;
    const source = img.source_url ? `<a href="${esc(img.source_url)}" target="_blank" rel="noopener noreferrer">Source</a>` : "";
    return `<figure class="jc-gallery-frame"><img src="${esc(img.image_url)}" class="${i === jcGalleryActive ? "active" : ""}" alt="${esc(img.alt_text || label)}"><figcaption class="jc-gallery-caption"><strong>${esc(label)}</strong>${img.description ? `<span>${esc(img.description)}</span>` : ""}${source ? `<span>${source}</span>` : ""}</figcaption></figure>`;
  }).join("");
  thumbs.innerHTML = jcGalleryImages.map((img, i) => `
    <div style="position:relative">
      <img src="${esc(img.image_url)}" class="${i === jcGalleryActive ? "sel" : ""}" onclick="jcGallerySelect(${i})" alt="${esc(img.alt_text || img.title || img.caption || `JurisCraft AI workspace thumbnail ${i + 1}`)}">
      ${jcGalleryIsAdmin ? `<button type="button" onclick="jcGalleryRemove('${img.id}')" title="Remove"
        style="position:absolute;top:2px;right:2px;width:18px;height:18px;line-height:16px;padding:0;border-radius:50%;border:none;background:rgba(0,0,0,.6);color:#fff;font-size:12px;cursor:pointer">×</button>` : ""}
    </div>
  `).join("");
}
async function jcGalleryRender() {
  const main = $("#jc-gallery-main"), thumbs = $("#jc-gallery-thumbs");
  if (!main || !thumbs) return;
  await jcGalleryCheckAdmin();
  jcGalleryImages = await jcGalleryFetch();
  jcGalleryRenderFromCache();
}
function jcGallerySelect(i) { jcGalleryActive = i; jcGalleryRenderFromCache(); }
async function jcGalleryRemove(id) {
  const img = jcGalleryImages.find(x => x.id === id);
  if (!img) return;
  const ok = await confirmModal("Remove image?", "This permanently deletes this image from the homepage gallery.");
  if (!ok) return;
  const { error } = await supabase.from("homepage_gallery").delete().eq("id", id);
  if (error) { toast(jcErrMsg(error), true); return; }
  if (img.storage_path) await supabase.storage.from(JC_GALLERY_BUCKET).remove([img.storage_path]);
  jcGalleryActive = 0;
  await jcGalleryRender();
}
async function jcGalleryAdd(files) {
  if (!files || !files.length) return;
  const fileInput = $("#jc-gallery-file");
  let uploaded = 0, skipped = 0;
  for (const file of Array.from(files)) {
    if (!file.type.startsWith("image/")) { skipped++; continue; }
    if (file.size > MAX_UPLOAD_BYTES) { toast(`"${file.name}" is too large (${fmtBytes(file.size)}). Max is ${fmtBytes(MAX_UPLOAD_BYTES)}.`, true); skipped++; continue; }
    const path = `${Date.now()}-${safeStorageName(file.name)}`;
    const up = await supabase.storage.from(JC_GALLERY_BUCKET).upload(path, file, { upsert: false });
    if (up.error) { toast(jcErrMsg(up.error), true); skipped++; continue; }
    const { data: pub } = supabase.storage.from(JC_GALLERY_BUCKET).getPublicUrl(path);
    const title = window.prompt("Gallery title", file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")) || file.name;
    const description = window.prompt("Short description (optional)", "") || "";
    const sourceUrl = window.prompt("Source/reference URL (optional)", "") || null;
    const { error: insErr } = await supabase.from("homepage_gallery").insert({
      storage_path: path,
      image_url: pub?.publicUrl || "",
      title,
      description,
      source_url: sourceUrl,
      alt_text: title,
      caption: title,
      sort_order: jcGalleryImages.length + uploaded
    });
    if (insErr) { await supabase.storage.from(JC_GALLERY_BUCKET).remove([path]); toast(jcErrMsg(insErr), true); skipped++; continue; }
    uploaded++;
  }
  if (fileInput) fileInput.value = "";
  if (uploaded) { jcGalleryActive = jcGalleryImages.length + uploaded - 1; await jcGalleryRender(); }
  if (skipped && !uploaded) return;
}
function show(name) {
  const isAuth = name === "login" || name === "signup" || name === "complete-profile";
  for (const [k, sel] of Object.entries(VIEWS)) {
    if (sel === "#v-auth") continue;
    const view = $(sel); if (view) view.style.display = (k === name) ? (k === "verify" ? "flex" : "block") : "none";
  }
  const auth = $("#v-auth");
  if (auth) {
    auth.style.display = isAuth ? "block" : "none";
    auth.dataset.authRoute = isAuth ? name : "login";
    if (jcIsPasswordRecoveryFlow() && name === "login") auth.dataset.recovery = "true";
    else delete auth.dataset.recovery;
    const card = $("#authCard"); if (card) card?.classList?.toggle("flipped", name === "signup");
    auth.querySelectorAll("[data-auth-face]").forEach(face => {
      const active = face.dataset.authFace === name;
      face.setAttribute("aria-hidden", active ? "false" : "true");
      face.inert = !active;
    });
    // "Complete your profile" is a step inside the same login/signup card, not a
    // separate full-page view — it sits on the same (unflipped) plane as the login
    // face, so the login face must be explicitly hidden while it's active.
    const loginFace = auth.querySelector('[data-auth-face="login"]');
    const cpFace = auth.querySelector('[data-auth-face="complete-profile"]');
    if (cpFace) cpFace.style.display = name === "complete-profile" ? "block" : "none";
    if (loginFace) loginFace.style.display = name === "complete-profile" ? "none" : "";
    const wrapper = $(".auth-wrapper");
    if (wrapper) wrapper.classList.toggle("auth-wrapper-wide", name === "complete-profile");
  }
  const fab = $("#jk-fab");
  if (fab) fab.style.display = isAuth ? "none" : "";
  if (name === "login" || name === "signup") jcMountVisibleAuthCaptcha();
}
function jcCleanRoute() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/login") return "login";
  if (path === "/signup") return "signup";
  if (path === "/complete-profile") return "complete-profile";
  if (path === "/dashboard" || path.startsWith("/dashboard/")) return path.slice(1);
  if (/^\/courses\/(training|webinar|workshop|seminar)$/.test(path)) return "courses-public/" + path.split("/").pop();
  if (/^\/courses\/track\/(lat|llb|gat|bar-vocational|llm|phd-law)$/.test(path)) return "track/" + path.split("/").pop();
  return null;
}
function jcNavigate(path, opts = {}) {
  const clean = path.startsWith("/") ? path : "/" + path;
  const method = opts.replace ? "replaceState" : "pushState";
  window.history[method]({}, "", clean);
  route();
}
// ---- Remember which dashboard panel a signed-out visitor was trying to open ----
// Homepage capability cards (#dashboard/cases, #dashboard/library, ...) used to bounce
// a signed-out visitor straight to a bare #login with no memory of what they clicked;
// after signing in they always landed on the generic Overview. This keeps the originally
// requested panel (in sessionStorage, so it survives the Google OAuth round-trip) and
// sends them straight there once they're signed in, with a one-line note on the login
// page itself saying what they're signing in to reach.
const JC_PANEL_LABELS = {
  cases: "Case Management", library: "Pakistan Legal Library", ingest: "AI Research & Analyzer",
  drafting: "Drafting Studio", webinars: "Teaching Hub", mycourses: "Courses", publications: "Publications",
};
function jcSetPendingPanel(h) { try { sessionStorage.setItem("jc_pending_panel", h); } catch (e) {} }
function jcPeekPendingPanel() { try { return sessionStorage.getItem("jc_pending_panel"); } catch (e) { return null; } }
function jcTakePendingPanel() {
  const h = jcPeekPendingPanel();
  try { sessionStorage.removeItem("jc_pending_panel"); } catch (e) {}
  return h;
}
function jcShowPendingPanelNote() {
  const note = $("#login-pending-note"); if (!note) return;
  const h = jcPeekPendingPanel();
  const panelKey = h && h.includes("/") ? h.slice(h.indexOf("/") + 1) : null;
  const label = panelKey && JC_PANEL_LABELS[panelKey];
  if (label) { note.textContent = `Sign in to continue to ${label}.`; note.style.display = ""; }
  else { note.style.display = "none"; }
}
let jcRecoveryActive = new URLSearchParams(location.search).get("mode") === "recovery"
  || new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";
function jcIsPasswordRecoveryFlow() { return jcRecoveryActive; }
function route() {
  const legacyHash = location.hash.slice(1);
  const cleanRoute = jcCleanRoute();
  const h = cleanRoute || legacyHash;
  if (legacyHash.startsWith("verify/")) { show("verify"); renderVerify(legacyHash.slice(7)); scrollTo(0, 0); return; }
  // /verify?id=<token> is the canonical public verification URL; old QR hashes remain supported.
  const publicVerifyPath = location.pathname === "/verify" || location.pathname === "/verify.html";
  if (publicVerifyPath && (!legacyHash || legacyHash === "verify")) {
    show("verify");
    renderVerify(new URLSearchParams(location.search).get("id") || "");
    scrollTo(0, 0);
    return;
  }
  const slashAt = h.indexOf("/");
  const base = slashAt === -1 ? h : h.slice(0, slashAt);
  // Same-page anchors remain native anchors and are never treated as SPA routes.
  if (!Object.hasOwn(VIEWS, base) && base && document.getElementById(base)) {
    const target = document.getElementById(base);
    const hostPanel = target.closest(".trk-panel");
    if (hostPanel && hostPanel.style.display === "none") {
      show("track");
      const key = hostPanel.id.replace("trk-panel-", "");
      trkShow(key);
      requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
      return;
    }
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (!jcIsPasswordRecoveryFlow() && ["dashboard", "complete-profile", "login", "signup"].includes(base) && jcMfaPending()) {
    if (base !== "login") { jcNavigate("/login", { replace: true }); return; }
    show("login"); jcRequireOtp(); return;
  }
  if (base === "dashboard" && !session) {
    if (h !== "dashboard") jcSetPendingPanel(h); else jcTakePendingPanel();
    jcNavigate("/login", { replace: true }); return;
  }
  if ((h === "login" || h === "signup") && session && !jcIsPasswordRecoveryFlow()) { jcNavigate("/dashboard", { replace: true }); return; }
  if (base === "complete-profile" && !session) { jcNavigate("/login", { replace: true }); return; }
  // Google/Facebook/GitHub sign-ups skip role, CNIC, institution, student-card and (for lawyers) the
  // face-liveness step — profiles.profile_completed stays false until "Complete your profile" is saved.
  // Every other protected destination bounces here first; jcProfileCompleted is loaded right after
  // session is established (see sb.auth.getSession()/onAuthStateChange below).
  if (session && jcProfileCompleted === false && base !== "complete-profile" && base !== "login" && base !== "signup") {
    jcNavigate("/complete-profile", { replace: true }); return;
  }
  const name = Object.hasOwn(VIEWS, base) ? base : "home";
  show(name);
  if (name === "complete-profile") jcOpenCompleteProfile();
  if (name === "login") jcShowPendingPanelNote();
  if (name === "dashboard") {
    const requestedPanel = slashAt === -1 ? null : h.slice(slashAt + 1);
    if (!window.__dashLoaded) { window.__dashLoaded = true; loadDash(requestedPanel); }
    else setPanel(requestedPanel);
  }
  if (name === "home") { jcGalleryRender(); loadPublicPublications(); }
  if (name === "courses-public") { initPublicCoursesSync(); renderPublicCourses(slashAt === -1 ? "course" : h.slice(slashAt + 1)); }
  if (name === "track") { initPublicCoursesSync(); trkShow(slashAt === -1 ? TRACK_KEYS[0] : h.slice(slashAt + 1)); }
  if (name !== "home") scrollTo(0, 0);
}

// Public verification — reads ONLY the SECURITY DEFINER RPCs (verify_student_id / verify_certificate),
// which expose name/status/dates by token and nothing sensitive (no phone, no CNIC, no email).
async function renderVerify(token) {
  const box = $("#verify-card");
  if (!box) return;
  const result = $("#verify-result") || box;
  const input = $("#verify-id");
  const cleanToken = String(token || "").trim();
  if (input) input.value = cleanToken;
  if (!cleanToken) {
    if (result === box) box.innerHTML = `<div class="state-msg">Enter a certificate or ID-card verification ID to begin.</div>`;
    else result.innerHTML = "";
    return;
  }
  if (!/^\S{1,200}$/.test(cleanToken)) {
    result.innerHTML = `<div class="state-msg" style="color:var(--danger)">Enter a valid verification ID without spaces.</div>`;
    return;
  }
  result.innerHTML = `<div class="state-msg">Checking verification record…</div>`;
  let idRes, certRes;
  try {
    [idRes, certRes] = await Promise.all([
      supabase.rpc("verify_student_id", { p_token: cleanToken }).maybeSingle(),
      supabase.rpc("verify_certificate", { p_token: cleanToken }).maybeSingle(),
    ]);
  } catch (err) {
    result.innerHTML = `<div class="state-msg" style="color:var(--danger)"><b>Verification is unavailable.</b><br><span>Please try again shortly.</span></div>`;
    console.error("Public verification failed", err);
    return;
  }
  if (idRes?.error || certRes?.error) {
    result.innerHTML = `<div class="state-msg" style="color:var(--danger)"><b>Verification is unavailable.</b><br><span>Please try again shortly.</span></div>`;
    console.error("Public verification RPC failed", idRes?.error || certRes?.error);
    return;
  }
  const rec = idRes.data || certRes.data;
  const kind = idRes.data ? "Student ID Card" : certRes.data ? "Certificate" : null;
  if (!rec) { result.innerHTML = `<div class="ic" style="font-size:40px;color:var(--danger)">✕</div><h3>Record not found</h3><p class="panel-sub">This verification ID does not match a public record. Check the ID and try again.</p>`; return; }
  // A record is only truly "active" if its status says so AND (for ID cards) it hasn't
  // passed valid_until — status alone can lag reality since nothing flips it to
  // 'expired' automatically, so the date is checked here at verify-time.
  const pastValidUntil = !!rec.valid_until && new Date(rec.valid_until + "T23:59:59") < new Date();
  const displayStatus = (rec.status === "active" && pastValidUntil) ? "expired" : rec.status;
  const ok = displayStatus === "active";
  result.innerHTML = `
    <div style="font-size:40px;color:${ok ? "var(--accent)" : "var(--danger)"}">${ok ? "✓" : "✕"}</div>
    <h2 style="margin:8px 0 2px">${esc(kind)}</h2>
    <div style="font-size:18px;font-weight:600;margin-bottom:4px">${esc(rec.name || "—")}</div>
    ${kind === "Student ID Card" ? `<div class="panel-sub" style="font-size:12px;margin-bottom:10px">Name on ID card</div>` : ""}
    <div style="display:inline-block;padding:3px 12px;border-radius:999px;font-size:12.5px;font-weight:600;text-transform:capitalize;background:${ok ? "rgba(34,197,94,.15)" : "rgba(239,68,68,.15)"};color:${ok ? "#16a34a" : "var(--danger)"}">${esc(displayStatus)}</div>
    <p class="panel-sub" style="margin-top:14px">${esc(rec.id_number || rec.certificate_number || cleanToken)}${rec.title ? " — " + esc(rec.title) : ""}</p>
    <p class="panel-sub">Issued: ${rec.issued_at ? new Date(rec.issued_at).toLocaleDateString() : "—"}${rec.valid_until ? " · Valid until: " + new Date(rec.valid_until).toLocaleDateString() : ""}</p>
    <p class="panel-sub" style="font-size:11px;margin-top:16px">Verified against JurisCraft AI's records.</p>`;
}
document.addEventListener("submit", (event) => {
  const form = event.target.closest("#verify-form");
  if (!form) return;
  event.preventDefault();
  const value = $("#verify-id")?.value.trim() || "";
  const result = $("#verify-result");
  if (!value) {
    if (result) result.innerHTML = `<div class="state-msg" style="color:var(--danger)">Enter a verification ID first.</div>`;
    $("#verify-id")?.focus();
    return;
  }
  jcNavigate(`/verify?id=${encodeURIComponent(value)}`);
});
// Public Courses — courses.status='published' is already publicly SELECT-able via RLS
// (courses_read_published), so this runs on the anon client, no session required.
async function renderPublicCourses(format) {
  const el = $("#pub-courses-list"); if (!el) return;
  format = FORMAT_KEYS.includes(format) ? format : "course";
  const heading = $("#pub-courses-heading");
  if (heading) heading.textContent = FORMAT_LABELS[format];
  el.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("courses").select("id,title,description,track,created_at").eq("status", "published").eq("format", format).order("created_at", { ascending: false });
  if (error) { el.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error.message)}</div>`; return; }
  if (!data || !data.length) { el.innerHTML = `<div class="empty-box">No published ${esc(FORMAT_LABELS[format].toLowerCase())} yet — check back soon.</div>`; return; }
  // Organized by track (LL.B, LL.M, LAT, GAT, Civil Judge, ADSJ, PhD Law, …) so every
  // published track shows up in its own labeled section instead of one flat list — but
  // only for format="course", since track is an academic-syllabus concept that doesn't
  // apply to trainings/webinars/workshops/seminars. Those formats render as one flat list.
  // Map each group's DB track value back to its #track/<key> nav route (fallback: no link
  // for a track outside the six known keys, e.g. a future enum addition).
  const trackKeyByDb = Object.fromEntries(Object.entries(DB_TRACK_BY_KEY).map(([k, v]) => [v, k]));
  if (format !== "course") {
    el.innerHTML = `<div class="pub-course-group">${data.map(c => `
        <div class="card" style="padding:18px;margin-bottom:12px">
          <div style="font-weight:600;font-size:15px">${esc(c.title)}</div>
          ${c.title_ur ? `<div dir="rtl" lang="ur" style="font-weight:600;font-size:15px;margin-top:2px">${esc(c.title_ur)}</div>` : ""}
          <div style="color:var(--muted);font-size:13px;margin:4px 0 8px">${esc(c.description || "")}</div>
          <a href="#signup" class="btn btn-primary btn-sm">Sign up to enrol</a>
        </div>`).join("")}</div>`;
    return;
  }
  // ---- Two top-level categories above the per-track groups: Degree Programs
  // (llb_course, llm, phd_law) vs Test Preparation (lat, gat, judiciary_prep),
  // so a visitor sees the hierarchy course → track → degree-vs-test-prep at a
  // glance instead of a flat list of six track sections. Any track added to the
  // DB enum later that isn't listed here still renders, under "Other Programs".
  const SUPER_CATEGORY_DEFS = [
    { key: "test_prep", label: "Test Preparation", labelUr: "ٹیسٹ کی تیاری", tracks: ["lat", "gat", "judiciary_prep"] },
    { key: "degree", label: "Degree Programs", labelUr: "ڈگری پروگرامز", tracks: ["llb_course", "llm", "phd_law"] },
  ];
  function renderTrackGroup(group) {
    const trkKey = trackKeyByDb[group.track];
    const labelUr = TRACK_LABELS_UR[group.track];
    return `
    <div class="pub-course-group" style="margin-bottom:22px">
      <h3 style="font-size:14px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted);margin:0 0 10px">
        ${esc(group.label)}${labelUr ? ` <span dir="rtl" lang="ur" style="text-transform:none;letter-spacing:0">— ${esc(labelUr)}</span>` : ""}
        ${trkKey ? `<a href="#track/${trkKey}" style="font-weight:600;font-size:12px;text-transform:none;letter-spacing:0;margin-left:10px">View syllabus &amp; enroll ›</a>` : ""}
      </h3>
      ${group.items.map(c => `
        <div class="card" style="padding:18px;margin-bottom:12px">
          <div style="font-weight:600;font-size:15px">${esc(c.title)}</div>
          ${c.title_ur ? `<div dir="rtl" lang="ur" style="font-weight:600;font-size:15px;margin-top:2px">${esc(c.title_ur)}</div>` : ""}
          <div style="color:var(--muted);font-size:13px;margin:4px 0 8px">${esc(c.description || "")}</div>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="tag">${esc(group.label)}</span>
            ${trkKey ? `<a href="#track/${trkKey}" class="btn btn-ghost btn-sm" style="margin-left:auto">Details</a>` : ""}
            <a href="#signup" class="btn btn-primary btn-sm">Sign up to enrol</a>
          </div>
        </div>`).join("")}
    </div>`;
  }
  const trackGroups = groupCoursesByTrack(data);
  const usedTracks = new Set();
  const superSections = SUPER_CATEGORY_DEFS.map(sc => {
    const groups = trackGroups.filter(g => sc.tracks.includes(g.track));
    groups.forEach(g => usedTracks.add(g.track));
    return { ...sc, groups };
  }).filter(sc => sc.groups.length);
  const leftoverGroups = trackGroups.filter(g => !usedTracks.has(g.track));
  if (leftoverGroups.length) superSections.push({ key: "other", label: "Other Programs", labelUr: "", groups: leftoverGroups });
  el.innerHTML = superSections.map(sc => `
    <section class="pub-course-supercat" style="margin-bottom:34px">
      <h2 style="font-size:19px;margin:0 0 14px;padding-bottom:8px;border-bottom:2px solid var(--border, #e5e7eb)">
        ${esc(sc.label)}${sc.labelUr ? ` <span dir="rtl" lang="ur" style="font-size:16px;color:var(--muted)">— ${esc(sc.labelUr)}</span>` : ""}
      </h2>
      ${sc.groups.map(renderTrackGroup).join("")}
    </section>`).join("");
}
// Public Legal Publications — `news_articles`, split by content_type into four homepage
// sections (Blog, Articles, Events, Notices & Announcements). RLS
// (news_articles_select_published_or_owner) already restricts anonymous SELECT to
// published_at IS NOT NULL rows, so each query only ever returns what's actually been
// published; the empty-box below is the genuine empty state for that section.
const PUB_SECTIONS = [
  { grid: "jc-pub-blog-grid", types: ["blog"], empty: "Blog posts — opinion and commentary — will appear here once they are published." },
  { grid: "jc-pub-articles-grid", types: ["article"], empty: "Articles, commentary and research notes will appear here once they are published. Nothing is shown until then." },
  { grid: "jc-pub-events-grid", types: ["event"], empty: "Upcoming and past events will appear here once they are published.", isEvents: true },
  { grid: "jc-pub-notices-grid", types: ["notice", "announcement"], empty: "Notices and announcements will appear here once they are published." },
];
let jcPubLoaded = false;
async function loadPublicPublications() {
  if (jcPubLoaded) return;
  jcPubLoaded = true;
  await Promise.all(PUB_SECTIONS.map(loadPublicPubSection));
  // The homepage Updates Hub (scripts/homepage-manager.js) listens for this to hide empty
  // tabs — and the whole hub when all four are empty. Visitors never see placeholder text.
  window.dispatchEvent(new CustomEvent("jc:publications-loaded"));
}
async function loadPublicPubSection(section) {
  const grid = $("#" + section.grid);
  if (!grid) return;
  grid.dataset.count = "0";
  // slug is now selected too: it drives the real, crawlable /publications/<slug> page
  // (publication.html) — SEO metadata, Open Graph tags and JSON-LD live there since a
  // JS modal has no URL of its own for a search engine or a social-share crawler to see.
  const { data, error } = await supabase.from("news_articles")
    .select("id,title,slug,excerpt,cover_image,published_at,event_date,event_location")
    .in("content_type", section.types)
    .not("published_at", "is", null)
    .order(section.isEvents ? "event_date" : "published_at", { ascending: section.isEvents })
    .limit(6);
  // AUTO-HIDE EMPTY CONTENT: an empty or failed section renders nothing (no "will appear here"
  // placeholder); the hub reads data-count to hide the tab, or the whole section.
  if (error || !data || !data.length) { grid.innerHTML = ""; grid.dataset.count = "0"; return; }
  grid.dataset.count = String(data.length);
  grid.innerHTML = data.map(a => `
    <div class="card" style="padding:16px;display:flex;flex-direction:column;gap:8px">
      ${a.cover_image ? `<a href="/publications/${esc(a.slug || "")}"><img src="${esc(a.cover_image)}" alt="${esc(a.title)}" style="width:100%;height:120px;object-fit:cover;border-radius:var(--radius);margin:-16px -16px 0;width:calc(100% + 32px)"></a>` : ""}
      <a href="/publications/${esc(a.slug || "")}" style="font-weight:600;font-size:14.5px;color:inherit;text-decoration:none">${esc(a.title)}</a>
      <div style="color:var(--muted);font-size:12.5px;flex:1">${esc(a.excerpt || "")}</div>
      ${section.isEvents && a.event_date ? `<div style="color:var(--accent);font-size:11.5px">${new Date(a.event_date).toLocaleString()}${a.event_location ? " · " + esc(a.event_location) : ""}</div>` : ""}
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span style="color:var(--muted);font-size:11.5px">${a.published_at ? new Date(a.published_at).toLocaleDateString() : ""}</span>
        <button class="btn btn-ghost btn-sm" data-pub-read="${a.id}">Quick read</button>
      </div>
    </div>`).join("");
  grid.querySelectorAll("[data-pub-read]").forEach(btn => {
    btn.addEventListener("click", () => jcOpenPublicArticle(btn.dataset.pubRead));
  });
}
async function jcOpenPublicArticle(id) {
  const modal = $("#jc-pub-article-modal"); if (!modal) return;
  modal?.classList?.add("show");
  $("#jc-pub-article-kicker").textContent = "Publication";
  $("#jc-pub-article-title").textContent = "";
  $("#jc-pub-article-body").innerHTML = `<div class="state-msg">Loading…</div>`;
  // cover_image and slug added to this query — cover_image is shown above the body
  // (previously fetched for the homepage card only and silently dropped in this full
  // reader), slug drives the "View as its own page" link into publication.html.
  const { data, error } = await supabase.from("news_articles").select("title,slug,content,cover_image,published_at,event_date,event_location").eq("id", id).maybeSingle();
  if (error || !data) { $("#jc-pub-article-body").innerHTML = `<div class="state-msg" style="color:var(--danger)">Could not load this article.</div>`; return; }
  $("#jc-pub-article-title").textContent = data.title || "";
  const kicker = data.published_at ? new Date(data.published_at).toLocaleDateString() : "";
  $("#jc-pub-article-kicker").textContent = data.event_date
    ? `${new Date(data.event_date).toLocaleString()}${data.event_location ? " · " + data.event_location : ""}`
    : kicker;
  const bodyEl = $("#jc-pub-article-body");
  bodyEl.innerHTML = "";
  if (data.cover_image) {
    const img = document.createElement("img");
    img.src = data.cover_image; img.alt = data.title || "";
    img.style.cssText = "width:100%;max-height:260px;object-fit:cover;border-radius:var(--radius);margin-bottom:12px";
    bodyEl.appendChild(img);
  }
  const textNode = document.createElement("div");
  textNode.style.whiteSpace = "pre-wrap";
  textNode.textContent = data.content || "";
  bodyEl.appendChild(textNode);
  if (data.slug) {
    const link = document.createElement("a");
    link.href = "/publications/" + data.slug;
    link.textContent = "View as its own page ↗";
    link.style.cssText = "display:inline-block;margin-top:12px;font-size:12.5px";
    bodyEl.appendChild(link);
  }
}
function jcClosePublicArticle() { const modal = $("#jc-pub-article-modal"); if (modal) modal?.classList?.remove("show"); }
document.addEventListener("DOMContentLoaded", () => {
  const closeBtn = document.getElementById("jc-pub-article-close");
  if (closeBtn) closeBtn.addEventListener("click", jcClosePublicArticle);
  const modal = document.getElementById("jc-pub-article-modal");
  if (modal) modal.addEventListener("click", (e) => { if (e.target.id === "jc-pub-article-modal") jcClosePublicArticle(); });
});
// Display only the signed-in applicant's own JLSC recruitment submissions on the
// authenticated dashboard. Keep review notes private to the existing Admin panel.
async function loadJlscRegistrationApplicantStatus(applicantId) {
  if (!applicantId) return;
  const overview = document.querySelector("#content .jc-ov");
  if (!overview) return;

  let card = document.getElementById("jlsc-applicant-status");
  if (!card) {
    card = document.createElement("section");
    card.id = "jlsc-applicant-status";
    card.className = "card section-card jlsc-applicant-status";
    card.setAttribute("aria-live", "polite");
    overview.appendChild(card);
  }
  card.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = "JLSC registration status";
  const note = document.createElement("p");
  note.className = "panel-sub jlsc-applicant-status-note";
  note.textContent = "Please check this dashboard each time you log in to review your latest status. You can also revisit the registration page while signed in.";
  card.append(heading, note);

  let result;
  try {
    result = await supabase.from("jlsc_registration_submissions")
      .select("id,reference_code,tier_level,applied_position,status,created_at,cv_file")
      .eq("applicant_id", applicantId)
      .order("created_at", { ascending: false })
      .limit(10);
  } catch (_) {
    const message = document.createElement("p");
    message.className = "state-msg";
    message.textContent = "Your JLSC status could not be loaded right now. Please refresh this page and check again; your submission has not been changed.";
    card.appendChild(message);
    return;
  }
  if (result.error) {
    const message = document.createElement("p");
    message.className = "state-msg";
    message.textContent = "Your JLSC status could not be loaded right now. Please refresh this page and check again; your submission has not been changed.";
    card.appendChild(message);
    return;
  }

  const submissions = (result.data || []).filter((submission) => submission.cv_file);
  if (!submissions.length) {
    const message = document.createElement("p");
    message.className = "state-msg";
    message.textContent = "No JLSC registration submission is linked to this account yet.";
    const link = document.createElement("a");
    link.href = "/jlsc-registration";
    link.textContent = "Open the JLSC registration page";
    card.append(message, link);
    return;
  }

  const labels = {
    submitted: "Submitted",
    under_review: "Under review",
    shortlisted: "Shortlisted",
    selected: "Selected",
    rejected: "Not selected",
    changes_requested: "Changes requested",
  };
  const list = document.createElement("ul");
  list.className = "jlsc-applicant-status-list";
  submissions.forEach((submission) => {
    const item = document.createElement("li");
    const reference = document.createElement("span");
    reference.className = "jlsc-applicant-status-reference";
    reference.textContent = submission.reference_code || `#${String(submission.id || "").slice(0, 8).toUpperCase()}`;
    const details = document.createElement("span");
    details.textContent = [submission.tier_level, submission.applied_position].filter(Boolean).join(" · ") || "JLSC application";
    const badge = document.createElement("span");
    const safeStatus = Object.hasOwn(labels, submission.status) ? submission.status : "unknown";
    badge.className = `jlsc-applicant-status-badge jlsc-applicant-status-${safeStatus}`;
    badge.textContent = labels[submission.status] || String(submission.status || "Status unavailable").replace(/_/g, " ");
    item.append(reference, details, badge);
    if (submission.created_at) {
      const submitted = document.createElement("span");
      submitted.className = "jlsc-applicant-status-date";
      const date = new Date(submission.created_at);
      submitted.textContent = Number.isNaN(date.getTime()) ? "" : `Submitted ${date.toLocaleDateString()}`;
      if (submitted.textContent) item.appendChild(submitted);
    }
    list.appendChild(item);
  });
  card.appendChild(list);
}

async function loadDash(requestedPanel) {
  const user = session?.user; if (!user) return;
  const { data: profile, error } = await supabase.from("profiles").select("full_name, role, verification_status").eq("id", user.id).maybeSingle();
  const name = profile?.full_name || user.email, role = profile?.role || "user";
  window.JC_CURRENT_ROLE = role;
  // Pending (not-yet-verified) lawyers/teachers are blocked server-side by RLS
  // (private.is_verified_lawyer() / private.is_verified_teacher_or_admin()) on
  // case/succession/drafting/course tables. Mirror that here so a pending account
  // never even sees a panel it will just get empty results or errors from.
  window.JC_IS_VERIFIED = profile?.verification_status === "verified";
  $("#who-name").textContent = name; $("#who-role").textContent = role;
  $("#avatar-initials").textContent = name.slice(0, 2).toUpperCase();
  $("#dash-greeting").textContent = "Good to see you, " + name.split(" ")[0] + ".";
  $("#profile-summary").innerHTML = error
    ? `<span style="color:var(--danger)">${esc(user.email)} — profile lookup failed: ${esc(error.message)}</span>`
    : `<div style="display:flex;align-items:center;gap:10px"><div class="avatar-circle">${esc(name.slice(0,2).toUpperCase())}</div><div><div style="font-weight:600;font-size:13.5px">${esc(name)}</div><div style="color:var(--muted);font-size:12.5px;text-transform:capitalize">${esc(role)} · ${esc(user.email)}</div></div></div>`;
  const { count, error: cErr } = await supabase.from("uploaded_documents").select("*", { count: "exact", head: true });
  $("#stat-docs").textContent = cErr ? "—" : count;
  // Admin nav visibility is a convenience only — actual write authorization is enforced
  // server-side by RLS via private.is_admin(), not by this client-side role string.
  if (role === "admin") { $("#admin-nav-link").style.display = ""; $("#site-nav-link").style.display = ""; $("#studentids-nav-link").style.display = ""; $("#idverify-nav-link").style.display = ""; $("#instapprove-nav-link").style.display = ""; $("#administration-nav-label").style.display = ""; $("#useraccess-nav-link").style.display = ""; $("#apptemplates-nav-link").style.display = ""; $("#adminoverview-nav-link").style.display = ""; $("#reportslog-nav-link").style.display = ""; $("#profilemgmt-nav-link").style.display = ""; $("#coursebatchmgmt-nav-link").style.display = ""; }
  // The 9 Role Control links (admincontrol…attendeecontrol) need no entry here — none of
  // them carry inline style="display:none" in index.html, so they're already visible by
  // default and jcApplyRoleSidebar()'s own admin bypass (`if (role === "admin") return;`)
  // leaves them exactly as-is, same as every other plain Administration link.
  // Certificates no longer has its own standalone Administration nav-link (removed —
  // it duplicated the "certmgr" panel already reachable via Teaching Hub for every role).
  await loadRolePermissions(role);
  jcApplyRoleSidebar(role);
  initPanels();
  setPanel(requestedPanel || jcRoleLandingPanel(role)); // only a bare dashboard visit uses the role default; deep links are preserved
  loadJlscRegistrationApplicantStatus(user.id);
  loadStats();
}
// Which sidebar panels each account type is allowed to see. Admin bypasses this
// entirely (sees everything + the admin-only links toggled above). Items not
// listed here for a role are hidden — this is convenience only, same caveat as
// the admin-nav note above: real access control is enforced server-side by RLS.
// Phase 3 access policy: Case Management (cases) is lawyer-only; Legal Library
// (library) is open to every signed-in role; AI Research & Analyzer (ingest) is
// student + lawyer + client ("individual users"); Drafting Studio (drafting) is
// lawyer + student + teacher (each gated behind Admin verification — see
// PENDING_GATED_PANELS — and behind the per-role drafting_studio feature_visibility
// flag, which Admin controls from Categories & Permissions); Teaching Hub (webinars) is open to every role; Courses
// (courses) is open to every signed-in role; Publications is admin-managed only
// (deliberately absent from every non-admin array below, same as before).
const JC_ROLE_PANELS = {
  // "notes" (My Notes — personal, private-by-default) is available to every role;
  // it's listed explicitly in each array below so a role can't lose it by accident.
  // NOTE on "courses": this is the Course/Training/Webinar BUILDER panel (create
  // entry form + Manage/Publish/Unpublish) — not the same thing as browsing or
  // taking a course, which every role already gets via "myid" ("My Courses" /
  // "Available Courses"). Per the add/edit/delete/publish policy below, only
  // Admin (bypasses this map entirely) and Teacher get the builder panel itself;
  // Student/Lawyer/Client/Coordinator/Moderator/Attendee keep full course access
  // through "myid" and must not see the create-course form or Manage/Publish
  // controls, so "courses" is deliberately left out of their arrays.
  student: ["overview", "notes", "coursenotes", "certmgr", "library", "myid", "mycourses", "webinars", "results", "ingest", "drafting", "jlscportal"],
  attendee: ["overview", "notes", "coursenotes", "certmgr", "myid", "mycourses", "webinars", "results", "library", "jlscportal"],
  lawyer: ["overview", "cases", "succession", "tasks", "notes", "coursenotes", "certmgr", "schedule", "parties", "ingest", "drafting", "library", "myid", "mycourses", "webinars", "results", "jlscportal"],
  teacher: ["overview", "notes", "coursenotes", "certmgr", "library", "myid", "mycourses", "webinars", "results", "courses", "teachercoursenotes", "drafting", "jlscportal"],
  client: ["overview", "notes", "coursenotes", "certmgr", "mycase", "myid", "mycourses", "library", "webinars", "ingest", "jlscportal"],
  coordinator: ["overview", "notes", "coursenotes", "certmgr", "assignments", "results", "batches", "myid", "mycourses", "library", "webinars", "jlscportal"],
  moderator: ["overview", "notes", "coursenotes", "certmgr", "modqueue", "myid", "mycourses", "library", "webinars", "jlscportal"],
  // Teacher-level access (grading, courses, batches, moderation) without the
  // admin-only Administration group (User Access / Legal Content / Site Settings) —
  // those stay admin-exclusive, enforced both here and server-side via private.is_admin().
  // NOTE on "certmgr" (Certificates): every role below gets this Teaching Hub tab now,
  // but openCertificatesHub() only gives the issue/edit form to Admin — every other role
  // (Teacher and Staff included) sees the same read-only "your own certificates" list
  // that used to live only on My Profile, same as before.
  staff: ["overview", "notes", "coursenotes", "certmgr", "library", "myid", "mycourses", "webinars", "assignments", "results", "courses", "teachercoursenotes", "batches", "modqueue", "jlscportal"],
};
// Default landing pages reuse existing panels, so each workspace opens on a useful
// task without introducing parallel dashboards or changing any underlying permissions.
const JC_ROLE_LANDING = {
  admin: "adminoverview", student: "myid", attendee: "myid", lawyer: "cases",
  teacher: "courses", client: "mycase", coordinator: "batches", moderator: "modqueue", staff: "batches",
};
function jcRoleLandingPanel(role) {
  const preferred = JC_ROLE_LANDING[role] || "overview";
  return jcIsPanelAllowed(preferred) ? preferred : "overview";
}
// Maps a sidebar panel to the feature_key that governs it in feature_visibility
// (every role, incl. student/lawyer/teacher) and, for staff-like roles only,
// in staff_feature_permissions (admin-assignable, default-deny).
// Stage 4 cutover: this is now the SAME full map as PERM_PANEL_FEATURE_KEY (Categories
// & Permissions admin UI, below) — every panel every role's portal actually has now
// carries a feature_key here, not just the original 10. That means Admin's per-role
// View checkbox (feature_visibility.is_visible) can hide ANY of these for ANY role,
// not only the staff-like/CRUD-matrix ones. Kept as one literal object (not built by
// referencing PERM_PANEL_FEATURE_KEY) because PERM_PANEL_FEATURE_KEY is defined much
// later in this file; keep the two in sync if either changes.
const PANEL_FEATURE_KEY = {
  cases: "cases", succession: "succession", tasks: "tasks", parties: "parties", schedule: "schedule", ingest: "ingest",
  library: "library", mycase: "mycase", results: "results", coursehub: "coursehub", traininghub: "traininghub", workshophub: "workshophub",
  // Court Drafting, Applications and Moot Memorial are three separately
  // admin-toggleable flags now (was one shared "drafting_studio" flag for all three).
  drafting: "drafting_studio", applications: "application_drafting", moot: "moot_memorial",
  courses: "courses", batches: "batches", webinars: "webinars",
  assignments: "assignments", studentids: "student_ids", certmgr: "certificates",
  coursenotes: "course_notes", modqueue: "moderation_queue", teachercoursenotes: "course_notes",
};
// The three Drafting & Applications sub-flags, in display order — used to decide
// whether the shared "drafting" sidebar link/tab-row should show at all (it should
// stay visible if ANY one of the three is on for the role) and to drive the
// per-sub-tab show/hide inside #studio-subtabs.
const DRAFTING_SUBFEATURE_KEYS = { drafting: "drafting_studio", applications: "application_drafting", moot: "moot_memorial" };
// Teaching Hub sub-tabs (#hub-subtabs) — same pattern as DRAFTING_SUBFEATURE_KEYS above,
// now wired (Stage 4): the shared "webinars" sidebar link stays visible if ANY of these
// is on for the role, and each sub-tab button hides individually when Admin turns its
// own feature_key off (renderPanel() below). "mycourses" is deliberately excluded —
// it stays always-on for every signed-in role, same as "notes"/"myid"/"overview".
const HUB_SUBFEATURE_KEYS = { coursehub: "coursehub", traininghub: "traininghub", workshophub: "workshophub", webinars: "webinars", assignments: "assignments", results: "results", coursenotes: "course_notes", certmgr: "certificates" };
// Shared-sidebar-link groups: a group's single sidebar link ("drafting" / "webinars")
// stays visible as long as at least one of its own sub-tabs' feature flags is on for
// the role; used by jcApplyRoleSidebar() below so hiding one sub-tab doesn't need to
// hide the whole group, and the group doesn't need to be hidden until every sub-tab is.
const GROUPED_PANEL_SUBFEATURES = { drafting: DRAFTING_SUBFEATURE_KEYS, webinars: HUB_SUBFEATURE_KEYS };
// These panels are OFF by default for staff/coordinator/moderator and only turn
// on when Admin explicitly grants them via Categories & Permissions (can_view).
// "webinars" (Teaching Hub) is excluded from this gate — it's open to every role
// without needing a per-role admin grant. "courses" is the course-BUILDER panel
// (add/edit/delete/publish) and is put back behind this gate: per policy only
// Admin and Teacher get it by default; a Staff member only gets it if Admin
// explicitly grants can_view for it, same as before.
const STAFF_GATED_PANELS = ["courses", "batches", "assignments", "studentids", "teachercoursenotes", "modqueue"];
// "certmgr" (Certificates) was removed from this list: it's now a Teaching Hub tab open
// to every role by default (view-your-own-certificates), same as "webinars" above — only
// the Admin-only issue/edit FORM inside it stays gated, via the role check in
// openCertificatesHub(), not via this staff-permission gate.
// NOTE: "modqueue" was already present in this list as of this audit pass — the
// described contradiction (STAFF_GATED_PANELS missing modqueue) does not exist in
// this file; left unchanged. Verified here rather than assumed.
// Panels that a lawyer/teacher only get once Admin has set verification_status = 'verified'
// — these map directly to tables RLS already locks to private.is_verified_lawyer() /
// private.is_verified_teacher_or_admin() (cases, case_hearings, case_parties, tasks,
// ai_ingestions, drafting_sessions, succession_*, courses, course_notes). A pending
// account otherwise sees the panel link but every query on it comes back empty/errors.
const PENDING_GATED_PANELS = {
  lawyer: ["cases", "succession", "tasks", "schedule", "parties", "ingest", "drafting"],
  teacher: ["courses", "teachercoursenotes", "drafting"],
  // Drafting Studio now also opens to students, but only once Admin has verified
  // them (mirrors private.is_verified_drafting_user() server-side, which requires
  // verification_status = 'verified' for the student role too).
  student: ["drafting"],
};
window.JC_FEATURE_VIS = {}; window.JC_STAFF_PERMS = {};
async function loadRolePermissions(role) {
  if (role === "admin") return; // admin bypasses all of this
  try {
    const { data: fv } = await supabase.from("feature_visibility").select("feature_key,is_visible").eq("role", role);
    window.JC_FEATURE_VIS = Object.fromEntries((fv || []).map(r => [r.feature_key, r.is_visible]));
  } catch (_) { window.JC_FEATURE_VIS = {}; }
  if (["staff", "coordinator", "moderator"].includes(role)) {
    try {
      const { data: sp } = await supabase.from("staff_feature_permissions").select("feature_key,can_view").eq("role", role);
      window.JC_STAFF_PERMS = Object.fromEntries((sp || []).map(r => [r.feature_key, r.can_view]));
    } catch (_) { window.JC_STAFF_PERMS = {}; }
  }
}
function jcApplyRoleSidebar(role) {
  if (role === "admin") return; // admins see every panel link
  const allowed = JC_ROLE_PANELS[role] || JC_ROLE_PANELS.student;
  const isStaffLike = ["staff", "coordinator", "moderator"].includes(role);
  const pendingGated = (!window.JC_IS_VERIFIED && PENDING_GATED_PANELS[role]) || [];
  document.querySelectorAll("#app-navigation .side-link[data-panel]").forEach(a => {
    const panel = a.dataset.panel;
    if (!panel || a.hasAttribute("data-locked")) return; // "Soon" items keep their own lock styling
    let show = allowed.includes(panel);
    const fk = PANEL_FEATURE_KEY[panel];
    // feature_visibility can further hide a panel even if the role array allows it
    // (e.g. Drafting Studio, or any individual Teaching Hub tab, turned off
    // platform-wide for a role — Stage 4: now wired for every panel, not just the
    // original 10, since PANEL_FEATURE_KEY above now has a feature_key for all of them).
    const subfeatures = GROUPED_PANEL_SUBFEATURES[panel];
    if (show && subfeatures) {
      // Shared sidebar link for a group of sub-tabs (Drafting & Applications, or
      // Teaching Hub): keep it visible if ANY one of the group's own flags is on for
      // this role — hiding each disabled sub-tab individually happens below in
      // renderPanel()/jcIsPanelAllowed(), not here.
      const anyOn = Object.values(subfeatures).some(k => !(window.JC_FEATURE_VIS && window.JC_FEATURE_VIS[k] === false));
      if (!anyOn) show = false;
    } else if (show && fk && window.JC_FEATURE_VIS && window.JC_FEATURE_VIS[fk] === false) show = false;
    // Staff/Coordinator/Moderator only get these panels via an explicit grant --
    // default-deny, overriding whatever JC_ROLE_PANELS would otherwise show.
    if (isStaffLike && STAFF_GATED_PANELS.includes(panel)) {
      show = !!(window.JC_STAFF_PERMS && window.JC_STAFF_PERMS[fk]);
    }
    // Pending (unverified) lawyer/teacher: hide panels RLS will block anyway.
    if (show && pendingGated.includes(panel)) show = false;
    a.style.display = show ? "" : "none";
  });
  jcHideEmptyNavGroups();
}
// A role's sidebar can leave a whole group (Drafting & Applications, Learning & Teaching,
// etc.) with zero visible links once every per-panel check above has run — e.g. "client"
// has no panel in the Drafting group at all. Without this, the group's header still shows
// with nothing underneath it, which reads as a broken/empty section. Hide the group itself
// in that case; a group containing only a locked "Soon" placeholder still counts as having
// a visible child, so upcoming-feature teasers are unaffected.
function jcHideEmptyNavGroups() {
  document.querySelectorAll("#app-navigation .nav-section").forEach(section => {
    if (section.id === "administration-nav-label") return; // its own admin-only toggle governs this one
    const items = section.querySelector(".nav-group-items");
    if (!items) return;
    const anyVisible = [...items.children].some(ch => ch.style.display !== "none");
    section.style.display = anyVisible ? "" : "none";
  });
}
async function signOut() { await sb.auth.signOut(); session = null; window.__dashLoaded = false; jcNavigate("/", { replace: true }); }
$("#menu-signout").addEventListener("click", (e) => { e.preventDefault(); signOut(); });
$("#side-signout").addEventListener("click", (e) => { e.preventDefault(); signOut(); });
// ---- Shared empty-field check: top-centre warning, highlight and focus ----
// fields: [elementId, label] pairs. Returns false while any of them is empty.
function jcRequireFields(fields) {
  const empty = fields.map(([id, label]) => ({ el: document.getElementById(id), label })).filter(({ el }) => {
    if (!el) return false;
    if (el.type === "checkbox") return !el.checked;
    if (el.type === "file") return !el.files?.length;
    return !el.value.trim();
  });
  if (!empty.length) { jcHideFieldBanner(); return true; }
  for (const { el } of empty) {
    el.setAttribute("aria-invalid", "true");
    el.style.setProperty("outline", "2px solid #b42318", "important");
    const clear = () => {
      el.removeAttribute("aria-invalid"); el.style.outline = "";
      el.removeEventListener("input", clear); el.removeEventListener("change", clear);
      if (el.id === jcFieldBannerFor) jcHideFieldBanner();
    };
    el.addEventListener("input", clear); el.addEventListener("change", clear);
  }
  const first = empty[0];
  jcShowFieldBanner(`Please fill in: ${first.label}` + (empty.length > 1 ? ` (and ${empty.length - 1} more)` : ""), first.el.id);
  first.el.scrollIntoView({ block: "center" });
  first.el.focus({ preventScroll: true });
  return false;
}
var jcFieldBannerTimer = null, jcFieldBannerFor = "";
function jcShowFieldBanner(text, fieldId) {
  let bar = document.getElementById("jc-field-banner");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "jc-field-banner";
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:50%;top:calc(12px + env(safe-area-inset-top,0px));z-index:100000;box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);padding:12px 18px;border-radius:10px;border:1px solid #f0b429;background:#fff7e0;color:#5c3b00;font:600 13px/1.4 system-ui,sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.18);pointer-events:none;transition:transform .25s ease,opacity .25s ease;opacity:0;transform:translate(-50%,-140%)";
    document.body.appendChild(bar);
    bar.getBoundingClientRect();
  }
  jcFieldBannerFor = fieldId;
  bar.textContent = "⚠ " + text;
  bar.style.opacity = "1"; bar.style.transform = "translate(-50%,0)";
  clearTimeout(jcFieldBannerTimer);
  jcFieldBannerTimer = setTimeout(jcHideFieldBanner, 5000);
}
function jcHideFieldBanner() {
  const bar = document.getElementById("jc-field-banner");
  if (bar) { bar.style.opacity = "0"; bar.style.transform = "translate(-50%,-140%)"; }
}
// Required fields for each form handled by wire().
function jcRequiredFor(formId) {
  if (formId === "#login-form") return [["email", "Email address"], ["password", "Password"]];
  if (formId === "#password-recovery-form") return [["jc-recovery-password", "New password"], ["jc-recovery-password-confirm", "Confirm new password"]];
  if (formId !== "#signup-form" && formId !== "#cp-form") return [];
  const p = formId === "#signup-form" ? "su" : "cp";
  const list = [[`${p}-name`, "Full name"]];
  if (p === "su") list.push(["su-email", "Email address"], ["su-password", "Password"], ["su-password-confirm", "Confirm password"]);
  if (document.getElementById(`${p}-role`)?.value === "lawyer") list.push([`${p}-lawyer-bar-council`, "Bar Council name"], [`${p}-lawyer-enrollment-id`, "Bar enrollment number"], [`${p}-lawyer-credential-file`, "Bar Council credential photo"]);
  if (p === "su") list.push(["su-terms", "Terms & Conditions agreement"]);
  return list;
}
function wire(formId, msgId, btnId, run) {
  document.addEventListener("submit", async (e) => {
    if (!e.target.matches(formId)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!jcRequireFields(jcRequiredFor(formId))) return; const msg = $(msgId), btn = $(btnId);
    msg.textContent = ""; msg.style.color = ""; btn.disabled = true;
    try { await run(msg); } catch (err) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err); }
    finally { btn.disabled = false; }
  }, true);
}
function jcMountVisibleAuthCaptcha() {
  requestAnimationFrame(() => {
    const root = document.getElementById("v-auth");
    if (!root || root.style.display === "none" || root.getClientRects().length === 0) return;
    const face = root.querySelector("[data-auth-face]:not([inert])");
    const containerId = face?.dataset.authFace === "signup" ? "jc-signup-turnstile" : "jc-login-turnstile";
    const container = document.getElementById(containerId);
    if (!container || container.dataset.authCaptchaMounted === "true") return;
    container.dataset.authCaptchaMounted = "true";
    mountAuthCaptcha(containerId).catch((error) => {
      container.dataset.authCaptchaMounted = "false";
      container.textContent = error.message || "The security check could not load. Refresh the page and try again.";
    });
  });
}
wire("#login-form", "#form-msg", "#submit-btn", async () => {
  const captchaToken = await getAuthCaptchaToken("jc-login-turnstile");
  try {
    jcApplyRememberChoice();
    const { data, error } = await sb.auth.signInWithPassword({
      email: $("#email").value.trim(),
      password: $("#password").value,
      options: { captchaToken },
    });
    if (error) throw error; session = data.session;
    if (jcMfaPending()) { jcRequireOtp(); return; }
    const registrationReturn = sessionStorage.getItem("jc_registration_return");
    if (registrationReturn) sessionStorage.removeItem("jc_registration_return");
    const pending = jcTakePendingPanel(); jcNavigate(registrationReturn || (pending ? "/" + pending : "/dashboard"), { replace: true });
  } finally {
    resetAuthCaptcha("jc-login-turnstile");
  }
});
// ======== Second factor (OTP) ========
// True while an account with a verified factor holds only a password/OAuth (aal1) session.
function jcMfaPending() {
  if (!session?.user?.factors?.some((f) => f.status === "verified")) return false;
  try {
    const part = session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)).aal !== "aal2";
  } catch { return true; }
}
var jcOtpSending = null;
async function jcSendOtpChallenge() {
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) throw error;
  const factor = (data?.totp || []).concat(data?.phone || []).find((f) => f.status === "verified");
  if (!factor) return false;
  const { data: challenge, error: challengeError } = await sb.auth.mfa.challenge({ factorId: factor.id });
  if (challengeError) throw challengeError;
  jcOtpPendingFactorId = factor.id;
  jcOtpPendingChallengeId = challenge.id;
  jcShowOtpSection();
  jcOtpStartCooldown(30);
  return true;
}
function jcRequireOtp() {
  jcShowOtpSection();
  if (jcOtpPendingChallengeId || jcOtpSending) return;
  // Deferred so no auth call runs inside the onAuthStateChange callback.
  jcOtpSending = new Promise((done) => setTimeout(done, 0)).then(jcSendOtpChallenge)
    .catch((err) => { const msg = $("#jc-otp-msg"); if (msg) msg.textContent = jcErrMsg(err); })
    .finally(() => { jcOtpSending = null; });
}
function jcCompleteLoginNavigation() {
  const registrationReturn = sessionStorage.getItem("jc_registration_return");
  if (registrationReturn) sessionStorage.removeItem("jc_registration_return");
  const pending = jcTakePendingPanel();
  jcNavigate(registrationReturn || (pending ? "/" + pending : "/dashboard"), { replace: true });
}
var jcOtpResendTimer = null;
var jcOtpPendingFactorId = null;
var jcOtpPendingChallengeId = null;
function jcOtpStartCooldown(seconds) {
  const btn = $("#jc-otp-resend-btn");
  if (!btn) return;
  let remaining = seconds;
  btn.disabled = true;
  const base = "Resend OTP";
  btn.textContent = `${base} (${remaining}s)`;
  clearInterval(jcOtpResendTimer);
  jcOtpResendTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(jcOtpResendTimer);
      btn.disabled = false;
      btn.textContent = base;
    } else {
      btn.textContent = `${base} (${remaining}s)`;
    }
  }, 1e3);
}
function jcShowOtpSection() {
  $("#jc-otp-section")?.classList.add("jc-otp-visible");
  $("#jc-otp-code")?.focus();
}
function jcHideOtpSection() {
  $("#jc-otp-section")?.classList.remove("jc-otp-visible");
  jcOtpPendingFactorId = null;
  jcOtpPendingChallengeId = null;
  clearInterval(jcOtpResendTimer);
  const btn = $("#jc-otp-resend-btn");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Resend OTP";
  }
  const code = $("#jc-otp-code");
  if (code) code.value = "";
  const msg = $("#jc-otp-msg");
  if (msg) {
    msg.textContent = "";
    msg.style.color = "";
  }
}
$("#jc-otp-verify-btn")?.addEventListener("click", async () => {
  const btn = $("#jc-otp-verify-btn"), msg = $("#jc-otp-msg"), code = $("#jc-otp-code")?.value.trim();
  msg.textContent = "";
  msg.style.color = "";
  if (!code || code.length !== 6) {
    msg.style.color = "var(--danger)";
    msg.textContent = "Enter the 6-digit code.";
    return;
  }
  if (!jcOtpPendingFactorId || !jcOtpPendingChallengeId) {
    msg.style.color = "var(--danger)";
    msg.textContent = "This verification session expired. Please sign in again.";
    return;
  }
  btn.disabled = true;
  try {
    const { error } = await sb.auth.mfa.verify({
      factorId: jcOtpPendingFactorId,
      challengeId: jcOtpPendingChallengeId,
      code
    });
    if (error) throw error;
    session = (await sb.auth.getSession()).data.session;
    jcHideOtpSection();
    jcCompleteLoginNavigation();
  } catch (err) {
    msg.style.color = "var(--danger)";
    msg.textContent = jcErrMsg(err);
  } finally {
    btn.disabled = false;
  }
});
$("#jc-otp-resend-btn")?.addEventListener("click", async () => {
  const msg = $("#jc-otp-msg");
  if (!jcOtpPendingFactorId) return;
  msg.textContent = "";
  msg.style.color = "";
  try {
    const { data: challenge, error } = await sb.auth.mfa.challenge({ factorId: jcOtpPendingFactorId });
    if (error) throw error;
    jcOtpPendingChallengeId = challenge.id;
    msg.style.color = "var(--ok)";
    msg.textContent = "A new code has been sent.";
    jcOtpStartCooldown(30);
  } catch (err) {
    msg.style.color = "var(--danger)";
    msg.textContent = jcErrMsg(err);
  }
});
async function jcReturnToLoginView() {
  // A half-finished (password only) session must not survive leaving the OTP step.
  if (jcMfaPending()) { await sb.auth.signOut({ scope: "local" }); session = null; }
  jcHideOtpSection();
  const recoveryForm = $("#password-recovery-form");
  if (recoveryForm) recoveryForm.style.display = "none";
  const loginForm = $("#login-form");
  if (loginForm) loginForm.style.display = "";
  jcRecoveryActive = false;
  jcNavigate("/login");
}
$("#jc-back-to-login")?.addEventListener("click", jcReturnToLoginView);
$("#jc-back-to-login-recovery")?.addEventListener("click", jcReturnToLoginView);
$("#jc-reset-password-request")?.addEventListener("click", async (event) => {
  const button = event.currentTarget, msg = $("#form-msg"), email = $("#email").value.trim();
  msg.textContent = ""; msg.style.color = "";
  if (!jcRequireFields([["email", "Email address"]])) return;
  if (!email || !$("#email").checkValidity()) {
    msg.style.color = "var(--danger)"; msg.textContent = "Enter a valid email address first."; $("#email").focus(); return;
  }
  button.disabled = true;
  let captchaToken;
  try {
    captchaToken = await getAuthCaptchaToken("jc-login-turnstile");
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: JC_PUBLIC_ORIGIN + "/login?mode=recovery",
      captchaToken,
    });
    if (error) throw error;
    msg.style.color = "var(--ok)";
    msg.textContent = "If an account uses this email, a password reset link will arrive shortly.";
  } catch (error) {
    msg.style.color = "var(--danger)"; msg.textContent = error.message || "Could not send a reset link. Please try again.";
  } finally {
    if (captchaToken) resetAuthCaptcha("jc-login-turnstile");
    button.disabled = false;
  }
});
wire("#password-recovery-form", "#jc-recovery-msg", "#jc-recovery-btn", async (msg) => {
  const password = $("#jc-recovery-password").value;
  if (password !== $("#jc-recovery-password-confirm").value) throw new Error("The passwords do not match.");
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
  msg.style.color = "var(--ok)"; msg.textContent = "Password updated. Taking you to your workspace…";
  jcRecoveryActive = false;
  setTimeout(() => jcNavigate("/dashboard", { replace: true }), 800);
});
document.addEventListener("click", async (event) => {
  const routeLink = event.target.closest("[data-auth-route-link]");
  if (routeLink) {
    event.preventDefault(); jcRecoveryActive = false;
    jcNavigate("/" + routeLink.dataset.authRouteLink); return;
  }
  const oauthButton = event.target.closest("[data-oauth-provider]");
  if (oauthButton) await signInWithProvider(oauthButton.dataset.oauthProvider);
});
function jcPasswordStrength(pw) {
  const wrap = $("#su-pw-meter"), bar = $("#su-pw-meter-bar"), label = $("#su-pw-meter-label");
  if (!wrap) return;
  if (!pw) { wrap.style.display = "none"; return; }
  wrap.style.display = "";
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  const levels = [
    { pct: 20, color: "#ef4444", text: "Very weak" },
    { pct: 40, color: "#f97316", text: "Weak" },
    { pct: 60, color: "#eab308", text: "Fair" },
    { pct: 80, color: "#22c55e", text: "Good" },
    { pct: 100, color: "#16a34a", text: "Strong" },
  ];
  const lvl = levels[Math.max(0, Math.min(score, 5) - 1)] || levels[0];
  bar.style.width = lvl.pct + "%"; bar.style.background = lvl.color;
  label.textContent = lvl.text + (pw.length < 8 ? " — use at least 8 characters" : "");
}
async function jcUploadAvatar(userId) {
  const file = $("#su-photo-file")?.files?.[0];
  if (!file) return null;
  const path = `${userId}/${Date.now()}-${file.name}`;
  const up = await sb.storage.from("student-photos").upload(path, file, { upsert: true });
  if (up.error) return null;
  return sb.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
}
// ---- Shared file-size/type limits for assignment uploads and profile photos ----
// Documents (PDF / Word / plain text): 10MB. Images: 5MB.
const JC_DOC_MAX_BYTES = 10 * 1024 * 1024;
const JC_IMG_MAX_BYTES = 5 * 1024 * 1024;
const JC_DOC_MIME_TYPES = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain"];
function jcValidateUploadFile(file, docMaxBytesOverride) {
  if (!file) return "Please choose a file.";
  const isImage = file.type.startsWith("image/");
  if (isImage) return file.size > JC_IMG_MAX_BYTES ? "Images must be 5MB or smaller." : null;
  if (!JC_DOC_MIME_TYPES.includes(file.type)) return "Only PDF, Word (.doc/.docx), plain text, or image files are allowed.";
  const docMax = docMaxBytesOverride || JC_DOC_MAX_BYTES;
  return file.size > docMax ? `PDF/Word/text files must be ${(docMax / (1024 * 1024)).toFixed(0)}MB or smaller.` : null;
}
function jcWaLink(number, text) {
  if (!number) return "";
  const digits = String(number).replace(/[^\d]/g, "");
  if (!digits) return "";
  return `https://wa.me/${digits}${text ? "?text=" + encodeURIComponent(text) : ""}`;
}
async function saveMyProfile() {
  const user = session?.user; if (!user) return;
  const msg = $("#pe-msg"); if (msg) { msg.style.color = ""; msg.textContent = ""; }
  const name = val("pe-name");
  if (!jcRequireFields([["pe-name", "Full name"]])) { return; }
  const cnic = val("pe-cnic");
  if (cnic && !jcCnicValid(cnic)) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Please enter CNIC as XXXXX-XXXXXXX-X."; } return; }
  const patch = { full_name: name, whatsapp_number: val("pe-whatsapp") || null, cnic: cnic || null, fathers_name: val("pe-fathers-name") || null, student_id_number: val("pe-student-id") || null, default_event_category: val("pe-event-category") || null };
  const isStudent = $("#pe-student-block") && $("#pe-student-block").style.display !== "none";
  if (isStudent) {
    const institutionId = $("#pe-institution-id")?.value || "";
    const institutionNew = $("#pe-institution-new")?.value.trim() || "";
    patch.institution_id = institutionId || null;
    patch.institution_pending_name = institutionNew || null;
  }
  const file = $("#pe-photo-file")?.files?.[0];
  if (file) {
    const err = jcValidateUploadFile(file);
    if (err || !file.type.startsWith("image/")) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = err || "Profile photo must be an image."; } return; }
    const path = `${user.id}/${Date.now()}-${file.name}`;
    const up = await supabase.storage.from("student-photos").upload(path, file, { upsert: true });
    if (up.error) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(up.error); } return; }
    patch.avatar_url = supabase.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
  }
  if (isStudent) {
    const cardFile = $("#pe-student-card-file")?.files?.[0];
    if (cardFile) {
      const err = jcValidateUploadFile(cardFile);
      if (err || !cardFile.type.startsWith("image/")) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = err || "Student card photo must be an image."; } return; }
      const path = `${user.id}/student-card-${Date.now()}-${cardFile.name}`;
      const up = await supabase.storage.from("student-photos").upload(path, cardFile, { upsert: true });
      if (up.error) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(up.error); } return; }
      patch.student_card_url = supabase.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
    }
  }
  const r = await supabase.from("profiles").update(patch).eq("id", user.id);
  if (r.error) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(r.error); } return; }
  if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Profile saved."; }
  loadDash();
}
// ---- CNIC format validation (signup) ----
function jcCnicFormat(raw) {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 13);
  let out = digits.slice(0, 5);
  if (digits.length > 5) out += "-" + digits.slice(5, 12);
  if (digits.length > 12) out += "-" + digits.slice(12, 13);
  return out;
}
function jcCnicValid(v) { return /^\d{5}-\d{7}-\d$/.test(v || ""); }
$("#pe-cnic")?.addEventListener("input", (e) => { e.target.value = jcCnicFormat(e.target.value); });
// ---- Institution search (My Profile — ongoing edit, same pattern as signup/complete-profile) ----
// ---- Institution dropdown: signup (su), complete-profile (cp) and My Profile (pe) ----
// Delegated on document because the My Profile form is rendered after load.
const jcInstSeq = {};
let jcInstCache = null;
async function jcInstShow(prefix, fresh) {
  const input = $(`#${prefix}-institution-search`), box = $(`#${prefix}-institution-results`);
  if (!input || !box) return;
  const seq = jcInstSeq[prefix] = (jcInstSeq[prefix] || 0) + 1;
  if (prefix === "pe") box.style.position = "relative";
  // Above the next field; the auth card is light, so override the dark fallback colours.
  else Object.assign(box.style, { zIndex: "40", background: "#fff", color: "#17211d" });
  const note = (text) => { box.innerHTML = `<div class="su-inst-result-item" style="color:var(--muted)">${text}</div>`; box.style.display = ""; };
  if (fresh || !jcInstCache) {
    if (!jcInstCache) note("Loading institutions…");
    const { data, error } = await sb.from("institutions").select("id,name,short_name,city").order("name").limit(1000);
    if (seq !== jcInstSeq[prefix]) return;
    if (error) return note("Could not load the list. Tap the field to try again.");
    jcInstCache = data || [];
  }
  // A selected value shows the whole list again; typed text filters it.
  const q = $(`#${prefix}-institution-id`)?.value ? "" : input.value.trim().toLowerCase();
  const rows = jcInstCache.filter(i => !q || [i.name, i.short_name, i.city].some(v => String(v || "").toLowerCase().includes(q)));
  if (!rows.length) return note("No match — try “+ My institution isn’t listed” below.");
  box.innerHTML = rows.map(i => `<div class="su-inst-result-item" data-id="${esc(i.id)}" data-name="${esc(i.name)}">${esc(i.name)}${i.short_name ? ` (${esc(i.short_name)})` : ""}${i.city ? `<div class="su-inst-result-sub">${esc(i.city)}</div>` : ""}</div>`).join("");
  box.style.display = "";
}
function jcInstHide(prefix) {
  jcInstSeq[prefix] = (jcInstSeq[prefix] || 0) + 1;
  const box = $(`#${prefix}-institution-results`); if (box) box.style.display = "none";
}
const jcInstPrefix = (el, part) => el?.id?.match(new RegExp(`^(su|cp|pe)-institution-${part}$`))?.[1];
document.addEventListener("focusin", (e) => {
  const p = jcInstPrefix(e.target, "search"); if (p) jcInstShow(p, true);
});
document.addEventListener("input", (e) => {
  const p = jcInstPrefix(e.target, "search"); if (!p) return;
  const id = $(`#${p}-institution-id`); if (id) id.value = "";
  jcInstShow(p, false);
});
document.addEventListener("keydown", (e) => {
  const p = jcInstPrefix(e.target, "search"); if (p && (e.key === "Escape" || e.key === "Tab")) jcInstHide(p);
});
document.addEventListener("click", (e) => {
  const item = e.target.closest(".su-inst-result-item[data-id]");
  const picked = item && jcInstPrefix(item.parentElement, "results");
  if (picked) {
    $(`#${picked}-institution-id`).value = item.dataset.id;
    $(`#${picked}-institution-search`).value = item.dataset.name;
    const sel = $(`#${picked}-institution-selected`);
    if (sel) { sel.textContent = "Selected: " + item.dataset.name; sel.style.display = ""; }
    jcInstHide(picked);
    const grp = $(`#${picked}-institution-new-group`); if (grp) grp.style.display = "none";
    const newInput = $(`#${picked}-institution-new`); if (newInput) newInput.value = "";
    return;
  }
  // Re-open when the field is already focused.
  const p = jcInstPrefix(e.target, "search");
  if (p) { const box = $(`#${p}-institution-results`); if (box?.style.display === "none") jcInstShow(p, false); }
  ["su", "cp", "pe"].forEach(k => {
    if (k !== p && !e.target.closest(`#${k}-institution-results`)) jcInstHide(k);
  });
  const t = jcInstPrefix(e.target.closest("[id$='-institution-add-toggle']"), "add-toggle");
  if (!t) return;
  const grp = $(`#${t}-institution-new-group`); if (!grp) return;
  const show = grp.style.display === "none";
  grp.style.display = show ? "" : "none";
  if (show) {
    $(`#${t}-institution-id`).value = "";
    $(`#${t}-institution-search`).value = "";
    const sel = $(`#${t}-institution-selected`); if (sel) sel.style.display = "none";
  }
});
$("#su-cnic")?.addEventListener("input", (e) => { e.target.value = jcCnicFormat(e.target.value); });
$("#su-cnic")?.addEventListener("blur", (e) => {
  const note = $("#su-cnic-note");
  const v = e.target.value.trim();
  if (note) note.style.display = (v && !jcCnicValid(v)) ? "" : "none";
});

// ---- Institution search (signup, student card) ----

// ---- Lawyer credential upload (shared by the signup form "su-*" and the ----
// post-OAuth "Complete your profile" form "cp-*"). The live camera-capture / blink
// liveness check has been removed; lawyer accounts now verify by uploading a clear
// photo of their Bar Council credential, same as the student-card upload path.
function jcWireCredentialPreview(prefix) {
  const input = $(`#${prefix}-lawyer-credential-file`);
  const preview = $(`#${prefix}-lawyer-credential-preview`);
  const note = $(`#${prefix}-lawyer-credential-note`);
  input?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (note) note.style.display = "none";
    if (!file) { if (preview) preview.style.display = "none"; return; }
    const err = jcValidateUploadFile(file);
    if (err || !file.type.startsWith("image/")) {
      if (note) { note.style.display = ""; note.style.color = "var(--danger)"; note.textContent = err || "Credential photo must be an image."; }
      input.value = ""; if (preview) preview.style.display = "none"; return;
    }
    if (preview) { preview.src = URL.createObjectURL(file); preview.style.display = ""; }
  });
}
jcWireCredentialPreview("su");
jcWireCredentialPreview("cp");
async function jcSaveLawyerCredential(prefix, userId) {
  const file = $(`#${prefix}-lawyer-credential-file`)?.files?.[0];
  if (!file) return;
  const path = `${userId}/lawyer-credential-${Date.now()}-${file.name}`;
  const up = await sb.storage.from("student-photos").upload(path, file, { upsert: true });
  const credentialUrl = up.error ? null : sb.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
  await sb.from("identity_verifications").insert({
    user_id: userId, role: "lawyer", method: "document_upload",
    liveness_passed: null, blink_count: null, selfie_url: credentialUrl, status: "pending",
  });
}
function jcLawyerFieldsValid(prefix) {
  const bar = $(`#${prefix}-lawyer-bar-council`)?.value.trim();
  const enrollment = $(`#${prefix}-lawyer-enrollment-id`)?.value.trim();
  const file = $(`#${prefix}-lawyer-credential-file`)?.files?.[0];
  return Boolean(bar && enrollment && file);
}

wire("#signup-form", "#su-msg", "#su-btn", async (msg) => {
  if ($("#su-password").value !== $("#su-password-confirm").value) { msg.style.color = "var(--danger)"; msg.textContent = "The passwords do not match."; $("#su-password-confirm").focus(); return; }
  const role = val("su-role") || "student";
  const cnic = $("#su-cnic")?.value.trim() || "";
  if (cnic && !jcCnicValid(cnic)) { msg.style.color = "var(--danger)"; msg.textContent = "Please enter CNIC as XXXXX-XXXXXXX-X."; return; }
  const institutionId = $("#su-institution-id")?.value || "";
  const institutionNew = $("#su-institution-new")?.value.trim() || "";
  const studentCardFile = $("#su-student-card-file")?.files?.[0];
  if (studentCardFile) {
    const err = jcValidateUploadFile(studentCardFile);
    if (err || !studentCardFile.type.startsWith("image/")) { msg.style.color = "var(--danger)"; msg.textContent = err || "Student card photo must be an image."; return; }
  }
  if (role === "lawyer" && !jcLawyerFieldsValid("su")) {
    msg.style.color = "var(--danger)"; msg.textContent = "Please add your Bar Council name, enrollment number and a credential photo before creating a lawyer account."; return;
  }
  const captchaToken = await getAuthCaptchaToken("jc-signup-turnstile");
  const emailRedirectTo = JC_PUBLIC_ORIGIN + "/login";
  try {
    const { data, error } = await sb.auth.signUp({
      email: $("#su-email").value.trim(),
      password: $("#su-password").value,
      options: {
        emailRedirectTo,
        data: {
          full_name: $("#su-name").value.trim(),
          role,
          fathers_name: $("#su-fathers-name")?.value.trim() || "",
          cnic,
          whatsapp_number: $("#su-whatsapp")?.value.trim() || "",
          default_event_category: val("su-event-category") || "",
          institution_id: role === "student" ? institutionId : "",
          institution_pending_name: role === "student" ? institutionNew : "",
          student_id_number: role === "student" ? ($("#su-student-id")?.value.trim() || "") : "",
          lawyer_bar_council: role === "lawyer" ? ($("#su-lawyer-bar-council")?.value.trim() || "") : "",
          lawyer_enrollment_no: role === "lawyer" ? ($("#su-lawyer-enrollment-id")?.value.trim() || "") : "",
          manual_signup: "true",
        },
        captchaToken,
      },
    });
    if (error) throw error;
    if (data.session) {
      session = data.session;
      const avatarUrl = await jcUploadAvatar(data.user.id);
      const patch = {};
      if (avatarUrl) patch.avatar_url = avatarUrl;
      if (role === "student" && studentCardFile) {
        const path = `${data.user.id}/student-card-${Date.now()}-${studentCardFile.name}`;
        const up = await sb.storage.from("student-photos").upload(path, studentCardFile, { upsert: true });
        if (!up.error) patch.student_card_url = sb.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
      }
      if (role === "lawyer") await jcSaveLawyerCredential("su", data.user.id);
      if (Object.keys(patch).length) await sb.from("profiles").update(patch).eq("id", data.user.id);
      const pending = jcTakePendingPanel(); jcNavigate(pending ? "/" + pending : "/dashboard", { replace: true }); return;
    }
    msg.style.color = "var(--ok)"; msg.textContent = "Account created. Check your email to confirm, then sign in.";
  } finally {
    resetAuthCaptcha("jc-signup-turnstile");
  }
});
$("#su-role")?.addEventListener("change", (e) => {
  const note = $("#su-role-note");
  if (note) note.style.display = (e.target.value === "lawyer" || e.target.value === "teacher") ? "" : "none";
  const cnote = $("#su-role-note-client");
  if (cnote) cnote.style.display = (e.target.value === "client") ? "" : "none";
  const block = $("#su-student-block");
  if (block) block.style.display = (e.target.value === "student") ? "" : "none";
  const lawyerBlock = $("#su-lawyer-block");
  if (lawyerBlock) lawyerBlock.style.display = (e.target.value === "lawyer") ? "" : "none";
});

// OAuth buttons share this handler for sign-in and first-time account creation.
async function signInWithProvider(provider) {
  if (!['google', 'facebook', 'github'].includes(provider)) return;
  const registrationReturn = sessionStorage.getItem("jc_registration_return");
  if (registrationReturn) sessionStorage.removeItem("jc_registration_return");
  const pending = jcTakePendingPanel();
  jcApplyRememberChoice();
  const { error } = await sb.auth.signInWithOAuth({
    provider,
    options: { redirectTo: JC_PUBLIC_ORIGIN + (registrationReturn || "/" + (pending || "dashboard")) }
  });
  if (error) {
    const active = document.querySelector("#v-auth [data-auth-face]:not([inert])");
    const m = active?.querySelector(".auth-message") || $("#form-msg");
    if (m) { m.style.color = "var(--danger)"; m.textContent = error.message; }
  }
}

// ---- "Complete your profile" (post-Google/OAuth signup) ----
// A Google/Facebook/GitHub sign-up never collects role, father's name, CNIC, institution, student
// card or (for lawyers) the face-liveness check — only full name + avatar come from the provider.
// So every OAuth account is created with profiles.profile_completed = false (see handle_new_user),
// and route() below sends such a session here instead of the dashboard until this form is saved.
let jcProfileCompleted = null; // null = unknown/no session, true/false once loaded for the current session
async function jcLoadProfileCompletion() {
  if (!session) { jcProfileCompleted = null; return; }
  const { data } = await sb.from("profiles").select("profile_completed").eq("id", session.user.id).maybeSingle();
  jcProfileCompleted = data ? !!data.profile_completed : true;
}
async function jcOpenCompleteProfile() {
  if (!session) return;
  const { data: prof } = await sb.from("profiles").select("full_name, avatar_url, role").eq("id", session.user.id).maybeSingle();
  if ($("#cp-name")) $("#cp-name").value = prof?.full_name || session.user.user_metadata?.full_name || "";
  if (prof?.avatar_url) {
    const img = $("#cp-avatar-preview");
    if (img) { img.src = prof.avatar_url; img.style.display = ""; }
  }
  const role = prof?.role || "student";
  if ($("#cp-role")) $("#cp-role").value = role;
  $("#cp-role")?.dispatchEvent(new Event("change"));
}
$("#cp-role")?.addEventListener("change", (e) => {
  const block = $("#cp-student-block");
  if (block) block.style.display = (e.target.value === "student") ? "" : "none";
  const lawyerBlock = $("#cp-lawyer-block");
  if (lawyerBlock) lawyerBlock.style.display = (e.target.value === "lawyer") ? "" : "none";
});
$("#cp-cnic")?.addEventListener("input", (e) => { e.target.value = jcCnicFormat(e.target.value); });
$("#cp-cnic")?.addEventListener("blur", (e) => {
  const note = $("#cp-cnic-note");
  const v = e.target.value.trim();
  if (note) note.style.display = (v && !jcCnicValid(v)) ? "" : "none";
});
$("#cp-photo-file")?.addEventListener("change", (e) => {
  const file = e.target.files?.[0]; if (!file) return;
  const img = $("#cp-avatar-preview");
  if (img) { img.src = URL.createObjectURL(file); img.style.display = ""; }
});
wire("#cp-form", "#cp-msg", "#cp-btn", async (msg) => {
  const role = val("cp-role") || "student";
  const cnic = $("#cp-cnic")?.value.trim() || "";
  if (cnic && !jcCnicValid(cnic)) { msg.style.color = "var(--danger)"; msg.textContent = "Please enter CNIC as XXXXX-XXXXXXX-X."; return; }
  const institutionId = $("#cp-institution-id")?.value || "";
  const institutionNew = $("#cp-institution-new")?.value.trim() || "";
  const studentCardFile = $("#cp-student-card-file")?.files?.[0];
  if (studentCardFile) {
    const err = jcValidateUploadFile(studentCardFile);
    if (err || !studentCardFile.type.startsWith("image/")) { msg.style.color = "var(--danger)"; msg.textContent = err || "Student card photo must be an image."; return; }
  }
  if (role === "lawyer" && !jcLawyerFieldsValid("cp")) {
    msg.style.color = "var(--danger)"; msg.textContent = "Please add your Bar Council name, enrollment number and a credential photo before continuing."; return;
  }
  const userId = session.user.id;
  const patch = {
    full_name: $("#cp-name")?.value.trim() || null,
    fathers_name: $("#cp-fathers-name")?.value.trim() || null,
    cnic: cnic || null,
    whatsapp_number: $("#cp-whatsapp")?.value.trim() || null,
    role,
    default_event_category: val("cp-event-category") || null,
    institution_id: role === "student" ? (institutionId || null) : null,
    institution_pending_name: role === "student" ? (institutionNew || null) : null,
    student_id_number: role === "student" ? ($("#cp-student-id")?.value.trim() || null) : null,
    lawyer_bar_council: role === "lawyer" ? ($("#cp-lawyer-bar-council")?.value.trim() || "") : "",
    lawyer_enrollment_no: role === "lawyer" ? ($("#cp-lawyer-enrollment-id")?.value.trim() || "") : "",
    profile_completed: true,
  };
  const avatarFile = $("#cp-photo-file")?.files?.[0];
  if (avatarFile) {
    const err = jcValidateUploadFile(avatarFile);
    if (err || !avatarFile.type.startsWith("image/")) { msg.style.color = "var(--danger)"; msg.textContent = err || "Profile photo must be an image."; return; }
    const path = `${userId}/${Date.now()}-${avatarFile.name}`;
    const up = await sb.storage.from("student-photos").upload(path, avatarFile, { upsert: true });
    if (!up.error) patch.avatar_url = sb.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
  }
  if (role === "student" && studentCardFile) {
    const path = `${userId}/student-card-${Date.now()}-${studentCardFile.name}`;
    const up = await sb.storage.from("student-photos").upload(path, studentCardFile, { upsert: true });
    if (!up.error) patch.student_card_url = sb.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
  }
  if (role === "lawyer") await jcSaveLawyerCredential("cp", userId);
  const r = await sb.from("profiles").update(patch).eq("id", userId);
  if (r.error) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(r.error); return; }
  jcProfileCompleted = true;
  const pending = jcTakePendingPanel();
  jcNavigate(pending ? "/" + pending : "/dashboard", { replace: true });
});

// Records the Remember Me choice; when off, drops any session left in localStorage.
function jcApplyRememberChoice() {
  const box = document.getElementById("jc-remember");
  if (!box) return;
  const value = box.checked ? "1" : "0";
  localStorage.setItem("jc-remember", value);
  sessionStorage.setItem("jc-remember", value);
  if (!box.checked) Object.keys(localStorage).filter((k) => /^sb-.+-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k));
}
// Sign-up eye toggles, live password match, Remember Me and Back to Login.
document.querySelectorAll("[data-pw-toggle]").forEach((button) => button.addEventListener("click", () => {
  const input = document.getElementById(button.dataset.pwToggle);
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  button.setAttribute("aria-pressed", String(show));
  button.setAttribute("aria-label", show ? "Hide password" : "Show password");
}));
["su-password", "su-password-confirm"].forEach((id) => document.getElementById(id)?.addEventListener("input", () => {
  const a = $("#su-password").value, b = $("#su-password-confirm").value, note = $("#su-match");
  note.dataset.state = !b ? "" : a === b ? "match" : "mismatch";
  note.textContent = !b ? "" : a === b ? "✓ Passwords match." : "✗ Passwords do not match yet.";
}));
(function () {
  const box = document.getElementById("jc-remember");
  if (box) {
    box.checked = localStorage.getItem("jc-remember") !== "0";
    box.addEventListener("change", jcApplyRememberChoice);
  }
  document.getElementById("jc-auth-reset-view")?.addEventListener("click", () => {
    document.getElementById("login-form")?.reset();
    const msg = document.getElementById("form-msg"); if (msg) msg.textContent = "";
    if (box) box.checked = localStorage.getItem("jc-remember") !== "0";
  });
})();

// Step 4: Terms & Conditions — "Create account" stays disabled until the box is checked.
// Terms are checked on submit (jcRequiredFor), so "Create account" stays clickable.
if (document.getElementById("su-btn")) document.getElementById("su-btn").disabled = false;

// ======== Phase 2: Cases + Tasks + Notes ========
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Same cross-scope issue as `supabase` above: loadNotifications() (a classic, non-module
// <script>) calls esc(...), but a module's top-level `const` is never visible to classic
// scripts or attached to window automatically — without this it throws "esc is not defined".
window.esc = esc;
export const val = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ""; };
export const dim = (t) => `<div class="state-msg" style="padding:10px 0;text-align:left">${t}</div>`;
const fmtDate = (d) => { if(!d) return "—"; const dt = new Date(d+"T00:00:00"); if(isNaN(dt)) return esc(d); return dt.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}); };
// Time comes back from Supabase as "HH:MM:SS" (or null if never set) — shown as "time not set"
// rather than silently hidden, since "no hearing time entered yet" is useful to know at a glance.
const fmtTime = (t) => { if (!t) return "time not set"; const [h,m] = t.split(":"); const d = new Date(); d.setHours(+h, +m||0); return d.toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"}); };
const fmtDateTime = (date, time) => time ? `${fmtDate(date)} · ${fmtTime(time)}` : fmtDate(date);

async function loadStats() {
  const today = new Date().toISOString().slice(0, 10);
  const [c, h, t] = await Promise.all([
    supabase.from("cases").select("*", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("case_hearings").select("*", { count: "exact", head: true }).gte("next_hearing_date", today),
    supabase.from("tasks").select("*", { count: "exact", head: true }).eq("status", "pending")]);
  $("#stat-cases").textContent = c.error ? "—" : c.count;
  $("#stat-hearings").textContent = h.error ? "—" : h.count;
  $("#stat-tasks").textContent = t.error ? "—" : t.count;
  loadDashHearings();
  loadOverviewSummary();
}
async function loadOverviewSummary() {
  const box = $("#dash-today-summary"); if (!box) return;
  const today = new Date().toISOString().slice(0, 10);
  const [tasksR, notesR, unreadR] = await Promise.all([
    supabase.from("tasks").select("id,title,due_date,priority,status").eq("status", "pending").order("due_date", { ascending: true, nullsFirst: false }).limit(5),
    supabase.from("notes").select("id,title,updated_at").order("updated_at", { ascending: false }).limit(3),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("is_read", false),
  ]);
  const tasks = tasksR.data || [], notes = notesR.data || [];
  const overdue = tasks.filter(t => t.due_date && t.due_date < today).length;
  const dueToday = tasks.filter(t => t.due_date === today).length;
  const unread = unreadR.count || 0;
  box.innerHTML = `
    <div style="display:flex;gap:10px;margin-bottom:10px;flex-wrap:wrap">
      <span class="plan-tag" style="${overdue ? 'background:var(--danger);color:#fff' : ''}">${overdue} overdue</span>
      <span class="plan-tag">${dueToday} due today</span>
      <span class="plan-tag" style="cursor:pointer" onclick="toggleNotifMenu()">${unread} unread alerts</span>
    </div>
    <div style="font-size:11.5px;font-weight:600;color:var(--muted);margin:6px 0 2px">Tasks</div>
    ${tasks.length ? tasks.map(t => `<div class="hearing-row"><div><div class="t">${esc(t.title)}</div><div class="d">${t.due_date ? fmtDate(t.due_date) : "No due date"} · ${esc(t.priority)}</div></div></div>`).join("") : `<div class="empty-box">No pending tasks.</div>`}
    <div style="font-size:11.5px;font-weight:600;color:var(--muted);margin:10px 0 2px">Recent notes</div>
    ${notes.length ? notes.map(n => `<div class="hearing-row"><div><div class="t">${esc(n.title || "Untitled note")}</div></div></div>`).join("") : `<div class="empty-box">No notes yet.</div>`}
  `;
}
async function loadDashHearings() {
  const box = $("#dash-hearings"); if (!box) return;
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase.from("case_hearings")
    .select("id, hearing_date, hearing_time, purpose, case_id, cases(title)")
    .gte("hearing_date", today).order("hearing_date", { ascending: true }).order("hearing_time", { ascending: true, nullsFirst: false }).limit(8);
  if (error) { box.innerHTML = dim("Cannot load hearings: " + jcErrMsg(error)); return; }
  box.innerHTML = data.length ? data.map(x => `<div class="hearing-row"><div><div class="t">${esc(x.purpose || "Hearing")}</div><div class="d">${fmtDateTime(x.hearing_date, x.hearing_time)}</div></div><a href="#dashboard" data-open-from-dash="${x.case_id}">${esc(x.cases?.title || "")}</a></div>`).join("") : `<div class="empty-box">No upcoming hearings.</div>`;
}
let panelsReady = false;
function initPanels() {
  if (panelsReady) return; panelsReady = true;
  const content = $("#content");
  [...content.children].forEach(el => el?.classList?.add("jc-ov"));
  const mk = (id, html) => { const d = document.createElement("div"); d.id = id; d.className = "jc-panel"; d.style.display = "none"; d.innerHTML = html; content.appendChild(d); };
  const inp = (id, ph, type) => `<input class="input" id="${id}" type="${type||'text'}" placeholder="${ph}">`;

  mk("pn-cases", `
   <div class="panel-head"><div><h2>My Cases</h2><p class="panel-sub">Matters you are currently handling.</p></div><button class="btn btn-primary btn-sm" data-act="toggle-case-form"><span class="ic ic-sm ic-plus"></span>New case</button></div>
   <div class="card form-card" id="case-form" style="display:none">
    <div class="fc-head"><h3 id="cf-form-title">New case</h3><button class="btn-icon" data-act="toggle-case-form"><span class="ic ic-sm ic-x"></span></button></div>
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Case title *</label>${inp("cf-title","e.g. State v. Imran Khan")}</div>
      <div class="field-group"><label class="field-label">Ref / case no.</label>${inp("cf-ref","e.g. FIR 221/2026")}</div>
      <div class="field-group"><label class="field-label">Type</label>${inp("cf-type","e.g. Criminal")}</div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Court</label>${inp("cf-court","e.g. Sessions Court, Lahore")}</div>
      <div class="field-group"><label class="field-label">Filing date</label>${inp("cf-date","","date")}</div>
      <div class="field-group"><label class="field-label">Status</label><select class="input" id="cf-status"><option>open</option><option>pending</option><option>closed</option><option>archived</option></select></div>
    </div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="save-case">Save case</button><span id="cf-msg" class="field-msg"></span></div>
   </div>
   <div id="case-detail" style="display:none"></div>
   <div class="toolbar-row">
     <div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="case-search" placeholder="Search cases…"></div>
     <select class="input" id="case-filter-status" style="width:auto"><option value="">All statuses</option><option>open</option><option>pending</option><option>closed</option><option>archived</option></select>
   </div>
   <div class="card"><div class="table-scroll"><div id="cases-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-succession", `
   <div class="panel-head"><div><h2>Succession / Inheritance</h2><p class="panel-sub">Intestate and testate succession cases — heirs, estate and calculation worksheets are added to each case in later steps.</p></div><button class="btn btn-primary btn-sm" data-act="toggle-succession-form"><span class="ic ic-sm ic-plus"></span>New case</button></div>
   <div class="card form-card" id="succession-form" style="display:none">
    <div class="fc-head"><h3>New succession case</h3><button class="btn-icon" data-act="toggle-succession-form"><span class="ic ic-sm ic-x"></span></button></div>
    <div class="field-row" style="grid-template-columns:1fr 1fr">
      <div class="field-group"><label class="field-label">Entry type *</label><select class="input" id="scf-entry-type">
        <option value="intestate">Intestate</option><option value="testate">Testate</option><option value="will_dispute">Will dispute</option><option value="certificate_probate">Certificate / probate</option><option value="estate_administration">Estate administration</option>
      </select></div>
      <div class="field-group"><label class="field-label">Personal law</label><select class="input" id="scf-personal-law">
        <option value="unverified">Unverified / not yet confirmed</option><option value="muslim">Muslim</option><option value="christian">Christian</option><option value="hindu">Hindu</option><option value="sikh">Sikh</option><option value="other">Other</option>
      </select></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Deceased's name</label>${inp("scf-deceased","e.g. Muhammad Aslam")}</div>
      <div class="field-group"><label class="field-label">Date of death</label>${inp("scf-dod","","date")}</div>
      <div class="field-group"><label class="field-label">Marital status</label>${inp("scf-marital","e.g. Widowed")}</div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Place of death</label>${inp("scf-place","")}</div>
      <div class="field-group"><label class="field-label">Domicile</label>${inp("scf-domicile","")}</div>
      <div class="field-group"><label class="field-label">Province</label>${inp("scf-province","")}</div>
    </div>
    <div class="field-group" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="scf-has-will" style="width:auto"><label class="field-label" style="margin:0" for="scf-has-will">A will exists for this case</label></div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="save-succession-case">Save case</button><span id="scf-msg" class="field-msg"></span></div>
   </div>
   <div id="succession-detail" style="display:none"></div>
   <div class="toolbar-row">
     <div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="succession-search" placeholder="Search by deceased's name…"></div>
     <select class="input" id="succession-filter-status" style="width:auto"><option value="">All statuses</option><option value="draft">Draft</option><option value="facts_incomplete">Facts incomplete</option><option value="ready_for_calculation">Ready for calculation</option><option value="calculated">Calculated</option><option value="blocked_unverified">Blocked — unverified</option><option value="reviewed">Reviewed</option></select>
   </div>
   <div class="card"><div class="table-scroll"><div id="succession-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-parties", `
   <div class="panel-head"><div><h2>Parties <span class="ur-label">فریقین</span></h2><p class="panel-sub">One directory of every client, opposing party and witness, shared across all cases — add someone once here instead of retyping them into every matter they're involved in.</p></div><button class="btn btn-primary btn-sm" data-act="toggle-party-form"><span class="ic ic-sm ic-plus"></span>New party <span class="ur-label">نیا فریق</span></button></div>
   <div class="card form-card" id="party-form" style="display:none">
    <div class="fc-head"><h3>New party</h3><button class="btn-icon" data-act="toggle-party-form"><span class="ic ic-sm ic-x"></span></button></div>
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Full name *</label>${inp("pf-name","e.g. Imran Khan")}</div>
      <div class="field-group"><label class="field-label">CNIC</label>${inp("pf-cnic","XXXXX-XXXXXXX-X")}</div>
      <div class="field-group"><label class="field-label">Type</label><select class="input" id="pf-type"><option value="individual">Individual</option><option value="organization">Organization</option><option value="government">Government</option></select></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr 2fr">
      <div class="field-group"><label class="field-label">Phone</label>${inp("pf-phone","03xx-xxxxxxx")}</div>
      <div class="field-group"><label class="field-label">Email</label>${inp("pf-email","name@example.com","email")}</div>
      <div class="field-group"><label class="field-label">Address</label>${inp("pf-address","")}</div>
    </div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="dir-save-party">Save party</button><span id="pf-msg" class="field-msg"></span></div>
   </div>
   <div class="toolbar-row"><div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="party-search" placeholder="Search parties…"></div>
     <select class="input" id="party-filter-type" style="width:auto"><option value="">All types</option><option value="individual">Individual</option><option value="organization">Organization</option><option value="government">Government</option></select>
   </div>
   <div class="card"><div class="table-scroll"><div id="parties-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-schedule", `
   <div class="panel-head"><div><h2>Daily Schedule <span class="ur-label">یومیہ شیڈول</span></h2><p class="panel-sub">Every hearing across every case, by date — live across every device signed into this firm.</p></div></div>
   <div class="toolbar-row">
     <button class="btn btn-sm" data-act="sched-prev">‹ Prev</button>
     <input class="input" id="sched-date" type="date" style="width:auto">
     <button class="btn btn-sm" data-act="sched-today">Today <span class="ur-label">آج</span></button>
     <button class="btn btn-sm" data-act="sched-next">Next ›</button>
   </div>
   <div class="card"><div class="table-scroll"><div id="schedule-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-mycase", `
   <div class="panel-head"><div><h2>My Case</h2><p class="panel-sub">Read-only — shared by your lawyer. Linked case, hearings, documents and invoices.</p></div></div>
   <div id="mycase-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-batches", `
   <div class="panel-head"><div><h2>My Batches</h2><p class="panel-sub">Batches and enrollment you coordinate — course-building and Site Settings stay with Admin/Teacher.</p></div></div>
   <div id="batches-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-modqueue", `
   <div class="panel-head"><div><h2>Moderation Queue</h2><p class="panel-sub">Legal Library translations and course reviews waiting for a content-quality decision.</p></div></div>
   <h3 style="font-size:14px;margin:4px 0 6px">Legal Library — needs review</h3>
   <div class="card"><div class="table-scroll"><div id="modq-library-list"><div class="state-msg">Loading…</div></div></div></div>
   <h3 style="font-size:14px;margin:18px 0 6px">Course reviews — flagged</h3>
   <div class="card"><div class="table-scroll"><div id="modq-reviews-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-ingest", `
   <div class="panel-head"><div><h2>AI Ingestion Hub <span class="ur-label">اے آئی نوٹس ہب</span></h2><p class="panel-sub">Paste or dictate a raw note — the AI pulls out the case, hearing date and parties. Nothing is saved until you review and apply it.</p></div></div>
   <div class="card form-card">
    <div class="field-group"><label class="field-label">Note (Urdu, English, or mixed) <span class="ur-label">نوٹ لکھیں یا بولیں</span></label><textarea class="input" id="ingest-text" data-mic="1" rows="6" placeholder="e.g. Aaj Sessions Court mein State v. Imran Khan ki sunwai hui, agli date 14 December hai, muddai Ahmed Raza se baat hui…"></textarea></div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="ingest-parse">Parse with AI <span class="ur-label">تجزیہ کریں</span></button><span id="ingest-msg" class="field-msg"></span></div>
   </div>
   <div id="ingest-result"></div>
   <div class="card"><div class="fc-head"><h3 style="margin:0">Recent ingestions <span class="ur-label">حالیہ نوٹس</span></h3></div><div class="table-scroll"><div id="ingest-history"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-tasks", `
   <div class="panel-head"><div><h2>Tasks</h2><p class="panel-sub">Things to do, with or without a linked case.</p></div></div>
   <div class="card form-card">
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr 1fr auto">
      <div class="field-group" style="margin-bottom:0">${inp("tf-title","New task *")}</div>
      <div class="field-group" style="margin-bottom:0">${inp("tf-due","Due","date")}</div>
      <div class="field-group" style="margin-bottom:0"><select class="input" id="tf-pri"><option>low</option><option selected>normal</option><option>high</option></select></div>
      <div class="field-group" style="margin-bottom:0"><select class="input" id="tf-case"><option value="">No case</option></select></div>
      <button class="btn btn-primary btn-sm" id="tf-save-btn" data-act="save-task">Add</button>
    </div>
    <div id="tf-msg" class="field-msg" style="margin-top:6px"></div>
   </div>
   <div class="field-row" style="grid-template-columns:2fr 1fr 1fr 1fr;margin-bottom:10px">
    <div class="field-group" style="margin-bottom:0">${inp("task-search","Search tasks…")}</div>
    <div class="field-group" style="margin-bottom:0"><select class="input" id="task-filter-status"><option value="">All statuses</option><option value="pending">Pending</option><option value="done">Done</option></select></div>
    <div class="field-group" style="margin-bottom:0"><select class="input" id="task-filter-priority"><option value="">All priorities</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></div>
    <div class="field-group" style="margin-bottom:0"><select class="input" id="task-filter-due"><option value="">Any due date</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option><option value="none">No due date</option></select></div>
   </div>
   <div class="card simple-list-card"><div id="tasks-list"><div class="state-msg">Loading…</div></div></div>`);

  mk("pn-notes", `
   <div class="panel-head"><div><h2>My Notes</h2><p class="panel-sub">Your own private working notes — visible only to you. Not the same as Course Notes (admin-published material).</p></div></div>
   <div class="card form-card">
    <div class="field-row" style="grid-template-columns:1fr 2fr 1fr auto auto">
      <div class="field-group" style="margin-bottom:0">${inp("nf-title","Title *")}</div>
      <div class="field-group" style="margin-bottom:0">${inp("nf-body","Note *")}</div>
      <div class="field-group" style="margin-bottom:0">${inp("nf-tag","Subject/tag (optional)")}</div>
      <button class="btn btn-primary btn-sm" data-act="save-note" id="nf-save-btn">Add</button>
      <button class="btn btn-ghost btn-sm" id="nf-cancel-btn" style="display:none" onclick="cancelEditNote()">Cancel</button>
    </div>
    <div id="nf-msg" class="field-msg" style="margin-top:6px"></div>
   </div>
   <div class="card form-card" style="margin-top:10px">
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr">
      <div class="field-group" style="margin-bottom:0"><label class="field-label">Search my notes</label>
        <input class="input" id="nf-search" placeholder="Search by title or text..." oninput="renderMyNotes()"></div>
      <div class="field-group" style="margin-bottom:0"><label class="field-label">Subject/tag</label>
        <select class="input" id="nf-tag-filter" onchange="renderMyNotes()">
          <option value="">All</option>
        </select>
      </div>
      <div class="field-group" style="margin-bottom:0"><label class="field-label">Sort</label>
        <select class="input" id="nf-sort" onchange="renderMyNotes()">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="title">Title A–Z</option>
        </select>
      </div>
    </div>
   </div>
   <div class="card simple-list-card"><div id="notes-list"><div class="state-msg">Loading…</div></div></div>`);

  mk("pn-publications", `
   <div class="panel-head"><div><h2>Publications</h2><p class="panel-sub">Blogs, Articles, Events, Notices and Announcements — drafted here, published to the matching homepage section when you're ready.</p></div></div>
   <div class="card form-card" id="pub-form" style="padding:14px;display:none">
    <h3 id="pub-form-title" style="margin:0 0 10px;font-size:13px">New publication</h3>
    <div class="field-row" style="grid-template-columns:1fr 2fr">
      <div class="field-group" style="margin-bottom:8px"><label class="field-label">Type *</label>
        <select class="input" id="pub-f-type" onchange="pubToggleEventFields()">
          <option value="article">Article</option>
          <option value="blog">Blog</option>
          <option value="notice">Notice</option>
          <option value="announcement">Announcement</option>
          <option value="event">Event</option>
        </select>
      </div>
      <div class="field-group" style="margin-bottom:8px">${inp("pub-f-title","Title *")}</div>
    </div>
    <div class="field-group" style="margin-bottom:8px">${inp("pub-f-excerpt","Short excerpt (shown on the homepage card)")}</div>
    <div class="field-row" id="pub-event-fields" style="grid-template-columns:1fr 1fr;display:none">
      <div class="field-group" style="margin-bottom:8px">${inp("pub-f-event-date","Event date & time","datetime-local")}</div>
      <div class="field-group" style="margin-bottom:8px">${inp("pub-f-event-loc","Venue or online link")}</div>
    </div>
    <div class="field-group" style="margin-bottom:8px">
      <label class="field-label">Cover image (optional)</label>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <img id="pub-f-cover-preview" src="" alt="" style="width:72px;height:54px;object-fit:cover;border-radius:var(--radius);display:none;background:var(--bg-soft)">
        <input type="file" id="pub-f-cover-file" accept="image/*" style="display:none">
        <button type="button" class="btn btn-ghost btn-sm" data-act="pub-cover-pick">Upload picture</button>
        <button type="button" class="btn btn-ghost btn-sm" id="pub-f-cover-remove" style="display:none">Remove</button>
        <span id="pub-f-cover-msg" class="field-msg"></span>
      </div>
      <input class="input" id="pub-f-cover" placeholder="Or paste an image URL instead" style="margin-top:6px">
    </div>
    <div class="field-group" style="margin-bottom:8px"><textarea class="input" id="pub-f-content" rows="10" placeholder="Full content *"></textarea></div>
    <div class="form-actions">
      <button class="btn btn-primary btn-sm" data-act="pub-save">Save as draft</button>
      <button class="btn btn-ghost btn-sm" data-act="pub-cancel">Cancel</button>
    </div>
    <div id="pub-msg" class="field-msg" style="margin-top:6px"></div>
   </div>
   <div class="field-row" style="grid-template-columns:1fr auto;margin:12px 0">
     <select class="input" id="pub-filter-type" onchange="loadMyPublications()">
       <option value="">All types</option>
       <option value="article">Articles</option>
       <option value="blog">Blog</option>
       <option value="notice">Notices</option>
       <option value="announcement">Announcements</option>
       <option value="event">Events</option>
     </select>
     <button class="btn btn-primary btn-sm" data-act="pub-new">+ New publication</button>
   </div>
   <div class="card simple-list-card"><div id="pub-list"><div class="state-msg">Loading…</div></div></div>`);

  mk("pn-drafting", `
   <!-- PHASE 2 (unification): the big standalone "<h2>Drafting Studio</h2>" page title was
        duplicate chrome now that the shared #studio-subtabs row above already identifies
        this as the "Court Drafting" tab. Trimmed to a slim sub-heading; no data/logic here
        was touched. -->
   <div class="panel-head studio-subhead">
     <div><p class="panel-sub" style="margin:0">Law-aware, court-aware drafting. Sub-phase A — structure and search are live; statutory text is shown only where marked <strong style="color:var(--ok)">Verified</strong>.</p></div>
     <button class="btn btn-ghost btn-sm ds-preview-toggle" data-act="ds-toggle-preview">Preview</button>
   </div>

   <div class="ds-section-block ds-template-library" id="block-ds-word-templates">
     <div class="ds-template-heading">
       <div><h4>Word draft templates</h4><p class="panel-sub">Choose a reviewed .doc or .docx template from your verified workspace library.</p></div>
       <label class="ds-template-search-label" for="ds-template-search">Search templates</label>
       <input class="input ds-template-search" id="ds-template-search" maxlength="100" placeholder="Search by title, category or file name…" aria-label="Search drafting templates">
     </div>
     <div class="ds-template-controls">
       <label class="sr-only" for="ds-template-select">Select a Word template</label>
       <select class="input" id="ds-template-select"><option value="">Loading templates…</option></select>
       <button class="btn btn-ghost btn-sm" type="button" data-act="ds-template-open">Open selected Word file</button>
     </div>
     <div id="ds-template-msg" class="field-msg" style="margin-top:6px" role="status" aria-live="polite"></div>
     <div id="ds-template-cards" class="ds-template-cards" aria-live="polite"></div>
   </div>

   <div class="ds-section-block" id="block-ds-sessions" style="margin-bottom:14px">
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
       <h4 style="margin:0">My Drafting Sessions</h4>
       <div style="display:flex;gap:8px">
         <button class="btn btn-ghost btn-sm" data-act="ds-toggle-sessions">Show saved drafts</button>
         <button class="btn btn-ghost btn-sm" data-act="ds-new-draft">+ New draft</button>
       </div>
     </div>
     <div id="ds-sessions-list" style="display:none;margin-top:10px"></div>
   </div>

   <div class="ds-steps" id="ds-steps"></div>

   <div class="ds-layout">
    <div>
      <div class="ds-section-block">
        <h4>0 · Draft language <span style="font-weight:400;color:var(--muted);font-size:11.5px">— chosen first. Facts, grounds and prayer below are written directly in this language; nothing here is auto-translated.</span></h4>
        <div class="ds-lang-toggle" id="ds-lang-toggle">
          <button class="active" data-ds-lang="en" type="button">English</button>
          <button data-ds-lang="ur" type="button">اردو (Nastaliq)</button>
          <button data-ds-lang="ur-rm" type="button">Roman Urdu</button>
          <button data-ds-lang="hi" type="button">हिन्दी</button>
        </div>
        <div id="ds-lang-citability-note" style="display:none;margin-top:8px">
          <span class="vbadge unverified">Reference only — not filing-grade. Draft the actual pleading in English or Urdu.</span>
        </div>
      </div>

      <div class="ds-section-block">
        <h4>1 · Area of practice</h4>
        <div class="combo" id="combo-area">
          <input class="input" id="ds-area-input" placeholder="Search area of practice…" autocomplete="off">
          <div class="combo-panel" id="combo-area-panel"></div>
        </div>
      </div>

      <div class="ds-section-block" id="block-doctype" style="display:none">
        <h4>2 · Document type</h4>
        <div class="combo" id="combo-doctype">
          <input class="input" id="ds-doctype-input" placeholder="Search document type…" autocomplete="off">
          <div class="combo-panel" id="combo-doctype-panel"></div>
        </div>
      </div>

      <div class="ds-section-block" id="block-workflow" style="display:none">
        <h4>2b · Workflow type <span style="font-weight:400;color:var(--muted);font-size:11.5px">(verified existing workflow_type values from family_case_facts / civil_case_facts — no new taxonomy)</span></h4>
        <div class="combo" id="combo-workflow">
          <input class="input" id="ds-workflow-input" placeholder="Search workflow…" autocomplete="off">
          <div class="combo-panel" id="combo-workflow-panel"></div>
        </div>
      </div>

      <div class="ds-section-block" id="block-bail" style="display:none">
        <h4>2a · Bail category</h4>
        <div class="combo" id="combo-bail">
          <input class="input" id="ds-bail-input" placeholder="Search bail category…" autocomplete="off">
          <div class="combo-panel" id="combo-bail-panel"></div>
        </div>
        <div id="bail-detail" style="margin-top:10px"></div>
      </div>

      <div class="ds-section-block" id="block-stage" style="display:none">
        <h4>3 · Procedural stage</h4>
        <div class="combo" id="combo-stage">
          <input class="input" id="ds-stage-input" placeholder="Search stage (FIR → Appeal)…" autocomplete="off">
          <div class="combo-panel" id="combo-stage-panel"></div>
        </div>
      </div>

      <div class="ds-section-block" id="block-statute" style="display:none">
        <h4>4 · Applicable law &amp; section search</h4>
        <div class="field-row" style="grid-template-columns:1fr 2fr">
          <div class="combo" id="combo-statute">
            <input class="input" id="ds-statute-input" placeholder="Search Act…" autocomplete="off">
            <div class="combo-panel" id="combo-statute-panel"></div>
          </div>
          <input class="input" id="ds-section-search" placeholder="Search section number, offence or keyword…" disabled title="Pick an Act on the left first — then this unlocks.">
        </div>
        <div id="section-results" style="margin-top:12px"></div>
        <div id="section-selected" class="chip-row"></div>
      </div>

      <div class="ds-section-block" id="block-court" style="display:none">
        <h4>5 · Court / forum</h4>
        <div id="ds-court-fields" class="field-row" style="grid-template-columns:1fr 1fr">
          <select class="input" id="ds-court-level">
            <option value="">Court level…</option>
            <option value="supreme_court">Supreme Court</option>
            <option value="high_court">High Court</option>
            <option value="district_sessions">District &amp; Sessions Court</option>
            <option value="additional_sessions">Additional Sessions Court</option>
            <option value="magistrate">Magistrate Court</option>
            <option value="civil">Civil Court</option>
            <option value="family">Family Court</option>
            <option value="rent_tribunal">Rent Tribunal / Rent Controller</option>
            <option value="special_tribunal">Special Court / Tribunal</option>
          </select>
          <select class="input" id="ds-court-specific"><option value="">Specific court…</option></select>
        </div>
        <!-- Not everything is filed "in a court": an FIR application/complaint goes to the
             police (SHO), a mutation correction to the Revenue Officer/Tehsildar, a utility
             complaint to WAPDA. This block shows instead of the court selects whenever the
             chosen document type's forum_type isn't 'court' — see dsAfterDocTypeChange(). -->
        <div id="ds-authority-fields" style="display:none">
          <div class="field-row" style="grid-template-columns:1fr">
            <select class="input" id="ds-authority-select"><option value="">Select addressee…</option></select>
          </div>
          <div style="font-size:11.5px;color:var(--muted);margin-top:4px" id="ds-authority-hint"></div>
        </div>
        <div id="ds-checklist-wrap"></div>
      </div>

      <div class="ds-section-block" id="block-facts" style="display:none">
        <h4>6 · Parties, jurisdiction &amp; facts</h4>
        <div class="field-group">
          <label class="field-label">Parties (add as many as the case needs — petitioners, respondents, State, witnesses, intervenors…)</label>
          <div id="ds-parties-list"></div>
          <button class="btn btn-ghost btn-sm" data-act="ds-add-party" type="button"><span class="ic ic-sm ic-plus"></span>Add party</button>
        </div>
        <div class="field-group">
          <label class="field-label">Subject — filed under which section(s) of law <span style="font-weight:400;color:var(--muted);font-size:11.5px">(pick from the dropdown or type your own — either way it's editable)</span></label>
          <div class="field-row" style="grid-template-columns:1fr 2fr">
            <select class="input" id="ds-subject-preset">
              <option value="">Common subjects…</option>
              <option value="Section 497 Cr.P.C. (Bail)">Section 497 Cr.P.C. (Bail)</option>
              <option value="Section 491 Cr.P.C. (Habeas Corpus)">Section 491 Cr.P.C. (Habeas Corpus)</option>
              <option value="Order VII Rule 11 C.P.C.">Order VII Rule 11 C.P.C.</option>
              <option value="Section 12(2) C.P.C.">Section 12(2) C.P.C.</option>
              <option value="Section 7 Family Courts Act, 1964">Section 7 Family Courts Act, 1964</option>
              <option value="Article 199 of the Constitution (Writ Petition)">Article 199 of the Constitution (Writ Petition)</option>
              <option value="Section 22-A/22-B Cr.P.C.">Section 22-A/22-B Cr.P.C.</option>
            </select>
            <input class="input" id="ds-f-subject" placeholder="e.g. Section 497 Cr.P.C. read with Section 302 PPC">
          </div>
        </div>
        <div class="field-group"><label class="field-label">Jurisdiction / Province / District</label><input class="input" id="ds-f-jurisdiction" placeholder="e.g. Lahore, Punjab"></div>
        <div class="field-group"><label class="field-label">Facts of the case</label><textarea class="input" id="ds-f-facts" data-mic="1" style="min-height:90px" placeholder="Chronological facts…"></textarea></div>
        <div class="field-group" style="margin-bottom:0"><label class="field-label">Case-law reference (optional — leave blank if none; will not be invented)</label><input class="input" id="ds-f-caselaw" placeholder="e.g. PLD 20XX SC XXX"></div>
      </div>

      <div class="ds-section-block" id="block-note" style="display:none;border:1.5px dashed var(--border-strong);background:var(--surface-2)">
        <h4 style="color:var(--accent)">⚠ Additional Internal Drafting Note <span style="font-weight:400;color:var(--muted);font-size:11.5px">— optional, private. Never inserted into the Plaint/Written Statement/petition automatically. Kept separate from facts, grounds, statutory sections and prayer.</span></h4>
        <textarea class="input" id="ds-internal-note" data-mic="1" style="min-height:70px" placeholder="Personal reminders, strategy notes, client remarks… not part of the pleading."></textarea>
      </div>

      <div class="ds-section-block" id="block-grounds" style="display:none">
        <h4>7 · Grounds (editable, reorderable)</h4>
        <div class="grounds-list" id="grounds-list"></div>
        <button class="btn btn-ghost btn-sm" data-act="ds-add-ground"><span class="ic ic-sm ic-plus"></span>Add ground</button>
      </div>

      <div class="ds-section-block" id="block-prayer" style="display:none">
        <h4>8 · Prayer (editable, reorderable)</h4>
        <div class="grounds-list" id="prayer-list"></div>
        <button class="btn btn-ghost btn-sm" data-act="ds-add-prayer"><span class="ic ic-sm ic-plus"></span>Add prayer clause</button>
      </div>

      <div class="ds-section-block" id="block-generate" style="display:none">
        <div class="form-actions">
          <button class="btn btn-primary" data-act="ds-save-session">Save draft session</button>
          <span id="ds-msg" class="field-msg"></span>
        </div>
      </div>
    </div>

    <div class="ds-preview" id="ds-preview">
      <div class="pv-head"><h3>Live preview</h3>
        <span class="vbadge" id="ds-lang-label" style="margin-right:auto">English</span>
        <button class="btn-icon" data-act="ds-toggle-preview" style="display:none" id="ds-preview-close"><span class="ic ic-sm ic-x"></span></button>
      </div>
      <div class="lawyer-warn"><span class="ic ic-sm" style="background:var(--warn);-webkit-mask-image:url('data:image/svg+xml;utf8,<svg xmlns=\\'http://www.w3.org/2000/svg\\' viewBox=\\'0 0 24 24\\' fill=\\'none\\' stroke=\\'black\\' stroke-width=\\'2\\'><path d=\\'M12 9v4M12 17h.01\\'/><circle cx=\\'12\\' cy=\\'12\\' r=\\'10\\'/></svg>');mask-image:url('data:image/svg+xml;utf8,<svg xmlns=\\'http://www.w3.org/2000/svg\\' viewBox=\\'0 0 24 24\\' fill=\\'none\\' stroke=\\'black\\' stroke-width=\\'2\\'><path d=\\'M12 9v4M12 17h.01\\'/><circle cx=\\'12\\' cy=\\'12\\' r=\\'10\\'/></svg>')"></span><span>Structure only — not a final filing. A qualified lawyer must review every citation, ground, and procedural requirement before use.</span></div>
      <div class="ds-preview-toolrow" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0">
        <input type="file" id="ds-preview-file-input" accept=".txt,.md,.docx,.pdf,.jpg,.jpeg,.png,.webp,.bmp,image/*" style="display:none">
        <button class="btn btn-ghost btn-sm" type="button" data-act="ds-preview-upload" title="Insert text from a Word file (or PDF/txt/picture) into this box — optional, nothing is read without this click">📄 Upload Word file into preview</button>
        <button class="btn btn-ghost btn-sm" type="button" data-act="ds-preview-regenerate" title="Rebuild this box from the fields above — overwrites any manual edits/formatting you made here">↻ Regenerate from fields</button>
        <span id="ds-preview-file-msg" class="field-msg"></span>
      </div>
      <div class="ds-preview-edit-note" id="ds-preview-edit-note" style="display:none;font-size:11px;color:var(--muted);margin-bottom:6px">Manually edited — this box no longer updates automatically when you change the fields above. Use “Regenerate from fields” to rebuild it from them (this will discard your manual edits/formatting here).</div>
      ${rtToolbarHtml()}
      <div class="ds-preview-body rt-editable" id="ds-preview-body" contenteditable="true" dir="auto"><div class="ds-preview-empty">Select an area of practice to begin. The preview fills in as you go — nothing here is generated until you select real, sourced data.</div></div>
    </div>
   </div>`);

  mk("pn-applications", `
   <!-- PHASE 2: same trim as pn-drafting above — the tab row already says "Applications". -->
   <div class="panel-head studio-subhead">
     <div><p class="panel-sub" style="margin:0">Choose a department, choose the application, fill in the details. Your court-ready draft builds as you type — everything stays editable.</p></div>
   </div>

   <div class="ds-section-block" id="block-app-sessions" style="margin-bottom:14px">
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
       <h4 style="margin:0">My Applications</h4>
       <div style="display:flex;gap:8px">
         <button class="btn btn-ghost btn-sm" data-act="app-toggle-sessions">Show saved drafts</button>
         <button class="btn btn-ghost btn-sm" data-act="app-new-draft">+ New application</button>
       </div>
     </div>
     <div id="app-sessions-list" style="display:none;margin-top:10px"></div>
   </div>

   <div class="ds-section-block">
     <h4>1 · Department / Category <span style="font-weight:400;color:var(--muted);font-size:11.5px">— Criminal, Civil, Family, Constitutional, General, plus the existing Police / Revenue / Courts departments.</span></h4>
     <div class="ac-cats" id="ac-cats"></div>
     <select class="input" id="app-dept-input"><option value="" disabled selected>Select department / category…</option></select>
   </div>

   <div class="ds-section-block" id="block-app-type" style="display:none">
     <h4>2 · Application type</h4>
     <select class="input" id="app-type-input"><option value="" disabled selected>Select application type…</option></select>
     <div class="ac-types" id="ac-types"></div>
     <div id="app-type-meta" style="margin-top:10px"></div>
   </div>

   <div class="ds-section-block" id="block-app-facts" style="display:none">
     <h4>3 · Draft details <span style="font-weight:400;color:var(--muted);font-size:11.5px">— only what this specific application needs. Nothing left blank is inserted into the draft.</span></h4>
     <div id="app-facts-form"></div>
   </div>

   <div class="ds-section-block" id="block-app-generate" style="display:none">
     <select class="input" id="app-lang" style="width:auto;display:inline-block"><option value="en">English</option><option value="ur">اردو</option></select> <button class="btn btn-primary btn-sm" data-act="app-generate">Generate draft</button>
     <span id="app-gen-msg" class="field-msg"></span>
   </div>

   <div class="ds-section-block" id="block-app-draft" style="display:none">
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
       <h4 style="margin:0">4 · Draft <span style="font-weight:400;color:var(--muted);font-size:11.5px">— fully editable: type, paste or format directly in the draft below.</span></h4>
       <div class="ds-lang-toggle" id="app-view-toggle">
         <button class="active" data-app-view="preview" type="button"><span class="ic ic-sm ic-eye"></span> Preview</button>
         <button data-app-view="code" type="button"><span class="ic ic-sm ic-code"></span> Code</button>
       </div>
     </div>
     <div id="app-docs-note" style="margin:10px 0"></div>
     <div class="ds-preview-toolrow" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0" id="app-static-toolrow">
       <input type="file" id="app-preview-file-input" accept=".txt,.md,.docx,.pdf,.jpg,.jpeg,.png,.webp,.bmp,image/*" style="display:none">
       <button class="btn btn-ghost btn-sm" type="button" data-act="app-preview-upload" title="Insert text from a Word file (or PDF/txt/picture) into this draft — optional">📄 Upload Word file into draft</button>
       <button class="btn btn-ghost btn-sm" type="button" data-act="app-preview-regenerate" title="Rebuild the draft from the fields above — overwrites any manual edits/formatting you made here">↻ Regenerate from fields</button>
       <span id="app-preview-file-msg" class="field-msg"></span>
     </div>
     <div class="ds-preview-edit-note" id="app-preview-edit-note" style="display:none;font-size:11px;color:var(--muted);margin-bottom:6px">Manually edited — this draft no longer updates automatically when you change the fields above. Use “Regenerate from fields” to rebuild it from them (this will discard your manual edits/formatting here).</div>
     <div id="app-paragraphs"></div>
     <div id="app-code-view" style="display:none;margin-top:10px">
       <textarea class="input" id="app-code-text" readonly rows="16" style="font-family:ui-monospace,Menlo,Consolas,monospace;direction:rtl;white-space:pre-wrap"></textarea>
     </div>
     <div class="form-actions" style="margin-top:12px">
       <button class="btn btn-primary btn-sm" data-act="app-save">Save draft</button>
       <button class="btn btn-ghost btn-sm" data-act="app-copy">Copy full text</button>
       <label class="jc-dl-label">
         <input type="checkbox" class="jc-dl-input" data-act="app-word">
         <span class="jc-dl-circle">
           <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 14-4-4m4 4 4-4"></path></svg>
           <span class="jc-dl-square"></span>
         </span>
         <span class="jc-dl-text">Download Word</span>
         <span class="jc-dl-text done">Downloaded</span>
       </label>
       <button class="btn btn-ghost btn-sm" data-act="app-print">Print / PDF</button>
       <span id="app-save-msg" class="field-msg"></span>
     </div>
     <div id="app-remedy-note" style="margin-top:14px"></div>
   </div>`);

  mk("pn-moot", `
   <!-- PHASE 2: same trim as the other two drafting-studio tabs above. -->
   <div class="panel-head studio-subhead">
     <div><p class="panel-sub" style="margin:0">Saved to the same <code>drafting_sessions</code> table used by Family/Civil drafts — stored as a self-contained JSON block under <code>facts.moot</code>, tagged with its own document type so it never mixes with other drafts.</p></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-toggle-sessions">Show saved memorials</button>
   </div>
   <div id="moot-sessions-list" style="display:none;margin:10px 0"></div>

   <div class="ds-section-block">
     <h4>1 · Writ invoked <span style="font-weight:400;color:var(--muted);font-size:11.5px">— pick the one actually being argued; each has its own jurisdictional basis.</span></h4>
     <select class="input" id="moot-writ" style="max-width:360px">
       <option value="habeas_corpus">Habeas Corpus</option>
       <option value="mandamus">Mandamus</option>
       <option value="certiorari" selected>Certiorari</option>
       <option value="prohibition">Prohibition</option>
       <option value="quo_warranto">Quo Warranto</option>
       <option value="declaratory_199_1c">Article 199(1)(c) — Fundamental Rights (declaratory)</option>
       <option value="other">Other constitutional relief</option>
     </select>
   </div>

   <div class="ds-section-block">
     <h4>2 · Side <span style="font-weight:400;color:var(--muted);font-size:11.5px">— controls the cover-page line and default stance; content below stays fully editable either way.</span></h4>
     <div class="ds-lang-toggle" id="moot-side-toggle">
       <button class="active" data-moot-side="petitioner" type="button">Petitioner Memorial</button>
       <button data-moot-side="respondent" type="button">Respondent Memorial</button>
     </div>
   </div>

   <div class="ds-section-block">
     <h4>3 · Cover page</h4>
     <div class="field-row" style="grid-template-columns:2fr 1fr">
       <div class="field-group"><label class="field-label">Court / Moot forum</label><input class="input" id="moot-court" placeholder="e.g. IN THE LAHORE HIGH COURT, LAHORE"></div>
       <div class="field-group"><label class="field-label">Writ petition no. (if any)</label><input class="input" id="moot-wpno" placeholder="W.P. No. ____ of ____"></div>
     </div>
     <div class="field-group"><label class="field-label">Case title (short)</label><input class="input" id="moot-case-title" placeholder="e.g. Zara Iqbal v. Federation of Pakistan"></div>
     <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
       <div class="field-group"><label class="field-label">Group / Team no.</label><input class="input" id="moot-group"></div>
       <div class="field-group"><label class="field-label">Competition / Course</label><input class="input" id="moot-course" placeholder="e.g. Moot Court and Professional Ethics"></div>
       <div class="field-group"><label class="field-label">Date</label><input class="input" id="moot-date" type="date"></div>
     </div>
     <div class="field-group"><label class="field-label">Counsel names (one per line)</label><textarea class="input" id="moot-counsel" data-mic="1" rows="2"></textarea></div>
     <p class="panel-sub" style="margin-top:0">No institution logo field — removed per your instruction. If a competition requires one, it belongs in the exported document template, not the drafting data.</p>
   </div>

   <div class="ds-section-block">
     <h4>4 · Parties <span style="font-weight:400;color:var(--muted);font-size:11.5px">— add as many as the case actually has.</span></h4>
     <div id="moot-parties"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-party-add">+ Add party</button>
   </div>

   <div class="ds-section-block">
     <h4>5 · List of Abbreviations</h4>
     <div id="moot-abbrevs"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-abbrev-add">+ Add abbreviation</button>
   </div>

   <div class="ds-section-block">
     <h4>6 · Index of Authorities <span style="font-weight:400;color:var(--muted);font-size:11.5px">— never invent a citation; leave unverified entries flagged.</span></h4>
     <div id="moot-authorities"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-authority-add">+ Add authority</button>
   </div>

   <div class="ds-section-block">
     <h4>7 · Statement of Jurisdiction</h4>
     <div id="moot-jurisdiction"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-jur-add">+ Add paragraph</button>
   </div>

   <div class="ds-section-block">
     <h4>8 · Statement of Facts</h4>
     <div id="moot-facts"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-fact-add">+ Add paragraph</button>
   </div>

   <div class="ds-section-block">
     <h4>9 · Issues, Arguments &amp; Summary <span style="font-weight:400;color:var(--muted);font-size:11.5px">— Issue → Applicable Law → Case Law → Application → Conclusion, per issue.</span></h4>
     <div id="moot-issues"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-issue-add">+ Add issue</button>
   </div>

   <div class="ds-section-block">
     <h4>10 · Anticipated Counter-Arguments</h4>
     <div id="moot-counters"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-counter-add">+ Add counter-argument</button>
   </div>

   <div class="ds-section-block">
     <h4>11 · Prayer</h4>
     <div id="moot-prayer"></div>
     <button class="btn btn-ghost btn-sm" data-act="moot-prayer-add">+ Add prayer clause</button>
   </div>

   <div class="ds-section-block" id="block-moot-draft">
     <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
       <h4 style="margin:0">12 · Document</h4>
       <div class="ds-lang-toggle" id="moot-view-toggle">
         <button class="active" data-moot-view="preview" type="button"><span class="ic ic-sm ic-eye"></span> Preview</button>
         <button data-moot-view="code" type="button"><span class="ic ic-sm ic-code"></span> Code</button>
       </div>
     </div>
     <div class="form-actions" style="margin:10px 0">
       <button class="btn btn-primary btn-sm" data-act="moot-generate">Assemble document</button>
       <button class="btn btn-ghost btn-sm" data-act="moot-copy">Copy full text</button>
       <button class="btn btn-ghost btn-sm" data-act="moot-save">Save memorial</button>
       <span id="moot-gen-msg" class="field-msg"></span>
     </div>
     <div id="moot-preview" style="font-family:'Noto Nastaliq Urdu',var(--font-ui)"></div>
     <textarea class="input" id="moot-code-text" readonly rows="20" style="display:none;margin-top:10px;font-family:ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap"></textarea>
   </div>`);

  ["drafting","applications","moot"].forEach(k => { const el = document.getElementById("pn-" + k); const h = el && el.querySelector(".panel-head"); if (h) h.insertAdjacentHTML("afterend", (k === "applications" ? '<div class="ac-steps" id="ac-steps"></div>' : "") + jcShellHTML(k)); if (el && k !== "applications") el.insertAdjacentHTML("beforeend", jcBarHTML(k)); });
  mk("pn-library", `
   <div class="panel-head">
     <h3>Legal Library</h3>
     <p class="panel-sub" style="margin:0">Full-text search across the Pakistan Penal Code 1860, the Code of Criminal Procedure 1898, and the Constitution of 1973. QSO will be added once its source file is available. Open any result with "Read" for the full, properly formatted section — not just a snippet — where you can highlight text, add your own notes, and attach case-law citations to that exact section.</p>
   </div>
   <div class="tabs" id="lib-tabs-wrap" style="margin-bottom:12px">
     <button class="tab-btn active" data-tab="lib-read">Read &amp; Search</button>
     <button class="tab-btn" data-tab="lib-cite">Case Citation Tables</button>
     <button class="tab-btn" data-tab="lib-pcl" style="color:var(--accent);font-weight:600">🔍 Pakistan Case Law</button>
   </div>

   <div class="tab-panel active" id="lib-panel-read" data-tab="lib-read">
     <div class="toolbar-row">
       <div class="search-wrap" style="max-width:420px"><span class="ic ic-search"></span><input class="search-input" id="lib-search-input" placeholder="Search by section/article number, heading, or keyword…"></div>
       <select class="input" id="lib-statute-filter" style="max-width:220px">
         <option value="">All statutes</option>
       </select>
     </div>
     <div id="lib-status" class="field-msg" style="margin:6px 0"></div>
     <div id="lib-results"></div>
   </div>

   <div class="tab-panel" id="lib-panel-cite" data-tab="lib-cite">
     <div class="toolbar-row">
       <div class="field-group" style="margin-bottom:0;min-width:220px">
         <select class="input" id="lib-cite-category">
           <option value="">All categories</option>
         </select>
       </div>
       <div class="search-wrap" style="max-width:360px"><span class="ic ic-search"></span><input class="search-input" id="lib-cite-search" placeholder="Filter by case title, citation, or court…"></div>
       <button class="btn btn-ghost btn-sm" data-act="lib-cite-refresh">Refresh</button>
     </div>
     <div id="lib-cite-status" class="field-msg" style="margin:6px 0"></div>
     <div id="lib-cite-tables"></div>
   </div>

   <div class="tab-panel" id="lib-panel-pcl" data-tab="lib-pcl">
     <div style="background:var(--accent-soft);border:1px solid var(--accent);border-radius:var(--radius);padding:12px 16px;margin-bottom:14px">
       <b style="color:var(--accent)">Live search of Pakistani court judgments</b>
       <p style="color:var(--ink-soft);font-size:13px;margin:4px 0 0">Search Supreme Court, High Court, and Federal Shariat Court judgments directly. Save any case to your Supabase database with one click — it then becomes available to the AI Drafting Studio as a verified citation.</p>
     </div>
     <div class="toolbar-row" style="margin-bottom:12px">
       <div class="search-wrap" style="max-width:420px"><span class="ic ic-search"></span><input class="search-input" id="pcl-main-search" placeholder="e.g. bail anticipatory Section 302, landlord tenant, contempt of court…"></div>
       <select class="input" id="pcl-court-filter" style="max-width:200px">
         <option value="">All courts</option>
         <option value="Supreme Court">Supreme Court</option>
         <option value="Lahore High Court">Lahore High Court</option>
         <option value="Islamabad High Court">Islamabad High Court</option>
         <option value="Sindh High Court">Sindh High Court</option>
         <option value="Peshawar High Court">Peshawar High Court</option>
         <option value="Balochistan High Court">Balochistan High Court</option>
         <option value="Federal Shariat Court">Federal Shariat Court</option>
       </select>
       <button class="btn btn-primary btn-sm" id="pcl-search-btn">Search</button>
     </div>
     <div id="pcl-search-status" class="field-msg" style="margin:6px 0"></div>
     <div id="pcl-search-results"></div>
   </div>`);

  mk("pn-site", `
   <div class="panel-head"><div><h2>Site Settings</h2><p class="panel-sub">Controls the public website, Student ID cards and certificates — logo, text, images, contacts and more. Pick a section on the left. Changes apply live once you click "Save &amp; publish" — no coding needed.</p></div></div>

   <div class="ss-shell">
    <nav class="ss-sidenav" id="ss-sidenav">
      <button type="button" class="ss-tab-btn active" data-sstab="general"><span class="ss-tab-num">1</span><span>General &amp; Branding</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="homeman"><span class="ss-tab-num">2</span><span>Home Page</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="homepage"><span class="ss-tab-num">3</span><span>Homepage Content</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="idcard"><span class="ss-tab-num">4</span><span>Student ID Card Design</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="certificate"><span class="ss-tab-num">5</span><span>Certificate Design</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="contact"><span class="ss-tab-num">6</span><span>Contact Information</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="social"><span class="ss-tab-num">7</span><span>Social Media Links</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="seo"><span class="ss-tab-num">8</span><span>SEO &amp; Analytics</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="legal"><span class="ss-tab-num">9</span><span>Legal Pages</span><span class="ss-tab-dirty"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="maintenance"><span class="ss-tab-num">10</span><span>Maintenance Mode</span><span class="ss-tab-dirty" id="ss-maint-tab-badge"></span></button>
      <button type="button" class="ss-tab-btn" data-sstab="tools"><span class="ss-tab-num">11</span><span>Library &amp; Tools Visibility</span><span class="ss-tab-dirty"></span></button>
    </nav>

    <div class="ss-content" id="ss-content">

     <!-- 1. General & Branding -->
     <section class="ss-section active" data-sspanel="general">
      <div class="ss-section-head"><h3>General &amp; Branding</h3><p>The site's name, description and visual identity — shown in the browser tab, in Google search results and whenever the site is shared as a link.</p></div>

      <div class="ss-card">
       <h4>Website identity</h4>
       <div class="field-row">
        <div class="field-group">
          <label>Website title (browser tab / Google)</label>
          ${inp("ss-title","e.g. JurisCraft AI — Personal Legal Workspace")}
        </div>
        <div class="field-group">
          <label>Short description (SEO and link previews)</label>
          <textarea class="input" id="ss-description" rows="2" placeholder="1–2 sentences about the website"></textarea>
        </div>
       </div>
      </div>

      <div class="ss-card">
       <h4>Logos &amp; icons</h4>
       <div class="ss-asset-card" style="margin-bottom:10px">
        <div class="ss-asset-thumb"><img id="ss-logo-preview" src="" alt=""></div>
        <div class="ss-asset-body">
         <label>Logo — for light backgrounds</label>
         <span class="ss-asset-usage">Used in the website header whenever the page background is light.</span>
         <input type="file" id="ss-logo-file" accept="image/*">
        </div>
       </div>
       <div class="ss-asset-card" style="margin-bottom:10px">
        <div class="ss-asset-thumb dark-thumb"><img id="ss-logo-dark-preview" src="" alt=""></div>
        <div class="ss-asset-body">
         <label>Logo — for dark backgrounds / dashboard sidebar</label>
         <span class="ss-asset-usage">Used in dark mode and inside the dashboard sidebar (always dark).</span>
         <input type="file" id="ss-logo-dark-file" accept="image/*">
        </div>
       </div>
       <div class="ss-asset-card">
        <div class="ss-asset-thumb"><img id="ss-favicon-preview" src="" alt=""></div>
        <div class="ss-asset-body">
         <label>Browser favicon</label>
         <span class="ss-asset-usage" id="ss-favicon-msg">Square image works best, e.g. 64×64px.</span>
         <input type="file" id="ss-favicon-file" accept="image/*">
        </div>
       </div>
      </div>

      <div class="ss-card">
       <h4>Signature &amp; seal</h4>
       <p class="panel-sub" style="margin-top:-4px">Used on Student ID cards and Certificates (Sections 3 &amp; 4) — set once here.</p>
       <div class="field-row">
        <div class="ss-asset-card">
         <div class="ss-asset-thumb"><img id="ss-sign-preview" src="" alt=""></div>
         <div class="ss-asset-body">
          <label>Director / CEO signature</label>
          <span class="ss-asset-usage">Transparent PNG — appears on Student ID cards and Certificates.</span>
          <input type="file" id="ss-sign-file" accept="image/png,image/webp">
         </div>
        </div>
        <div class="ss-asset-card">
         <div class="ss-asset-thumb"><img id="ss-seal-preview" src="" alt=""></div>
         <div class="ss-asset-body">
          <label>Official seal / digital mohar</label>
          <span class="ss-asset-usage">Transparent PNG — appears alongside the signature.</span>
          <input type="file" id="ss-seal-file" accept="image/png,image/webp">
         </div>
        </div>
       </div>
      </div>

      <div class="ss-card">
       <h4>Social share image</h4>
       <p class="panel-sub" style="margin-top:-4px">Shown when a link to this site is shared on WhatsApp, Facebook or LinkedIn. Falls back to the logo if not set. Recommended size: 1200×630px.</p>
       <div class="ss-asset-card">
        <div class="ss-asset-thumb" style="flex-basis:84px;height:44px"><img id="ss-og-preview" src="" alt=""></div>
        <div class="ss-asset-body">
         <label>Share image</label>
         <span class="ss-asset-usage" id="ss-og-msg">1200 × 630 px recommended.</span>
         <input type="file" id="ss-og-file" accept="image/*">
        </div>
       </div>
      </div>

      <div class="ss-card">
       <h4>Background image</h4>
       <p class="panel-sub" style="margin-top:-4px">Optional — sits behind the homepage hero section.</p>
       <div class="ss-asset-card">
        <div class="ss-asset-thumb"><img id="ss-bg-preview" src="" alt=""></div>
        <div class="ss-asset-body">
         <label>Hero background</label>
         <span class="ss-asset-usage" id="ss-bg-msg">A wide, low-contrast image works best behind text.</span>
         <input type="file" id="ss-bg-file" accept="image/*">
        </div>
       </div>
      </div>
     </section>

     <!-- 2. Homepage Content -->
     <section class="ss-section" data-sspanel="homepage">
      <div class="ss-section-head"><h3>Homepage Content</h3><p>The hero section visitors see first, and the navigation menu at the top of the homepage.</p></div>

      <div class="ss-card">
       <h4>Hero section</h4>
       <div class="field-group">${inp("ss-hero-eyebrow","Small label above the heading, e.g. Personal Legal Workspace")}</div>
       <div class="field-group">${inp("ss-hero-heading","Main heading")}</div>
       <div class="field-group"><textarea class="input" id="ss-hero-subtext" rows="2" placeholder="Supporting sentence under the heading"></textarea></div>
       <div class="field-row">
        <div class="field-group">${inp("ss-hero-cta-label","Main button text, e.g. Enter the workspace")}</div>
        <div class="field-group">${inp("ss-hero-cta-href","Main button link, e.g. #signup")}</div>
       </div>
       <p class="panel-sub" style="margin-top:4px">Hero background image is set under General &amp; Branding → Background image.</p>
      </div>

      <div class="ss-card">
       <h4>Navigation menu</h4>
       <p class="panel-sub" style="margin-top:-4px">Links shown at the top of the homepage. Add, edit, reorder (drag the rows) or remove as needed.</p>
       <div id="ss-navlinks-list"></div>
       <button class="btn btn-ghost btn-sm" data-act="ss-nav-add" style="margin-top:8px">+ Add link</button>
      </div>
     </section>

     <!-- 3. Student ID Card Design -->
     <section class="ss-section" data-sspanel="idcard">
      <div class="ss-section-head"><h3>Student ID Card Design</h3><p>Controls the look of the Student ID card shown under "My ID &amp; Certificates" — the exact same design is used on the website, the print view and the downloaded PDF. Starts from the approved default; change any field below to re-theme it live.</p></div>

      <div class="ss-card">
       <h4>Colors &amp; layout</h4>
       <div class="field-row">
        <div class="field-group">
         <label>Header color</label>
         <input type="color" class="input" id="ss-idcard-navy" style="height:40px;padding:4px">
        </div>
        <div class="field-group">
         <label>Accent color</label>
         <input type="color" class="input" id="ss-idcard-gold" style="height:40px;padding:4px">
        </div>
        <div class="field-group">
         <label>Logo position</label>
         <select class="input" id="ss-idcard-logo-pos">
          <option value="center">Centered</option>
          <option value="left">Left-aligned</option>
         </select>
        </div>
        <div class="field-group"><label>Logo height (px)</label><input class="input" id="ss-idcard-logo-height" type="number" min="20" max="100" step="1"></div>
        <div class="field-group"><label>Logo max width (px)</label><input class="input" id="ss-idcard-logo-width" type="number" min="60" max="320" step="1"></div>
       </div>
       <p class="ss-note">Director/CEO signature and official seal are set once under General &amp; Branding → Signature &amp; seal, and are reused automatically here.</p>
      </div>

      <div class="ss-card">
       <h4>Live preview</h4>
       <p class="panel-sub" style="margin-top:-4px">Updates instantly as you change colors or logo position above — this is exactly what students will see on the website, print and PDF.</p>
       <div id="ss-idcard-preview" style="margin-top:8px"></div>
      </div>
     </section>

     <!-- 4. Certificate Design -->
     <section class="ss-section" data-sspanel="certificate">
      <div class="ss-section-head"><h3>Certificate Design</h3><p>Course-completion certificates share the same branding set under General &amp; Branding, and are issued per-recipient from the dedicated Certificates screen.</p></div>

      <div class="ss-card">
       <h4>Shared branding</h4>
       <p class="panel-sub" style="margin-top:-4px">Every certificate automatically uses the logo, website name, Director/CEO signature and official seal configured under General &amp; Branding → Logos &amp; icons and Signature &amp; seal. Update those once and every certificate — issued and future — reflects the change.</p>
       <div class="field-row" style="margin-top:12px"><div class="field-group"><label>Certificate logo height (px)</label><input class="input" id="ss-cert-logo-height" type="number" min="20" max="100" step="1"></div><div class="field-group"><label>Certificate logo max width (px)</label><input class="input" id="ss-cert-logo-width" type="number" min="60" max="320" step="1"></div></div>
       <p class="ss-note">A global background/watermark image and a fixed QR-code position for certificates aren't part of the current certificate template — today, the certificate picture, title and description are set per certificate when it is issued, and the verification QR code is placed automatically. If you'd like a sitewide default background or a configurable QR position added here, that needs a small schema change — let me know and I'll wire it up.</p>
      </div>

      <div class="ss-card">
       <h4>Issue or edit a certificate</h4>
       <p class="panel-sub" style="margin-top:-4px">Set the certificate title, description, picture and recipient from the dedicated screen.</p>
       <button class="btn btn-ghost btn-sm" data-act="ss-goto-certmgr" type="button">Open Certificates manager →</button>
      </div>
     </section>

     <!-- 5. Contact Information -->
     <section class="ss-section" data-sspanel="contact">
      <div class="ss-section-head"><h3>Contact Information</h3><p>How visitors and members reach you. A blank field is hidden from the public website rather than shown empty.</p></div>

      <div class="ss-card">
       <h4>Admin WhatsApp</h4>
       <p class="panel-sub" style="margin-top:-4px">Members see a "Message Admin" button on their Profile that opens WhatsApp to this number. Leave blank to hide the button.</p>
       <div class="field-group">${inp("ss-admin-whatsapp","923001234567 — country code, no + or spaces")}</div>
      </div>

      <div class="ss-card">
       <h4>Footer contact details</h4>
       <p class="panel-sub" style="margin-top:-4px">Shown in the footer for visitors. Leave any field blank to hide it.</p>
       <div class="field-row">
        <div class="field-group"><label>Email</label>${inp("ss-contact-email","contact@example.com")}</div>
        <div class="field-group"><label>Phone</label>${inp("ss-contact-phone","+92 300 1234567")}</div>
       </div>
       <div class="field-group"><label>Address</label>${inp("ss-contact-address","Office address")}</div>
      </div>
     </section>

     <!-- 6. Social Media Links -->
     <section class="ss-section" data-sspanel="social">
      <div class="ss-section-head"><h3>Social Media Links</h3><p>Footer icons — add, edit or clear each link. A blank field hides that icon from the footer instead of showing a dead link.</p></div>

      <div class="ss-card">
       <div class="field-row">
        <div class="field-group"><label>LinkedIn URL</label>${inp("ss-footer-linkedin","https://linkedin.com/company/...")}</div>
        <div class="field-group"><label>WhatsApp link</label>${inp("ss-footer-whatsapp","https://wa.me/923001234567")}</div>
       </div>
       <div class="field-row">
        <div class="field-group"><label>Facebook URL</label>${inp("ss-footer-facebook","https://facebook.com/...")}</div>
        <div class="field-group"><label>YouTube URL</label>${inp("ss-footer-youtube","https://youtube.com/@...")}</div>
       </div>
      </div>
     </section>

     <!-- 7. SEO & Analytics -->
     <section class="ss-section" data-sspanel="seo">
      <div class="ss-section-head"><h3>SEO &amp; Analytics</h3><p>Search-engine and visitor-tracking settings. Analytics is entirely optional.</p></div>

      <p class="ss-note">Website title, description and the social share image live under <strong>General &amp; Branding</strong> (Section 1) — they drive both Google search results and this section's analytics, so they're edited once, in one place.</p>

      <div class="ss-card">
       <h4>Google Analytics (GA4)</h4>
       <p class="panel-sub" style="margin-top:-4px">Paste a Measurement ID to start tracking visitors. Leave blank if you don't need this yet. Must look like <code>G-XXXXXXXXXX</code>.</p>
       <div class="field-group">${inp("ss-ga-id","G-XXXXXXXXXX")}</div>
       <span class="field-msg" id="ss-ga-msg" style="color:var(--muted)"></span>
      </div>
     </section>

     <!-- 8. Legal Pages -->
     <section class="ss-section" data-sspanel="legal">
      <div class="ss-section-head"><h3>Legal Pages</h3><p>Optional overrides for the public Privacy Policy and Terms of Service pages.</p></div>

      <div class="ss-card">
       <h4>Privacy Policy</h4>
       <p class="ss-note">Leaving this field blank keeps the built-in default content.</p>
       <div class="field-group">
        <label>Privacy Policy — HTML</label>
        <textarea class="input" id="ss-privacy-html" rows="4" placeholder="<p>Your custom privacy policy HTML…</p>"></textarea>
       </div>
       <button class="btn btn-ghost btn-sm" type="button" data-act="ss-preview-privacy">Preview</button>
       <div id="ss-privacy-preview-box" class="ss-note" style="display:none;margin-top:10px;max-height:220px;overflow:auto"></div>
      </div>

      <div class="ss-card">
       <h4>Terms of Service</h4>
       <p class="ss-note">Leaving this field blank keeps the built-in default content.</p>
       <div class="field-group">
        <label>Terms of Service — HTML</label>
        <textarea class="input" id="ss-terms-html" rows="4" placeholder="<p>Your custom terms HTML…</p>"></textarea>
       </div>
       <button class="btn btn-ghost btn-sm" type="button" data-act="ss-preview-terms">Preview</button>
       <div id="ss-terms-preview-box" class="ss-note" style="display:none;margin-top:10px;max-height:220px;overflow:auto"></div>
      </div>
     </section>

     <!-- 9. Maintenance Mode -->
     <section class="ss-section" data-sspanel="maintenance">
      <div class="ss-section-head"><h3>Maintenance Mode<span id="ss-maint-live-badge" class="ss-maint-badge" style="display:none;margin-left:10px">LIVE</span></h3><p>Visitors see a "we'll be back soon" page instead of the site. You and other logged-in Admins stay fully able to work while it's on.</p></div>

      <div class="ss-card">
       <label style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:13.5px">
        <input type="checkbox" id="ss-maintenance-mode" style="width:auto"> Put the site in maintenance mode
       </label>
       <div class="field-group" style="margin-top:8px">
        <label>Message shown to visitors</label>
        <textarea class="input" id="ss-maintenance-message" rows="2" placeholder="This site is temporarily down for maintenance. Please check back shortly."></textarea>
       </div>
       <button class="btn btn-ghost btn-sm" type="button" data-act="ss-preview-maintenance" style="margin-top:6px">Preview maintenance page</button>
       <div id="ss-maint-preview-box" style="display:none;margin-top:10px;border:1px solid var(--border);border-radius:10px;padding:18px;text-align:center;background:var(--surface-2)"></div>
       <p class="ss-note">Turning this on will be confirmed again before it goes live, since it immediately hides the public site from every visitor.</p>
      </div>
     </section>

     <!-- 10. Library & Tools Visibility -->
     <section class="ss-section" data-sspanel="tools">
      <div class="ss-section-head"><h3>Library &amp; Tools Visibility</h3><p>Decide which of these tools the public (not signed in) can see and use. Turning one off hides its link from the Library menu on every page and replaces the tool itself with a short notice instead of removing the page.</p></div>
      <div class="ss-card">
       <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:10px"><input type="checkbox" id="ss-tools-succession" style="width:auto"> Succession Calculation</label>
       <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:10px"><input type="checkbox" id="ss-tools-desk" style="width:auto"> Matter Desk</label>
       <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:10px"><input type="checkbox" id="ss-tools-ict" style="width:auto"> ICT Court Reference</label>
       <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:10px"><input type="checkbox" id="ss-tools-community" style="width:auto"> Community Digest</label>
       <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:10px"><input type="checkbox" id="ss-tools-workflow" style="width:auto"> Research &amp; Drafting Workflow</label>
       <label style="display:flex;align-items:center;gap:8px;font-size:13.5px"><input type="checkbox" id="ss-tools-quickrefs" style="width:auto"> Quick References</label>
       <p class="ss-note">Statutes, Judgments &amp; Citations and Glossary stay public always — they are research reference, not tools.</p>
      </div>
     </section>

     <!-- Home Page (rendered by scripts/homepage-manager.js; saves to homepage_sections).
          Shown 2nd in the ss-sidenav tab order above (data-sstab="homeman"); this <section>
          itself stays last in DOM order on purpose — ssShowTab() switches panels by
          data-sspanel class toggle, not by DOM position, so its physical place here has
          no effect on where it appears in the admin's tab list. -->
     <section class="ss-section" data-sspanel="homeman">
      <div id="hm-root" data-ss-ignore></div>
     </section>

    </div>
   </div>

   <div class="ss-status-bar">
     <span class="ss-status-pill" id="ss-status-pill"><span class="dot"></span><span id="ss-status-text">No changes yet</span></span>
     <button class="btn btn-ghost btn-sm" type="button" data-act="ss-discard" id="ss-discard-btn" style="display:none">Discard changes</button>
     <span style="flex:1"></span>
     <button class="btn btn-primary" data-act="ss-save" id="ss-save-btn">Save &amp; publish</button>
     <span class="field-msg" id="ss-save-msg"></span>
   </div>`);

  mk("pn-useraccess", `
   <div class="panel-head"><div><h2>User &amp; Access Management</h2><p class="panel-sub">Admin-only. Change a user's role, approve/reject verification, block/unblock, assign an organization, or remove a user. Every write goes through a server-side RPC — the real authorization check happens there, not in this screen. Note: profiles have no email column (email lives in auth.users), so users are listed by name.</p></div></div>
   <div class="toolbar-row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
     <div class="search-wrap" style="max-width:300px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="ua-search" placeholder="Search name…"></div>
     <select class="input" id="ua-filter-role" style="max-width:180px">
       <option value="">All roles</option>
       <option value="student">Student</option>
       <option value="lawyer">Lawyer</option>
       <option value="teacher">Teacher</option>
       <option value="coordinator">Coordinator</option>
       <option value="moderator">Moderator</option>
       <option value="admin">Admin</option>
       <option value="attendee">Attendee</option>
     </select>
     <select class="input" id="ua-filter-verif" style="max-width:180px">
       <option value="">Any verification status</option>
       <option value="pending">Pending</option>
       <option value="verified">Verified</option>
       <option value="rejected">Rejected</option>
     </select>
     <button class="btn btn-ghost btn-sm" data-act="ua-refresh"><span class="ic ic-sm ic-search"></span>Refresh</button>
   </div>
   <div class="card"><div class="table-scroll"><div id="ua-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-adminoverview", `
   <div class="panel-head"><div><h2>Overview</h2><p class="panel-sub">Admin-only. A system-wide snapshot — people, courses and what needs your attention right now.</p></div></div>
   <h3 style="margin:0 0 10px">Quick access</h3>
   <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:24px">
    <a class="jc-cap-card" onclick="setPanel('profilemgmt')"><span class="ic ic-user"></span><div class="t">Profile Management</div><div class="d">Edit a user's name, WhatsApp number and avatar.</div></a>
    <a class="jc-cap-card" onclick="setPanel('coursebatchmgmt')"><span class="ic ic-grad"></span><div class="t">Course &amp; Batch Management</div><div class="d">Cross-teacher course directory and full batch setup — create batches, link a course, manage members.</div></a>
    <a class="jc-cap-card" onclick="setPanel('useraccess')"><span class="ic ic-user"></span><div class="t">User &amp; Access Management</div><div class="d">Change a user's role, approve/reject verification, assign an organization.</div></a>
    <a class="jc-cap-card" onclick="setPanel('admin')"><span class="ic ic-book"></span><div class="t">Legal Content</div><div class="d">Manage the Penal Code, Constitution and other legal library content.</div></a>
    <a class="jc-cap-card" onclick="setPanel('site')"><span class="ic ic-dashboard"></span><div class="t">Site Settings</div><div class="d">Public site's logo, title, nav, hero text, images and background — no code needed.</div></a>
    <a class="jc-cap-card" onclick="setPanel('apptemplates')"><span class="ic ic-book"></span><div class="t">Application Templates</div><div class="d">Add, edit or retire Application Module templates (bail, injunctions, FIR, etc.).</div></a>
    <a class="jc-cap-card" onclick="setPanel('studentcontrol')"><span class="ic ic-user"></span><div class="t">Role Permissions</div><div class="d">Each role now has its own Control page in the sidebar (Student/Teacher/Lawyer/Client/Staff Control, etc.) — opens Student Control to start.</div></a>
    <a class="jc-cap-card" onclick="setPanel('reportslog')"><span class="ic ic-book"></span><div class="t">Reports &amp; Activity Logs</div><div class="d">Read-only legal-content and student-ID/certificate audit trails.</div></a>
    <a class="jc-cap-card" onclick="setPanel('studentids')"><span class="ic ic-grad"></span><div class="t">Student IDs</div><div class="d">Issue, renew or revoke student ID cards.</div></a>
   </div>
   <!-- No separate "Certificates" card here on purpose — it's the same "certmgr" panel
        reachable from Teaching Hub for every role, admin included; a second entry point
        to the identical screen was pure duplication. -->
   <div class="stat-grid" id="ao-stat-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px">
    <div class="state-msg">Loading…</div>
   </div>
   <div class="field-row" style="grid-template-columns:1fr 1fr;align-items:start">
    <div class="card detail-card">
     <h3 style="margin-top:0">Pending verifications</h3>
     <p class="panel-sub">New sign-ups waiting on Admin approval.</p>
     <div id="ao-pending-list"><div class="state-msg">Loading…</div></div>
     <button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="setPanel('useraccess')">Open User &amp; Access Management →</button>
    </div>
    <div class="card detail-card">
     <h3 style="margin-top:0">Recent activity</h3>
     <p class="panel-sub">Latest entries from the content and student-ID/certificate audit logs.</p>
     <div id="ao-activity-list"><div class="state-msg">Loading…</div></div>
     <button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="setPanel('reportslog')">Open Reports / Activity Logs →</button>
    </div>
   </div>`);

  // Structural redesign: ONE shared "Categories & Permissions" page (role picked from an
  // internal list) replaced by a SEPARATE, independently-named control panel per role —
  // "Student Control", "Teacher Control", "Lawyer Control", etc. (ROLE_CONTROL_META below)
  // — each its own sidebar entry under Administration, each showing only that one role's
  // checklist, grouped exactly the way that role's own portal is grouped on its real
  // sidebar. Same underlying rendering (renderRolePermissionsTable) and same database
  // tables as before — this only changes how Admin reaches and sees them.
  ROLE_CONTROL_META.forEach(({ panel, label }) => {
    mk(`pn-${panel}`, `
     <div class="panel-head"><div><h2>${esc(label)}</h2><p class="panel-sub">Admin-only. ${panel === "admincontrol" ? "What Admin itself can reach — fixed in code, not configurable." : `Every panel ${esc(label.replace(" Control", ""))} has, grouped exactly the way their own sidebar is grouped, each with its own View toggle and a Create/Edit/Publish/Delete matrix. Checkboxes write straight to the database and only ever affect this one role — every other role's access is untouched. View controls real sidebar/panel access; Create/Edit/Publish/Delete are saved for future per-action enforcement but don't gate anything yet.`}</p></div></div>
     <div class="card detail-card" style="padding:16px">
      <style>
        .perm-group-title{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin:20px 0 6px}
        .perm-group-title:first-child{margin-top:0}
        .perm-group-block .table-scroll{margin-bottom:4px}
      </style>
      <div id="${panel}-msg" class="field-msg" style="margin-bottom:8px"></div>
      <div id="${panel}-table"><div class="state-msg">Loading…</div></div>
     </div>`);
  });

  mk("pn-profilemgmt", `
   <div class="panel-head"><div><h2>Profile Management</h2><p class="panel-sub">Edit a user's display name, WhatsApp number and avatar. Role, verification, organization and block status live in User &amp; Access Management — this page only touches personal profile fields.</p></div></div>
   <div class="toolbar-row" style="margin-bottom:12px">
    ${inp("pm-search","Search by name…")}
    <button class="btn btn-ghost btn-sm" data-act="pm-search">Search</button>
   </div>
   <div id="pm-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-coursebatchmgmt", `
   <div class="panel-head"><div><h2>Course &amp; Batch Management</h2><p class="panel-sub">Admin-only. A cross-teacher view of every course, and the dedicated place to create batches, link them to a course, and manage who's in them — this did not exist anywhere else in the app.</p></div></div>
   <div class="card detail-card">
    <div class="tabs">
      <button class="tab-btn active" data-tab="cbm-courses">Courses</button>
      <button class="tab-btn" data-tab="cbm-batches">Batches</button>
      <button class="tab-btn" data-tab="cbm-payments">Payments</button>
    </div>
    <div class="tab-panel active" data-tab="cbm-courses">
     <p class="panel-sub" style="margin:10px 0">Course content (modules, units, lectures) is still built in Teaching Hub → Courses; this is a platform-wide directory across every teacher.</p>
     <div class="table-scroll"><div id="cbm-courses-table"><div class="state-msg">Loading…</div></div></div>
    </div>
    <div class="tab-panel" data-tab="cbm-batches">
     <div class="card form-card" style="margin:12px 0">
      <h3 style="margin-top:0">New batch</h3>
      <div class="field-row" style="grid-template-columns:2fr 2fr 1fr 1fr">
       <div class="field-group"><label class="field-label">Batch name *</label>${inp("cbm-b-name","e.g. Spring 2027 — Evening")}</div>
       <div class="field-group"><label class="field-label">Course</label><select class="input" id="cbm-b-course"><option value="">— none —</option></select></div>
       <div class="field-group"><label class="field-label">Starts on</label>${inp("cbm-b-start","","date")}</div>
       <div class="field-group"><label class="field-label">Ends on</label>${inp("cbm-b-end","","date")}</div>
      </div>
      <div class="form-actions"><label style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="cbm-b-active" checked> Active</label><button class="btn btn-primary btn-sm" data-act="cbm-create-batch">Create batch</button><span id="cbm-b-msg" class="field-msg"></span></div>
     </div>
     <div id="cbm-batches-list"><div class="state-msg">Loading…</div></div>
    </div>
    <div class="tab-panel" data-tab="cbm-payments">
     <p class="panel-sub" style="margin:12px 0">Review manual course-payment receipts. Approving a request uses the existing RPC and activates the student enrollment; rejecting requires a note.</p>
     <div class="form-actions" style="margin-bottom:10px"><button class="btn btn-ghost btn-sm" data-act="cbm-payment-refresh">Refresh</button></div>
     <div class="table-scroll"><div id="cbm-payments-list"><div class="state-msg">Loading…</div></div></div>
    </div>
   </div>`);

  mk("pn-reportslog", `
   <div class="panel-head"><div><h2>Reports &amp; Activity Logs</h2><p class="panel-sub">Admin-only, read-only. Every row here is written automatically by the database — nothing on this screen can be edited or deleted.</p></div></div>
   <div class="card detail-card">
    <div class="tabs">
      <button class="tab-btn active" data-tab="rep-legal">Legal Content Audit</button>
      <button class="tab-btn" data-tab="rep-student">Student ID &amp; Certificate Audit</button>
    </div>
    <div class="tab-panel active" data-tab="rep-legal">
     <div class="toolbar-row" style="margin:10px 0">
      ${inp("rep-legal-search","Filter by action or table…")}
      <button class="btn btn-ghost btn-sm" data-act="rep-legal-search">Search</button>
     </div>
     <div class="table-scroll"><div id="rep-legal-table"><div class="state-msg">Loading…</div></div></div>
     <div class="pagination"><button class="btn btn-ghost btn-sm" id="rep-legal-more" style="display:none" onclick="repLoadLegal(false)">Load more</button></div>
    </div>
    <div class="tab-panel" data-tab="rep-student">
     <div class="toolbar-row" style="margin:10px 0">
      ${inp("rep-student-search","Filter by action or table…")}
      <button class="btn btn-ghost btn-sm" data-act="rep-student-search">Search</button>
     </div>
     <div class="table-scroll"><div id="rep-student-table"><div class="state-msg">Loading…</div></div></div>
     <div class="pagination"><button class="btn btn-ghost btn-sm" id="rep-student-more" style="display:none" onclick="repLoadStudent(false)">Load more</button></div>
    </div>
   </div>`);

  mk("pn-jlsccontent", `
   <div class="panel-head"><div><h2>JLSC Governance Control</h2><p class="panel-sub">Admin-only. Manage the JLSC Central Hub content shown on the public Law Students Councils page. Only records marked Published and Public are readable by visitors; private JLSC workflow records remain in their existing protected tables.</p></div></div>
   <div class="card detail-card" style="margin-bottom:14px">
    <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
     <div class="field-group"><label class="field-label">Slug *</label><input class="input" id="jlsc-gc-slug" placeholder="e.g. constitution"></div>
     <div class="field-group"><label class="field-label">Content type *</label><select class="input" id="jlsc-gc-type"><option value="overview">Overview</option><option value="constitution">Constitution</option><option value="rule">Rule</option><option value="duty_table">Duties table</option><option value="process_table">Process table</option><option value="policy">Policy</option></select></div>
     <div class="field-group"><label class="field-label">Sort order</label><input class="input" id="jlsc-gc-order" type="number" value="100"></div>
    </div>
    <div class="field-group"><label class="field-label">Title *</label><input class="input" id="jlsc-gc-title" placeholder="Public heading"></div>
    <div class="field-group"><label class="field-label">Summary</label><input class="input" id="jlsc-gc-summary" placeholder="Short explanatory summary"></div>
    <div class="field-group"><label class="field-label">Explanation / rule text</label><textarea class="input" id="jlsc-gc-body" rows="5" placeholder="Explain the rule or process in plain language"></textarea></div>
    <div class="field-group"><label class="field-label">Selected table rows (JSON array)</label><textarea class="input" id="jlsc-gc-table" rows="6" placeholder='[{"office":"President","duties":"..."}]'></textarea></div>
    <div class="form-actions"><label style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="jlsc-gc-public"> Public</label><select class="input" id="jlsc-gc-status" style="max-width:150px"><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select><button class="btn btn-primary btn-sm" data-act="jlsc-gc-save">Save content</button><button class="btn btn-ghost btn-sm" data-act="jlsc-gc-new">New record</button><span id="jlsc-gc-msg" class="field-msg"></span></div>
   </div>
   <div class="card detail-card"><div class="table-scroll"><div id="jlsc-gc-list"><div class="state-msg">Loading…</div></div></div></div>
   <div class="panel-head" style="margin-top:24px"><div><h2>Public JLSC Documents</h2><p class="panel-sub">Upload only files approved for public circulation. Files are stored in the existing public assets bucket; each uploaded file is immediately marked issued and public. Do not upload identity evidence, complaints, finance records or internal review files.</p></div></div>
   <div class="card detail-card" style="margin-bottom:14px">
    <div class="field-row" style="grid-template-columns:1fr 2fr">
     <div class="field-group"><label class="field-label" for="jlsc-doc-type">Document category *</label><select class="input" id="jlsc-doc-type"><option value="constitution">Constitution</option><option value="governance">Governance document</option><option value="rule">Rule / procedure</option><option value="policy">Policy</option><option value="terms">Public terms</option></select></div>
     <div class="field-group"><label class="field-label" for="jlsc-doc-title">Public title *</label><input class="input" id="jlsc-doc-title" maxlength="180" placeholder="e.g. JLSC Constitution — Approved Public Version"></div>
    </div>
    <div class="field-group"><label class="field-label" for="jlsc-doc-file">File (PDF, DOC, DOCX or TXT; maximum 25 MB) *</label><input class="input" id="jlsc-doc-file" type="file" accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"></div>
    <div class="form-actions"><label style="display:flex;align-items:flex-start;gap:7px;font-size:13px"><input type="checkbox" id="jlsc-doc-public-confirm"><span>I confirm this file contains only material approved for public release. Uploading makes the file directly accessible to anyone with its public link.</span></label></div>
    <div class="field-group"><label class="field-label" for="jlsc-doc-url">Published file URL (saved to the backend after upload)</label><input class="input" id="jlsc-doc-url" type="url" readonly placeholder="The public URL will appear here after upload"></div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="jlsc-doc-upload">Upload and publish</button><span id="jlsc-doc-msg" class="field-msg" role="status" aria-live="polite"></span></div>
   </div>
   <div class="card detail-card"><h3 style="margin:0 0 10px">Uploaded public documents</h3><div class="table-scroll"><div id="jlsc-doc-list"><div class="state-msg">Loading…</div></div></div></div>

   <div class="panel-head" style="margin-top:24px"><div><h2>Team Members (/my-teams)</h2><p class="panel-sub">Law Students Council (JLSC) team directory — Founder, National-Wide, Province-Wise, Province Chapters and Tehsil Level Cabinets. Full profile, photo and display controls. Never referred to as "Associations".</p></div></div>
   <div class="card detail-card" style="margin-bottom:14px">
    <div class="field-row" style="grid-template-columns:1fr 1fr 1fr 1fr">
     <div class="field-group"><label class="field-label">Full name *</label><input class="input" id="jtm-name" placeholder="e.g. Muhammad Junaid"></div>
     <div class="field-group"><label class="field-label">Role / short title *</label><input class="input" id="jtm-role" placeholder="e.g. Founder"></div>
     <div class="field-group"><label class="field-label">Title / designation</label><input class="input" id="jtm-title" placeholder="e.g. Founder — JurisCraft Pakistan (JLSC)"></div>
     <div class="field-group"><label class="field-label">Tier / Cabinet *</label><select class="input" id="jtm-team"><option value="">Loading cabinets…</option></select></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr">
     <div class="field-group"><label class="field-label">Institution / location</label><input class="input" id="jtm-location" placeholder="e.g. Department of Law, University of Okara · Dera Ghazi Khan, Pakistan"></div>
     <div class="field-group"><label class="field-label">Email (shown in bio if provided)</label><input class="input" id="jtm-email" type="email" placeholder="e.g. founder@juriscraftpakistan.com"></div>
    </div>
    <div class="field-group"><label class="field-label">Bio / highlights &amp; certifications</label><textarea class="input" id="jtm-bio" rows="5" placeholder="Short bio, then Highlights &amp; Leadership Roles and Certifications, one per line"></textarea></div>
    <div class="field-row" style="grid-template-columns:1fr 1fr 2fr">
     <div class="field-group"><label class="field-label">Display order</label><input class="input" id="jtm-order" type="number" value="1" min="0"></div>
     <div class="field-group"><label class="field-label">Verified</label><select class="input" id="jtm-verified"><option value="true">Verified</option><option value="false">Not yet verified</option></select></div>
     <div class="field-group"><label class="field-label">Photo (optional on create; max 5 MB)</label><input class="input" id="jtm-photo" type="file" accept="image/*"></div>
    </div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="jtm-save">Save team member</button><button class="btn btn-ghost btn-sm" data-act="jtm-new">Clear / new entry</button><span id="jtm-msg" class="field-msg" role="status" aria-live="polite"></span></div>
   </div>
   <div class="card detail-card">
    <div class="field-row" style="grid-template-columns:1fr 1fr">
     <div class="field-group"><label class="field-label">Filter by tier / cabinet</label><select class="input" id="jtm-filter-team"><option value="">All cabinets</option></select></div>
     <div class="field-group"><label class="field-label">Search by name or role</label><input class="input" id="jtm-search" placeholder="Search…"></div>
    </div>
    <div id="jlsc-team-photo-list"><div class="state-msg">Loading…</div></div>
   </div>`);

  mk("pn-jlscaccounts", `
   <div class="panel-head"><div><h2>JLSC Accounts, Central Cabinet &amp; Documents</h2><p class="panel-sub">Only an active JurisCraft Admin can create or approve appointments. Central Cabinet offices are assigned to the approved National Council. JLSC titles never change JurisCraft platform roles.</p></div></div>
   <div class="card detail-card" style="margin-bottom:14px"><h3>Choose a Central Cabinet officer or scoped JLSC office</h3><div class="field-row" style="grid-template-columns:1.2fr 1fr 1fr 1.2fr">
    <div class="field-group"><label class="field-label">Find JurisCraft account</label><input class="input" id="jlsc-admin-user-search" placeholder="Search account name"><select class="input" id="jlsc-admin-user" style="margin-top:7px"><option value="">Search, then select account</option></select></div>
    <div class="field-group"><label class="field-label">Appointment scope</label><select class="input" id="jlsc-admin-scope"><option value="central">Central Cabinet</option><option value="scoped">Regional, institution or society</option></select></div>
    <div class="field-group"><label class="field-label">Approved JLSC unit</label><select class="input" id="jlsc-admin-unit"><option value="">Loading approved units…</option></select></div>
    <div class="field-group"><label class="field-label">Office / designation</label><select class="input" id="jlsc-admin-code"><option value="">Loading designations…</option></select><input class="input" id="jlsc-admin-title" placeholder="Scoped office title, e.g. Society President" style="margin-top:7px"></div>
   </div><div class="field-row" style="grid-template-columns:1fr 1fr 2fr"><div class="field-group"><label class="field-label">Term starts</label><input class="input" id="jlsc-admin-starts" type="date"></div><div class="field-group"><label class="field-label">Term ends</label><input class="input" id="jlsc-admin-ends" type="date"></div><div class="form-actions" style="align-items:end"><button class="btn btn-primary btn-sm" data-act="jlsc-admin-appoint">Create pending appointment</button><span id="jlsc-admin-msg" class="field-msg" role="status" aria-live="polite"></span></div></div><p class="panel-sub">Every appointment remains pending until a second Admin approves it. National designations are restricted by the backend to the Pakistan / National Council unit.</p></div>
   <div class="card detail-card"><h3>Appointments</h3><div id="jlsc-admin-assignments"><div class="state-msg">Loading…</div></div></div>
   <div class="card detail-card" style="margin-top:14px"><h3>Public role profile &amp; duties</h3><p class="panel-sub">Update approved public fields for the selected active office-holder. Only Admins can publish this profile.</p><div class="field-group"><label class="field-label">Active assignment</label><select class="input" id="jlsc-profile-assignment"><option value="">Select active assignment</option></select></div><div class="field-row" style="grid-template-columns:1fr 2fr"><div class="field-group"><label class="field-label">Profile picture URL</label><input class="input" id="jlsc-profile-picture" type="url" placeholder="https://…"></div><div class="field-group"><label class="field-label">About</label><textarea class="input" id="jlsc-profile-about" rows="2"></textarea></div></div><div class="field-row" style="grid-template-columns:1fr 1fr"><div class="field-group"><label class="field-label">Responsibilities (one per line)</label><textarea class="input" id="jlsc-profile-responsibilities" rows="4"></textarea></div><div class="field-group"><label class="field-label">Duties (one per line)</label><textarea class="input" id="jlsc-profile-duties" rows="4"></textarea></div></div><div class="field-row" style="grid-template-columns:1fr 1fr"><div class="field-group"><label class="field-label">Accountability</label><textarea class="input" id="jlsc-profile-accountability" rows="3"></textarea></div><div class="field-group"><label class="field-label">Safeguard notice</label><textarea class="input" id="jlsc-profile-safeguard" rows="3"></textarea></div></div><div class="form-actions"><label><input type="checkbox" id="jlsc-profile-public"> Publish approved profile</label><button class="btn btn-primary btn-sm" data-act="jlsc-profile-save">Save role profile</button><span id="jlsc-profile-msg" class="field-msg" role="status" aria-live="polite"></span></div></div>
   <div class="card detail-card" style="margin-top:14px"><h3>Pending JLSC officer documents</h3><p class="panel-sub">President submissions remain private until an Admin reviews and issues them.</p><div id="jlsc-document-review-list"><div class="state-msg">Loading…</div></div></div>
   <div class="card detail-card" style="margin-top:14px"><h3>Admin document desk — appointment, oath, membership or certificate</h3><p class="panel-sub">Uploads stay in private storage; select an active assignment. Issuing a private file notifies the account owner.</p><div class="field-row" style="grid-template-columns:1fr 1fr 1fr"><div class="field-group"><label class="field-label">Portal assignment</label><select class="input" id="jlsc-admin-doc-assignment"><option value="">Select assignment</option></select></div><div class="field-group"><label class="field-label">Document type</label><select class="input" id="jlsc-admin-doc-type"><option value="appointment">Appointment letter</option><option value="oath">Oath</option><option value="membership">Membership record</option><option value="certificate">Certificate</option></select></div><div class="field-group"><label class="field-label">Document title</label><input class="input" id="jlsc-admin-doc-title" placeholder="Approved appointment letter"></div></div><div class="field-group"><label class="field-label">PDF, DOC, DOCX or TXT (max 25 MB)</label><input class="input" id="jlsc-admin-doc-file" type="file" accept=".pdf,.doc,.docx,.txt"></div><div class="form-actions"><button class="btn btn-primary btn-sm" data-act="jlsc-admin-doc-issue">Upload, issue &amp; notify</button><span id="jlsc-admin-doc-msg" class="field-msg" role="status" aria-live="polite"></span></div><div id="jlsc-admin-doc-list"></div></div>`);

  mk("pn-jlscportal", `<div class="panel-head"><div><h2>My JLSC Portal</h2><p class="panel-sub">Your authenticated account is linked to JLSC applications, active unit designations, private issued documents and account notifications. Access is limited to your own records and approved assignments.</p></div></div><div id="jlsc-portal-assignments"></div>`);

  mk("pn-admin", `
   <div class="panel-head"><div><h2>Legal Content Management</h2><p class="panel-sub">Admin-only. Every record is marked verified or not-yet-verified — nothing here is presented to the Drafting Studio as confirmed law until it is reviewed and verified. Writes are enforced server-side, not by this screen.</p></div></div>
   <div class="card detail-card">
    <div class="tabs">
      <button class="tab-btn active" data-tab="adm-pa">Practice Areas</button>
      <button class="tab-btn" data-tab="adm-st">Statutes</button>
      <button class="tab-btn" data-tab="adm-sec">Sections</button>
      <button class="tab-btn" data-tab="adm-bail">Bail Categories &amp; Grounds</button>
      <button class="tab-btn" data-tab="adm-case">Case-Law References</button>
      <button class="tab-btn" data-tab="adm-check">Court Checklists</button>
      <button class="tab-btn" data-tab="adm-import">Bulk Import (JSON)</button>
    </div>

    <div class="tab-panel active" data-tab="adm-pa">
      <div class="form-actions" style="margin-bottom:12px"><button class="btn btn-primary btn-sm" data-act="adm-pa-new">+ New practice area</button><span id="adm-pa-msg" class="field-msg"></span></div>
      <div class="table-scroll"><div id="adm-pa-list"><div class="state-msg">Loading…</div></div></div>
    </div>

    <div class="tab-panel" data-tab="adm-st">
      <div class="field-row" style="grid-template-columns:2fr 1fr 1fr 1.4fr auto">
        <div class="field-group" style="margin-bottom:0">${inp("adm-st-name","Act name *")}</div>
        <div class="field-group" style="margin-bottom:0">${inp("adm-st-year","Year","number")}</div>
        <div class="field-group" style="margin-bottom:0">${inp("adm-st-jur","Jurisdiction * (e.g. Federal, Punjab)")}</div>
        <div class="field-group" style="margin-bottom:0">${inp("adm-st-src","Citation/source URL (optional)")}</div>
        <button class="btn btn-primary btn-sm" data-act="adm-st-new">Add</button>
      </div>
      <div class="field-row" style="grid-template-columns:1.2fr 1.8fr">
        <div class="field-group" style="margin-bottom:0"><label class="field-label">Permanent PDF URL (optional)</label><input class="input" id="adm-st-pdf-url" type="url" placeholder="https://…/law.pdf"></div>
        <div class="field-group" style="margin-bottom:0"><label class="field-label">Upload PDF (optional, max 50 MB)</label><input class="input" id="adm-st-pdf-file" type="file" accept="application/pdf,.pdf"></div>
      </div>
      <p class="panel-sub" style="margin:8px 0 0">Use either a permanent PDF URL or upload the PDF into JurisCraft’s public Supabase Storage. The user-facing reader never relays or fetches a government website.</p>
      <div id="adm-st-msg" class="field-msg" style="margin-bottom:8px"></div>
      <div class="table-scroll"><div id="adm-st-list"><div class="state-msg">Loading…</div></div></div>
    </div>

    <div class="tab-panel" data-tab="adm-sec">
      <div class="field-row" style="grid-template-columns:1fr 1.4fr auto">
        <div class="field-group" style="margin-bottom:0"><select class="input" id="adm-sec-statute"><option value="">Select statute…</option></select></div>
        <div class="field-group" style="margin-bottom:0">${inp("adm-sec-search","Search by section no., heading or offence…")}</div>
        <button class="btn btn-ghost btn-sm" data-act="adm-sec-search">Search</button>
      </div>
      <div class="form-actions" style="margin:10px 0"><button class="btn btn-primary btn-sm" data-act="adm-sec-show-form">+ New section</button><span id="adm-sec-msg" class="field-msg"></span></div>

      <div class="card" id="adm-sec-form" style="display:none;padding:14px;margin-bottom:12px;border-color:var(--accent)">
        <h3 id="adm-sec-form-title" style="margin:0 0 10px;font-size:13px">New section</h3>
        <div class="field-row" style="grid-template-columns:1fr 2fr">
          <div class="field-group" style="margin-bottom:8px">${inp("adm-sec-f-num","Section number *")}</div>
          <div class="field-group" style="margin-bottom:8px">${inp("adm-sec-f-heading","Heading *")}</div>
        </div>
        <div class="field-group" style="margin-bottom:8px"><textarea class="input" id="adm-sec-f-desc" rows="4" placeholder="Offence description / verbatim text"></textarea></div>
        <div class="field-group" style="margin-bottom:8px"><textarea class="input" id="adm-sec-f-punishment" rows="2" placeholder="Punishment (optional)"></textarea></div>
        <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
          <div class="field-group" style="margin-bottom:8px">${inp("adm-sec-f-bailable","Bailable / Non-bailable")}</div>
          <div class="field-group" style="margin-bottom:8px">${inp("adm-sec-f-cognizable","Cognizable / Non-cognizable")}</div>
          <div class="field-group" style="margin-bottom:8px">${inp("adm-sec-f-compoundable","Compoundable status")}</div>
        </div>
        <div class="field-group" style="margin-bottom:8px">${inp("adm-sec-f-citation","Source citation (required for a brand-new section)")}</div>
        <div class="form-actions">
          <button class="btn btn-primary btn-sm" data-act="adm-sec-form-save">Save</button>
          <button class="btn btn-ghost btn-sm" data-act="adm-sec-form-cancel">Cancel</button>
        </div>
      </div>

      <div class="table-scroll"><div id="adm-sec-list"><div class="state-msg">Pick a statute to load its sections.</div></div></div>
    </div>

    <div class="tab-panel" data-tab="adm-bail">
      <p class="panel-sub" style="margin-top:0">Each of the 12 bail types must have its own statutory basis, its own fact-questions and its own grounds — never one generic template reused for all.</p>
      <div class="table-scroll"><div id="adm-bail-list"><div class="state-msg">Loading…</div></div></div>
      <h3 style="margin-top:22px;font-size:14px">Grounds library</h3>
      <div class="field-row" style="grid-template-columns:1.4fr auto">
        <div class="field-group" style="margin-bottom:0"><select class="input" id="adm-grd-bail"><option value="">Select bail category…</option></select></div>
        <button class="btn btn-ghost btn-sm" data-act="adm-grd-load">Load grounds</button>
      </div>
      <div class="form-actions" style="margin:10px 0"><button class="btn btn-primary btn-sm" data-act="adm-grd-new">+ New ground</button><span id="adm-grd-msg" class="field-msg"></span></div>
      <div class="table-scroll"><div id="adm-grd-list"><div class="state-msg">Pick a bail category to load its grounds.</div></div></div>
    </div>
    <div class="tab-panel" data-tab="adm-case">
      <p class="panel-sub" style="margin-top:0">Never fabricate a case-law citation. Every entry needs a real court/reporter/year — unverified entries stay flagged and must not be presented to the drafting engine as confirmed.</p>
      <div class="field-row" style="grid-template-columns:1fr auto">
        <div class="field-group" style="margin-bottom:0"><select class="input" id="adm-case-bail"><option value="">Filter by bail category (optional)…</option></select></div>
        <button class="btn btn-ghost btn-sm" data-act="adm-case-load">Load</button>
      </div>
      <div class="form-actions" style="margin:10px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn btn-primary btn-sm" data-act="adm-case-new">+ New citation</button>
        <button class="btn btn-ghost btn-sm" data-act="adm-pcl-import" style="border-color:var(--accent);color:var(--accent)">🔍 Import from Pakistan Case Law</button>
        <input class="input" id="adm-pcl-query" placeholder="Search term for Pakistan Case Law…" style="max-width:280px;height:30px;font-size:12.5px">
        <span id="adm-case-msg" class="field-msg"></span>
      </div>
      <div id="adm-pcl-import-results" style="display:none;margin-bottom:12px"></div>
      <div class="table-scroll"><div id="adm-case-list"><div class="state-msg">Loading…</div></div></div>
      <hr style="margin:22px 0;border-color:var(--border)">
      <p class="panel-sub" style="margin-top:0"><strong>Published judgments (richer, modern records).</strong> This is the second table the public Legal Research page reads for case law — court label, decision date, summary, holding, ratio — and, unlike the citations above, a row here only shows on the frontend once you mark it Published below.</p>
      <div class="form-actions" style="margin:10px 0"><button class="btn btn-primary btn-sm" data-act="adm-judg-new">+ New judgment</button><span id="adm-judg-msg" class="field-msg"></span></div>
      <div class="table-scroll"><div id="adm-judg-list"><div class="state-msg">Loading…</div></div></div>
    </div>
    <div class="tab-panel" data-tab="adm-check">
      <p class="panel-sub" style="margin-top:0">Checklist items are court-specific. Never apply Supreme Court requirements to a lower court, or vice versa.</p>
      <div class="field-row" style="grid-template-columns:1fr 1fr auto">
        <div class="field-group" style="margin-bottom:0"><select class="input" id="adm-chk-doctype"><option value="">Select document type…</option></select></div>
        <div class="field-group" style="margin-bottom:0"><select class="input" id="adm-chk-court"><option value="">Select court…</option></select></div>
        <button class="btn btn-ghost btn-sm" data-act="adm-chk-load">Load</button>
      </div>
      <div class="form-actions" style="margin:10px 0"><button class="btn btn-primary btn-sm" data-act="adm-chk-new">+ New checklist item</button><span id="adm-chk-msg" class="field-msg"></span></div>
      <div class="table-scroll"><div id="adm-chk-list"><div class="state-msg">Pick a document type and court to load its checklist.</div></div></div>
    </div>
    <div class="tab-panel" data-tab="adm-import">
      <p class="panel-sub" style="margin-top:0">Paste JSON below, or <button class="btn btn-ghost btn-sm" style="display:inline-flex;vertical-align:middle" data-act="adm-import-load-example">Load example</button> to see a working one. Validation is all-or-nothing — one bad row anywhere rejects the whole file with a full error list, naming the exact section/row/field. Every imported row is forced to <b>not_yet_verified</b> — you still verify each one in the tabs above.</p>

      <div class="card" style="padding:14px;margin-bottom:12px">
        <div class="fc-head" style="margin-bottom:6px"><h3 style="margin:0;font-size:13px">What each section needs</h3><button class="btn-icon" data-act="adm-import-schema-toggle" title="Show/hide"><span class="ic ic-sm ic-chev" id="adm-import-schema-chev"></span></button></div>
        <div id="adm-import-schema" style="display:none;font-size:12px;line-height:1.7">
          <table class="dtable" style="width:100%;border-collapse:collapse">
            <tr style="color:var(--muted);text-align:left"><th style="padding:3px 6px">Section</th><th>Required fields</th><th>Links to…</th></tr>
            <tr><td style="padding:3px 6px"><code>practice_areas</code></td><td><code>name</code></td><td>— (give it a <code>temp_id</code> so other rows can reference it)</td></tr>
            <tr><td style="padding:3px 6px"><code>statutes</code></td><td><code>name</code>, <code>jurisdiction</code></td><td>— (give it a <code>temp_id</code> too)</td></tr>
            <tr><td style="padding:3px 6px"><code>statute_sections</code></td><td><code>section_number</code>, <code>heading</code></td><td><code>statute_ref</code> → a statute's <code>temp_id</code> above</td></tr>
            <tr><td style="padding:3px 6px"><code>bail_categories</code></td><td><code>name</code>, <code>statutory_basis</code></td><td>— (give it a <code>temp_id</code> too)</td></tr>
            <tr><td style="padding:3px 6px"><code>grounds_library</code></td><td><code>ground_text</code></td><td><code>bail_category_ref</code> → a bail category's <code>temp_id</code> above</td></tr>
            <tr><td style="padding:3px 6px"><code>case_law_references</code></td><td><code>citation_text</code> or <code>case_title</code></td><td><code>bail_category_ref</code> (optional)</td></tr>
            <tr><td style="padding:3px 6px"><code>court_checklists</code></td><td><code>item_text</code>, <code>document_type_id</code>, <code>court_id</code></td><td>real UUIDs of <b>existing</b> document types/courts — use the lookup below ↓</td></tr>
          </table>
          <p style="color:var(--muted);margin:8px 0 0"><code>temp_id</code> is any short label you invent (e.g. <code>"pa1"</code>) just for this one paste — it lets a <code>statute_sections</code> row say "I belong to the statute I just created above" without knowing its real database ID.</p>
        </div>
      </div>

      <div class="card" style="padding:14px;margin-bottom:12px">
        <div class="fc-head" style="margin-bottom:6px"><h3 style="margin:0;font-size:13px">Find a document type / court ID</h3><p class="panel-sub" style="margin:2px 0 0;font-size:11.5px">Only <code>court_checklists</code> needs real UUIDs. Pick below and copy — this does not query the AI, it reads your existing data.</p></div>
        <div class="field-row" style="grid-template-columns:1fr 1fr">
          <div class="field-group" style="margin-bottom:0">
            <label class="field-label">Document type</label>
            <select class="input" id="adm-import-lookup-dt"><option value="">Loading…</option></select>
          </div>
          <div class="field-group" style="margin-bottom:0">
            <label class="field-label">Court</label>
            <select class="input" id="adm-import-lookup-court"><option value="">Loading…</option></select>
          </div>
        </div>
        <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <code id="adm-import-lookup-out" style="font-size:11.5px;background:var(--surface-2);padding:4px 8px;border-radius:6px">Pick both above…</code>
          <button class="btn btn-ghost btn-sm" data-act="adm-import-lookup-copy">Copy</button>
        </div>
      </div>

      <div class="card" style="padding:14px;margin-bottom:12px;border-color:var(--accent)">
        <div class="fc-head" style="margin-bottom:6px"><h3 style="margin:0;font-size:13px">Load a full Act from a JSON file (PPC, Constitution, or any Act in the same shape)</h3></div>
        <p class="panel-sub" style="margin:2px 0 10px;font-size:11.5px">Pick the file and the statute it belongs to. Large Acts are imported in safe batches automatically (so one bad row only fails its own batch, not all 586/288 rows) — <b>everything still lands as not_yet_verified</b>, exactly like a manual paste.</p>
        <div class="field-row" style="grid-template-columns:1fr 1fr auto">
          <div class="field-group" style="margin-bottom:0">
            <label class="field-label">Target statute</label>
            <select class="input" id="adm-import-file-statute"><option value="">Select statute…</option></select>
          </div>
          <div class="field-group" style="margin-bottom:0">
            <label class="field-label">JSON file</label>
            <input class="input" type="file" id="adm-import-file-input" accept=".json">
          </div>
          <button class="btn btn-primary btn-sm" data-act="adm-import-file-run" style="align-self:end">Import file</button>
        </div>
        <div id="adm-import-file-progress" style="margin-top:10px;display:none">
          <div style="background:var(--surface-2);border-radius:999px;height:7px;overflow:hidden"><div id="adm-import-file-bar" style="background:var(--accent);height:100%;width:0%;transition:width .15s"></div></div>
          <div id="adm-import-file-log" style="font-size:11.5px;color:var(--muted);margin-top:6px;max-height:140px;overflow:auto;font-family:monospace;white-space:pre-wrap"></div>
        </div>
      </div>

      <textarea class="input" id="adm-import-json" dir="auto" rows="14" placeholder='{"practice_areas":[{"temp_id":"pa1","name":"Cyber Crime Law"}], "statutes":[...], ...}' style="font-family:monospace;font-size:12.5px"></textarea>
      <div class="form-actions" style="margin:10px 0">
        <button class="btn btn-ghost btn-sm" data-act="adm-import-validate">Validate only</button>
        <button class="btn btn-primary btn-sm" data-act="adm-import-run">Validate &amp; Import</button>
        <span id="adm-import-msg" class="field-msg"></span>
      </div>
      <div id="adm-import-result"></div>
    </div>
   </div>`);

  mk("pn-myid", `
   <div class="panel-head"><div><h2>My Profile</h2><p class="panel-sub">Your profile and official student ID card. My Courses, Results and Certificates each have their own section — in the sidebar, or via the Teaching Hub shortcuts.</p></div></div>
   <div class="card form-card">
    <div class="fc-head"><h3>My Profile</h3></div>
    <div class="field-group" id="pe-member-id-wrap" style="display:none;margin-bottom:10px"><label class="field-label">Member ID</label><div><span class="badge" id="pe-member-id"></span></div></div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
     <div class="field-group"><label class="field-label">Full name</label><input class="input" id="pe-name"></div>
     <div class="field-group"><label class="field-label">Father's name</label><input class="input" id="pe-fathers-name"></div>
     <div class="field-group"><label class="field-label">WhatsApp number (so admins/teachers can message you)</label><input class="input" id="pe-whatsapp" placeholder="923001234567 — country code, no + or spaces"></div>
     <div class="field-group"><label class="field-label">CNIC</label><input class="input" id="pe-cnic" placeholder="XXXXX-XXXXXXX-X"><div class="field-msg" id="pe-cnic-note"></div></div>
     <div class="field-group"><label class="field-label">Student ID number</label><input class="input" id="pe-student-id"></div>
     <div class="field-group"><label class="field-label">Preferred event category</label><input class="input" id="pe-event-category"></div>
    </div>
    <div class="field-group" id="pe-student-block" style="display:none">
     <label class="field-label">Institution</label>
     <div id="pe-institution-selected" class="field-msg" style="display:none;margin-bottom:4px"></div>
     <input class="input" id="pe-institution-search" placeholder="Search your college/university" autocomplete="off">
     <input type="hidden" id="pe-institution-id">
     <div id="pe-institution-results" class="su-inst-results" style="display:none"></div>
     <button type="button" class="btn btn-ghost btn-sm" id="pe-institution-add-toggle" style="margin-top:6px">+ My institution isn't listed</button>
     <div id="pe-institution-new-group" style="display:none;margin-top:6px">
      <input class="input" id="pe-institution-new" placeholder="Type your institution's name">
      <div class="field-msg">Admin will review and add it to the directory.</div>
     </div>
     <div class="field-group" style="margin-top:10px"><label class="field-label">Student card (image)</label>
      <div id="pe-student-card-current" style="display:none;margin-bottom:6px"></div>
      <input class="input" id="pe-student-card-file" type="file" accept="image/*">
     </div>
    </div>
    <p class="panel-sub" style="margin:4px 0 0">Changing your institution submits it for Admin review if it isn't already in our directory. Uploading a new student card replaces the old one.</p>
    <div class="field-group"><label class="field-label">Profile photo (image, max 5MB)</label><input class="input" id="pe-photo-file" type="file" accept="image/*"></div>
    <div class="form-actions">
      <button class="btn btn-primary btn-sm" data-act="pe-save">Save profile</button>
      <a class="btn btn-ghost btn-sm" id="pe-message-admin" href="#" target="_blank" rel="noopener" style="display:none;color:#25d366">Message Admin (WhatsApp)</a>
      <span id="pe-msg" class="field-msg"></span>
    </div>
   </div>
   <div id="pe-directory-link-wrap" style="display:none;margin-top:12px"></div>
   <div id="myid-card-wrap"><div class="state-msg">Loading…</div></div>`);

  // "My Courses" — split out of "My Profile" into its own panel so enrollment
  // and course hierarchy (Courses → Category → Course → Semester/Module) have
  // a dedicated, uncluttered flow (previously crammed under My Profile).
  mk("pn-mycourses", `
   <div class="panel-head"><div><h2>My Courses</h2><p class="panel-sub">Your enrolled courses with progress, lectures, notes and quizzes — and every other published course, grouped by category, that you can still enrol in.</p></div></div>
   <div class="jc-learning-shell">
    <div class="jc-learning-section-head"><div><h3>Enrolled</h3><p class="panel-sub">Continue where you left off or open the course curriculum.</p></div></div>
    <div id="myid-courses-wrap"><div class="state-msg">Loading your courses…</div></div>
    <div class="jc-learning-section-head jc-learning-section-divider"><div><h3>Available Courses</h3><p class="panel-sub">Published courses are grouped by track and semester.</p></div></div>
    <div id="myid-available-wrap"><div class="state-msg">Loading available courses…</div></div>
    <div class="jc-learning-section-head jc-learning-section-divider"><div><h3>Payment requests</h3><p class="panel-sub">Track manual payment review without changing enrollment access.</p></div></div>
    <div id="myid-payment-wrap"><div class="state-msg">Loading payment history…</div></div>
   </div>`);

  mk("pn-courses", `
   <div class="panel-head"><div><h2>Courses</h2><p class="panel-sub">Build the Course/Training/Webinar/Workshop/Seminar → Module → Unit → Lecture hierarchy. Enrolled users get notes, assignments and lecture presentations in their portal under "My ID &amp; Certificates" regardless of format.</p></div></div>
   <div class="card form-card">
    <div class="fc-head"><h3>New entry</h3></div>
    <div class="field-row" style="grid-template-columns:2fr 2fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Title (English) *</label><input class="input" id="crs-title"></div>
      <div class="field-group"><label class="field-label">Title (Urdu)</label><input class="input" id="crs-title-ur" dir="rtl"></div>
      <div class="field-group"><label class="field-label">Track</label><select class="input" id="crs-track">${Object.entries(TRACK_LABELS).map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join("")}</select></div>
      <div class="field-group"><label class="field-label">Semester #</label><input class="input" id="crs-sem" type="number" min="1" max="10"></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 3fr">
      <div class="field-group"><label class="field-label">Format</label><select class="input" id="crs-format">${FORMAT_KEYS.map(k => `<option value="${k}">${esc(FORMAT_LABELS[k])}</option>`).join("")}</select></div>
      <div class="field-group"><label class="field-label" style="visibility:hidden">.</label><p class="panel-sub" style="margin:0;align-self:center">Track/Semester apply to Courses only — leave the defaults for Trainings, Webinars, Workshops and Sessions &amp; Seminars.</p></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Description</label><textarea class="input" id="crs-desc" rows="2"></textarea></div>
      <div class="field-group"><label class="field-label">Advertisement / Poster (Trainings &amp; Workshops)</label><input class="input" id="crs-poster" type="file" accept="image/*"></div>
    </div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="crs-create">Create course</button><span id="crs-msg" class="field-msg"></span></div>
   </div>
   <div id="crs-list"><div class="state-msg">Loading…</div></div>
   <div id="crs-detail" style="display:none;margin-top:16px"></div>`);

  mk("pn-teachercoursenotes", `
   <div class="panel-head"><div><h2>Course Notes Management</h2><p class="panel-sub">Create, draft, edit and publish lecture and course-level notes for the courses you teach. Separate from Course &amp; Batch Management — use "Courses" to build the module/unit/lecture structure first.</p></div></div>
   <div class="card form-card">
    <div class="field-group"><label class="field-label">Course</label><select class="input" id="tcn-course"><option value="">Select a course…</option></select></div>
   </div>
   <div id="tcn-detail"><div class="state-msg">Select a course above to manage its notes.</div></div>`);

  mk("pn-apptemplates", `
   <div class="panel-head"><div><h2>Application Templates</h2><p class="panel-sub">Add, edit or retire the Application Module templates (bail, injunctions, FIR applications, etc.) used in the Applications drafting tool.</p></div></div>
   <div class="card form-card">
    <div class="fc-head"><h3 id="apt-form-title">New template</h3></div>
    <input type="hidden" id="apt-edit-id">
    <div class="field-row" style="grid-template-columns:1fr 2fr 2fr">
      <div class="field-group"><label class="field-label">Category *</label><select class="input" id="apt-category"><option value="">Loading…</option></select></div>
      <div class="field-group"><label class="field-label">Name (English) *</label><input class="input" id="apt-name"></div>
      <div class="field-group"><label class="field-label">Name (Urdu)</label><input class="input" id="apt-name-ur" dir="rtl"></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 2fr 1fr">
      <div class="field-group"><label class="field-label">Legal basis</label><input class="input" id="apt-basis" placeholder="e.g. Section 498 CrPC"></div>
      <div class="field-group"><label class="field-label">Forum</label><input class="input" id="apt-forum" placeholder="e.g. Sessions Court"></div>
      <div class="field-group"><label class="field-label">Sort order</label><input class="input" id="apt-sort" type="number" value="0"></div>
    </div>
    <div class="field-group"><label class="field-label">Purpose</label><input class="input" id="apt-purpose"></div>
    <div class="field-group"><label class="field-label">Who can file (English, one per line)</label><textarea class="input" id="apt-who" rows="2"></textarea></div>
    <div class="field-group"><label class="field-label">Prayer / relief sought</label><textarea class="input" id="apt-prayer" rows="2"></textarea></div>
    <div class="field-group"><label class="field-label">Required documents (one per line)</label><textarea class="input" id="apt-documents" rows="3"></textarea></div>
    <div class="field-group"><label class="field-label">Extra fields (JSON array — [key, label_en, label_ur, type, required]) <span style="color:var(--muted)">optional</span></label><textarea class="input" id="apt-extra-fields" rows="3" style="font-family:monospace;font-size:12px" placeholder='[["property_desc","Property description","جائیداد کی تفصیل","textarea",true]]'></textarea></div>
    <div class="field-group"><label class="field-label">Note</label><textarea class="input" id="apt-note" rows="2"></textarea></div>
    <div class="field-row" style="grid-template-columns:1fr 1fr">
      <div class="field-group" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="apt-affidavit" style="width:auto"><label class="field-label" style="margin:0" for="apt-affidavit">Requires affidavit</label></div>
      <div class="field-group" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="apt-verification" style="width:auto"><label class="field-label" style="margin:0" for="apt-verification">Requires verification</label></div>
    </div>
    <div class="form-actions">
      <button class="btn btn-primary btn-sm" data-act="apt-save">Save template</button>
      <button class="btn btn-ghost btn-sm" data-act="apt-cancel-edit" id="apt-cancel-edit" style="display:none">Cancel edit</button>
      <span id="apt-msg" class="field-msg"></span>
    </div>
   </div>
   <div id="apt-list"><div class="state-msg">Loading…</div></div>
   <div class="panel-head" style="margin-top:24px"><div><h3>Drafting Studio Word templates</h3><p class="panel-sub">Admin-only upload and organization for .doc and .docx files shown to verified Drafting Studio users.</p></div></div>
   <div class="card form-card">
    <div class="field-row" style="grid-template-columns:1fr 2fr 2fr">
      <div class="field-group"><label class="field-label">Category *</label><input class="input" id="dt-category" placeholder="e.g. Bail, Family, Civil"></div>
      <div class="field-group"><label class="field-label">Template title *</label><input class="input" id="dt-title" placeholder="e.g. Bail Application"></div>
      <div class="field-group"><label class="field-label">Display order</label><input class="input" id="dt-sort" type="number" value="0"></div>
    </div>
    <div class="field-group"><label class="field-label">Description</label><input class="input" id="dt-description" placeholder="Short description shown on the template card"></div>
    <div class="field-group"><label class="field-label">Word file (.doc or .docx) *</label><input class="input" id="dt-file" type="file" accept=".doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" style="padding:8px"><div style="font-size:11px;color:var(--muted);margin-top:4px">Private storage; maximum 25 MB. Only verified Drafting Studio users can read active files.</div></div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="dt-upload">Upload Word template</button><span id="dt-msg" class="field-msg"></span></div>
   </div>
   <div id="dt-list"><div class="state-msg">Loading Word templates…</div></div>`);

  mk("pn-studentids", `
   <div class="panel-head"><div><h2>Student IDs</h2><p class="panel-sub">Issue, renew or revoke student ID cards. Only admins can see this page.</p></div></div>
   <div class="card form-card">
    <div class="fc-head"><h3>Issue a new ID card</h3></div>
    <div class="field-row" style="grid-template-columns:2fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Student *</label><select class="input" id="sid-user"><option value="">Loading students…</option></select></div>
      <div class="field-group"><label class="field-label">Card type</label><select class="input" id="sid-type"><option value="llb_student">LL.B Student</option><option value="judiciary_prep">Judiciary Prep</option><option value="verified_lawyer">Verified Lawyer</option><option value="teacher_staff">Teacher / Staff</option><option value="individual">Individual / General Member</option></select></div>
      <div class="field-group"><label class="field-label">Valid until *</label><input class="input" id="sid-valid-until" type="date"></div>
    </div>
    <div class="field-row">
      <div class="field-group"><label class="field-label">Photo (optional — uses avatar if blank)</label><input class="input" id="sid-photo-file" type="file" accept="image/*"></div>
    </div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="sid-issue">Issue card</button><span id="sid-msg" class="field-msg"></span></div>
   </div>
   <div class="toolbar-row"><div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="sid-search" placeholder="Search issued cards…"></div></div>
   <div class="card"><div class="table-scroll"><div id="sid-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-idverify", `
   <div class="panel-head"><div><h2>Identity Verifications</h2><p class="panel-sub">Review lawyer face-liveness selfies and student ID cards submitted at signup or on "Complete your profile". Only admins can see this page.</p></div></div>
   <div class="toolbar-row">
     <div class="tabs-sm" id="idv-status-tabs">
       <button type="button" class="tab-sm is-active" data-idv-status="pending">Pending</button>
       <button type="button" class="tab-sm" data-idv-status="approved">Approved</button>
       <button type="button" class="tab-sm" data-idv-status="rejected">Rejected</button>
       <button type="button" class="tab-sm" data-idv-status="all">All</button>
     </div>
     <div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="idv-search" placeholder="Search by name or email…"></div>
   </div>
   <div id="idv-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-instapprove", `
   <div class="panel-head"><div><h2>Institution Approvals</h2><p class="panel-sub">Approve a user-submitted college or university name into the institutions directory, or reject it. Only admins can see this page.</p></div></div>
   <div class="toolbar-row"><div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="inst-search" placeholder="Search pending submissions…"></div></div>
   <div id="inst-pending-list"><div class="state-msg">Loading…</div></div>
   <div class="panel-head" style="margin-top:24px"><div><h3>Approved institutions directory</h3><p class="panel-sub">Every institution students can currently select at signup.</p></div></div>
   <div class="card"><div class="table-scroll"><div id="inst-approved-list"><div class="state-msg">Loading…</div></div></div></div>`);

  mk("pn-certmgr", `
   <div class="panel-head"><div><h2>Certificates</h2><p class="panel-sub" id="cert-hub-sub">Course-completion certificates auto-issue on a passing Course Final Test; you can also issue or edit one manually here. Only Admin can create, edit or issue — recipients only ever view/download what's issued to them.</p></div></div>
   <!-- Read-only view for every non-Admin role (Teacher, Student, Lawyer, Client, etc.) —
        just the certificates issued to the signed-in user, same list that used to be
        reachable only from My Profile. Shown/hidden by openCertificatesHub(). -->
   <div id="cert-hub-own" style="display:none"><div class="state-msg">Loading…</div></div>
   <div id="cert-hub-admin">
   <div class="card form-card">
    <div class="fc-head"><h3>Issue or edit a certificate</h3></div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Existing certificate (optional)</label><select class="input" id="cert-existing"><option value="">+ New certificate…</option></select></div>
      <div class="field-group"><label class="field-label">Student *</label><select class="input" id="cert-user"><option value="">Loading students…</option></select></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Title *</label><input class="input" id="cert-title" placeholder="e.g. Certificate of Completion — Contract Law"></div>
      <div class="field-group"><label class="field-label">Short description (shown on the certificate)</label><input class="input" id="cert-desc" placeholder="One line about what this certifies"></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr 2fr">
      <div class="field-group"><label class="field-label">Type</label><select class="input" id="cert-type"><option value="manual">Manual / Other</option><option value="course_completion">Course Completion</option><option value="judiciary_prep_completion">Judiciary Prep Completion</option><option value="top_scorer">Top Scorer</option></select></div>
      <div class="field-group"><label class="field-label">Course (optional)</label><select class="input" id="cert-course"><option value="">—</option></select></div>
      <div class="field-group"><label class="field-label">Webinar (optional)</label><select class="input" id="cert-webinar"><option value="">—</option></select></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Certificate image (optional)</label><input class="input" type="file" accept="image/*" id="cert-image-file"><span class="field-msg">Shown on the certificate preview, PDF and print.</span></div>
      <div class="field-group"><label class="field-label">&nbsp;</label><div id="cert-image-preview" style="font-size:11px;color:var(--muted)"></div></div>
    </div>
    <div class="form-actions">
      <button class="btn btn-sm" data-act="cert-preview">Preview certificate</button>
      <button class="btn btn-primary btn-sm" data-act="cert-issue">Save &amp; issue</button>
      <span id="cert-msg" class="field-msg"></span>
    </div>
   </div>
   <div id="cert-preview-wrap" style="margin:16px 0;display:none"></div>
   <div class="toolbar-row"><div class="search-wrap" style="max-width:280px"><span class="ic ic-search"></span><input class="search-input" style="background:var(--surface)" id="cert-search" placeholder="Search certificates…"></div></div>
   <div class="card"><div class="table-scroll"><div id="cert-list"><div class="state-msg">Loading…</div></div></div></div>
   </div>`);

  // Teaching Hub — Courses / Trainings / Workshops: read-only browse + Enroll for
  // everyone; Admin and Teacher (own courses only — see hubCanManageCourse()) also
  // get Manage/Publish here, same rule as the "courses" builder panel. These three
  // reuse the `courses` table filtered by `format`, same table the builder writes
  // to — nothing new in the database, just a dedicated, student-facing view of it
  // instead of everything mixed together under "Available Courses".
  mk("pn-coursehub", `
   <div class="panel-head studio-subhead"><div><p class="panel-sub" style="margin:0">Structured courses you can enrol in and follow.</p></div></div>
   <div id="hub-course-list"><div class="state-msg">Loading…</div></div>`);
  mk("pn-traininghub", `
   <div class="panel-head studio-subhead"><div><p class="panel-sub" style="margin:0">Trainings open for enrolment.</p></div></div>
   <div id="hub-training-list"><div class="state-msg">Loading…</div></div>`);
  mk("pn-workshophub", `
   <div class="panel-head studio-subhead"><div><p class="panel-sub" style="margin:0">Workshops open for enrolment.</p></div></div>
   <div id="hub-workshop-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-webinars", `
   <!-- Teaching Hub tab 4/7 — shares #hub-subtabs with Courses, Trainings, Workshops,
        Assignments, Results and Course Notes. -->
   <div class="panel-head studio-subhead"><div><p class="panel-sub" style="margin:0">Live sessions and recordings for students and the public.</p></div></div>
   <div class="card form-card" id="webinar-form" style="display:none">
    <div class="fc-head"><h3>Schedule a webinar</h3></div>
    <div class="field-row" style="grid-template-columns:2fr 1fr">
      <div class="field-group"><label class="field-label">Title *</label><input class="input" id="wb-title" placeholder="e.g. Intro to Civil Procedure"></div>
      <div class="field-group"><label class="field-label">Speaker</label><input class="input" id="wb-speaker" placeholder="e.g. Sir Imtiaz"></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 2fr 2fr">
      <div class="field-group"><label class="field-label">Date &amp; time *</label><input class="input" id="wb-when" type="datetime-local"></div>
      <div class="field-group"><label class="field-label">Join link (live)</label><input class="input" id="wb-join" placeholder="Zoom / Meet / YouTube live link"></div>
      <div class="field-group"><label class="field-label">Recording link (after it ends)</label><input class="input" id="wb-recording" placeholder="YouTube link, optional"></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr">
      <div class="field-group"><label class="field-label">Duration (minutes)</label><input class="input" id="wb-duration" type="number" min="1" placeholder="e.g. 60"></div>
      <div class="field-group"><label class="field-label">WhatsApp contact (so attendees can message you)</label><input class="input" id="wb-whatsapp" placeholder="923001234567 — country code, no + or spaces"></div>
    </div>
    <p class="panel-sub" style="margin:4px 0 0">Attendance opens automatically when the webinar ends (duration after the start time) and stays open for 10 minutes. You can change this later from each webinar's attendance roster.</p>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Description</label><textarea class="input" id="wb-desc" rows="3"></textarea></div>
      <div class="field-group"><label class="field-label">Advertisement / Poster</label><input class="input" id="wb-poster" type="file" accept="image/*"></div>
    </div>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="wb-save">Save webinar</button><span id="wb-msg" class="field-msg"></span></div>
   </div>
   <div id="webinars-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-attendance", `
   <!-- Unified Attendance & Timetable Management System — one shared module for
        Webinars, Workshops, Classes and Trainings (event_sessions + session_attendance,
        migration 2026-12-17). Attendees get a Mark Attendance button that is only live
        inside the session's time window + grace period; Admin/Teacher get Extend,
        Roster (manual override with mandatory reason, logged to attendance_audit_log),
        Bulk mark-absent and CSV export. -->
   <div class="panel-head studio-subhead">
     <div><p class="panel-sub" style="margin:0">One shared attendance system for Webinars, Workshops, Classes and Trainings.</p></div>
     <div class="toolbar-row" style="gap:6px" id="att-cat-tabs">
       <button type="button" class="btn btn-sm att-cat-btn active" data-cat="all">All</button>
       <button type="button" class="btn btn-sm att-cat-btn" data-cat="webinar">Webinars</button>
       <button type="button" class="btn btn-sm att-cat-btn" data-cat="workshop">Workshops</button>
       <button type="button" class="btn btn-sm att-cat-btn" data-cat="class">Classes</button>
       <button type="button" class="btn btn-sm att-cat-btn" data-cat="training">Trainings</button>
     </div>
   </div>
   <div class="card form-card" id="att-form" style="display:none">
    <div class="fc-head"><h3>Schedule a session</h3></div>
    <div class="field-row" style="grid-template-columns:1fr 2fr 1fr">
      <div class="field-group"><label class="field-label">Category *</label>
        <select class="input" id="att-category"><option value="webinar">Webinar</option><option value="workshop">Workshop</option><option value="class">Class</option><option value="training">Training</option></select>
      </div>
      <div class="field-group"><label class="field-label">Title *</label><input class="input" id="att-title" placeholder="e.g. Civil Procedure — Week 4"></div>
      <div class="field-group"><label class="field-label">Speaker / Teacher</label><input class="input" id="att-speaker"></div>
    </div>
    <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
      <div class="field-group"><label class="field-label">Start time *</label><input class="input" id="att-start" type="datetime-local"></div>
      <div class="field-group"><label class="field-label">End time *</label><input class="input" id="att-end" type="datetime-local"></div>
      <div class="field-group"><label class="field-label">Grace period (minutes)</label><input class="input" id="att-grace" type="number" min="0" value="15"></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Join link (live)</label><input class="input" id="att-join" placeholder="Zoom / Meet / YouTube live link"></div>
      <div class="field-group"><label class="field-label">Recording link</label><input class="input" id="att-recording" placeholder="optional"></div>
    </div>
    <div class="field-row" style="grid-template-columns:2fr 2fr">
      <div class="field-group"><label class="field-label">Description</label><textarea class="input" id="att-desc" rows="2"></textarea></div>
      <div class="field-group"><label class="field-label">WhatsApp contact</label><input class="input" id="att-whatsapp" placeholder="923001234567"></div>
    </div>
    <p class="panel-sub" style="margin:4px 0 0">Attendance opens at start time and stays open until end time + grace period — extend it anytime from the roster below.</p>
    <div class="form-actions"><button class="btn btn-primary btn-sm" data-act="att-save">Save session</button><span id="att-msg" class="field-msg"></span></div>
   </div>
   <div id="attendance-sessions-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-assignments", `
   <!-- Teaching Hub tab 2/3 — a flat, webinar-independent list of all assignments,
        so members don't have to open each webinar to find one. Reuses the exact
        same loadAssignmentsPanel()/renderAssignmentSubBlock() logic as before;
        only the entry point (one flat list instead of nested under each webinar)
        is new. -->
   <div class="panel-head studio-subhead"><div><p class="panel-sub" style="margin:0">All assignments across every webinar — post new work, submit yours, or grade submissions, all in one place.</p></div></div>
   <div id="assignments-hub-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-results", `
   <!-- Teaching Hub tab 3/3 — shares #hub-subtabs with Webinars and Assignments. -->
   <div class="panel-head studio-subhead"><div><h3 style="margin:0 0 2px">Assignment Results</h3><p class="panel-sub" style="margin:0">Assignment results your teacher has announced publicly. This is separate from quiz scores, which appear under each course's quiz list in My Courses. Anything not yet announced stays private between you and your teacher/admin (see it under Teaching Hub → Assignments).</p></div></div>
   <div id="results-list"><div class="state-msg">Loading…</div></div>`);

  mk("pn-coursenotes", `
   <!-- Course Notes hub: a single searchable/filterable place for every lecture note
        the signed-in account can see. Students/teachers/staff get an aggregated view
        across all their enrolled courses (RLS-safe, client-side merge). Admins get
        every note in the system plus Create/Edit/Publish/Delete controls. -->
   <div class="panel-head">
     <div><h2 style="margin:0">Course Notes</h2><p class="panel-sub" id="cnh-sub" style="margin:4px 0 0">All lecture notes available to you, in one place.</p></div>
     <div id="cnh-admin-actions" style="display:none;gap:6px">
       <button class="btn btn-ghost btn-sm" id="cnh-manage-cat-btn" onclick="ncOpen()">Manage Categories</button>
       <button class="btn btn-primary btn-sm" onclick="cnhOpenCreateChooser()">+ Upload / Create Note</button>
     </div>
   </div>
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
     <input class="input" id="cnh-search" placeholder="Search notes by title..." style="flex:1;min-width:200px" oninput="cnhApplyFilters()">
     <select class="input" id="cnh-status-filter" style="display:none;max-width:160px" onchange="cnhApplyFilters()">
       <option value="">All statuses</option>
       <option value="published">Published</option>
       <option value="draft">Draft</option>
       <option value="archived">Archived</option>
     </select>
   </div>
   <div id="cnh-cat-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px"></div>
   <div id="cnh-list"><div class="state-msg">Loading…</div></div>`);

  const links = [...document.querySelectorAll("#app-navigation .side-link[data-panel]")];
  links.forEach(a => a.title = "");

  $("#case-search").addEventListener?.("input", () => {}); // bound after panel exists; see delegated input handler below

  document.addEventListener("click", async (e) => {
    const link = e.target.closest("[data-panel]");
    if (link) { e.preventDefault(); setPanel(link.dataset.panel); return; }
    const studioTab = e.target.closest("[data-studio-tab]");
    if (studioTab) { setPanel(studioTab.dataset.studioTab); return; }
    const hubTab = e.target.closest("[data-hub-tab]");
    if (hubTab) { setPanel(hubTab.dataset.hubTab); return; }
    const dash = e.target.closest("[data-open-from-dash]");
    if (dash) { e.preventDefault(); setPanel("cases"); setTimeout(() => openCase(dash.dataset.openFromDash), 150); return; }
    const b = e.target.closest("[data-act],[data-open],[data-edit],[data-del],[data-sdel],[data-sopen],[data-shhdel],[data-sidel],[data-tdone],[data-tedit],[data-tdel],[data-hedit],[data-hdel],[data-pdel],[data-ddel],[data-dget]"); if (!b) return;
    const d = b.dataset;
    if (d.act === "toggle-case-form") {
      if (b.hasAttribute("data-global-new-case")) setPanel("cases");
      const f = $("#case-form"); const opening = f.style.display === "none";
      if (opening) resetCaseForm();
      f.style.display = opening ? "" : "none";
    }
    else if (d.act === "save-case") await saveCase();
    else if (d.act === "toggle-succession-form") { const f = $("#succession-form"); f.style.display = f.style.display === "none" ? "" : "none"; }
    else if (d.act === "save-succession-case") await saveSuccessionCase();
    else if (d.sdel) { if (await confirmModal("Delete this succession case?", "This cannot be undone.")) { const r = await supabase.from("succession_cases").delete().eq("id", d.sdel); if (r.error) toast(jcErrMsg(r.error), true); loadSuccessionCases(); } }
    else if (d.sopen) await openSuccessionCase(d.sopen);
    else if (d.act === "close-succession-detail") $("#succession-detail").style.display = "none";
    else if (d.act === "set-succession-status") { const r = await supabase.from("succession_cases").update({ status: val("sd-status") }).eq("id", d.id); if (r.error) toast(jcErrMsg(r.error), true); else toast("Status updated."); openSuccessionCase(d.id); loadSuccessionCases(); }
    else if (d.act === "add-heir") await addSuccessionHeir(d.id);
    else if (d.shhdel) { if (await confirmModal("Delete this heir?", "This cannot be undone.")) { const r = await supabase.from("succession_heirs").delete().eq("id", d.shhdel); if (r.error) toast(jcErrMsg(r.error), true); else openSuccessionCase(d.id); } }
    else if (d.act === "add-estate-item") await addSuccessionEstateItem(d.id);
    else if (d.sidel) { if (await confirmModal("Delete this estate item?", "This cannot be undone.")) { const r = await supabase.from("succession_estate_items").delete().eq("id", d.sidel); if (r.error) toast(jcErrMsg(r.error), true); else openSuccessionCase(d.id); } }
    else if (d.act === "calc-succession") await calcAndSaveSuccession(d.id);
    else if (d.open) await openCase(d.open);
    else if (d.edit) editCase(d.edit);
    else if (d.del) { if (await confirmModal("Delete this case?", "This also removes its hearings, parties and notes. This cannot be undone.")) { const r = await supabase.from("cases").delete().eq("id", d.del); if (r.error) toast(jcErrMsg(r.error), true); $("#case-detail").style.display = "none"; loadCases(); } }
    else if (d.act === "close-detail") $("#case-detail").style.display = "none";
    else if (d.act === "set-status") { const r = await supabase.from("cases").update({ status: val("cd-status") }).eq("id", d.id); if (r.error) toast(jcErrMsg(r.error), true); else toast("Status updated."); loadCases(); }
    else if (d.act === "add-hearing") {
      if (!val("hd-date")) return toast("Hearing date is required", true);
      const payload = { case_id: d.id, hearing_date: val("hd-date"), hearing_time: val("hd-time") || null, purpose: val("hd-purpose") || null, proceedings: val("hd-proc") || null, next_hearing_date: val("hd-next") || null };
      const r = HEARING_EDIT_ID
        ? await supabase.from("case_hearings").update(payload).eq("id", HEARING_EDIT_ID)
        : await supabase.from("case_hearings").insert(payload);
      const wasEdit = !!HEARING_EDIT_ID; HEARING_EDIT_ID = null;
      if (r.error) toast(jcErrMsg(r.error), true); else { toast(wasEdit ? "Hearing updated." : "Hearing added."); openCase(d.id); }
    }
    else if (d.hedit) {
      HEARING_EDIT_ID = d.hedit;
      $("#hd-date").value = d.hdate || ""; $("#hd-time").value = d.htime || "";
      $("#hd-purpose").value = d.hpurpose || ""; $("#hd-proc").value = d.hproc || ""; $("#hd-next").value = d.hnext || "";
      const sb = $("#hd-save-btn"); if (sb) sb.textContent = "Update hearing";
      $("#hd-date").scrollIntoView({ behavior: "smooth", block: "center" });
    }
    else if (d.hdel) { const r = await supabase.from("case_hearings").delete().eq("id", d.hdel); if (r.error) toast(jcErrMsg(r.error), true); else openCase(d.cid); }
    else if (d.act === "add-note") { if (!val("nt-body")) return; const r = await supabase.from("case_notes").insert({ case_id: d.id, body: val("nt-body") }); if (r.error) toast(jcErrMsg(r.error), true); else openCase(d.id); }
    else if (d.act === "save-task") await saveTask();
    else if (d.tdone) { const r = await supabase.from("tasks").update({ status: d.to }).eq("id", d.tdone); if (r.error) toast(jcErrMsg(r.error), true); loadTasks(); }
    else if (d.tedit) editTask(d.tedit);
    else if (d.tdel) { const r = await supabase.from("tasks").delete().eq("id", d.tdel); if (r.error) toast(jcErrMsg(r.error), true); loadTasks(); }
    else if (d.topen) { setPanel("cases"); setTimeout(() => openCase(d.topen), 150); }
    else if (d.act === "save-note") await saveNote();
    else if (d.act === "pub-new") pubShowForm();
    else if (d.act === "pub-cancel") pubCancelForm();
    else if (d.act === "pub-save") await pubFormSave();
    else if (d.act === "pub-edit") pubEditRow(d.id);
    else if (d.act === "pub-del") await pubDeleteRow(d.id);
    else if (d.act === "pub-toggle") await pubTogglePublish(d.id, d.v);
    else if (d.act === "pub-cover-pick") $("#pub-f-cover-file")?.click();
    else if (d.act === "add-party") { if (!val("pt-name")) return toast("Party name is required", true); const r = await supabase.from("case_parties").insert({ case_id: d.id, party_id: val("pt-pick") || null, name: val("pt-name"), party_role: val("pt-role") || "other", contact: val("pt-contact") || null }); if (r.error) toast(jcErrMsg(r.error), true); else openCase(d.id); }
    else if (d.pdel) { const r = await supabase.from("case_parties").delete().eq("id", d.pdel); if (r.error) toast(jcErrMsg(r.error), true); else openCase(d.cid); }
    else if (d.act === "upload-doc") await uploadDoc(d.id);
    else if (d.dget) {
      const { data, error } = await supabase.storage.from("case-documents").createSignedUrl(d.dget, 60);
      if (error) toast(jcErrMsg(error), true); else window.open(data.signedUrl, "_blank");
    }
    else if (d.ddel) {
      if (!(await confirmModal("Delete this document?", "This permanently removes the file."))) return;
      const s = await supabase.storage.from("case-documents").remove([d.path]);
      if (s.error) return toast(jcErrMsg(s.error), true);
      const r = await supabase.from("case_documents").delete().eq("id", d.ddel);
      if (r.error) toast(jcErrMsg(r.error), true); else openCase(d.cid);
    }
    else if (d.act === "adm-pa-new") await admPaSave();
    else if (d.act === "adm-pa-edit") admPaEditRow(d.id);
    else if (d.act === "adm-pa-verify") await admSetVerification("practice_areas", d.id, d.v, loadAdminPracticeAreas);
    else if (d.act === "adm-pa-del") { if (await confirmModal("Delete this practice area?", "Document types under it will not be deleted automatically — check for orphans first.")) await admDelete("practice_areas", d.id, loadAdminPracticeAreas); }
    else if (d.act === "adm-st-new") await admStSave();
    else if (d.act === "adm-st-pdf-preview") { const frame = document.createElement("iframe"); frame.src = d.url; frame.title = "Statute PDF preview"; frame.style.cssText = "position:fixed;inset:8%;width:84%;height:84%;z-index:1000;background:#fff;border:8px solid #fff;border-radius:12px;box-shadow:0 20px 70px #0008"; const close = document.createElement("button"); close.textContent = "Close"; close.className = "btn btn-primary"; close.style.cssText = "position:fixed;right:9%;top:5%;z-index:1001"; close.onclick = () => { frame.remove(); close.remove(); }; document.body.append(frame, close); }
    else if (d.act === "adm-st-verify") await admSetVerification("statutes", d.id, d.v, loadAdminStatutes);
    else if (d.act === "adm-st-del") { if (await confirmModal("Delete this statute?", "Its sections will also be removed (cascade).")) await admDelete("statutes", d.id, loadAdminStatutes); }
    else if (d.act === "adm-sec-search") await loadAdminSections();
    else if (d.act === "adm-sec-show-form") admSecShowForm();
    else if (d.act === "adm-sec-edit") admSecEditRow(d.id);
    else if (d.act === "adm-sec-form-save") await admSecFormSave();
    else if (d.act === "adm-sec-form-cancel") admSecCancelForm();
    else if (d.act === "adm-sec-verify") await admSetVerification("statute_sections", d.id, d.v, loadAdminSections);
    else if (d.act === "adm-sec-del") { if (await confirmModal("Delete this section?", "This cannot be undone.")) await admDelete("statute_sections", d.id, loadAdminSections); }
    else if (d.act === "adm-bail-basis") await admBailSetBasis(d.id);
    else if (d.act === "adm-bail-fields") await admBailSetFields(d.id);
    else if (d.act === "adm-bail-verify") await admSetVerification("bail_categories", d.id, d.v, loadAdminBailCategories);
    else if (d.act === "adm-grd-load") await loadAdminGrounds();
    else if (d.act === "adm-grd-new") await admGrdSave();
    else if (d.act === "adm-grd-verify") await admSetVerification("grounds_library", d.id, d.v, loadAdminGrounds);
    else if (d.act === "adm-grd-del") { if (await confirmModal("Delete this ground?", "This cannot be undone.")) await admDelete("grounds_library", d.id, loadAdminGrounds); }
    else if (d.act === "adm-case-load") { await loadAdminCaseLaw(); await loadAdminJudgments(); }
    else if (d.act === "adm-case-new") await admCaseSave();
    else if (d.act === "adm-case-cat") await admCaseSetCategory(d.id);
    else if (d.act === "adm-case-verify") await admSetVerification("case_law_references", d.id, d.v, loadAdminCaseLaw);
    else if (d.act === "adm-case-del") { if (await confirmModal("Delete this citation?", "This cannot be undone.")) await admDelete("case_law_references", d.id, loadAdminCaseLaw); }
    else if (d.act === "adm-judg-new") await admJudgSave();
    else if (d.act === "adm-judg-verify") await admJudgSetVerification(d.id, d.v);
    else if (d.act === "adm-judg-pub") await admJudgSetPublished(d.id, d.v === "1");
    else if (d.act === "adm-judg-del") { if (await confirmModal("Delete this judgment?", "This cannot be undone.")) await admDelete("case_law_judgments", d.id, loadAdminJudgments); }
    else if (d.act === "adm-ur-edit") await admEditUrdu(d.urTable, d.urRow, d.urNode || null, d.urSrc || "");
    else if (d.act === "adm-ur-verify") await admVerifyUrdu(d.urTable, d.urNode);
    else if (d.act === "adm-chk-load") await loadAdminChecklist();
    else if (d.act === "adm-chk-new") await admChkSave();
    else if (d.act === "adm-chk-verify") await admSetVerification("court_checklists", d.id, d.v, loadAdminChecklist);
    else if (d.act === "adm-chk-del") { if (await confirmModal("Delete this checklist item?", "This cannot be undone.")) await admDelete("court_checklists", d.id, loadAdminChecklist); }
    else if (d.act === "adm-import-validate") await admImportRun(false);
    else if (d.act === "adm-import-run") await admImportRun(true);
    else if (d.act === "adm-import-file-run") await admImportFileRun();
    else if (d.act === "adm-import-load-example") { $("#adm-import-json").value = JSON.stringify(EXAMPLE_IMPORT_JSON, null, 2); toast("Example loaded — edit it, then Validate only to check."); }
    else if (d.act === "adm-import-schema-toggle") { const box = $("#adm-import-schema"); const open = box.style.display !== "none"; box.style.display = open ? "none" : "block"; $("#adm-import-schema-chev").style.transform = open ? "" : "rotate(180deg)"; }
    else if (d.act === "adm-import-lookup-copy") { const t = $("#adm-import-lookup-out").textContent; if (t && t !== "Pick both above…") { navigator.clipboard?.writeText(t); toast("Copied — paste into a court_checklists row."); } }
    else if (d.act === "rep-legal-search") repLoadLegal(true);
    else if (d.act === "rep-student-search") repLoadStudent(true);
    else if (d.act === "pm-search") loadProfileMgmtList();
    else if (d.act === "pm-save") await pmSave(d.id);
    else if (d.act === "pm-clear-avatar") await pmClearAvatar(d.id);
    else if (d.act === "pm-verify") await pmSetVerification(d.id, "verified");
    else if (d.act === "pm-reject") await pmSetVerification(d.id, "rejected");
    else if (d.act === "jtm-save") await jtmSave();
    else if (d.act === "jtm-new") jtmClearForm();
    else if (d.act === "jtm-edit") await jtmEdit(d.id);
    else if (d.act === "jtm-archive") await jtmSetPublished(d.id, false);
    else if (d.act === "jtm-restore") await jtmSetPublished(d.id, true);
    else if (d.act === "jtm-delete") await jtmDelete(d.id);
    else if (d.act === "jtm-docs-toggle") await jtmToggleDocs(d.id);
    else if (d.act === "jtm-doc-upload") await jtmUploadDoc(d.id, d.kind);
    else if (d.act === "jtm-doc-toggle-verified") await jtmDocSetVerified(d.id, d.member, b.textContent.trim().startsWith("Mark verified"));
    else if (d.act === "jtm-doc-toggle-public") await jtmDocSetPublic(d.id, d.member, b.textContent.trim().startsWith("Make public"));
    else if (d.act === "jtm-doc-delete") await jtmDocDelete(d.id, d.member);
    else if (b.closest(".tab-btn")) {} // handled below
  });

  document.addEventListener("click", (e) => {
    const tb = e.target.closest(".tab-btn"); if (!tb) return;
    const wrap = tb.closest(".detail-card");
    if (!wrap) return; // this .tab-btn belongs to a panel with its own dedicated handler (e.g. #lib-tabs-wrap)
    wrap.querySelectorAll(".tab-btn").forEach(x => x?.classList?.toggle("active", x === tb));
    wrap.querySelectorAll(".tab-panel").forEach(x => x?.classList?.toggle("active", x.dataset.tab === tb.dataset.tab));
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "case-search" || e.target.id === "case-filter-status") renderCasesFiltered();
    if (e.target.id === "succession-search" || e.target.id === "succession-filter-status") renderSuccessionFiltered();
    if (e.target.id === "task-search" || e.target.id === "task-filter-status" || e.target.id === "task-filter-priority" || e.target.id === "task-filter-due") renderTasksFiltered();
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "adm-sec-statute") loadAdminSections();
  });
  attachMicButtons(content); // wire mic buttons on the static facts/notes textareas built above
}

// ======== Admin: User & Access Management ========
// Verified against the live Supabase project on 2026-11-26: there is NO "list users" RPC —
// profiles is listed with a direct table SELECT (RLS policy profiles_select_own_or_admin
// already lets an admin read every row), and organizations are listed the same way (RLS
// policy orgs_read_all is open to everyone). Only the 5 real admin RPCs below do writes:
//   jc_admin_set_role(p_user_id uuid, p_role user_role)
//   jc_admin_set_verification(p_user_id uuid, p_status verification_status)
//   jc_admin_set_organization(p_user_id uuid, p_org_id uuid)
//   jc_admin_set_blocked(p_user_id uuid, p_blocked boolean, p_reason text)
//   jc_admin_delete_user(p_user_id uuid)
// profiles has NO email column (email lives in auth.users and isn't exposed to the client),
// so users are identified here by full_name + a short id.
const UA_ROLES = ["student","lawyer","teacher","staff","coordinator","moderator","admin","attendee"];
let uaInited = false, uaOrgsCache = null;
// ======== Categories & Permissions (Admin) — role-tabs rebuild, Stage 2+4 ========
// PERM_PANEL_FEATURE_KEY/PERM_PANEL_LABEL were an ADMIN-UI-ONLY superset mapping in
// Stage 2 — kept separate from the live PANEL_FEATURE_KEY (near the top of this file)
// used by jcApplyRoleSidebar()/jcIsPanelAllowed(). Stage 4 (done): PANEL_FEATURE_KEY
// now carries this same full set of feature_keys, so every View checkbox below really
// does control that panel's visibility for that role — not just the original 10.
// NOTE: Create/Edit/Publish/Delete checkboxes still only WRITE to staff_feature_permissions;
// nothing in the app reads can_create/can_edit/can_publish/can_delete yet (no per-button/
// per-form CRUD gating exists for these panels). That remains a later stage — toggling
// them here is safe (they're just not enforced anywhere yet), same as before Stage 4.
const PERM_ROLE_LABELS = { student: "Student", attendee: "Attendee", lawyer: "Lawyer", teacher: "Teacher", client: "Client", coordinator: "Coordinator", moderator: "Moderator", staff: "Staff" };
// One separate, independently-named Administration sidebar entry per role — "Student
// Control", "Teacher Control", "Lawyer Control", etc. — instead of one shared page with
// an internal role-switcher. "admin" is included (role itself is never DB-gated — see
// renderRolePermissionsTable's role === "admin" branch) so Admin's own full access is
// shown explicitly too, same place as everyone else's.
const ROLE_CONTROL_META = [
  { panel: "admincontrol", role: "admin", label: "Admin Control" },
  { panel: "studentcontrol", role: "student", label: "Student Control" },
  { panel: "teachercontrol", role: "teacher", label: "Teacher Control" },
  { panel: "lawyercontrol", role: "lawyer", label: "Lawyer Control" },
  { panel: "clientcontrol", role: "client", label: "Client Control" },
  { panel: "staffcontrol", role: "staff", label: "Staff Control" },
  { panel: "coordinatorcontrol", role: "coordinator", label: "Coordinator Control" },
  { panel: "moderatorcontrol", role: "moderator", label: "Moderator Control" },
  { panel: "attendeecontrol", role: "attendee", label: "Attendee Control" },
];
const PERM_ALL_ROLES = Object.keys(PERM_ROLE_LABELS);
const PERM_PANEL_FEATURE_KEY = {
  cases: "cases", succession: "succession", tasks: "tasks", parties: "parties", schedule: "schedule", ingest: "ingest",
  library: "library", mycase: "mycase", results: "results", coursehub: "coursehub", traininghub: "traininghub", workshophub: "workshophub",
  drafting: "drafting_studio", applications: "application_drafting", moot: "moot_memorial",
  courses: "courses", batches: "batches", webinars: "webinars", assignments: "assignments",
  studentids: "student_ids", certmgr: "certificates", coursenotes: "course_notes", modqueue: "moderation_queue", teachercoursenotes: "course_notes",
  directory_profile: "directory_profile", case_sharing: "case_sharing", case_reminders: "case_reminders",
};
const PERM_PANEL_LABEL = {
  cases: "My Cases", succession: "Succession / Inheritance", tasks: "Tasks", parties: "Parties", schedule: "Daily Schedule",
  ingest: "AI Ingestion Hub", library: "Legal Library", mycase: "My Case (read-only)", results: "Teaching Hub — Results",
  coursehub: "Teaching Hub — Courses", traininghub: "Teaching Hub — Trainings", workshophub: "Teaching Hub — Workshops",
  drafting: "Drafting Studio — Court Drafting", applications: "Drafting Studio — Applications (Notices/Bails/Petitions)", moot: "Drafting Studio — Moot Memorial",
  courses: "Courses (builder — add/edit/publish)", batches: "Batches", webinars: "Teaching Hub — Webinars & Sessions", assignments: "Teaching Hub — Assignments",
  studentids: "Student ID issuance", certmgr: "Certificate issuance", coursenotes: "Course Notes (write)", modqueue: "Moderation Queue", teachercoursenotes: "Course Notes Management",
  directory_profile: "Public Directory Profile (opt-in)", case_sharing: "Case File Sharing (Desk)", case_reminders: "Case Reminders / Dates Ahead (Desk)",
};
// Every panel each role's portal actually has — mirrors JC_ROLE_PANELS, minus
// "notes"/"myid"/"overview"/"mycourses" which stay always-on for every signed-in
// role by design (see the JC_ROLE_PANELS comments) and are never gated here.
const PERM_ROLE_PANELS = {
  student: ["library", "ingest", "drafting", "applications", "moot", "coursehub", "traininghub", "workshophub", "webinars", "results", "coursenotes", "certmgr", "directory_profile"],
  attendee: ["library", "coursehub", "traininghub", "workshophub", "webinars", "results", "coursenotes", "certmgr"],
  lawyer: ["cases", "succession", "tasks", "schedule", "parties", "ingest", "drafting", "applications", "moot", "library", "coursehub", "traininghub", "workshophub", "webinars", "results", "coursenotes", "certmgr", "directory_profile", "case_sharing", "case_reminders"],
  teacher: ["library", "coursehub", "traininghub", "workshophub", "webinars", "results", "courses", "teachercoursenotes", "drafting", "applications", "moot", "certmgr", "directory_profile"],
  client: ["mycase", "library", "ingest", "coursehub", "traininghub", "workshophub", "webinars", "coursenotes", "certmgr", "directory_profile"],
  coordinator: ["assignments", "results", "batches", "library", "coursehub", "traininghub", "workshophub", "webinars", "coursenotes", "certmgr"],
  moderator: ["modqueue", "library", "coursehub", "traininghub", "workshophub", "webinars", "coursenotes", "certmgr"],
  staff: ["library", "coursehub", "traininghub", "workshophub", "webinars", "assignments", "results", "courses", "teachercoursenotes", "batches", "modqueue", "certmgr"],
};
const PERM_ACTIONS = ["can_view", "can_create", "can_edit", "can_publish", "can_delete"];
const PERM_ACTION_LABELS = { can_view: "View", can_create: "Create", can_edit: "Edit", can_publish: "Publish", can_delete: "Delete" };
// Which real sidebar group (see index.html #app-navigation .nav-section titles) each
// gate-able panel belongs to, so the admin checklist mirrors that role's ACTUAL sidebar
// layout instead of one flat table. "overview"/"notes"/"myid"/"mycourses" are deliberately
// absent — they're always-on for every role and never appear in PERM_ROLE_PANELS either.
// Kept in step with the real sidebar's current order (index.html #app-navigation):
// Course Notes, Legal Library and Teaching Hub are their own standalone top-row items
// there now (Overview/My Profile aren't gated at all, so they never appear here), so
// they get their own one-line groups here too — "Workspace" and "Learning & Teaching"
// below only hold what's left in THOSE groups further down the real sidebar.
const PERM_PANEL_GROUP = {
  cases: "Workspace", succession: "Workspace", tasks: "Workspace", schedule: "Workspace", parties: "Workspace", ingest: "Workspace",
  drafting: "Drafting & Applications", applications: "Drafting & Applications", moot: "Drafting & Applications",
  library: "Legal Library",
  courses: "Learning & Teaching", coursenotes: "Learning & Teaching", webinars: "Learning & Teaching", coursehub: "Learning & Teaching",
  traininghub: "Learning & Teaching", workshophub: "Learning & Teaching", assignments: "Learning & Teaching", results: "Learning & Teaching",
  certmgr: "Learning & Teaching", teachercoursenotes: "Learning & Teaching", batches: "Learning & Teaching", modqueue: "Learning & Teaching",
  mycase: "My Account", directory_profile: "My Account", case_sharing: "Workspace", case_reminders: "Workspace",
};
const PERM_GROUP_ORDER = ["Workspace", "Drafting & Applications", "Legal Library", "Learning & Teaching", "My Account"];

// Called once per ROLE_CONTROL_META entry, when that role's own panel (e.g.
// "studentcontrol") is opened — see the renderPanel() dispatch below. No internal
// nav/switcher anymore: this panel IS that one role, permanently.
function initRoleControlPanel(panel) {
  const meta = ROLE_CONTROL_META.find(m => m.panel === panel);
  if (meta) renderRolePermissionsTable(meta.role, `${panel}-table`, `${panel}-msg`);
}

async function renderRolePermissionsTable(role, elId = "perm-role-table", msgId = "perm-role-msg") {
  const el = $(`#${elId}`); if (!el) return;
  if (role === "admin") {
    // Admin isn't gated by feature_visibility/staff_feature_permissions anywhere in the
    // app (jcApplyRoleSidebar()/jcIsPanelAllowed() both let the "admin" role straight
    // through) — so there's no checklist to show here. This card says so plainly instead
    // of silently falling back to Student's checklist, which would misrepresent Admin's
    // actual (full) access as something these toggles control.
    el.innerHTML = `
      <div class="empty-box" style="text-align:left">
        <strong>Admin has full access to every panel, for every role, always.</strong>
        <p style="margin:8px 0 0;color:var(--muted)">None of the View/Create/Edit/Publish/Delete toggles on this page ever apply to Admin — they only ever govern Student, Lawyer, Teacher, Client, Attendee, Staff, Coordinator and Moderator. What Admin itself can reach is fixed in code, not configurable here:</p>
        <ul style="margin:10px 0 0;padding-left:18px;color:var(--muted);line-height:1.8">
          <li>Overview, My Profile and every Workspace, Drafting &amp; Applications, Legal Library, Learning &amp; Teaching and My Account item — same as every other role, minus any View toggle ever hiding one</li>
          <li>Profile Management — edit any user's name, WhatsApp number and avatar</li>
          <li>Course &amp; Batch Management — every course and batch, across every teacher</li>
          <li>User &amp; Access Management — change roles, approve/reject verification, assign organizations</li>
          <li>Legal Content — the Penal Code, Constitution and other library content</li>
          <li>Site Settings, Application Templates</li>
          <li>Every role's own Control page (Student/Teacher/Lawyer/Client/Staff/Coordinator/Moderator/Attendee Control) — this page itself included</li>
          <li>Reports &amp; Activity Logs, Student IDs, Certificates (via Teaching Hub)</li>
        </ul>
      </div>`;
    return;
  }
  if (!PERM_ALL_ROLES.includes(role)) role = "student";
  el.innerHTML = `<div class="state-msg">Loading…</div>`;
  const panels = PERM_ROLE_PANELS[role] || [];
  const [fvRes, spRes] = await Promise.all([
    supabase.from("feature_visibility").select("feature_key, is_visible").eq("role", role),
    supabase.from("staff_feature_permissions").select("feature_key, can_view, can_create, can_edit, can_publish, can_delete").eq("role", role),
  ]);
  if (fvRes.error) { el.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(fvRes.error.message)}</div>`; return; }
  if (spRes.error) { el.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(spRes.error.message)}</div>`; return; }
  const fv = Object.fromEntries((fvRes.data || []).map(r => [r.feature_key, r.is_visible]));
  const sp = Object.fromEntries((spRes.data || []).map(r => [r.feature_key, r]));
  if (!panels.length) { el.innerHTML = `<div class="empty-box">Nothing to configure for this role.</div>`; return; }
  // Group this role's own panels the same way its real sidebar groups them — a group
  // header is only shown if this role actually has at least one panel in it, same
  // principle as jcHideEmptyNavGroups() hiding an empty group in the live sidebar.
  let html = "";
  PERM_GROUP_ORDER.forEach(group => {
    const groupPanels = panels.filter(p => PERM_PANEL_GROUP[p] === group);
    if (!groupPanels.length) return;
    html += `<div class="perm-group-block"><div class="perm-group-title">${esc(group)}</div><div class="table-scroll"><table class="table"><thead><tr><th>Panel</th>${PERM_ACTIONS.map(a => `<th style="text-align:center">${PERM_ACTION_LABELS[a]}</th>`).join("")}</tr></thead><tbody>`;
    groupPanels.forEach(p => {
      const fk = PERM_PANEL_FEATURE_KEY[p];
      const row = sp[fk] || {};
      const viewChecked = fv[fk] === true;
      html += `<tr><td>${esc(PERM_PANEL_LABEL[p] || p)}</td>`;
      html += `<td style="text-align:center"><input type="checkbox" data-perm-view data-perm-key="${esc(fk)}" ${viewChecked ? "checked" : ""}></td>`;
      PERM_ACTIONS.slice(1).forEach(a => {
        html += `<td style="text-align:center"><input type="checkbox" data-perm-action="${a}" data-perm-key="${esc(fk)}" ${row[a] ? "checked" : ""}></td>`;
      });
      html += `</tr>`;
    });
    html += `</tbody></table></div></div>`;
  });
  el.innerHTML = html;

  el.querySelectorAll("[data-perm-view]").forEach(cb => {
    cb.addEventListener("change", async () => {
      const feature_key = cb.dataset.permKey, is_visible = cb.checked, msg = $(`#${msgId}`);
      cb.disabled = true;
      try {
        const { data: existingRow, error: selErr } = await supabase.from("feature_visibility").select("id").eq("role", role).eq("feature_key", feature_key).maybeSingle();
        if (selErr) throw selErr;
        let opErr = null, affected = null;
        if (existingRow) {
          const { data, error } = await supabase.from("feature_visibility").update({ is_visible, updated_by: session.user.id, updated_at: new Date().toISOString() }).eq("id", existingRow.id).select("id");
          opErr = error; affected = data;
        } else {
          const { data, error } = await supabase.from("feature_visibility").insert({ role, feature_key, is_visible, updated_by: session.user.id }).select("id");
          opErr = error; affected = data;
        }
        if (opErr) throw opErr;
        // Supabase/Postgres can return error:null with zero rows changed — e.g. an RLS
        // policy silently excludes the row from the UPDATE's USING clause. .select("id")
        // after the write returns the rows that were actually affected; an empty array
        // here means nothing was really saved even though no error was raised.
        if (!affected || affected.length === 0) throw new Error("No row was updated — this may be a permissions (RLS) restriction. Nothing was saved.");
        if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Saved."; setTimeout(() => msg.textContent = "", 1500); }
      } catch (err) { cb.checked = !is_visible; if (msg) { msg.style.color = "var(--danger)"; msg.textContent = (err && err.message) || "Save failed."; } }
      finally { cb.disabled = false; }
    });
  });
  el.querySelectorAll("[data-perm-action]").forEach(cb => {
    cb.addEventListener("change", async () => {
      const feature_key = cb.dataset.permKey, action = cb.dataset.permAction, msg = $(`#${msgId}`);
      const nextVal = cb.checked;
      cb.disabled = true;
      try {
        const { data: existingRow, error: selErr } = await supabase.from("staff_feature_permissions").select("id").eq("role", role).eq("feature_key", feature_key).maybeSingle();
        if (selErr) throw selErr;
        const patch = { [action]: nextVal, updated_by: session.user.id, updated_at: new Date().toISOString() };
        let opErr = null, affected = null;
        if (existingRow) {
          const { data, error } = await supabase.from("staff_feature_permissions").update(patch).eq("id", existingRow.id).select("id");
          opErr = error; affected = data;
        } else {
          const { data, error } = await supabase.from("staff_feature_permissions").insert({ role, feature_key, [action]: nextVal, updated_by: session.user.id }).select("id");
          opErr = error; affected = data;
        }
        if (opErr) throw opErr;
        // Same zero-row safeguard as the View handler above: error:null does not
        // guarantee a row actually changed (e.g. RLS silently excluding it).
        if (!affected || affected.length === 0) throw new Error("No row was updated — this may be a permissions (RLS) restriction. Nothing was saved.");
        if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Saved."; setTimeout(() => msg.textContent = "", 1500); }
      } catch (err) { cb.checked = !nextVal; if (msg) { msg.style.color = "var(--danger)"; msg.textContent = (err && err.message) || "Save failed."; } }
      finally { cb.disabled = false; }
    });
  });
}

async function initAdminOverview() {
  const grid = $("#ao-stat-grid"); if (!grid) return;
  grid.innerHTML = `<div class="state-msg">Loading…</div>`;
  const [profR, courseR, batchR, caseR, pendR] = await Promise.all([
    supabase.from("profiles").select("role,is_blocked", { count: "exact" }),
    supabase.from("courses").select("*", { count: "exact", head: true }),
    supabase.from("batches").select("*", { count: "exact", head: true }),
    supabase.from("cases").select("*", { count: "exact", head: true }).eq("status", "open"),
    supabase.from("profiles").select("*", { count: "exact", head: true }).eq("verification_status", "pending"),
  ]);
  const profiles = profR.data || [];
  const byRole = {};
  let blocked = 0;
  profiles.forEach(p => { byRole[p.role] = (byRole[p.role] || 0) + 1; if (p.is_blocked) blocked++; });
  const cards = [
    ["Total users", profR.count ?? profiles.length],
    ["Pending verification", pendR.count ?? "—"],
    ["Blocked accounts", blocked],
    ["Courses", courseR.count ?? "—"],
    ["Batches", batchR.count ?? "—"],
    ["Open cases", caseR.count ?? "—"],
  ];
  grid.innerHTML = cards.map(([label, val]) => `
    <div class="card detail-card" style="padding:14px;text-align:center">
      <div style="font-size:24px;font-weight:700">${val}</div>
      <div style="font-size:11.5px;color:var(--muted);margin-top:2px">${esc(label)}</div>
    </div>`).join("") + (Object.keys(byRole).length ? `
    <div class="card detail-card" style="padding:14px;grid-column:1/-1">
      <div style="font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:6px">Users by role</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap">
        ${Object.entries(byRole).map(([r, n]) => `<span class="plan-tag">${esc(r)}: ${n}</span>`).join("")}
      </div>
    </div>` : "");
  loadAdminOverviewPending();
  loadAdminOverviewActivity();
}
async function loadAdminOverviewPending() {
  const box = $("#ao-pending-list"); if (!box) return;
  const { data, error } = await supabase.from("profiles")
    .select("id,full_name,role,created_at").eq("verification_status", "pending")
    .order("created_at", { ascending: false }).limit(6);
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  const rows = data || [];
  box.innerHTML = rows.length ? rows.map(u => `
    <div class="hearing-row"><div><div class="t">${esc(u.full_name || "—")}</div><div class="d">${esc(u.role)} · ${fmtDate(u.created_at)}</div></div></div>`).join("")
    : `<div class="empty-box">Nothing pending.</div>`;
}
async function loadAdminOverviewActivity() {
  const box = $("#ao-activity-list"); if (!box) return;
  const { data, error } = await supabase.from("legal_content_audit")
    .select("table_name,action,source_note,created_at").order("created_at", { ascending: false }).limit(6);
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  const rows = data || [];
  box.innerHTML = rows.length ? rows.map(a => `
    <div class="hearing-row"><div><div class="t">${esc(a.action)} — ${esc(a.table_name)}</div><div class="d">${a.created_at ? fmtDate(a.created_at) : ""}${a.source_note ? " · " + esc(a.source_note) : ""}</div></div></div>`).join("")
    : `<div class="empty-box">No recent activity.</div>`;
}
let repLegalOffset = 0, repStudentOffset = 0;
const REP_PAGE = 25;
const repNameCache = {};
async function repResolveNames(ids) {
  const missing = [...new Set(ids.filter(id => id && !(id in repNameCache)))];
  if (!missing.length) return;
  const { data } = await supabase.from("profiles").select("id,full_name").in("id", missing);
  (data || []).forEach(p => repNameCache[p.id] = p.full_name);
  missing.forEach(id => { if (!(id in repNameCache)) repNameCache[id] = null; });
}
function repRenderRows(rows, noteKey) {
  if (!rows.length) return `<div class="empty-box">No matching entries.</div>`;
  return `<table class="data-table"><thead><tr><th>When</th><th>Action</th><th>Table / Record</th><th>Performed by</th><th>Note</th></tr></thead><tbody>` +
    rows.map(r => `<tr>
      <td>${r.created_at ? fmtDateTime(r.created_at.slice(0,10), r.created_at.slice(11,19)) : "—"}</td>
      <td>${esc(r.action || "—")}</td>
      <td>${esc(r.table_name || "—")}${r.record_id ? `<div style="font-size:11px;color:var(--faint)">${esc(String(r.record_id).slice(0,8))}…</div>` : ""}</td>
      <td>${esc(repNameCache[r.performed_by] || (r.performed_by ? String(r.performed_by).slice(0,8) + "…" : "—"))}</td>
      <td>${esc(r[noteKey] || "—")}</td>
    </tr>`).join("") + `</tbody></table>`;
}
async function initReportsLog() {
  repLegalOffset = 0; repStudentOffset = 0;
  await repLoadLegal(true);
  await repLoadStudent(true);
}
async function repLoadLegal(reset) {
  const box = $("#rep-legal-table"); if (!box) return;
  if (reset) { repLegalOffset = 0; box.innerHTML = `<div class="state-msg">Loading…</div>`; }
  const q = ($("#rep-legal-search")?.value || "").trim();
  let query = supabase.from("legal_content_audit").select("created_at,action,table_name,record_id,performed_by,source_note")
    .order("created_at", { ascending: false }).range(repLegalOffset, repLegalOffset + REP_PAGE - 1);
  if (q) query = query.or(`action.ilike.%${q}%,table_name.ilike.%${q}%`);
  const { data, error } = await query;
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  const rows = data || [];
  await repResolveNames(rows.map(r => r.performed_by));
  const html = repRenderRows(rows, "source_note");
  box.innerHTML = reset ? html : box.innerHTML.replace("</tbody></table>", "") + html.replace(/^.*?<tbody>/s, "");
  repLegalOffset += rows.length;
  $("#rep-legal-more").style.display = rows.length === REP_PAGE ? "" : "none";
}
async function repLoadStudent(reset) {
  const box = $("#rep-student-table"); if (!box) return;
  if (reset) { repStudentOffset = 0; box.innerHTML = `<div class="state-msg">Loading…</div>`; }
  const q = ($("#rep-student-search")?.value || "").trim();
  let query = supabase.from("student_id_audit").select("created_at,action,table_name,record_id,performed_by,note")
    .order("created_at", { ascending: false }).range(repStudentOffset, repStudentOffset + REP_PAGE - 1);
  if (q) query = query.or(`action.ilike.%${q}%,table_name.ilike.%${q}%`);
  const { data, error } = await query;
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  const rows = data || [];
  await repResolveNames(rows.map(r => r.performed_by));
  const html = repRenderRows(rows, "note");
  box.innerHTML = reset ? html : box.innerHTML.replace("</tbody></table>", "") + html.replace(/^.*?<tbody>/s, "");
  repStudentOffset += rows.length;
  $("#rep-student-more").style.display = rows.length === REP_PAGE ? "" : "none";
}
async function initProfileMgmt() { await loadProfileMgmtList(); }
const PM_ROLES = ["student","lawyer","teacher","admin","coordinator","moderator","attendee","client","staff"];
function pmVerifBadge(v) {
  const m = { verified: ["var(--success, #16a34a)","Verified"], rejected: ["var(--danger)","Rejected"], pending: ["var(--muted)","Pending"] };
  const [c, l] = m[v] || m.pending;
  return `<span class="plan-tag" style="border-color:${c};color:${c}">${l}</span>`;
}
async function loadProfileMgmtList() {
  const box = $("#pm-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const q = ($("#pm-search")?.value || "").trim();
  let query = supabase.from("profiles").select("id,full_name,role,avatar_url,whatsapp_number,verification_status,student_card_url,cnic,roll_no,lawyer_bar_council,lawyer_enrollment_no,profile_completed").order("full_name", { ascending: true }).limit(50);
  if (q) query = query.ilike("full_name", `%${q}%`);
  const { data, error } = await query;
  if (error) { box.innerHTML = dim("Cannot load users: " + jcErrMsg(error)); return; }
  const rows = data || [];
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No users match.</div>`; return; }
  box.innerHTML = rows.map(u => `
    <div class="card detail-card" style="padding:14px;margin-bottom:10px" data-uid="${esc(u.id)}">
      <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap">
        <div style="width:48px;height:48px;border-radius:999px;overflow:hidden;background:var(--surface-2);flex-shrink:0">
          ${u.avatar_url ? `<img src="${esc(u.avatar_url)}" style="width:100%;height:100%;object-fit:cover">` : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-weight:700">${esc((u.full_name||"?")[0].toUpperCase())}</div>`}
        </div>
        <div style="flex:1;min-width:260px">
          <div class="field-row" style="grid-template-columns:1fr 1fr 1fr">
            <div class="field-group"><label class="field-label">Full name</label><input class="input pm-name" id="pm-name-${esc(u.id)}" value="${esc(u.full_name || "")}"></div>
            <div class="field-group"><label class="field-label">WhatsApp number</label><input class="input pm-wa" id="pm-wa-${esc(u.id)}" value="${esc(u.whatsapp_number || "")}" placeholder="e.g. 923001234567"></div>
            <div class="field-group"><label class="field-label">Role</label><select class="input pm-role" id="pm-role-${esc(u.id)}">${PM_ROLES.map(r => `<option value="${r}" ${r===u.role?"selected":""}>${r}</option>`).join("")}</select></div>
          </div>
          <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            ${pmVerifBadge(u.verification_status)}
            <span class="plan-tag">${u.profile_completed ? "Profile complete" : "Profile incomplete"}</span>
            ${u.student_card_url ? `<a class="btn btn-ghost btn-sm" href="${esc(u.student_card_url)}" target="_blank" rel="noopener">View ID / card document</a>` : `<span class="plan-tag" style="color:var(--muted)">No document uploaded</span>`}
            ${u.role === "lawyer" ? `<span class="plan-tag" style="color:var(--muted)">Bar: ${esc(u.lawyer_bar_council || "—")}${u.lawyer_enrollment_no ? " · " + esc(u.lawyer_enrollment_no) : ""}</span>` : ""}
          </div>
          <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" data-act="pm-save" data-id="${esc(u.id)}">Save</button>
            ${u.verification_status !== "verified" ? `<button class="btn btn-ghost btn-sm" data-act="pm-verify" data-id="${esc(u.id)}">Mark verified</button>` : ""}
            ${u.verification_status !== "rejected" ? `<button class="btn btn-ghost btn-sm" data-act="pm-reject" data-id="${esc(u.id)}">Reject</button>` : ""}
            ${u.avatar_url ? `<button class="btn btn-ghost btn-sm" data-act="pm-clear-avatar" data-id="${esc(u.id)}">Remove avatar</button>` : ""}
            <span class="field-msg" id="pm-msg-${esc(u.id)}"></span>
          </div>
        </div>
      </div>
    </div>`).join("");
}
async function pmSave(uid) {
  const msg = $("#pm-msg-" + uid);
  const full_name = ($("#pm-name-" + uid)?.value || "").trim();
  const whatsapp_number = ($("#pm-wa-" + uid)?.value || "").trim() || null;
  const role = $("#pm-role-" + uid)?.value;
  if (!full_name) { if (msg) msg.textContent = "Name cannot be empty."; return; }
  const patch = { full_name, whatsapp_number };
  if (role) patch.role = role;
  const { error } = await supabase.from("profiles").update(patch).eq("id", uid);
  if (msg) msg.textContent = error ? ("Failed: " + jcErrMsg(error)) : "Saved.";
  if (!error) { toast("Profile updated."); loadProfileMgmtList(); }
}
async function pmSetVerification(uid, status) {
  const msg = $("#pm-msg-" + uid);
  const { error } = await supabase.from("profiles").update({ verification_status: status }).eq("id", uid);
  if (msg) msg.textContent = error ? ("Failed: " + jcErrMsg(error)) : "Saved.";
  if (!error) { toast(status === "verified" ? "Marked verified." : "Marked rejected."); loadProfileMgmtList(); }
}
async function pmClearAvatar(uid) {
  if (!await confirmModal("Remove this user's avatar?", "They can upload a new one themselves anytime.")) return;
  const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", uid);
  if (error) { toast("Failed: " + jcErrMsg(error)); return; }
  toast("Avatar removed.");
  loadProfileMgmtList();
}
let cbmCoursesCache = [];
const cbmOpenMembers = new Set();
const JC_CBM_ACTIONS = new Set();
async function initCourseBatchMgmt() {
  await cbmLoadCourses();
  cbmFillCourseSelect();
  await cbmLoadBatches();
  await cbmLoadPayments();
}
async function cbmLoadCourses() {
  const box = $("#cbm-courses-table"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading courses…</div>`;
  const [courseR, batchR] = await Promise.all([
    supabase.from("courses").select("id,title,title_ur,track,semester_number,status,created_by").order("sort_order"),
    supabase.from("batches").select("id,course_id"),
  ]);
  if (courseR.error || batchR.error) { const err = courseR.error || batchR.error; box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(err))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="cbmLoadCourses()">Try again</button></div>`; return; }
  cbmCoursesCache = courseR.data || [];
  const batchCount = {};
  (batchR.data || []).forEach(b => { if (b.course_id) batchCount[b.course_id] = (batchCount[b.course_id] || 0) + 1; });
  await repResolveNames(cbmCoursesCache.map(c => c.created_by));
  box.innerHTML = cbmCoursesCache.length ? `<table class="data-table"><thead><tr><th>Title</th><th>Track</th><th>Semester</th><th>Status</th><th>Batches</th><th>Created by</th><th></th></tr></thead><tbody>` + cbmCoursesCache.map(c => `<tr>
      <td><b>${esc(c.title)}</b>${c.title_ur ? ` <span dir="rtl" style="color:var(--muted)">(${esc(c.title_ur)})</span>` : ""}</td><td>${esc(trackLabel(c.track))}</td><td>${c.semester_number || "—"}</td><td>${statusBadge(c.status)}</td><td>${batchCount[c.id] || 0}</td><td>${esc(repNameCache[c.created_by] || "—")}</td><td><button class="btn btn-ghost btn-sm" onclick="setPanel('courses');crsOpenCourse('${c.id}')">Manage course →</button></td></tr>`).join("") + `</tbody></table>` : `<div class="empty-box">No courses yet — create one from Teaching Hub → Courses.</div>`;
}
function cbmFillCourseSelect() {
  const sel = $("#cbm-b-course"); if (!sel) return;
  sel.innerHTML = `<option value="">— none —</option>` + cbmCoursesCache.map(c => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join("");
}
async function cbmCreateBatch() {
  const key = "create-batch"; if (JC_CBM_ACTIONS.has(key)) return;
  const msg = $("#cbm-b-msg"); const name = val("cbm-b-name");
  if (!name) { msg.textContent = "Batch name is required."; return; }
  const start = val("cbm-b-start") || null, end = val("cbm-b-end") || null;
  if (start && end && end < start) { msg.textContent = "End date must be on or after the start date."; return; }
  JC_CBM_ACTIONS.add(key); const btn = document.querySelector("[data-act='cbm-create-batch']");
  if (btn) { btn.disabled = true; btn.textContent = "Creating…"; }
  msg.textContent = "Saving…";
  try {
    const r = await supabase.from("batches").insert({ name: name.trim(), course_id: $("#cbm-b-course")?.value || null, starts_on: start, ends_on: end, is_active: $("#cbm-b-active")?.checked ?? true }).select("id");
    if (r.error) throw r.error;
    msg.style.color = "var(--ok)"; msg.textContent = "Created.";
    ["cbm-b-name", "cbm-b-start", "cbm-b-end"].forEach(id => { const e = document.getElementById(id); if (e) e.value = ""; });
    $("#cbm-b-course").value = ""; $("#cbm-b-active").checked = true;
    await cbmLoadBatches();
  } catch (err) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err); }
  finally { JC_CBM_ACTIONS.delete(key); if (btn) { btn.disabled = false; btn.textContent = "Create batch"; } }
}
async function cbmLoadBatches() {
  const box = $("#cbm-batches-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading batches…</div>`;
  const { data, error } = await supabase.from("batches").select("id,name,course_id,starts_on,ends_on,is_active").order("created_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="cbmLoadBatches()">Try again</button></div>`; return; }
  const rows = data || [];
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No batches yet — create one above.</div>`; return; }
  const batchIds = rows.map(b => b.id);
  const { data: members, error: membersError } = await supabase.from("batch_members").select("id,batch_id,user_id,role_in_batch").in("batch_id", batchIds);
  if (membersError) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(membersError))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="cbmLoadBatches()">Try again</button></div>`; return; }
  const memberCount = {}; (members || []).forEach(m => { memberCount[m.batch_id] = (memberCount[m.batch_id] || 0) + 1; });
  const courseTitle = {}; cbmCoursesCache.forEach(c => courseTitle[c.id] = c.title);
  box.innerHTML = rows.map(b => `<div class="card detail-card jc-admin-card" style="padding:14px;margin-bottom:10px" data-bid="${esc(b.id)}">
      <div class="field-row" style="grid-template-columns:2fr 2fr 1fr 1fr"><div class="field-group"><label class="field-label">Batch name</label><input class="input" id="cbm-name-${esc(b.id)}" value="${esc(b.name)}"></div><div class="field-group"><label class="field-label">Course</label><select class="input" id="cbm-course-${esc(b.id)}"><option value="">— none —</option>${cbmCoursesCache.map(c => `<option value="${esc(c.id)}" ${c.id === b.course_id ? "selected" : ""}>${esc(c.title)}</option>`).join("")}</select></div><div class="field-group"><label class="field-label">Starts on</label><input class="input" type="date" id="cbm-start-${esc(b.id)}" value="${b.starts_on || ""}"></div><div class="field-group"><label class="field-label">Ends on</label><input class="input" type="date" id="cbm-end-${esc(b.id)}" value="${b.ends_on || ""}"></div></div>
      <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="cbm-active-${esc(b.id)}" ${b.is_active ? "checked" : ""}> Active</label><button class="btn btn-primary btn-sm" data-act="cbm-save-batch" data-id="${esc(b.id)}">Save</button><button class="btn btn-ghost btn-sm" data-act="cbm-toggle-members" data-id="${esc(b.id)}">Members (${memberCount[b.id] || 0}) ${cbmOpenMembers.has(b.id) ? "▲" : "▼"}</button><button class="btn btn-danger-text btn-sm" data-act="cbm-delete-batch" data-id="${esc(b.id)}">Delete</button><span class="field-msg" id="cbm-msg-${esc(b.id)}"></span></div><div id="cbm-members-${esc(b.id)}" style="margin-top:10px;${cbmOpenMembers.has(b.id) ? "" : "display:none"}"></div></div>`).join("");
  cbmOpenMembers.forEach(id => { if (document.getElementById("cbm-members-" + id)) cbmRenderMembers(id); });
}
async function cbmSaveBatch(id) {
  const key = "save-batch:" + id; if (JC_CBM_ACTIONS.has(key)) return;
  const msg = $("#cbm-msg-" + id); const name = ($(`#cbm-name-${id}`)?.value || "").trim();
  if (!name) { if (msg) msg.textContent = "Name cannot be empty."; return; }
  const start = $(`#cbm-start-${id}`)?.value || null, end = $(`#cbm-end-${id}`)?.value || null;
  if (start && end && end < start) { if (msg) msg.textContent = "End date must be on or after the start date."; return; }
  JC_CBM_ACTIONS.add(key); const btn = document.querySelector(`[data-act='cbm-save-batch'][data-id='${CSS.escape(String(id))}']`); if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
  try {
    const r = await supabase.from("batches").update({ name, course_id: $(`#cbm-course-${id}`)?.value || null, starts_on: start, ends_on: end, is_active: $(`#cbm-active-${id}`)?.checked ?? true }).eq("id", id).select("id");
    if (r.error) throw r.error; if (!r.data || !r.data.length) throw new Error("Nothing was saved — check your permission for this batch.");
    if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Saved."; } toast("Batch updated."); await cbmLoadBatches();
  } catch (err) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err); } }
  finally { JC_CBM_ACTIONS.delete(key); if (btn) { btn.disabled = false; btn.textContent = "Save"; } }
}
async function cbmDeleteBatch(id) {
  const key = "delete-batch:" + id; if (JC_CBM_ACTIONS.has(key)) return;
  if (!await confirmModal("Delete this batch?", "All its members will be removed too. This cannot be undone.")) return;
  JC_CBM_ACTIONS.add(key);
  try { const r = await supabase.from("batches").delete().eq("id", id).select("id"); if (r.error) throw r.error; if (!r.data || !r.data.length) throw new Error("Nothing was deleted — check your permission for this batch."); cbmOpenMembers.delete(id); toast("Batch deleted."); await cbmLoadBatches(); }
  catch (err) { toast(jcErrMsg(err), true); }
  finally { JC_CBM_ACTIONS.delete(key); }
}
function cbmToggleMembers(id) {
  if (cbmOpenMembers.has(id)) cbmOpenMembers.delete(id); else cbmOpenMembers.add(id);
  cbmLoadBatches();
}
async function cbmRenderMembers(batchId) {
  const box = $("#cbm-members-" + batchId); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading members…</div>`;
  const [{ data, error }, { data: batchRow }] = await Promise.all([
    supabase.from("batch_members").select("id,user_id,role_in_batch").eq("batch_id", batchId),
    supabase.from("batches").select("course_id").eq("id", batchId).single()
  ]);
  if (error) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="cbmRenderMembers('${String(batchId).replace(/'/g, "\\'")}')">Try again</button></div>`; return; }
  const rows = data || []; await repResolveNames(rows.map(r => r.user_id));
  const courseId = batchRow?.course_id || null;
  let enrollMap = {};
  if (courseId && rows.length) {
    const { data: enrollRows } = await supabase.from("student_enrollments").select("id,user_id,verified").eq("course_id", courseId).in("user_id", rows.map(r => r.user_id));
    (enrollRows || []).forEach(e => { enrollMap[e.user_id] = e; });
  }
  const verifyCell = (m) => {
    if (!courseId) return `<span class="panel-sub">—</span>`;
    const e = enrollMap[m.user_id];
    if (!e) return `<span class="panel-sub">Not enrolled</span>`;
    const badge = statusBadge(e.verified ? "verified" : "pending");
    const btn = e.verified ? `<button class="btn btn-ghost btn-sm" data-act="cbm-unverify-enrollment" data-eid="${esc(e.id)}" data-bid="${esc(batchId)}">Unverify</button>` : `<button class="btn btn-primary btn-sm" data-act="cbm-verify-enrollment" data-eid="${esc(e.id)}" data-bid="${esc(batchId)}">Verify</button>`;
    return `${badge} ${btn}`;
  };
  box.innerHTML = `<div class="table-scroll">${rows.length ? `<table class="data-table"><thead><tr><th>Name</th><th>Role in batch</th><th>Enrollment</th><th></th></tr></thead><tbody>${rows.map(m => `<tr><td>${esc(repNameCache[m.user_id] || "—")}</td><td style="text-transform:capitalize">${esc(m.role_in_batch)}</td><td>${verifyCell(m)}</td><td><button class="btn btn-sm btn-danger-text" data-act="cbm-remove-member" data-id="${esc(m.id)}" data-bid="${esc(batchId)}">Remove</button></td></tr>`).join("")}</tbody></table>` : `<div class="empty-box">No members yet.</div>`}</div><div class="toolbar-row" style="margin-top:10px"><input class="input" id="cbm-adduser-${esc(batchId)}" placeholder="Search user by name…"><select class="input" id="cbm-addrole-${esc(batchId)}" style="max-width:140px"><option value="student">Student</option><option value="coordinator">Coordinator</option></select><button class="btn btn-ghost btn-sm" data-act="cbm-search-user" data-bid="${esc(batchId)}">Search</button></div><div id="cbm-adduser-results-${esc(batchId)}"></div>`;
}
async function cbmSetEnrollmentVerified(enrollmentId, verified, batchId) {
  const key = "verify-enrollment:" + enrollmentId;
  if (JC_CBM_ACTIONS.has(key)) return;
  JC_CBM_ACTIONS.add(key);
  try {
    const { error } = await supabase.rpc("jc_admin_verify_enrollment", { p_enrollment_id: enrollmentId, p_verified: verified });
    if (error) { toast(jcErrMsg(error), true); return; }
    toast(verified ? "Enrollment verified." : "Verification removed.");
    await cbmRenderMembers(batchId);
  } finally {
    JC_CBM_ACTIONS.delete(key);
  }
}
window.cbmSetEnrollmentVerified = cbmSetEnrollmentVerified;
async function cbmSearchUserForBatch(batchId) {
  const q = ($("#cbm-adduser-" + batchId)?.value || "").trim();
  const box = $("#cbm-adduser-results-" + batchId); if (!box) return;
  if (!q) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="state-msg">Searching…</div>`;
  const { data, error } = await supabase.from("profiles").select("id,full_name,role").ilike("full_name", `%${q}%`).limit(8);
  if (error) { box.innerHTML = dim("Search failed: " + jcErrMsg(error)); return; }
  const rows = data || [];
  box.innerHTML = rows.length ? rows.map(u => `
    <div class="list-row"><div class="main"><div class="t">${esc(u.full_name || "—")}</div><div class="d" style="text-transform:capitalize">${esc(u.role)}</div></div>
    <button class="btn btn-sm btn-primary" data-act="cbm-add-member" data-bid="${esc(batchId)}" data-uid="${esc(u.id)}">+ Add</button></div>`).join("")
    : `<div class="empty-box">No users match.</div>`;
}
async function cbmAddMemberToBatch(batchId, userId) {
  const key = "add-member:" + batchId + ":" + userId; if (JC_CBM_ACTIONS.has(key)) return; JC_CBM_ACTIONS.add(key);
  try { const role = $("#cbm-addrole-" + batchId)?.value || "student"; const r = await supabase.from("batch_members").insert({ batch_id: batchId, user_id: userId, role_in_batch: role }).select("id"); if (r.error) throw r.error; toast("Member added."); $("#cbm-adduser-" + batchId).value = ""; $("#cbm-adduser-results-" + batchId).innerHTML = ""; await cbmRenderMembers(batchId); await cbmLoadBatches(); }
  catch (err) { toast(jcErrMsg(err), true); } finally { JC_CBM_ACTIONS.delete(key); }
}
async function cbmRemoveMember(memberId, batchId) {
  const key = "remove-member:" + memberId; if (JC_CBM_ACTIONS.has(key)) return;
  if (!await confirmModal("Remove this member from the batch?", "")) return; JC_CBM_ACTIONS.add(key);
  try { const r = await supabase.from("batch_members").delete().eq("id", memberId).select("id"); if (r.error) throw r.error; if (!r.data || !r.data.length) throw new Error("Nothing was removed — check your permission."); toast("Removed."); await cbmRenderMembers(batchId); await cbmLoadBatches(); }
  catch (err) { toast(jcErrMsg(err), true); } finally { JC_CBM_ACTIONS.delete(key); }
}
async function cbmLoadPayments() {
  const box = $("#cbm-payments-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("course_payment_requests").select("id,user_id,course_id,amount,currency,payment_method,transaction_reference,receipt_path,status,submitted_at,review_note,courses(title)").order("submitted_at", { ascending: false }).limit(100);
  if (error) { box.innerHTML = `<div class="state-msg jc-state-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="cbmLoadPayments()">Try again</button></div>`; return; }
  const rows = data || [];
  await repResolveNames(rows.map(r => r.user_id));
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No payment requests yet.</div>`; return; }
  box.innerHTML = `<table class="data-table"><thead><tr><th>Student</th><th>Course</th><th>Amount</th><th>Method / reference</th><th>Status</th><th>Receipt</th><th></th></tr></thead><tbody>${rows.map(r => `<tr>
    <td>${esc(repNameCache[r.user_id] || "—")}</td><td>${esc(r.courses?.title || "—")}</td><td>${esc(r.currency || "PKR")} ${esc(r.amount)}</td>
    <td>${esc(r.payment_method)}<br><span class="panel-sub">${esc(r.transaction_reference || "—")}</span></td><td>${jcPaymentStatusHtml(r.status, r.review_note)}</td>
    <td>${r.receipt_path ? `<button class="btn btn-ghost btn-sm" onclick="cbmOpenReceipt('${esc(r.receipt_path)}')">Open</button>` : "—"}</td>
    <td>${r.status === "pending" ? `<div class="jc-payment-review-actions"><button class="btn btn-primary btn-sm" onclick="cbmApprovePayment('${r.id}')">Approve</button> <button class="btn btn-danger-text btn-sm" onclick="cbmRejectPayment('${r.id}')">Reject</button></div>` : ""}</td>
  </tr>`).join("")}</tbody></table>`;
}
async function cbmOpenReceipt(path) {
  if (!path) return;
  const { data, error } = await supabase.storage.from("course-payment-receipts").createSignedUrl(path, 300);
  if (error) { toast(jcErrMsg(error), true); return; }
  if (!data?.signedUrl) { toast("Receipt preview is unavailable.", true); return; }
  window.open(data.signedUrl, "_blank", "noopener");
}
const JC_PAYMENT_REVIEW_ACTIONS = new Set();
async function cbmApprovePayment(id) {
  if (!id || JC_PAYMENT_REVIEW_ACTIONS.has(id)) return;
  JC_PAYMENT_REVIEW_ACTIONS.add(id);
  const note = prompt("Approval note (optional):") || null;
  try {
    const { error } = await supabase.rpc("jc_admin_approve_course_payment", { p_request_id: id, p_note: note });
    if (error) { toast(jcErrMsg(error), true); return; }
    toast("Payment approved and enrollment activated."); await cbmLoadPayments();
  } finally { JC_PAYMENT_REVIEW_ACTIONS.delete(id); }
}
async function cbmRejectPayment(id) {
  if (!id || JC_PAYMENT_REVIEW_ACTIONS.has(id)) return;
  JC_PAYMENT_REVIEW_ACTIONS.add(id);
  const note = prompt("Rejection reason (required):") || "";
  try {
    if (note.trim().length < 3) { toast("A rejection note of at least 3 characters is required.", true); return; }
    const { error } = await supabase.rpc("jc_admin_reject_course_payment", { p_request_id: id, p_note: note.trim() });
    if (error) { toast(jcErrMsg(error), true); return; }
    toast("Payment rejected."); await cbmLoadPayments();
  } finally { JC_PAYMENT_REVIEW_ACTIONS.delete(id); }
}
window.cbmOpenReceipt = cbmOpenReceipt; window.cbmApprovePayment = cbmApprovePayment; window.cbmRejectPayment = cbmRejectPayment;

async function initUserAccess() {
  if (!uaOrgsCache) {
    const { data, error } = await supabase.from("organizations").select("id,name").order("name");
    uaOrgsCache = error ? [] : (data || []);
  }
  await loadUserAccessList();
  uaInited = true;
}
async function loadUserAccessList() {
  const box = $("#ua-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const q = ($("#ua-search")?.value || "").trim();
  const roleFilter = $("#ua-filter-role")?.value || "";
  const verifFilter = $("#ua-filter-verif")?.value || "";
  let query = supabase.from("profiles")
    .select("id, full_name, role, verification_status, organization_id, is_blocked, blocked_reason, created_at")
    .order("created_at", { ascending: false });
  if (q) query = query.ilike("full_name", `%${q}%`);
  if (roleFilter) query = query.eq("role", roleFilter);
  if (verifFilter) query = query.eq("verification_status", verifFilter);
  const { data, error } = await query;
  if (error) { box.innerHTML = dim("Cannot load users: " + jcErrMsg(error)); return; }
  const rows = data || [];
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No users match.</div>`; return; }
  const orgOptions = (currentOrgId) => `<option value="">— none —</option>` + uaOrgsCache.map(o =>
    `<option value="${esc(o.id)}" ${String(o.id) === String(currentOrgId) ? "selected" : ""}>${esc(o.name)}</option>`).join("");
  box.innerHTML = `<table class="data-table"><thead><tr>
      <th>Name</th><th>Role</th><th>Verification</th><th>Organization</th><th>Access</th><th></th>
    </tr></thead><tbody>` + rows.map(u => `
    <tr data-uid="${esc(u.id)}">
      <td>${esc(u.full_name || "—")}<div style="font-size:11px;color:var(--faint)">${esc(String(u.id).slice(0,8))}…</div></td>
      <td><select class="input ua-role-select" data-uid="${esc(u.id)}" style="height:30px;min-width:130px">
        ${UA_ROLES.map(r => `<option value="${r}" ${r === u.role ? "selected" : ""}>${r[0].toUpperCase()+r.slice(1)}</option>`).join("")}
      </select></td>
      <td>
        <span class="tag" style="margin-right:6px">
          <span class="dot ${u.verification_status === "verified" ? "dot-open" : u.verification_status === "rejected" ? "dot-closed" : "dot-pending"}"></span>
          ${esc(u.verification_status || "pending")}
        </span>
        <button class="btn btn-sm btn-ghost" data-act="ua-verify" data-uid="${esc(u.id)}" data-v="verified">Approve</button>
        <button class="btn btn-sm btn-danger-text" data-act="ua-verify" data-uid="${esc(u.id)}" data-v="rejected">Reject</button>
      </td>
      <td><select class="input ua-org-select" data-uid="${esc(u.id)}" style="height:30px;min-width:150px">${orgOptions(u.organization_id)}</select></td>
      <td>
        ${u.is_blocked
          ? `<span class="tag" style="margin-right:6px"><span class="dot dot-closed"></span>Blocked${u.blocked_reason ? " — " + esc(u.blocked_reason) : ""}</span><button class="btn btn-sm btn-ghost" data-act="ua-unblock" data-uid="${esc(u.id)}">Unblock</button>`
          : `<button class="btn btn-sm btn-ghost" data-act="ua-block" data-uid="${esc(u.id)}">Block</button>`}
      </td>
      <td>
        <button class="btn btn-sm btn-danger-text" data-act="ua-delete" data-uid="${esc(u.id)}">Delete</button>
        <div class="field-msg" id="ua-msg-${esc(u.id)}"></div>
      </td>
    </tr>`).join("") + `</tbody></table>`;
}
async function uaSetRole(uid, role) {
  const msg = $("#ua-msg-" + uid);
  const { error } = await supabase.rpc("jc_admin_set_role", { p_user_id: uid, p_role: role });
  if (msg) msg.textContent = error ? ("Failed: " + jcErrMsg(error)) : "Role updated.";
  if (!error) toast("Role updated.");
}
async function uaSetVerification(uid, status) {
  const msg = $("#ua-msg-" + uid);
  const { error } = await supabase.rpc("jc_admin_set_verification", { p_user_id: uid, p_status: status });
  if (error) { if (msg) msg.textContent = "Failed: " + jcErrMsg(error); return; }
  toast(status === "verified" ? "Approved." : "Rejected.");
  loadUserAccessList();
}
async function uaSetOrg(uid, orgId) {
  const msg = $("#ua-msg-" + uid);
  const { error } = await supabase.rpc("jc_admin_set_organization", { p_user_id: uid, p_org_id: orgId || null });
  if (msg) msg.textContent = error ? ("Failed: " + jcErrMsg(error)) : "Organization updated.";
  if (!error) toast("Organization updated.");
}
async function uaSetBlocked(uid, blocked) {
  let reason = null;
  if (blocked) { reason = prompt("Reason for blocking this user (optional):") || null; }
  const { error } = await supabase.rpc("jc_admin_set_blocked", { p_user_id: uid, p_blocked: blocked, p_reason: reason });
  if (error) { toast("Failed: " + jcErrMsg(error)); return; }
  toast(blocked ? "User blocked." : "User unblocked.");
  loadUserAccessList();
}
async function uaDeleteUser(uid) {
  if (!(await confirmModal("Delete this user?", "This cannot be undone — their account and profile will be removed."))) return;
  const { error } = await supabase.rpc("jc_admin_delete_user", { p_user_id: uid });
  if (error) { toast("Failed: " + jcErrMsg(error)); return; }
  toast("User deleted.");
  loadUserAccessList();
}
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-act='cbm-create-batch']")) { await cbmCreateBatch(); return; }
  const cbs = e.target.closest("[data-act='cbm-save-batch']"); if (cbs) { await cbmSaveBatch(cbs.dataset.id); return; }
  const cbd = e.target.closest("[data-act='cbm-delete-batch']"); if (cbd) { await cbmDeleteBatch(cbd.dataset.id); return; }
  const cbt = e.target.closest("[data-act='cbm-toggle-members']"); if (cbt) { cbmToggleMembers(cbt.dataset.id); return; }
  const cbsu = e.target.closest("[data-act='cbm-search-user']"); if (cbsu) { await cbmSearchUserForBatch(cbsu.dataset.bid); return; }
  const cba = e.target.closest("[data-act='cbm-add-member']"); if (cba) { await cbmAddMemberToBatch(cba.dataset.bid, cba.dataset.uid); return; }
  const cbr = e.target.closest("[data-act='cbm-remove-member']"); if (cbr) { await cbmRemoveMember(cbr.dataset.id, cbr.dataset.bid); return; }
  const cbve = e.target.closest("[data-act='cbm-verify-enrollment']"); if (cbve) { await cbmSetEnrollmentVerified(cbve.dataset.eid, true, cbve.dataset.bid); return; }
  const cbuve = e.target.closest("[data-act='cbm-unverify-enrollment']"); if (cbuve) { await cbmSetEnrollmentVerified(cbuve.dataset.eid, false, cbuve.dataset.bid); return; }
  if (e.target.closest("[data-act='cbm-payment-refresh']")) { await cbmLoadPayments(); return; }
  const v = e.target.closest("[data-act='ua-verify']"); if (v) { await uaSetVerification(v.dataset.uid, v.dataset.v); return; }
  const bl = e.target.closest("[data-act='ua-block']"); if (bl) { await uaSetBlocked(bl.dataset.uid, true); return; }
  const ub = e.target.closest("[data-act='ua-unblock']"); if (ub) { await uaSetBlocked(ub.dataset.uid, false); return; }
  const del = e.target.closest("[data-act='ua-delete']"); if (del) { await uaDeleteUser(del.dataset.uid); return; }
  if (e.target.closest("[data-act='ua-refresh']")) await loadUserAccessList();
});
document.addEventListener("change", async (e) => {
  if (e.target?.classList?.contains("ua-role-select")) await uaSetRole(e.target.dataset.uid, e.target.value);
  else if (e.target?.classList?.contains("ua-org-select")) await uaSetOrg(e.target.dataset.uid, e.target.value);
  else if (["ua-filter-role","ua-filter-verif"].includes(e.target.id)) await loadUserAccessList();
});
document.addEventListener("keyup", async (e) => {
  if (e.target.id === "ua-search") await loadUserAccessList();
});
// ======== Admin: JLSC Governance Control ========
let jlscGovernanceInited = false;
let jlscGovernanceEditingId = null;
const jlscGovernanceFields = () => ({
  slug: $("#jlsc-gc-slug")?.value.trim(),
  content_type: $("#jlsc-gc-type")?.value,
  title: $("#jlsc-gc-title")?.value.trim(),
  summary: $("#jlsc-gc-summary")?.value.trim() || null,
  body: $("#jlsc-gc-body")?.value.trim() || "",
  table_data: JSON.parse($("#jlsc-gc-table")?.value.trim() || "[]"),
  sort_order: Number($("#jlsc-gc-order")?.value || 0),
  status: $("#jlsc-gc-status")?.value,
  is_public: Boolean($("#jlsc-gc-public")?.checked),
});
const clearJlscGovernanceForm = () => {
  jlscGovernanceEditingId = null;
  ["#jlsc-gc-slug", "#jlsc-gc-title", "#jlsc-gc-summary", "#jlsc-gc-body", "#jlsc-gc-table"].forEach((id) => { const el = $(id); if (el) el.value = id === "#jlsc-gc-table" ? "[]" : ""; });
  const type = $("#jlsc-gc-type"); if (type) type.value = "overview";
  const order = $("#jlsc-gc-order"); if (order) order.value = "100";
  const status = $("#jlsc-gc-status"); if (status) status.value = "draft";
  const pub = $("#jlsc-gc-public"); if (pub) pub.checked = false;
};
async function loadJlscGovernanceContent() {
  const list = $("#jlsc-gc-list"); if (!list) return;
  list.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("jlsc_governance_content").select("id,slug,content_type,title,status,is_public,sort_order,updated_at").order("sort_order").limit(100);
  if (error) { list.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error.message)}</div>`; return; }
  if (!data?.length) { list.innerHTML = `<div class="empty-box">No JLSC governance records yet.</div>`; return; }
  list.innerHTML = `<table class="table"><thead><tr><th>Title</th><th>Type</th><th>Status</th><th>Public</th><th>Order</th><th>Action</th></tr></thead><tbody>${data.map((row) => `<tr><td><strong>${esc(row.title)}</strong><div class="row-sub">${esc(row.slug)}</div></td><td>${esc(row.content_type)}</td><td>${statusBadge(row.status)}</td><td>${row.is_public ? "Yes" : "No"}</td><td>${esc(row.sort_order)}</td><td><button class="btn btn-ghost btn-sm" data-act="jlsc-gc-edit" data-id="${esc(row.id)}">Edit</button></td></tr>`).join("")}</tbody></table>`;
}
async function editJlscGovernanceContent(id) {
  const { data, error } = await supabase.from("jlsc_governance_content").select("id,slug,content_type,title,summary,body,table_data,status,is_public,sort_order").eq("id", id).maybeSingle();
  if (error || !data) return toast(error?.message || "JLSC content record not found.", true);
  jlscGovernanceEditingId = data.id;
  $("#jlsc-gc-slug").value = data.slug; $("#jlsc-gc-type").value = data.content_type; $("#jlsc-gc-title").value = data.title; $("#jlsc-gc-summary").value = data.summary || ""; $("#jlsc-gc-body").value = data.body || ""; $("#jlsc-gc-table").value = JSON.stringify(data.table_data || [], null, 2); $("#jlsc-gc-status").value = data.status; $("#jlsc-gc-public").checked = Boolean(data.is_public); $("#jlsc-gc-order").value = data.sort_order ?? 0;
  $("#jlsc-gc-slug").focus();
}
async function saveJlscGovernanceContent() {
  const msg = $("#jlsc-gc-msg");
  let payload;
  try { payload = jlscGovernanceFields(); } catch (_) { if (msg) msg.textContent = "Table data must be valid JSON array."; return; }
  if (!payload.slug || !payload.title || !Array.isArray(payload.table_data)) { if (msg) msg.textContent = "Slug, title and a JSON array are required."; return; }
  const button = $("[data-act='jlsc-gc-save']"); if (button) button.disabled = true;
  if (msg) msg.textContent = "Saving…";
  try {
    const query = jlscGovernanceEditingId ? supabase.from("jlsc_governance_content").update(payload).eq("id", jlscGovernanceEditingId) : supabase.from("jlsc_governance_content").insert(payload);
    const { error } = await query;
    if (error) throw error;
    if (msg) msg.textContent = "Saved. Public visibility follows the Published + Public settings.";
    clearJlscGovernanceForm(); await loadJlscGovernanceContent();
  } catch (error) { if (msg) msg.textContent = error.message || "Save failed."; }
  finally { if (button) button.disabled = false; }
}
const jlscPublicDocumentMimes = { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain" };
const formatJlscDocSize = (bytes) => Number(bytes) < 1024 * 1024 ? `${Math.max(1, Math.round(Number(bytes) / 1024))} KB` : `${(Number(bytes) / (1024 * 1024)).toFixed(1)} MB`;
async function loadJlscPublicDocuments() {
  const list = $("#jlsc-doc-list"); if (!list) return;
  list.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("jlsc_controlled_documents").select("id,document_type,title,file_name,mime_type,file_size_bytes,storage_path,public_url,lifecycle_status,is_public,issued_at").like("storage_path", "jlsc/governance/%").order("created_at", { ascending: false }).limit(100);
  if (error) { list.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error.message)}</div>`; return; }
  if (!data?.length) { list.innerHTML = `<div class="empty-box">No JLSC governance documents have been uploaded yet.</div>`; return; }
  list.innerHTML = `<table class="table"><thead><tr><th>Title</th><th>Category</th><th>File</th><th>Visibility</th><th>Issued</th><th>Saved public URL</th><th>Action</th></tr></thead><tbody>${data.map((row) => {
    const visible = row.is_public && row.lifecycle_status === "issued";
    const publicUrl = visible && row.storage_path?.startsWith("jlsc/governance/") ? (row.public_url || supabase.storage.from("site-assets").getPublicUrl(row.storage_path).data.publicUrl) : "";
    return `<tr data-pubdoc-id="${esc(row.id)}" data-pubdoc-path="${esc(row.storage_path)}"><td><strong>${esc(row.title)}</strong></td><td>${esc(row.document_type)}</td><td>${esc(row.file_name || "—")}<div class="row-sub">${esc(formatJlscDocSize(row.file_size_bytes || 0))}</div></td><td>${visible ? statusBadge("issued") : statusBadge(row.lifecycle_status)}</td><td>${esc(row.issued_at ? new Date(row.issued_at).toLocaleDateString() : "—")}</td><td>${publicUrl && visible ? `<a class="btn btn-ghost btn-sm" href="${esc(publicUrl)}" target="_blank" rel="noopener noreferrer">Open</a><div class="row-sub" style="max-width:280px;overflow-wrap:anywhere">${esc(publicUrl)}</div>` : "—"}</td><td><button class="btn btn-ghost btn-sm" data-act="jlsc-pubdoc-rename" data-id="${esc(row.id)}">Edit</button> <button class="btn btn-ghost btn-sm" data-act="jlsc-pubdoc-delete" data-id="${esc(row.id)}" data-path="${esc(row.storage_path)}">Delete</button></td></tr>`;
  }).join("")}</tbody></table>`;
}
async function renameJlscPublicDocument(id) {
  const row = document.querySelector(`tr[data-pubdoc-id="${CSS.escape(id)}"]`); if (!row) return;
  const current = row.querySelector("td:first-child strong")?.textContent?.trim() || "";
  const title = window.prompt("New document title:", current);
  if (title && title.trim()) {
    const { error } = await supabase.from("jlsc_controlled_documents").update({ title: title.trim() }).eq("id", id);
    if (error) { toast(jcErrMsg(error), true); return; }
    toast("Document title updated."); await loadJlscPublicDocuments(); return;
  }
  if (!window.confirm("Press OK to replace the file instead, or Cancel to leave it unchanged.")) return;
  const oldPath = row.dataset.pubdocPath;
  const input = document.createElement("input"); input.type = "file"; input.accept = ".pdf,.doc,.docx,.txt";
  input.onchange = async () => {
    const file = input.files?.[0]; if (!file) return;
    if (file.size > 25 * 1024 * 1024) { toast("Maximum file size is 25 MB.", true); return; }
    const ext = file.name.split(".").pop().toLowerCase();
    const mime = jlscPublicDocumentMimes[ext];
    if (!mime) { toast("Use PDF, DOC, DOCX or TXT.", true); return; }
    const originalName = String(file.name || "").split(/[\\/]/).pop();
    const safeName = originalName.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(-120) || `document.${ext}`;
    const newPath = `jlsc/governance/${crypto.randomUUID()}-${safeName}`;
    const up = await supabase.storage.from("site-assets").upload(newPath, file, { upsert: false, contentType: mime, cacheControl: "3600" });
    if (up.error) { toast(jcErrMsg(up.error), true); return; }
    const publicUrl = supabase.storage.from("site-assets").getPublicUrl(newPath).data?.publicUrl;
    const { error } = await supabase.from("jlsc_controlled_documents").update({ storage_path: newPath, public_url: publicUrl, file_name: originalName, mime_type: mime, file_size_bytes: file.size }).eq("id", id);
    if (error) { await supabase.storage.from("site-assets").remove([newPath]); toast(jcErrMsg(error), true); return; }
    if (oldPath) await supabase.storage.from("site-assets").remove([oldPath]);
    toast("Document file replaced."); await loadJlscPublicDocuments();
  };
  input.click();
}
async function deleteJlscPublicDocument(id, path) {
  if (!window.confirm("Delete this public document permanently? Its public link will stop working immediately. This cannot be undone.")) return;
  const { error } = await supabase.from("jlsc_controlled_documents").delete().eq("id", id);
  if (error) { toast(jcErrMsg(error), true); return; }
  if (path) await supabase.storage.from("site-assets").remove([path]);
  toast("Document deleted."); await loadJlscPublicDocuments();
}
document.addEventListener("click", async (e) => {
  const ren = e.target.closest("[data-act='jlsc-pubdoc-rename']"); if (ren) { await renameJlscPublicDocument(ren.dataset.id); return; }
  const del = e.target.closest("[data-act='jlsc-pubdoc-delete']"); if (del) await deleteJlscPublicDocument(del.dataset.id, del.dataset.path);
});
async function uploadJlscPublicDocument() {
  const msg = $("#jlsc-doc-msg");
  const button = $(`[data-act='jlsc-doc-upload']`);
  const title = $("#jlsc-doc-title")?.value.trim();
  const documentType = $("#jlsc-doc-type")?.value;
  const file = $("#jlsc-doc-file")?.files?.[0];
  if (!title || !file) { if (msg) msg.textContent = "Enter a public title and choose a document file."; return; }
  if (!$("#jlsc-doc-public-confirm")?.checked) { if (msg) msg.textContent = "Confirm that the file itself is approved for public release before uploading."; return; }
  if (file.size > 25 * 1024 * 1024) { if (msg) msg.textContent = "The selected file exceeds the 25 MB limit."; return; }
  const originalName = String(file.name || "").split(/[\\/]/).pop();
  const extension = originalName.split(".").pop()?.toLowerCase();
  if (!Object.hasOwn(jlscPublicDocumentMimes, extension)) { if (msg) msg.textContent = "Only PDF, DOC, DOCX or TXT files can be published here."; return; }
  const mimeType = jlscPublicDocumentMimes[extension];
  if (file.type && file.type !== mimeType && !(extension === "doc" && file.type === "application/octet-stream")) { if (msg) msg.textContent = "The selected file type does not match its extension."; return; }
  if (!$("#jlsc-doc-url")?.value) { const urlField = $("#jlsc-doc-url"); if (urlField) urlField.value = ""; }
  if (button) button.disabled = true;
  if (msg) msg.textContent = "Checking admin access and uploading…";
  let storagePath = "";
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) throw new Error("Sign in with an authorised JurisCraft Admin account to upload documents.");
    const { data: profile, error: profileError } = await supabase.from("profiles").select("role,is_blocked").eq("id", authData.user.id).maybeSingle();
    if (profileError || profile?.role !== "admin" || profile?.is_blocked) throw new Error("Only an active JurisCraft Admin account can upload to the public document library.");
    const { data: root, error: rootError } = await supabase.from("jlsc_directory_units").select("id").eq("slug", "pakistan").eq("unit_level", "national").maybeSingle();
    if (rootError || !root?.id) throw new Error("The approved Pakistan/National JLSC unit could not be found.");
    const safeName = originalName.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(-120) || `document.${extension}`;
    storagePath = `jlsc/governance/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage.from("site-assets").upload(storagePath, file, { upsert: false, contentType: mimeType, cacheControl: "3600" });
    if (uploadError) throw uploadError;
    const publicUrl = supabase.storage.from("site-assets").getPublicUrl(storagePath).data?.publicUrl;
    const expectedUrlPrefix = "https://uvldpkeomlzzhivfvkef.supabase.co/storage/v1/object/public/site-assets/jlsc/governance/";
    if (!publicUrl || !publicUrl.startsWith(expectedUrlPrefix)) throw new Error("Could not create a valid public URL for this project’s JLSC document.");
    const issuedAt = new Date().toISOString();
    const { error: insertError } = await supabase.from("jlsc_controlled_documents").insert({
      unit_id: root.id, document_type: documentType, title, storage_path: storagePath, public_url: publicUrl,
      file_name: originalName, mime_type: mimeType, file_size_bytes: file.size,
      lifecycle_status: "issued", is_public: true, issued_at: issuedAt,
      created_by: authData.user.id, issued_by: authData.user.id,
    });
    if (insertError) {
      await supabase.storage.from("site-assets").remove([storagePath]);
      storagePath = "";
      throw insertError;
    }
    storagePath = "";
    const urlField = $("#jlsc-doc-url"); if (urlField) urlField.value = publicUrl;
    if (msg) msg.textContent = "Uploaded and published. The public URL is saved with the document record below.";
    $("#jlsc-doc-title").value = ""; $("#jlsc-doc-file").value = ""; $("#jlsc-doc-public-confirm").checked = false;
    await loadJlscPublicDocuments();
  } catch (error) {
    if (storagePath) await supabase.storage.from("site-assets").remove([storagePath]);
    if (msg) msg.textContent = error.message || "Document upload failed.";
  } finally { if (button) button.disabled = false; }
}
function initJlscGovernanceControl() {
  if (jlscGovernanceInited) { loadJlscGovernanceContent(); loadJlscPublicDocuments(); initJlscCabinetElectionAdmin(); jtmLoadTeamOptions().then(loadJlscTeamPhotos); return; }
  jlscGovernanceInited = true; clearJlscGovernanceForm(); loadJlscGovernanceContent(); loadJlscPublicDocuments(); initJlscCabinetElectionAdmin();
  jtmLoadTeamOptions().then(loadJlscTeamPhotos);
  $("#jtm-filter-team")?.addEventListener("change", loadJlscTeamPhotos);
  $("#jtm-search")?.addEventListener("input", () => { clearTimeout(window.__jtmSearchT); window.__jtmSearchT = setTimeout(loadJlscTeamPhotos, 300); });
}
document.addEventListener("click", async (event) => {
  if (event.target.closest("[data-act='jlsc-gc-save']")) { await saveJlscGovernanceContent(); return; }
  if (event.target.closest("[data-act='jlsc-gc-new']")) { clearJlscGovernanceForm(); return; }
  if (event.target.closest("[data-act='jlsc-doc-upload']")) { await uploadJlscPublicDocument(); return; }
  const edit = event.target.closest("[data-act='jlsc-gc-edit']"); if (edit) await editJlscGovernanceContent(edit.dataset.id);
});

// ======== Admin: Legal Content Management (Sub-phase H, block 1) ========
// Reference-data writes are enforced server-side by RLS via private.is_admin();
// this UI is a convenience layer, not the authorization boundary.
let adminInited = false;
function initAdmin() {
  loadAdminPracticeAreas(); loadAdminStatutes(); populateAdminSectionStatuteSelect(); populateAdminImportFileStatuteSelect();
  loadAdminBailCategories(); populateAdminGroundsBailSelect();
  populateAdminCaseBailSelect(); loadAdminCaseLaw(); loadAdminJudgments();
  populateAdminChecklistSelects();
  adminInited = true;
}
function vbadge(status) {
  return status === "verified" ? `<span class="vbadge verified">Verified</span>` : `<span class="vbadge unverified">Unverified — manual verification required</span>`;
}
// Generic colored status badge for plain table status columns (student IDs, certificates,
// course management, etc.) — maps common status words onto the shared .badge color variants
// instead of printing raw, uncolored text. Falls back to the neutral variant for anything
// not recognized, so it never hides an unexpected status value.
function statusBadge(status) {
  const s = String(status || "").toLowerCase();
  const label = s.replace(/_/g, " ") || "—";
  let variant = "neutral";
  if (["active", "open", "approved", "verified", "published", "valid"].includes(s)) variant = "active";
  else if (["pending", "pending_approval", "review", "draft", "in_review"].includes(s)) variant = "pending";
  else if (["closed", "archived", "expired", "inactive"].includes(s)) variant = "closed";
  else if (["rejected", "revoked", "error", "failed"].includes(s)) variant = "error";
  else if (["success", "done", "completed", "issued"].includes(s)) variant = "success";
  return `<span class="badge badge--${variant}">${esc(label)}</span>`;
}
// --- Multilingual: client-side mirror of api/_lib/resolveLegalText.js, read-only,
// for Admin tables only (Phase 6). Batch-fetches the 'ur' variant for a set of
// content_node_id's and renders a resolved-text cell with a filing-grade badge,
// so a reviewer can see translation status without leaving the admin list.
// Never writes anything — editing a variant is still future work (Translations tab).
async function fetchUrVariantsByNode(nodeIds) {
  const ids = [...new Set((nodeIds || []).filter(Boolean))];
  if (!ids.length) return {};
  const { data, error } = await supabase.from("legal_content_variant")
    .select("node_id,language_code,text,legal_validity_status,sync_status")
    .in("node_id", ids).eq("language_code", "ur");
  if (error || !data) return {};
  const byNode = {};
  data.forEach(r => { byNode[r.node_id] = r; variantsCache[r.node_id] = r; });
  return byNode;
}
// table -> { reload: loader fn, contentType: legal_content_node.content_type value }
// Used by admEditUrdu/admVerifyUrdu below so one generic pair of functions
// covers all 5 tables instead of writing 5 near-identical ones.
const UR_TABLE_CONFIG = {
  statutes: { reload: () => loadAdminStatutes(), contentType: "statute_name" },
  statute_sections: { reload: () => loadAdminSections(), contentType: "section_heading" },
  bail_categories: { reload: () => loadAdminBailCategories(), contentType: "ground_text" },
  grounds_library: { reload: () => loadAdminGrounds(), contentType: "ground_text" },
  case_law_references: { reload: () => loadAdminCaseLaw(), contentType: "citation" },
};
function urResolvedCell(table, rowId, nodeId, sourceText) {
  const existing = nodeId ? variantsCache[nodeId] : null;
  const editAttrs = `data-act="adm-ur-edit" data-ur-table="${table}" data-ur-row="${rowId}" data-ur-node="${nodeId || ""}" data-ur-src="${escAttr(sourceText || "")}"`;
  if (!existing) {
    return `<span class="row-sub">Not yet translated</span> <button class="btn btn-ghost btn-sm" ${editAttrs}>Add Urdu</button>`;
  }
  const safe = existing.legal_validity_status === "source" || existing.legal_validity_status === "verified_legal_grade";
  const badge = safe
    ? `<span class="vbadge verified">Filing-grade</span>`
    : `<span class="vbadge unverified">Unverified translation — do not file</span>`;
  const stale = existing.sync_status === "stale" ? ` <span class="vbadge unverified">Stale — source changed</span>` : "";
  const verifyBtn = safe ? "" : `<button class="btn btn-ghost btn-sm" data-act="adm-ur-verify" data-ur-node="${nodeId}" data-ur-table="${table}">Mark filing-grade</button>`;
  return `<div class="row-title" dir="rtl" lang="ur">${esc(existing.text)}</div>${badge}${stale}
    <button class="btn btn-ghost btn-sm" ${editAttrs}>Edit</button> ${verifyBtn}`;
}
// Cache of the last fetchUrVariantsByNode() result keyed by node_id, so
// urResolvedCell (a pure render function, called inside .map()) doesn't need
// to be async itself — the loader fetches once, stores it here, then renders.
let variantsCache = {};
function escAttr(s) { return esc(s).replace(/"/g, "&quot;"); }
window.escAttr = escAttr; // used by a classic <script> block too
async function admEditUrdu(table, rowId, nodeId, sourceText) {
  const cfg = UR_TABLE_CONFIG[table];
  if (!cfg) return toast("Unknown table for Urdu edit.", true);
  const current = nodeId ? (variantsCache[nodeId]?.text || "") : "";
  const text = prompt(`Urdu translation${sourceText ? ` for:\n"${sourceText}"` : ""}\n\nEnter the Urdu text (will be saved as "needs_review" until a lawyer verifies it):`, current);
  if (text === null) return;
  if (!text.trim()) return toast("Urdu text cannot be empty.", true);

  let nid = nodeId;
  if (!nid) {
    const { data: node, error: nodeErr } = await supabase.from("legal_content_node")
      .insert({ content_type: cfg.contentType, owning_table: table, owning_row_id: String(rowId), node_kind: "statement", source_language: "en" })
      .select("id").single();
    if (nodeErr) return toast(jcErrMsg(nodeErr), true);
    nid = node.id;
    const linkErr = (await supabase.from(table).update({ content_node_id: nid }).eq("id", rowId)).error;
    if (linkErr) return toast(jcErrMsg(linkErr), true);
  }

  const varErr = (await supabase.from("legal_content_variant")
    .upsert({ node_id: nid, language_code: "ur", text, legal_validity_status: "needs_review", translation_method: "human" }, { onConflict: "node_id,language_code" })).error;
  if (varErr) return toast(jcErrMsg(varErr), true);

  await supabase.from("legal_content_audit").insert({ table_name: table, record_id: rowId, action: "ur_translation_set", performed_by: session?.user?.id || null, source_note: "set via Admin Urdu edit" }).then(() => {}, () => {});
  toast("Urdu text saved — status: needs_review until marked filing-grade.");
  cfg.reload();
}
async function admVerifyUrdu(table, nodeId) {
  const cfg = UR_TABLE_CONFIG[table];
  if (!cfg) return toast("Unknown table for Urdu verify.", true);
  const r = await supabase.from("legal_content_variant")
    .update({ legal_validity_status: "verified_legal_grade", verified_by: session?.user?.id || null, verified_at: new Date().toISOString() })
    .eq("node_id", nodeId).eq("language_code", "ur");
  if (r.error) return toast(jcErrMsg(r.error), true);
  await supabase.from("legal_content_audit").insert({ table_name: "legal_content_variant", record_id: nodeId, action: "ur_marked_filing_grade", performed_by: session?.user?.id || null, source_note: "verified via Admin" }).then(() => {}, () => {});
  toast("Marked filing-grade.");
  cfg.reload();
}
async function admSetVerification(table, id, nextStatus, reload) {
  const r = await supabase.from(table).update({ verification_status: nextStatus }).eq("id", id);
  if (r.error) return toast(jcErrMsg(r.error), true);
  // Log the review in the existing audit table rather than inventing a parallel one.
  await supabase.from("legal_content_audit").insert({ table_name: table, record_id: id, action: "verification_status_changed", performed_by: session?.user?.id || null, source_note: "set to " + nextStatus }).then(() => {}, () => {});
  toast("Verification status updated."); reload();
}
async function admDelete(table, id, reload) {
  const r = await supabase.from(table).delete().eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Deleted."); reload(); }
}

// --- Practice areas ---
let admPaEditId = null;
async function loadAdminPracticeAreas() {
  const box = $("#adm-pa-list"); if (!box) return;
  const { data, error } = await supabase.from("practice_areas").select("id,name,slug,description,sort_order").order("sort_order");
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>#</th><th>Name</th><th>Slug</th><th>Description</th><th></th></tr></thead><tbody>` +
    data.map(p => `<tr>
      <td>${p.sort_order ?? "—"}</td>
      <td><div class="row-title">${esc(p.name)}</div></td>
      <td class="row-sub">${esc(p.slug)}</td>
      <td class="row-sub">${esc(p.description || "—")}</td>
      <td style="white-space:nowrap">
        <button class="btn-icon" data-act="adm-pa-edit" data-id="${p.id}" title="Edit"><span class="ic ic-sm ic-edit"></span></button>
        <button class="btn-icon" data-act="adm-pa-del" data-id="${p.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
function slugify(s) { return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }
function admPaEditRow(id) {
  admPaEditId = id;
  toast("Editing — use the New practice area form above; Save will update this record.");
}
async function admPaSave() {
  const name = prompt("Practice area name:"); if (!name) return;
  const description = prompt("Short description (optional):") || null;
  const payload = admPaEditId ? { name, description } : { name, description, slug: slugify(name) };
  const r = admPaEditId
    ? await supabase.from("practice_areas").update(payload).eq("id", admPaEditId)
    : await supabase.from("practice_areas").insert(payload);
  admPaEditId = null;
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Saved."); loadAdminPracticeAreas(); }
}

// --- Statutes ---
async function loadAdminStatutes() {
  const box = $("#adm-st-list"); if (!box) return;
  const { data, error } = await supabase.from("statutes").select("id,name,short_name,year,source_url,pdf_url,pdf_storage_path,pdf_source_type,pdf_size_bytes,pdf_uploaded_at,verification_status,content_node_id").order("short_name");
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  const urByNode = await fetchUrVariantsByNode(data.map(s => s.content_node_id));
  box.innerHTML = `<table class="dtable"><thead><tr><th>Act</th><th>Year</th><th>Source</th><th>Urdu</th><th>Status</th><th></th></tr></thead><tbody>` +
    data.map(s => `<tr>
      <td><div class="row-title">${esc(s.short_name || s.name)}</div><div class="row-sub">${esc(s.name)}</div></td>
      <td>${s.year ?? "—"}</td>
      <td class="row-sub">${s.pdf_url ? `<button class="btn btn-ghost btn-sm" data-act="adm-st-pdf-preview" data-id="${s.id}" data-url="${esc(s.pdf_url)}">View PDF</button><div style="font-size:11px;margin-top:4px;color:var(--muted)">${s.pdf_source_type === "upload" ? "Managed upload" : "Permanent URL"}</div>` : "No PDF mapped"}</td>
      <td>${urResolvedCell("statutes", s.id, s.content_node_id, s.short_name || s.name)}</td>
      <td>${vbadge(s.verification_status)}</td>
      <td style="white-space:nowrap">
        ${s.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-st-verify" data-id="${s.id}" data-v="verified">Mark verified</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-st-verify" data-id="${s.id}" data-v="not_yet_verified">Unverify</button>`}
        <button class="btn-icon" data-act="adm-st-del" data-id="${s.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
async function admStSave() {
  const name = val("adm-st-name"); if (!name) return toast("Act name is required", true);
  const jurisdiction = val("adm-st-jur"); if (!jurisdiction) return toast("Jurisdiction is required", true);
  const year = val("adm-st-year") ? Number(val("adm-st-year")) : null;
  const source_url = val("adm-st-src") || null;
  const pdfUrlInput = val("adm-st-pdf-url");
  const pdfFile = $("#adm-st-pdf-file")?.files?.[0] || null;
  if (pdfUrlInput && pdfFile) return toast("Use either a permanent PDF URL or upload a PDF, not both.", true);
  if (pdfUrlInput) { try { const u = new URL(pdfUrlInput); if (u.protocol !== "https:") throw new Error(); } catch { return toast("Permanent PDF URL must be a valid HTTPS URL.", true); } }
  if (pdfFile && (pdfFile.type !== "application/pdf" || pdfFile.size > 50 * 1024 * 1024)) return toast("Choose a PDF no larger than 50 MB.", true);
  const r = await supabase.from("statutes").insert({ name, short_name: name, jurisdiction, year, source_url, pdf_url: pdfUrlInput || null, pdf_source_type: pdfUrlInput ? "direct_url" : null, pdf_mime_type: pdfUrlInput ? "application/pdf" : null }).select("id").single();
  if (r.error) return toast(jcErrMsg(r.error), true);
  const statute = r.data?.[0];
  if (pdfFile && statute?.id) {
    const safeName = `${slugify(name) || "statute"}-${Date.now()}.pdf`;
    const storagePath = `statutes/${statute.id}/${safeName}`;
    const upload = await supabase.storage.from("statute-pdfs").upload(storagePath, pdfFile, { contentType: "application/pdf", upsert: false, cacheControl: "31536000" });
    if (upload.error) { await supabase.from("statutes").delete().eq("id", statute.id); return toast("PDF upload failed: " + jcErrMsg(upload.error), true); }
    const publicUrl = supabase.storage.from("statute-pdfs").getPublicUrl(storagePath).data.publicUrl;
    const meta = await supabase.from("statutes").update({ pdf_url: publicUrl, pdf_storage_path: storagePath, pdf_source_type: "upload", pdf_mime_type: "application/pdf", pdf_size_bytes: pdfFile.size, pdf_uploaded_at: new Date().toISOString() }).eq("id", statute.id);
    if (meta.error) return toast("Statute saved but PDF metadata could not be saved: " + jcErrMsg(meta.error), true);
  }
  toast("Added — PDF mapping saved; statute remains unverified until reviewed.");
  ["adm-st-name","adm-st-year","adm-st-jur","adm-st-src","adm-st-pdf-url"].forEach(id => { const el = $("#" + id); if (el) el.value = ""; });
  if ($("#adm-st-pdf-file")) $("#adm-st-pdf-file").value = "";
  loadAdminStatutes(); populateAdminSectionStatuteSelect(); populateAdminImportFileStatuteSelect();
}

// --- Sections ---
// admSecStatuteCache holds {id, short_name, name, unit_label} for every statute so the
// Admin → Sections panel can label rows/forms "Article" (Constitution, QSO) vs "Section"
// (everything else) instead of hardcoding "Section" — unit_label is the DB source of truth.
let admSecStatuteCache = [];
function admSecCurrentUnitLabel() {
  const statuteId = $("#adm-sec-statute")?.value;
  const s = admSecStatuteCache.find(x => x.id === statuteId);
  return (s && s.unit_label) || "Section";
}
function admSecUnitAbbr(label) { return label === "Article" ? "Art." : "§"; }
function admSecApplyLabels() {
  const label = admSecCurrentUnitLabel();
  const abbr = admSecUnitAbbr(label);
  const searchEl = $("#adm-sec-search"); if (searchEl) searchEl.placeholder = `Search by ${label.toLowerCase()} no., heading or offence…`;
  const newBtn = document.querySelector("[data-act='adm-sec-show-form']"); if (newBtn) newBtn.textContent = `+ New ${label.toLowerCase()}`;
  const numField = $("#adm-sec-f-num"); if (numField) numField.placeholder = `${label} number *`;
  const th = document.querySelector("#adm-sec-list table.dtable th"); if (th) th.textContent = abbr;
}
async function populateAdminSectionStatuteSelect() {
  const sel = $("#adm-sec-statute"); if (!sel) return;
  // Ordered by legal hierarchy (statutes.display_order), not alphabetically — same order used
  // in the Library's statute filter (libPopulateStatuteFilter).
  const { data } = await supabase.from("statutes").select("id,short_name,name,display_order,unit_label").order("display_order");
  admSecStatuteCache = data || [];
  sel.innerHTML = `<option value="">Select statute…</option>` + (data || []).map(s => `<option value="${s.id}">${esc(s.short_name || s.name)}</option>`).join("");
}
async function loadAdminSections() {
  const box = $("#adm-sec-list"); const statuteId = val("adm-sec-statute") || $("#adm-sec-statute")?.value;
  if (!box) return;
  const unitLabel = admSecCurrentUnitLabel();
  if (!statuteId) { box.innerHTML = `<div class="state-msg">Pick a statute to load its ${unitLabel.toLowerCase()}s.</div>`; return; }
  let q = supabase.from("statute_sections").select("id,section_number,heading,offence_description,punishment,bailable,cognizable,compoundable,verification_status,source_citation,content_node_id").eq("statute_id", statuteId);
  const search = val("adm-sec-search");
  if (search) q = q.or(`section_number.ilike.%${search}%,heading.ilike.%${search}%,offence_description.ilike.%${search}%`);
  const { data, error } = await q.order("section_number");
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No ${unitLabel.toLowerCase()}s found for this statute${search ? " matching your search" : ""}. Use “New ${unitLabel.toLowerCase()}” to import one with a source citation.</div>`; admSecApplyLabels(); return; }
  const urByNode = await fetchUrVariantsByNode(data.map(s => s.content_node_id));
  box.innerHTML = `<table class="dtable"><thead><tr><th>${admSecUnitAbbr(unitLabel)}</th><th>Heading</th><th>Bailable</th><th>Cognizable</th><th>Urdu</th><th>Status</th><th></th></tr></thead><tbody>` +
    data.map(s => `<tr>
      <td>${esc(s.section_number)}</td>
      <td><div class="row-title">${esc(s.heading || "—")}</div><div class="row-sub">${esc(s.offence_description || "")}</div></td>
      <td>${esc(s.bailable || "—")}</td>
      <td>${esc(s.cognizable || "—")}</td>
      <td>${urResolvedCell("statute_sections", s.id, s.content_node_id, s.heading)}</td>
      <td>${vbadge(s.verification_status)}</td>
      <td style="white-space:nowrap">
        <button class="btn-icon" data-act="adm-sec-edit" data-id="${s.id}" title="Edit"><span class="ic ic-sm ic-edit"></span></button>
        ${s.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-sec-verify" data-id="${s.id}" data-v="verified">Mark verified</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-sec-verify" data-id="${s.id}" data-v="not_yet_verified">Unverify</button>`}
        <button class="btn-icon" data-act="adm-sec-del" data-id="${s.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
  admSecRowCache = data;
  admSecApplyLabels();
}
let admSecRowCache = [];
let admSecEditId = null;
function admSecShowForm() {
  admSecEditId = null;
  $("#adm-sec-form-title").textContent = "New " + admSecCurrentUnitLabel();
  ["adm-sec-f-num","adm-sec-f-heading","adm-sec-f-desc","adm-sec-f-punishment","adm-sec-f-bailable","adm-sec-f-cognizable","adm-sec-f-compoundable","adm-sec-f-citation"].forEach(id => { const e = $("#" + id); if (e) e.value = ""; });
  $("#adm-sec-form").style.display = "";
  admSecApplyLabels();
}
function admSecEditRow(id) {
  const s = admSecRowCache.find(r => r.id === id); if (!s) return;
  admSecEditId = id;
  $("#adm-sec-form-title").textContent = "Edit " + admSecUnitAbbr(admSecCurrentUnitLabel()) + " " + (s.section_number || "");
  $("#adm-sec-f-num").value = s.section_number || "";
  $("#adm-sec-f-heading").value = s.heading || "";
  $("#adm-sec-f-desc").value = s.offence_description || "";
  $("#adm-sec-f-punishment").value = s.punishment || "";
  $("#adm-sec-f-bailable").value = s.bailable || "";
  $("#adm-sec-f-cognizable").value = s.cognizable || "";
  $("#adm-sec-f-compoundable").value = s.compoundable || "";
  $("#adm-sec-f-citation").value = s.source_citation || "";
  $("#adm-sec-form").style.display = "";
  $("#adm-sec-form").scrollIntoView({ behavior: "smooth", block: "center" });
  admSecApplyLabels();
}
function admSecCancelForm() { admSecEditId = null; $("#adm-sec-form").style.display = "none"; }
async function admSecFormSave() {
  const statute_id = val("adm-sec-statute") || $("#adm-sec-statute")?.value;
  if (!statute_id) return toast("Pick a statute first", true);
  const unitLabel = admSecCurrentUnitLabel();
  const section_number = val("adm-sec-f-num");
  const heading = val("adm-sec-f-heading") || null;
  if (!section_number) return toast(`${unitLabel} number is required.`, true);
  const payload = {
    section_number, heading,
    offence_description: val("adm-sec-f-desc") || null,
    punishment: val("adm-sec-f-punishment") || null,
    bailable: val("adm-sec-f-bailable") || null,
    cognizable: val("adm-sec-f-cognizable") || null,
    compoundable: val("adm-sec-f-compoundable") || null,
    source_citation: val("adm-sec-f-citation") || null,
  };
  let r;
  if (admSecEditId) {
    r = await supabase.from("statute_sections").update(payload).eq("id", admSecEditId);
  } else {
    if (!payload.source_citation) return toast(`Source citation is required for a brand-new ${unitLabel.toLowerCase()}.`, true);
    r = await supabase.from("statute_sections").insert({ statute_id, ...payload, verification_status: "not_yet_verified" });
  }
  if (r.error) return toast(jcErrMsg(r.error), true);
  toast(admSecEditId ? `${unitLabel} updated.` : `${unitLabel} added — unverified until reviewed.`);
  admSecCancelForm();
  loadAdminSections();
}

// --- Bail categories (each must have its own statutory basis, fact-questions, grounds) ---
async function loadAdminBailCategories() {
  const box = $("#adm-bail-list"); if (!box) return;
  const { data, error } = await supabase.from("bail_categories").select("id,name,statutory_basis,required_fields,grounds_template,verification_status,content_node_id").order("sort_order");
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  const urByNode = await fetchUrVariantsByNode(data.map(b => b.content_node_id));
  box.innerHTML = `<table class="dtable"><thead><tr><th>Bail category</th><th>Statutory basis</th><th>Fact-questions</th><th>Urdu</th><th>Status</th><th></th></tr></thead><tbody>` +
    data.map(b => `<tr>
      <td><div class="row-title">${esc(b.name)}</div></td>
      <td class="row-sub">${esc(b.statutory_basis || "—")}</td>
      <td class="row-sub">${(b.required_fields && b.required_fields.length) ? b.required_fields.length + " field(s)" : "None set"}</td>
      <td>${urResolvedCell("bail_categories", b.id, b.content_node_id, b.name)}</td>
      <td>${vbadge(b.verification_status)}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-ghost btn-sm" data-act="adm-bail-basis" data-id="${b.id}">Set basis</button>
        <button class="btn btn-ghost btn-sm" data-act="adm-bail-fields" data-id="${b.id}">Set fields</button>
        ${b.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-bail-verify" data-id="${b.id}" data-v="verified">Verify</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-bail-verify" data-id="${b.id}" data-v="not_yet_verified">Unverify</button>`}
      </td></tr>`).join("") + `</tbody></table>`;
}
async function admBailSetBasis(id) {
  const statutory_basis = prompt("Statutory basis for this bail category (e.g. 'Section 497, CrPC 1898'):");
  if (statutory_basis === null) return;
  const r = await supabase.from("bail_categories").update({ statutory_basis }).eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Saved — remains unverified until reviewed."); loadAdminBailCategories(); }
}
async function admBailSetFields(id) {
  const raw = prompt("Fact-questions for this bail category, one per line or comma-separated\n(e.g. Date of FIR, Allegation summary, Prior bail applications, Custody status):");
  if (raw === null) return;
  const required_fields = raw.split(/\n|,/).map(s => s.trim()).filter(Boolean);
  const r = await supabase.from("bail_categories").update({ required_fields }).eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Fact-questions saved for this category only."); loadAdminBailCategories(); }
}

// --- Grounds library ---
async function populateAdminGroundsBailSelect() {
  const sel = $("#adm-grd-bail"); if (!sel) return;
  const { data } = await supabase.from("bail_categories").select("id,name").order("sort_order");
  sel.innerHTML = `<option value="">Select bail category…</option>` + (data || []).map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
}
async function loadAdminGrounds() {
  const box = $("#adm-grd-list"); const bailId = $("#adm-grd-bail")?.value;
  if (!box) return;
  if (!bailId) { box.innerHTML = `<div class="state-msg">Pick a bail category to load its grounds.</div>`; return; }
  const { data, error } = await supabase.from("grounds_library").select("id,ground_text,source_citation,source_url,verification_status,content_node_id").eq("bail_category_id", bailId).order("sort_order");
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No grounds yet for this category. Use “New ground” to add one with a source citation.</div>`; return; }
  const urByNode = await fetchUrVariantsByNode(data.map(g => g.content_node_id));
  box.innerHTML = `<table class="dtable"><thead><tr><th>Ground</th><th>Source</th><th>Urdu</th><th>Status</th><th></th></tr></thead><tbody>` +
    data.map(g => `<tr>
      <td class="row-title">${esc(g.ground_text)}</td>
      <td class="row-sub">${esc(g.source_citation || "—")}${g.source_url ? ` · <a href="${esc(g.source_url)}" target="_blank" rel="noopener">link</a>` : ""}</td>
      <td>${urResolvedCell("grounds_library", g.id, g.content_node_id, g.ground_text)}</td>
      <td>${vbadge(g.verification_status)}</td>
      <td style="white-space:nowrap">
        ${g.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-grd-verify" data-id="${g.id}" data-v="verified">Verify</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-grd-verify" data-id="${g.id}" data-v="not_yet_verified">Unverify</button>`}
        <button class="btn-icon" data-act="adm-grd-del" data-id="${g.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
async function admGrdSave() {
  const bail_category_id = $("#adm-grd-bail")?.value;
  if (!bail_category_id) return toast("Pick a bail category first", true);
  const ground_text = prompt("Ground text:"); if (!ground_text) return;
  const source_citation = prompt("Source citation (required — statute, rule or reported case):");
  if (!source_citation) return toast("Source citation is required — grounds cannot be added without one.", true);
  const source_url = prompt("Source URL (optional):") || null;
  const r = await supabase.from("grounds_library").insert({ bail_category_id, ground_text, source_citation, source_url, verification_status: "not_yet_verified" });
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Ground added — unverified until reviewed."); loadAdminGrounds(); }
}

// --- Case-law references ---
async function populateAdminCaseBailSelect() {
  const sel = $("#adm-case-bail"); if (!sel) return;
  const { data } = await supabase.from("bail_categories").select("id,name").order("sort_order");
  sel.innerHTML = `<option value="">Filter by bail category (optional)…</option>` + (data || []).map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
}
async function loadAdminCaseLaw() {
  const box = $("#adm-case-list"); if (!box) return;
  const bailId = $("#adm-case-bail")?.value;
  let q = supabase.from("case_law_references").select("id,citation_text,case_title,court,year,source_url,category,verification_status,content_node_id").order("year", { ascending: false });
  if (bailId) q = q.eq("bail_category_id", bailId);
  const { data, error } = await q;
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No citations yet${bailId ? " for this bail category" : ""}.</div>`; return; }
  const urByNode = await fetchUrVariantsByNode(data.map(c => c.content_node_id));
  box.innerHTML = `<table class="dtable"><thead><tr><th>Citation</th><th>Case title</th><th>Court / Year</th><th>Urdu</th><th>Status</th><th></th></tr></thead><tbody>` +
    data.map(c => `<tr>
      <td class="row-title">${esc(c.citation_text)}${c.source_url ? ` · <a href="${esc(c.source_url)}" target="_blank" rel="noopener">link</a>` : ""}</td>
      <td class="row-sub">${esc(c.case_title || "—")}</td>
      <td class="row-sub">${esc(c.court || "—")} ${c.year || ""}</td>
      <td>${urResolvedCell("case_law_references", c.id, c.content_node_id, c.citation_text)}</td>
      <td>${vbadge(c.verification_status)}</td>
      <td style="white-space:nowrap">
        ${c.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-case-verify" data-id="${c.id}" data-v="verified">Verify</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-case-verify" data-id="${c.id}" data-v="not_yet_verified">Unverify</button>`}
        <button class="btn btn-ghost btn-sm" data-act="adm-case-cat" data-id="${c.id}" title="Assign to a citation table">${esc(c.category || "Table…")}</button>
        <button class="btn-icon" data-act="adm-case-del" data-id="${c.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
async function admCaseSave() {
  const citation_text = prompt("Full citation (e.g. PLD 2015 SC 1):"); if (!citation_text) return;
  const case_title = prompt("Case title (optional):") || null;
  const court = prompt("Court (optional, e.g. Supreme Court of Pakistan):") || null;
  const yearStr = prompt("Year (optional):"); const year = yearStr ? Number(yearStr) : null;
  const source_url = prompt("Source URL (optional — official reporter link):") || null;
  const category = prompt("Citation table (leave blank for 'Other / uncategorized'): Family / Criminal — Bail / Criminal — Trial / Civil / Constitutional") || null;
  const bail_category_id = $("#adm-case-bail")?.value || null;
  const r = await supabase.from("case_law_references").insert({ citation_text, case_title, court, year, source_url, category, bail_category_id, verification_status: "not_yet_verified" });
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Citation added — unverified until reviewed."); loadAdminCaseLaw(); }
}
async function admCaseSetCategory(id) {
  const category = prompt("Citation table for this entry: Family / Criminal — Bail / Criminal — Trial / Civil / Constitutional (blank = uncategorized)");
  if (category === null) return;
  const r = await supabase.from("case_law_references").update({ category: category || null }).eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Table assignment updated."); loadAdminCaseLaw(); }
}

// --- Case-law judgments (modern table also read by the public Legal Research page) ---
async function loadAdminJudgments() {
  const box = $("#adm-judg-list"); if (!box) return;
  const { data, error } = await supabase.from("case_law_judgments").select("id,citation_text,case_title,court_label,decision_date,verification_status,is_published").order("decision_date", { ascending: false }).limit(200);
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No published-judgment records yet.</div>`; return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>Citation</th><th>Case title</th><th>Court / Date</th><th>Status</th><th>Published</th><th></th></tr></thead><tbody>` +
    data.map(j => `<tr>
      <td class="row-title">${esc(j.citation_text || "—")}</td>
      <td class="row-sub">${esc(j.case_title || "—")}</td>
      <td class="row-sub">${esc(j.court_label || "—")} ${j.decision_date || ""}</td>
      <td>${vbadge(j.verification_status)}</td>
      <td>${j.is_published ? "✓ Published" : "— Draft"}</td>
      <td style="white-space:nowrap">
        ${j.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-judg-verify" data-id="${j.id}" data-v="verified">Verify</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-judg-verify" data-id="${j.id}" data-v="not_yet_verified">Unverify</button>`}
        <button class="btn btn-ghost btn-sm" data-act="adm-judg-pub" data-id="${j.id}" data-v="${j.is_published ? "0" : "1"}">${j.is_published ? "Unpublish" : "Publish"}</button>
        <button class="btn-icon" data-act="adm-judg-del" data-id="${j.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
async function admJudgSave() {
  const citation_text = prompt("Full citation (e.g. PLD 2024 SC 55):"); if (!citation_text) return;
  const case_title = prompt("Case title (optional):") || null;
  const court_label = prompt("Court label (e.g. Supreme Court of Pakistan):") || null;
  const decision_date = prompt("Decision date (YYYY-MM-DD, optional):") || null;
  const summary = prompt("Short summary (optional):") || null;
  const holding = prompt("Holding (optional):") || null;
  const source_url = prompt("Source URL (optional — official reporter link):") || null;
  const r = await supabase.from("case_law_judgments").insert({ citation_text, case_title, court_label, decision_date, summary, holding, source_url, verification_status: "not_yet_verified", is_published: false });
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Judgment added as a draft — verify and publish when ready."); loadAdminJudgments(); }
}
async function admJudgSetVerification(id, status) {
  const r = await supabase.from("case_law_judgments").update({ verification_status: status }).eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else { toast(status === "verified" ? "Marked verified." : "Marked unverified."); loadAdminJudgments(); }
}
async function admJudgSetPublished(id, published) {
  const r = await supabase.from("case_law_judgments").update({ is_published: published }).eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else { toast(published ? "Published to the public Legal Research page." : "Unpublished — no longer shown on the frontend."); loadAdminJudgments(); }
}

// --- Court checklists ---
async function populateAdminChecklistSelects() {
  const dtSel = $("#adm-chk-doctype"), ctSel = $("#adm-chk-court");
  const lookupDt = $("#adm-import-lookup-dt"), lookupCt = $("#adm-import-lookup-court");
  if (!dtSel && !ctSel && !lookupDt && !lookupCt) return;
  const [{ data: dts }, { data: cts }] = await Promise.all([
    supabase.from("document_types").select("id,name").order("name"),
    supabase.from("courts").select("id,name,level").order("level")
  ]);
  if (dtSel) dtSel.innerHTML = `<option value="">Select document type…</option>` + (dts || []).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join("");
  if (ctSel) ctSel.innerHTML = `<option value="">Select court…</option>` + (cts || []).map(c => `<option value="${c.id}">${esc(c.name)} (${esc(c.level)})</option>`).join("");
  if (lookupDt) lookupDt.innerHTML = `<option value="">Select document type…</option>` + (dts || []).map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join("");
  if (lookupCt) lookupCt.innerHTML = `<option value="">Select court…</option>` + (cts || []).map(c => `<option value="${c.id}">${esc(c.name)} (${esc(c.level)})</option>`).join("");
  wireAdmImportLookup();
}
function wireAdmImportLookup() {
  const dt = $("#adm-import-lookup-dt"), ct = $("#adm-import-lookup-court"), out = $("#adm-import-lookup-out");
  if (!dt || !ct || !out || dt.dataset.wired) return;
  dt.dataset.wired = "1";
  const update = () => {
    if (dt.value && ct.value) out.textContent = `"document_type_id": "${dt.value}", "court_id": "${ct.value}"`;
    else out.textContent = "Pick both above…";
  };
  dt.addEventListener("change", update); ct.addEventListener("change", update);
}
const EXAMPLE_IMPORT_JSON = {
  practice_areas: [{ temp_id: "pa1", name: "Cyber Crime Law" }],
  statutes: [{ temp_id: "st1", name: "Prevention of Electronic Crimes Act, 2016", short_name: "PECA 2016", jurisdiction: "Federal", year: 2016 }],
  statute_sections: [{ statute_ref: "st1", section_number: "20", heading: "Offences against dignity of a person", bailable: "Bailable" }],
  bail_categories: [{ temp_id: "bc1", name: "Cyber offences bail", statutory_basis: "PECA 2016" }],
  grounds_library: [{ bail_category_ref: "bc1", ground_text: "No prior criminal record of the accused." }],
  case_law_references: [{ citation_text: "PLD 2020 SC 100", case_title: "State v. Example", court: "Supreme Court", year: 2020, bail_category_ref: "bc1" }],
  court_checklists: []
};
async function loadAdminChecklist() {
  const box = $("#adm-chk-list"); const docTypeId = $("#adm-chk-doctype")?.value, courtId = $("#adm-chk-court")?.value;
  if (!box) return;
  if (!docTypeId || !courtId) { box.innerHTML = `<div class="state-msg">Pick a document type and court to load its checklist.</div>`; return; }
  const { data, error } = await supabase.from("court_checklists").select("id,item_text,rule_reference,is_mandatory,verification_status").eq("document_type_id", docTypeId).eq("court_id", courtId).order("sort_order");
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No checklist items yet for this document type + court combination.</div>`; return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>Item</th><th>Rule reference</th><th>Mandatory</th><th>Status</th><th></th></tr></thead><tbody>` +
    data.map(c => `<tr>
      <td class="row-title">${esc(c.item_text)}</td>
      <td class="row-sub">${esc(c.rule_reference || "—")}</td>
      <td>${c.is_mandatory ? "Yes" : "No"}</td>
      <td>${vbadge(c.verification_status)}</td>
      <td style="white-space:nowrap">
        ${c.verification_status !== "verified"
          ? `<button class="btn btn-ghost btn-sm" data-act="adm-chk-verify" data-id="${c.id}" data-v="verified">Verify</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="adm-chk-verify" data-id="${c.id}" data-v="not_yet_verified">Unverify</button>`}
        <button class="btn-icon" data-act="adm-chk-del" data-id="${c.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
async function admChkSave() {
  const document_type_id = $("#adm-chk-doctype")?.value, court_id = $("#adm-chk-court")?.value;
  if (!document_type_id || !court_id) return toast("Pick a document type and court first", true);
  const item_text = prompt("Checklist item text:"); if (!item_text) return;
  const rule_reference = prompt("Rule reference (e.g. Order XXI, Rule 5, Supreme Court Rules 2025):") || null;
  const is_mandatory = confirm("Is this item mandatory? OK = Yes, Cancel = No");
  const r = await supabase.from("court_checklists").insert({ document_type_id, court_id, item_text, rule_reference, is_mandatory, verification_status: "not_yet_verified" });
  if (r.error) toast(jcErrMsg(r.error), true); else { toast("Checklist item added — unverified until reviewed."); loadAdminChecklist(); }
}

// --- Bulk import (JSON) ---
async function populateAdminImportFileStatuteSelect() {
  const sel = $("#adm-import-file-statute"); if (!sel) return;
  // Ordered by legal hierarchy (statutes.display_order), not alphabetically — same order used
  // everywhere else a statute picker appears.
  const { data } = await supabase.from("statutes").select("id,short_name,name,display_order").order("display_order");
  sel.innerHTML = `<option value="">Select statute…</option>` + (data || []).map(s => `<option value="${s.id}">${esc(s.short_name || s.name)}</option>`).join("");
}

// Converts a known source-JSON shape (PPC_1860.json / Pakistan_Constitution_1973.json —
// or anything with a "sections" or "articles" array) into statute_sections rows.
// Unknown shapes are rejected with a clear message rather than guessed at.
function admNormalizeActFile(raw) {
  // "text"/"offence_description" lands in offence_description (shown as a curated summary in
  // the Library). For a plain Act like CPC/Limitation/QSO that has no offence/punishment split,
  // the verbatim section body should go to full_text instead — that's what the Library reader
  // falls back to for any section that isn't "curated" (see libLoadData/libFormatSectionText).
  // A row may set BOTH if the source has a verbatim body (full_text) and a short gloss
  // (offence_description) — the Library shows whichever one ends up populated.
  if (Array.isArray(raw?.sections)) {
    return raw.sections.map(s => ({
      section_number: String(s.section_number ?? "").trim(),
      heading: s.section_title || s.heading || null,
      offence_description: s.offence_description || null,
      full_text: s.full_text || s.text || s.verbatim_text || null,
      punishment: s.punishment_summary || s.punishment || null,
      bailable: s.bailable || null,
      cognizable: s.cognizable || null,
      compoundable: s.compoundable || null,
      chapter_or_part: s.chapter_or_part || s.chapter || s.part || null,
      source_citation: s.source_citation || null,
    })).filter(r => r.section_number);
  }
  if (Array.isArray(raw?.articles)) {
    return raw.articles.map(a => ({
      section_number: String(a.article_number ?? a.section_number ?? "").trim(),
      heading: a.heading || null,
      offence_description: a.offence_description || null,
      full_text: a.full_text || a.verbatim_text || a.text || null,
      punishment: null,
      chapter_or_part: a.chapter_or_part || a.chapter || a.part || null,
      source_citation: a.source_citation || null,
    })).filter(r => r.section_number);
  }
  return null;
}

async function admImportFileRun() {
  const fileInput = $("#adm-import-file-input");
  const statuteId = val("adm-import-file-statute") || $("#adm-import-file-statute")?.value;
  const progressWrap = $("#adm-import-file-progress"), bar = $("#adm-import-file-bar"), log = $("#adm-import-file-log");
  if (!statuteId) return toast("Pick the statute this file belongs to first.", true);
  const file = fileInput?.files?.[0];
  if (!file) return toast("Choose a .json file first.", true);
  if (!session?.access_token) return toast("Sign in again — your session token is needed to import.", true);

  let raw;
  try { raw = JSON.parse(await file.text()); }
  catch (e) { return toast("Could not parse that file as JSON: " + e.message, true); }

  const rows = admNormalizeActFile(raw);
  if (!rows) return toast("Unrecognised file shape — expected a \"sections\" or \"articles\" array.", true);
  if (!rows.length) return toast("No usable rows found in that file.", true);

  progressWrap.style.display = ""; bar.style.width = "0%"; log.textContent = `Found ${rows.length} rows. Importing in batches of 40 (atomic per batch — a bad row only fails its own batch)…\n`;

  const BATCH = 40;
  let okCount = 0, failCount = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH).map(r => ({ statute_id: statuteId, ...r }));
    try {
      const r = await fetch("/api/import-legal-content", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: { statute_sections: batch }, userToken: session.access_token })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        failCount += batch.length;
        log.textContent += `Rows ${i + 1}-${i + batch.length}: FAILED — ${esc(data.error || r.status)}\n`;
        if (data.validationErrors) data.validationErrors.forEach(er => { log.textContent += `   · ${esc(er.section)}[${er.index}]${er.field ? "." + esc(er.field) : ""} — ${esc(er.problem)}\n`; });
      } else {
        okCount += data.inserted?.statute_sections || batch.length;
        log.textContent += `Rows ${i + 1}-${i + batch.length}: imported.\n`;
      }
    } catch (e) {
      failCount += batch.length;
      log.textContent += `Rows ${i + 1}-${i + batch.length}: network error — ${esc(e.message)}\n`;
    }
    bar.style.width = Math.round(Math.min(i + BATCH, rows.length) / rows.length * 100) + "%";
    log.scrollTop = log.scrollHeight;
  }
  log.textContent += `\nDone. Imported: ${okCount}, Failed: ${failCount}. Everything imported is not_yet_verified — go to the Sections tab to review.\n`;
  toast(`Import finished — ${okCount} added, ${failCount} failed.`, failCount > 0);
  loadAdminSections();
}

async function admImportRun(doImport) {
  const ta = $("#adm-import-json"), msg = $("#adm-import-msg"), resultBox = $("#adm-import-result");
  resultBox.innerHTML = "";
  let payload;
  try { payload = JSON.parse(ta.value); }
  catch (e) { msg.style.color = "var(--danger)"; msg.textContent = "یہ درست JSON نہیں ہے — Invalid JSON: " + e.message; return; }

  msg.style.color = "var(--muted)"; msg.textContent = doImport ? "Validating and importing…" : "Validating…";
  try {
    const r = await fetch("/api/import-legal-content", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(doImport
        ? { payload, userToken: session?.access_token || null }
        : { payload, validateOnly: true })
    });
    const data = await r.json().catch(() => ({}));

    if (!doImport) {
      if (data.valid) { msg.style.color = "var(--ok)"; msg.textContent = "✓ Valid — ready to import."; resultBox.innerHTML = ""; }
      else {
        msg.style.color = "var(--danger)"; msg.textContent = (data.errors || []).length + " مسئلہ(ے) ملے — Validation errors found:";
        resultBox.innerHTML = `<ul style="margin:8px 0 0 18px;padding:0;font-size:12.5px">${(data.errors || []).map(er =>
          `<li><code>${esc(er.section)}[${er.index}]${er.field ? "." + esc(er.field) : ""}</code> — ${esc(er.problem)}</li>`).join("")}</ul>`;
      }
      return;
    }

    if (!r.ok) {
      msg.style.color = "var(--danger)"; msg.textContent = data.error || ("Import failed (" + r.status + ").");
      if (data.validationErrors) resultBox.innerHTML = `<ul style="margin:8px 0 0 18px;padding:0;font-size:12.5px">${data.validationErrors.map(er =>
        `<li><code>${esc(er.section)}[${er.index}]${er.field ? "." + esc(er.field) : ""}</code> — ${esc(er.problem)}</li>`).join("")}</ul>`;
      if (data.insertedSoFar) resultBox.innerHTML += `<p style="font-size:12px;color:var(--warn);margin-top:8px">Partially written before the failure (see "${esc(data.failedAt || "")}") — review Legal Content Management for what landed: ${esc(JSON.stringify(data.insertedSoFar))}</p>`;
      return;
    }

    msg.style.color = "var(--ok)"; msg.textContent = "✓ Imported — ابھی یہ سب not_yet_verified ہیں، ٹیبز میں جا کر تصدیق کریں۔";
    resultBox.innerHTML = `<pre style="font-size:12px;background:var(--surface-2);padding:8px;border-radius:var(--radius);margin-top:8px">${esc(JSON.stringify(data.inserted, null, 2))}</pre>`;
    loadAdminPracticeAreas(); loadAdminStatutes();
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "سرور تک رسائی ممکن نہیں — Could not reach the server. (" + (err && err.message || err) + ")"; console.error(err);
  }
}
// ======== AI Studio — shared workspace shell: Voice assistant (top) + transcript review + export bar ========
const VS = {};
function jcShellHTML(k) {
  return `<div class="vs-shell" data-vs-shell="${k}">
    <div class="vs-head">
      <div>
        <h4>آواز سے قانونی ڈرافٹ تیار کریں</h4>
        <p class="vs-sub">Convert spoken instructions into a structured legal draft through a controlled, step-by-step verification workflow.</p>
      </div>
      <span class="vs-mode-badge">Draft Mode — nothing is saved without your approval</span>
    </div>

    <div class="vs-steps" data-vs-steps>
      <button type="button" class="vs-step-tab active" data-vs="goto-1"><span class="vs-step-n">01</span> Voice Input</button>
      <div class="vs-step-connector"></div>
      <button type="button" class="vs-step-tab" data-vs="goto-2"><span class="vs-step-n">02</span> Verification</button>
      <div class="vs-step-connector"></div>
      <button type="button" class="vs-step-tab" data-vs="goto-3"><span class="vs-step-n">03</span> AI Draft</button>
    </div>

    <div class="vs-panel-step active" data-vs-step="1">
      <div class="vs-card">
        <div class="vs-row" style="justify-content:space-between">
          <div class="vs-row">
            <select class="vs-select" data-vs-lang><option value="ur-PK">اردو</option><option value="en-US">English</option></select>
            <button class="vs-btn" type="button" data-vs="start"><span class="vs-mic" style="height:26px;width:26px;border-radius:7px;display:inline-grid;margin:0">●</span> Record</button>
            <button class="vs-btn" type="button" data-vs="pause">Pause</button>
            <button class="vs-btn" type="button" data-vs="stop">Stop</button>
            <button class="vs-btn vs-btn-danger" type="button" data-vs="clear">Clear</button>
          </div>
          <span data-vs-status class="field-msg"></span>
        </div>
        <div class="vs-record-zone">
          <div class="vs-mic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 19v3"/></svg></div>
          <div class="vs-rec-title">Tap Record and speak clearly — اردو یا انگریزی</div>
          <div class="vs-rec-sub">Urdu and English transcription supported. Mixed speech is less reliable — pick the main language above.</div>
        </div>
        <div class="vs-divider" style="margin-top:4px">
          <div class="vs-field-label" style="margin-bottom:6px">Or upload a document — FIR, plaint (دعویٰ), reply, judgment, notice… AI reads it into the text below. A scanned picture / photo of a page is read with OCR (اردو اور انگریزی دونوں پہچانے جاتے ہیں).</div>
          <div class="vs-row" style="align-items:center">
            <input type="file" data-vs-file accept=".txt,.md,.pdf,.docx,.jpg,.jpeg,.png,.webp,.bmp,image/*" style="display:none">
            <button class="vs-btn vs-btn-upload" type="button" data-vs="upload-doc">Upload document (.pdf / .docx / .txt / picture)</button>
            <span data-vs-upload-msg class="field-msg"></span>
          </div>
        </div>
        <div class="vs-field-label">Transcript — قابلِ ترمیم متن (RTL) <small>editable</small></div>
        <textarea class="vs-transcript" dir="auto" rows="4" data-vs-ta placeholder="آپ کی آواز سے تیار ہونے والا متن یہاں نظر آئے گا — درست کر سکتے ہیں"></textarea>
        <details style="margin-top:10px"><summary style="font-size:11.5px;color:var(--vs-muted);cursor:pointer">Original transcript (kept unedited)</summary><div data-vs-orig dir="auto" style="font-size:12.5px;white-space:pre-wrap;margin-top:6px;color:var(--vs-muted)"></div></details>
        <div class="vs-foot">
          <span style="font-size:11.5px;color:var(--vs-muted)">Browser speech recognition uses your browser vendor's service (Chrome / Edge).</span>
          <button class="vs-btn vs-btn-primary" type="button" data-vs="goto-2">Continue to verification →</button>
        </div>
      </div>
    </div>

    <div class="vs-panel-step" data-vs-step="2">
      <div class="vs-card">
        <div class="vs-row" style="justify-content:space-between">
          <div>
            <div class="vs-rec-title">Information verification</div>
            <div class="vs-rec-sub">Review each fact the AI picked out of your transcript (names, dates, places, provisions) before it goes into any field.</div>
          </div>
          <div class="vs-row" style="gap:6px">
            <button class="btn-icon" type="button" data-vs="dictate-step2" title="Dictate more into the transcript" style="width:30px;height:30px;border:1px solid var(--vs-line);background:var(--vs-elev)">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 19v3"/></svg>
            </button>
            <button class="vs-btn vs-btn-primary" type="button" data-vs="ai-distribute">Suggest field split (AI)</button>
          </div>
        </div>
        <div data-vs-ai-msg class="field-msg" style="margin-top:8px"></div>
        <div data-vs-ai-review style="margin-top:10px;display:none"></div>
        <div class="vs-divider">
          <div class="vs-field-label">Or insert the whole transcript manually</div>
          <div class="vs-row">
            <select class="vs-select" data-vs-target style="max-width:320px"><option value="">Insert into section…</option></select>
            <button class="vs-btn" type="button" data-vs="insert">Approve and insert</button>
            <span data-vs-msg class="field-msg"></span>
          </div>
        </div>
        <div class="vs-divider">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
            <div>
              <div class="vs-field-label" style="margin:0">Research relevant law (verified database only)</div>
              <div style="font-size:11.5px;color:var(--vs-muted);margin-top:3px;max-width:480px">The AI searches ONLY our own verified sections, grounds, and case law for entries that match this transcript — never the open internet, never invented. Approve or reject each one before it can be cited in the draft.</div>
            </div>
            <button class="vs-btn vs-btn-primary" type="button" data-vs="research-law" style="white-space:nowrap">Research relevant law (AI)</button>
          </div>
          <div data-vs-research-msg class="field-msg" style="margin-top:8px"></div>
          <div data-vs-research-review style="margin-top:10px;display:none"></div>
        </div>
        <div class="vs-foot">
          <button class="vs-btn" type="button" data-vs="goto-1">← Back to recording</button>
          <button class="vs-btn vs-btn-primary" type="button" data-vs="goto-3">Continue to AI draft →</button>
        </div>
      </div>
    </div>

    <div class="vs-panel-step" data-vs-step="3">
      <div class="vs-ai-highlight">
        <div class="vs-row" style="justify-content:space-between">
          <div>
            <b>✨ AI سے مکمل ڈرافٹ تیار کریں</b>
            <div style="font-size:11.5px;color:var(--vs-muted);margin-top:4px;max-width:480px">Practice-area detection, fact distribution, a full draft, and a self-review — using only verified legal references. Unsupported citations are flagged, never invented. Nothing is saved until you approve it.</div>
          </div>
          <button class="vs-btn vs-btn-primary" type="button" data-vs="ai-full-draft" style="white-space:nowrap">Generate full AI draft</button>
        </div>
        <div style="margin-top:8px">
          <span style="font-size:11px;color:var(--vs-muted);display:block;margin-bottom:4px">Draft language — the whole draft (headings included) comes back only in this language, never mixed:</span>
          <div class="ds-lang-toggle" data-vs-lang-toggle>
            <button class="active" data-ds-lang="en" type="button">English</button>
            <button data-ds-lang="ur" type="button">اردو (Nastaliq)</button>
            <button data-ds-lang="ur-rm" type="button">Roman Urdu</button>
            <button data-ds-lang="hi" type="button">हिन्दी</button>
          </div>
        </div>
        <div data-vs-ai-draft-msg class="field-msg" style="margin-top:8px"></div>
        <div data-vs-ai-draft-panel style="display:none;margin-top:10px"></div>
      </div>
      <div class="vs-foot">
        <button class="vs-btn" type="button" data-vs="goto-2">← Back to verification</button>
        <span style="font-size:11.5px;color:var(--vs-muted)">Review the draft fully before export — this is not filed automatically.</span>
      </div>
    </div>

    <p class="vs-help">Browser speech recognition sends audio to the browser vendor's speech service (Chrome / Edge). "Suggest field split" sends only the transcript and your field labels (no names/CNIC inferred) to our server, which asks the AI to propose which fact goes in which field — nothing is inserted until you tick and approve it.</p>
  </div>`;
}
function jcVsGoStep(panel, n) {
  const shell = panel.querySelector("[data-vs-shell]"); if (!shell) return;
  shell.querySelectorAll("[data-vs-step]").forEach(p => p?.classList?.toggle("active", p.dataset.vsStep === String(n)));
  shell.querySelectorAll("[data-vs-steps] .vs-step-tab").forEach((t, i) => {
    const step = i + 1; t?.classList?.toggle("active", step === n); t?.classList?.toggle("done", step < n);
  });
}
function jcBarHTML(k) {
  // Only the "drafting" bar exports #ds-preview-body (the Drafting Studio preview), so only
  // it follows DS.lang — "applications"/"moot" keep English, as they're separate forms.
  const t = k === "drafting" ? dsT : (key) => DS_T.en[key];
  return `<div class="ds-section-block" id="jc-bar-${k}" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><h4 style="margin:0 8px 0 0">${t("export")}</h4>
    <label class="jc-dl-label">
         <input type="checkbox" class="jc-dl-input" data-jc-exp="word" data-k="${k}">
         <span class="jc-dl-circle">
           <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 14-4-4m4 4 4-4"></path></svg>
           <span class="jc-dl-square"></span>
         </span>
         <span class="jc-dl-text">${t("downloadWord")}</span>
         <span class="jc-dl-text done">${t("downloaded")}</span>
       </label>
    <button class="btn btn-ghost btn-sm" type="button" data-jc-exp="print" data-k="${k}">${t("printPdf")}</button>
    <button class="btn btn-ghost btn-sm" type="button" data-jc-exp="copy" data-k="${k}">${t("copyText")}</button></div>`;
}
function jcTargets(panel) {
  const list = [];
  panel.querySelectorAll("textarea:not([readonly]):not([data-vs-ta]), input.input:not([type]), input.input[type=text]").forEach(el => {
    if (el.closest("[data-vs-shell]") || el.id.indexOf("-input") > -1 && el.closest(".combo")) return;
    const g = el.closest(".field-group, .ds-section-block"); const lab = g && (g.querySelector(".field-label") || g.querySelector("h4"));
    const txt = ((lab && lab.textContent) || el.placeholder || el.id || "Field").replace(/\s+/g, " ").trim().slice(0, 60);
    list.push({ el, txt });
  });
  return list;
}
function jcVsFill(panel) {
  const sel = panel.querySelector("[data-vs-target]"); const cur = sel.value; VS[panel.id] = VS[panel.id] || {}; VS[panel.id].targets = jcTargets(panel);
  sel.innerHTML = `<option value="">Insert into section…</option>` + VS[panel.id].targets.map((t, i) => `<option value="${i}">${esc(t.txt)}</option>`).join(""); sel.value = cur;
}
function jcVsStart(panel) {
  const st = VS[panel.id] = VS[panel.id] || {}; const ta = panel.querySelector("[data-vs-ta]"), stat = panel.querySelector("[data-vs-status]");
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { stat.style.color = "var(--danger)"; stat.textContent = "This browser has no speech recognition. Use Chrome or Edge, or type the text."; return; }
  if (st.rec) { try { st.rec.stop(); } catch (_) {} }
  st.base = ta.value ? ta.value.replace(/\s*$/, " ") : ""; st.running = true;
  const r = new SR(); st.rec = r; r.lang = panel.querySelector("[data-vs-lang]").value; r.continuous = true; r.interimResults = true;
  r.onresult = (e) => { let it = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const tx = e.results[i][0].transcript; if (e.results[i].isFinal) { st.base += tx + " "; panel.querySelector("[data-vs-orig]").textContent += tx + " "; } else it += tx; } ta.value = st.base + it; };
  r.onerror = (e) => { stat.style.color = "var(--danger)"; stat.textContent = e.error === "not-allowed" ? "Microphone permission denied." : e.error === "language-not-supported" ? "This language isn't supported by the browser." : "Speech error: " + e.error; if (e.error !== "no-speech") st.running = false; };
  r.onend = () => { if (st.running) { try { r.start(); } catch (_) {} } else stat.textContent = stat.textContent.indexOf("error") > -1 || stat.style.color === "var(--danger)" ? stat.textContent : "Stopped."; };
  try { r.start(); panel.querySelector("[data-vs-shell]")?.classList?.add("rec"); stat.style.color = "var(--danger)"; stat.textContent = "● Recording…"; } catch (_) { stat.textContent = "Could not start the microphone."; }
}
function jcVsStop(panel, pause) {
  const st = VS[panel.id]; if (!st || !st.rec) return; st.running = false; try { st.rec.stop(); } catch (_) {}
  panel.querySelector("[data-vs-shell]")?.classList?.remove("rec");
  const stat = panel.querySelector("[data-vs-status]"); stat.style.color = "var(--muted)"; stat.textContent = pause ? "Paused — press Start to continue." : "Stopped.";
}
function jcVsInsert(panel) {
  const msg = panel.querySelector("[data-vs-msg]"), ta = panel.querySelector("[data-vs-ta]"), sel = panel.querySelector("[data-vs-target]");
  jcVsFill(panel); const st = VS[panel.id]; const tx = ta.value.trim();
  if (!tx) { msg.style.color = "var(--danger)"; msg.textContent = "Record or type something first."; return; }
  const t = st.targets[+sel.value]; if (sel.value === "" || !t) { msg.style.color = "var(--danger)"; msg.textContent = panel.id === "pn-applications" && !st.targets.length ? "Select an application type first." : "Choose the section to insert into."; return; }
  if (!t.el.isConnected) { msg.textContent = "That section is no longer on screen."; return; }
  t.el.value = (t.el.value.trim() ? t.el.value.replace(/\s*$/, "\n") : "") + tx; t.el.dispatchEvent(new Event("input", { bubbles: true }));
  msg.style.color = "var(--ok)"; msg.textContent = "Inserted — review it in that section."; toast("Transcript inserted after your approval.");
}
// ---- Document upload → text extraction → same transcript box the voice input fills ----
// Lets AI analyze an uploaded FIR / plaint (دعویٰ) / reply / notice / judgment and draft from
// it, exactly the way it already drafts from a spoken transcript — same review-before-insert
// and "Generate full AI draft" steps downstream, just a different way to get text in.
const JC_SCRIPT_CACHE = {};
function jcLoadScript(src) {
  if (JC_SCRIPT_CACHE[src]) return JC_SCRIPT_CACHE[src];
  JC_SCRIPT_CACHE[src] = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.onload = () => resolve(true); s.onerror = () => reject(new Error("Could not load " + src));
    document.head.appendChild(s);
  });
  return JC_SCRIPT_CACHE[src];
}
async function jcExtractFileText(file, onProgress) {
  const name = (file.name || "").toLowerCase();
  if (name.endsWith(".txt") || name.endsWith(".md") || name.endsWith(".csv") || file.type === "text/plain") {
    return (await file.text()).trim();
  }
  if (name.endsWith(".docx")) {
    await jcLoadScript("https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js");
    const buf = await file.arrayBuffer();
    const result = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return (result.value || "").trim();
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    await jcLoadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.min.js");
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.worker.min.js";
    const buf = await file.arrayBuffer();
    const doc = await window.pdfjsLib.getDocument({ data: buf }).promise;
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(it => it.str).join(" ") + "\n\n";
    }
    return text.trim();
  }
  if (name.endsWith(".doc")) throw new Error("Old .doc format isn't supported — please save as .docx or .pdf, or paste the text directly.");
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|bmp|gif|tiff?)$/.test(name)) {
    return jcExtractImageText(file, onProgress);
  }
  throw new Error("Unsupported file type — upload a .txt, .docx, .pdf or a picture, or paste the text directly.");
}
// OCR for a photographed/scanned page. NOTE: this used to run Tesseract.js entirely in the
// browser, but Tesseract is a printed-text engine and produced unreadable garbage on
// handwritten Urdu (the normal case for a photographed FIR/notice) — it was guessing shapes,
// not reading the script. Replaced with a server call (/api/ocr-image, Gemini vision) that
// reads the actual photo the way a person would, which handles messy handwriting in Urdu,
// English, or a mix of both far more reliably. The image is resized/compressed client-side
// first so the upload stays small and fast.
async function jcResizeImageForOcr(file, maxDim = 2000, quality = 0.88) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Could not read that picture."));
    r.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("That file doesn't look like a valid picture."));
    im.src = dataUrl;
  });
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  const outUrl = canvas.toDataURL("image/jpeg", quality);
  return outUrl.slice(outUrl.indexOf(",") + 1); // strip the "data:image/jpeg;base64," prefix
}
async function jcExtractImageText(file, onProgress) {
  if (onProgress) onProgress("resizing");
  const imageBase64 = await jcResizeImageForOcr(file);
  if (onProgress) onProgress("reading");
  const r = await fetch("/api/ocr-image", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64, mimeType: "image/jpeg" }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Could not read that picture (${r.status}).`);
  return (data.text || "").trim();
}
async function jcVsHandleFile(panel, file) {
  const msg = panel.querySelector("[data-vs-upload-msg]");
  const isImage = file.type.startsWith("image/") || /\.(jpe?g|png|webp|bmp|gif|tiff?)$/i.test(file.name || "");
  msg.style.color = "var(--muted)"; msg.textContent = isImage ? `Preparing the picture…` : `Reading ${file.name}…`;
  try {
    const text = await jcExtractFileText(file, isImage ? (stage) => { msg.textContent = stage === "reading" ? "Reading the picture (AI OCR) — this can take a few seconds…" : "Preparing the picture…"; } : undefined);
    if (!text) { msg.style.color = "var(--danger)"; msg.textContent = isImage ? "Could not read any text from that picture — try a clearer, well-lit photo, or paste the text directly." : "Could not find any readable text in that file — it may be a scanned image; upload it as a picture (OCR) instead, or paste the text directly."; return; }
    const ta = panel.querySelector("[data-vs-ta]");
    const st = VS[panel.id] = VS[panel.id] || {};
    st.base = (ta.value.trim() ? ta.value.replace(/\s*$/, "\n\n") : "") + text;
    ta.value = st.base;
    const origEl = panel.querySelector("[data-vs-orig]"); if (origEl) origEl.textContent += (origEl.textContent ? "\n\n" : "") + `[Uploaded document: ${file.name}]\n` + text;
    msg.style.color = "var(--ok)"; msg.textContent = `Loaded ${file.name} — now use "Suggest field split (AI)" or "Generate full AI draft" below.`;
    toast("Document text loaded into the transcript — review it before continuing.");
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = (err && err.message) || "Could not read that file.";
  }
}
document.addEventListener("change", (e) => {
  const fi = e.target.closest("[data-vs-file]"); if (!fi) return;
  const file = fi.files && fi.files[0]; fi.value = "";
  if (file) jcVsHandleFile(fi.closest(".jc-panel"), file);
});
// Drag-and-drop onto the upload button itself — click still works as before, this just
// adds a second way in so a dragged file doesn't silently do nothing.
["dragover", "dragleave", "drop"].forEach(evt => {
  document.addEventListener(evt, (e) => {
    const btn = e.target.closest && e.target.closest('[data-vs="upload-doc"]'); if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    if (evt === "dragover") btn?.classList?.add("drag-over");
    else btn?.classList?.remove("drag-over");
    if (evt === "drop") {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) jcVsHandleFile(btn.closest(".jc-panel"), file);
    }
  });
});
async function jcAiDistribute(panel) {
  jcVsFill(panel);
  const st = VS[panel.id] = VS[panel.id] || {};
  const ta = panel.querySelector("[data-vs-ta]");
  const msg = panel.querySelector("[data-vs-ai-msg]");
  const reviewBox = panel.querySelector("[data-vs-ai-review]");
  const tx = ta.value.trim();
  reviewBox.style.display = "none"; reviewBox.innerHTML = "";
  if (!tx) { msg.style.color = "var(--danger)"; msg.textContent = "Record or type something first."; return; }
  if (!st.targets || !st.targets.length) { msg.style.color = "var(--danger)"; msg.textContent = "No fields available to distribute into — open a section first."; return; }
  msg.style.color = "var(--muted)"; msg.textContent = "Asking AI to sort the facts…";
  try {
    const r = await fetch("/api/extract-facts", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript: tx, targets: st.targets.map(t => t.txt), userToken: session?.access_token || null })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { msg.style.color = "var(--danger)"; msg.textContent = ((data.error || "") + (Array.isArray(data.attempts) && data.attempts.length ? " — " + data.attempts.join(" | ") : "")) || ("AI request failed (" + r.status + ")."); return; }
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) { msg.style.color = "var(--warn)"; msg.textContent = "The AI could not confidently split anything from this transcript."; return; }
    st.aiItems = items.map(it => ({ ...it, approved: true, edited: it.value }));
    msg.style.color = "var(--ok)"; msg.textContent = "Review each item below. Approve, edit, or reject it — nothing is inserted until you click Insert approved items.";
    reviewBox.style.display = "block";
    jcRenderAiReview(panel);
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "Could not reach the AI service. (" + (err && err.message || err) + ")"; console.error(err);
  }
}
function jcRenderAiReview(panel) {
  const st = VS[panel.id]; if (!st || !st.aiItems) return;
  const reviewBox = panel.querySelector("[data-vs-ai-review]");
  reviewBox.innerHTML = st.aiItems.map((it, i) => {
    const t = st.targets[it.index]; if (!t) return "";
    const rejected = it.approved === false;
    const borderColor = rejected ? "var(--danger)" : "var(--ok)";
    return `<div class="vs-card" style="margin-bottom:8px;border-color:${borderColor};opacity:${rejected ? 0.55 : 1}">
      <div style="font-size:11px;font-weight:700;color:var(--vs-muted);text-transform:uppercase;letter-spacing:.03em;margin-bottom:4px">${esc(t.txt)}</div>
      ${it.editing
        ? `<textarea class="vs-transcript" style="min-height:60px;font-size:13px" dir="auto" data-ai-edit-box="${i}">${esc(it.edited)}</textarea>`
        : `<div dir="auto" style="white-space:pre-wrap;font-size:13px;${rejected ? "text-decoration:line-through" : ""}">${esc(it.edited)}</div>`
      }
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="vs-btn ${!rejected ? "vs-btn-primary" : ""}" type="button" data-ai-approve="${i}" style="padding:5px 11px;font-size:11px">${rejected ? "Approve" : "✓ Approved"}</button>
        <button class="vs-btn ${rejected ? "vs-btn-danger" : ""}" type="button" data-ai-reject="${i}" style="padding:5px 11px;font-size:11px">${rejected ? "✕ Rejected" : "Reject"}</button>
        <button class="vs-btn" type="button" data-ai-edit="${i}" style="padding:5px 11px;font-size:11px">${it.editing ? "Save edit" : "Edit"}</button>
      </div>
    </div>`;
  }).join("") + `<button class="btn btn-primary btn-sm" type="button" data-vs="ai-insert-selected">Insert approved items</button>`;
}
function jcAiReviewAction(panel, action, idx) {
  const st = VS[panel.id]; if (!st || !st.aiItems || !st.aiItems[idx]) return;
  const it = st.aiItems[idx];
  if (action === "approve") it.approved = true;
  else if (action === "reject") it.approved = false;
  else if (action === "edit") {
    if (it.editing) {
      const box = panel.querySelector(`[data-ai-edit-box="${idx}"]`);
      if (box) it.edited = box.value;
      it.editing = false;
    } else {
      it.editing = true;
    }
  }
  jcRenderAiReview(panel);
}
function jcAiInsertSelected(panel) {
  const st = VS[panel.id]; if (!st || !st.aiItems) return;
  const reviewBox = panel.querySelector("[data-vs-ai-review]"), msg = panel.querySelector("[data-vs-ai-msg]");
  let count = 0;
  st.aiItems.forEach(it => {
    if (it.approved === false) return;
    const t = st.targets[it.index]; if (!t || !t.el.isConnected) return;
    t.el.value = (t.el.value.trim() ? t.el.value.replace(/\s*$/, "\n") : "") + it.edited;
    t.el.dispatchEvent(new Event("input", { bubbles: true }));
    count++;
  });
  msg.style.color = "var(--ok)"; msg.textContent = count ? (count + " field(s) inserted — please review them.") : "Nothing was approved.";
  reviewBox.style.display = "none"; reviewBox.innerHTML = "";
  toast(count ? (count + " field(s) inserted from AI suggestions — please review.") : "No fields were inserted.");
}
let __vsStep2Rec = null;
function jcVsDictateStep2(panel) {
  const btn = panel.querySelector('[data-vs="dictate-step2"]');
  const ta = panel.querySelector("[data-vs-ta]");
  const msg = panel.querySelector("[data-vs-ai-msg]");
  if (__vsStep2Rec) { __vsStep2Rec.stop(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { msg.style.color = "var(--danger)"; msg.textContent = "This browser has no speech recognition. Use Chrome or Edge, or type instead."; return; }
  const rec = new SR();
  rec.lang = "ur-PK"; rec.interimResults = true; rec.continuous = true;
  const base = ta.value;
  rec.onstart = () => { btn.style.background = "var(--danger)"; btn.style.color = "#fff"; msg.style.color = "var(--danger)"; msg.textContent = "● Listening — click the mic again to stop."; };
  rec.onresult = (e) => {
    let f = "", i2 = "";
    for (let i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) f += e.results[i][0].transcript; else i2 += e.results[i][0].transcript; }
    ta.value = (base ? base + " " : "") + f + i2;
  };
  rec.onend = () => { __vsStep2Rec = null; btn.style.background = "var(--vs-elev)"; btn.style.color = ""; msg.textContent = "Stopped."; };
  try { rec.start(); __vsStep2Rec = rec; } catch (_) { msg.style.color = "var(--danger)"; msg.textContent = "Could not start the microphone."; }
}
function jcApprovedCitationsPayload(st) {
  const items = st.researchItems || [];
  const out = { sections: [], grounds: [], caseLaw: [] };
  items.forEach((it) => {
    if (it.approved !== true) return; // only explicitly-approved items are ever sent
    if (it.type === "section") out.sections.push(it.id);
    else if (it.type === "ground") out.grounds.push(it.id);
    else if (it.type === "case") out.caseLaw.push(it.id);
  });
  return out;
}
async function jcResearchLaw(panel) {
  jcVsFill(panel);
  const st = VS[panel.id] = VS[panel.id] || {};
  const ta = panel.querySelector("[data-vs-ta]");
  const msg = panel.querySelector("[data-vs-research-msg]");
  const reviewBox = panel.querySelector("[data-vs-research-review]");
  const tx = ta.value.trim();
  reviewBox.style.display = "none"; reviewBox.innerHTML = "";
  if (!tx) { msg.style.color = "var(--danger)"; msg.textContent = "Record or type something first."; return; }
  msg.style.color = "var(--muted)"; msg.textContent = "Searching the verified database for relevant law…";
  try {
    const r = await fetch("/api/research-citations", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript: tx, userToken: session?.access_token || null })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { msg.style.color = "var(--danger)"; msg.textContent = ((data.error || "") + (Array.isArray(data.attempts) && data.attempts.length ? " — " + data.attempts.join(" | ") : "")) || ("Research request failed (" + r.status + ")."); return; }
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];
    if (!candidates.length) { msg.style.color = "var(--warn)"; msg.textContent = data.note || "No relevant verified entries were found for this transcript."; return; }
    st.researchItems = candidates.map((c) => ({ ...c, approved: null })); // null = undecided, true = approved, false = rejected
    msg.style.color = "var(--ok)"; msg.textContent = "Review each result below — only approved items can be cited in the AI draft.";
    reviewBox.style.display = "block";
    jcRenderResearchReview(panel);
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "Could not reach the server. (" + (err && err.message || err) + ")"; console.error(err);
  }
}
function jcRenderResearchReview(panel) {
  const st = VS[panel.id]; if (!st || !st.researchItems) return;
  const reviewBox = panel.querySelector("[data-vs-research-review]");
  const typeLabel = { section: "Statute section", ground: "Ground for relief", case: "Case law" };
  const confColor = { high: "var(--ok)", medium: "var(--warn)", low: "var(--danger)" };
  reviewBox.innerHTML = st.researchItems.map((it, i) => {
    const approved = it.approved === true, rejected = it.approved === false;
    const borderColor = approved ? "var(--ok)" : rejected ? "var(--danger)" : "var(--vs-line)";
    return `<div class="vs-card" style="margin-bottom:8px;border-color:${borderColor};opacity:${rejected ? 0.55 : 1}">
      <div style="display:flex;justify-content:space-between;gap:8px">
        <div style="font-size:11px;font-weight:700;color:var(--vs-muted);text-transform:uppercase;letter-spacing:.03em">${esc(typeLabel[it.type] || it.type)}</div>
        <span style="font-size:10.5px;font-weight:700;color:${confColor[it.confidence] || "var(--vs-muted)"}">${esc((it.confidence || "medium").toUpperCase())} confidence</span>
      </div>
      <div style="font-size:13px;margin-top:3px" dir="auto">${esc(it.label || "")}</div>
      <div style="font-size:11.5px;color:var(--vs-muted);margin-top:4px" dir="auto">${esc(it.reason || "")}</div>
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="vs-btn ${approved ? "vs-btn-primary" : ""}" type="button" data-research-approve="${i}" style="padding:5px 11px;font-size:11px">${approved ? "✓ Approved" : "Approve"}</button>
        <button class="vs-btn ${rejected ? "vs-btn-danger" : ""}" type="button" data-research-reject="${i}" style="padding:5px 11px;font-size:11px">${rejected ? "✕ Rejected" : "Reject"}</button>
      </div>
    </div>`;
  }).join("") + `<div style="font-size:11px;color:var(--vs-muted);margin-top:6px">Approved items carry into the AI draft automatically — nothing else is cited.</div>`;
}
function jcResearchReviewAction(panel, action, idx) {
  const st = VS[panel.id]; if (!st || !st.researchItems || !st.researchItems[idx]) return;
  st.researchItems[idx].approved = action === "approve" ? true : action === "reject" ? false : null;
  jcRenderResearchReview(panel);
}
// ======== Mini rich-text editor (Word-style: bold, italic, fonts, colours, highlight,
// lines, lists) for any box marked class="rt-editable" contenteditable="true". Built on
// document.execCommand — old API, but still the simplest thing that reliably does bold/
// italic/colour/highlight/lists inside a contenteditable across Chrome/Edge/Firefox/Safari
// without pulling in a whole editor library. rtToolbarHtml() renders one toolbar; the
// listeners below are wired once and work for every .rt-editable box on the page.
function rtToolbarHtml() {
  return `<div class="rt-toolbar">
    <button type="button" data-rt-cmd="bold" title="Bold (Ctrl+B)"><b>B</b></button>
    <button type="button" data-rt-cmd="italic" title="Italic (Ctrl+I)"><i>I</i></button>
    <button type="button" data-rt-cmd="underline" title="Underline (Ctrl+U)"><u>U</u></button>
    <button type="button" data-rt-cmd="strikeThrough" title="Strikethrough"><s>S</s></button>
    <span class="rt-sep"></span>
    <select data-rt-cmd="fontName" title="Font family">
      <option value="">Font…</option>
      <option value="'Times New Roman',serif">Times New Roman</option>
      <option value="Arial,sans-serif">Arial</option>
      <option value="Georgia,serif">Georgia</option>
      <option value="Calibri,sans-serif">Calibri</option>
      <option value="'Noto Nastaliq Urdu',serif">Noto Nastaliq Urdu</option>
      <option value="'Jameel Noori Nastaleeq',serif">Jameel Noori Nastaleeq</option>
      <option value="monospace">Monospace</option>
    </select>
    <select data-rt-cmd="jcFontSizePt" title="Font size (pt)">
      <option value="">Size…</option>
      ${Array.from({ length: 200 }, (_, i) => i + 1).map(n => `<option value="${n}"${n === 12 ? " selected" : ""}>${n}</option>`).join("")}
    </select>
    <select data-rt-cmd="jcLineSpacing" title="Line spacing">
      <option value="">Spacing…</option>
      <option value="1">1</option>
      <option value="1.15">1.15</option>
      <option value="1.5">1.5</option>
      <option value="2">2</option>
      <option value="2.5">2.5</option>
      <option value="3">3</option>
    </select>
    <span class="rt-sep"></span>
    <label class="rt-color-btn" title="Text colour">A<input type="color" data-rt-cmd="foreColor" value="#1a1a1a"></label>
    <label class="rt-color-btn rt-hl" title="Highlight colour">H<input type="color" data-rt-cmd="hiliteColor" value="#fff176"></label>
    <span class="rt-sep"></span>
    <button type="button" data-rt-cmd="justifyLeft" title="Align left">⟸</button>
    <button type="button" data-rt-cmd="justifyCenter" title="Align centre">≡</button>
    <button type="button" data-rt-cmd="justifyRight" title="Align right">⟹</button>
    <button type="button" data-rt-cmd="justifyFull" title="Justify">☰</button>
    <span class="rt-sep"></span>
    <button type="button" data-rt-cmd="insertUnorderedList" title="Bullet list">• List</button>
    <button type="button" data-rt-cmd="insertOrderedList" title="Numbered list">1. List</button>
    <button type="button" data-rt-cmd="indent" title="Indent">→|</button>
    <button type="button" data-rt-cmd="outdent" title="Outdent">|←</button>
    <span class="rt-sep"></span>
    <button type="button" data-rt-cmd="insertHorizontalRule" title="Insert horizontal line">― Line</button>
    <button type="button" data-rt-cmd="removeFormat" title="Clear formatting">Clear</button>
    <span class="rt-sep"></span>
    <button type="button" data-rt-cmd="undo" title="Undo">↶</button>
    <button type="button" data-rt-cmd="redo" title="Redo">↷</button>
    <span class="rt-sep"></span>
    <button type="button" data-rt-cmd="jcFixSpacing" title="Collapse extra blank lines/nested empty lines back to normal single-line spacing">⇕ Fix Spacing</button>
  </div>`;
}
// Chrome/Edge's contenteditable inserts a new nested <div> every time Enter is pressed
// (instead of a flat <p>), and repeated Enter/Backspace editing can leave several empty
// <div><br></div> wrappers nested inside each other. Each one still takes a full line's
// height under the box's own line-height (1.75 normal / 2.1 for Urdu), so after some
// editing the visible gap between two lines of real text can look like 4-5 blank lines
// even though there's no real spacing setting causing it. This walks the box's actual
// content and removes that nested/stacked emptiness, leaving at most one blank line
// between paragraphs and flattening nested empty divs — it does not touch real text or
// real formatting (bold/italic/lists/etc. on actual content are untouched).
function jcFixEditableSpacing(box) {
  if (!box) return;
  const isEmptyBlock = (el) => {
    if (el.nodeType !== 1) return false;
    const t = el.textContent.replace(/\u00a0/g, " ").trim();
    if (t) return false;
    // An empty block that itself contains only <br>/whitespace/more empty blocks.
    return [...el.childNodes].every(
      (c) => c.nodeType === 3 ? !c.textContent.trim() : (c.nodeName === "BR" || isEmptyBlock(c))
    );
  };
  // Flatten: pull any block (DIV/P) that is nested directly inside another block up to be
  // a sibling instead, so "empty" detection and run-collapsing below see a flat sequence
  // of lines rather than an ever-deeper stack.
  let changed = true, guard = 0;
  while (changed && guard++ < 500) {
    changed = false;
    const blocks = box.querySelectorAll("div, p");
    for (const b of blocks) {
      const parent = b.parentElement;
      if (parent && parent !== box && (parent.tagName === "DIV" || parent.tagName === "P") && box.contains(parent)) {
        parent.parentNode.insertBefore(b, parent.nextSibling);
        changed = true;
        break;
      }
    }
  }
  // Collapse any run of 2+ consecutive empty top-level blocks down to a single one.
  const topBlocks = [...box.children].filter((c) => c.tagName === "DIV" || c.tagName === "P");
  let run = [];
  const flushRun = () => {
    if (run.length > 1) run.slice(1).forEach((el) => el.remove());
    run = [];
  };
  for (const el of topBlocks) {
    if (isEmptyBlock(el)) run.push(el); else flushRun();
  }
  flushRun();
}
document.addEventListener("click", (e) => {
  const fixBtn = e.target.closest(".rt-toolbar button[data-rt-cmd='jcFixSpacing']");
  if (fixBtn) {
    const editable = RT_SAVED_EDITABLE || fixBtn.closest(".rt-toolbar")?.nextElementSibling?.closest?.(".rt-editable")
      || document.querySelector(".rt-editable:focus");
    const box = editable || fixBtn.parentElement.parentElement.querySelector(".rt-editable");
    jcFixEditableSpacing(box);
  }
}, true);
// Also stop NEW stacking from happening going forward: ask the browser to use <p> for
// Enter instead of nested <div>s, wherever a .rt-editable box gets focus.
document.addEventListener("focusin", (e) => {
  if (e.target.closest && e.target.closest(".rt-editable")) {
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (_) {}
  }
});
// app-main.js loads as a module (<script type="module">), so its top-level functions are
// NOT visible as globals to the plain (non-module) scripts (app-part1.js, app-part2.js).
// Expose this one explicitly so those scripts can render the same toolbar on their own
// rt-editable boxes — the click/mouseup/keyup listeners above are on `document` already,
// so they work for any .rt-editable box regardless of which script inserted it.
window.rtToolbarHtml = rtToolbarHtml;
// Same module-scope reason as above: expose the file-text-extraction helper (txt/docx via
// mammoth/pdf via pdf.js/photos via OCR) so app-part1.js's manual-draft upload button can
// call it too, instead of duplicating that logic.
window.jcExtractFileText = jcExtractFileText;
let RT_SAVED_RANGE = null, RT_SAVED_EDITABLE = null;
function rtSaveSelection() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  const node = r.commonAncestorContainer;
  const editable = (node.nodeType === 1 ? node : node.parentElement)?.closest(".rt-editable");
  if (editable) { RT_SAVED_RANGE = r.cloneRange(); RT_SAVED_EDITABLE = editable; }
}
function rtRunCommand(cmd, value) {
  if (RT_SAVED_EDITABLE) {
    RT_SAVED_EDITABLE.focus();
    const sel = window.getSelection();
    if (RT_SAVED_RANGE) { sel.removeAllRanges(); sel.addRange(RT_SAVED_RANGE); }
  }
  try { document.execCommand(cmd, false, value || null); } catch (_) { /* unsupported in this browser — ignore */ }
  if (RT_SAVED_EDITABLE) rtSaveSelection();
}
document.addEventListener("mouseup", (e) => { if (e.target.closest(".rt-editable")) rtSaveSelection(); });
document.addEventListener("keyup", (e) => { if (e.target.closest(".rt-editable")) rtSaveSelection(); });
document.addEventListener("mousedown", (e) => {
  // Buttons: prevent default so the editable never loses focus/selection when clicked.
  if (e.target.closest(".rt-toolbar button[data-rt-cmd]")) e.preventDefault();
});
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".rt-toolbar button[data-rt-cmd]");
  if (btn) rtRunCommand(btn.dataset.rtCmd);
});
// ---- Drafting Studio Live Preview: mark manually edited so renderDsPreview() stops
// overwriting it, and let the lawyer optionally inject text extracted from an uploaded
// Word/PDF/txt/picture file straight into this box (reuses jcExtractFileText()). Both the
// form fields above and direct typing/upload here are fully optional ways to build the draft.
document.addEventListener("input", (e) => {
  if (e.target && e.target.id === "ds-preview-body") {
    DS.previewManuallyEdited = true;
    const note = $("#ds-preview-edit-note"); if (note) note.style.display = "";
  }
});
async function dsPreviewUploadFile() {
  const input = $("#ds-preview-file-input"); if (!input) return;
  input.value = "";
  input.onchange = async () => {
    const file = input.files && input.files[0]; if (!file) return;
    const msg = $("#ds-preview-file-msg");
    if (msg) { msg.style.color = ""; msg.textContent = "Reading file…"; }
    try {
      const text = await jcExtractFileText(file);
      if (!text) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "No text found in that file."; } return; }
      const body = $("#ds-preview-body"); if (!body) return;
      const replace = body?.classList?.contains("ds-preview-empty-state") || /ds-preview-empty/.test(body.innerHTML) ||
        confirm("Insert into the current preview?\n\nOK = insert at the end (keep what's already there)\nCancel = replace the whole preview with this file's text");
      const htmlChunk = String(text).split("\n").map(l => l ? esc(l) : "<br>").join("<br>");
      if (replace) body.innerHTML = htmlChunk; else body.innerHTML += (body.innerHTML ? "<br><br>" : "") + htmlChunk;
      DS.previewManuallyEdited = true;
      const note = $("#ds-preview-edit-note"); if (note) note.style.display = "";
      if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Inserted — now editable: highlight, align, bold/italic, bullets or numbering, as needed."; }
      toast("File text inserted into the preview — review and format as needed.");
    } catch (err) {
      if (msg) { msg.style.color = "var(--danger)"; msg.textContent = (err && err.message) || "Could not read that file."; }
    }
  };
  input.click();
}
function dsPreviewRegenerate() {
  if (DS.previewManuallyEdited && !confirm("This rebuilds the preview from the fields above and discards your manual edits/formatting in this box. Continue?")) return;
  DS.previewManuallyEdited = false;
  const note = $("#ds-preview-edit-note"); if (note) note.style.display = "none";
  renderDsPreview(true);
}
// ---- Applications (static types) draft box: same manual-edit lock, Word-upload and
// regenerate pattern as Drafting Studio's Live Preview — see dsPreviewUploadFile/Regenerate.
document.addEventListener("input", (e) => {
  if (e.target && e.target.id === "app-static-editable") {
    APP.previewManuallyEdited = true;
    const note = $("#app-preview-edit-note"); if (note) note.style.display = "";
  }
});
async function appPreviewUploadFile() {
  const input = $("#app-preview-file-input"); if (!input) return;
  input.value = "";
  input.onchange = async () => {
    const file = input.files && input.files[0]; if (!file) return;
    const msg = $("#app-preview-file-msg");
    if (msg) { msg.style.color = ""; msg.textContent = "Reading file…"; }
    try {
      const text = await jcExtractFileText(file);
      if (!text) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "No text found in that file."; } return; }
      const body = $("#app-static-editable"); if (!body) return;
      const replace = confirm("Insert into the current draft?\n\nOK = insert at the end (keep what's already there)\nCancel = replace the whole draft with this file's text");
      const htmlChunk = String(text).split("\n").map(l => l ? esc(l) : "<br>").join("<br>");
      if (replace) body.innerHTML = htmlChunk; else body.innerHTML += (body.innerHTML ? "<br><br>" : "") + htmlChunk;
      APP.previewManuallyEdited = true;
      const note = $("#app-preview-edit-note"); if (note) note.style.display = "";
      if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Inserted — now editable: highlight, align, bold/italic, bullets or numbering, as needed."; }
      toast("File text inserted into the draft — review and format as needed.");
    } catch (err) {
      if (msg) { msg.style.color = "var(--danger)"; msg.textContent = (err && err.message) || "Could not read that file."; }
    }
  };
  input.click();
}
function appPreviewRegenerate() {
  if (APP.previewManuallyEdited && !confirm("This rebuilds the draft from the fields above and discards your manual edits/formatting in this box. Continue?")) return;
  APP.previewManuallyEdited = false;
  const note = $("#app-preview-edit-note"); if (note) note.style.display = "none";
  acRefresh();
}
// document.execCommand("fontSize") only ever supports the 7 old HTML size levels (1-7),
// not a real point value — there's no native browser command for "set this selection to
// exactly 37pt". The standard workaround: run the legacy command with a size no real text
// would ever use (7), which wraps the selection in <font size="7">, then immediately swap
// every such tag inside this editable for a real <span style="font-size:__pt"> instead.
function jcApplyFontSizePt(editable, pt) {
  if (!editable) return;
  try { document.execCommand("fontSize", false, "7"); } catch (_) { return; }
  editable.querySelectorAll('font[size="7"]').forEach((f) => {
    const span = document.createElement("span");
    span.style.fontSize = pt + "pt";
    while (f.firstChild) span.appendChild(f.firstChild);
    f.replaceWith(span);
  });
}
// There's no native command for line spacing either. Word-style spacing is a per-paragraph
// property, not a per-character one, so this walks every block-level element (DIV/P/LI)
// that the current selection touches and sets its line-height directly — matching what
// the "Fix Spacing" flattening above expects to find (flat blocks, not nested ones).
function jcApplyLineSpacing(editable, value) {
  if (!editable) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) { editable.style.lineHeight = value; return; }
  const range = sel.getRangeAt(0);
  const within = (node) => editable.contains(node);
  let blocks;
  if (range.collapsed) {
    const start = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const block = start && start.closest ? start.closest("div, p, li") : null;
    blocks = block && within(block) ? [block] : [editable];
  } else {
    blocks = [...editable.querySelectorAll("div, p, li")].filter((el) => within(el) && range.intersectsNode(el));
    if (!blocks.length) blocks = [editable];
  }
  blocks.forEach((b) => { b.style.lineHeight = value; });
}
document.addEventListener("change", (e) => {
  const sel = e.target.closest(".rt-toolbar select[data-rt-cmd]");
  if (sel && sel.value) {
    const cmd = sel.dataset.rtCmd;
    const editable = RT_SAVED_EDITABLE || sel.closest(".rt-toolbar")?.parentElement?.querySelector(".rt-editable");
    if (editable) editable.focus();
    if (RT_SAVED_RANGE) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(RT_SAVED_RANGE); }
    if (cmd === "jcFontSizePt") jcApplyFontSizePt(editable, sel.value);
    else if (cmd === "jcLineSpacing") jcApplyLineSpacing(editable, sel.value);
    else rtRunCommand(cmd, sel.value);
    rtSaveSelection();
    return;
  }
  const colorInput = e.target.closest(".rt-toolbar input[type=color][data-rt-cmd]");
  if (colorInput) rtRunCommand(colorInput.dataset.rtCmd, colorInput.value);
});

async function jcAiFullDraft(panel) {
  jcVsFill(panel);
  const st = VS[panel.id] = VS[panel.id] || {};
  const ta = panel.querySelector("[data-vs-ta]");
  const msg = panel.querySelector("[data-vs-ai-draft-msg]");
  const box = panel.querySelector("[data-vs-ai-draft-panel]");
  const tx = ta.value.trim();
  box.style.display = "none"; box.innerHTML = "";
  if (!tx) { msg.style.color = "var(--danger)"; msg.textContent = "Record or type the client's statement first."; return; }
  msg.style.color = "var(--muted)"; msg.textContent = "Drafting — this may take a few seconds…";
  try {
    const r = await fetch("/api/generate-draft", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript: tx, userToken: session?.access_token || null, approvedCitations: jcApprovedCitationsPayload(st), language: (panel.querySelector("[data-vs-lang-toggle] button.active")?.dataset.dsLang) || "en" })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { msg.style.color = "var(--danger)"; msg.textContent = ((data.error || "") + (Array.isArray(data.attempts) && data.attempts.length ? " — " + data.attempts.join(" | ") : "")) || ("AI request failed (" + r.status + ")."); return; }
    st.aiDraft = data;
    msg.style.color = "var(--ok)"; msg.textContent = "Your draft is ready — read it carefully. Do not file anything marked in red until it is verified.";
    box.style.display = "block";
    const sec = (title, arr) => !arr || !arr.length ? "" : `<div style="margin-top:8px"><b style="font-size:12.5px">${esc(title)}</b><ul style="margin:4px 0 0 18px;padding:0">${arr.map(x => `<li style="margin-bottom:2px" dir="auto">${esc(x)}</li>`).join("")}</ul></div>`;
    const vcu = data.verifiedCitationsUsed || {};
    const vList = [...(vcu.sections || []), ...(vcu.caseLaw || []), ...(vcu.grounds || [])];
    const verifiedBox = vList.length
      ? `<div style="margin-top:10px;border:1px solid var(--ok);background:var(--ok-soft);border-radius:var(--radius);padding:8px">
          <b style="color:var(--ok)">✓ These citations come from our verified database (not AI-invented):</b>
          <ul style="margin:6px 0 0 18px;padding:0">${vList.map(c => `<li dir="auto">${esc(c)}</li>`).join("")}</ul>
        </div>` : "";
    const needsResearch = data.citationsNeedingResearch || 0;
    const placeholderRegex = /\[NEEDS RESEARCH:?[^\]]*\]/gi;
    const placeholders = [...new Set((String(data.draft || "").match(placeholderRegex) || []))];
    st.needsResearchPlaceholders = placeholders;
    st.onlineChecks = {};
    const researchBox = needsResearch
      ? `<div style="margin-top:8px;border:1px solid var(--warn);background:var(--warn-soft);border-radius:var(--radius);padding:8px">
          <b style="color:var(--warn)">⚠ ${needsResearch} جگہ(وں) پر AI کو تصدیق شدہ ڈیٹا بیس میں کچھ نہیں ملا — ڈرافٹ میں "[NEEDS RESEARCH]" نشان دیکھیں اور خود تحقیق کریں۔</b>
          ${placeholders.length ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">${placeholders.map((p, i) => `
            <div style="border:1px solid var(--warn);border-radius:6px;padding:6px;background:var(--surface)">
              <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap">
                <div style="font-size:11.5px" dir="auto">${esc(p)}</div>
                <button class="vs-btn" type="button" data-online-verify="${i}" style="padding:4px 9px;font-size:10.5px;white-space:nowrap">انٹرنیٹ پر چیک کریں (Verify online)</button>
              </div>
              <div data-online-result="${i}" style="margin-top:2px"></div>
            </div>`).join("")}</div>
            <div style="font-size:10px;color:var(--vs-muted);margin-top:6px">Live search can be wrong too — it supplements the verified database, it does not replace a lawyer's own check.</div>` : ""}
        </div>` : "";
    const noLibraryNote = !data.hasVerifiedLibraryContent
      ? `<div style="margin-top:8px;font-size:11.5px;color:var(--muted)">نوٹ: ابھی ہمارے legal content database میں کوئی verified ریکارڈ موجود نہیں — اسی لیے کوئی مخصوص دفعہ/کیس استعمال نہیں ہوا۔ Admin پینل میں statutes/sections/bail categories شامل اور "Verify" کریں تو AI ان سے حوالے لے سکے گا۔</div>` : "";
    const citeWarn = verifiedBox + researchBox + noLibraryNote;
    const correctedBox = data.correctedTranscript ? `
      <div style="border:1px solid var(--ok);border-radius:var(--radius);padding:8px;margin-bottom:8px;background:var(--ok-soft)">
        <b style="font-size:12.5px;color:var(--ok)">✓ آپ کا متن درست کر دیا گیا ہے — Corrected transcript</b>
        <div dir="auto" style="margin-top:4px;white-space:pre-wrap">${esc(data.correctedTranscript)}</div>
      </div>` : "";
    const missingBox = (data.missingInfo && data.missingInfo.length) ? `
      <div style="border:1px solid var(--warn);border-radius:var(--radius);padding:8px;margin-bottom:8px;background:var(--warn-soft)">
        <b style="font-size:12.5px;color:var(--warn)">براہ کرم ان سوالات کا جواب دیں — Please confirm these before the draft is complete:</b>
        <ul style="margin:6px 0 0 18px;padding:0">${data.missingInfo.map(q => `<li dir="auto" style="margin-bottom:2px">${esc(q)}</li>`).join("")}</ul>
      </div>` : "";
    box.innerHTML = `
      ${correctedBox}
      ${missingBox}
      <div style="border:1px solid var(--border);border-radius:var(--radius);padding:8px;margin-bottom:8px;background:var(--surface)">
        <b style="font-size:12.5px">تجویز کردہ Practice area / درخواست کی قسم</b>
        <div dir="auto" style="margin-top:3px">${esc(data.suggestedPracticeArea || "—")}${data.suggestedApplicationType ? " — " + esc(data.suggestedApplicationType) : ""} <span style="color:var(--muted);font-size:11.5px">(confidence: ${esc(data.typeConfidence || "low")})</span></div>
        ${data.typeReason ? `<div dir="auto" style="margin-top:3px;font-size:12px;color:var(--ink-soft)">${esc(data.typeReason)}</div>` : ""}
        <div style="margin-top:4px;font-size:11.5px;color:var(--muted)">یہ صرف ایک تجویز ہے — صحیح application type آپ کو خود دستی طور پر منتخب کرنا ہے۔</div>
      </div>
      <div style="border:1px solid var(--border);border-radius:var(--radius);padding:8px;margin-bottom:8px;background:var(--surface)">
        <b style="font-size:12.5px">حقائق کی تقسیم</b>
        ${sec("دائرہ اختیار (Jurisdiction)", data.sections && data.sections.jurisdiction)}
        ${sec("حقائق (Facts)", data.sections && data.sections.facts)}
        ${sec("استدعا (Prayer)", data.sections && data.sections.prayer)}
      </div>
      <div style="border:1px solid var(--border);border-radius:var(--radius);padding:8px;margin-bottom:8px;background:var(--surface)">
        <b style="font-size:12.5px">مکمل مسودہ (ترمیم کر سکتے ہیں — Draft, editable before export — bold, italic, fonts, colours, highlight, lines)</b>
        ${rtToolbarHtml()}
        <div class="rt-editable input" contenteditable="true" dir="auto" data-ai-draft-text style="margin-top:0;min-height:260px;white-space:pre-wrap">${String(data.draft || "").split("\n").map(l => l ? esc(l) : "<br>").join("<br>")}</div>
      </div>
      <div style="border:1px solid var(--border);border-radius:var(--radius);padding:8px;margin-bottom:8px;background:var(--surface)">
        <b style="font-size:12.5px">AI کا خود جائزہ (Self-review)</b>
        ${sec("مضبوط پہلو (Strengths)", data.review && data.review.strengths)}
        ${sec("کمزور پہلو (Weaknesses)", data.review && data.review.weaknesses)}
      </div>
      ${citeWarn}
      <div style="margin-top:10px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <label class="jc-dl-label">
           <input type="checkbox" class="jc-dl-input" data-vs="ai-draft-word">
           <span class="jc-dl-circle">
             <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 14-4-4m4 4 4-4"></path></svg>
             <span class="jc-dl-square"></span>
           </span>
           <span class="jc-dl-text">Export to Word</span>
           <span class="jc-dl-text done">Downloaded</span>
         </label>
          <button class="btn btn-ghost btn-sm" type="button" data-vs="ai-draft-copy">Copy draft text</button>
        </div>
        <div style="font-size:10.5px;color:var(--vs-muted);margin-top:5px">DRAFT — UNVERIFIED. Review every citation before relying on this file.</div>
      </div>`;
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "AI سروس تک رسائی ممکن نہیں — Could not reach the AI service. (" + (err && err.message || err) + ")"; console.error(err);
  }
}
async function jcVerifyOnline(panel, idx) {
  const st = VS[panel.id]; if (!st || !st.needsResearchPlaceholders) return;
  const claim = st.needsResearchPlaceholders[idx]; if (!claim) return;
  const resultEl = panel.querySelector(`[data-online-result="${idx}"]`); if (!resultEl) return;
  resultEl.innerHTML = `<span style="color:var(--vs-muted);font-size:11px">انٹرنیٹ پر چیک ہو رہا ہے — Checking online…</span>`;
  try {
    const r = await fetch("/api/verify-citation", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claim })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { resultEl.innerHTML = `<span style="color:var(--danger);font-size:11px">${esc(data.error || "Verification failed.")}</span>`; return; }
    st.onlineChecks[idx] = data;
    const tier = {
      VERIFIED: { color: "var(--ok)", label: "✓ Checked against a live search — looks correct" },
      UNCERTAIN: { color: "var(--warn)", label: "⚠ Could not verify — confirm with a lawyer before filing" },
      INCORRECT: { color: "var(--danger)", label: "✕ Likely incorrect — do not use as written" },
    }[data.verdict] || { color: "var(--warn)", label: "⚠ Could not verify — confirm with a lawyer before filing" };
    resultEl.innerHTML = `
      <div style="border:1px solid ${tier.color};border-radius:6px;padding:6px;margin-top:4px">
        <b style="color:${tier.color};font-size:11px">${tier.label}</b>
        ${data.note ? `<div style="font-size:11px;margin-top:3px" dir="auto">${esc(data.note)}</div>` : ""}
        ${data.corrected ? `<div style="font-size:11.5px;margin-top:5px;background:var(--surface);padding:5px;border-radius:4px;border:1px solid var(--border)" dir="auto">${esc(data.corrected)}</div>` : ""}
        <div style="display:flex;gap:6px;margin-top:6px">
          <button class="vs-btn vs-btn-primary" type="button" data-online-insert="${idx}" style="padding:4px 9px;font-size:10.5px">ڈرافٹ میں شامل کریں (Insert into draft)</button>
        </div>
        ${(data.sources || []).length ? `<div style="font-size:10px;color:var(--vs-muted);margin-top:5px">Sources: ${data.sources.map(s => `<a href="${esc(s)}" target="_blank" rel="noopener" style="color:var(--vs-muted)">${esc(s.slice(0, 60))}</a>`).join(" · ")}</div>` : ""}
      </div>`;
  } catch (err) {
    resultEl.innerHTML = `<span style="color:var(--danger);font-size:11px">Could not reach the server. (${esc(err && err.message || String(err))})</span>`;
  }
}
function jcInsertOnlineResult(panel, idx) {
  const st = VS[panel.id]; const data = st && st.onlineChecks && st.onlineChecks[idx];
  const original = st && st.needsResearchPlaceholders && st.needsResearchPlaceholders[idx];
  if (!data || !original) return;
  const box = panel.querySelector("[data-vs-ai-draft-panel]"); const ta = box && box.querySelector("[data-ai-draft-text]");
  if (!ta) { toast("Draft box not found.", true); return; }
  ta.innerHTML = ta.innerHTML.split(esc(original)).join(esc(data.corrected || original));
  toast("Draft میں شامل کر دیا — براہ کرم دوبارہ پڑھ لیں (inserted — please re-read it).");
}
// jcAiDraftWord / jcAiDraftCopy read the editable's own HTML now (it's a contenteditable
// rich-text box, not a plain textarea — see rtToolbarHtml()), so manual formatting the
// lawyer applies (bold, italic, colours, highlight, lines) survives into the exported file.
function jcAiDraftWord(panel) {
  const box = panel.querySelector("[data-vs-ai-draft-panel]"); const ta = box && box.querySelector("[data-ai-draft-text]");
  if (!ta || !ta.innerText.trim()) { toast("Nothing to export yet.", true); return; }
  const warning = "*** AI DRAFT — UNVERIFIED. All statutory provisions and case citations must be checked before filing. — یہ AI کا تیار کردہ مسودہ ہے، تمام قانونی حوالے فائل کرنے سے پہلے خود تصدیق کریں۔ ***";
  const html = `<html><head><meta charset="utf-8"><title>AI Draft (Unverified)</title><style>@page{size:A4;margin:1in}</style></head><body style="font-family:'Times New Roman',serif;font-size:12pt;line-height:1.6"><p style="color:#b3443a;font-weight:bold">${esc(warning)}</p>${ta.innerHTML}</body></html>`;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + html], { type: "application/msword" })); a.download = "AI-Draft-UNVERIFIED.doc"; a.click();
}
async function jcAiDraftCopy(panel) {
  const box = panel.querySelector("[data-vs-ai-draft-panel]"); const ta = box && box.querySelector("[data-ai-draft-text]");
  if (!ta || !ta.innerText.trim()) { toast("Nothing to copy yet.", true); return; }
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([ta.innerHTML], { type: "text/html" }),
        "text/plain": new Blob([ta.innerText], { type: "text/plain" }),
      })]);
    } else {
      await navigator.clipboard.writeText(ta.innerText);
    }
    toast("Draft text copied.");
  } catch (_) { toast("Could not copy — select manually.", true); }
}
function jcDocFor(k) {
  if (k === "drafting") { const b = $("#ds-preview-body"); return { title: "Draft", rtl: DS.lang === "ur", html: `<style>h5{font-weight:bold;text-decoration:underline;margin:12px 0 3px}.ct-center{text-align:center}.ct-court{font-weight:bold}</style>` + b.innerHTML, text: b.innerText }; }
  const text = mootAssemble();
  const html = text.split("\n").map(l => !l.trim() ? "<p>&nbsp;</p>" : (l.length < 90 && l === l.toUpperCase() && /[A-Z]/.test(l)) ? `<p style="text-align:center;font-weight:bold">${esc(l)}</p>` : `<p style="text-align:justify;white-space:pre-wrap">${esc(l)}</p>`).join("");
  return { title: "Memorial", rtl: false, html, text };
}
function jcDocWrap(d) { return `<html><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>@page{size:A4;margin:1in}</style></head><body dir="${d.rtl ? "rtl" : "ltr"}" style="font-family:'Times New Roman',serif;font-size:12pt;line-height:1.6">${d.html}</body></html>`; }
document.addEventListener("click", (e) => {
  const th = e.target.closest("[data-gallery-thumb]");
  if (th) {
    const wrap = th.closest(".jg-gallery");
    const large = wrap?.querySelector("[data-gallery-large]");
    if (large) large.src = th.dataset.galleryThumb;
    wrap?.querySelectorAll("[data-gallery-thumb]").forEach(t => t?.classList?.toggle("active", t === th));
  }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-vs]"); if (b) { const panel = b.closest(".jc-panel"), a = b.dataset.vs;
    if (a === "start") { jcVsStart(panel); } else if (a === "pause") jcVsStop(panel, true); else if (a === "stop") jcVsStop(panel, false);
    else if (a === "clear") { jcVsStop(panel, false); panel.querySelector("[data-vs-ta]").value = ""; panel.querySelector("[data-vs-orig]").textContent = ""; if (VS[panel.id]) VS[panel.id].base = ""; const rb = panel.querySelector("[data-vs-ai-review]"); if (rb) { rb.style.display = "none"; rb.innerHTML = ""; } }
    else if (a === "insert") jcVsInsert(panel);
    else if (a === "ai-distribute") await jcAiDistribute(panel);
    else if (a === "ai-insert-selected") jcAiInsertSelected(panel);
    else if (a === "ai-full-draft") await jcAiFullDraft(panel);
    else if (a === "ai-draft-word") jcAiDraftWord(panel);
    else if (a === "ai-draft-copy") await jcAiDraftCopy(panel);
    else if (a === "goto-1") jcVsGoStep(panel, 1);
    else if (a === "goto-2") jcVsGoStep(panel, 2);
    else if (a === "goto-3") jcVsGoStep(panel, 3);
    else if (a === "dictate-step2") jcVsDictateStep2(panel);
    else if (a === "research-law") await jcResearchLaw(panel);
    else if (a === "upload-doc") panel.querySelector("[data-vs-file]").click();
    return; }
  const ab = e.target.closest("[data-ai-approve],[data-ai-reject],[data-ai-edit]"); if (ab) {
    const panel = ab.closest(".jc-panel");
    if (ab.dataset.aiApprove !== undefined) jcAiReviewAction(panel, "approve", +ab.dataset.aiApprove);
    else if (ab.dataset.aiReject !== undefined) jcAiReviewAction(panel, "reject", +ab.dataset.aiReject);
    else if (ab.dataset.aiEdit !== undefined) jcAiReviewAction(panel, "edit", +ab.dataset.aiEdit);
    return; }
  const rb = e.target.closest("[data-research-approve],[data-research-reject]"); if (rb) {
    const panel = rb.closest(".jc-panel");
    if (rb.dataset.researchApprove !== undefined) jcResearchReviewAction(panel, "approve", +rb.dataset.researchApprove);
    else if (rb.dataset.researchReject !== undefined) jcResearchReviewAction(panel, "reject", +rb.dataset.researchReject);
    return; }
  const ob = e.target.closest("[data-online-verify],[data-online-insert]"); if (ob) {
    const panel = ob.closest(".jc-panel");
    if (ob.dataset.onlineVerify !== undefined) await jcVerifyOnline(panel, +ob.dataset.onlineVerify);
    else if (ob.dataset.onlineInsert !== undefined) jcInsertOnlineResult(panel, +ob.dataset.onlineInsert);
    return; }
  const x = e.target.closest("[data-jc-exp]"); if (!x) return;
  const d = jcDocFor(x.dataset.k); if (!d.text.trim() || /Select an area of practice to begin/.test(d.text)) { toast("Nothing to export yet — fill the draft first.", true); return; }
  if (x.dataset.jcExp === "word") { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + jcDocWrap(d)], { type: "application/msword" })); a.download = d.title + ".doc"; a.click(); }
  else if (x.dataset.jcExp === "print") { const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups to print / save as PDF.", true); return; } w.document.write(jcDocWrap(d)); w.document.close(); w.focus(); setTimeout(() => w.print(), 400); }
  else { try { await navigator.clipboard.writeText(d.text); toast("Text copied."); } catch (_) { toast("Could not copy — select and copy manually.", true); } }
});
document.addEventListener("mousedown", (e) => { const s = e.target.closest("[data-vs-target]"); if (s) jcVsFill(s.closest(".jc-panel")); });
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-vs-lang-toggle] button[data-ds-lang]");
  if (!b) return;
  const wrap = b.closest("[data-vs-lang-toggle]");
  wrap.querySelectorAll("button").forEach(x => x?.classList?.toggle("active", x === b));
});

// ============================================================================
// Parties directory, Daily Schedule, and AI Ingestion Hub.
// ============================================================================

// ---- Parties directory ----------------------------------------------------
let allParties = [];
async function loadParties() {
  const box = $("#parties-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("parties").select("*").order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load parties: " + jcErrMsg(error)); return; }
  allParties = data || [];
  renderPartyDirectory();
}
function renderPartyDirectory() {
  const box = $("#parties-list"); if (!box) return;
  const q = ($("#party-search")?.value || "").toLowerCase();
  const typeF = $("#party-filter-type")?.value || "";
  const rows = allParties.filter(p => (!q || (p.full_name || "").toLowerCase().includes(q) || (p.cnic || "").includes(q) || (p.phone || "").includes(q)) && (!typeF || p.party_type === typeF));
  box.innerHTML = rows.length ? rows.map(p => `
    <div class="list-row-wrap">
    <div class="list-row">
      <div class="main"><div class="t">${esc(p.full_name || "Unnamed party")} <span class="tag" style="margin-left:4px">${esc(p.party_type)}</span></div>
      <div class="d">${[p.cnic, p.phone, p.email, p.address].filter(Boolean).map(esc).join(" · ") || "No contact details"}</div></div>
      <div class="row-actions"><button class="btn-icon" data-party-cases="${p.id}" title="Related cases"><span class="ic ic-sm ic-briefcase"></span></button><button class="btn-icon" data-party-edit="${p.id}" title="Edit"><span class="ic ic-sm ic-edit"></span></button><button class="btn-icon" data-party-del="${p.id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div>
    </div>
    <div id="party-cases-${p.id}" style="display:none;padding:6px 0 10px"></div>
    </div>`).join("") : `<div class="empty-box">No parties match. ${allParties.length ? "Try a different search or filter." : "Use “New party” to add your first."}</div>`;
}
// Related cases: looked up on demand from case_parties (not cached on the party row),
// since a party directory entry can be linked to any number of cases and most are
// never opened in a given session.
async function togglePartyCases(id) {
  const box = document.getElementById(`party-cases-${id}`); if (!box) return;
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("case_parties").select("case_id, party_role, cases(title)").eq("party_id", id);
  if (error) { box.innerHTML = dim(jcErrMsg(error)); return; }
  box.innerHTML = (data && data.length)
    ? data.map(r => `<a href="#dashboard" data-open-from-dash="${r.case_id}" class="tag" style="margin:2px 4px 2px 0;display:inline-block">${esc(r.cases?.title || "Untitled case")} · ${esc(r.party_role)}</a>`).join("")
    : `<div class="empty-box" style="padding:8px 10px">Not linked to any case yet.</div>`;
}
let partyEditId = null;
function editPartyDirectory(id) {
  const p = allParties.find(x => x.id === id); if (!p) return;
  partyEditId = id;
  $("#pf-name").value = p.full_name || ""; $("#pf-cnic").value = p.cnic || ""; $("#pf-type").value = p.party_type || "individual";
  $("#pf-phone").value = p.phone || ""; $("#pf-email").value = p.email || ""; $("#pf-address").value = p.address || "";
  const form = $("#party-form"); form.style.display = ""; form.querySelector(".fc-head h3").textContent = "Edit party";
  const saveBtn = $("[data-act='dir-save-party']"); if (saveBtn) saveBtn.textContent = "Save changes";
}
function resetPartyForm() {
  partyEditId = null;
  ["pf-name","pf-cnic","pf-phone","pf-email","pf-address"].forEach(id => { const el = $("#"+id); if (el) el.value = ""; });
  const form = $("#party-form"); if (form) form.querySelector(".fc-head h3").textContent = "New party";
  const saveBtn = $("[data-act='dir-save-party']"); if (saveBtn) saveBtn.textContent = "Save party";
}
async function savePartyDirectory() {
  const name = val("pf-name"); if (!name) { const m = $("#pf-msg"); if (m) m.textContent = "Full name is required"; return; }
  const payload = {
    full_name: name, cnic: val("pf-cnic") || null, party_type: val("pf-type") || "individual",
    phone: val("pf-phone") || null, email: val("pf-email") || null, address: val("pf-address") || null,
  };
  const r = partyEditId
    ? await supabase.from("parties").update(payload).eq("id", partyEditId).select("id")
    : await supabase.from("parties").insert({ ...payload, created_by: session?.user?.id || null }).select("id");
  if (r.error) { const m = $("#pf-msg"); if (m) m.textContent = jcErrMsg(r.error); return; }
  if (!r.data || !r.data.length) { const m = $("#pf-msg"); if (m) m.textContent = "No row was saved — this may be a permissions (RLS) restriction."; return; }
  toast(partyEditId ? "Party updated." : "Party added."); $("#party-form").style.display = "none"; resetPartyForm();
  loadParties();
}

// ---- Daily Schedule ---------------------------------------------------------
let scheduleDate = new Date().toISOString().slice(0, 10);
async function loadSchedule() {
  const input = $("#sched-date"); if (input && !input.value) input.value = scheduleDate;
  if (input) scheduleDate = input.value;
  const box = $("#schedule-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("case_hearings").select("id, hearing_date, hearing_time, purpose, proceedings, case_id, cases(title, court)").eq("hearing_date", scheduleDate).order("hearing_time", { ascending: true, nullsFirst: false });
  if (error) { box.innerHTML = dim("Cannot load schedule: " + jcErrMsg(error)); return; }
  box.innerHTML = data.length ? data.map(h => `
    <div class="hearing-row"><div><div class="t">${fmtTime(h.hearing_time)} — ${esc(h.purpose || "Hearing")}</div><div class="d">${esc(h.cases?.court || "")}</div></div>
    <a href="#dashboard" data-open-from-dash="${h.case_id}">${esc(h.cases?.title || "")}</a></div>`).join("")
    : `<div class="empty-box">No hearings scheduled for ${fmtDate(scheduleDate)}.</div>`;
}

// ---- My Case (client, read-only) --------------------------------------------
// RLS alone decides what comes back here (private.is_linked_client) — no client-side
// filtering needed. If a client hasn't been linked to a case yet, this is simply empty.
async function loadMyCase() {
  const box = $("#mycase-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: cases, error } = await supabase.from("cases").select("id, title, ref_number, court, jurisdiction, case_type, status, filing_date").order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load your case: " + jcErrMsg(error)); return; }
  if (!cases.length) { box.innerHTML = `<div class="empty-box">No case is linked to your account yet. Please check with your lawyer.</div>`; return; }
  let html = "";
  for (const c of cases) {
    const [{ data: hearings }, { data: docs }] = await Promise.all([
      supabase.from("case_hearings").select("id, hearing_date, hearing_time, purpose, proceedings").eq("case_id", c.id).order("hearing_date", { ascending: false }),
      supabase.from("case_documents").select("id, file_name, created_at").eq("case_id", c.id).order("created_at", { ascending: false })
    ]);
    html += `
    <div class="card" style="margin-bottom:14px">
      <div class="panel-head" style="padding:0 0 10px"><div><h3>${esc(c.title)}</h3><p class="panel-sub">${esc(c.ref_number || "")} · ${esc(c.court || "")} · <span style="text-transform:capitalize">${esc(c.status || "")}</span></p></div></div>
      <div style="font-size:12.5px;color:var(--muted);margin-bottom:10px">Type: ${esc(c.case_type || "—")} · Jurisdiction: ${esc(c.jurisdiction || "—")} · Filed: ${c.filing_date ? fmtDate(c.filing_date) : "—"}</div>
      <h4 style="font-size:13px;margin:10px 0 6px">Hearings</h4>
      <div class="table-scroll">${(hearings && hearings.length) ? hearings.map(h => `<div class="hearing-row"><div><div class="t">${fmtDate(h.hearing_date)}${h.hearing_time ? " · " + fmtTime(h.hearing_time) : ""} — ${esc(h.purpose || "Hearing")}</div><div class="d">${esc(h.proceedings || "")}</div></div></div>`).join("") : `<div class="empty-box">No hearings recorded yet.</div>`}</div>
      <h4 style="font-size:13px;margin:14px 0 6px">Documents</h4>
      <div class="table-scroll">${(docs && docs.length) ? docs.map(d => `<div class="list-row"><div class="main"><div class="t">${esc(d.file_name || "Document")}</div><div class="d">${fmtDate(d.created_at)}</div></div></div>`).join("") : `<div class="empty-box">No documents shared yet.</div>`}</div>
    </div>`;
  }
  box.innerHTML = html;
}

// ---- My Batches (coordinator oversight) -------------------------------------
// RLS scopes this to batches where the coordinator is listed in batch_members
// with role_in_batch = 'coordinator' (is_batch_coordinator), or to admins/teachers.
async function loadBatches() {
  const box = $("#batches-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: batches, error } = await supabase.from("batches").select("id, name, starts_on, ends_on, is_active").order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load batches: " + jcErrMsg(error)); return; }
  if (!batches.length) { box.innerHTML = `<div class="empty-box">No batch assigned to you as coordinator yet.</div>`; return; }
  let html = "";
  for (const b of batches) {
    const { data: members } = await supabase.from("batch_members").select("id, role_in_batch, user_id").eq("batch_id", b.id);
    let names = {};
    if (members && members.length) {
      const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", members.map(m => m.user_id));
      (profs || []).forEach(p => names[p.id] = p.full_name);
    }
    html += `
    <div class="card" style="margin-bottom:14px">
      <div class="panel-head" style="padding:0 0 10px"><div><h3>${esc(b.name)}</h3><p class="panel-sub">${b.starts_on ? fmtDate(b.starts_on) : "—"} – ${b.ends_on ? fmtDate(b.ends_on) : "—"} · ${b.is_active ? "Active" : "Inactive"}</p></div></div>
      <div class="table-scroll">${(members && members.length) ? members.map(m => `<div class="list-row"><div class="main"><div class="t">${esc(names[m.user_id] || "—")}</div><div class="d" style="text-transform:capitalize">${esc(m.role_in_batch || "member")}</div></div></div>`).join("") : `<div class="empty-box">No members enrolled yet.</div>`}</div>
    </div>`;
  }
  box.innerHTML = html;
}

// ---- Moderation Queue (moderator) --------------------------------------------
async function loadModQueue() {
  const libBox = $("#modq-library-list"), revBox = $("#modq-reviews-list");
  if (libBox) {
    libBox.innerHTML = `<div class="state-msg">Loading…</div>`;
    const { data, error } = await supabase.from("legal_content_variant")
      .select("node_id, language_code, text, legal_validity_status, legal_content_node(content_type, owning_table)")
      .eq("legal_validity_status", "needs_review").order("updated_at", { ascending: false });
    libBox.innerHTML = error ? dim("Cannot load queue: " + jcErrMsg(error))
      : (data.length ? data.map(v => `
        <div class="list-row"><div class="main"><div class="t" dir="${v.language_code === 'ur' ? 'rtl' : 'ltr'}">${esc(v.text.slice(0,160))}</div><div class="d">${esc(v.legal_content_node?.owning_table || "")} · ${esc(v.legal_content_node?.content_type || "")} · ${esc(v.language_code)}</div></div>
        <button class="btn btn-ghost btn-sm" data-act="modq-approve-lib" data-node="${v.node_id}" data-lang="${v.language_code}">Approve</button>
        <button class="btn btn-ghost btn-sm" data-act="modq-reject-lib" data-node="${v.node_id}" data-lang="${v.language_code}">Reject</button></div>`).join("")
        : `<div class="empty-box">Nothing waiting for review.</div>`);
  }
  if (revBox) {
    revBox.innerHTML = `<div class="state-msg">Loading…</div>`;
    const { data, error } = await supabase.from("course_reviews").select("id, user_id, rating, comment_text, created_at").eq("status", "flagged").order("created_at", { ascending: false });
    let revNames = {};
    if (!error && data && data.length) {
      const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", data.map(r => r.user_id));
      (profs || []).forEach(p => revNames[p.id] = p.full_name);
    }
    revBox.innerHTML = error ? dim("Cannot load flagged reviews: " + jcErrMsg(error))
      : (data.length ? data.map(r => `
        <div class="list-row"><div class="main"><div class="t">${esc(revNames[r.user_id] || "—")} — ${"★".repeat(r.rating || 0)}</div><div class="d">${esc(r.comment_text || "")}</div></div>
        <button class="btn btn-ghost btn-sm" data-act="modq-approve-review" data-id="${r.id}">Approve</button>
        <button class="btn btn-ghost btn-sm" data-act="modq-reject-review" data-id="${r.id}">Reject</button></div>`).join("")
        : `<div class="empty-box">No flagged reviews.</div>`);
  }
}
async function modqApproveLib(nodeId, lang) {
  const r = await supabase.from("legal_content_variant").update({ legal_validity_status: "verified_legal_grade", verified_by: session?.user?.id || null, verified_at: new Date().toISOString() }).eq("node_id", nodeId).eq("language_code", lang).select("node_id");
  if (r.error) return toast(jcErrMsg(r.error), true);
  // A policy-blocked update returns no error, just zero affected rows — same class of
  // false-success bug fixed in Phase 0 (Permissions) and in saveGrade/crsToggleCourseStatus.
  if (!r.data || !r.data.length) return toast("Nothing was saved — you may not have moderation permission for this item.", true);
  toast("Marked filing-grade."); loadModQueue();
}
async function modqRejectLib(nodeId, lang) {
  const r = await supabase.from("legal_content_variant").update({ legal_validity_status: "rejected" }).eq("node_id", nodeId).eq("language_code", lang).select("node_id");
  if (r.error) return toast(jcErrMsg(r.error), true);
  if (!r.data || !r.data.length) return toast("Nothing was saved — you may not have moderation permission for this item.", true);
  toast("Rejected."); loadModQueue();
}
async function modqApproveReview(id) {
  const r = await supabase.from("course_reviews").update({ status: "visible" }).eq("id", id).select("id");
  if (r.error) return toast(jcErrMsg(r.error), true);
  if (!r.data || !r.data.length) return toast("Nothing was saved — you may not have moderation permission for this review.", true);
  toast("Review approved."); loadModQueue();
}
async function modqRejectReview(id) {
  const r = await supabase.from("course_reviews").update({ status: "hidden" }).eq("id", id).select("id");
  if (r.error) return toast(jcErrMsg(r.error), true);
  if (!r.data || !r.data.length) return toast("Nothing was saved — you may not have moderation permission for this review.", true);
  toast("Review hidden."); loadModQueue();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act;
  if (act === "modq-approve-lib") modqApproveLib(b.dataset.node, b.dataset.lang);
  else if (act === "modq-reject-lib") modqRejectLib(b.dataset.node, b.dataset.lang);
  else if (act === "modq-approve-review") modqApproveReview(b.dataset.id);
  else if (act === "modq-reject-review") modqRejectReview(b.dataset.id);
});

// ---- AI Ingestion Hub -------------------------------------------------------
function initIngestHub() { loadIngestHistory(); }
async function loadIngestHistory() {
  const box = $("#ingest-history"); if (!box) return;
  const { data, error } = await supabase.from("ai_ingestions").select("id, raw_text, status, summary:parsed_json->>summary, created_at").order("created_at", { ascending: false }).limit(20);
  if (error) { box.innerHTML = dim("Cannot load history: " + jcErrMsg(error)); return; }
  box.innerHTML = data.length ? data.map(x => `<div class="list-row"><div class="main"><div class="t">${esc(x.summary || x.raw_text.slice(0,80))}</div><div class="d">${fmtDate(x.created_at)} · ${esc(x.status)}</div></div></div>`).join("") : `<div class="empty-box">No notes ingested yet.</div>`;
}
let ingestParsed = null;
async function ingestParse() {
  const text = val("ingest-text"); const msg = $("#ingest-msg");
  if (!text) { if (msg) msg.textContent = "Paste or dictate a note first."; return; }
  if (msg) msg.textContent = "Parsing…";
  const { data: caseRows } = await supabase.from("cases").select("id, title, ref_number").order("created_at", { ascending: false }).limit(200);
  let json;
  try {
    const r = await fetch("/api/ingest-notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: text, existingCases: caseRows || [] }) });
    json = await r.json();
    if (!r.ok) throw new Error(json.error || "Parse failed");
  } catch (e) { if (msg) msg.textContent = e.message; return; }
  if (msg) msg.textContent = "";
  ingestParsed = json.parsed;
  const insR = await supabase.from("ai_ingestions").insert({ raw_text: text, status: "parsed", parsed_json: ingestParsed, created_by: session?.user?.id || null }).select("id").single();
  ingestRowId = insR.error ? null : insR.data?.id || null;
  renderIngestResult(caseRows || []);
  loadIngestHistory();
}
let ingestRowId = null;
function renderIngestResult(caseRows) {
  const box = $("#ingest-result"); if (!box || !ingestParsed) return;
  const p = ingestParsed;
  const caseLine = p.matched_case_id
    ? `Matched existing case: <b>${esc((caseRows.find(c => c.id === p.matched_case_id) || {}).title || "")}</b>`
    : p.new_case ? `New case will be created: <b>${esc(p.new_case.title)}</b>` : `No case identified.`;
  const hearingsHtml = p.hearings.length ? p.hearings.map(h => `<div class="d">• ${fmtDateTime(h.hearing_date, h.hearing_time)}${h.purpose ? " — " + esc(h.purpose) : ""}</div>`).join("") : `<div class="d">No hearing date mentioned.</div>`;
  const partiesHtml = p.parties.length ? p.parties.map(x => `<div class="d">• ${esc(x.name)}${x.party_role ? " (" + esc(x.party_role) + ")" : ""}</div>`).join("") : `<div class="d">No parties mentioned.</div>`;
  box.innerHTML = `<div class="card">
    <div class="fc-head"><h3 style="margin:0">Review before applying</h3></div>
    <p>${esc(p.summary)}</p>
    <div style="margin:10px 0">${caseLine}</div>
    <div><b>Hearings</b></div>${hearingsHtml}
    <div style="margin-top:8px"><b>Parties</b></div>${partiesHtml}
    <div class="form-actions" style="margin-top:14px"><button class="btn btn-primary btn-sm" id="ingest-apply-btn" data-act="ingest-apply">Apply <span class="ur-label">لاگو کریں</span></button> <button class="btn btn-sm" data-act="ingest-discard">Discard <span class="ur-label">رد کریں</span></button></div>
  </div>`;
}
async function ingestApply() {
  if (!ingestParsed) return;
  const btn = $("#ingest-apply-btn");
  if (btn) { if (btn.disabled) return; btn.disabled = true; btn.textContent = "Applying…"; }
  const p = ingestParsed;
  let caseId = p.matched_case_id;
  try {
    if (!caseId && p.new_case) {
      const r = await supabase.from("cases").insert({ title: p.new_case.title, ref_number: p.new_case.ref_number, case_type: p.new_case.case_type, court: p.new_case.court, status: "open" }).select("id").single();
      if (r.error) throw r.error;
      caseId = r.data.id;
    }
    if (caseId) {
      for (const h of p.hearings) {
        const r = await supabase.from("case_hearings").insert({ case_id: caseId, hearing_date: h.hearing_date, hearing_time: h.hearing_time, purpose: h.purpose, proceedings: h.proceedings, next_hearing_date: h.next_hearing_date });
        if (r.error) throw r.error;
      }
      for (const party of p.parties) {
        const r = await supabase.from("case_parties").insert({ case_id: caseId, name: party.name, party_role: party.party_role || "other", contact: party.contact });
        if (r.error) throw r.error;
      }
    }
    const upd = ingestRowId
      ? await supabase.from("ai_ingestions").update({ status: "applied", applied_case_id: caseId }).eq("id", ingestRowId)
      : await supabase.from("ai_ingestions").update({ status: "applied", applied_case_id: caseId }).eq("parsed_json->>summary", p.summary);
    if (upd.error) throw upd.error;
    toast("Applied to case, schedule and parties.");
  } catch (e) { toast(jcErrMsg(e), true); if (btn) { btn.disabled = false; btn.textContent = "Apply"; } return; }
  ingestParsed = null; ingestRowId = null; $("#ingest-result").innerHTML = ""; $("#ingest-text").value = "";
  loadIngestHistory();
}

document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-act='toggle-party-form']")) { const f = $("#party-form"); const willShow = f.style.display === "none"; if (!willShow) resetPartyForm(); f.style.display = willShow ? "" : "none"; return; }
  if (e.target.closest("[data-act='dir-save-party']")) { savePartyDirectory(); return; }
  const pcases = e.target.closest("[data-party-cases]");
  if (pcases) { togglePartyCases(pcases.dataset.partyCases); return; }
  const pedit = e.target.closest("[data-party-edit]");
  if (pedit) { editPartyDirectory(pedit.dataset.partyEdit); return; }
  const pdel = e.target.closest("[data-party-del]");
  if (pdel) { if (await confirmModal("Delete this party?", "This removes them from the directory (their history on individual cases is kept).")) { const r = await supabase.from("parties").delete().eq("id", pdel.dataset.partyDel); if (r.error) toast(jcErrMsg(r.error), true); else loadParties(); } return; }
  if (e.target.closest("[data-act='sched-today']")) { scheduleDate = new Date().toISOString().slice(0,10); $("#sched-date").value = scheduleDate; loadSchedule(); return; }
  if (e.target.closest("[data-act='sched-prev']")) { const d = new Date(scheduleDate); d.setDate(d.getDate()-1); scheduleDate = d.toISOString().slice(0,10); $("#sched-date").value = scheduleDate; loadSchedule(); return; }
  if (e.target.closest("[data-act='sched-next']")) { const d = new Date(scheduleDate); d.setDate(d.getDate()+1); scheduleDate = d.toISOString().slice(0,10); $("#sched-date").value = scheduleDate; loadSchedule(); return; }
  if (e.target.closest("[data-act='ingest-parse']")) { ingestParse(); return; }
  if (e.target.closest("[data-act='ingest-apply']")) { ingestApply(); return; }
  if (e.target.closest("[data-act='ingest-discard']")) { ingestParsed = null; $("#ingest-result").innerHTML = ""; return; }
});
document.addEventListener("input", (e) => { if (e.target.id === "party-search") renderPartyDirectory(); });
document.addEventListener("change", (e) => { if (e.target.id === "party-filter-type") renderPartyDirectory(); });
document.addEventListener("change", (e) => {
  if (e.target.id === "sched-date") { scheduleDate = e.target.value; loadSchedule(); }
  if (e.target.id === "pt-pick" && e.target.value) {
    const picked = allParties.find(p => p.id === e.target.value);
    if (picked) { const nm = $("#pt-name"), ct = $("#pt-contact"); if (nm) nm.value = picked.full_name; if (ct && !ct.value) ct.value = picked.phone || picked.email || ""; }
  }
});

// ---- Realtime: live mobile sync ---------------------------------------------
// A change made on any device (phone, laptop, another lawyer's session) is pushed here
// instantly over the same Supabase project — so the Daily Schedule, Cases list and
// Parties directory stay in sync across devices without anyone refreshing.
function initRealtimeSync() {
  supabase.channel("firm-live-sync")
    .on("postgres_changes", { event: "*", schema: "public", table: "case_hearings" }, () => { if ($("#pn-schedule")?.style.display !== "none") loadSchedule(); if ($("#pn-cases")?.style.display !== "none") loadCases(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "cases" }, () => { if ($("#pn-cases")?.style.display !== "none") loadCases(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "parties" }, () => { if ($("#pn-parties")?.style.display !== "none") loadParties(); })
    .subscribe();

  supabase.channel("notif-live-sync")
    .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => { loadNotifications(); if ((window.JC_CURRENT_PANEL || "overview") === "overview") loadOverviewSummary(); })
    .subscribe();

  generateDueNotifications().then(loadNotifications);
  setInterval(() => generateDueNotifications().then(loadNotifications), 5 * 60 * 1000);
}

// ---- Public courses live sync (no login required) ----------------------------
// Unlike initRealtimeSync() above, this runs for every visitor — signed in or not —
// because the public Courses pages (#courses-public and every #track/<key> page) read
// directly off the `courses` table via RLS's public "published" policy. Without this,
// an admin publishing/editing/unpublishing a course would only show up for visitors who
// happened to reload; this keeps whichever course view is currently on screen in sync
// with Supabase the moment the underlying row changes, same guarantee the Admin side
// already has for cases/hearings/parties.
let __publicCoursesSyncStarted = false;
function initPublicCoursesSync() {
  if (__publicCoursesSyncStarted) return;
  __publicCoursesSyncStarted = true;
  supabase.channel("public-courses-sync")
    .on("postgres_changes", { event: "*", schema: "public", table: "courses" }, () => {
      // Invalidate the per-track cache so the next tab view (or this one, if already
      // open) re-fetches instead of serving stale data from before the change.
      Object.keys(_trkCoursesCache).forEach(k => delete _trkCoursesCache[k]);
      const h = location.hash.slice(1);
      if (h === "courses-public") renderPublicCourses("course");
      else if (h.startsWith("courses-public/")) renderPublicCourses(h.slice(15));
      if (h.startsWith("track/")) trkShow(h.slice(6));
    })
    .subscribe();
}

const CRUMBS = { overview: "Overview", adminoverview: "Admin Overview", reportslog: "Reports & Activity Logs", profilemgmt: "Profile Management", coursebatchmgmt: "Course & Batch Management", cases: "My Cases", succession: "Succession / Inheritance", parties: "Parties", schedule: "Daily Schedule", ingest: "AI Ingestion Hub", tasks: "Tasks", notes: "Notes", drafting: "Drafting Studio", useraccess: "User & Access Management", admin: "Legal Content", applications: "Applications", moot: "Moot Memorial (Prototype)", library: "Legal Library", site: "Site Settings", myid: "My Profile", mycourses: "My Courses", studentids: "Student IDs", idverify: "Identity Verifications", instapprove: "Institution Approvals", certmgr: "Teaching Hub — Certificates", coursehub: "Teaching Hub — Courses", traininghub: "Teaching Hub — Trainings", workshophub: "Teaching Hub — Workshops", webinars: "Teaching Hub — Webinars & Sessions", attendance: "Teaching Hub — Attendance", assignments: "Teaching Hub — Assignments", results: "Teaching Hub — Results", courses: "Courses", mycase: "My Case", batches: "My Batches", modqueue: "Moderation Queue", apptemplates: "Application Templates", coursenotes: "Teaching Hub — Course Notes", admincontrol: "Admin Control", studentcontrol: "Student Control", teachercontrol: "Teacher Control", lawyercontrol: "Lawyer Control", clientcontrol: "Client Control", staffcontrol: "Staff Control", coordinatorcontrol: "Coordinator Control", moderatorcontrol: "Moderator Control", attendeecontrol: "Attendee Control", teachercoursenotes: "Course Notes Management", publications: "Publications", jlsccontent: "JLSC Governance Control", jlscaccounts: "JLSC Accounts & Documents", jlscportal: "My JLSC Portal" };
// The three drafting-related panels now share one sidebar entry (see the Phase 1 comments
// near #studio-subtabs and the sidebar nav above) — this is the list setPanel() uses to
// decide when to show that shared tab row and which tab to highlight.
const STUDIO_SUBPANELS = ["drafting", "applications", "moot"];
// Teaching Hub tabs, in the agreed display order: Courses, Trainings, Workshops,
// Webinars & Sessions, Assignments, Results, Course Notes — all share one sidebar
// entry ("webinars" stays the group's canonical/permission key, same role array
// entry as before, so this reorder changes nothing about who can see the group).
// #hub-subtabs lets you switch between them.
const HUB_SUBPANELS = ["mycourses", "coursehub", "traininghub", "workshophub", "webinars", "attendance", "assignments", "results", "coursenotes", "certmgr"];
// Every real panel name (excl. "overview", which has no pn-* container — see jcApplyRoleSidebar
// notes). Single source of truth for the toggle loop below AND for hash/role validation, so the
// two can't drift apart the way the old inline array risked.
const ALL_PANELS = ["cases","succession","parties","schedule","ingest","tasks","notes","drafting","useraccess","admin","applications","moot","library","site","myid","mycourses","studentids","idverify","instapprove","certmgr","coursehub","traininghub","workshophub","webinars","attendance","assignments","results","courses","mycase","batches","modqueue","apptemplates","coursenotes","admincontrol","studentcontrol","teachercontrol","lawyercontrol","clientcontrol","staffcontrol","coordinatorcontrol","moderatorcontrol","attendeecontrol","adminoverview","reportslog","profilemgmt","coursebatchmgmt","teachercoursenotes","publications","jlsccontent","jlscaccounts","jlscportal"];
// A sub-tab (applications/moot/results) is gated the same way its parent group's sidebar
// link is gated (drafting / webinars) — same rule jcApplyRoleSidebar already applies to the
// single link that represents the whole group, now extended to direct/console-level opens.
function jcEffectivePanelKey(name) {
  if (STUDIO_SUBPANELS.includes(name)) return "drafting";
  if (HUB_SUBPANELS.includes(name)) return "webinars";
  return name;
}
// Centralized authorization check for setPanel(): mirrors jcApplyRoleSidebar's three checks
// (role array, platform-wide feature_visibility, staff-gated permission) so that opening a
// panel directly — via a stale link, a deep link, or the console — is held to the same rule
// as whether its sidebar link would be shown. This is still a client-side/UI-level check only;
// real enforcement is Supabase RLS on each table/RPC, which this cannot see or guarantee.
function jcIsPanelAllowed(name) {
  if (name === "overview") return true;
  const role = window.JC_CURRENT_ROLE;
  if (role === "admin") return true; // admin bypasses, same as jcApplyRoleSidebar
  if (!role) return false;
  const roleKey = jcEffectivePanelKey(name);
  const allowed = JC_ROLE_PANELS[role] || JC_ROLE_PANELS.student;
  if (!allowed.includes(roleKey)) return false;
  // Use the SPECIFIC sub-tab's own flag (Court Drafting / Applications / Moot Memorial
  // each toggle independently now), not the group's — falls back to the group key's
  // flag for every other panel, same as before.
  const fk = PANEL_FEATURE_KEY[name] || PANEL_FEATURE_KEY[roleKey];
  if (fk && window.JC_FEATURE_VIS && window.JC_FEATURE_VIS[fk] === false) return false;
  const isStaffLike = ["staff", "coordinator", "moderator"].includes(role);
  // Bug fix: this must check the SPECIFIC panel (name) against STAFF_GATED_PANELS, not
  // the group key (roleKey) — "assignments"/"results"/"coursenotes" etc. live inside the
  // "webinars" group for the allowed.includes() check above, but STAFF_GATED_PANELS lists
  // their own specific names (e.g. "assignments"), which never equalled roleKey="webinars".
  // That meant a direct/deep-link open of e.g. "assignments" skipped the can_view
  // default-deny check entirely, even though jcApplyRoleSidebar()'s sidebar-link loop
  // (which has no standalone link for these sub-tabs) never hit this branch either way.
  if (isStaffLike && STAFF_GATED_PANELS.includes(name)) {
    if (!(window.JC_STAFF_PERMS && window.JC_STAFF_PERMS[fk])) return false;
  }
  // Mirror jcApplyRoleSidebar's pending-verification gate for direct/deep-link opens.
  const pendingGated = (!window.JC_IS_VERIFIED && PENDING_GATED_PANELS[role]) || [];
  if (pendingGated.includes(roleKey)) return false;
  return true;
}
// setPanel(name) is the public entry point used by every existing call site (sidebar clicks,
// notification jumps, admin shortcut buttons, sub-tabs) — its signature is unchanged. It now
// (a) validates the requested panel against role/feature rules, falling back to "overview" if
// invalid or unauthorized, and (b) reflects the result in location.hash (#dashboard or
// #dashboard/<panel>) so Back/Forward, refresh and direct links all work. If the hash already
// equals the target (i.e. this call originated FROM a hashchange via route()), it renders
// directly instead of reassigning the hash — this is what prevents a hashchange → route() →
// setPanel() → hashchange loop.
function setPanel(name) {
  const known = name === "overview" || ALL_PANELS.includes(name);
  const target = (known && jcIsPanelAllowed(name)) ? name : "overview";
  const newPath = target === "overview" ? "/dashboard" : ("/dashboard/" + target);
  const currentPath = location.pathname.replace(/\/+$/, "") || "/";
  if (currentPath === newPath && !location.hash) renderPanel(target);
  else jcNavigate(newPath);
}
function renderPanel(name) {
  window.JC_CURRENT_PANEL = name;
  document.querySelectorAll("#content .jc-ov").forEach(el => el.style.display = name === "overview" ? "" : "none");
  ALL_PANELS.forEach(p => { const el = $("#pn-"+p); if (el) el.style.display = name === p ? "" : "none"; });
  document.querySelectorAll("#app-navigation .side-link").forEach(a => a?.classList?.toggle("active", a.dataset.panel === name || (STUDIO_SUBPANELS.includes(name) && a.dataset.panel === "drafting") || (HUB_SUBPANELS.includes(name) && a.dataset.panel === "webinars")));
  const crumb = $("#tb-crumb"); if (crumb) crumb.textContent = CRUMBS[name] || "Overview";

  const subtabs = $("#studio-subtabs");
  if (subtabs) {
    subtabs.style.display = STUDIO_SUBPANELS.includes(name) ? "flex" : "none";
    subtabs.querySelectorAll("[data-studio-tab]").forEach(btn => {
      btn?.classList?.toggle("active", btn.dataset.studioTab === name);
      // Hide a sub-tab button individually if Admin has turned its own flag off for
      // this role (Court Drafting / Applications / Moot Memorial each toggle on their
      // own now) — admin still sees all three, same bypass as everywhere else.
      const subFk = DRAFTING_SUBFEATURE_KEYS[btn.dataset.studioTab];
      const role = window.JC_CURRENT_ROLE;
      const subOn = role === "admin" || !subFk || !(window.JC_FEATURE_VIS && window.JC_FEATURE_VIS[subFk] === false);
      btn.style.display = subOn ? "" : "none";
    });
  }
  const hubSubtabs = $("#hub-subtabs");
  if (hubSubtabs) {
    hubSubtabs.style.display = HUB_SUBPANELS.includes(name) ? "flex" : "none";
    hubSubtabs.querySelectorAll("[data-hub-tab]").forEach(btn => {
      btn?.classList?.toggle("active", btn.dataset.hubTab === name);
      // Stage 4: hide a Teaching Hub sub-tab individually if Admin has turned its own
      // flag off for this role — same pattern as the #studio-subtabs loop above.
      // "mycourses" has no entry in HUB_SUBFEATURE_KEYS and so always stays on.
      const subFk = HUB_SUBFEATURE_KEYS[btn.dataset.hubTab];
      const role = window.JC_CURRENT_ROLE;
      const subOn = role === "admin" || !subFk || !(window.JC_FEATURE_VIS && window.JC_FEATURE_VIS[subFk] === false);
      btn.style.display = subOn ? "" : "none";
    });
  }

  if (name === "cases") loadCases(); else if (name === "succession") loadSuccessionCases(); else if (name === "useraccess") initUserAccess(); else if (name === "parties") loadParties(); else if (name === "schedule") loadSchedule(); else if (name === "ingest") initIngestHub(); else if (name === "tasks") loadTasks(); else if (name === "notes") loadNotes(); else if (name === "drafting") initDrafting(); else if (name === "admin") initAdmin(); else if (name === "jlsccontent") initJlscGovernanceControl(); else if (name === "jlscaccounts") initJlscAdminAccounts(); else if (name === "jlscportal") initJlscMemberPortal(); else if (name === "applications") initApplications(); else if (name === "moot") initMoot(); else if (name === "library") initLibrary(); else if (name === "site") initSiteSettingsAdmin(); else if (name === "myid") initMyId(); else if (name === "mycourses") initMyCourses(); else if (name === "studentids") initStudentIdsAdmin(); else if (name === "idverify") initIdentityVerificationsAdmin(); else if (name === "instapprove") initInstitutionApprovalsAdmin(); else if (name === "certmgr") openCertificatesHub(); else if (name === "coursehub") loadHubFormatCourses("course", "course"); else if (name === "traininghub") loadHubFormatCourses("training", "training"); else if (name === "workshophub") loadHubFormatCourses("workshop", "workshop"); else if (name === "webinars") initWebinars(); else if (name === "attendance") initAttendanceHub(); else if (name === "assignments") initAssignmentsHub(); else if (name === "results") loadResults(); else if (name === "courses") initCoursesAdmin(); else if (name === "mycase") loadMyCase(); else if (name === "batches") loadBatches(); else if (name === "modqueue") loadModQueue(); else if (name === "apptemplates") { initAppTemplatesAdmin(); initWordTemplatesAdmin(); } else if (name === "coursenotes") loadCourseNotesHub(); else if (name === "teachercoursenotes") initTeacherCourseNotes(); else if (ROLE_CONTROL_META.some(m => m.panel === name)) initRoleControlPanel(name); else if (name === "adminoverview") initAdminOverview(); else if (name === "reportslog") initReportsLog(); else if (name === "profilemgmt") initProfileMgmt(); else if (name === "coursebatchmgmt") initCourseBatchMgmt(); else if (name === "publications") initPublications(); else loadStats();
  try { closeAppNav(); } catch (_) {}
  try { expandNavGroupForPanel(name); } catch (_) {}
}

// ======== Collapsible sidebar nav groups ========
// Moved to /scripts/nav-groups.js (loaded as its own <script type="module"> in
// index.html) — fully self-contained, zero Supabase calls, zero references
// from anywhere else in this file, so it was safe to split out as-is.

// ======== Student ID cards & Certificates ========
// Branding (logo, CEO signature, official seal) comes from site_settings, already managed
// in Site Settings — nothing new to upload elsewhere. QR encodes a public, no-login verify link.
let SID_BRANDING = null;
async function getBranding() {
  if (SID_BRANDING) return SID_BRANDING;
  const { data } = await supabase.from("site_settings").select("logo_url, ceo_signature_url, official_seal_url, site_title, student_id_card_layout, certificate_layout").eq("id", 1).maybeSingle();
  SID_BRANDING = data || {};
  return SID_BRANDING;
}
function verifyUrl(token) { return JC_PUBLIC_ORIGIN + "/verify?id=" + encodeURIComponent(token); }
function renderQrInto(el, text, size) {
  if (!el) return;
  el.innerHTML = "";
  const s = size || 64;
  if (window.QRCode) { new QRCode(el, { text, width: s, height: s, correctLevel: QRCode.CorrectLevel.M }); }
  else { el.textContent = "QR unavailable"; }
}
// Print the already-rendered card/certificate (QR included) in its own window, so
// the printed/PDF output is pixel-identical to what's on screen — no separate print
// stylesheet to keep in sync, and the QR position never shifts between the three.
function jcPrintCard(btn) {
  const scope = btn.parentElement && btn.parentElement.parentElement;
  const card = scope && (scope.querySelector(".id-card") || scope.querySelector(".cert-sheet"));
  if (!card) { window.print(); return; }
  const w = window.open("", "_blank", "width=820,height=640");
  if (!w) { window.print(); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(document.title)}</title>
    <style>
      body{margin:0;padding:28px;display:flex;justify-content:center;background:#fff}
      .id-card,.id-card *,.cert-sheet,.cert-sheet *{ -webkit-print-color-adjust:exact; print-color-adjust:exact; color-adjust:exact }
      @media print{ body{padding:0} }
    </style></head><body>${card.outerHTML}</body></html>`);
  w.document.close();
  w.onload = () => { w.focus(); w.print(); };
}

// Default layout = the approved design (navy header, gold accent, centered logo).
// Admin can override navy/gold/logo_position live from Site Settings → Student ID
// Card layout (site_settings.student_id_card_layout); this is just the fallback
// when that column is empty, so the card never breaks if settings are missing.
const JC_IDCARD_LAYOUT_DEFAULT = { navy: "#102A52", gold: "#C9A24B", logo_position: "center", logo_height: 38, logo_max_width: 150 };
function jcLogoHeight(value, fallback) { const n = Number(value); return Number.isFinite(n) ? Math.max(20, Math.min(100, n)) : fallback; }
function jcLogoWidth(value, fallback) { const n = Number(value); return Number.isFinite(n) ? Math.max(60, Math.min(320, n)) : fallback; }
function jcIdCardLayout(branding) {
  const l = (branding && branding.student_id_card_layout) || {};
  return {
    navy: l.navy || JC_IDCARD_LAYOUT_DEFAULT.navy,
    gold: l.gold || JC_IDCARD_LAYOUT_DEFAULT.gold,
    logo_position: l.logo_position === "left" ? "left" : "center",
    logo_height: jcLogoHeight(l.logo_height, JC_IDCARD_LAYOUT_DEFAULT.logo_height),
    logo_max_width: jcLogoWidth(l.logo_max_width, JC_IDCARD_LAYOUT_DEFAULT.logo_max_width),
  };
}
function cardHtml(rec, branding, photoUrl) {
  const typeLabel = { llb_student: "LL.B Student", judiciary_prep: "Judiciary Prep", verified_lawyer: "Verified Lawyer", teacher_staff: "Teacher / Staff", individual: "Individual / General Member" }[rec.card_type] || rec.card_type;
  const isLawyerCard = rec.card_type === "verified_lawyer";
  const cardKindLabel = isLawyerCard ? "Lawyer Card" : "Student Card";
  const L = jcIdCardLayout(branding);
  const logoMark = branding.logo_url
    ? `<img src="${esc(branding.logo_url)}" style="height:${L.logo_height}px;max-width:${L.logo_max_width}px;width:auto;display:block;object-fit:contain;background:transparent">`
    : `<div style="width:30px;height:30px;border-radius:8px;background:${esc(L.gold)};display:flex;align-items:center;justify-content:center;font-weight:800;color:${esc(L.navy)};font-size:15px">${esc((branding.site_title || "J").trim()[0] || "J")}</div>`;
  const headerInner = `
       <div style="display:flex;align-items:center;gap:10px">
         ${logoMark}
         <span style="color:#FFFFFF;font-weight:700;font-size:17px;letter-spacing:.02em">${esc(branding.site_title || "JurisCraft AI")}</span>
       </div>
       <span style="color:#D7C796;font-size:10px;font-weight:600;letter-spacing:.14em;text-transform:uppercase">${esc(cardKindLabel)}</span>`;
  const headerHtml = L.logo_position === "center"
    ? `<div style="background:${esc(L.navy)};padding:14px 20px 12px;display:flex;flex-direction:column;align-items:center;gap:4px">
         <div style="display:flex;align-items:center;gap:8px">${logoMark}<span style="color:#FFFFFF;font-weight:700;font-size:17px;letter-spacing:.02em">${esc(branding.site_title || "JurisCraft AI")}</span></div>
         <span style="color:#D7C796;font-size:10px;font-weight:600;letter-spacing:.14em;text-transform:uppercase">${esc(cardKindLabel)}</span>
       </div>`
    : `<div style="background:${esc(L.navy)};padding:10px 14px;display:flex;align-items:center;justify-content:space-between">${headerInner}</div>`;
  return `
   <div class="id-card" style="width:100%;max-width:400px;aspect-ratio:1.586/1;margin:0 auto;border-radius:14px;border:1px solid var(--border);background:#FFFFFF;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.08);display:flex;flex-direction:column">
     ${headerHtml}
     <div style="height:3px;background:${esc(L.gold)};flex:0 0 auto"></div>
     <div style="padding:10px 14px;display:flex;gap:10px;flex:1 1 auto;min-height:0">
       <img src="${esc(photoUrl || "")}" onerror="this.style.visibility='hidden'" style="width:54px;height:66px;object-fit:cover;border-radius:6px;background:#EEF1F6;border:1px solid var(--border);flex:0 0 auto">
       <div style="flex:1;min-width:0">
         <div style="font-weight:700;font-size:13.5px;color:${esc(L.navy)}">${esc(rec.name || "")}</div>
         <div style="font-size:10.5px;color:${esc(L.gold)};text-transform:uppercase;letter-spacing:.04em;font-weight:600">${esc(typeLabel)}</div>
         <div style="font-size:11px;margin-top:4px">ID: <strong style="color:${esc(L.navy)}">${esc(rec.id_number)}</strong></div>
         ${isLawyerCard
           ? `<div style="font-size:10px;color:var(--muted)">${esc(rec.lawyer_bar_council || "Bar Council")}${rec.lawyer_enrollment_no ? " · " + esc(rec.lawyer_enrollment_no) : ""}</div>`
           : `<div style="font-size:10px;color:var(--muted)">Valid until ${rec.valid_until ? new Date(rec.valid_until).toLocaleDateString() : "—"}</div>`}
       </div>
       <div style="flex:0 0 auto;width:60px;display:flex;flex-direction:column;align-items:center;gap:3px">
         <div style="width:52px;height:52px;background:#FFFFFF;border:1px solid var(--border);border-radius:7px;display:flex;align-items:center;justify-content:center;padding:4px">
           <div id="qr-${esc(rec.id)}" style="width:100%;height:100%"></div>
         </div>
         <span style="font-size:6.5px;color:var(--muted);letter-spacing:.03em;text-align:center">SCAN TO VERIFY</span>
       </div>
     </div>
     <div style="height:1px;background:var(--border);margin:0 14px;flex:0 0 auto"></div>
     <div style="display:flex;justify-content:space-between;align-items:flex-end;padding:6px 14px 4px;font-size:9px;color:var(--muted);flex:0 0 auto">
       <div style="text-align:center">${branding.ceo_signature_url ? `<img src="${esc(branding.ceo_signature_url)}" style="height:20px;object-fit:contain">` : "<div style='height:20px'></div>"}<div>Director / CEO</div></div>
       <div style="text-align:center">${branding.official_seal_url ? `<img src="${esc(branding.official_seal_url)}" style="height:32px;object-fit:contain">` : ""}<div>Official Seal</div></div>
     </div>
     <div style="padding:0 14px 6px;text-align:center;flex:0 0 auto">
       <span style="font-size:7.5px;letter-spacing:.1em;color:var(--muted);font-weight:600">${isLawyerCard ? "OFFICIAL LAWYER IDENTIFICATION" : "OFFICIAL STUDENT IDENTIFICATION"}</span>
     </div>
   </div>`;
}
// Standard sizes used everywhere: ID card = CR80 ratio 1.586:1 (see cardHtml),
// Certificate = A4-landscape ratio 1.414:1. Both are fixed-ratio so they scale
// without stretching, and the QR sits in a fixed footer slot in both markups —
// the same markup is reused for screen, print and PDF so all three stay identical.
function certificateHtml(rec, branding) {
  const certLayout = branding.certificate_layout || {};
  const navy = certLayout.navy || "#102A52", gold = certLayout.gold || "#C9A24B";
  const certLogoHeight = jcLogoHeight(certLayout.logo_height, 34);
  const certLogoWidth = jcLogoWidth(certLayout.logo_max_width, 170);
  const logoMark = branding.logo_url
    ? `<img src="${esc(branding.logo_url)}" style="height:${certLogoHeight}px;max-width:${certLogoWidth}px;width:auto;display:block;object-fit:contain;background:transparent">`
    : `<div style="width:26px;height:26px;border-radius:6px;background:${gold};display:flex;align-items:center;justify-content:center;font-weight:800;color:${navy};font-size:13px;flex:0 0 auto">${esc((branding.site_title || "J").trim()[0] || "J")}</div>`;
  return `
   <div class="cert-sheet" style="width:100%;max-width:820px;aspect-ratio:1.414/1;margin:0 auto;border:2px solid ${gold};border-radius:10px;background:var(--surface);position:relative;overflow:hidden;display:flex;flex-direction:column">
     <div style="position:absolute;inset:8px;border:1px solid var(--border);border-radius:6px;pointer-events:none"></div>
     <div style="background:${navy};padding:14px 26px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex:0 0 auto">
       <div style="display:flex;align-items:center;gap:10px">
         ${logoMark}
         <div>
           <div style="color:#FFFFFF;font-weight:700;font-size:16px;letter-spacing:.02em">${esc(branding.site_title || "JurisCraft AI")}</div>
           <span style="color:#D7C796;font-size:9.5px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;display:block;margin-top:2px">Official Certificate</span>
         </div>
       </div>
       <div style="color:#D7C796;font-size:10px;text-align:right;font-weight:600;flex:0 0 auto">No. ${esc(rec.certificate_number)}<br>Issued ${rec.issued_at ? new Date(rec.issued_at).toLocaleDateString() : ""}</div>
     </div>
     <div style="padding:18px 40px 10px;text-align:center;flex:1 1 auto;display:flex;flex-direction:column;justify-content:center;min-height:0">
       ${rec.image_url ? `<img src="${esc(rec.image_url)}" style="max-width:150px;max-height:84px;object-fit:contain;margin:0 auto 10px;display:block;border-radius:6px">` : ""}
       <h1 style="font-family:'Source Serif 4',serif;font-size:25px;margin:2px 0 6px">${esc(rec.title)}</h1>
       ${rec.description ? `<p style="color:var(--muted);font-size:12px;margin:0 0 14px;max-width:480px;margin-left:auto;margin-right:auto">${esc(rec.description)}</p>` : ""}
       <p style="color:var(--muted);font-size:13px;margin:0">This is to certify that</p>
       <p style="font-size:22px;font-weight:700;margin:4px 0 4px;color:${navy}">${esc(rec.name || "")}</p>
       <p style="font-size:13.5px;color:var(--text);margin:0 0 10px">has successfully completed <strong>${esc(rec.title)}</strong></p>
       <p style="font-size:11px;color:var(--muted);margin:0">Verify at ${esc(JC_PUBLIC_ORIGIN + location.pathname)}#verify/${esc(rec.verify_token || "")}</p>
     </div>
     <div style="display:flex;justify-content:space-between;align-items:flex-end;padding:10px 40px 20px;gap:10px;flex:0 0 auto">
       <div style="text-align:center;flex:1;font-size:10.5px;color:var(--muted)">${branding.ceo_signature_url ? `<img src="${esc(branding.ceo_signature_url)}" style="height:30px;object-fit:contain">` : "<div style='height:30px'></div>"}<div style="border-top:1px solid var(--border);padding-top:3px;margin-top:4px">Director / CEO</div></div>
       <div style="width:68px;height:68px;border:1px solid var(--border);border-radius:8px;background:#fff;display:flex;align-items:center;justify-content:center;flex:0 0 auto">
         <div id="qr-cert-${esc(rec.id)}" style="width:56px;height:56px"></div>
       </div>
       <div style="text-align:center;flex:1;font-size:10.5px;color:var(--muted)">${branding.official_seal_url ? `<img src="${esc(branding.official_seal_url)}" style="height:46px;object-fit:contain">` : ""}<div>Official Seal</div></div>
     </div>
   </div>`;
}

// ---- Student-facing: My ID & Certificates ----
async function initMyId() {
  const user = session?.user; if (!user) return;
  const branding = await getBranding();
  const cardWrap = $("#myid-card-wrap");
  const { data: cards } = await supabase.from("student_ids").select("*").eq("user_id", user.id).in("status", ["active", "pending_approval"]).order("issued_at", { ascending: false }).limit(1);
  const card = (cards || []).find(c => c.status === "active") || null;
  const pendingCard = !card ? (cards || []).find(c => c.status === "pending_approval") : null;
  const { data: profile } = await supabase.from("profiles").select("full_name, avatar_url, whatsapp_number, cnic, member_id, fathers_name, student_id_number, default_event_category, role, institution_id, institution_pending_name, student_card_url, lawyer_bar_council, lawyer_enrollment_no").eq("id", user.id).maybeSingle();
  if ($("#pe-name")) $("#pe-name").value = profile?.full_name || "";
  if ($("#pe-whatsapp")) $("#pe-whatsapp").value = profile?.whatsapp_number || "";
  if ($("#pe-cnic")) $("#pe-cnic").value = profile?.cnic || "";
  if ($("#pe-fathers-name")) $("#pe-fathers-name").value = profile?.fathers_name || "";
  if ($("#pe-student-id")) $("#pe-student-id").value = profile?.student_id_number || "";
  if ($("#pe-event-category")) $("#pe-event-category").value = profile?.default_event_category || "";
  if (profile?.member_id && $("#pe-member-id-wrap")) { $("#pe-member-id-wrap").style.display = ""; $("#pe-member-id").textContent = profile.member_id; }
  const peStudentBlock = $("#pe-student-block");
  if (peStudentBlock) {
    const isStudent = profile?.role === "student";
    peStudentBlock.style.display = isStudent ? "" : "none";
    if (isStudent) {
      const instSearch = $("#pe-institution-search"), instId = $("#pe-institution-id"), instSel = $("#pe-institution-selected");
      if (profile?.institution_id) {
        const { data: inst } = await supabase.from("institutions").select("id,name").eq("id", profile.institution_id).maybeSingle();
        if (instId) instId.value = profile.institution_id;
        if (instSearch) instSearch.value = inst?.name || "";
        if (instSel && inst?.name) { instSel.textContent = "Selected: " + inst.name; instSel.style.display = ""; }
      } else if (profile?.institution_pending_name) {
        if (instSearch) instSearch.value = "";
        const grp = $("#pe-institution-new-group"), newInput = $("#pe-institution-new");
        if (grp) grp.style.display = "";
        if (newInput) newInput.value = profile.institution_pending_name;
      }
      const cardCur = $("#pe-student-card-current");
      if (cardCur) {
        cardCur.innerHTML = profile?.student_card_url
          ? `<a href="${esc(profile.student_card_url)}" target="_blank" rel="noopener">Current student card <span style="text-decoration:underline">(view)</span></a> — upload a new image below to replace it.`
          : "No student card on file yet.";
        cardCur.style.display = "";
      }
    }
  }
  // Opt-in public directory profile — role-specific standalone page, consent-gated
  // and admin-reviewed before publish (mirrors community_public_profiles for lawyer).
  const DIRECTORY_PROFILE_PAGE = { lawyer: "lawyer-profile.html", student: "student-profile.html", teacher: "teacher-profile.html", client: "client-profile.html" };
  const dirWrap = $("#pe-directory-link-wrap");
  if (dirWrap) {
    const dirPage = DIRECTORY_PROFILE_PAGE[profile?.role];
    const dirHiddenByAdmin = window.JC_FEATURE_VIS && window.JC_FEATURE_VIS["directory_profile"] === false;
    if (dirPage && !dirHiddenByAdmin) {
      dirWrap.style.display = "";
      dirWrap.innerHTML = `<div class="card form-card"><div class="fc-head"><h3>Public directory profile</h3></div><p class="panel-sub" style="margin:0 0 10px">Optional and off by default. You choose what to share; nothing publishes until an administrator reviews it.</p><a class="btn btn-ghost btn-sm" href="/${dirPage}" target="_blank" rel="noopener">Manage public directory profile →</a></div>`;
    } else {
      dirWrap.style.display = "none";
      dirWrap.innerHTML = "";
    }
  }
  try { await applyPublicSiteSettings(); } catch (e) {} // populates #pe-message-admin
  // Results and Certificates used to render here too — both moved to their own
  // Teaching Hub tabs (loadResults / openCertificatesHub), so My Profile is just
  // profile + ID card now.
  if (cardWrap) {
    if (pendingCard) { cardWrap.innerHTML = `<div class="state-msg" style="color:var(--warn)">Your ID Card (${esc(pendingCard.card_type)}) is under review by Admin — ID No. ${esc(pendingCard.id_number)}.</div>`; }
    else if (!card) { cardWrap.innerHTML = `<div class="state-msg">No active ID card yet — ask your administrator to issue one.</div>`; }
    else {
      const rec = { ...card, name: profile?.full_name, lawyer_bar_council: profile?.lawyer_bar_council, lawyer_enrollment_no: profile?.lawyer_enrollment_no };
      cardWrap.innerHTML = cardHtml(rec, branding, card.photo_url || profile?.avatar_url) + `<div style="margin-top:10px"><button class="btn btn-sm" onclick="jcPrintCard(this)">Print / Save as PDF</button></div>`;
      renderQrInto($("#qr-" + card.id), verifyUrl(card.verify_token));
    }
  }
}

// ---- Student-facing: My Courses panel entry point (separate from My Profile) ----
async function initMyCourses() {
  const user = session?.user;
  if (!user) {
    ["myid-courses-wrap", "myid-available-wrap", "myid-payment-wrap"].forEach(id => {
      const el = $("#" + id); if (el) el.innerHTML = `<div class="state-msg jc-state-error"><b>Your session has expired.</b><br><span>Please sign in again to view your courses.</span></div>`;
    });
    return;
  }
  loadMyCourses(user.id);
}
function jcCourseState(message, actionLabel, action) {
  return `<div class="state-msg jc-learning-state"><span>${esc(message)}</span>${action ? `<button class="btn btn-ghost btn-sm" type="button" onclick="${action}">${esc(actionLabel || "Try again")}</button>` : ""}</div>`;
}
function jcCourseFeeLabel(fee) {
  if (!fee || Number(fee.amount || 0) <= 0) return "Free";
  return `${esc(fee.currency || "PKR")} ${esc(Number(fee.amount).toLocaleString())}`;
}
function jcModuleAccessHtml(courseId, modulesByCourse, accessByModule) {
  const mods = modulesByCourse[courseId] || [];
  if (!mods.length) return jcCourseState("Modules will appear here when published.");
  return `<div class="jc-module-chips" aria-label="Module access">${mods.map((m, index) => {
    const r = accessByModule[m.id];
    const paid = String(r?.access_level || (Number(m.sort_order || 0) > 3 ? "paid" : "free")).toLowerCase() === "paid";
    return `<span class="tag jc-module-chip ${paid ? "jc-module-paid" : "jc-module-free"}" title="${paid ? "Enrollment required" : "Free module"}">${paid ? "Paid" : "Free"} · ${esc(m.title || `Module ${index + 1}`)}</span>`;
  }).join("")}</div>`;
}
const JC_PAYMENT_MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const JC_PAYMENT_RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
function jcPaymentStatusHtml(status, note) {
  const label = String(status || "unknown").replace(/_/g, " ");
  const cls = ["approved", "rejected", "pending"].includes(String(status)) ? String(status) : "unknown";
  return `<span class="jc-payment-status jc-payment-${cls}">${esc(label)}</span>${note ? `<span class="panel-sub" dir="auto">${esc(note)}</span>` : ""}`;
}
function jcPaymentFileError(file) {
  if (!file) return "Please choose a receipt image or PDF.";
  if (!JC_PAYMENT_RECEIPT_TYPES.includes(file.type)) return "Receipt must be JPG, PNG, WEBP, or PDF.";
  if (file.size > JC_PAYMENT_MAX_RECEIPT_BYTES) return "Receipt must be 10 MB or smaller.";
  return "";
}
async function jcLoadCourseWhatsApp(courseId, targetId) {
  const target = $("#" + targetId); if (!target) return;
  if (!session?.user) { target.innerHTML = `<span style="color:var(--danger)">Your session has expired. Please sign in again.</span>`; return; }
  target.textContent = "Loading…";
  const { data, error } = await supabase.rpc("jc_get_course_whatsapp", { p_course_id: courseId });
  const link = Array.isArray(data) ? data[0]?.whatsapp_group_link : data?.whatsapp_group_link;
  target.innerHTML = error ? `<span style="color:var(--danger)">${esc(jcErrMsg(error))}</span>` : link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Open course WhatsApp</a>` : `<span class="panel-sub">No WhatsApp link configured.</span>`;
}
async function jcOpenPayment(courseId) {
  const box = $("#jc-payment-" + courseId); if (!box) return;
  if (!session?.user) { box.style.display = ""; box.innerHTML = jcCourseState("Your session has expired. Please sign in again."); return; }
  box.style.display = box.style.display === "none" ? "" : "none";
  if (box.style.display === "none") return;
  box.innerHTML = `<div class="state-msg">Loading payment instructions…</div>`;
  const [instructionsR, feeR, pendingR] = await Promise.all([
    supabase.rpc("jc_get_manual_payment_instructions"),
    supabase.from("course_fees").select("amount,currency,discount_note").eq("course_id", courseId).eq("is_active", true).order("updated_at", { ascending: false }).limit(1),
    supabase.from("course_payment_requests").select("id,status,submitted_at").eq("user_id", session.user.id).eq("course_id", courseId).eq("status", "pending").order("submitted_at", { ascending: false }).limit(1)
  ]);
  if (instructionsR.error || feeR.error || pendingR.error) {
    const error = instructionsR.error || feeR.error || pendingR.error;
    box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="jcOpenPayment('${String(courseId).replace(/'/g, "\\'")}')">Try again</button></div>`;
    return;
  }
  const pending = pendingR.data?.[0];
  if (pending) {
    box.innerHTML = `<div class="jc-payment-state jc-payment-pending-box"><b>Payment request already submitted</b><div class="panel-sub">Your request is awaiting admin review. A receipt upload does not activate paid access.</div><div>${jcPaymentStatusHtml("pending")}</div><button class="btn btn-ghost btn-sm" type="button" onclick="loadMyCourses('${String(session.user.id).replace(/'/g, "\\'")}')">Refresh payment status</button></div>`;
    return;
  }
  const fee = feeR.data?.[0];
  if (!fee || Number(fee.amount || 0) <= 0) {
    box.innerHTML = `<div class="jc-payment-state"><b>This course has no active paid fee.</b><div class="panel-sub">Refresh the course list and use the free-enrollment action if the course is free.</div></div>`;
    return;
  }
  const { data: instructions, error } = instructionsR;
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const i = Array.isArray(instructions) ? instructions[0] : instructions;
  box.innerHTML = `<div class="card" style="padding:12px;border-color:var(--accent)">
    <b>Manual payment</b><div class="panel-sub" style="margin:4px 0 10px">Send <strong>${esc(fee.currency || "PKR")} ${esc(Number(fee.amount).toLocaleString())}</strong> using one of the supported methods, then upload your receipt. ${fee.discount_note ? esc(fee.discount_note) : ""}</div>
    <div style="font-size:12.5px;margin-bottom:8px"><b>Account:</b> ${esc(i?.account_title || "—")} · <b>Number:</b> ${esc(i?.account_number || "—")}<br><b>Methods:</b> ${esc((i?.supported_methods || []).join(", "))}</div>
    <div class="field-row" style="grid-template-columns:1fr 1fr">
      <div class="field-group"><label class="field-label">Payment method</label><select class="input" id="jc-pay-method-${courseId}">${(i?.supported_methods || ["sadapay","jazzcash","easypaisa"]).map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join("")}</select></div>
      <div class="field-group"><label class="field-label">Transaction reference *</label><input class="input" id="jc-pay-ref-${courseId}" placeholder="Receipt / transaction ID"></div>
    </div>
    <div class="field-group"><label class="field-label">Receipt image or PDF * <span class="panel-sub">JPG, PNG, WEBP, PDF · max 10 MB</span></label><input class="input" id="jc-pay-file-${courseId}" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"></div>
    <div class="form-actions"><button class="btn btn-primary btn-sm jc-payment-submit" type="button" onclick="jcSubmitCoursePayment('${courseId}')">Submit payment request</button><span id="jc-pay-msg-${courseId}" class="field-msg" role="status"></span></div>
  </div>`;
}
async function jcSubmitCoursePayment(courseId) {
  const user = session?.user;
  const msg = $("#jc-pay-msg-" + courseId);
  const box = $("#jc-payment-" + courseId);
  const submit = box?.querySelector(".jc-payment-submit");
  if (!user) { if (msg) msg.textContent = "Your session has expired. Please sign in again."; return; }
  if (submit?.dataset.submitting === "1") return;
  const file = $("#jc-pay-file-" + courseId)?.files?.[0];
  const ref = val("jc-pay-ref-" + courseId).trim();
  const method = $("#jc-pay-method-" + courseId)?.value;
  const methodOptions = [...($("#jc-pay-method-" + courseId)?.options || [])].map(o => o.value);
  const fileError = jcPaymentFileError(file);
  if (!method || !methodOptions.includes(method)) { if (msg) msg.textContent = "Please choose a supported payment method."; return; }
  if (!ref) { if (msg) msg.textContent = "Transaction reference is required."; return; }
  if (fileError) { if (msg) msg.textContent = fileError; return; }
  const { data: pending, error: pendingError } = await supabase.from("course_payment_requests").select("id").eq("user_id", user.id).eq("course_id", courseId).eq("status", "pending").limit(1);
  if (pendingError) { if (msg) msg.textContent = jcErrMsg(pendingError); return; }
  if (pending?.length) { if (msg) msg.textContent = "A payment request for this course is already pending."; return; }
  if (submit) { submit.dataset.submitting = "1"; submit.disabled = true; submit.textContent = "Uploading…"; }
  if (msg) msg.textContent = "Uploading receipt…";
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${user.id}/${Date.now()}-${safeName}`;
  const upload = await supabase.storage.from("course-payment-receipts").upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (upload.error) { if (submit) { submit.dataset.submitting = ""; submit.disabled = false; submit.textContent = "Submit payment request"; } if (msg) msg.textContent = "Receipt upload failed: " + jcErrMsg(upload.error); return; }
  const { error } = await supabase.rpc("jc_submit_course_payment", { p_course_id: courseId, p_payment_method: method, p_transaction_reference: ref, p_receipt_path: path });
  if (error) {
    await supabase.storage.from("course-payment-receipts").remove([path]);
    if (submit) { submit.dataset.submitting = ""; submit.disabled = false; submit.textContent = "Submit payment request"; }
    if (msg) msg.textContent = jcErrMsg(error);
    return;
  }
  if (box) box.innerHTML = `<div class="jc-payment-state jc-payment-success"><b>Payment request submitted</b><div class="panel-sub">Your receipt is private and the request is pending admin review. Paid access remains locked until approval.</div><div>${jcPaymentStatusHtml("pending")}</div><button class="btn btn-ghost btn-sm" type="button" onclick="loadMyCourses('${String(user.id).replace(/'/g, "\\'")}')">Refresh payment status</button></div>`;
  toast("Payment request submitted for review.");
  await loadMyCourses(user.id);
}
window.jcOpenPayment = jcOpenPayment; window.jcSubmitCoursePayment = jcSubmitCoursePayment;

// ---- Student-facing: My Courses (enrollments + progress) ----
async function loadMyCourses(userId) {
  const mineWrap = $("#myid-courses-wrap");
  const availWrap = $("#myid-available-wrap");
  if (!mineWrap && !availWrap) return;
  if (!session?.user || session.user.id !== userId) {
    if (mineWrap) mineWrap.innerHTML = jcCourseState("Your session has expired. Please sign in again.");
    if (availWrap) availWrap.innerHTML = jcCourseState("Your session has expired. Please sign in again.");
    return;
  }
  const { data: enrollments, error: eErr } = await supabase.from("student_enrollments")
    .select("id, status, enrolled_at, course_id, courses(id, title, title_ur, track)")
    .eq("user_id", userId).order("enrolled_at", { ascending: false });
  // format="course" only here — Trainings and Workshops now have their own
  // Teaching Hub tabs (loadHubFormatCourses), so this stays a plain "Courses" list
  // instead of a mixed bag of every format, which is what you were seeing before.
  const { data: allCourses } = await supabase.from("courses").select("id, title, title_ur, track, semester_number")
    .eq("status", "published").eq("format", "course").order("sort_order");
  const catalogIds = (allCourses || []).map(c => c.id);
  const [feeR, moduleR, accessR, paymentR] = await Promise.all([
    catalogIds.length ? supabase.from("course_fees").select("id,course_id,fee_type,amount,currency,discount_note,is_active").in("course_id", catalogIds).eq("is_active", true) : Promise.resolve({ data: [] }),
    catalogIds.length ? supabase.from("course_modules").select("id,course_id,title,title_ur,sort_order,status").in("course_id", catalogIds).eq("status", "published").order("sort_order") : Promise.resolve({ data: [] }),
    catalogIds.length ? supabase.from("course_access_rules").select("id,course_id,module_id,access_level,preview_enabled").in("course_id", catalogIds) : Promise.resolve({ data: [] }),
    supabase.from("course_payment_requests").select("id,course_id,status,amount,currency,payment_method,review_note,submitted_at").eq("user_id", userId).order("submitted_at", { ascending: false }),
  ]);
  const catalogError = eErr || feeR.error || moduleR.error || accessR.error || paymentR.error;
  if (catalogError) {
    const message = /jwt|token|session|auth/i.test(catalogError.message || "") ? "Your session has expired. Please sign in again." : "Courses could not be loaded right now.";
    const retry = `loadMyCourses('${String(userId).replace(/'/g, "\\'")}')`;
    if (mineWrap) mineWrap.innerHTML = jcCourseState(message, "Try again", retry);
    if (availWrap) availWrap.innerHTML = jcCourseState(message, "Try again", retry);
    const paymentWrap = $("#myid-payment-wrap");
    if (paymentWrap) paymentWrap.innerHTML = jcCourseState(message, "Try again", retry);
    return;
  }
  const feeByCourse = {};
  (feeR.data || []).forEach(f => { if (!feeByCourse[f.course_id] || Number(f.amount) > Number(feeByCourse[f.course_id].amount)) feeByCourse[f.course_id] = f; });
  const modulesByCourse = {};
  (moduleR.data || []).forEach(m => { (modulesByCourse[m.course_id] ||= []).push(m); });
  const accessByModule = {};
  (accessR.data || []).forEach(r => { accessByModule[r.module_id] = r; });
  const paymentByCourse = {};
  (paymentR.data || []).forEach(r => { if (!paymentByCourse[r.course_id] || r.status === "pending") paymentByCourse[r.course_id] = r; });
  const enrolledIds = new Set((enrollments || []).map(e => e.course_id));
  // Progress: lectures total vs completed, per enrolled course
  async function courseProgress(courseId) {
    const { data: units } = await supabase.from("course_units").select("id, course_modules!inner(course_id)").eq("course_modules.course_id", courseId);
    const unitIds = (units || []).map(u => u.id);
    if (!unitIds.length) return { total: 0, done: 0 };
    const { data: lectures } = await supabase.from("lectures").select("id").in("unit_id", unitIds);
    const lectureIds = (lectures || []).map(l => l.id);
    if (!lectureIds.length) return { total: 0, done: 0 };
    const { data: views } = await supabase.from("lecture_views").select("lecture_id").eq("user_id", userId).eq("completed", true).in("lecture_id", lectureIds);
    return { total: lectureIds.length, done: new Set((views || []).map(v => v.lecture_id)).size };
  }
  if (mineWrap) {
    if (eErr) { mineWrap.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(eErr))}</div>`; }
    else if (!enrollments || !enrollments.length) { mineWrap.innerHTML = `<div class="state-msg">You are not enrolled in any course yet — pick one below.</div>`; }
    else {
      const rows = await Promise.all(enrollments.map(async en => {
        const title = en.courses?.title || "—";
        const pct = (!en.course_id) ? null : await courseProgress(en.course_id);
        const pctNum = pct && pct.total ? Math.round((pct.done / pct.total) * 100) : 0;
        const statusColor = en.status === "completed" ? "var(--accent)" : "var(--muted)";
        return `<div class="card jc-course-card" id="jc-enrollment-${en.course_id}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
            <div class="jc-course-identity">
              <div class="jc-course-title">${esc(title)}</div>
              <div class="panel-sub jc-course-meta">
                <span style="color:${statusColor};font-weight:600;text-transform:capitalize">${en.status === "completed" ? "Completed" : esc(en.status)}</span>
                <span style="color:var(--faint)">·</span>
                <span>Enrolled ${en.enrolled_at ? new Date(en.enrolled_at).toLocaleDateString() : "—"}</span>
              </div>
            </div>
            ${en.status !== "completed" ? `<button class="btn btn-ghost btn-sm" onclick="jcMarkEnrollmentComplete('${en.id}')">Mark completed</button>` : ""}
          </div>
          ${pct && pct.total ? `<div class="jc-progress" role="progressbar" aria-valuenow="${pctNum}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pctNum}%"></span></div><div class="panel-sub jc-progress-label">${pct.done}/${pct.total} lectures completed (${pctNum}%)</div>` : jcCourseState("No lectures published yet for this course.")}
          ${jcModuleAccessHtml(en.course_id, modulesByCourse, accessByModule)}
          <div id="jc-wa-${en.course_id}" class="panel-sub" style="margin-top:8px"></div>
          <div class="jc-course-actions">
            <button class="btn btn-primary btn-sm" onclick="jcToggleCourseTimeline('${en.course_id}')">Open course content</button>
            <button class="btn btn-ghost btn-sm" onclick="jcToggleLectureList('${en.course_id}')">View lectures</button>
            <button class="btn btn-ghost btn-sm" onclick="jcToggleNotesList('${en.course_id}')">View notes</button>
            <button class="btn btn-ghost btn-sm" onclick="jcToggleQuizList('${en.course_id}')">View quizzes</button>
            <button class="btn btn-ghost btn-sm" onclick="jcLoadCourseWhatsApp('${en.course_id}','jc-wa-${en.course_id}')">WhatsApp access</button>
          </div>
          <div id="jc-timeline-${en.course_id}" style="display:none;margin-top:10px"></div>
          <div id="jc-lec-list-${en.course_id}" style="display:none;margin-top:8px"></div>
          <div id="jc-notes-list-${en.course_id}" style="display:none;margin-top:8px"></div>
          <div id="jc-quiz-list-${en.course_id}" style="display:none;margin-top:8px"></div>
        </div>`;
      }));
      mineWrap.innerHTML = rows.join("");
    }
  }
  if (availWrap) {
    const avail = (allCourses || []).filter(c => !enrolledIds.has(c.id));
    if (!avail.length) { availWrap.innerHTML = `<div class="state-msg">No other published courses available right now.</div>`; }
    else {
      // Same Category → Track → Semester accordion used in the Teaching Hub's
      // "Courses" tab (loadHubFormatCourses), so a track like LL.B — with every
      // semester and every subject inside it — collapses to one line instead of
      // dozens of flat "Semester N" cards. Subjects open underneath; each still
      // links straight to enrollment, so nothing extra to click through.
      const DEGREE_TRACKS = ["llb_course", "llm", "phd_law"];
      const TEST_PREP_TRACKS = ["lat", "gat", "judiciary_prep"];
      const categories = [
        { label: "Degree Programs", tracks: DEGREE_TRACKS },
        { label: "Test Prep & Vocational", tracks: TEST_PREP_TRACKS },
      ];
      const byTrack = {};
      avail.forEach(c => { (byTrack[c.track] = byTrack[c.track] || []).push(c); });
      Object.values(byTrack).forEach(list => list.sort((a, b) => (a.semester_number || 0) - (b.semester_number || 0) || a.title.localeCompare(b.title)));
      const subjectCard = c => {
        const fee = feeByCourse[c.id];
        const paid = fee && Number(fee.amount || 0) > 0;
        const request = paymentByCourse[c.id];
        const action = paid
          ? request?.status === "pending" ? jcPaymentStatusHtml("pending")
            : request?.status === "rejected" ? `<div>${jcPaymentStatusHtml("rejected", request.review_note)}<button class="btn btn-primary btn-sm" onclick="jcOpenPayment('${c.id}')">Resubmit payment</button></div>`
            : request?.status === "approved" ? jcPaymentStatusHtml("approved", "Access approval is recorded; refresh your courses if enrollment is not visible yet.")
            : `<button class="btn btn-primary btn-sm" onclick="jcOpenPayment('${c.id}')">Request paid access</button>`
          : `<button class="btn btn-primary btn-sm" onclick="jcEnroll('${c.id}')">Enroll free</button>`;
        return `<div class="card" style="padding:10px 12px;margin-top:6px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div><b>${esc(c.title)}</b>${c.title_ur ? ` <span dir="rtl" style="color:var(--muted)">(${esc(c.title_ur)})</span>` : ""}<div class="panel-sub" style="margin-top:3px">${paid ? `${jcCourseFeeLabel(fee)} · paid access` : "Free access"}</div></div><div>${action}</div></div>
          ${jcModuleAccessHtml(c.id, modulesByCourse, accessByModule)}
          <div id="jc-payment-${c.id}" style="display:none;margin-top:10px"></div>
        </div>`;
      };
      const trackAccordion = (cat, t) => {
        const items = byTrack[t];
        const bySem = {};
        items.forEach(c => { (bySem[c.semester_number || 0] = bySem[c.semester_number || 0] || []).push(c); });
        const semKeys = Object.keys(bySem).map(Number).sort((a, b) => a - b);
        const trackId = `mycourses-avail-${cat}-${t}`;
        // A track with no semester structure at all (LAT/GAT/judiciary prep) skips
        // the inner Semester accordion and lists its subjects directly.
        const onlyGeneral = semKeys.length === 1 && semKeys[0] === 0;
        return `<div class="card" style="padding:0;margin-bottom:8px;overflow:hidden">
          <div style="padding:12px 16px;font-weight:700;font-size:14.5px;cursor:pointer;display:flex;justify-content:space-between;align-items:center" onclick="trkToggleSemester('${trackId}')">
            <span>${esc(trackLabel(t))}</span>
            <span class="panel-sub">${items.length} subject${items.length === 1 ? "" : "s"} ›</span>
          </div>
          <div id="${trackId}" style="display:none;padding:0 16px 12px">
            ${onlyGeneral ? bySem[0].map(subjectCard).join("") : semKeys.map(sem => {
              const subjects = bySem[sem];
              const semId = `${trackId}-sem-${sem}`;
              const label = sem === 0 ? "General" : `Semester ${sem}`;
              return `<div class="card" style="padding:0;margin-top:8px;overflow:hidden">
                <div style="padding:10px 14px;font-weight:600;font-size:13px;cursor:pointer;display:flex;justify-content:space-between;align-items:center" onclick="trkToggleSemester('${semId}')">
                  <span>${esc(label)}</span>
                  <span class="panel-sub">${subjects.length} subject${subjects.length === 1 ? "" : "s"} ›</span>
                </div>
                <div id="${semId}" style="display:none;padding:8px 14px 10px">${subjects.map(subjectCard).join("")}</div>
              </div>`;
            }).join("")}
          </div>
        </div>`;
      };
      availWrap.innerHTML = categories.map(cat => {
        const tracksHere = cat.tracks.filter(t => byTrack[t] && byTrack[t].length);
        if (!tracksHere.length) return "";
        return `<div style="margin-bottom:20px">
          <div style="font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:10px">${esc(cat.label)}</div>
          ${tracksHere.map(t => trackAccordion(cat.label.replace(/\W+/g, ""), t)).join("")}
        </div>`;
      }).join("") || avail.map(subjectCard).join(""); // fallback if a course's track isn't in either category list
    }
  }
  const paymentWrap = $("#myid-payment-wrap");
  if (paymentWrap) {
    const requests = Object.values(paymentByCourse);
    paymentWrap.innerHTML = requests.length ? requests.map(r => `<div class="card jc-payment-history-row" style="padding:10px;margin-bottom:8px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${esc((allCourses || []).find(c => c.id === r.course_id)?.title || "Course")}</b>${jcPaymentStatusHtml(r.status)}</div><div class="panel-sub" style="margin-top:3px">${esc(r.currency || "PKR")} ${esc(r.amount)} · ${esc(r.payment_method)} · Ref: ${esc(r.transaction_reference || "—")}</div>${r.review_note ? `<div class="panel-sub" dir="auto" style="margin-top:3px">${esc(r.review_note)}</div>` : ""}</div>`).join("") : `<div class="state-msg">No payment requests yet.</div>`;
  }
}
// ---- Student-facing: ordered Module → Unit → Lecture Notes timeline for one
// enrolled course (replaces the old separate "view lectures" / "view notes"
// buttons with a single accordion in curriculum order). RLS already restricts
// course_modules/course_units/lecture_notes rows to published + accessible-to-
// this-student, so nesting the select is both simpler and safe.
async function jcToggleCourseTimeline(courseId) {
  const box = $("#jc-timeline-" + courseId); if (!box) return;
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: modules, error } = await supabase.from("course_modules")
    .select("id,title,sort_order,course_units(id,title,sort_order,status,lecture_notes(id,title,note_type,body_html,file_name,storage_path,status))")
    .eq("course_id", courseId).eq("status", "published").order("sort_order");
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!modules || !modules.length) { box.innerHTML = `<div class="state-msg">No modules published for this course yet.</div>`; return; }
  box.innerHTML = modules.map((m, mi) => {
    const units = (m.course_units || []).filter(u => u.status === "published").sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return `<div class="card" style="padding:0;margin-bottom:8px;overflow:hidden">
      <div style="padding:10px 12px;font-weight:600;font-size:13px;cursor:pointer;display:flex;justify-content:space-between;align-items:center" onclick="jcToggleTimelineModule('${courseId}','${m.id}')">
        <span>${mi + 1}. ${esc(m.title)}</span><span class="panel-sub">${units.length} unit${units.length === 1 ? "" : "s"} ›</span>
      </div>
      <div id="jc-tl-mod-${m.id}" style="display:none;padding:0 12px 10px">
        ${units.length ? units.map((u, ui) => {
          const notes = (u.lecture_notes || []).filter(n => n.status === "published");
          // Cache every manual note's title/body so the Open/Save buttons below
          // (which only pass the note id through onclick, to avoid escaping
          // issues with long HTML bodies) can look the content back up.
          notes.forEach(n => { if (n.note_type !== "file") { window.JC_NOTE_CACHE = window.JC_NOTE_CACHE || {}; window.JC_NOTE_CACHE[n.id] = { title: n.title, html: n.body_html || "" }; } });
          return `<div style="border-top:1px solid var(--border);padding:8px 0">
            <div style="font-size:12.5px;font-weight:600">${mi + 1}.${ui + 1} ${esc(u.title)}</div>
            ${notes.length ? notes.map(n => n.note_type === "file"
              ? `<div style="font-size:12px;margin:3px 0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                   <span>${esc(n.title)}${n.file_name ? ` <span class="panel-sub">(${esc(n.file_name)})</span>` : ""}</span>
                   <button class="btn btn-ghost btn-sm" style="font-size:11px;padding:2px 8px" onclick="jcDownloadNoteFile('${n.id}')">Download</button>
                 </div>`
              : `<div style="font-size:12px;margin:3px 0 0 10px">
                   <details><summary style="cursor:pointer">${esc(n.title)} <span class="panel-sub">(Read)</span></summary><div style="margin-top:4px">${n.body_html || '<span class="panel-sub">No content yet.</span>'}</div></details>
                   <div style="margin:4px 0 0 2px;display:flex;gap:6px">
                     <button class="btn btn-ghost btn-sm" style="font-size:11px;padding:2px 8px" onclick="jcOpenNoteModal('${n.id}')">Open</button>
                     <button class="btn btn-ghost btn-sm" style="font-size:11px;padding:2px 8px" onclick="jcSaveNoteFile('${n.id}')">Save</button>
                   </div>
                 </div>`
            ).join("") : `<div class="panel-sub" style="font-size:12px;margin-left:10px">No notes published for this unit yet.</div>`}
          </div>`;
        }).join("") : `<div class="panel-sub" style="font-size:12px">No units published for this module yet.</div>`}
      </div>
    </div>`;
  }).join("");
}
function jcToggleTimelineModule(courseId, moduleId) {
  const el = $("#jc-tl-mod-" + moduleId); if (!el) return;
  el.style.display = el.style.display === "none" ? "" : "none";
}
// ---- Student-facing: full-screen "Open" view and "Save" (download) for a
// manual (text) note — students are view-only (no edit), but can still read
// it comfortably in a large modal and keep an offline copy, same as a file
// note's download. Reads from window.JC_NOTE_CACHE populated at render time.
function jcOpenNoteModal(noteId) {
  const note = (window.JC_NOTE_CACHE || {})[noteId]; if (!note) return;
  let overlay = $("#jc-note-modal-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "jc-note-modal-overlay";
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px";
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.style.display = "none"; });
    document.body.appendChild(overlay);
  }
  overlay.innerHTML = `<div class="card" style="max-width:720px;width:100%;max-height:85vh;overflow:auto;padding:20px;background:var(--bg,#fff)">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <h3 style="margin:0">${esc(note.title)}</h3>
      <button class="btn btn-ghost btn-sm" onclick="document.getElementById('jc-note-modal-overlay').style.display='none'">Close</button>
    </div>
    <div style="font-size:14px;line-height:1.7">${note.html || '<span class="panel-sub">No content yet.</span>'}</div>
    <div class="form-actions" style="margin-top:16px"><button class="btn btn-ghost btn-sm" onclick="jcSaveNoteFile('${noteId}')">⬇️ Save a copy</button></div>
  </div>`;
  overlay.style.display = "flex";
}
window.jcOpenNoteModal = jcOpenNoteModal;
function jcSaveNoteFile(noteId) {
  const note = (window.JC_NOTE_CACHE || {})[noteId]; if (!note) return;
  const safeTitle = (note.title || "note").replace(/[^\w\u0600-\u06FF\- ]+/g, "").trim() || "note";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(note.title)}</title>
    <style>body{font-family:'Segoe UI',Tahoma,sans-serif;max-width:720px;margin:30px auto;padding:0 16px;line-height:1.7;font-size:15px} h1{font-size:20px}</style>
  </head><body><h1>${esc(note.title)}</h1>${note.html || ""}</body></html>`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = safeTitle + ".html";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
window.jcSaveNoteFile = jcSaveNoteFile;
// Called right after a successful enroll: scrolls the student straight to their
// new course's card inside "My Courses" and opens its module/unit timeline,
// instead of leaving them to hunt for it in the list.
function jcOpenEnrolledCourse(courseId) {
  const card = $("#jc-enrollment-" + courseId); if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "start" });
  const timeline = $("#jc-timeline-" + courseId);
  if (timeline && timeline.style.display === "none") jcToggleCourseTimeline(courseId);
}
// Called from catalog views (e.g. Teaching Hub) where a student is already
// enrolled but the list there only shows a "Registered" badge with no way to
// open the course content — jumps to My Courses and opens that course there.
async function jcGoToMyCourse(courseId) {
  const user = session?.user; if (!user) return;
  if (typeof setPanel === "function") setPanel("mycourses");
  await loadMyCourses(user.id);
  jcOpenEnrolledCourse(courseId);
}
// ---- Teaching Hub: Courses / Trainings / Workshops tabs ----
// Same ownership rule as crsRenderList()'s canManage() in the "courses" builder
// panel: Admin manages/publishes everything; Teacher only their own
// (created_by === their id); every other role gets View/Enroll only, never
// Manage or Publish. Client-side convenience only — see courses-rls-policy.sql
// for the actual server-side enforcement via RLS.
function hubCanManageCourse(c) {
  const role = window.JC_CURRENT_ROLE;
  return role === "admin" || (role === "teacher" && c.created_by === session?.user?.id);
}
async function loadHubFormatCourses(format, containerKey) {
  const box = $("#hub-" + containerKey + "-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const role = window.JC_CURRENT_ROLE;
  const isManager = role === "admin" || role === "teacher";
  let q = supabase.from("courses").select("id,title,title_ur,track,semester_number,status,created_by,description,poster_url").eq("format", format).order("sort_order");
  // Non-managers only ever see published rows — RLS already enforces this server
  // side; this just keeps the UI from showing a draft tile a student can't open.
  if (!isManager) q = q.eq("status", "published");
  const { data, error } = await q;
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">Nothing here yet.</div>`; return; }
  const user = session?.user;
  const { data: enrollments } = user ? await supabase.from("student_enrollments").select("course_id").eq("user_id", user.id) : { data: [] };
  const enrolledIds = new Set((enrollments || []).map(e => e.course_id));
  // Trainings/Workshops get a short registration form (Name/Phone/Notes) instead
  // of a bare Enroll button — Courses and Seminars keep the plain one-click flow.
  const needsRegForm = format === "training" || format === "workshop";
  const prof = user ? (await supabase.from("profiles").select("full_name,whatsapp_number").eq("id", user.id).maybeSingle()).data : null;
  const cardFor = (c) => {
    const manage = hubCanManageCourse(c);
    const action = manage
      ? `<button class="btn btn-ghost btn-sm" onclick="setPanel('courses');crsOpenCourse('${c.id}')">Manage</button>
         <button class="btn btn-ghost btn-sm" onclick="hubToggleCourseStatus('${c.id}','${c.status === "published" ? "draft" : "published"}','${format}','${containerKey}')">${c.status === "published" ? "Unpublish" : "Publish"}</button>`
      : enrolledIds.has(c.id)
        ? `<span style="color:var(--accent);font-weight:600">Registered</span> <button class="btn btn-ghost btn-sm" onclick="jcGoToMyCourse('${c.id}')">Open content</button>`
        : needsRegForm
          ? `<button class="btn btn-primary btn-sm" onclick="jcToggleRegister('${c.id}')">Register</button>`
          : `<button class="btn btn-primary btn-sm" onclick="jcEnroll('${c.id}')">Enroll</button>`;
    const regForm = (!manage && !enrolledIds.has(c.id) && needsRegForm) ? `
      <div id="reg-${c.id}" style="display:none;width:100%;margin-top:8px;padding:10px;border-top:1px solid var(--border)">
        <div class="field-row" style="grid-template-columns:1fr 1fr">
          <div class="field-group"><label class="field-label">Name *</label><input class="input" id="reg-name-${c.id}" value="${esc(prof?.full_name || "")}"></div>
          <div class="field-group"><label class="field-label">Phone / WhatsApp *</label><input class="input" id="reg-phone-${c.id}" value="${esc(prof?.whatsapp_number || "")}" placeholder="923001234567"></div>
        </div>
        <div class="field-group"><label class="field-label">Notes (optional)</label><textarea class="input" id="reg-note-${c.id}" rows="2"></textarea></div>
        <div class="form-actions"><button class="btn btn-primary btn-sm" onclick="jcSubmitRegistration('${c.id}','${format}','${containerKey}')">Submit registration</button><span id="reg-msg-${c.id}" class="field-msg"></span></div>
      </div>` : "";
    return `<div class="card jc-course-row">
      ${c.poster_url ? `<img src="${esc(c.poster_url)}" alt="" class="jc-course-poster">` : ""}
      <div style="flex:1 1 auto">
        <div class="jc-course-title">${esc(c.title)}${c.title_ur ? ` <span dir="rtl" style="color:var(--muted);font-weight:400">(${esc(c.title_ur)})</span>` : ""}</div>
        ${format !== "course" ? `<div class="panel-sub jc-course-meta">${manage ? `<span style="text-transform:capitalize">${esc(c.status)}</span>` : ""}</div>` : ""}
      </div>
      <div class="jc-course-actions" style="margin-top:0;white-space:nowrap">${action}</div>
      ${regForm}
    </div>`;
  };
  // "Courses" (format="course") is the one format with a Track → Semester → Subject
  // hierarchy, so it gets grouped into a Track → Semester accordion instead of one long
  // flat list (previously every LLB/LLM/LAT/GAT/PhD subject, every semester, all mixed
  // together in sort_order). Trainings/Workshops/Webinars/Seminars have no semester
  // structure, so they keep the original flat card list untouched.
  if (format !== "course") { box.innerHTML = data.map(cardFor).join(""); return; }
  const byTrack = {};
  data.forEach(c => { (byTrack[c.track || "other"] = byTrack[c.track || "other"] || []).push(c); });
  const trackKeysPresent = [...TRACK_ORDER.filter(t => byTrack[t]), ...Object.keys(byTrack).filter(t => !TRACK_ORDER.includes(t)).sort()];
  box.innerHTML = trackKeysPresent.map(trackKey => {
    const items = byTrack[trackKey];
    const bySem = {};
    items.forEach(c => { const k = c.semester_number || 0; (bySem[k] = bySem[k] || []).push(c); });
    const semKeys = Object.keys(bySem).map(Number).sort((a, b) => a - b);
    const trackId = `hub-track-${containerKey}-${trackKey}`;
    return `<div class="card" style="padding:0;margin-bottom:10px;overflow:hidden">
      <div style="padding:12px 16px;font-weight:700;font-size:15px;cursor:pointer;display:flex;justify-content:space-between;align-items:center" onclick="trkToggleSemester('${trackId}')">
        <span>${esc(trackLabel(trackKey))}</span>
        <span class="panel-sub">${items.length} subject${items.length === 1 ? "" : "s"} ›</span>
      </div>
      <div id="${trackId}" style="display:none;padding:0 16px 12px">
        ${semKeys.map(sem => {
          const subjects = bySem[sem];
          const semId = `${trackId}-sem-${sem}`;
          const label = sem === 0 ? "General" : `Semester ${sem}`;
          return `<div class="card" style="padding:0;margin-top:8px;overflow:hidden">
            <div style="padding:10px 14px;font-weight:600;font-size:13.5px;cursor:pointer;display:flex;justify-content:space-between;align-items:center" onclick="trkToggleSemester('${semId}')">
              <span>${esc(label)}</span>
              <span class="panel-sub">${subjects.length} subject${subjects.length === 1 ? "" : "s"} ›</span>
            </div>
            <div id="${semId}" style="display:none;padding:8px 14px 10px">${subjects.map(cardFor).join("")}</div>
          </div>`;
        }).join("")}
      </div>
    </div>`;
  }).join("");
}
async function hubToggleCourseStatus(id, status, format, containerKey) {
  const r = await supabase.from("courses").update({ status }).eq("id", id).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this course.", true); return; }
  loadHubFormatCourses(format, containerKey);
}
window.hubToggleCourseStatus = hubToggleCourseStatus;

async function jcToggleLectureList(courseId) {
  const box = $("#jc-lec-list-" + courseId); if (!box) return;
  const user = session?.user;
  if (!user) { box.style.display = ""; box.innerHTML = jcCourseState("Your session has expired. Please sign in again."); return; }
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: units, error: unitsError } = await supabase.from("course_units").select("id, title, sort_order, course_modules!inner(course_id)").eq("course_modules.course_id", courseId).eq("status", "published").order("sort_order");
  if (unitsError) { box.innerHTML = jcCourseState(jcErrMsg(unitsError), "Try again", `document.getElementById('jc-lec-list-${String(courseId).replace(/'/g, "\\'")}').style.display='none';jcToggleLectureList('${String(courseId).replace(/'/g, "\\'")}')`); return; }
  const unitIds = (units || []).map(u => u.id);
  const unitMap = {}; (units || []).forEach(u => { unitMap[u.id] = u; });
  const { data: lectures, error: lecturesError } = unitIds.length ? await supabase.from("lectures").select("*").in("unit_id", unitIds).eq("status", "published").order("sort_order") : { data: [] };
  if (lecturesError) { box.innerHTML = jcCourseState(jcErrMsg(lecturesError), "Try again", `document.getElementById('jc-lec-list-${String(courseId).replace(/'/g, "\\'")}').style.display='none';jcToggleLectureList('${String(courseId).replace(/'/g, "\\'")}')`); return; }
  const { data: views, error: viewsError } = await supabase.from("lecture_views").select("lecture_id, completed").eq("user_id", user.id);
  if (viewsError) { box.innerHTML = jcCourseState(jcErrMsg(viewsError), "Try again", `document.getElementById('jc-lec-list-${String(courseId).replace(/'/g, "\\'")}').style.display='none';jcToggleLectureList('${String(courseId).replace(/'/g, "\\'")}')`); return; }
  const doneMap = {}; (views || []).forEach(v => { if (v.completed) doneMap[v.lecture_id] = true; });
  if (!lectures || !lectures.length) { box.innerHTML = `<div class="state-msg">No published lectures yet.</div>`; return; }
  const doneCount = lectures.filter(l => doneMap[l.id]).length;
  box.innerHTML = `<div class="jc-lecture-summary panel-sub">${doneCount}/${lectures.length} lectures watched</div>` + lectures.map(l => `<div class="jc-lecture-row">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <span><span class="jc-lecture-unit">${esc(unitMap[l.unit_id]?.title || "Lecture")}</span> · ${esc(l.title)}${l.duration_minutes ? " · " + l.duration_minutes + " min" : ""}</span>
      ${doneMap[l.id] ? `<span class="jc-watched-state">Watched</span>` : `<button class="btn btn-ghost btn-sm" onclick="jcMarkLectureWatched('${l.id}','${courseId}',this)">Mark watched</button>`}
    </div>
    ${l.video_url || l.live_link || l.recording_url ? `<div style="margin-top:4px;display:flex;gap:10px;flex-wrap:wrap">
      ${l.video_url ? `<a href="${esc(l.video_url)}" target="_blank" rel="noopener">Watch video</a>` : ""}
      ${l.live_link ? `<a href="${esc(l.live_link)}" target="_blank" rel="noopener">Join live class (Zoom/Meet)</a>` : ""}
      ${l.recording_url ? `<a href="${esc(l.recording_url)}" target="_blank" rel="noopener">Watch recording</a>` : ""}
    </div>` : ""}
  </div>`).join("");
}
async function jcMarkLectureWatched(lectureId, courseId, trigger) {
  const user = session?.user;
  if (!user) { if (trigger) trigger.textContent = "Session expired"; return; }
  if (trigger?.dataset.saving === "1") return;
  if (trigger) { trigger.dataset.saving = "1"; trigger.disabled = true; trigger.textContent = "Saving…"; }
  const r = await supabase.from("lecture_views").upsert({ user_id: user.id, lecture_id: lectureId, completed: true }, { onConflict: "user_id,lecture_id" });
  if (r.error) {
    if (trigger) { trigger.dataset.saving = ""; trigger.disabled = false; trigger.textContent = "Mark watched"; }
    toast(jcErrMsg(r.error), true); return;
  }
  jcToggleLectureList(courseId); // close
  loadMyCourses(user.id);
}
// ---- Student-facing: Notes (published + accessible lecture_notes, via RLS) ----
async function jcToggleNotesList(courseId) {
  const box = $("#jc-notes-list-" + courseId); if (!box) return;
  if (!session?.user) { box.style.display = ""; box.innerHTML = jcCourseState("Your session has expired. Please sign in again."); return; }
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const retry = `document.getElementById('jc-notes-list-${String(courseId).replace(/'/g, "\\'")}').style.display='none';jcToggleNotesList('${String(courseId).replace(/'/g, "\\'")}')`;
  const { data: units, error: unitsError } = await supabase.from("course_units").select("id, course_modules!inner(course_id)").eq("course_modules.course_id", courseId);
  if (unitsError) { box.innerHTML = jcCourseState(jcErrMsg(unitsError), "Try again", retry); return; }
  const unitIds = (units || []).map(u => u.id);
  // RLS on lecture_notes already restricts to status='published' + enrolled/attended —
  // this status filter is just belt-and-suspenders against any future relaxed policy.
  const [unitNotesRes, courseNotesRes] = await Promise.all([
    unitIds.length
      ? supabase.from("lecture_notes").select("id,title,description,note_type,file_name,status,note_categories(name,name_urdu)").in("unit_id", unitIds).eq("status", "published")
      : Promise.resolve({ data: [] }),
    // notes_for_target() is a SECURITY DEFINER RPC that already checks
    // enrollment + published status server-side — the right way to fetch
    // course/webinar-level notes (they have no course_id/webinar_id column
    // on lecture_notes itself; that link lives in note_targets).
    supabase.rpc("notes_for_target", { p_course_id: courseId }),
  ]);
  if (unitNotesRes.error || courseNotesRes.error) { box.innerHTML = jcCourseState(jcErrMsg(unitNotesRes.error || courseNotesRes.error), "Try again", retry); return; }
  // notes_for_target returns raw lecture_notes rows (no category join), so
  // resolve category labels separately for just those notes.
  const courseNotesRaw = courseNotesRes.data || [];
  const catIds = [...new Set(courseNotesRaw.map(n => n.category_id).filter(Boolean))];
  const catMap = {};
  if (catIds.length) {
    const { data: cats, error: catsError } = await supabase.from("note_categories").select("id,name,name_urdu").in("id", catIds);
    if (catsError) { box.innerHTML = jcCourseState(jcErrMsg(catsError), "Try again", retry); return; }
    (cats || []).forEach(c => { catMap[c.id] = c; });
  }
  const courseNotes = courseNotesRaw.map(n => ({ ...n, note_categories: catMap[n.category_id] || null }));
  const notes = [...new Map([...courseNotes, ...(unitNotesRes.data || [])].map(n => [n.id, n])).values()];
  if (!notes.length) { box.innerHTML = `<div class="state-msg">No notes published yet.</div>`; return; }
  box.innerHTML = notes.map(n => `<div class="note-list-row">
    <span>${esc(n.title)} ${n.note_categories ? `<span style="color:var(--muted);font-size:11px">· ${esc(n.note_categories.name)}</span>` : ""}</span>
    ${n.note_type === "manual"
      ? `<button class="btn btn-ghost btn-sm" onclick="jcReadNote('${n.id}')">Read</button>`
      : `<button class="btn btn-ghost btn-sm" onclick="jcDownloadNoteFile('${n.id}')">Download</button>`}
  </div>`).join("");
}
async function jcReadNote(noteId) {
  // Some manual notes (seeded/imported before the Tiptap editor existed, e.g. the
  // LAT prep unit notes) have plain text in body_html but no content_json. Handing
  // Tiptap's Editor an empty string for `content` renders a blank, unreadable note
  // ("view/read nahi hoti") even though the note itself has real text saved — so
  // fall back to showing body_html directly instead of booting Tiptap on nothing.
  const { data: n, error } = await supabase.from("lecture_notes").select("title,description,content_json,body_html").eq("id", noteId).single();
  if (error || !n) { toast(jcErrMsg(error) || "Could not load note.", true); return; }
  $("#nr-title-h").textContent = n.title || "Note";
  const descEl = $("#nr-description");
  if (n.description) { descEl.style.display = ""; descEl.textContent = n.description; } else { descEl.style.display = "none"; }
  const holder = $("#nr-content"); holder.innerHTML = "";
  if (n.content_json) {
    new Editor({ element: holder, editable: false, content: n.content_json,
      extensions: [StarterKit, Underline, Highlight, TextAlign.configure({ types: ["heading","paragraph"] }), TextStyle, FontSize, Link] });
  } else if (n.body_html) {
    holder.innerHTML = n.body_html;
  } else {
    holder.innerHTML = `<span class="panel-sub">No content yet.</span>`;
  }
  $("#note-read-modal")?.classList?.add("show");
}
async function jcDownloadNoteFile(noteId) {
  const { data: n, error } = await supabase.from("lecture_notes").select("storage_path,file_name").eq("id", noteId).single();
  if (error || !n || !n.storage_path) { toast(jcErrMsg(error) || "File not available.", true); return; }
  const signed = await supabase.storage.from(NOTES_BUCKET).createSignedUrl(n.storage_path, 300);
  if (signed.error) { toast("Could not generate download link: " + jcErrMsg(signed.error), true); return; }
  window.open(signed.data.signedUrl, "_blank");
}

// ---- Course Notes Hub: aggregated, searchable/filterable notes across every
// course/webinar the account can see. Admins get every note + create/edit/delete;
// everyone else gets a read-only, RLS-safe aggregated view of what they're enrolled in. ----
let CNH_ALL_NOTES = [], CNH_IS_ADMIN = false, CNH_IS_TEACHER = false, CNH_UID = null, CNH_CAT_PERMS = {};

// Loads the per-category, per-role permission grid set by Admin (category_role_permissions).
// Keyed as CNH_CAT_PERMS[category_id][role] = { can_view, can_upload, can_edit, can_publish, can_download, can_delete }.
async function cnhLoadCatPerms() {
  const { data, error } = await supabase.from("category_role_permissions").select("*");
  CNH_CAT_PERMS = {};
  if (error) { return; } // table may not exist yet on an older DB — permission checks just fall back to "no extra access"
  (data || []).forEach(p => { (CNH_CAT_PERMS[p.category_id] ||= {})[p.role] = p; });
}
// Admin is always fully permitted. Everyone else is governed strictly by what
// Admin has switched on for their role in this category (see category_role_permissions).
// This mirrors the DB RLS policies — buttons never offer an action the server would reject.
function cnhCan(action, categoryId, role) {
  if (role === "admin") return true;
  const p = CNH_CAT_PERMS[categoryId]?.[role];
  return !!(p && p[action]);
}

async function loadCourseNotesHub() {
  const listEl = $("#cnh-list"); if (!listEl) return;
  listEl.innerHTML = `<div class="state-msg">Loading…</div>`;
  const role = window.JC_CURRENT_ROLE || "student";
  CNH_IS_ADMIN = role === "admin";
  CNH_IS_TEACHER = role === "teacher";
  const { data: { user } = {} } = await supabase.auth.getUser();
  CNH_UID = user?.id || null;
  await cnhLoadCatPerms();

  $("#cnh-admin-actions").style.display = (CNH_IS_ADMIN || CNH_IS_TEACHER) ? "flex" : "none";
  const manageCatBtn = $("#cnh-manage-cat-btn"); if (manageCatBtn) manageCatBtn.style.display = CNH_IS_ADMIN ? "" : "none";
  $("#cnh-status-filter").style.display = (CNH_IS_ADMIN || CNH_IS_TEACHER) ? "" : "none";
  $("#cnh-sub").textContent = CNH_IS_ADMIN
    ? "Every lecture note in the system — create, edit, publish or delete."
    : CNH_IS_TEACHER
    ? "Notes available to you, plus any you've uploaded yourself."
    : "All lecture notes available to you, in one place.";

  try {
    CNH_ALL_NOTES = CNH_IS_ADMIN ? await cnhLoadAllNotesForAdmin() : await cnhLoadNotesForMember();
  } catch (err) {
    listEl.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(err))}</div>`;
    return;
  }
  await cnhRenderCategoryChips();
  cnhApplyFilters();
}

// Admin: every note, with its category + where it's attached (unit/course/webinar).
async function cnhLoadAllNotesForAdmin() {
  const { data: notes, error } = await supabase.from("lecture_notes")
    .select("id,title,description,note_type,file_name,status,category_id,unit_id,created_at,course_id,class_semester,created_by")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const catIds = [...new Set((notes || []).map(n => n.category_id).filter(Boolean))];
  const catMap = {};
  if (catIds.length) { const { data: cats } = await supabase.from("note_categories").select("id,name,name_urdu").in("id", catIds); (cats || []).forEach(c => catMap[c.id] = c); }

  // Resolve unit-level note targets (course title via unit -> module -> course)
  const unitIds = [...new Set((notes || []).map(n => n.unit_id).filter(Boolean))];
  const unitMap = {};
  if (unitIds.length) {
    const { data: units } = await supabase.from("course_units").select("id,title,course_modules(course_id,courses(title))").in("id", unitIds);
    (units || []).forEach(u => unitMap[u.id] = { label: "Unit: " + (u.title || ""), courseTitle: u.course_modules?.courses?.title || null });
  }
  // Resolve every audience row for every note (a note can now have several —
  // course(s), webinar(s), role(s), batch(es) — one row per selected audience).
  const { data: targets } = await supabase.from("note_targets").select("lecture_note_id,course_id,webinar_id,target_role,batch_id,courses(title),webinars(title),batches(name)");
  const targetMap = {};
  (targets || []).forEach(t => {
    const label = t.courses?.title ? "Course: " + t.courses.title
      : t.webinars?.title ? "Webinar: " + t.webinars.title
      : t.batch_id ? "Batch: " + (t.batches?.name || "—")
      : t.target_role ? "Role: " + t.target_role
      : null;
    if (!label) return;
    (targetMap[t.lecture_note_id] ||= []).push(label);
  });

  return (notes || []).map(n => ({
    ...n,
    categoryLabel: catMap[n.category_id]?.name || null,
    targetLabel: n.unit_id ? (unitMap[n.unit_id]?.label || "Unit note") : ((targetMap[n.id] || []).join(", ") || "Unassigned — set audience"),
  }));
}

// Everyone else: notes_for_me() is a single SECURITY DEFINER RPC that already
// resolves every audience dimension server-side (role, batch, course enrollment,
// webinar attendance, unit enrollment) — no more per-course client-side looping.
async function cnhLoadNotesForMember() {
  // notes_for_me_v2() wraps notes_for_me() and additionally (a) enforces the
  // Admin-configured per-category "can_view" permission for the caller's role,
  // and (b) unions in a Teacher's own notes (including drafts awaiting review)
  // so they can keep working on something before it's visible to anyone else.
  // Falls back to the older notes_for_me() if the DB hasn't been migrated yet.
  let data, error;
  ({ data, error } = await supabase.rpc("notes_for_me_v2"));
  if (error && /notes_for_me_v2/.test(error.message || "")) {
    ({ data, error } = await supabase.rpc("notes_for_me"));
  }
  if (error) throw error;
  const notes = data || [];
  const catIds = [...new Set(notes.map(n => n.category_id).filter(Boolean))];
  const catMap = {};
  if (catIds.length) { const { data: cats } = await supabase.from("note_categories").select("id,name,name_urdu").in("id", catIds); (cats || []).forEach(c => catMap[c.id] = c); }
  return notes.map(n => ({ ...n, categoryLabel: catMap[n.category_id]?.name || null, targetLabel: null, __mine: CNH_UID && n.created_by === CNH_UID }));
}

async function cnhRenderCategoryChips() {
  const box = $("#cnh-cat-chips"); if (!box) return;
  const { data: cats } = await supabase.from("note_categories").select("id,name").order("sort_order");
  const present = new Set(CNH_ALL_NOTES.map(n => n.categoryLabel).filter(Boolean));
  const chips = ["All Notes", ...((cats || []).map(c => c.name).filter(name => CNH_IS_ADMIN || present.has(name)))];
  box.innerHTML = chips.map((label, i) => `<button class="btn btn-ghost btn-sm cnh-chip${i === 0 ? " is-active" : ""}" data-cnh-chip="${esc(label)}" onclick="cnhSelectChip(this)">${esc(label)}</button>`).join("");
}
function cnhSelectChip(btn) {
  btn.parentElement.querySelectorAll("[data-cnh-chip]").forEach(b => b?.classList?.remove("is-active"));
  btn?.classList?.add("is-active");
  cnhApplyFilters();
}
function cnhApplyFilters() {
  const listEl = $("#cnh-list"); if (!listEl) return;
  const q = (val("cnh-search") || "").trim().toLowerCase();
  const activeChip = $("#cnh-cat-chips [data-cnh-chip].is-active");
  const chipLabel = activeChip ? activeChip.dataset.cnhChip : "All Notes";
  const statusFilter = (CNH_IS_ADMIN || CNH_IS_TEACHER) ? (val("cnh-status-filter") || "") : "";
  let rows = CNH_ALL_NOTES.filter(n =>
    (!q || (n.title || "").toLowerCase().includes(q)) &&
    (chipLabel === "All Notes" || n.categoryLabel === chipLabel) &&
    (!statusFilter || n.status === statusFilter));
  if (!rows.length) { listEl.innerHTML = `<div class="state-msg">No notes match.</div>`; return; }
  listEl.innerHTML = rows.map(n => {
    const role = window.JC_CURRENT_ROLE || "student";
    const isOwner = CNH_IS_TEACHER && n.__mine;
    const canEdit = CNH_IS_ADMIN || (isOwner && cnhCan("can_edit", n.category_id, role));
    const canPublish = CNH_IS_ADMIN || (isOwner && cnhCan("can_publish", n.category_id, role));
    const canDelete = CNH_IS_ADMIN || (isOwner && cnhCan("can_delete", n.category_id, role));
    const canDownload = CNH_IS_ADMIN || isOwner || cnhCan("can_download", n.category_id, role);
    const showStatus = CNH_IS_ADMIN || isOwner;
    // Reading a manual (text) note is just viewing it, not a download — it should never
    // be blocked by the "can_download" permission (that permission is about saving/exporting
    // a copy, which jcReadNote's modal already offers as a separate "Save a copy" button).
    // "can_download" only still gates file-type notes below, since those have no content to
    // show except by downloading the file itself — "View only" there means Admin hasn't
    // granted this category/role file access yet, and is accurate, not a dead end.
    const canRead = n.note_type === "manual" || canDownload;
    return `
    <div class="note-list-row">
      <span>${esc(n.title)}${n.categoryLabel ? ` <span style="color:var(--muted);font-size:11px">· ${esc(n.categoryLabel)}</span>` : ""}${n.class_semester ? ` <span style="color:var(--muted);font-size:11px">· ${esc(n.class_semester)}</span>` : ""}${n.targetLabel ? ` <span style="color:var(--muted);font-size:11px">· ${esc(n.targetLabel)}</span>` : ""}${isOwner ? ` <span style="color:var(--accent);font-size:11px">· Yours</span>` : ""}</span>
      <span style="display:flex;align-items:center;gap:6px">
        ${showStatus ? `<span class="note-status-pill ${esc(n.status)}">${esc(n.status)}</span>` : ""}
        ${canRead ? (n.note_type === "manual" ? `<button class="btn btn-ghost btn-sm" onclick="jcReadNote('${n.id}')">Read</button>` : `<button class="btn btn-ghost btn-sm" onclick="jcDownloadNoteFile('${n.id}')">Download</button>`) : `<span style="color:var(--muted);font-size:11px">View only — file access not yet granted for your role</span>`}
        ${canEdit ? `<button class="btn btn-ghost btn-sm" onclick="neOpenExisting('${n.id}', ${n.unit_id ? `'${n.unit_id}'` : "null"})">Edit</button>` : ""}
        ${CNH_IS_ADMIN && !n.unit_id ? `<button class="btn btn-ghost btn-sm" onclick="cnhManageAudience('${n.id}')">Audience</button>` : ""}
        ${canPublish && n.status === "draft" ? `<button class="btn btn-primary btn-sm" onclick="cnhPublishNote('${n.id}')">Publish</button>` : ""}
        ${canPublish && n.status === "archived"
          ? `<button class="btn btn-ghost btn-sm" onclick="cnhRestoreNote('${n.id}')">Restore</button>`
          : canPublish && n.status !== "draft" ? `<button class="btn btn-ghost btn-sm" onclick="cnhArchiveNote('${n.id}')">Archive</button>` : ""}
        ${canDelete ? `<button class="btn btn-ghost btn-sm" onclick="cnhDeleteNote('${n.id}')">Delete</button>` : ""}
        ${isOwner && n.status !== "published" && !canPublish ? `<span style="color:var(--muted);font-size:11px">Awaiting Admin to publish</span>` : ""}
      </span>
    </div>`;
  }).join("");
}
async function cnhDeleteNote(noteId) {
  if (!(await confirmModal("Delete this note?", "This cannot be undone."))) return;
  const { data: n } = await supabase.from("lecture_notes").select("storage_path").eq("id", noteId).single();
  if (n?.storage_path) await supabase.storage.from(NOTES_BUCKET).remove([n.storage_path]);
  const r = await supabase.from("lecture_notes").delete().eq("id", noteId);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  loadCourseNotesHub();
}
// Archive: keeps the row (and its audience/targets) but pulls it out of every
// member-facing list — notes_for_me()/notes_for_target() only ever surface
// status = 'published', so 'archived' (like 'draft') is already invisible to
// members with zero extra filtering. Restore puts it back as a draft so the
// admin has to deliberately re-publish rather than it silently going live.
async function cnhPublishNote(noteId) {
  const r = await supabase.from("lecture_notes").update({ status: "published" }).eq("id", noteId).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this note.", true); return; }
  toast("Note published.");
  loadCourseNotesHub();
}
async function cnhArchiveNote(noteId) {
  if (!(await confirmModal("Archive this note?", "It will be hidden from everyone it was shared with. You can restore it later from here."))) return;
  const r = await supabase.from("lecture_notes").update({ status: "archived" }).eq("id", noteId).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this note.", true); return; }
  toast("Note archived.");
  loadCourseNotesHub();
}
async function cnhRestoreNote(noteId) {
  const r = await supabase.from("lecture_notes").update({ status: "draft" }).eq("id", noteId).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this note.", true); return; }
  toast("Note restored as draft — publish it again when ready.");
  loadCourseNotesHub();
}
// Admin "+ Create Note": open the editor with no target yet — audience is picked
// afterwards (below), once the note has been saved and has an id to attach to.
// CRS_OPEN_COURSE is reset first so neCreateTargetIfNeeded() doesn't silently
// re-attach this note to whatever course the admin last had open in Courses.
function cnhOpenCreateChooser() { CRS_OPEN_COURSE = null; neOpenNew(null, null, null); }

const CNH_AUDIENCE_ROLES = ["student", "lawyer", "client", "teacher", "staff", "coordinator", "moderator", "attendee"];

// Audience picker: role checkboxes + multi-select course/webinar/batch lists.
// Diffs against the note's existing note_targets rows and applies only the change.
async function cnhManageAudience(noteId) {
  const [{ data: courses }, { data: webinars }, { data: batches }, { data: existing }] = await Promise.all([
    supabase.from("courses").select("id,title").order("sort_order"),
    supabase.from("webinars").select("id,title").order("scheduled_at", { ascending: false }),
    supabase.from("batches").select("id,name").order("name"),
    supabase.from("note_targets").select("id,course_id,webinar_id,target_role,batch_id").eq("lecture_note_id", noteId),
  ]);
  const cur = existing || [];
  const curRoles = new Set(cur.filter(t => t.target_role).map(t => t.target_role));
  const curCourses = new Set(cur.filter(t => t.course_id).map(t => t.course_id));
  const curWebinars = new Set(cur.filter(t => t.webinar_id).map(t => t.webinar_id));
  const curBatches = new Set(cur.filter(t => t.batch_id).map(t => t.batch_id));

  const id = "cnh-aud-" + Date.now();
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop show"; wrap.id = id;
  wrap.innerHTML = `<div class="modal-box" style="max-width:480px;max-height:85vh;overflow-y:auto">
    <h3 style="margin-top:0">Audience for this note</h3>
    <p class="panel-sub" style="margin-top:-6px">Select who should see this note once published. Pick any combination.</p>
    <div style="margin-bottom:10px"><b style="font-size:12.5px">By role (everyone with this role)</b><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px">
      ${CNH_AUDIENCE_ROLES.map(r => `<label style="display:flex;align-items:center;gap:4px;font-size:12.5px"><input type="checkbox" value="${r}" class="${id}-role" ${curRoles.has(r) ? "checked" : ""}> ${esc(r.charAt(0).toUpperCase() + r.slice(1))}${r === "student" ? "s" : r === "lawyer" ? "s" : r === "client" ? "s" : r === "attendee" ? "s (Trainees)" : "s"}</label>`).join("")}
    </div></div>
    <div style="margin-bottom:10px"><b style="font-size:12.5px">Students — specific course(s)</b><br>
      <select multiple class="input" id="${id}-courses" style="width:100%;min-height:80px;margin-top:4px">
        ${(courses || []).map(c => `<option value="${c.id}" ${curCourses.has(c.id) ? "selected" : ""}>${esc(c.title)}</option>`).join("")}
      </select></div>
    <div style="margin-bottom:10px"><b style="font-size:12.5px">Webinar attendees — specific webinar(s)</b><br>
      <select multiple class="input" id="${id}-webinars" style="width:100%;min-height:80px;margin-top:4px">
        ${(webinars || []).map(w => `<option value="${w.id}" ${curWebinars.has(w.id) ? "selected" : ""}>${esc(w.title)}</option>`).join("")}
      </select></div>
    <div style="margin-bottom:10px"><b style="font-size:12.5px">Trainees — specific batch(es)</b><br>
      <select multiple class="input" id="${id}-batches" style="width:100%;min-height:80px;margin-top:4px">
        ${(batches || []).map(b => `<option value="${b.id}" ${curBatches.has(b.id) ? "selected" : ""}>${esc(b.name)}</option>`).join("")}
      </select></div>
    <div class="modal-actions"><button class="btn btn-ghost btn-sm" id="${id}-cancel">Cancel</button><button class="btn btn-primary btn-sm" id="${id}-save">Save audience</button></div>
  </div>`;
  document.body.appendChild(wrap);
  $("#" + id + "-cancel").onclick = () => wrap.remove();
  $("#" + id + "-save").onclick = async () => {
    const pickedRoles = [...wrap.querySelectorAll(`.${id}-role:checked`)].map(el => el.value);
    const pickedCourses = [...$("#" + id + "-courses").selectedOptions].map(o => o.value);
    const pickedWebinars = [...$("#" + id + "-webinars").selectedOptions].map(o => o.value);
    const pickedBatches = [...$("#" + id + "-batches").selectedOptions].map(o => o.value);
    if (!pickedRoles.length && !pickedCourses.length && !pickedWebinars.length && !pickedBatches.length) {
      if (!(await confirmModal("No audience selected", "This note will be unassigned and won't be visible to anyone. Continue?"))) return;
    }
    // Remove rows no longer selected, then insert rows that are newly selected.
    const toDelete = cur.filter(t =>
      (t.target_role && !pickedRoles.includes(t.target_role)) ||
      (t.course_id && !pickedCourses.includes(t.course_id)) ||
      (t.webinar_id && !pickedWebinars.includes(t.webinar_id)) ||
      (t.batch_id && !pickedBatches.includes(t.batch_id))
    ).map(t => t.id);
    const toInsert = [
      ...pickedRoles.filter(r => !curRoles.has(r)).map(r => ({ lecture_note_id: noteId, target_role: r })),
      ...pickedCourses.filter(c => !curCourses.has(c)).map(c => ({ lecture_note_id: noteId, course_id: c })),
      ...pickedWebinars.filter(w => !curWebinars.has(w)).map(w => ({ lecture_note_id: noteId, webinar_id: w })),
      ...pickedBatches.filter(b => !curBatches.has(b)).map(b => ({ lecture_note_id: noteId, batch_id: b })),
    ];
    if (toDelete.length) await supabase.from("note_targets").delete().in("id", toDelete);
    if (toInsert.length) { const r = await supabase.from("note_targets").insert(toInsert); if (r.error) { toast(jcErrMsg(r.error), true); return; } }
    wrap.remove();
    toast("Audience updated.");
    loadCourseNotesHub();
  };
}

// ---- Student-facing: quizzes (unit quizzes + course final quiz) ----
const JC_QUIZ_PASS_PCT = 0.75; // must match auto_issue_certificate_on_pass() trigger threshold
function jcQuizRetry(courseId) {
  const id = String(courseId).replace(/'/g, "\\'");
  return `jcToggleQuizList('${id}')`;
}
function jcQuizState(message, actionLabel, action) {
  return `<div class="state-msg jc-quiz-state"><span>${esc(message)}</span>${action ? `<button class="btn btn-ghost btn-sm" type="button" onclick="${action}">${esc(actionLabel || "Try again")}</button>` : ""}</div>`;
}
async function jcToggleQuizList(courseId) {
  const box = $("#jc-quiz-list-" + courseId); if (!box) return;
  const user = session?.user;
  if (!user) { box.style.display = ""; box.innerHTML = jcQuizState("Your session has expired. Please sign in again."); return; }
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: quizzes, error } = await supabase.rpc("jc_list_course_quizzes", { p_course_id: courseId });
  if (error) { box.innerHTML = jcQuizState(jcErrMsg(error), "Try again", jcQuizRetry(courseId)); return; }
  if (!quizzes || !quizzes.length) { box.innerHTML = jcQuizState("No quizzes published for this course yet."); return; }
  const unitIds = quizzes.map(q => q.unit_id).filter(Boolean);
  const { data: unitRows, error: unitsError } = unitIds.length ? await supabase.from("course_units").select("id,title").in("id", unitIds) : { data: [] };
  if (unitsError) { box.innerHTML = jcQuizState(jcErrMsg(unitsError), "Try again", jcQuizRetry(courseId)); return; }
  const unitMap = {}; (unitRows || []).forEach(u => { unitMap[u.id] = u.title; });
  quizzes.forEach(q => { q.course_units = q.unit_id ? { title: unitMap[q.unit_id] } : null; });
  const quizIds = quizzes.map(q => q.id);
  const { data: attempts, error: attemptsError } = await supabase.from("quiz_attempts").select("quiz_id, score, total_questions, completed_at").eq("user_id", user.id).in("quiz_id", quizIds).order("completed_at", { ascending: false });
  if (attemptsError) { box.innerHTML = jcQuizState(jcErrMsg(attemptsError), "Try again", jcQuizRetry(courseId)); return; }
  const bestByQuiz = {};
  (attempts || []).forEach(a => { if (!bestByQuiz[a.quiz_id]) bestByQuiz[a.quiz_id] = a; });
  const sorted = quizzes.slice().sort((a, b) => (a.quiz_kind === "course_final" ? 1 : 0) - (b.quiz_kind === "course_final" ? 1 : 0));
  box.innerHTML = sorted.map(q => {
    const label = q.quiz_kind === "course_final" ? esc(q.title) + " (Final Quiz)" : esc(q.title) + (q.course_units?.title ? ` · ${esc(q.course_units.title)}` : "");
    const last = bestByQuiz[q.id];
    const lastPct = last ? Math.round((last.score / last.total_questions) * 100) : null;
    const passed = last ? last.score >= last.total_questions * JC_QUIZ_PASS_PCT : false;
    const statusHtml = last
      ? `<span style="color:${passed ? "var(--accent)" : "var(--danger)"}">${last.score}/${last.total_questions} (${lastPct}%) · ${passed ? "Passed" : "Not passed"}</span>`
      : `<span class="panel-sub">Not attempted</span>`;
    return `<div class="card jc-quiz-card" style="padding:10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
        <b style="font-size:12.5px">${label}</b>
        <div class="jc-quiz-card-actions">${statusHtml}<button class="btn btn-primary btn-sm" onclick="jcTakeQuiz('${q.id}','${courseId}')">${last ? "Retake" : "Take quiz"}</button></div>
      </div>
      <div id="jc-quiz-take-${q.id}" style="display:none;margin-top:10px"></div>
    </div>`;
  }).join("");
}
async function jcTakeQuiz(quizId, courseId) {
  const box = $("#jc-quiz-take-" + quizId); if (!box) return;
  if (!session?.user) { box.style.display = ""; box.innerHTML = jcQuizState("Your session has expired. Please sign in again."); return; }
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = "";
  box.dataset.quizStarted = "";
  box.innerHTML = `<div class="jc-quiz-instructions">
    <strong>Before you start</strong>
    <p class="panel-sub">Answer every question. Your attempt is submitted to the server and the result is calculated there.</p>
    <div class="form-actions"><button class="btn btn-primary btn-sm" type="button" onclick="jcStartQuizQuestions('${String(quizId).replace(/'/g, "\\'")}','${String(courseId).replace(/'/g, "\\'")}')">Start quiz</button><button class="btn btn-ghost btn-sm" type="button" onclick="document.getElementById('jc-quiz-take-${String(quizId).replace(/'/g, "\\'")}').style.display='none'">Close</button></div>
  </div>`;
}
async function jcStartQuizQuestions(quizId, courseId) {
  const box = $("#jc-quiz-take-" + quizId); if (!box) return;
  if (!session?.user) { box.innerHTML = jcQuizState("Your session has expired. Please sign in again."); return; }
  box.dataset.quizStarted = "1";
  box.innerHTML = `<div class="state-msg">Loading questions…</div>`;
  const { data: qs, error } = await supabase.rpc("jc_get_quiz_questions", { p_quiz_id: quizId });
  if (error) { box.innerHTML = jcQuizState(jcErrMsg(error), "Try again", `jcStartQuizQuestions('${String(quizId).replace(/'/g, "\\'")}','${String(courseId).replace(/'/g, "\\'")}')`); return; }
  if (!qs || !qs.length) { box.innerHTML = jcQuizState("This quiz has no questions yet."); return; }
  box.innerHTML = `<div class="jc-quiz-question-list">${qs.map((q, i) => `<div class="jc-quiz-question">
    <div class="jc-quiz-question-text" dir="auto">${i + 1}. ${esc(q.question_text)}</div>
    <div class="jc-quiz-options">${(q.options || []).map((o, oi) => `<label dir="auto">
      <input type="radio" name="jc-quiz-q-${quizId}-${q.id}" value="${oi}"> ${esc(o)}
    </label>`).join("")}</div>
  </div>`).join("")}</div>
  <div class="form-actions"><button class="btn btn-primary btn-sm jc-quiz-submit" type="button" onclick="jcSubmitQuiz('${String(quizId).replace(/'/g, "\\'")}','${String(courseId).replace(/'/g, "\\'")}')">Submit quiz</button><span id="jc-quiz-msg-${String(quizId).replace(/'/g, "\\'")}" class="field-msg"></span></div>
  <div id="jc-quiz-result-${quizId}" style="margin-top:8px"></div>`;
  box.dataset.questionIds = qs.map(q => q.id).join(",");
}
async function jcSubmitQuiz(quizId, courseId) {
  const box = $("#jc-quiz-take-" + quizId); if (!box) return;
  if (!session?.user) { const msg = $("#jc-quiz-msg-" + quizId); if (msg) msg.textContent = "Your session has expired. Please sign in again."; return; }
  const submitBtn = box.querySelector(".jc-quiz-submit");
  if (submitBtn?.dataset.submitting === "1") return;
  const questionIds = (box.dataset.questionIds || "").split(",").filter(Boolean);
  const answers = [];
  for (const qid of questionIds) {
    const checked = box.querySelector(`input[name="jc-quiz-q-${quizId}-${qid}"]:checked`);
    if (checked) answers.push({ question_id: qid, selected: Number(checked.value) });
  }
  if (answers.length < questionIds.length) { toast("Please answer all questions before submitting.", true); return; }
  if (submitBtn) { submitBtn.dataset.submitting = "1"; submitBtn.disabled = true; submitBtn.textContent = "Submitting…"; }
  const { data, error } = await supabase.rpc("jc_submit_quiz_attempt", { p_quiz_id: quizId, p_answers: answers });
  const msg = $("#jc-quiz-msg-" + quizId);
  if (error) {
    if (submitBtn) { submitBtn.dataset.submitting = ""; submitBtn.disabled = false; submitBtn.textContent = "Submit quiz"; }
    if (msg) msg.textContent = jcErrMsg(error); toast(jcErrMsg(error), true); return;
  }
  const row = Array.isArray(data) ? data[0] : data;
  const score = row?.score ?? 0, total = row?.total ?? questionIds.length;
  const pct = total ? Math.round((score / total) * 100) : 0;
  const passed = total ? score >= total * JC_QUIZ_PASS_PCT : false;
  const resultBox = $("#jc-quiz-result-" + quizId);
  if (resultBox) resultBox.innerHTML = `<div class="jc-quiz-result ${passed ? "is-passed" : "is-failed"}"><strong>${passed ? "Passed ✓" : "Not passed"}</strong><span>Score: ${score}/${total} (${pct}%)</span><span class="panel-sub">The server recorded this attempt. Correct answers are not shown in the student interface.</span><button class="btn btn-ghost btn-sm" type="button" onclick="jcRefreshQuizList('${String(courseId).replace(/'/g, "\\'")}')">Back to quiz list</button></div>`;
  toast(passed ? "Quiz submitted — passed!" : "Quiz submitted.");
  if (passed) { initMyCourses(); initMyId(); } // refresh progress (My Courses) and any newly-issued certificate (My Profile)
}
async function jcRefreshQuizList(courseId) {
  const box = $("#jc-quiz-list-" + courseId); if (!box) return;
  box.style.display = "none";
  await jcToggleQuizList(courseId);
}
async function jcEnroll(courseId) {
  const user = session?.user; if (!user) return;
  window.JC_ENROLLING = window.JC_ENROLLING || new Set();
  if (window.JC_ENROLLING.has(courseId)) return;
  window.JC_ENROLLING.add(courseId);
  const { data: feeRows, error: feeError } = await supabase.from("course_fees").select("amount").eq("course_id", courseId).eq("is_active", true).limit(10);
  if (feeError) { window.JC_ENROLLING.delete(courseId); toast(jcErrMsg(feeError), true); return; }
  if ((feeRows || []).some(f => Number(f.amount || 0) > 0)) { window.JC_ENROLLING.delete(courseId); toast("This course requires payment. Use the paid-access request instead.", true); return; }
  const { data: existing, error: existingError } = await supabase.from("student_enrollments").select("id,status").eq("user_id", user.id).eq("course_id", courseId).limit(1);
  if (existingError) { window.JC_ENROLLING.delete(courseId); toast(jcErrMsg(existingError), true); return; }
  if (existing?.length) { window.JC_ENROLLING.delete(courseId); toast("You already have an enrollment for this course."); await loadMyCourses(user.id); return; }
  const r = await supabase.from("student_enrollments").insert({ user_id: user.id, course_id: courseId, status: "active" });
  window.JC_ENROLLING.delete(courseId);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  toast("Enrolled — good luck!");
  await loadMyCourses(user.id);
  // Take the student straight to their new course's content instead of leaving
  // them on the catalog to find it themselves. The "My Courses" markup is always
  // in the DOM (just hidden) once the dashboard has loaded, so check the panel
  // flag rather than element presence to know whether we need to switch to it
  // (e.g. when enrolling from the Teaching Hub catalog, a different panel).
  if (window.JC_CURRENT_PANEL !== "mycourses" && typeof setPanel === "function") {
    setPanel("mycourses");
    // setPanel() just swaps the hash/visibility; give the panel a tick to show,
    // then open the course once its card is actually on screen.
    requestAnimationFrame(() => jcOpenEnrolledCourse(courseId));
    return;
  }
  jcOpenEnrolledCourse(courseId);
}
function jcToggleRegister(courseId) {
  const box = $("#reg-" + courseId); if (!box) return;
  box.style.display = box.style.display === "none" ? "" : "none";
}
window.jcToggleRegister = jcToggleRegister;
async function jcSubmitRegistration(courseId, format, containerKey) {
  const user = session?.user; if (!user) return;
  const msg = $("#reg-msg-" + courseId); if (msg) msg.textContent = "";
  const name = val("reg-name-" + courseId), phone = val("reg-phone-" + courseId);
  if (!name || !phone) { if (msg) msg.textContent = "Name and phone are required."; return; }
  const r = await supabase.from("student_enrollments").insert({
    user_id: user.id, course_id: courseId, status: "active",
    registration_name: name, registration_phone: phone, registration_note: val("reg-note-" + courseId) || null,
  });
  if (r.error) { if (msg) msg.textContent = jcErrMsg(r.error); return; }
  toast("Registered — good luck!");
  loadHubFormatCourses(format, containerKey);
  loadMyCourses(user.id);
}
window.jcSubmitRegistration = jcSubmitRegistration;
async function jcMarkEnrollmentComplete(enrollmentId) {
  const r = await supabase.rpc("jc_complete_enrollment", { p_enrollment_id: enrollmentId });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  toast("Marked completed — your certificate has been issued.");
  const user = session?.user; if (user) { loadMyCourses(user.id); initMyId(); }
}

// ---- Admin: Courses (Course → Module → Unit → Lecture) ----
let CRS_OPEN_COURSE = null;
async function initCoursesAdmin() {
  await crsLoadList();
}
let CRS_LIST_CACHE = [];
let CRS_TRACK_FILTER = "";
async function crsLoadList() {
  const box = $("#crs-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("courses").select("*").order("sort_order").order("created_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg jc-assignment-state is-error"><span>${esc(jcErrMsg(error))}</span><button class="btn btn-ghost btn-sm" type="button" onclick="crsLoadList()">Retry</button></div>`; return; }
  CRS_LIST_CACHE = data || [];
  crsRenderList();
}
// Re-renders #crs-list from the cached courses, grouped and filterable by track (LL.B,
// LL.M, LAT, GAT, Civil Judge, ADSJ, PhD Law, …) so admins can manage a growing course
// catalog in an organized way instead of one long undifferentiated table.
function crsRenderList() {
  const box = $("#crs-list"); if (!box) return;
  if (!CRS_LIST_CACHE.length) { box.innerHTML = `<div class="state-msg">No courses yet — create one above.</div>`; return; }
  const groups = groupCoursesByTrack(CRS_LIST_CACHE);
  const filterBar = `<div style="margin-bottom:10px;display:flex;gap:8px;align-items:center">
    <label class="field-label" style="margin:0">Filter by track</label>
    <select class="input" style="width:auto" onchange="CRS_TRACK_FILTER=this.value;crsRenderList()">
      <option value="">All tracks (${CRS_LIST_CACHE.length})</option>
      ${groups.map(g => `<option value="${esc(g.track)}" ${CRS_TRACK_FILTER === g.track ? "selected" : ""}>${esc(g.label)} (${g.items.length})</option>`).join("")}
    </select>
  </div>`;
  const visibleGroups = CRS_TRACK_FILTER ? groups.filter(g => g.track === CRS_TRACK_FILTER) : groups;
  // Policy: Admin manages/publishes every course. Teacher manages/publishes only the
  // courses they themselves created (c.created_by === their own id) — a teacher never
  // gets Manage/Publish on a colleague's course from this list. This is convenience UI
  // only, same caveat as elsewhere in this file: the real stop against a teacher
  // editing someone else's course must be an RLS policy on the courses table
  // (UPDATE/DELETE allowed when created_by = auth.uid() OR private.is_admin()).
  const role = window.JC_CURRENT_ROLE;
  const myUid = session?.user?.id;
  const canManage = (c) => role === "admin" || (role === "teacher" && c.created_by === myUid);
  const rows = (c) => `
    <tr><td><b>${esc(c.title)}</b>${c.title_ur ? ` <span dir="rtl" style="color:var(--muted)">(${esc(c.title_ur)})</span>` : ""}</td>
    <td><span class="tag">${esc(FORMAT_LABELS[c.format] || c.format)}</span></td>
    <td>${c.semester_number || "—"}</td>
    <td><span style="text-transform:capitalize">${esc(c.status)}</span></td>
    <td style="white-space:nowrap">
      ${canManage(c) ? `<button class="btn btn-ghost btn-sm" onclick="crsOpenCourse('${c.id}')">Manage</button>
      <button class="btn btn-ghost btn-sm" onclick="crsToggleCourseStatus('${c.id}','${c.status === "published" ? "draft" : "published"}')">${c.status === "published" ? "Unpublish" : "Publish"}</button>` : `<button class="btn btn-ghost btn-sm" onclick="crsOpenCourse('${c.id}')">View</button>`}
    </td></tr>`;
  box.innerHTML = filterBar + visibleGroups.map(g => `
    <h4 style="margin:14px 0 6px">${esc(g.label)} <span style="color:var(--muted);font-weight:400">(${g.items.length})</span></h4>
    <table class="data-table"><thead><tr><th>Title</th><th>Format</th><th>Semester</th><th>Status</th><th></th></tr></thead>
    <tbody>${g.items.map(rows).join("")}</tbody></table>`).join("");
}
async function crsCreateCourse() {
  if (window.JC_CRS_CREATING) return;
  window.JC_CRS_CREATING = true;
  const msg = $("#crs-msg"); msg.textContent = "";
  const title = val("crs-title");
  if (!title) { msg.textContent = "Title is required."; window.JC_CRS_CREATING = false; return; }
  // Poster is optional and used mainly for Trainings/Workshops promotion on the
  // front end; reuses the same "site-assets" public bucket + helper already
  // used for site settings images, just under its own "course-posters" prefix.
  const posterFile = $("#crs-poster")?.files?.[0] || null;
  let posterUrl = null;
  if (posterFile) {
    posterUrl = await uploadSiteAsset(posterFile, "course-posters");
    if (!posterUrl) { msg.textContent = "Poster upload failed — course was not created."; return; }
  }
  const r = await supabase.from("courses").insert({
    title, title_ur: val("crs-title-ur") || null, track: $("#crs-track").value,
    format: $("#crs-format") ? $("#crs-format").value : "course",
    semester_number: val("crs-sem") ? Number(val("crs-sem")) : null, description: val("crs-desc") || null,
    poster_url: posterUrl,
    // Explicit, not relying on a DB default — this is what crsRenderList's
    // canManage() checks against so a Teacher only ever sees Manage/Publish on
    // courses they themselves created.
    created_by: session?.user?.id || null,
  });
  if (r.error) { msg.textContent = jcErrMsg(r.error); window.JC_CRS_CREATING = false; return; }
  msg.textContent = "Created.";
  ["crs-title", "crs-title-ur", "crs-sem", "crs-desc"].forEach(id => { const e = document.getElementById(id); if (e) e.value = ""; });
  const posterEl = $("#crs-poster"); if (posterEl) posterEl.value = "";
  window.JC_CRS_CREATING = false;
  crsLoadList();
}
async function crsToggleCourseStatus(id, status) {
  window.JC_CRS_STATUS = window.JC_CRS_STATUS || new Set();
  if (window.JC_CRS_STATUS.has(id)) return;
  window.JC_CRS_STATUS.add(id);
  const r = await supabase.from("courses").update({ status }).eq("id", id).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); window.JC_CRS_STATUS.delete(id); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this course.", true); window.JC_CRS_STATUS.delete(id); return; }
  window.JC_CRS_STATUS.delete(id); crsLoadList();
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-act='crs-create']")) crsCreateCourse();
});

// MOVED: Application Templates Admin -> scripts/apptemplates-admin.js (see import below)
// ======== Teacher: Course Notes Management (teachercoursenotes panel) ========
// Deliberately separate from the "courses" panel (Course & Batch Management):
// this page only creates/edits/publishes notes; it never creates or edits
// courses, modules, units or lectures. Reuses the existing note editor modal
// and crsNotesBlockForUnit/crsNotesBlockForCourse renderers, which are
// generic note-list widgets, not Course & Batch Management logic.
let TCN_LOADED = false;
async function initTeacherCourseNotes() {
  const sel = $("#tcn-course"); if (!sel) return;
  if (!TCN_LOADED) {
    const { data, error } = await supabase.from("courses").select("id,title").order("sort_order");
    if (error) { $("#tcn-detail").innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
    sel.innerHTML = `<option value="">Select a course…</option>` + (data || []).map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join("");
    TCN_LOADED = true;
  }
  sel.onchange = () => tcnLoadCourseNotes(sel.value);
  if (sel.value) await tcnLoadCourseNotes(sel.value);
}
// Jump here from the Courses panel's "Manage notes" links, pre-selecting the course
// (and scrolling to the relevant unit if one was passed).
async function tcnOpenFromCourse(courseId, unitId) {
  setPanel("teachercoursenotes");
  await initTeacherCourseNotes();
  const sel = $("#tcn-course"); if (sel) sel.value = courseId;
  await tcnLoadCourseNotes(courseId, unitId);
}
// Jump here from Teaching Hub's "⚙ Manage notes" on a webinar card — webinar notes
// use their own target dimension (note_targets.webinar_id), not course/unit, so this
// bypasses the course selector and renders directly via the existing
// crsNotesBlockForWebinar renderer (same one previously inlined on the webinars card).
async function tcnOpenFromWebinar(webinarId, webinarTitle) {
  setPanel("teachercoursenotes");
  const sel = $("#tcn-course"); if (sel) sel.value = "";
  const wrap = $("#tcn-detail"); if (!wrap) return;
  wrap.innerHTML = `<div class="state-msg">Loading…</div>`;
  if (!webinarTitle) { const { data: w } = await supabase.from("webinars").select("title").eq("id", webinarId).maybeSingle(); webinarTitle = w?.title || ""; }
  const { data: targets, error } = await supabase.from("note_targets").select("lecture_notes(*)").eq("webinar_id", webinarId);
  if (error) { wrap.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const notes = (targets || []).map(t => t.lecture_notes).filter(Boolean);
  wrap.innerHTML = `<div class="card" style="padding:12px"><b style="font-size:13px">📘 Webinar Notes — ${esc(webinarTitle || "")}</b>${crsNotesBlockForWebinar(webinarId, notes)}</div>`;
}
async function tcnLoadCourseNotes(courseId, scrollToUnitId) {
  const wrap = $("#tcn-detail"); if (!wrap) return;
  if (!courseId) { wrap.innerHTML = `<div class="state-msg">Select a course above to manage its notes.</div>`; return; }
  wrap.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: course } = await supabase.from("courses").select("title").eq("id", courseId).single();
  const { data: modules, error } = await supabase.from("course_modules").select("*, course_units(*, lecture_notes(*))").eq("course_id", courseId).order("sort_order");
  if (error) { wrap.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const { data: courseNoteTargets } = await supabase.from("note_targets").select("lecture_notes(*)").eq("course_id", courseId);
  const courseNotes = (courseNoteTargets || []).map(t => t.lecture_notes).filter(Boolean);
  const modHtml = (modules || []).map(m => `
    <div class="card" style="padding:12px;margin-bottom:10px">
      <b>${esc(m.title)}</b>
      ${(m.course_units || []).sort((a,b)=>a.sort_order-b.sort_order).map(u => `
        <div id="tcn-unit-${u.id}" style="margin:10px 0 0 14px;padding:8px 10px;border-left:2px solid var(--border)">
          <div style="font-weight:600;font-size:13px">${esc(u.title)}</div>
          ${crsNotesBlockForUnit(u.id, u.lecture_notes)}
        </div>`).join("")}
    </div>`).join("");
  wrap.innerHTML = `
    <div class="card" style="padding:12px;margin-bottom:10px">
      <b style="font-size:13px">📘 Course-level Notes — ${esc(course?.title || "")}</b>
      <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Not tied to a specific unit — e.g. course overview, syllabus, general reading.</div>
      ${crsNotesBlockForCourse(courseId, courseNotes)}
    </div>
    ${modHtml || `<div class="state-msg">No units yet — add modules and units from Course &amp; Batch Management (Courses) first.</div>`}`;
  CRS_OPEN_COURSE = courseId; // so neRefreshParentView() / crsDeleteNote() know where to refresh back to
  if (scrollToUnitId) { const el = $("#tcn-unit-" + scrollToUnitId); if (el) el.scrollIntoView({ behavior: "smooth", block: "center" }); }
}

async function crsOpenCourse(courseId) {
  CRS_OPEN_COURSE = courseId;
  const wrap = $("#crs-detail"); if (!wrap) return;
  wrap.style.display = "";
  wrap.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: course } = await supabase.from("courses").select("title").eq("id", courseId).single();
  const [{ data: feeRows }, { data: communityRows }, { data: accessRows }] = await Promise.all([
    supabase.from("course_fees").select("id,fee_type,amount,currency,discount_note,is_active").eq("course_id", courseId).eq("is_active", true).order("updated_at", { ascending: false }).limit(1),
    supabase.from("course_community_settings").select("course_id,whatsapp_group_link").eq("course_id", courseId).limit(1),
    supabase.from("course_access_rules").select("id,module_id,access_level,preview_enabled").eq("course_id", courseId),
  ]);
  const fee = (feeRows || [])[0] || { amount: 0, currency: "PKR", fee_type: "one_time", discount_note: "" };
  const community = (communityRows || [])[0] || {};
  const accessMap = {}; (accessRows || []).forEach(r => { accessMap[r.module_id] = r; });
  const { data: modules, error } = await supabase.from("course_modules").select("*, course_units(*, lectures(*), lecture_notes(*))").eq("course_id", courseId).order("sort_order");
  if (error) { wrap.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const { data: courseNoteTargets } = await supabase.from("note_targets").select("lecture_notes(*)").eq("course_id", courseId);
  const courseNotes = (courseNoteTargets || []).map(t => t.lecture_notes).filter(Boolean);
  const { data: quizzes } = await supabase.from("quizzes").select("*").eq("course_id", courseId);
  const unitQuizzes = {}; let finalQuiz = null;
  (quizzes || []).forEach(q => { if (q.quiz_kind === "course_final") finalQuiz = q; else if (q.unit_id) unitQuizzes[q.unit_id] = q; });
  const modHtml = (modules || []).map(m => `
    <div class="card" style="padding:12px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b>${esc(m.title)}</b>
        <span style="text-transform:capitalize;font-size:11.5px;color:var(--muted)">${esc(m.status)}</span>
      </div>
      <div style="margin-top:7px;display:flex;gap:6px;align-items:center;flex-wrap:wrap"><label class="field-label" style="margin:0">Module access</label><select class="input" style="width:auto;height:30px" id="crs-access-${m.id}" onchange="crsSaveModuleAccess('${m.id}','${courseId}')"><option value="free" ${String(accessMap[m.id]?.access_level || (Number(m.sort_order || 0) > 3 ? "paid" : "free")) === "free" ? "selected" : ""}>Free</option><option value="paid" ${String(accessMap[m.id]?.access_level || (Number(m.sort_order || 0) > 3 ? "paid" : "free")) === "paid" ? "selected" : ""}>Paid / enrollment required</option></select><label style="font-size:11.5px"><input type="checkbox" id="crs-preview-${m.id}" ${accessMap[m.id]?.preview_enabled ? "checked" : ""} onchange="crsSaveModuleAccess('${m.id}','${courseId}')"> Preview allowed</label></div>
      ${(m.course_units || []).sort((a,b)=>a.sort_order-b.sort_order).map(u => `
        <div style="margin:10px 0 0 14px;padding:8px 10px;border-left:2px solid var(--border)">
          <div style="font-weight:600;font-size:13px">${esc(u.title)} <span style="text-transform:capitalize;font-size:11px;color:var(--muted)">(${esc(u.status)})</span></div>
          ${(u.lectures || []).sort((a,b)=>a.sort_order-b.sort_order).map(l => `<div style="margin:3px 0 0 10px">
            <div style="font-size:12.5px;color:var(--muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span>🎬 ${esc(l.title)} ${l.duration_minutes ? "· " + l.duration_minutes + " min" : ""} <span style="text-transform:capitalize">(${esc(l.status)})</span></span>
              ${l.live_link ? `<span title="Live class link set">🔗 Live</span>` : ""}
              ${l.recording_url ? `<span title="Recording link set">🎥 Recording</span>` : ""}
              <button class="btn btn-ghost btn-sm" style="padding:1px 8px" onclick="crsToggleLectureEdit('${l.id}')">Edit links ▾</button>
            </div>
            <div id="crs-lec-edit-${l.id}" style="display:none;margin:6px 0 8px;padding:8px;border:1px solid var(--border);border-radius:8px;flex-direction:column;gap:6px">
              <input class="input" id="crs-lec-edit-video-${l.id}" value="${esc(l.video_url || "")}" placeholder="Lecture video URL">
              <input class="input" id="crs-lec-edit-live-${l.id}" value="${esc(l.live_link || "")}" placeholder="Live class link — Zoom / Google Meet">
              <input class="input" id="crs-lec-edit-rec-${l.id}" value="${esc(l.recording_url || "")}" placeholder="Recording link (after the live session)">
              <div style="display:flex;gap:6px;align-items:center">
                <input class="input" style="width:100px" id="crs-lec-edit-dur-${l.id}" type="number" min="1" value="${l.duration_minutes || ""}" placeholder="min">
                <span class="panel-sub" style="margin:0">Aim for 30+ min per lecture where possible</span>
              </div>
              <div><button class="btn btn-primary btn-sm" onclick="crsSaveLectureLinks('${l.id}','${courseId}')">Save</button></div>
            </div>
          </div>`).join("")}
          <div style="margin:6px 0 0 10px"><button class="btn btn-ghost btn-sm" onclick="tcnOpenFromCourse('${courseId}','${u.id}')">📄 Manage notes for this unit →</button></div>
          <div style="margin:6px 0 0 10px;display:flex;gap:6px;flex-wrap:wrap">
            <input class="input" style="width:160px" id="crs-lec-title-${u.id}" placeholder="New lecture title">
            <input class="input" style="width:140px" id="crs-lec-video-${u.id}" placeholder="Video URL (optional)">
            <input class="input" style="width:70px" id="crs-lec-dur-${u.id}" type="number" placeholder="min">
            <button class="btn btn-ghost btn-sm" onclick="crsAddLecture('${u.id}')">+ Lecture</button>
          </div>
          <div style="margin:8px 0 0 10px">
            ${unitQuizzes[u.id]
              ? `<button class="btn btn-ghost btn-sm" onclick="crsManageQuiz('${unitQuizzes[u.id].id}')">📝 Manage unit quiz: ${esc(unitQuizzes[u.id].title)}</button>`
              : `<input class="input" style="width:160px" id="crs-uq-title-${u.id}" placeholder="Unit quiz title"><button class="btn btn-ghost btn-sm" onclick="crsAddUnitQuiz('${u.id}','${m.course_id}')">+ Unit quiz</button>`}
          </div>
          <div id="crs-quiz-mgr-${unitQuizzes[u.id]?.id || u.id}" style="display:none"></div>
        </div>`).join("")}
      <div style="margin:10px 0 0 14px;display:flex;gap:6px">
        <input class="input" style="width:200px" id="crs-unit-title-${m.id}" placeholder="New unit title">
        <button class="btn btn-ghost btn-sm" onclick="crsAddUnit('${m.id}')">+ Unit</button>
      </div>
    </div>`).join("");
  wrap.innerHTML = `
    <div class="panel-head"><div><h3 style="margin:0">Managing: ${esc(course?.title || "")}</h3></div></div>
    <div class="card" style="padding:12px;margin-bottom:10px">
      <b style="font-size:13px">📘 Course-level Notes</b>
      <div style="font-size:11.5px;color:var(--muted);margin-top:2px">Not tied to a specific unit — e.g. course overview, syllabus, general reading. Managed separately in Course Notes Management.</div>
      <button class="btn btn-ghost btn-sm" style="margin-top:6px" onclick="tcnOpenFromCourse('${courseId}', null)">📄 Manage course-level notes (${courseNotes.length}) →</button>
    </div>
    <div class="card" style="padding:12px;margin-bottom:10px;border-color:var(--accent)">
      <b style="font-size:13px">Course access settings</b><div class="panel-sub" style="margin:3px 0 8px">A positive fee enables manual payment requests. Module-level Free/Paid controls are saved to the existing access-rule table.</div>
      <div class="field-row" style="grid-template-columns:1fr 1fr 2fr">
       <div class="field-group"><label class="field-label">Fee amount</label><input class="input" id="crs-fee-${courseId}" type="number" min="0" step="0.01" value="${esc(fee.amount ?? 0)}"></div>
       <div class="field-group"><label class="field-label">Currency</label><input class="input" id="crs-currency-${courseId}" value="${esc(fee.currency || "PKR")}"></div>
       <div class="field-group"><label class="field-label">Discount note</label><input class="input" id="crs-discount-${courseId}" value="${esc(fee.discount_note || "")}"></div>
      </div>
      <div class="field-group"><label class="field-label">Course WhatsApp group link</label><input class="input" id="crs-wa-${courseId}" value="${esc(community.whatsapp_group_link || "")}" placeholder="https://chat.whatsapp.com/…"></div>
      <div class="form-actions"><button class="btn btn-primary btn-sm" onclick="crsSaveAccessSettings('${courseId}','${fee.id || ""}')">Save access settings</button><span id="crs-access-msg-${courseId}" class="field-msg"></span></div>
    </div>
    ${modHtml || `<div class="state-msg">No modules yet.</div>`}
    <div class="card" style="padding:12px;display:flex;gap:6px">
      <input class="input" id="crs-mod-title" placeholder="New module title" style="flex:1">
      <button class="btn btn-primary btn-sm" onclick="crsAddModule()">+ Module</button>
    </div>
    <div class="card" style="padding:12px;margin-top:10px;border-color:var(--accent)">
      <div class="fc-head"><h3 style="margin:0;font-size:13px">Course Final Quiz</h3><p class="panel-sub" style="margin:2px 0 0">Passing this (≥75%) auto-issues the completion certificate.</p></div>
      ${finalQuiz
        ? `<button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="crsManageQuiz('${finalQuiz.id}')">📝 Manage final quiz: ${esc(finalQuiz.title)}</button>`
        : `<div style="margin-top:8px;display:flex;gap:6px"><input class="input" id="crs-fq-title" placeholder="Final quiz title" style="flex:1"><button class="btn btn-primary btn-sm" onclick="crsAddFinalQuiz('${courseId}')">+ Create final quiz</button></div>`}
      <div id="crs-quiz-mgr-${finalQuiz?.id || "final-" + courseId}" style="display:none;margin-top:10px"></div>
    </div>`;
}
async function crsSaveAccessSettings(courseId, feeId) {
  window.JC_CRS_ACCESS_SAVING = window.JC_CRS_ACCESS_SAVING || new Set(); if (window.JC_CRS_ACCESS_SAVING.has(courseId)) return; window.JC_CRS_ACCESS_SAVING.add(courseId);
  const msg = $("#crs-access-msg-" + courseId); const amount = Number($("#crs-fee-" + courseId)?.value || 0); const currency = ($("#crs-currency-" + courseId)?.value || "PKR").trim().toUpperCase(); const discount_note = ($("#crs-discount-" + courseId)?.value || "").trim() || null;
  if (!Number.isFinite(amount) || amount < 0) { if (msg) msg.textContent = "Fee amount must be a non-negative number."; window.JC_CRS_ACCESS_SAVING.delete(courseId); return; }
  if (!/^[A-Z]{3,8}$/.test(currency)) { if (msg) msg.textContent = "Enter a valid currency code."; window.JC_CRS_ACCESS_SAVING.delete(courseId); return; }
  const button = document.querySelector(`[onclick*="crsSaveAccessSettings('${String(courseId).replace(/'/g, "\\'")}")"]`); if (button) { button.disabled = true; button.textContent = "Saving…"; }
  try {
    const row = { course_id: courseId, fee_type: "one_time", amount, currency, discount_note, is_active: true };
    const result = feeId ? await supabase.from("course_fees").update(row).eq("id", feeId).select("id") : await supabase.from("course_fees").insert(row).select("id");
    if (result.error) throw result.error; if (!result.data || !result.data.length) throw new Error("Fee was not saved — check your permission.");
    const link = ($("#crs-wa-" + courseId)?.value || "").trim() || null; const community = await supabase.from("course_community_settings").upsert({ course_id: courseId, whatsapp_group_link: link }, { onConflict: "course_id" }).select("course_id");
    if (community.error) throw new Error("Fee saved, but WhatsApp link failed: " + jcErrMsg(community.error));
    if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Saved."; } toast("Course access settings saved.");
  } catch (err) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err); } }
  finally { window.JC_CRS_ACCESS_SAVING.delete(courseId); if (button) { button.disabled = false; button.textContent = "Save access settings"; } }
}
async function crsSaveModuleAccess(moduleId, courseId) {
  window.JC_CRS_MODULE_SAVING = window.JC_CRS_MODULE_SAVING || new Set(); const key = courseId + ":" + moduleId; if (window.JC_CRS_MODULE_SAVING.has(key)) return; window.JC_CRS_MODULE_SAVING.add(key);
  const access_level = $("#crs-access-" + moduleId)?.value || "free"; const preview_enabled = !!$("#crs-preview-" + moduleId)?.checked;
  try {
    const { data: existing, error: readError } = await supabase.from("course_access_rules").select("id").eq("course_id", courseId).eq("module_id", moduleId).limit(1);
    if (readError) throw readError;
    const result = existing?.[0] ? await supabase.from("course_access_rules").update({ access_level, preview_enabled }).eq("id", existing[0].id).select("id") : await supabase.from("course_access_rules").insert({ course_id: courseId, module_id: moduleId, access_level, preview_enabled }).select("id");
    if (result.error) throw result.error; if (!result.data || !result.data.length) throw new Error("Module access was not saved — check your permission."); toast("Module access saved.");
  } catch (err) { toast("Module access save failed: " + jcErrMsg(err), true); }
  finally { window.JC_CRS_MODULE_SAVING.delete(key); }
}
window.crsSaveAccessSettings = crsSaveAccessSettings; window.crsSaveModuleAccess = crsSaveModuleAccess;

async function crsAddUnitQuiz(unitId, courseId) {
  const title = val("crs-uq-title-" + unitId); if (!title) return;
  const r = await supabase.from("quizzes").insert({ title, unit_id: unitId, course_id: courseId, quiz_kind: "unit_quiz" });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  crsOpenCourse(CRS_OPEN_COURSE);
}
async function crsAddFinalQuiz(courseId) {
  const title = val("crs-fq-title"); if (!title) return;
  const r = await supabase.from("quizzes").insert({ title, course_id: courseId, quiz_kind: "course_final" });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  crsOpenCourse(CRS_OPEN_COURSE);
}
async function crsManageQuiz(quizId) {
  const box = $("#crs-quiz-mgr-" + quizId); if (!box) return;
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: qs, error } = await supabase.from("quiz_questions").select("*").eq("quiz_id", quizId).order("created_at");
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  box.innerHTML = `
    <div style="font-size:12px;color:var(--muted);margin-bottom:6px">${(qs || []).length} question(s)</div>
    ${(qs || []).map((q, i) => `<div style="font-size:12.5px;margin-bottom:6px;padding:6px 8px;background:var(--surface-2);border-radius:6px">
      <b>${i + 1}. ${esc(q.question_text)}</b>
      <div style="margin-left:12px;margin-top:3px">${(q.options || []).map((o, oi) => `<div style="${oi === q.correct_option_index ? "color:var(--accent);font-weight:600" : ""}">${oi === q.correct_option_index ? "✓" : "○"} ${esc(o)}</div>`).join("")}</div>
    </div>`).join("")}
    <div class="card" style="padding:10px;margin-top:8px">
      <input class="input" id="qz-q-text-${quizId}" placeholder="Question text" style="margin-bottom:6px">
      <div class="field-row" style="grid-template-columns:1fr 1fr">
        <input class="input" id="qz-q-opt0-${quizId}" placeholder="Option A">
        <input class="input" id="qz-q-opt1-${quizId}" placeholder="Option B">
        <input class="input" id="qz-q-opt2-${quizId}" placeholder="Option C">
        <input class="input" id="qz-q-opt3-${quizId}" placeholder="Option D">
      </div>
      <div style="display:flex;gap:6px;align-items:center;margin-top:6px">
        <label class="field-label" style="margin:0">Correct option:</label>
        <select class="input" id="qz-q-correct-${quizId}" style="width:80px"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select>
        <input class="input" id="qz-q-expl-${quizId}" placeholder="Explanation (optional)" style="flex:1">
        <button class="btn btn-primary btn-sm" onclick="crsAddQuizQuestion('${quizId}')">+ Add question</button>
      </div>
    </div>`;
}
async function crsAddQuizQuestion(quizId) {
  const text = val("qz-q-text-" + quizId); if (!text) return;
  const options = [0,1,2,3].map(i => val("qz-q-opt" + i + "-" + quizId)).filter(Boolean);
  if (options.length < 2) { toast("At least 2 options required.", true); return; }
  const correct = Number($("#qz-q-correct-" + quizId).value);
  const r = await supabase.from("quiz_questions").insert({ quiz_id: quizId, question_text: text, options, correct_option_index: correct, explanation: val("qz-q-expl-" + quizId) || null });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  crsManageQuiz(quizId); // close
  crsManageQuiz(quizId); // reopen refreshed
}
async function crsAddModule() {
  const title = val("crs-mod-title"); if (!title || !CRS_OPEN_COURSE) return;
  const r = await supabase.from("course_modules").insert({ course_id: CRS_OPEN_COURSE, title, status: "published" });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  crsOpenCourse(CRS_OPEN_COURSE);
}
async function crsAddUnit(moduleId) {
  const title = val("crs-unit-title-" + moduleId); if (!title) return;
  const r = await supabase.from("course_units").insert({ module_id: moduleId, title, status: "published" });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  crsOpenCourse(CRS_OPEN_COURSE);
}
async function crsAddLecture(unitId) {
  const title = val("crs-lec-title-" + unitId); if (!title) return;
  const video_url = val("crs-lec-video-" + unitId) || null;
  const durStr = val("crs-lec-dur-" + unitId);
  const r = await supabase.from("lectures").insert({ unit_id: unitId, title, video_url, duration_minutes: durStr ? Number(durStr) : null, status: "published" });
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  crsOpenCourse(CRS_OPEN_COURSE);
}
// Zoom/Google Meet live link + recording link, editable per lecture by whoever can
// manage this course (teacher/admin) — kept as a collapsed row so the lecture list
// stays compact until someone actually needs to add/change a link.
function crsToggleLectureEdit(lectureId) {
  const box = $("#crs-lec-edit-" + lectureId); if (!box) return;
  box.style.display = box.style.display === "none" ? "flex" : "none";
}
window.crsToggleLectureEdit = crsToggleLectureEdit;
async function crsSaveLectureLinks(lectureId, courseId) {
  const video_url = val("crs-lec-edit-video-" + lectureId) || null;
  const live_link = val("crs-lec-edit-live-" + lectureId) || null;
  const recording_url = val("crs-lec-edit-rec-" + lectureId) || null;
  const durStr = val("crs-lec-edit-dur-" + lectureId);
  const r = await supabase.from("lectures").update({
    video_url, live_link, recording_url, duration_minutes: durStr ? Number(durStr) : null,
  }).eq("id", lectureId).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this course.", true); return; }
  toast("Lecture links saved.");
  crsOpenCourse(courseId || CRS_OPEN_COURSE);
}
window.crsSaveLectureLinks = crsSaveLectureLinks;

// ======================================================================
// Admin: Unit Notes (lecture_notes) — manual Tiptap notes + file uploads
// ======================================================================
let NE_UNIT_ID = null, NE_COURSE_ID = null, NE_WEBINAR_ID = null, NE_NOTE_ID = null, NE_EDITOR = null, NE_AUTOSAVE_TIMER = null, NE_CATS_LOADED = false, NE_COURSES_LOADED = false;
const NE_MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
const NE_ALLOWED_FILE_EXT = [".pdf", ".doc", ".docx"];
function neShowStatus(msg, isError) {
  const el = $("#ne-status-msg"); if (!el) return;
  el.style.display = msg ? "" : "none";
  el.style.color = isError ? "var(--danger)" : "var(--ok, #2e7d32)";
  el.textContent = msg || "";
}
function neShowFieldError(msg) {
  const el = $("#ne-field-error"); if (!el) return;
  el.style.display = msg ? "" : "none";
  el.textContent = msg || "";
}
function neClearFieldError() { neShowFieldError(""); }
// Validates extension + size client-side before we ever hit storage — the
// accept="" attribute on the file input is a hint, not an enforcement, so we
// check again here and again (type + size) is enforced server-side via a
// storage policy on the lecture-notes-files bucket.
function neValidateFile(file) {
  if (!file) return "Choose a file to upload.";
  const ext = "." + (file.name.split(".").pop() || "").toLowerCase();
  if (!NE_ALLOWED_FILE_EXT.includes(ext)) return "Only PDF or Word (.pdf, .doc, .docx) files are allowed.";
  if (file.size > NE_MAX_FILE_BYTES) return "File is too large — the maximum is 20 MB.";
  return null;
}
async function neLoadCourses() {
  const sel = $("#ne-course"); if (!sel) return;
  const { data } = await supabase.from("courses").select("id,title").order("sort_order");
  sel.innerHTML = `<option value="">Course / Subject (optional)</option>` + (data || []).map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join("");
  NE_COURSES_LOADED = true;
}
const NOTES_BUCKET = "lecture-notes-files";

function crsNotesBlockForUnit(unitId, notes) {
  const list = (notes || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return `
    <div style="margin:8px 0 0 10px">
      ${list.map(n => `<div class="note-list-row">
        <span>📄 ${esc(n.title)} ${n.note_type === "file" ? `<span style="color:var(--muted)">(${esc(n.file_name || "file")})</span>` : ""}</span>
        <span style="display:flex;align-items:center;gap:6px">
          <span class="note-status-pill ${esc(n.status)}">${esc(n.status)}</span>
          ${n.status !== "published" ? `<button class="btn btn-ghost btn-sm" onclick="crsQuickPublish('${n.id}','${unitId}',null)">Publish</button>` : ""}
          <button class="btn btn-ghost btn-sm" onclick="neOpenExisting('${n.id}','${unitId}')">Edit</button>
          <button class="btn btn-ghost btn-sm" onclick="crsDeleteNote('${n.id}','${unitId}')">Delete</button>
        </span>
      </div>`).join("")}
      <button class="btn btn-ghost btn-sm" style="margin-top:4px" onclick="neOpenNew('${unitId}')">+ Note</button>
    </div>`;
}
// One-click publish directly from the course/unit notes list, so a draft never
// gets stranded if the editor modal was already closed (see neUploadFile).
// Mirrors neTogglePublish's own permission handling, but doesn't require the
// modal to be open; defers to RLS for the actual authorization check.
async function crsQuickPublish(noteId, unitId, courseId) {
  const r = await supabase.from("lecture_notes").update({ status: "published" }).eq("id", noteId).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this note.", true); return; }
  toast("Published.");
  neRefreshParentView();
}

// For a course/webinar-level note (NE_UNIT_ID is null), create the matching
// row in note_targets — this is what RLS (lecture_note_is_accessible) and the
// admin/student note lists actually key off, since lecture_notes itself has
// no course_id/webinar_id columns.
async function neCreateTargetIfNeeded(noteId) {
  if (NE_UNIT_ID) return; // unit-level notes don't use note_targets
  const target = NE_WEBINAR_ID ? { webinar_id: NE_WEBINAR_ID } : { course_id: NE_COURSE_ID || CRS_OPEN_COURSE };
  if (!target.webinar_id && !target.course_id) return;
  const r = await supabase.from("note_targets").insert({ lecture_note_id: noteId, ...target });
  if (r.error) toast("Note saved, but linking it failed: " + jcErrMsg(r.error), true);
}

// Refresh whichever notes context the editor modal was opened from.
function neRefreshParentView() {
  if (NE_WEBINAR_ID) { tcnOpenFromWebinar(NE_WEBINAR_ID); }
  else if (CRS_OPEN_COURSE && $("#pn-teachercoursenotes") && $("#pn-teachercoursenotes").style.display !== "none") tcnLoadCourseNotes(CRS_OPEN_COURSE);
  else if (CRS_OPEN_COURSE) crsOpenCourse(CRS_OPEN_COURSE);
  else if ($("#cnh-list")) cnhApplyFilters?.();
}

function crsNotesBlockForCourse(courseId, notes) {
  const list = (notes || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return `
    <div style="margin:8px 0 0 10px">
      ${list.map(n => `<div class="note-list-row">
        <span>📄 ${esc(n.title)} ${n.note_type === "file" ? `<span style="color:var(--muted)">(${esc(n.file_name || "file")})</span>` : ""}</span>
        <span style="display:flex;align-items:center;gap:6px">
          <span class="note-status-pill ${esc(n.status)}">${esc(n.status)}</span>
          ${n.status !== "published" ? `<button class="btn btn-ghost btn-sm" onclick="crsQuickPublish('${n.id}', null, '${courseId}')">Publish</button>` : ""}
          <button class="btn btn-ghost btn-sm" onclick="neOpenExisting('${n.id}', null, '${courseId}')">Edit</button>
          <button class="btn btn-ghost btn-sm" onclick="crsDeleteNote('${n.id}', null)">Delete</button>
        </span>
      </div>`).join("")}
      <button class="btn btn-ghost btn-sm" style="margin-top:4px" onclick="neOpenNew(null, '${courseId}')">+ Course Note</button>
    </div>`;
}

async function neLoadCategories() {
  const sel = $("#ne-category"); if (!sel) return;
  const { data } = await supabase.from("note_categories").select("id,name,name_urdu").order("sort_order");
  sel.innerHTML = (data || []).map(c => `<option value="${c.id}">${esc(c.name)}${c.name_urdu ? " / " + esc(c.name_urdu) : ""}</option>`).join("");
  NE_CATS_LOADED = true;
}

// ---- Admin: Note Category Management (add / rename / reorder / delete) ----
async function ncOpen() {
  $("#note-category-modal")?.classList?.add("show");
  await ncRefresh();
}
async function ncClose() {
  $("#note-category-modal")?.classList?.remove("show");
  // Permissions may have just changed — refresh the cached grid so the Course
  // Notes list's buttons (Edit/Publish/Delete) reflect it without a full reload.
  if ($("#cnh-list")) { await cnhLoadCatPerms(); cnhApplyFilters(); }
}
const NC_PERM_ACTIONS = [["can_view", "View"], ["can_upload", "Upload"], ["can_edit", "Edit"], ["can_publish", "Publish"], ["can_download", "Download"], ["can_delete", "Delete"]];
const NC_PERM_ROLES = ["teacher", "student", "client"];

async function ncRefresh() {
  const box = $("#nc-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const [{ data, error }, { data: perms, error: permsErr }] = await Promise.all([
    supabase.from("note_categories").select("id,name,name_urdu,sort_order").order("sort_order"),
    supabase.from("category_role_permissions").select("*"),
  ]);
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const list = data || [];
  const permMap = {};
  (perms || []).forEach(p => { (permMap[p.category_id] ||= {})[p.role] = p; });
  const permsUnavailable = !!permsErr;
  box.innerHTML = (list.length ? list.map((c, i) => `
    <div class="ds-section-block" style="margin-bottom:8px;padding:8px 10px">
      <div class="note-list-row" style="gap:6px;padding:0">
        <input class="input" style="flex:2;min-width:0" value="${esc(c.name)}" onchange="ncRename('${c.id}', this.value, null)">
        <input class="input" style="flex:2;min-width:0" value="${esc(c.name_urdu || "")}" placeholder="Urdu" onchange="ncRename('${c.id}', null, this.value)">
        <button class="btn btn-ghost btn-sm" ${i === 0 ? "disabled" : ""} onclick="ncMove('${c.id}', -1)" title="Move up">↑</button>
        <button class="btn btn-ghost btn-sm" ${i === list.length - 1 ? "disabled" : ""} onclick="ncMove('${c.id}', 1)" title="Move down">↓</button>
        <button class="btn btn-ghost btn-sm" onclick="ncDelete('${c.id}')" title="Delete">🗑</button>
      </div>
      <button type="button" class="jc-perm-toggle" data-nc-perm-toggle="${c.id}">Permissions ▾</button>
      <div id="nc-perm-${c.id}" style="display:none">
        ${permsUnavailable
          ? `<div class="state-msg" style="font-size:11px;padding:6px 0">Per-category permissions aren't set up in the database yet — run the migration, then this grid will work.</div>`
          : `<table class="jc-perm-grid"><thead><tr><th>Role</th>${NC_PERM_ACTIONS.map(a => `<th>${a[1]}</th>`).join("")}</tr></thead><tbody>
            ${NC_PERM_ROLES.map(role => `<tr><td>${role[0].toUpperCase() + role.slice(1)}</td>
              ${NC_PERM_ACTIONS.map(([field]) => {
                const checked = permMap[c.id]?.[role]?.[field];
                return `<td><input type="checkbox" ${checked ? "checked" : ""} onchange="ncSetPerm('${c.id}','${role}','${field}', this.checked)"></td>`;
              }).join("")}</tr>`).join("")}
          </tbody></table>
          <p style="font-size:10.5px;color:var(--muted);margin:4px 0 0">Admin always has full access to every category. These checkboxes are enforced by the database — turning one off also blocks that action at the API level, not just in this screen.</p>`}
      </div>
    </div>`).join("") : `<div class="state-msg">No categories yet — add one below.</div>`);
  box.querySelectorAll("[data-nc-perm-toggle]").forEach(btn => {
    btn.addEventListener("click", () => {
      const panel = $("#nc-perm-" + btn.dataset.ncPermToggle);
      const open = panel.style.display !== "none";
      panel.style.display = open ? "none" : "";
      btn.textContent = open ? "Permissions ▾" : "Permissions ▴";
    });
  });
}
async function ncSetPerm(categoryId, role, field, value) {
  const payload = { category_id: categoryId, role, [field]: value };
  const r = await supabase.from("category_role_permissions").upsert(payload, { onConflict: "category_id,role" });
  if (r.error) { toast("Could not save permission: " + jcErrMsg(r.error), true); await ncRefresh(); return; }
  toast("Permission updated.");
}
async function ncAdd() {
  const name = val("nc-new-name"); if (!name) { toast("Category name is required.", true); return; }
  const name_urdu = val("nc-new-name-urdu") || null;
  const { data: existing } = await supabase.from("note_categories").select("sort_order").order("sort_order", { ascending: false }).limit(1);
  const sort_order = existing && existing.length ? existing[0].sort_order + 1 : 0;
  const r = await supabase.from("note_categories").insert({ name, name_urdu, sort_order }).select().single();
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  // Seed a default permission row per role so the new category behaves sensibly
  // (student/client can view+download; teacher can upload+edit) until Admin tunes it.
  if (r.data?.id) {
    await supabase.from("category_role_permissions").upsert(
      NC_PERM_ROLES.map(role => ({
        category_id: r.data.id, role,
        can_view: true, can_upload: role === "teacher", can_edit: role === "teacher",
        can_publish: false, can_download: true, can_delete: false,
      })), { onConflict: "category_id,role" });
  }
  $("#nc-new-name").value = ""; $("#nc-new-name-urdu").value = "";
  await ncRefresh();
  if (NE_CATS_LOADED) await neLoadCategories();
}
async function ncRename(id, name, name_urdu) {
  const payload = {};
  if (name !== null) payload.name = name;
  if (name_urdu !== null) payload.name_urdu = name_urdu || null;
  const r = await supabase.from("note_categories").update(payload).eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (NE_CATS_LOADED) await neLoadCategories();
}
async function ncMove(id, direction) {
  const { data: list } = await supabase.from("note_categories").select("id,sort_order").order("sort_order");
  if (!list) return;
  const idx = list.findIndex(c => c.id === id);
  const swapIdx = idx + direction;
  if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return;
  const a = list[idx], b = list[swapIdx];
  await supabase.from("note_categories").update({ sort_order: b.sort_order }).eq("id", a.id);
  await supabase.from("note_categories").update({ sort_order: a.sort_order }).eq("id", b.id);
  await ncRefresh();
  if (NE_CATS_LOADED) await neLoadCategories();
}
async function ncDelete(id) {
  if (!(await confirmModal("Delete this category?", "Notes already using it will keep their reference but show no category label."))) return;
  const r = await supabase.from("note_categories").delete().eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  await ncRefresh();
  if (NE_CATS_LOADED) await neLoadCategories();
}

function neResetModal() {
  NE_NOTE_ID = null; NE_WEBINAR_ID = null;
  $("#ne-title-h").textContent = "New Note";
  $("#ne-title").value = ""; $("#ne-description").value = "";
  $("#ne-course").value = ""; $("#ne-class-semester").value = "";
  $("#ne-type-chooser").style.display = "flex";
  $("#ne-manual-wrap").style.display = "none";
  $("#ne-file-wrap").style.display = "none";
  $("#ne-save-btn").style.display = "none";
  $("#ne-upload-btn").style.display = "none";
  $("#ne-publish-btn").style.display = "none";
  $("#ne-status-pill").style.display = "none";
  $("#ne-file-current").innerHTML = "";
  $("#ne-file-input").value = "";
  $("#ne-upload-progress").style.display = "none";
  neShowStatus(""); neClearFieldError();
  if (NE_EDITOR) { NE_EDITOR.destroy(); NE_EDITOR = null; }
  if (NE_AUTOSAVE_TIMER) { clearTimeout(NE_AUTOSAVE_TIMER); NE_AUTOSAVE_TIMER = null; }
}

async function neOpenNew(unitId, courseId, webinarId) {
  neResetModal();
  NE_UNIT_ID = unitId || null; NE_COURSE_ID = courseId || null; NE_WEBINAR_ID = webinarId || null;
  if (!NE_CATS_LOADED) await neLoadCategories();
  if (!NE_COURSES_LOADED) await neLoadCourses();
  if (courseId) $("#ne-course").value = courseId;
  $("#note-editor-modal")?.classList?.add("show");
}

async function neOpenExisting(noteId, unitId, courseId, webinarId) {
  neResetModal();
  NE_UNIT_ID = unitId || null; NE_COURSE_ID = courseId || null; NE_WEBINAR_ID = webinarId || null; NE_NOTE_ID = noteId;
  if (!NE_CATS_LOADED) await neLoadCategories();
  if (!NE_COURSES_LOADED) await neLoadCourses();
  const { data: n, error } = await supabase.from("lecture_notes").select("*").eq("id", noteId).single();
  if (error || !n) { toast(jcErrMsg(error) || "Could not load note.", true); return; }
  $("#ne-title-h").textContent = "Edit Note";
  $("#ne-title").value = n.title || "";
  $("#ne-description").value = n.description || "";
  $("#ne-category").value = n.category_id || "";
  $("#ne-course").value = n.course_id || "";
  $("#ne-class-semester").value = n.class_semester || "";
  $("#ne-type-chooser").style.display = "none";
  $("#note-editor-modal")?.classList?.add("show");
  neShowPublishControls(n.status);
  const role = window.JC_CURRENT_ROLE || "student";
  if (!CNH_IS_ADMIN && !cnhCan("can_publish", n.category_id, role)) {
    $("#ne-publish-btn").style.display = "none";
    neShowStatus("Publishing this category is controlled by Admin — your changes are saved as a draft for Admin to review.");
  }
  if (n.note_type === "manual") {
    neBuildEditor(n.content_json || null);
    $("#ne-manual-wrap").style.display = "";
    $("#ne-save-btn").style.display = "";
  } else {
    $("#ne-file-wrap").style.display = "";
    $("#ne-file-current").innerHTML = `Current file: <b>${esc(n.file_name || "")}</b>`;
    $("#ne-upload-btn").style.display = "";
    $("#ne-upload-btn").textContent = "Replace file";
  }
}

function neShowPublishControls(status) {
  const pill = $("#ne-status-pill"); pill.style.display = ""; pill.className = "note-status-pill " + status; pill.textContent = status;
  const btn = $("#ne-publish-btn"); btn.style.display = "";
  btn.textContent = status === "published" ? "Unpublish" : "Publish";
}

function neStartManual() {
  $("#ne-type-chooser").style.display = "none";
  $("#ne-manual-wrap").style.display = "";
  $("#ne-save-btn").style.display = "";
  neBuildEditor(null);
}
function neStartFile() {
  $("#ne-type-chooser").style.display = "none";
  $("#ne-file-wrap").style.display = "";
  $("#ne-upload-btn").style.display = "";
}

function neBuildEditor(initialJSON) {
  if (NE_EDITOR) { NE_EDITOR.destroy(); }
  NE_EDITOR = new Editor({
    element: $("#ne-editor"),
    extensions: [
      StarterKit, Underline,
      Highlight.configure({ multicolor: false }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TextStyle, FontSize,
      Link.configure({ openOnClick: false, autolink: true }),
      Placeholder.configure({ placeholder: "Start writing the note…" }),
    ],
    content: initialJSON || "",
    onUpdate: () => { neScheduleAutosave(); neRefreshToolbarState(); },
    onSelectionUpdate: () => neRefreshToolbarState(),
  });
  neRenderToolbar();
  neRefreshToolbarState();
}

function neRenderToolbar() {
  const tb = $("#ne-toolbar");
  tb.innerHTML = `
    <select onchange="neSetHeading(this.value)">
      <option value="p">Paragraph</option><option value="1">Heading 1</option><option value="2">Heading 2</option><option value="3">Heading 3</option>
    </select>
    <select onchange="neSetFontSize(this.value)">
      <option value="">Size</option><option value="12px">12</option><option value="14px">14</option><option value="16px">16</option><option value="18px">18</option><option value="22px">22</option><option value="28px">28</option>
    </select>
    <span class="sep"></span>
    <button data-cmd="bold" onclick="neCmd('bold')"><b>B</b></button>
    <button data-cmd="italic" onclick="neCmd('italic')"><i>I</i></button>
    <button data-cmd="underline" onclick="neCmd('underline')"><u>U</u></button>
    <button data-cmd="highlight" onclick="neCmd('highlight')">🖍️ Highlight</button>
    <span class="sep"></span>
    <button data-cmd="bulletList" onclick="neCmd('bulletList')">• List</button>
    <button data-cmd="orderedList" onclick="neCmd('orderedList')">1. List</button>
    <button data-cmd="blockquote" onclick="neCmd('blockquote')">❝ Quote</button>
    <span class="sep"></span>
    <button data-cmd="alignLeft" onclick="neAlign('left')">⟸</button>
    <button data-cmd="alignCenter" onclick="neAlign('center')">≡</button>
    <button data-cmd="alignRight" onclick="neAlign('right')">⟹</button>
    <span class="sep"></span>
    <button onclick="neSetLink()">🔗 Link</button>
    <button onclick="neCmd('clearNodes')">Clear</button>
    <span class="sep"></span>
    <button onclick="NE_EDITOR.chain().focus().undo().run()">↶ Undo</button>
    <button onclick="NE_EDITOR.chain().focus().redo().run()">↷ Redo</button>`;
}
function neCmd(name) {
  if (!NE_EDITOR) return;
  const c = NE_EDITOR.chain().focus();
  if (name === "bold") c.toggleBold().run();
  else if (name === "italic") c.toggleItalic().run();
  else if (name === "underline") c.toggleUnderline().run();
  else if (name === "highlight") c.toggleHighlight().run();
  else if (name === "bulletList") c.toggleBulletList().run();
  else if (name === "orderedList") c.toggleOrderedList().run();
  else if (name === "blockquote") c.toggleBlockquote().run();
  else if (name === "clearNodes") { c.clearNodes().unsetAllMarks().run(); }
  neRefreshToolbarState();
}
function neSetHeading(v) {
  if (!NE_EDITOR) return;
  if (v === "p") NE_EDITOR.chain().focus().setParagraph().run();
  else NE_EDITOR.chain().focus().toggleHeading({ level: Number(v) }).run();
}
function neSetFontSize(v) {
  if (!NE_EDITOR) return;
  if (!v) NE_EDITOR.chain().focus().unsetFontSize().run();
  else NE_EDITOR.chain().focus().setFontSize(v).run();
}
function neAlign(dir) { if (NE_EDITOR) NE_EDITOR.chain().focus().setTextAlign(dir).run(); }
function neSetLink() {
  if (!NE_EDITOR) return;
  const prev = NE_EDITOR.getAttributes("link").href || "";
  const url = prompt("Link URL (leave empty to remove):", prev);
  if (url === null) return;
  if (!url) NE_EDITOR.chain().focus().unsetLink().run();
  else NE_EDITOR.chain().focus().setLink({ href: url }).run();
}
function neRefreshToolbarState() {
  if (!NE_EDITOR) return;
  const tb = $("#ne-toolbar"); if (!tb) return;
  [["bold","bold"],["italic","italic"],["underline","underline"],["highlight","highlight"],["bulletList","bulletList"],["orderedList","orderedList"],["blockquote","blockquote"]]
    .forEach(([key, mark]) => { const b = tb.querySelector(`[data-cmd="${key}"]`); if (b) b?.classList?.toggle("is-active", NE_EDITOR.isActive(mark)); });
}

function neScheduleAutosave() {
  if (!NE_NOTE_ID) return; // only autosave once a draft row exists
  if (NE_AUTOSAVE_TIMER) clearTimeout(NE_AUTOSAVE_TIMER);
  $("#ne-autosave-status").textContent = "Saving…";
  NE_AUTOSAVE_TIMER = setTimeout(async () => {
    const r = await supabase.from("lecture_notes").update({ content_json: NE_EDITOR.getJSON() }).eq("id", NE_NOTE_ID).select("id");
    $("#ne-autosave-status").textContent = r.error ? "Could not auto-save: " + jcErrMsg(r.error)
      : (!r.data || !r.data.length) ? "Could not auto-save: you may have lost edit permission on this note."
      : "Draft auto-saved " + new Date().toLocaleTimeString();
  }, 1500);
}

// First manual save: creates the draft row (so autosave has an id to target),
// every subsequent change auto-saves via neScheduleAutosave().
// Shared required-field check for both the manual-write and file-upload paths.
// Category is required (not just title) because every DB permission check —
// upload/edit/publish/delete — is keyed off category_id; an uncategorised
// note can't be governed by Admin's category permission grid.
function neValidateRequiredFields() {
  const title = val("ne-title");
  const category = $("#ne-category").value;
  if (!title) return "Title is required.";
  if (!category) return "Category is required.";
  return null;
}

async function neManualSaveNow() {
  neClearFieldError();
  const fieldErr = neValidateRequiredFields();
  if (fieldErr) { neShowFieldError(fieldErr); return; }
  const payload = {
    title: val("ne-title"), description: val("ne-description") || null,
    category_id: $("#ne-category").value || null,
    course_id: $("#ne-course")?.value || null,
    class_semester: val("ne-class-semester") || null,
    note_type: "manual", content_json: NE_EDITOR ? NE_EDITOR.getJSON() : null,
  };
  neShowStatus("Saving…");
  if (NE_NOTE_ID) {
    const r = await supabase.from("lecture_notes").update(payload).eq("id", NE_NOTE_ID).select("id");
    if (r.error) { neShowStatus(jcErrMsg(r.error), true); return; }
    if (!r.data || !r.data.length) { neShowStatus("Nothing was saved — permission issue?", true); return; }
    neShowStatus("Saved ✓"); toast("Saved.");
  } else {
    const { data: { user } = {} } = await supabase.auth.getUser();
    const r = await supabase.from("lecture_notes").insert({ ...payload, unit_id: NE_UNIT_ID, status: "draft", created_by: user?.id || null }).select().single();
    if (r.error) { neShowStatus(jcErrMsg(r.error), true); return; }
    NE_NOTE_ID = r.data.id;
    await neCreateTargetIfNeeded(NE_NOTE_ID);
    neShowPublishControls("draft");
    neShowStatus("Draft created — further edits auto-save."); toast("Draft created — further edits auto-save.");
  }
  neRefreshParentView();
}

async function neUploadFile() {
  neClearFieldError();
  const fieldErr = neValidateRequiredFields();
  if (fieldErr) { neShowFieldError(fieldErr); return; }
  const fileInput = $("#ne-file-input");
  const file = fileInput.files[0];
  if (!file && !NE_NOTE_ID) { neShowFieldError("Choose a file to upload."); return; }
  if (file) {
    const fileErr = neValidateFile(file);
    if (fileErr) { neShowFieldError(fileErr); return; }
  }
  let storage_path, file_name, file_type, file_size_bytes;
  const uploadBtn = $("#ne-upload-btn");
  if (file) {
    uploadBtn.disabled = true; uploadBtn.textContent = "Uploading…";
    $("#ne-upload-progress").style.display = "";
    neShowStatus("Uploading file…");
    const neStorageFolder = NE_UNIT_ID || (NE_WEBINAR_ID ? "webinar-" + NE_WEBINAR_ID : ((NE_COURSE_ID || CRS_OPEN_COURSE) ? "course-" + (NE_COURSE_ID || CRS_OPEN_COURSE) : "unattached"));
    const path = `${neStorageFolder}/${Date.now()}_${file.name.replace(/[^\w.\-]/g, "_")}`;
    const up = await supabase.storage.from(NOTES_BUCKET).upload(path, file, { upsert: false });
    $("#ne-upload-progress").style.display = "none";
    uploadBtn.disabled = false; uploadBtn.textContent = NE_NOTE_ID ? "Replace file" : "Upload & save";
    if (up.error) { neShowStatus("Upload failed: " + jcErrMsg(up.error), true); return; }
    storage_path = path; file_name = file.name; file_type = file.type; file_size_bytes = file.size;
  }
  const payload = {
    title: val("ne-title"), description: val("ne-description") || null,
    category_id: $("#ne-category").value || null,
    course_id: $("#ne-course")?.value || null,
    class_semester: val("ne-class-semester") || null,
    note_type: "file",
    ...(file ? { storage_path, file_name, file_type, file_size_bytes } : {}),
  };
  neShowStatus("Saving…");
  const wasNewNote = !NE_NOTE_ID;
  let r;
  if (NE_NOTE_ID) {
    r = await supabase.from("lecture_notes").update(payload).eq("id", NE_NOTE_ID).select("id").maybeSingle();
  } else {
    const { data: { user } = {} } = await supabase.auth.getUser();
    r = await supabase.from("lecture_notes").insert({ ...payload, unit_id: NE_UNIT_ID, status: "draft", created_by: user?.id || null }).select().single();
  }
  if (r.error) { neShowStatus(jcErrMsg(r.error), true); return; }
  if (!wasNewNote && !r.data) { neShowStatus("Nothing was saved — check you still have edit permission on this note.", true); return; }
  if (wasNewNote && r.data) { NE_NOTE_ID = r.data.id; await neCreateTargetIfNeeded(NE_NOTE_ID); }
  neShowStatus("Saved ✓"); toast("Saved.");
  if (wasNewNote) {
    // Keep the modal open on first upload (instead of closing it) so the Publish
    // button is actually reachable — previously neClose() ran here, leaving every
    // uploaded note stuck in "draft" with no way to publish it without reopening
    // the note separately via neOpenExisting().
    $("#ne-title-h").textContent = "Edit Note";
    neShowPublishControls("draft");
    uploadBtn.textContent = "Replace file";
    const role = window.JC_CURRENT_ROLE || "student";
    if (!CNH_IS_ADMIN && !cnhCan("can_publish", payload.category_id, role)) {
      $("#ne-publish-btn").style.display = "none";
      neShowStatus("Publishing this category is controlled by Admin — your upload is saved as a draft for Admin to review.");
    }
  } else {
    neClose();
  }
  neRefreshParentView();
}

async function neTogglePublish() {
  if (!NE_NOTE_ID) return;
  const pill = $("#ne-status-pill");
  const newStatus = pill.textContent.trim() === "published" ? "draft" : "published";
  const r = await supabase.from("lecture_notes").update({ status: newStatus }).eq("id", NE_NOTE_ID).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check you still have permission to edit this note.", true); return; }
  neShowPublishControls(newStatus);
  neRefreshParentView();
}

async function crsDeleteNote(noteId, unitId) {
  if (!(await confirmModal("Delete this note?", "This cannot be undone. If it has an uploaded file, the file is also removed."))) return;
  const { data: n } = await supabase.from("lecture_notes").select("storage_path").eq("id", noteId).single();
  if (n && n.storage_path) await supabase.storage.from(NOTES_BUCKET).remove([n.storage_path]);
  const r = await supabase.from("lecture_notes").delete().eq("id", noteId);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  neRefreshParentView();
}

function neClose() {
  $("#note-editor-modal")?.classList?.remove("show");
  neResetModal();
}

// ---- Admin: Student IDs ----
async function loadStudentOptions(selectId) {
  const sel = $(selectId); if (!sel) return;
  const { data } = await supabase.from("profiles").select("id, full_name").order("full_name");
  sel.innerHTML = `<option value="">Select student…</option>` + (data || []).map(p => `<option value="${p.id}">${esc(p.full_name || p.id)}</option>`).join("");
}
function genIdNumber(type) {
  const prefix = { llb_student: "LLB", judiciary_prep: "JUD", verified_lawyer: "LAW", teacher_staff: "STF", individual: "IND" }[type] || "GEN";
  return `JC-${prefix}-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 90000) + 10000)}`;
}
// Both id_number and certificate_number are randomly generated client-side but UNIQUE at
// the DB level, so a collision (rare but possible) would otherwise surface as a raw
// Postgres error. This retries the insert with a freshly generated number a few times
// before giving up, instead of failing on the first collision.
function isUniqueViolation(err) { return !!err && (err.code === "23505" || /duplicate key value/i.test(err.message || "")); }
async function insertWithUniqueRetry(buildPayload, maxAttempts) {
  const attempts = maxAttempts || 4;
  let lastResult;
  for (let i = 0; i < attempts; i++) {
    lastResult = await supabase.from("student_ids").insert(buildPayload()).select();
    if (!lastResult.error || !isUniqueViolation(lastResult.error)) return lastResult;
  }
  return lastResult;
}
async function insertCertWithUniqueRetry(buildPayload, maxAttempts) {
  const attempts = maxAttempts || 4;
  let lastResult;
  for (let i = 0; i < attempts; i++) {
    lastResult = await supabase.from("certificates").insert(buildPayload()).select();
    if (!lastResult.error || !isUniqueViolation(lastResult.error)) return lastResult;
  }
  return lastResult;
}
async function initStudentIdsAdmin() {
  await loadStudentOptions("#sid-user");
  $("#sid-issue")?.removeEventListener?.("click", () => {});
  loadStudentIdsList();
}
async function nameMap(userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return {};
  const { data } = await supabase.from("profiles").select("id, full_name").in("id", ids);
  const m = {}; (data || []).forEach(p => m[p.id] = p.full_name);
  return m;
}
async function loadStudentIdsList() {
  const list = $("#sid-list");
  const { data, error } = await supabase.from("student_ids").select("*").order("issued_at", { ascending: false });
  if (!list) return;
  if (error) { list.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="loadStudentIdsList()">Try again</button></div>`; return; }
  if (!data.length) { list.innerHTML = `<div class="state-msg">No cards issued yet.</div>`; return; }
  const names = await nameMap(data.map(r => r.user_id));
  list.innerHTML = `<table class="data-table"><thead><tr><th>Student</th><th>ID No.</th><th>Type</th><th>Status</th><th>Valid until</th><th></th></tr></thead><tbody>${data.map(r => `
    <tr><td>${esc(names[r.user_id] || r.user_id)}</td><td>${esc(r.id_number)}</td><td>${esc(r.card_type)}</td><td>${statusBadge(r.status)}</td><td>${r.valid_until || "—"}</td>
    <td>${r.status === "pending_approval" ? `<button class="btn btn-primary btn-sm" data-act="sid-approve" data-id="${r.id}">Approve</button> ` : ""}${(r.status === "active" || r.status === "pending_approval") ? `<button class="btn btn-ghost btn-sm" data-act="sid-revoke" data-id="${r.id}">Revoke</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
}
async function approveStudentId(id) {
  const r = await supabase.from("student_ids").update({ status: "active" }).eq("id", id).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check your admin permission.", true); return; }
  toast("Card approved."); loadStudentIdsList();
}
async function issueStudentId() {
  const msg = $("#sid-msg"); msg.textContent = "";
  const userId = val("sid-user"), type = val("sid-type"), validUntil = val("sid-valid-until");
  if (!userId || !validUntil) { msg.textContent = "Student and valid-until date are required."; return; }
  let photoUrl = null;
  const file = $("#sid-photo-file")?.files?.[0];
  if (file) {
    const path = `${userId}/${Date.now()}-${file.name}`;
    const up = await supabase.storage.from("student-photos").upload(path, file, { upsert: true });
    if (up.error) { msg.textContent = jcErrMsg(up.error); return; }
    photoUrl = supabase.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
  }
  const r = await insertWithUniqueRetry(() => ({ user_id: userId, card_type: type, id_number: genIdNumber(type), valid_until: validUntil, photo_url: photoUrl }));
  if (r.error) { msg.textContent = isUniqueViolation(r.error) ? "Could not generate a unique ID number after several tries — please try again." : jcErrMsg(r.error); return; }
  msg.textContent = "Card issued."; $("#sid-valid-until").value = ""; loadStudentIdsList();
}
// ---- Admin: Identity Verifications (face-liveness selfies, blink counts, student cards) ----
let JC_IDV_STATUS = "pending";
async function initIdentityVerificationsAdmin() {
  JC_IDV_STATUS = "pending";
  document.querySelectorAll("#idv-status-tabs [data-idv-status]").forEach(t => t.classList.toggle("is-active", t.dataset.idvStatus === "pending"));
  loadIdvList();
}
async function loadIdvList() {
  const box = $("#idv-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  let query = supabase.from("identity_verifications").select("*").order("created_at", { ascending: false });
  if (JC_IDV_STATUS !== "all") query = query.eq("status", JC_IDV_STATUS);
  const { data, error } = await query;
  if (error) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="loadIdvList()">Try again</button></div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">No ${JC_IDV_STATUS === "all" ? "" : esc(JC_IDV_STATUS) + " "}identity verifications.</div>`; return; }
  const userIds = [...new Set(data.map(r => r.user_id).filter(Boolean))];
  const { data: profs } = userIds.length ? await supabase.from("profiles").select("id, full_name, role, student_card_url, verification_status, member_id").in("id", userIds) : { data: [] };
  const pmap = {}; (profs || []).forEach(p => pmap[p.id] = p);
  const q = ($("#idv-search")?.value || "").trim().toLowerCase();
  const rows = data.filter(r => {
    if (!q) return true;
    const p = pmap[r.user_id] || {};
    return (p.full_name || "").toLowerCase().includes(q) || (p.email || "").toLowerCase().includes(q);
  });
  if (!rows.length) { box.innerHTML = `<div class="state-msg">No matching identity verifications.</div>`; return; }
  box.innerHTML = `<div class="idv-grid">${rows.map(r => {
    const p = pmap[r.user_id] || {};
    return `
    <div class="card idv-card" data-idv-id="${esc(r.id)}">
      <div class="idv-card-head">
        <div><strong>${esc(p.full_name || r.user_id)}</strong><div class="panel-sub" style="margin:2px 0 0">${esc(p.role || r.role)}${p.member_id ? " · " + esc(p.member_id) : ""}</div></div>
        ${statusBadge(r.status)}
      </div>
      <div class="idv-card-media">
        ${r.selfie_url ? `<a href="${esc(r.selfie_url)}" target="_blank" rel="noopener"><img src="${esc(r.selfie_url)}" alt="${r.method === 'document_upload' ? 'Lawyer credential photo' : 'Liveness selfie'}" class="idv-thumb" loading="lazy"></a><span class="idv-thumb-label">${r.method === 'document_upload' ? 'Credential photo' : 'Liveness selfie'}</span>` : `<div class="idv-thumb idv-thumb-empty">No photo</div>`}
        ${p.student_card_url ? `<a href="${esc(p.student_card_url)}" target="_blank" rel="noopener"><img src="${esc(p.student_card_url)}" alt="Student card" class="idv-thumb" loading="lazy"></a><span class="idv-thumb-label">Student card</span>` : `<div class="idv-thumb idv-thumb-empty">No document</div>`}
      </div>
      <div class="panel-sub" style="margin:8px 0">Method: ${esc(r.method)}${r.method === "face_liveness" ? ` · Blinks detected: <strong>${esc(r.blink_count)}</strong> · Liveness passed: ${r.liveness_passed ? "Yes" : "No"}` : ""} · Submitted ${new Date(r.created_at).toLocaleString()}</div>
      ${r.notes ? `<div class="panel-sub">Note: ${esc(r.notes)}</div>` : ""}
      ${r.status === "pending" ? `
        <div class="form-actions">
          <button class="btn btn-primary btn-sm" type="button" data-act="idv-approve" data-id="${esc(r.id)}">Approve</button>
          <button class="btn btn-ghost btn-sm" type="button" data-act="idv-reject" data-id="${esc(r.id)}">Reject</button>
        </div>` : `<div class="panel-sub">Reviewed ${r.reviewed_at ? new Date(r.reviewed_at).toLocaleString() : ""}</div>`}
    </div>`;
  }).join("")}</div>`;
}
async function reviewIdentityVerification(id, approve) {
  let notes = null;
  if (!approve) { notes = prompt("Reason for rejecting this identity verification (optional):") || null; }
  const { error } = await supabase.rpc("jc_admin_review_identity_verification", { p_id: id, p_approve: approve, p_notes: notes });
  if (error) { toast(jcErrMsg(error), true); return; }
  toast(approve ? "Identity verification approved." : "Identity verification rejected.");
  loadIdvList();
}
document.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-idv-status]");
  if (tab) {
    document.querySelectorAll("#idv-status-tabs [data-idv-status]").forEach(t => t.classList.remove("is-active"));
    tab.classList.add("is-active");
    JC_IDV_STATUS = tab.dataset.idvStatus;
    loadIdvList();
  }
  const ia = e.target.closest("[data-act='idv-approve']"); if (ia) reviewIdentityVerification(ia.dataset.id, true);
  const ir = e.target.closest("[data-act='idv-reject']"); if (ir) reviewIdentityVerification(ir.dataset.id, false);
});
document.addEventListener("input", (e) => { if (e.target.id === "idv-search") loadIdvList(); });

// ---- Admin: Institution Approvals (institution_pending_name -> institutions) ----
async function initInstitutionApprovalsAdmin() {
  loadInstPendingList();
  loadInstApprovedList();
}
async function loadInstPendingList() {
  const box = $("#inst-pending-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("profiles").select("id, full_name, role, institution_pending_name, created_at")
    .not("institution_pending_name", "is", null).order("created_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="loadInstPendingList()">Try again</button></div>`; return; }
  const q = ($("#inst-search")?.value || "").trim().toLowerCase();
  const rows = (data || []).filter(r => (r.institution_pending_name || "").trim().length > 0 &&
    (!q || (r.full_name || "").toLowerCase().includes(q) || (r.institution_pending_name || "").toLowerCase().includes(q)));
  if (!rows.length) { box.innerHTML = `<div class="state-msg">No pending institution submissions.</div>`; return; }
  box.innerHTML = `<div class="card"><div class="table-scroll"><table class="data-table"><thead><tr><th>Submitted by</th><th>Role</th><th>Institution name</th><th>City (optional)</th><th>Submitted</th><th></th></tr></thead><tbody>${rows.map(r => `
    <tr data-inst-profile="${esc(r.id)}">
      <td>${esc(r.full_name || r.id)}</td>
      <td>${esc(r.role || "")}</td>
      <td><strong>${esc(r.institution_pending_name)}</strong></td>
      <td><input class="input" style="max-width:160px" placeholder="City" id="inst-city-${esc(r.id)}"></td>
      <td>${new Date(r.created_at).toLocaleDateString()}</td>
      <td><button class="btn btn-primary btn-sm" type="button" data-act="inst-approve" data-id="${esc(r.id)}">Approve</button> <button class="btn btn-ghost btn-sm" type="button" data-act="inst-reject" data-id="${esc(r.id)}">Reject</button></td>
    </tr>`).join("")}</tbody></table></div></div>`;
}
async function loadInstApprovedList() {
  const box = $("#inst-approved-list"); if (!box) return;
  const { data, error } = await supabase.from("institutions").select("id,name,short_name,city,created_at").order("created_at", { ascending: false }).limit(200);
  if (error) { box.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">No institutions approved yet.</div>`; return; }
  box.innerHTML = `<table class="data-table"><thead><tr><th>Name</th><th>Short name</th><th>City</th><th>Added</th></tr></thead><tbody>${data.map(i => `
    <tr><td>${esc(i.name)}</td><td>${esc(i.short_name || "—")}</td><td>${esc(i.city || "—")}</td><td>${new Date(i.created_at).toLocaleDateString()}</td></tr>`).join("")}</tbody></table>`;
}
async function approveInstitutionPending(profileId) {
  const city = $(`#inst-city-${profileId}`)?.value.trim() || null;
  const { error } = await supabase.rpc("jc_admin_approve_institution", { p_profile_id: profileId, p_short_name: null, p_city: city });
  if (error) { toast(jcErrMsg(error), true); return; }
  toast("Institution approved and linked.");
  loadInstPendingList(); loadInstApprovedList();
}
async function rejectInstitutionPending(profileId) {
  if (!confirm("Reject this institution submission? The user will need to resubmit.")) return;
  const { error } = await supabase.rpc("jc_admin_reject_institution_pending", { p_profile_id: profileId });
  if (error) { toast(jcErrMsg(error), true); return; }
  toast("Submission rejected.");
  loadInstPendingList();
}
document.addEventListener("click", (e) => {
  const ap = e.target.closest("[data-act='inst-approve']"); if (ap) approveInstitutionPending(ap.dataset.id);
  const rj = e.target.closest("[data-act='inst-reject']"); if (rj) rejectInstitutionPending(rj.dataset.id);
});
document.addEventListener("input", (e) => { if (e.target.id === "inst-search") loadInstPendingList(); });

async function revokeStudentId(id) {
  const r = await supabase.from("student_ids").update({ status: "revoked" }).eq("id", id).select("id");
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (!r.data || !r.data.length) { toast("Nothing was saved — check your admin permission.", true); return; }
  toast("Card revoked."); loadStudentIdsList();
}

// ---- Admin: Certificates ----
let JC_CERT_CACHE = []; // the real, already-issued certificates — never placeholders
let JC_CERT_IMAGE_URL = null; // pending image for the certificate being edited/issued
// Teaching Hub → Certificates tab entry point, called from renderPanel() for every
// role. Admin gets the full issue/edit/manage screen (initCertAdmin, unchanged); every
// other role (Teacher, Student, Lawyer, Client, Attendee, Coordinator, Moderator, Staff)
// gets a read-only list of the certificates issued to them — the same thing My Profile
// has always shown, just also reachable from Teaching Hub now.
function openCertificatesHub() {
  const ownBox = $("#cert-hub-own"), adminBox = $("#cert-hub-admin"), sub = $("#cert-hub-sub");
  const isAdmin = window.JC_CURRENT_ROLE === "admin";
  if (ownBox) ownBox.style.display = isAdmin ? "none" : "";
  if (adminBox) adminBox.style.display = isAdmin ? "" : "none";
  if (sub) sub.textContent = isAdmin
    ? "Course-completion certificates auto-issue on a passing Course Final Test; you can also issue or edit one manually here. Only Admin can create, edit or issue — recipients only ever view/download what's issued to them."
    : "Certificates issued to you — course-completion certificates auto-issue on a passing Course Final Test, or Admin may issue one manually. View and download only; nothing here can be edited.";
  if (isAdmin) initCertAdmin(); else loadMyCertificatesHub();
}
async function loadMyCertificatesHub() {
  const box = $("#cert-hub-own"); if (!box) return;
  const user = session?.user;
  if (!user) { box.innerHTML = `<div class="state-msg">Sign in to see your certificates.</div>`; return; }
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const [{ data: profile }, branding, { data: certs, error }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    getBranding(),
    supabase.from("certificates").select("*").eq("user_id", user.id).order("issued_at", { ascending: false }),
  ]);
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!certs || !certs.length) { box.innerHTML = `<div class="state-msg">No certificates yet — these appear automatically once you pass a course's final test, or once Admin issues one to you.</div>`; return; }
  // My Profile (initMyId) renders this same certificate with id="qr-cert-<id>"; since both
  // panels stay in the DOM at once (just hidden), reusing that id here would create a
  // duplicate-id collision the moment both have been opened once. "qr-certhub-" keeps this
  // tab's QR targets distinct.
  box.innerHTML = certs.map(c => `<div style="margin-bottom:20px">${certificateHtml({ ...c, name: profile?.full_name }, branding).replace(`id="qr-cert-${c.id}"`, `id="qr-certhub-${c.id}"`)}<div style="text-align:center;margin-top:8px"><button class="btn btn-sm" onclick="jcPrintCard(this)">Print / Save as PDF</button></div></div>`).join("");
  certs.forEach(c => renderQrInto($("#qr-certhub-" + c.id), verifyUrl(c.verify_token)));
}
async function initCertAdmin() {
  await loadStudentOptions("#cert-user");
  const { data: courses } = await supabase.from("courses").select("id, title").order("title");
  const courseSel = $("#cert-course");
  if (courseSel) courseSel.innerHTML = `<option value="">—</option>` + (courses || []).map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join("");
  const { data: webinars } = await supabase.from("webinars").select("id, title").order("scheduled_at", { ascending: false });
  const wbSel = $("#cert-webinar");
  if (wbSel) wbSel.innerHTML = `<option value="">—</option>` + (webinars || []).map(w => `<option value="${w.id}">${esc(w.title)}</option>`).join("");
  loadCertList();
}
function resetCertForm() {
  JC_CERT_IMAGE_URL = null;
  ["cert-title", "cert-desc"].forEach(id => { if ($("#" + id)) $("#" + id).value = ""; });
  if ($("#cert-image-file")) $("#cert-image-file").value = "";
  if ($("#cert-image-preview")) $("#cert-image-preview").textContent = "";
  if ($("#cert-existing")) $("#cert-existing").value = "";
  if ($("#cert-preview-wrap")) $("#cert-preview-wrap").style.display = "none";
}
function fillCertForm(rec) {
  if ($("#cert-user")) $("#cert-user").value = rec.user_id || "";
  if ($("#cert-title")) $("#cert-title").value = rec.title || "";
  if ($("#cert-desc")) $("#cert-desc").value = rec.description || "";
  if ($("#cert-type")) $("#cert-type").value = rec.certificate_type || "manual";
  if ($("#cert-course")) $("#cert-course").value = rec.course_id || "";
  if ($("#cert-webinar")) $("#cert-webinar").value = rec.webinar_id || "";
  JC_CERT_IMAGE_URL = rec.image_url || null;
  if ($("#cert-image-preview")) $("#cert-image-preview").textContent = rec.image_url ? "Current image will be kept unless you choose a new file." : "";
}
async function loadCertList() {
  const list = $("#cert-list");
  const { data, error } = await supabase.from("certificates").select("*").order("issued_at", { ascending: false });
  if (!list) return;
  if (error) { list.innerHTML = `<div class="state-msg jc-admin-state is-error">${esc(jcErrMsg(error))}<br><button class="btn btn-ghost btn-sm" type="button" onclick="loadCertList()">Try again</button></div>`; return; }
  JC_CERT_CACHE = data || [];
  const existingSel = $("#cert-existing");
  if (existingSel) existingSel.innerHTML = `<option value="">+ New certificate…</option>` + JC_CERT_CACHE.map(r => `<option value="${r.id}">${esc(r.certificate_number)} — ${esc(r.title)}</option>`).join("");
  if (!JC_CERT_CACHE.length) { list.innerHTML = `<div class="state-msg">No certificates issued yet.</div>`; return; }
  const names = await nameMap(JC_CERT_CACHE.map(r => r.user_id));
  list.innerHTML = `<table class="data-table"><thead><tr><th>Student</th><th>Certificate No.</th><th>Title</th><th>Status</th><th></th></tr></thead><tbody>${JC_CERT_CACHE.map(r => `
    <tr><td>${esc(names[r.user_id] || r.user_id)}</td><td>${esc(r.certificate_number)}</td><td>${esc(r.title)}</td><td>${statusBadge(r.status)}</td>
    <td><a href="#" data-act="cert-edit" data-id="${esc(r.id)}">Edit</a> · <a href="#" data-act="cert-preview-row" data-id="${esc(r.id)}">Preview</a></td></tr>`).join("")}</tbody></table>`;
}
async function buildCertPreviewRec() {
  const userId = val("cert-user");
  const names = userId ? await nameMap([userId]) : {};
  if ($("#cert-image-file") && $("#cert-image-file").files[0]) {
    const uploaded = await uploadSiteAsset($("#cert-image-file").files[0], "certificate-images");
    if (uploaded) JC_CERT_IMAGE_URL = uploaded;
  }
  return {
    id: "preview", name: names[userId] || "Recipient name", title: val("cert-title") || "Certificate title",
    description: val("cert-desc") || "", certificate_number: "PREVIEW", issued_at: new Date().toISOString(),
    image_url: JC_CERT_IMAGE_URL, verify_token: "preview",
  };
}
async function previewCertificate() {
  const wrap = $("#cert-preview-wrap"); if (!wrap) return;
  const rec = await buildCertPreviewRec();
  const branding = await getBranding();
  wrap.style.display = "block";
  wrap.innerHTML = certificateHtml(rec, branding);
  renderQrInto($("#qr-cert-preview"), verifyUrl("preview"));
}
async function previewCertificateRow(id) {
  const rec = JC_CERT_CACHE.find(r => r.id === id); if (!rec) return;
  const names = await nameMap([rec.user_id]);
  const branding = await getBranding();
  const wrap = $("#cert-preview-wrap"); if (!wrap) return;
  wrap.style.display = "block";
  wrap.innerHTML = certificateHtml({ ...rec, name: names[rec.user_id] }, branding);
  renderQrInto($("#qr-cert-" + rec.id), verifyUrl(rec.verify_token));
}
async function issueCertificate() {
  const msg = $("#cert-msg"); msg.textContent = "";
  const userId = val("cert-user"), title = val("cert-title"), description = val("cert-desc") || null;
  if (!userId || !title) { msg.textContent = "Student and title are required."; return; }
  if ($("#cert-image-file") && $("#cert-image-file").files[0]) {
    const uploaded = await uploadSiteAsset($("#cert-image-file").files[0], "certificate-images");
    if (uploaded) JC_CERT_IMAGE_URL = uploaded;
  }
  const existingId = val("cert-existing");
  const webinarId = val("cert-webinar") || null;
  const payload = { user_id: userId, certificate_type: val("cert-type"), course_id: val("cert-course") || null, webinar_id: webinarId, title, description, image_url: JC_CERT_IMAGE_URL };
  let r;
  if (existingId) {
    r = await supabase.from("certificates").update(payload).eq("id", existingId);
  } else {
    r = await insertCertWithUniqueRetry(() => ({ ...payload, certificate_number: `JC-CERT-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 90000) + 10000)}` }));
  }
  if (r.error) { msg.textContent = isUniqueViolation(r.error) ? "Could not generate a unique certificate number after several tries — please try again." : jcErrMsg(r.error); return; }
  if (webinarId) await supabase.from("webinar_attendance").update({ certificate_issued: true }).eq("webinar_id", webinarId).eq("user_id", userId);
  msg.textContent = existingId ? "Certificate updated." : "Certificate issued.";
  resetCertForm(); loadCertList();
}
document.addEventListener("change", (e) => {
  if (e.target.id === "cert-existing") {
    const id = e.target.value;
    if (!id) { resetCertForm(); return; }
    const rec = JC_CERT_CACHE.find(r => r.id === id);
    if (rec) fillCertForm(rec);
  }
});
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-act='sid-issue']") && !window.JC_SID_ISSUING) { window.JC_SID_ISSUING = true; issueStudentId().finally(() => { window.JC_SID_ISSUING = false; }); }
  if (e.target.closest("[data-act='cert-issue']") && !window.JC_CERT_ISSUING) { window.JC_CERT_ISSUING = true; issueCertificate().finally(() => { window.JC_CERT_ISSUING = false; }); }
  if (e.target.closest("[data-act='cert-preview']")) previewCertificate();
  const ced = e.target.closest("[data-act='cert-edit']"); if (ced) { e.preventDefault(); const rec = JC_CERT_CACHE.find(r => r.id === ced.dataset.id); if (rec) { if ($("#cert-existing")) $("#cert-existing").value = rec.id; fillCertForm(rec); } }
  const cpr = e.target.closest("[data-act='cert-preview-row']"); if (cpr) { e.preventDefault(); previewCertificateRow(cpr.dataset.id); }
  const rv = e.target.closest("[data-act='sid-revoke']"); if (rv) revokeStudentId(rv.dataset.id);
  const ap = e.target.closest("[data-act='sid-approve']"); if (ap) approveStudentId(ap.dataset.id);
  if (e.target.closest("[data-act='wb-save']")) saveWebinar();
  const wa = e.target.closest("[data-act='wb-attend']"); if (wa) markAttendance(wa.dataset.id);
  const wbsw = e.target.closest("[data-act='wb-save-window']"); if (wbsw) wbSaveAttendanceWindow(wbsw.dataset.id);
  const wbva = e.target.closest("[data-act='wb-verify-att']"); if (wbva) wbSetAttendanceVerified(wbva.dataset.id, true, wbva.dataset.wid);
  const wbuva = e.target.closest("[data-act='wb-unverify-att']"); if (wbuva) wbSetAttendanceVerified(wbuva.dataset.id, false, wbuva.dataset.wid);
  if (e.target.closest("[data-act='pe-save']")) saveMyProfile();
  const wbExp = e.target.closest("[data-act='wb-assign-toggle']"); if (wbExp) toggleWbAssignments(wbExp.dataset.id);
  if (e.target.closest("[data-act='wb-assign-create']")) { const b = e.target.closest("[data-act='wb-assign-create']"); createAssignment(b.dataset.id); }
  const sub = e.target.closest("[data-act='assign-submit']"); if (sub) submitAssignment(sub.dataset.id, sub);
  const gs = e.target.closest("[data-act='grade-save']"); if (gs) saveGrade(gs.dataset.id);
});

// ---- Webinars ----
async function initWebinars() {
  const user = session?.user;
  const formEl = $("#webinar-form");
  if (user) {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (formEl) formEl.style.display = profile?.role === "admin" ? "" : "none";
  } else if (formEl) { formEl.style.display = "none"; }
  loadWebinars();
}
async function loadWebinars() {
  const box = $("#webinars-list");
  const user = session?.user;
  const { data, error } = await supabase.from("webinars").select("*").order("scheduled_at", { ascending: true });
  if (!box) return;
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data.length) { box.innerHTML = `<div class="state-msg">No webinars scheduled yet.</div>`; return; }
  let attended = new Set();
  let isAdminLike = false;
  if (user) {
    const { data: att } = await supabase.from("webinar_attendance").select("webinar_id").eq("user_id", user.id);
    attended = new Set((att || []).map(a => a.webinar_id));
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    isAdminLike = profile?.role === "admin" || profile?.role === "teacher"; // matches is_teacher_or_admin() in RLS
  }
  const now = new Date();
  const upcoming = data.filter(w => new Date(w.scheduled_at) >= now);
  const past = data.filter(w => new Date(w.scheduled_at) < now);
  const attendanceButton = (w) => {
    if (!user) return "";
    if (attended.has(w.id)) return `<span class="field-msg" style="color:var(--ok);margin-left:8px">Attendance marked</span>`;
    if (!w.attendance_opens_at || !w.attendance_closes_at) return `<span class="panel-sub" style="margin-left:8px">Attendance window not set yet</span>`;
    const opens = new Date(w.attendance_opens_at), closes = new Date(w.attendance_closes_at);
    if (now < opens) return `<span class="panel-sub" style="margin-left:8px">Attendance opens at ${opens.toLocaleTimeString()}</span>`;
    if (now > closes) return `<span class="panel-sub" style="margin-left:8px;color:var(--danger)">Attendance window closed</span>`;
    return `<button class="btn btn-ghost btn-sm" data-act="wb-attend" data-id="${w.id}" style="margin-left:8px">I attended this</button>`;
  };
  const card = w => `<div class="card" style="margin-bottom:10px;padding:14px">
    ${w.poster_url ? `<img src="${esc(w.poster_url)}" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:8px;margin-bottom:10px">` : ""}
    <div style="font-weight:600">${esc(w.title)}</div>
    <div class="panel-sub" style="margin:2px 0">${w.speaker_name ? esc(w.speaker_name) + " · " : ""}${new Date(w.scheduled_at).toLocaleString()}</div>
    ${w.description ? `<p style="font-size:13px;margin:6px 0">${esc(w.description)}</p>` : ""}
    ${new Date(w.scheduled_at) >= now && w.join_url ? `<a class="btn btn-primary btn-sm" href="${esc(w.join_url)}" target="_blank" rel="noopener">Join live</a>` : ""}
    ${new Date(w.scheduled_at) < now && w.recording_url ? `<a class="btn btn-sm" href="${esc(w.recording_url)}" target="_blank" rel="noopener">Watch recording</a>` : ""}
    ${attendanceButton(w)}
    ${w.whatsapp_number ? `<a class="btn btn-ghost btn-sm" style="margin-left:8px;color:#25d366" href="${jcWaLink(w.whatsapp_number, "Hi, regarding the webinar: " + w.title)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
    ${user ? `<button class="btn btn-ghost btn-sm" style="margin-left:8px" data-act="wb-assign-toggle" data-id="${w.id}">Assignments</button>` : ""}
    ${user ? `<button class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="jcToggleWebinarNotes('${w.id}')">Notes</button>` : ""}
    ${isAdminLike ? `<button class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="tcnOpenFromWebinar('${w.id}')">Manage notes</button>` : ""}
    ${isAdminLike ? `<button class="btn btn-ghost btn-sm" style="margin-left:8px" onclick="wbOpenAttendanceAdmin('${w.id}')">👥 Attendance roster</button>` : ""}
    <div id="wb-assign-${w.id}" style="display:none;margin-top:10px"></div>
    <div id="wb-notes-${w.id}" style="display:none;margin-top:10px"></div>
    <div id="wb-att-admin-${w.id}" style="display:none;margin-top:10px"></div>
  </div>`;
  box.innerHTML = (upcoming.length ? `<h3>Upcoming</h3>${upcoming.map(card).join("")}` : `<div class="state-msg">No upcoming webinars.</div>`)
    + (past.length ? `<h3 style="margin-top:18px">Past</h3>${past.map(card).join("")}` : "");
}
// ---- Unified Attendance & Timetable Management System (migration 2026-12-17) ----
// One module for Webinars, Workshops, Classes and Trainings: event_sessions +
// session_attendance, driven through the "attendance-services" Edge Function
// (jc_mark_attendance / jc_extend_session / jc_override_attendance /
// jc_mark_absentees RPCs) so the server — not the browser — decides the real
// IP address and enforces the time-window + grace-period rules.
const ATTENDANCE_SERVICE_URL = SUPABASE_URL + "/functions/v1/attendance-services";
async function callAttendanceService(action, payload) {
  const { data: sessData } = await supabase.auth.getSession();
  const token = sessData?.session?.access_token;
  if (!token) throw new Error("You must be signed in.");
  const r = await fetch(ATTENDANCE_SERVICE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + token },
    body: JSON.stringify({ action, ...payload }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || ("HTTP " + r.status));
  return out;
}

let JC_ATT_CAT_FILTER = "all";
async function initAttendanceHub() {
  const user = session?.user;
  const formEl = $("#att-form");
  let isAdminLike = false;
  if (user) {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    isAdminLike = profile?.role === "admin" || profile?.role === "teacher";
  }
  if (formEl) formEl.style.display = isAdminLike ? "" : "none";
  $("#att-cat-tabs")?.querySelectorAll(".att-cat-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.cat === JC_ATT_CAT_FILTER);
  });
  loadAttendanceSessions();
}
async function loadAttendanceSessions() {
  const box = $("#attendance-sessions-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const user = session?.user;
  let q = supabase.from("event_sessions").select("*").order("start_time", { ascending: true });
  if (JC_ATT_CAT_FILTER !== "all") q = q.eq("category", JC_ATT_CAT_FILTER);
  const { data, error } = await q;
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">No sessions scheduled yet.</div>`; return; }

  let mySet = new Set(); let myRows = new Map();
  let isAdminLike = false;
  if (user) {
    const { data: mine } = await supabase.from("session_attendance").select("*").eq("user_id", user.id);
    (mine || []).forEach(a => { mySet.add(a.session_id); myRows.set(a.session_id, a); });
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    isAdminLike = profile?.role === "admin" || profile?.role === "teacher"; // matches is_teacher_or_admin() in RLS
  }
  const now = new Date();
  const closesAt = (s) => { const base = new Date(new Date(s.end_time).getTime() + s.grace_period_minutes * 60000); const ext = s.extended_until ? new Date(s.extended_until) : null; return ext && ext > base ? ext : base; };
  const upcoming = data.filter(s => closesAt(s) >= now);
  const past = data.filter(s => closesAt(s) < now);

  const catLabel = { webinar: "Webinar", workshop: "Workshop", class: "Class", training: "Training" };
  const attendanceArea = (s) => {
    if (!user) return "";
    const mine = myRows.get(s.id);
    if (mine) {
      const label = mine.status === "late" ? "Marked Late" : mine.status === "absent" ? "Marked Absent" : "Attendance marked";
      const color = mine.status === "absent" ? "var(--danger)" : "var(--ok)";
      return `<span class="field-msg" style="color:${color};margin-left:8px">${label}${mine.source === "manual" ? " (adjusted by staff)" : ""}</span>`;
    }
    if (now < new Date(s.start_time)) return `<span class="panel-sub" style="margin-left:8px">Attendance opens at ${new Date(s.start_time).toLocaleTimeString()}</span>`;
    if (now > closesAt(s)) return `<span class="panel-sub" style="margin-left:8px;color:var(--danger)">Attendance window closed</span>`;
    return `<button class="btn btn-ghost btn-sm" data-act="att-mark" data-id="${s.id}" style="margin-left:8px">Mark Attendance</button>`;
  };
  const card = s => `<div class="card" style="margin-bottom:10px;padding:14px">
    ${s.poster_url ? `<img src="${esc(s.poster_url)}" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:8px;margin-bottom:10px">` : ""}
    <span class="badge" style="font-size:11px;padding:2px 8px;border-radius:999px;background:var(--surface-2,#eef2f0);margin-right:6px">${catLabel[s.category] || s.category}</span>
    <span style="font-weight:600">${esc(s.title)}</span>
    <div class="panel-sub" style="margin:2px 0">${s.speaker_name ? esc(s.speaker_name) + " · " : ""}${new Date(s.start_time).toLocaleString()} — ${new Date(s.end_time).toLocaleTimeString()} <span style="opacity:.7">(grace ${s.grace_period_minutes}m${s.extended_until ? ", extended to " + new Date(s.extended_until).toLocaleTimeString() : ""})</span></div>
    ${s.description ? `<p style="font-size:13px;margin:6px 0">${esc(s.description)}</p>` : ""}
    ${new Date(s.start_time) <= now && new Date(s.end_time) >= now && s.join_url ? `<a class="btn btn-primary btn-sm" href="${esc(s.join_url)}" target="_blank" rel="noopener">Join live</a>` : ""}
    ${closesAt(s) < now && s.recording_url ? `<a class="btn btn-sm" href="${esc(s.recording_url)}" target="_blank" rel="noopener">Watch recording</a>` : ""}
    ${attendanceArea(s)}
    ${s.whatsapp_number ? `<a class="btn btn-ghost btn-sm" style="margin-left:8px;color:#25d366" href="${jcWaLink(s.whatsapp_number, "Hi, regarding: " + s.title)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
    ${isAdminLike ? `<button class="btn btn-ghost btn-sm" style="margin-left:8px" data-act="att-roster-toggle" data-id="${s.id}">👥 Attendance roster</button>` : ""}
    <div id="att-roster-${s.id}" style="display:none;margin-top:10px"></div>
  </div>`;
  box.innerHTML = (upcoming.length ? `<h3>Upcoming / Open</h3>${upcoming.map(card).join("")}` : `<div class="state-msg">No upcoming sessions.</div>`)
    + (past.length ? `<h3 style="margin-top:18px">Past</h3>${past.map(card).join("")}` : "");
}
async function saveAttendanceSession() {
  const msg = $("#att-msg"); msg.textContent = "";
  const title = val("att-title"), start = val("att-start"), end = val("att-end");
  if (!title || !start || !end) { msg.textContent = "Category, title, start and end time are required."; return; }
  const r = await supabase.from("event_sessions").insert({
    category: val("att-category") || "webinar",
    title, speaker_name: val("att-speaker") || null,
    start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString(),
    grace_period_minutes: Number(val("att-grace")) || 15,
    join_url: val("att-join") || null, recording_url: val("att-recording") || null,
    description: val("att-desc") || null, whatsapp_number: val("att-whatsapp") || null,
  });
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  msg.textContent = "Session saved.";
  ["att-title", "att-speaker", "att-start", "att-end", "att-join", "att-recording", "att-desc", "att-whatsapp"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  $("#att-grace").value = 15;
  loadAttendanceSessions();
}
async function markMySessionAttendance(sessionId) {
  try {
    await callAttendanceService("mark-attendance", { sessionId });
    toast("Attendance marked.");
  } catch (e) { toast(e.message || "Could not mark attendance.", true); }
  loadAttendanceSessions();
}
async function toggleSessionRoster(sessionId) {
  const box = $("#att-roster-" + sessionId); if (!box) return;
  const show = box.style.display === "none";
  box.style.display = show ? "" : "none";
  if (show) await renderSessionRoster(sessionId);
}
async function renderSessionRoster(sessionId) {
  const box = $("#att-roster-" + sessionId); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const [{ data: s }, { data: rows, error }] = await Promise.all([
    supabase.from("event_sessions").select("*").eq("id", sessionId).maybeSingle(),
    supabase.from("session_attendance").select("*").eq("session_id", sessionId).order("marked_at", { ascending: false }),
  ]);
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const userIds = [...new Set((rows || []).map(r => r.user_id))];
  let profileById = {};
  if (userIds.length) {
    const { data: profs } = await supabase.from("profiles").select("id, full_name, roll_no, whatsapp_number").in("id", userIds);
    (profs || []).forEach(p => { profileById[p.id] = p; });
  }
  const statusColor = { present: "var(--ok)", late: "#b58900", absent: "var(--danger)" };
  const rowHtml = (r) => `<tr>
    <td>${esc(profileById[r.user_id]?.full_name || r.user_id)}</td>
    <td>${esc(profileById[r.user_id]?.roll_no || "—")}</td>
    <td style="color:${statusColor[r.status] || ""}">${r.status}${r.source === "manual" ? " (manual)" : ""}</td>
    <td>${r.marked_at ? new Date(r.marked_at).toLocaleString() : "—"}</td>
    <td>${esc(r.ip_address || "—")}</td>
    <td>
      <button class="btn btn-sm" data-act="att-override" data-id="${r.id}" data-cur="${r.status}">Change</button>
    </td>
  </tr>`;
  box.innerHTML = `
    <div class="toolbar-row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <button class="btn btn-sm" data-act="att-extend" data-id="${sessionId}" data-mins="15">Extend +15 min</button>
      <button class="btn btn-sm" data-act="att-extend" data-id="${sessionId}" data-mins="30">Extend +30 min</button>
      <button class="btn btn-sm" data-act="att-extend-custom" data-id="${sessionId}">Custom extend…</button>
      <button class="btn btn-sm" data-act="att-mark-absentees" data-id="${sessionId}">Mark everyone else Absent</button>
      <button class="btn btn-sm" data-act="att-export-csv" data-id="${sessionId}">Export CSV</button>
    </div>
    <div class="panel-sub" style="margin:0 0 6px">Window: ${s ? new Date(s.start_time).toLocaleString() + " → " + new Date(s.end_time).toLocaleTimeString() + " (+" + s.grace_period_minutes + "m grace" + (s.extended_until ? ", extended to " + new Date(s.extended_until).toLocaleTimeString() : "") + ")" : "—"}</div>
    <div class="table-scroll"><table class="data-table"><thead><tr><th>Name</th><th>Roll No</th><th>Status</th><th>Marked at</th><th>IP</th><th></th></tr></thead>
    <tbody>${(rows && rows.length) ? rows.map(rowHtml).join("") : `<tr><td colspan="6" class="state-msg">No one has checked in yet.</td></tr>`}</tbody></table></div>`;
  box.dataset.rows = JSON.stringify((rows || []).map(r => ({ ...r, _name: profileById[r.user_id]?.full_name || r.user_id, _roll_no: profileById[r.user_id]?.roll_no || "", _whatsapp: profileById[r.user_id]?.whatsapp_number || "" })));
}
async function extendAttendanceSession(sessionId, minutes) {
  try {
    await callAttendanceService("extend-session", { sessionId, extraMinutes: minutes });
    toast("Attendance window extended by " + minutes + " minutes.");
  } catch (e) { toast(e.message || "Could not extend.", true); }
  await renderSessionRoster(sessionId);
  loadAttendanceSessions();
}
async function extendAttendanceSessionCustom(sessionId) {
  const mins = Number(prompt("Extend by how many minutes?", "20"));
  if (!mins || mins <= 0) return;
  await extendAttendanceSession(sessionId, mins);
}
async function overrideAttendanceStatus(attendanceId, currentStatus) {
  const next = prompt("New status — type present, late or absent:", currentStatus === "absent" ? "present" : "absent");
  if (!next || !["present", "late", "absent"].includes(next.trim().toLowerCase())) { if (next !== null) toast("Status must be present, late or absent.", true); return; }
  const reason = prompt("Reason for this manual change (required, shown in the audit log):", "");
  if (!reason || reason.trim().length < 3) { toast("A reason (at least 3 characters) is required.", true); return; }
  try {
    const out = await callAttendanceService("override-attendance", { attendanceId, newStatus: next.trim().toLowerCase(), reason: reason.trim() });
    toast("Attendance updated.");
    const sid = out?.attendance?.session_id;
    if (sid) { await renderSessionRoster(sid); loadAttendanceSessions(); }
  } catch (e) { toast(e.message || "Could not update attendance.", true); }
}
async function bulkMarkAbsentees(sessionId) {
  if (!confirm("Mark everyone who never checked in for this session as Absent?")) return;
  try {
    const out = await callAttendanceService("mark-absentees", { sessionId });
    toast((out.marked_absent || 0) + " attendee(s) marked Absent.");
  } catch (e) { toast(e.message || "Could not run bulk action.", true); }
  await renderSessionRoster(sessionId);
}
function exportAttendanceCsv(sessionId) {
  const box = $("#att-roster-" + sessionId); let rows = [];
  try { rows = JSON.parse(box?.dataset?.rows || "[]"); } catch (_) { rows = []; }
  if (!rows.length) { toast("Nothing to export yet.", true); return; }
  const header = ["Name", "Roll No", "WhatsApp", "Status", "Source", "Marked At", "IP Address"];
  const lines = [header.join(",")].concat(rows.map(r => [
    r._name, r._roll_no, r._whatsapp,
    r.status, r.source, r.marked_at || "", r.ip_address || "",
  ].map(v => `"${String(v || "").replace(/"/g, '""')}"`).join(",")));
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "attendance-" + sessionId + ".csv"; a.click(); URL.revokeObjectURL(a.href);
}
document.addEventListener("click", (e) => {
  const catBtn = e.target.closest(".att-cat-btn");
  if (catBtn) { JC_ATT_CAT_FILTER = catBtn.dataset.cat; $("#att-cat-tabs")?.querySelectorAll(".att-cat-btn").forEach(b => b.classList.toggle("active", b === catBtn)); loadAttendanceSessions(); }
  if (e.target.closest("[data-act='att-save']")) saveAttendanceSession();
  const am = e.target.closest("[data-act='att-mark']"); if (am) markMySessionAttendance(am.dataset.id);
  const art = e.target.closest("[data-act='att-roster-toggle']"); if (art) toggleSessionRoster(art.dataset.id);
  const ae = e.target.closest("[data-act='att-extend']"); if (ae) extendAttendanceSession(ae.dataset.id, Number(ae.dataset.mins));
  const aec = e.target.closest("[data-act='att-extend-custom']"); if (aec) extendAttendanceSessionCustom(aec.dataset.id);
  const ao = e.target.closest("[data-act='att-override']"); if (ao) overrideAttendanceStatus(ao.dataset.id, ao.dataset.cur);
  const aba = e.target.closest("[data-act='att-mark-absentees']"); if (aba) bulkMarkAbsentees(aba.dataset.id);
  const aec2 = e.target.closest("[data-act='att-export-csv']"); if (aec2) exportAttendanceCsv(aec2.dataset.id);
});

// ---- Public Results: reads the public_assignment_results VIEW (not the raw
// assignment_submissions table), which only ever contains rows a teacher/admin
// has explicitly marked result_published = true. Everything else stays private.
async function loadResults() {
  const box = $("#results-list"); if (!box) return;
  const { data, error } = await supabase.from("public_assignment_results").select("*").order("graded_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">No results announced yet.</div>`; return; }
  box.innerHTML = `<table class="data-table"><thead><tr><th>Student</th><th>Assignment</th><th>Grade</th><th>Feedback</th><th>Announced</th></tr></thead><tbody>${data.map(r => `
    <tr><td>${esc(r.student_name || "—")}</td><td>${esc(r.assignment_title)}</td><td>${esc(r.grade || "—")}</td><td>${esc(r.feedback || "—")}</td><td>${r.graded_at ? new Date(r.graded_at).toLocaleDateString() : "—"}</td></tr>`).join("")}</tbody></table>`;
}
// ---- Student-facing: My Results, shown inline on the Profile ("My ID") panel.
// Reads the same public_assignment_results view as the site-wide Results tab,
// filtered to this user's own rows — teacher/admin still controls what's public
// via "Announce" on the assignment grading screen.
async function loadMyResults(userId) {
  const box = $("#myid-results-wrap"); if (!box) return;
  const { data, error } = await supabase.from("public_assignment_results").select("*").eq("student_id", userId).order("graded_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!data || !data.length) { box.innerHTML = `<div class="state-msg">No announced results yet.</div>`; return; }
  box.innerHTML = `<table class="data-table"><thead><tr><th>Assignment</th><th>Grade</th><th>Feedback</th><th>Announced</th></tr></thead><tbody>${data.map(r => `
    <tr><td>${esc(r.assignment_title)}</td><td>${esc(r.grade || "—")}</td><td>${esc(r.feedback || "—")}</td><td>${r.graded_at ? new Date(r.graded_at).toLocaleDateString() : "—"}</td></tr>`).join("")}</tbody></table>`;
}
// ---- Webinar Notes renderer: used from Course Notes Management (tcnOpenFromWebinar),
// not inlined on the Teaching Hub webinar card — see separation note above. ----
function crsNotesBlockForWebinar(webinarId, notes) {
  const list = (notes || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return `
    <div style="margin:8px 0 0 10px">
      ${list.map(n => `<div class="note-list-row">
        <span>📄 ${esc(n.title)} ${n.note_type === "file" ? `<span style="color:var(--muted)">(${esc(n.file_name || "file")})</span>` : ""}</span>
        <span style="display:flex;align-items:center;gap:6px">
          <span class="note-status-pill ${esc(n.status)}">${esc(n.status)}</span>
          ${n.status !== "published" ? `<button class="btn btn-ghost btn-sm" onclick="crsQuickPublish('${n.id}', null, null)">Publish</button>` : ""}
          <button class="btn btn-ghost btn-sm" onclick="neOpenExisting('${n.id}', null, null, '${webinarId}')">Edit</button>
          <button class="btn btn-ghost btn-sm" onclick="crsDeleteNote('${n.id}', null)">Delete</button>
        </span>
      </div>`).join("")}
      <button class="btn btn-ghost btn-sm" style="margin-top:4px" onclick="neOpenNew(null, null, '${webinarId}')">+ Webinar Note</button>
    </div>`;
}
// ---- Webinar Notes: student/attendee-facing list (published only, via RLS) ----
async function jcToggleWebinarNotes(webinarId) {
  const box = $("#wb-notes-" + webinarId); if (!box) return;
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = ""; box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: notesRaw, error } = await supabase.rpc("notes_for_target", { p_webinar_id: webinarId });
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  const catIds = [...new Set((notesRaw || []).map(n => n.category_id).filter(Boolean))];
  const catMap = {};
  if (catIds.length) {
    const { data: cats } = await supabase.from("note_categories").select("id,name,name_urdu").in("id", catIds);
    (cats || []).forEach(c => { catMap[c.id] = c; });
  }
  const notes = (notesRaw || []).map(n => ({ ...n, note_categories: catMap[n.category_id] || null }));
  if (!notes.length) { box.innerHTML = `<div class="state-msg">No notes published yet.</div>`; return; }
  box.innerHTML = notes.map(n => `<div class="note-list-row">
    <span>${esc(n.title)} ${n.note_categories ? `<span style="color:var(--muted);font-size:11px">· ${esc(n.note_categories.name)}</span>` : ""}</span>
    ${n.note_type === "manual"
      ? `<button class="btn btn-ghost btn-sm" onclick="jcReadNote('${n.id}')">Read</button>`
      : `<button class="btn btn-ghost btn-sm" onclick="jcDownloadNoteFile('${n.id}')">Download</button>`}
  </div>`).join("");
}
async function markAttendance(webinarId) {
  const user = session?.user; if (!user) return;
  const r = await supabase.from("webinar_attendance").insert({ webinar_id: webinarId, user_id: user.id });
  if (r.error) {
    if (/row-level security|policy/i.test(r.error.message || "")) {
      toast("Attendance window is closed for this webinar — contact admin if you missed it.", true);
    } else {
      toast(jcErrMsg(r.error), true);
    }
    return;
  }
  toast("Attendance marked — your certificate will follow admin review.");
  loadWebinars();
}
async function wbOpenAttendanceAdmin(webinarId) {
  const box = $("#wb-att-admin-" + webinarId); if (!box) return;
  if (box.style.display !== "none") { box.style.display = "none"; return; }
  box.style.display = "";
  await wbRenderAttendanceAdmin(webinarId);
}
async function wbRenderAttendanceAdmin(webinarId) {
  const box = $("#wb-att-admin-" + webinarId); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading attendance…</div>`;
  const [{ data: w, error: wErr }, { data: rows, error: rErr }] = await Promise.all([
    supabase.from("webinars").select("id,attendance_opens_at,attendance_closes_at").eq("id", webinarId).single(),
    supabase.from("webinar_attendance").select("id,user_id,marked_at,verified,certificate_issued").eq("webinar_id", webinarId).order("marked_at", { ascending: false })
  ]);
  if (wErr || rErr) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(wErr || rErr))}</div>`; return; }
  const list = rows || [];
  await repResolveNames(list.map(r => r.user_id));
  const windowRow = `<div class="card" style="padding:10px;margin-bottom:10px;border-color:var(--accent)">
    <div class="field-row" style="grid-template-columns:1fr 1fr auto">
      <div class="field-group"><label class="field-label">Opens</label><input class="input" type="datetime-local" id="wb-win-open-${webinarId}" value="${w?.attendance_opens_at ? new Date(w.attendance_opens_at).toISOString().slice(0, 16) : ""}"></div>
      <div class="field-group"><label class="field-label">Closes</label><input class="input" type="datetime-local" id="wb-win-close-${webinarId}" value="${w?.attendance_closes_at ? new Date(w.attendance_closes_at).toISOString().slice(0, 16) : ""}"></div>
      <div class="field-group" style="justify-content:flex-end;display:flex;align-items:flex-end"><button class="btn btn-primary btn-sm" data-act="wb-save-window" data-id="${webinarId}">Save / Extend window</button></div>
    </div>
    <div class="field-msg" id="wb-win-msg-${webinarId}"></div>
  </div>`;
  const tableHtml = list.length ? `<table class="data-table"><thead><tr><th>Student</th><th>Marked at</th><th>Status</th><th></th></tr></thead><tbody>${list.map(a => `<tr>
    <td>${esc(repNameCache[a.user_id] || "—")}</td>
    <td>${a.marked_at ? new Date(a.marked_at).toLocaleString() : "—"}</td>
    <td>${statusBadge(a.verified ? "verified" : "pending")}</td>
    <td>${a.verified ? `<button class="btn btn-ghost btn-sm" data-act="wb-unverify-att" data-id="${esc(a.id)}" data-wid="${webinarId}">Unverify</button>` : `<button class="btn btn-primary btn-sm" data-act="wb-verify-att" data-id="${esc(a.id)}" data-wid="${webinarId}">Verify</button>`}</td>
  </tr>`).join("")}</tbody></table>` : `<div class="empty-box">No attendance marked yet.</div>`;
  box.innerHTML = windowRow + tableHtml;
}
async function wbSaveAttendanceWindow(webinarId) {
  const msg = $("#wb-win-msg-" + webinarId);
  const openVal = $("#wb-win-open-" + webinarId)?.value;
  const closeVal = $("#wb-win-close-" + webinarId)?.value;
  if (!openVal || !closeVal) { if (msg) msg.textContent = "Both opening and closing times are required."; return; }
  const { error } = await supabase.rpc("jc_admin_set_webinar_window", { p_webinar_id: webinarId, p_opens_at: new Date(openVal).toISOString(), p_closes_at: new Date(closeVal).toISOString() });
  if (error) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(error); } return; }
  toast("Attendance window updated.");
  await wbRenderAttendanceAdmin(webinarId);
}
async function wbSetAttendanceVerified(attendanceId, verified, webinarId) {
  const { error } = await supabase.rpc("jc_admin_verify_attendance", { p_attendance_id: attendanceId, p_verified: verified });
  if (error) { toast(jcErrMsg(error), true); return; }
  toast(verified ? "Attendance verified." : "Verification removed.");
  await wbRenderAttendanceAdmin(webinarId);
}
window.wbOpenAttendanceAdmin = wbOpenAttendanceAdmin;
window.wbSaveAttendanceWindow = wbSaveAttendanceWindow;
window.wbSetAttendanceVerified = wbSetAttendanceVerified;
async function saveWebinar() {
  const msg = $("#wb-msg"); msg.textContent = "";
  const title = val("wb-title"), when = val("wb-when");
  if (!title || !when) { msg.textContent = "Title and date/time are required."; return; }
  const posterFile = $("#wb-poster")?.files?.[0] || null;
  let posterUrl = null;
  if (posterFile) {
    posterUrl = await uploadSiteAsset(posterFile, "webinar-posters");
    if (!posterUrl) { msg.textContent = "Poster upload failed — webinar was not saved."; return; }
  }
  const durationVal = val("wb-duration");
  const r = await supabase.from("webinars").insert({ title, speaker_name: val("wb-speaker") || null, scheduled_at: new Date(when).toISOString(), duration_minutes: durationVal ? Number(durationVal) : null, join_url: val("wb-join") || null, recording_url: val("wb-recording") || null, description: val("wb-desc") || null, whatsapp_number: val("wb-whatsapp") || null, poster_url: posterUrl });
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  msg.textContent = "Saved. Attendance window auto-set to 10 minutes after the webinar ends (editable from the roster)."; ["wb-title","wb-speaker","wb-when","wb-duration","wb-join","wb-recording","wb-desc","wb-whatsapp"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  const posterEl = $("#wb-poster"); if (posterEl) posterEl.value = "";
  loadWebinars();
}
// ---- Assignments Hub (Teaching Hub tab 2/3): one flat page listing every
// webinar's assignments together, instead of making members open each webinar
// one by one. Reuses loadAssignmentsPanel()/renderAssignmentSubBlock() exactly
// as-is for each webinar's block — no submission/grading logic was duplicated.
async function initAssignmentsHub() {
  const box = $("#assignments-hub-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: webinars, error } = await supabase.from("webinars").select("id, title, scheduled_at").order("scheduled_at", { ascending: false });
  if (error) { box.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(jcErrMsg(error))}</div>`; return; }
  if (!webinars || !webinars.length) { box.innerHTML = `<div class="state-msg">No webinars yet — assignments are posted per-webinar under Teaching Hub → Webinars.</div>`; return; }
  box.innerHTML = webinars.map(w => `
    <div class="card" style="margin-bottom:14px;padding:14px">
      <div style="font-weight:600">${esc(w.title)}</div>
      <div class="panel-sub" style="margin:2px 0 8px">${new Date(w.scheduled_at).toLocaleString()}</div>
      <div id="ah-wb-${w.id}"><div class="state-msg">Loading…</div></div>
    </div>`).join("");
  for (const w of webinars) await loadAssignmentsPanel(w.id, $("#ah-wb-" + w.id));
}
// ---- Webinar Assignments: admins create & review; members submit work ----
const JC_WB_ASSIGN_OPEN = new Set(); // webinar ids whose panel is currently expanded
async function toggleWbAssignments(webinarId) {
  const box = $("#wb-assign-" + webinarId);
  if (!box) return;
  if (JC_WB_ASSIGN_OPEN.has(webinarId)) { box.style.display = "none"; JC_WB_ASSIGN_OPEN.delete(webinarId); return; }
  JC_WB_ASSIGN_OPEN.add(webinarId); box.style.display = "";
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  await loadAssignmentsPanel(webinarId, box);
}
async function loadAssignmentsPanel(webinarId, box) {
  const user = session?.user;
  if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading assignments…</div>`;
  const { data: profile, error: profileError } = user ? await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle() : { data: null, error: null };
  const isStaff = profile?.role === "admin" || profile?.role === "teacher";
  const { data: assignments, error } = await supabase.from("assignments").select("*").eq("webinar_id", webinarId).order("created_at", { ascending: false });
  if (profileError || error) {
    const reason = profileError || error;
    box.innerHTML = `<div class="state-msg jc-assignment-state is-error"><span>${esc(jcErrMsg(reason))}</span><button class="btn btn-ghost btn-sm" type="button" onclick="loadAssignmentsPanel('${String(webinarId).replace(/'/g, "\\'")}',this.closest('[id]'))">Retry</button></div>`;
    return;
  }
  let html = `<div class="card jc-assignment-panel" style="padding:12px;background:var(--surface)">`;
  if (isStaff) {
    html += `<div class="jc-assignment-create" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <input class="input" style="flex:2;min-width:160px" id="na-title-${webinarId}" placeholder="Assignment title">
      <input class="input" style="flex:3;min-width:160px" id="na-desc-${webinarId}" placeholder="Instructions (optional)">
      <input class="input" style="flex:3;min-width:160px" id="na-rules-${webinarId}" placeholder="Rules &amp; guidelines (optional)">
      <input class="input" style="flex:1;min-width:120px" id="na-due-${webinarId}" type="date" title="Due date">
      <input class="input" style="flex:1;min-width:100px" id="na-maxmb-${webinarId}" type="number" min="1" max="10" value="10" title="Max document size (MB, up to 10)">
      <button class="btn btn-primary btn-sm" data-act="wb-assign-create" data-id="${webinarId}">Add assignment</button>
    </div><span id="na-msg-${webinarId}" class="field-msg"></span>`;
  }
  if (!assignments || !assignments.length) {
    html += `<div class="state-msg jc-assignment-state">${isStaff ? "No assignments posted yet. Add the first assignment above." : "No assignments posted yet for this webinar."}</div></div>`;
    box.innerHTML = html; return;
  }
  for (const a of assignments) {
    const overdue = a.due_date && new Date(a.due_date + "T23:59:59") < new Date();
    html += `<div class="jc-assignment-item" style="padding:10px 0;border-top:1px solid var(--border)">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap"><div style="font-weight:600" dir="auto">${esc(a.title)}</div>${a.due_date ? `<span class="jc-assignment-status ${overdue ? "is-overdue" : "is-open"}">${overdue ? "Overdue" : "Open"}</span>` : ""}</div>
      ${a.description ? `<div class="panel-sub" style="margin:2px 0" dir="auto">${esc(a.description)}</div>` : ""}
      ${a.guidelines ? `<div class="panel-sub" style="margin:2px 0" dir="auto"><b>Rules &amp; guidelines:</b> ${esc(a.guidelines)}</div>` : ""}
      ${a.due_date ? `<div class="panel-sub">Due: ${new Date(a.due_date + "T00:00:00").toLocaleDateString()}</div>` : `<div class="panel-sub">No due date</div>`}
      <div id="asub-${a.id}"><div class="state-msg">Loading…</div></div>
    </div>`;
  }
  html += `</div>`;
  box.innerHTML = html;
  for (const a of assignments) await renderAssignmentSubBlock(a, $("#asub-" + a.id), isStaff, user);
}
// Every submission file lives in the PRIVATE "assignment-files" bucket under
// <ownerUserId>/<assignmentId>/<file> — matching the storage RLS policy, which
// checks that the *first* path segment equals auth.uid(). Nobody can read a
// file by guessing its path; a signed URL must be minted per viewer (owner or
// teacher/admin) and expires after an hour.
async function jcSignedAssignmentUrl(path) {
  if (!path) return null;
  const r = await supabase.storage.from("assignment-files").createSignedUrl(path, 3600);
  return r.data?.signedUrl || null;
}
async function renderAssignmentSubBlock(a, el, isStaff, user) {
  if (!el) return;
  if (isStaff) {
    const { data: subs, error } = await supabase.from("assignment_submissions").select("*").eq("assignment_id", a.id).order("submitted_at", { ascending: false });
    if (error) { el.innerHTML = `<div class="state-msg jc-assignment-state is-error"><span>${esc(jcErrMsg(error))}</span></div>`; return; }
    if (!subs || !subs.length) { el.innerHTML = `<div class="state-msg jc-assignment-state">No submissions yet.</div>`; return; }
    const names = await nameMap(subs.map(s => s.user_id));
    const { data: profs } = await supabase.from("profiles").select("id, whatsapp_number").in("id", subs.map(s => s.user_id));
    const waMap = {}; (profs || []).forEach(p => waMap[p.id] = p.whatsapp_number);
    const rows = await Promise.all(subs.map(async s => {
      const url = s.file_path ? await jcSignedAssignmentUrl(s.file_path) : null;
      const fileCell = s.file_path
        ? (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(s.file_name || "Download file")}</a>` : `<span title="Signed URL could not be created">${esc(s.file_name || "File unavailable")}</span>`)
        : `<details><summary style="cursor:pointer;color:var(--accent)">Written answer</summary><div dir="auto" style="white-space:pre-wrap;max-width:260px;margin-top:4px">${esc(s.submission_text || "")}</div></details>`;
      return `<tr>
        <td>${esc(names[s.user_id] || s.user_id)} ${waMap[s.user_id] ? `<a href="${jcWaLink(waMap[s.user_id], "Regarding your submission for: " + a.title)}" target="_blank" rel="noopener" style="color:#25d366">(WhatsApp)</a>` : ""}</td>
        <td>${fileCell}</td><td>${new Date(s.submitted_at).toLocaleDateString()}</td>
        <td><input class="input" style="width:70px" id="gr-${s.id}" placeholder="Grade" value="${esc(s.grade || "")}"></td>
        <td><input class="input" style="min-width:140px" id="fb-${s.id}" placeholder="Feedback" value="${esc(s.feedback || "")}"></td>
        <td style="white-space:nowrap"><label style="font-size:12px"><input type="checkbox" id="pub-${s.id}" ${s.result_published ? "checked" : ""}> Announce</label></td>
        <td><button class="btn btn-ghost btn-sm" data-act="grade-save" data-id="${s.id}">Save</button></td>
      </tr>`;
    }));
    el.innerHTML = `<div class="table-scroll"><table class="data-table jc-grading-table" style="margin-top:6px"><thead><tr><th>Student</th><th>File</th><th>Submitted</th><th>Grade</th><th>Feedback</th><th>Public?</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
    return;
  }
  if (!user) { el.innerHTML = `<div class="state-msg jc-assignment-state">Sign in to submit your work.</div>`; return; }
  const { data: mine, error } = await supabase.from("assignment_submissions").select("*").eq("assignment_id", a.id).eq("user_id", user.id).order("submitted_at", { ascending: false }).limit(1).maybeSingle();
  if (error) { el.innerHTML = `<div class="state-msg jc-assignment-state is-error">${esc(jcErrMsg(error))}</div>`; return; }
  if (mine) {
    const url = mine.file_path ? await jcSignedAssignmentUrl(mine.file_path) : null;
    const submittedWhat = mine.file_path ? (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(mine.file_name || "Submitted file")}</a>` : esc(mine.file_name || "File unavailable")) : "written answer";
    const state = mine.grade || mine.feedback ? "Graded" : "Grading pending";
    el.innerHTML = `<div class="field-msg jc-assignment-state is-submitted" style="margin-top:4px">Submitted: ${submittedWhat} on ${new Date(mine.submitted_at).toLocaleDateString()} <span class="jc-assignment-status">${state}</span></div>`
      + (mine.submission_text ? `<div class="panel-sub" dir="auto" style="margin-top:4px;white-space:pre-wrap;border:1px solid var(--border);border-radius:6px;padding:8px">${esc(mine.submission_text)}</div>` : "")
      + (mine.grade || mine.feedback ? `<div class="panel-sub" dir="auto" style="margin-top:2px">${mine.grade ? "Grade: " + esc(mine.grade) : ""}${mine.feedback ? " — " + esc(mine.feedback) : ""}${mine.result_published ? " <span style=\"color:var(--ok)\">(result announced publicly)</span>" : " (visible only to you and your teacher for now)"}</div>` : `<div class="panel-sub">Your submission is awaiting teacher review.</div>`);
    return;
  }
  const maxMb = Math.min(a.max_file_size_mb || 10, 10);
  const overdue = a.due_date && new Date(a.due_date + "T23:59:59") < new Date();
  el.innerHTML = `<div class="jc-assignment-submit-wrap ${overdue ? "is-overdue" : ""}">
      <div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn btn-ghost btn-sm btn-primary" data-act="assign-method" data-id="${a.id}" data-method="file" id="am-file-${a.id}">Upload file</button><button type="button" class="btn btn-ghost btn-sm" data-act="assign-method" data-id="${a.id}" data-method="text" id="am-text-${a.id}">Write answer</button></div>
      <div id="asf-wrap-${a.id}" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><input class="input" type="file" id="asf-${a.id}" style="flex:1;min-width:160px" accept=".pdf,.doc,.docx,.txt,image/*"></div>
      <div id="ast-wrap-${a.id}" style="display:none;margin-top:6px"><textarea class="input" id="ast-${a.id}" rows="5" dir="auto" placeholder="Type your answer here…"></textarea></div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:6px"><button class="btn btn-primary btn-sm" data-act="assign-submit" data-id="${a.id}" data-maxmb="${maxMb}">Submit</button><span id="asmsg-${a.id}" class="field-msg"></span></div>
      <div class="panel-sub" style="margin-top:2px">${overdue ? "This assignment is overdue; submission is still available if your teacher accepts late work. " : ""}File: PDF / Word / text up to ${maxMb}MB, or an image up to 5MB. Private — only you and your teacher/admin can see it.</div>
    </div>`;
}
function jcSetAssignMethod(assignmentId, method) {
  const fileWrap = $("#asf-wrap-" + assignmentId), textWrap = $("#ast-wrap-" + assignmentId);
  const fileBtn = $("#am-file-" + assignmentId), textBtn = $("#am-text-" + assignmentId);
  if (fileWrap) fileWrap.style.display = method === "file" ? "" : "none";
  if (textWrap) textWrap.style.display = method === "text" ? "" : "none";
  if (fileBtn) fileBtn?.classList?.toggle("btn-primary", method === "file");
  if (textBtn) textBtn?.classList?.toggle("btn-primary", method === "text");
}
document.addEventListener("click", (e) => {
  const m = e.target.closest("[data-act='assign-method']");
  if (m) jcSetAssignMethod(m.dataset.id, m.dataset.method);
});
async function createAssignment(webinarId) {
  window.JC_ASSIGN_CREATING = window.JC_ASSIGN_CREATING || new Set();
  if (window.JC_ASSIGN_CREATING.has(webinarId)) return;
  const msg = $("#na-msg-" + webinarId);
  const title = val("na-title-" + webinarId);
  if (!title) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Title is required."; } return; }
  const due = val("na-due-" + webinarId);
  let maxMb = parseInt(val("na-maxmb-" + webinarId), 10);
  if (!maxMb || maxMb < 1) maxMb = 10; if (maxMb > 10) maxMb = 10;
  window.JC_ASSIGN_CREATING.add(webinarId);
  const button = document.querySelector(`[data-act="wb-assign-create"][data-id="${CSS.escape(String(webinarId))}"]`);
  if (button) { button.disabled = true; button.textContent = "Saving…"; }
  if (msg) { msg.style.color = ""; msg.textContent = "Saving…"; }
  try {
    const r = await supabase.from("assignments").insert({ webinar_id: webinarId, title: title.trim(), description: val("na-desc-" + webinarId) || null, guidelines: val("na-rules-" + webinarId) || null, due_date: due || null, max_file_size_mb: maxMb, created_by: session?.user?.id || null });
    if (r.error) throw r.error;
    if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Assignment created."; }
    const box = $("#wb-assign-" + webinarId) || $("#ah-wb-" + webinarId);
    await loadAssignmentsPanel(webinarId, box);
  } catch (err) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err); } }
  finally { window.JC_ASSIGN_CREATING.delete(webinarId); }
}
async function submitAssignment(assignmentId, btn) {
  const user = session?.user;
  if (!user) { const msg = $("#asmsg-" + assignmentId); if (msg) msg.textContent = "Your session has expired. Please sign in again."; return; }
  if (btn?.dataset.submitting === "1") return;
  const msg = $("#asmsg-" + assignmentId);
  const usingText = $("#ast-wrap-" + assignmentId)?.style.display !== "none";
  const text = val("ast-" + assignmentId);
  if (usingText && (!text || !text.trim())) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Write your answer before submitting."; } return; }
  const file = $("#asf-" + assignmentId)?.files?.[0];
  const maxMb = parseInt(btn?.dataset?.maxmb, 10) || 10;
  if (!usingText) { const err = jcValidateUploadFile(file, maxMb * 1024 * 1024); if (err) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = err; } return; } }
  if (btn) { btn.dataset.submitting = "1"; btn.disabled = true; btn.textContent = "Submitting…"; }
  if (msg) { msg.style.color = ""; msg.textContent = "Saving your submission…"; }
  let path = null;
  try {
    if (usingText) {
      const r = await supabase.from("assignment_submissions").insert({ assignment_id: assignmentId, user_id: user.id, submission_text: text.trim() });
      if (r.error) throw r.error;
    } else {
      path = `${user.id}/${assignmentId}/${Date.now()}-${file.name.replace(/[^\\w.\\-]/g, "_")}`;
      const up = await supabase.storage.from("assignment-files").upload(path, file, { upsert: false });
      if (up.error) throw up.error;
      const r = await supabase.from("assignment_submissions").insert({ assignment_id: assignmentId, user_id: user.id, file_path: path, file_name: file.name, file_size: file.size });
      if (r.error) {
        await supabase.storage.from("assignment-files").remove([path]);
        path = null;
        throw r.error;
      }
    }
    toast("Assignment submitted — private to you and your teacher/admin.");
    const el = $("#asub-" + assignmentId);
    if (el) el.innerHTML = `<div class="field-msg jc-assignment-state is-submitted" style="color:var(--ok);margin-top:4px">Submitted successfully. Your teacher will review it.</div>`;
  } catch (err) {
    if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err) + (path ? " The uploaded file was removed; you can try again." : ""); }
    if (btn) { btn.dataset.submitting = ""; btn.disabled = false; btn.textContent = "Submit"; }
  }
}
async function saveGrade(subId) {
  const user = session?.user; if (!user) return;
  window.JC_GRADING_SAVING = window.JC_GRADING_SAVING || new Set();
  if (window.JC_GRADING_SAVING.has(subId)) return;
  const grade = val("gr-" + subId) || null;
  const feedback = val("fb-" + subId) || null;
  const published = $("#pub-" + subId)?.checked || false;
  if (!grade && !feedback) { toast("Add a grade or feedback before saving.", true); return; }
  const button = document.querySelector(`[data-act="grade-save"][data-id="${CSS.escape(String(subId))}"]`);
  window.JC_GRADING_SAVING.add(subId);
  if (button) { button.disabled = true; button.textContent = "Saving…"; }
  try {
    const r = await supabase.from("assignment_submissions").update({ grade, feedback, result_published: published, graded_by: user.id, graded_at: new Date().toISOString() }).eq("id", subId).select("id");
    if (r.error) throw r.error;
    if (!r.data || !r.data.length) throw new Error("Nothing was saved — you may not have grading permission for this submission.");
    toast(published ? "Saved — result announced publicly." : "Saved — visible privately to the student only.");
  } catch (err) { toast(jcErrMsg(err), true); }
  finally { window.JC_GRADING_SAVING.delete(subId); if (button) { button.disabled = false; button.textContent = "Save"; } }
}
let HEARING_EDIT_ID = null; // null = creating a new hearing; set = editing an existing one (via the hearings-tab Edit button)
let CASE_EDIT_ID = null; // null = creating a new case; set = editing an existing one (via editCase())
async function saveCase() {
  const msg = $("#cf-msg"); msg.textContent = "";
  if (!val("cf-title")) { msg.textContent = "Title is required."; return; }
  const payload = { title: val("cf-title"), ref_number: val("cf-ref") || null, case_type: val("cf-type") || null, court: val("cf-court") || null, filing_date: val("cf-date") || null, status: val("cf-status") };
  const r = CASE_EDIT_ID
    ? await supabase.from("cases").update(payload).eq("id", CASE_EDIT_ID)
    : await supabase.from("cases").insert(payload);
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  const wasEdit = !!CASE_EDIT_ID;
  resetCaseForm();
  $("#case-form").style.display = "none"; toast(wasEdit ? "Case updated." : "Case created."); loadCases();
}
function resetCaseForm() {
  CASE_EDIT_ID = null;
  ["cf-title","cf-ref","cf-type","cf-court","cf-date"].forEach(i => { const e = document.getElementById(i); if (e) e.value = ""; });
  const st = document.getElementById("cf-status"); if (st) st.value = "open";
  const t = $("#cf-form-title"); if (t) t.textContent = "New case";
}
function editCase(id) {
  const c = allCases.find(x => x.id === id); if (!c) return;
  CASE_EDIT_ID = id;
  $("#cf-title").value = c.title || "";
  $("#cf-ref").value = c.ref_number || "";
  $("#cf-type").value = c.case_type || "";
  $("#cf-court").value = c.court || "";
  $("#cf-date").value = c.filing_date || "";
  $("#cf-status").value = c.status || "open";
  $("#cf-form-title").textContent = "Edit case";
  $("#case-form").style.display = "";
  $("#case-form").scrollIntoView({ behavior: "smooth", block: "center" });
}
let allCases = [];
async function loadCases() {
  const box = $("#cases-list"); box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("cases").select("*").order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load cases: " + jcErrMsg(error)); return; }
  allCases = data;
  renderCasesFiltered();
}
function renderCasesFiltered() {
  const box = $("#cases-list"); if (!box) return;
  const q = (val("case-search") || "").toLowerCase();
  const statusF = val("case-filter-status");
  let rows = allCases.filter(c => {
    const matchQ = !q || (c.title||"").toLowerCase().includes(q) || (c.ref_number||"").toLowerCase().includes(q) || (c.court||"").toLowerCase().includes(q);
    const matchS = !statusF || c.status === statusF;
    return matchQ && matchS;
  });
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No cases match. ${allCases.length ? "Try a different search." : "Use “New case” to add your first."}</div>`; return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>Case</th><th>Court</th><th>Type</th><th>Status</th><th></th></tr></thead><tbody>` +
    rows.map(c => `<tr>
      <td><div class="row-title">${esc(c.title)}</div><div class="row-sub">${esc(c.ref_number || "No reference")}</div></td>
      <td>${esc(c.court || "—")}</td>
      <td>${esc(c.case_type || "—")}</td>
      <td><span class="tag"><span class="dot dot-${esc(c.status)}"></span>${esc(c.status)}</span></td>
      <td class="row-actions-cell"><div class="row-actions"><button class="btn btn-ghost btn-sm" data-open="${c.id}">Open</button><button class="btn-icon" data-edit="${c.id}" title="Edit"><span class="ic ic-sm ic-edit"></span></button><button class="btn-icon" data-del="${c.id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div></td>
    </tr>`).join("") + `</tbody></table>`;
}
// ======== Succession / Inheritance ========
let allSuccessionCases = [];
const SUCC_STATUS_LABEL = { draft: "Draft", facts_incomplete: "Facts incomplete", ready_for_calculation: "Ready for calculation", calculated: "Calculated", blocked_unverified: "Blocked — unverified", reviewed: "Reviewed" };
const SUCC_ENTRY_LABEL = { intestate: "Intestate", testate: "Testate", will_dispute: "Will dispute", certificate_probate: "Certificate / probate", estate_administration: "Estate administration" };
async function loadSuccessionCases() {
  const box = $("#succession-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("succession_cases").select("*").order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load succession cases: " + jcErrMsg(error)); return; }
  allSuccessionCases = data || [];
  renderSuccessionFiltered();
}
function renderSuccessionFiltered() {
  const box = $("#succession-list"); if (!box) return;
  const q = (val("succession-search") || "").toLowerCase();
  const statusF = val("succession-filter-status");
  let rows = allSuccessionCases.filter(c => {
    const matchQ = !q || (c.deceased_name || "").toLowerCase().includes(q);
    const matchS = !statusF || c.status === statusF;
    return matchQ && matchS;
  });
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No succession cases match. ${allSuccessionCases.length ? "Try a different search." : "Use “New case” to add your first."}</div>`; return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>Deceased</th><th>Entry type</th><th>Personal law</th><th>Status</th><th></th></tr></thead><tbody>` +
    rows.map(c => `<tr>
      <td><div class="row-title">${esc(c.deceased_name || "Unnamed")}</div><div class="row-sub">${c.date_of_death ? "d. " + fmtDate(c.date_of_death) : ""}</div></td>
      <td>${esc(SUCC_ENTRY_LABEL[c.entry_type] || c.entry_type || "—")}</td>
      <td style="text-transform:capitalize">${esc(c.personal_law || "—")}</td>
      <td><span class="tag"><span class="dot dot-${esc(c.status)}"></span>${esc(SUCC_STATUS_LABEL[c.status] || c.status)}</span></td>
      <td class="row-actions-cell"><div class="row-actions"><button class="btn btn-ghost btn-sm" data-sopen="${c.id}">Open</button><button class="btn-icon" data-sdel="${c.id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div></td>
    </tr>`).join("") + `</tbody></table>`;
}
async function saveSuccessionCase() {
  const msg = $("#scf-msg"); msg.textContent = "";
  const row = {
    entry_type: val("scf-entry-type"),
    personal_law: val("scf-personal-law") || "unverified",
    deceased_name: val("scf-deceased") || null,
    date_of_death: val("scf-dod") || null,
    marital_status: val("scf-marital") || null,
    place_of_death: val("scf-place") || null,
    domicile: val("scf-domicile") || null,
    province: val("scf-province") || null,
    has_will: $("#scf-has-will").checked,
  };
  const r = await supabase.from("succession_cases").insert(row);
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  ["scf-deceased","scf-dod","scf-marital","scf-place","scf-domicile","scf-province"].forEach(i => { const e = document.getElementById(i); if (e) e.value = ""; });
  $("#scf-has-will").checked = false;
  $("#succession-form").style.display = "none"; toast("Succession case created."); loadSuccessionCases();
}

async function openSuccessionCase(id) {
  const d = $("#succession-detail"); d.style.display = ""; d.innerHTML = `<div class="card" style="padding:24px"><div class="state-msg">Loading…</div></div>`;
  const [c, h, it, cv] = await Promise.all([
    supabase.from("succession_cases").select("*").eq("id", id).single(),
    supabase.from("succession_heirs").select("*").eq("succession_case_id", id).order("created_at"),
    supabase.from("succession_estate_items").select("*").eq("succession_case_id", id).order("created_at"),
    supabase.from("succession_calculation_versions").select("*").eq("succession_case_id", id).order("version", { ascending: false }).limit(1),
  ]);
  if (c.error) { d.innerHTML = `<div class="card" style="padding:24px">${dim(jcErrMsg(c.error))}</div>`; return; }
  renderSuccessionDetail(c.data, h.data || [], it.data || [], (cv.data && cv.data[0]) || null);
}


function renderSuccessionDetail(k, heirs, items, calc) {
  const d = $("#succession-detail"); if (!d) return;
  const heirShareHtml = (h) => h.share_fraction
    ? ` · Share: <strong>${esc(h.share_fraction)}</strong> (${esc(Number(h.share_percentage).toFixed(2))}%)${h.share_amount != null ? " = " + fmtPKR(h.share_amount) : ""}${h.share_type_detail || h.share_type ? ` <span class="tag">${esc(h.share_type_detail || h.share_type)}</span>` : ""}`
    : "";
  const heirsHtml = heirs.length ? heirs.map((h) => `<div class="list-row"><div class="main"><div class="t">${esc(SUCC_RELATION_LABEL[h.relation] || h.relation)}${h.full_name ? " — " + esc(h.full_name) : ""}</div><div class="d">${esc(h.survival_status)}${h.excluded ? " · EXCLUDED" + (h.exclusion_reason ? " (" + esc(h.exclusion_reason) + ")" : "") : ""}${heirShareHtml(h)}</div></div><button class="btn-icon" data-shhdel="${h.id}" data-id="${k.id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div>`).join("") : `<div class="empty-box">No heirs added yet.</div>`;

  const itemsHtml = items.length ? items.map((x) => `<div class="list-row"><div class="main"><div class="t">${esc(x.description)} <span class="tag" style="margin-left:4px">${esc(x.item_type)}</span></div><div class="d">${fmtPKR(x.amount)}${x.disputed ? " · disputed" : ""}</div></div><button class="btn-icon" data-sidel="${x.id}" data-id="${k.id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div>`).join("") : `<div class="empty-box">No estate items added yet.</div>`;
  const est = computeSuccessionEstate(items);
  const netEstate = est.netEstate;

  let calcHtml = `<div class="empty-box">Not calculated yet.</div>`;
  if (calc) {
    const shares = calc.steps && calc.inputs && calc.inputs.shares ? calc.inputs.shares : {};
    const rows = Object.entries(shares).map(([label, f]) => `<tr><td>${esc(label)}</td><td>${esc(f.n)}/${esc(f.d)}</td><td>${((f.n / f.d) * 100).toFixed(2)}%</td>${netEstate ? `<td>${fmtPKR((f.n / f.d) * netEstate)}</td>` : ""}</tr>`).join("");
    calcHtml = `
      <div class="row-sub">Version ${esc(calc.version)} — ${calc.is_calculable ? "Calculable" : "Needs manual review"}</div>
      ${(calc.warnings || []).length ? `<div class="state-msg" style="color:var(--danger)">${(calc.warnings || []).map((w) => esc(w)).join("<br>")}</div>` : ""}
      ${rows ? `<table class="data-table"><thead><tr><th>Heir</th><th>Share</th><th>%</th>${netEstate ? "<th>Amount</th>" : ""}</tr></thead><tbody>${rows}</tbody></table>` : ""}
      ${(calc.steps || []).length ? `<details style="margin-top:8px"><summary>Calculation steps</summary><ol>${(calc.steps || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ol></details>` : ""}
    `;
  }

  d.innerHTML = `<div class="card" style="padding:24px">
    <div class="panel-head"><div><h3>${esc(k.deceased_name || "Unnamed")}</h3><p class="panel-sub">${esc(SUCC_ENTRY_LABEL[k.entry_type] || k.entry_type)} · ${esc(k.personal_law)}${k.date_of_death ? " · d. " + fmtDate(k.date_of_death) : ""}</p></div><button class="btn btn-ghost btn-sm" data-act="close-succession-detail">Close</button></div>

    <div class="field-row" style="grid-template-columns:2fr 1fr">
      <div class="field-group"><label class="field-label">Status</label><select class="input" id="sd-status">${Object.entries(SUCC_STATUS_LABEL).map(([v, l]) => `<option value="${v}" ${v === k.status ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="field-group" style="display:flex;align-items:flex-end"><button class="btn btn-ghost btn-sm" data-act="set-succession-status" data-id="${k.id}">Update status</button></div>
    </div>

    <h4 style="margin-top:18px">Heirs</h4>
    <div class="field-row" style="grid-template-columns:1.3fr 1fr 1fr 0.8fr">
      <select class="input" id="sh-relation">${SUCC_RELATIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
      <input class="input" id="sh-name" type="text" placeholder="Full name (optional)">
      <select class="input" id="sh-survival"><option value="alive">Alive</option><option value="predeceased">Predeceased</option><option value="unknown">Unknown</option></select>
      <button class="btn btn-primary btn-sm" data-act="add-heir" data-id="${k.id}">Add</button>
    </div>
    <div>${heirsHtml}</div>

    <h4 style="margin-top:18px">Estate items</h4>
    <div class="field-row" style="grid-template-columns:1fr 1.6fr 0.8fr 0.8fr">
      <select class="input" id="se-type"><option value="asset">Asset</option><option value="liability">Liability</option><option value="funeral_expense">Funeral expense</option><option value="bequest">Bequest (max 1/3)</option><option value="prior_gift">Prior gift</option></select>
      <input class="input" id="se-desc" type="text" placeholder="Description">
      <input class="input" id="se-amount" type="number" placeholder="Amount (PKR)">
      <button class="btn btn-primary btn-sm" data-act="add-estate-item" data-id="${k.id}">Add</button>
    </div>
    <div>${itemsHtml}</div>
    <div class="row-sub" style="margin-top:6px">Net estate for distribution (assets − liabilities − funeral expenses − bequests): ${fmtPKR(netEstate)}${est.bequests ? ` · Bequest cap (1/3 of assets − liabilities − funeral): ${fmtPKR(est.bequestCap)}, recorded bequests: ${fmtPKR(est.bequests)}` : ""}${est.priorGifts ? ` · Prior gifts on record (not subtracted — already outside the current estate): ${fmtPKR(est.priorGifts)}` : ""}</div>
    ${est.bequestExceedsCap ? `<div class="state-msg" style="color:var(--danger)">Recorded bequests (${fmtPKR(est.bequests)}) exceed the Shari'ah 1/3 cap (${fmtPKR(est.bequestCap)}) of the estate after debts/funeral expenses. A bequest beyond 1/3 needs the consent of all adult legal heirs to be valid — calculation is blocked until the bequest amount is corrected or that consent is separately recorded and handled manually.</div>` : ""}

    <h4 style="margin-top:18px">Calculation</h4>
    <p class="panel-sub">Automated calculation currently covers Muslim intestate succession with spouse, parents, sons and daughters only. Siblings, grandparents, grandchildren, wills and other personal laws need manual legal calculation.</p>
    <button class="btn btn-primary btn-sm" data-act="calc-succession" data-id="${k.id}">Calculate shares</button>
    <div style="margin-top:10px">${calcHtml}</div>
  </div>`;
}

async function addSuccessionHeir(caseId) {
  const row = { succession_case_id: caseId, relation: val("sh-relation"), full_name: val("sh-name") || null, survival_status: val("sh-survival") };
  const r = await supabase.from("succession_heirs").insert(row);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  openSuccessionCase(caseId);
}
async function addSuccessionEstateItem(caseId) {
  const desc = val("se-desc");
  if (!desc) return toast("Description is required", true);
  const row = { succession_case_id: caseId, item_type: val("se-type"), description: desc, amount: val("se-amount") ? Number(val("se-amount")) : null };
  const r = await supabase.from("succession_estate_items").insert(row);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  openSuccessionCase(caseId);
}
async function calcAndSaveSuccession(caseId) {
  try {
    const [cRes, hRes, itRes] = await Promise.all([
      supabase.from("succession_cases").select("*").eq("id", caseId).single(),
      supabase.from("succession_heirs").select("*").eq("succession_case_id", caseId),
      supabase.from("succession_estate_items").select("*").eq("succession_case_id", caseId),
    ]);
    if (cRes.error) return toast(jcErrMsg(cRes.error), true);
    if (hRes.error) return toast(jcErrMsg(hRes.error), true);
    if (itRes.error) return toast(jcErrMsg(itRes.error), true);
    const caseRow = cRes.data;
    const allHeirs = hRes.data || [];
    const heirsAlive = allHeirs.filter((h) => h.survival_status === "alive" && !h.excluded);

    let result;
    if (caseRow.personal_law !== "muslim") {
      result = { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps: [], warnings: [`Automated calculation currently only covers Muslim (Hanafi) intestate succession. This case is marked "${caseRow.personal_law}" — please calculate manually under the applicable personal law.`] };
    } else if (caseRow.entry_type !== "intestate") {
      result = { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps: [], warnings: [`Automated calculation only covers intestate succession. This case is "${SUCC_ENTRY_LABEL[caseRow.entry_type] || caseRow.entry_type}" — a will or other document governs distribution here and needs manual review.`] };
    } else {
      result = calcMuslimIntestate(heirsAlive);
    }

    // Explicit frontend short-circuit: an invalid/non-calculable result (duplicate
    // father/mother, unsupported personal law or entry type, unsupported relations, or
    // the internal consistency guard inside calcMuslimIntestate) must never reach the
    // succession_save_calculation() RPC at all. This does not depend on, and is not a
    // substitute for, the RPC/SQL also rejecting an is_calculable:false payload — it is
    // an independent, client-side guarantee that no write of any kind (version row, heir
    // update, or status change) is even attempted for a blocked calculation, so whether
    // the RPC's own handling of p_is_calculable:false is correct is no longer load-bearing
    // for this specific failure mode. Nothing is persisted; the warnings are shown as-is
    // and any previously saved calculation for this case is left untouched.
    if (!result.is_calculable) {
      (result.warnings && result.warnings.length ? result.warnings : ["Could not auto-calculate — see case for details."]).forEach((w) => toast(w, true));
      return;
    }

    // Bequest (wasiyyah) is capped at 1/3 of the estate after debts/funeral expenses.
    // computeSuccessionEstate() (shared with renderSuccessionDetail) checks that cap — if
    // recorded bequests exceed it, block the calculation entirely rather than silently
    // computing heir shares against an estate figure the UI itself flags as invalid.
    const items = itRes.data || [];
    const est = computeSuccessionEstate(items);
    if (est.bequestExceedsCap) {
      toast(`Recorded bequests (${fmtPKR(est.bequests)}) exceed the 1/3 cap (${fmtPKR(est.bequestCap)}) of the estate after debts/funeral expenses. Correct the bequest amount, or — if all adult heirs have validly consented to the excess — record that separately and calculate manually.`, true);
      return;
    }

    let denom = 1; for (const k in result.shares) denom = (denom * result.shares[k].d) / fgcd(denom, result.shares[k].d);

    // Net estate for distribution: assets minus liabilities/funeral expenses/bequests
    // (bequest-cap-checked above). Prior gifts are already outside the current estate and
    // are not subtracted — see computeSuccessionEstate().
    const netEstate = est.netEstate;

    // share_type is restricted by succession_heirs_share_type_check to the canonical set
    // 'fixed' | 'residuary' | 'excluded' | 'unresolved'; perHeirType (from
    // calcMuslimIntestate) is already reduced to that set. share_type_detail carries the
    // full human-readable entitlement description for display and is unconstrained text.
    const perHeir = result.perHeir || {};
    const perHeirType = result.perHeirType || {};
    const perHeirTypeDetail = result.perHeirTypeDetail || {};

    // Built once as a plain array and handed to the succession_save_calculation() RPC,
    // which inserts the calculation version, bulk-updates every one of these heir rows
    // (or clears a heir's share fields when it has no entry f here), and updates the case
    // status — all inside ONE Postgres function call, i.e. one transaction. If any part
    // fails, the RPC raises and nothing commits: no version row, no heir updates, no status
    // change. This replaces the previous sequence of independent insert + N updates + a
    // separate status update, where one failed heir update could leave the case marked
    // "calculated" with only some heirs' shares actually saved.
    const heirShares = allHeirs.map((h) => {
      const f = perHeir[h.id];
      return f
        ? {
            id: h.id,
            share_type: perHeirType[h.id] || null,
            share_type_detail: perHeirTypeDetail[h.id] || null,
            share_fraction: fstr(f),
            share_percentage: Number(((f.n / f.d) * 100).toFixed(4)),
            share_amount: netEstate ? Number(((f.n / f.d) * netEstate).toFixed(2)) : null,
          }
        : { id: h.id, share_type: null, share_type_detail: null, share_fraction: null, share_percentage: null, share_amount: null };
    });

    const rpcRes = await supabase.rpc("succession_save_calculation", {
      p_case_id: caseId,
      p_rule_set_version: "hanafi-nuclear-v1",
      p_inputs: { heirs: heirsAlive, shares: result.shares },
      p_steps: result.steps,
      p_denominator: denom,
      p_warnings: result.warnings,
      p_is_calculable: result.is_calculable,
      p_heir_shares: heirShares,
    });
    if (rpcRes.error) {
      // Nothing was committed (the function's transaction rolled back) — the case keeps
      // its previous status and no stale/partial shares are left on any heir, so this is
      // reported as a plain failure, never as a partial success.
      toast("Calculation could not be saved — nothing was changed: " + jcErrMsg(rpcRes.error), true);
      return;
    }

    toast(result.is_calculable ? "Shares calculated." : "Could not auto-calculate — see warnings.", !result.is_calculable);
    openSuccessionCase(caseId);
  } catch (err) {
    toast("Calculation failed: " + (err && err.message ? err.message : String(err)), true);
  }
}

async function openCase(id) {
  HEARING_EDIT_ID = null;
  const d = $("#case-detail"); d.style.display = ""; d.innerHTML = `<div class="card" style="padding:24px"><div class="state-msg">Loading case…</div></div>`;
  if (!allParties.length) { const dirR = await supabase.from("parties").select("*").order("full_name"); if (!dirR.error) allParties = dirR.data || []; }
  const [c, h, n, p, docs] = await Promise.all([
    supabase.from("cases").select("*").eq("id", id).single(),
    supabase.from("case_hearings").select("*").eq("case_id", id).order("hearing_date", { ascending: false }).order("hearing_time", { ascending: false, nullsFirst: false }),
    supabase.from("case_notes").select("*").eq("case_id", id).order("created_at", { ascending: false }),
    supabase.from("case_parties").select("*").eq("case_id", id).order("created_at", { ascending: false }),
    supabase.from("case_documents").select("*").eq("case_id", id).order("created_at", { ascending: false })]);
  if (c.error) { d.innerHTML = `<div class="card" style="padding:24px">${dim(jcErrMsg(c.error))}</div>`; return; }
  const k = c.data;
  const opts = ["open","pending","closed","archived"].map(s => `<option value="${s}" ${s === k.status ? "selected" : ""}>${s}</option>`).join("");

  const hearingsHtml = h.error ? dim(jcErrMsg(h.error)) : (h.data.length ? h.data.map(x => `<div class="list-row"><div class="main"><div class="t">${esc(x.purpose || "Hearing")}</div><div class="d">${fmtDateTime(x.hearing_date, x.hearing_time)}${x.next_hearing_date ? ` · next hearing ${fmtDate(x.next_hearing_date)}` : ""}</div>${x.proceedings ? `<div class="d" style="margin-top:4px">${esc(x.proceedings)}</div>` : ""}</div><div style="display:flex;gap:6px"><button class="btn-icon" data-hedit="${x.id}" data-cid="${id}" data-hdate="${x.hearing_date || ""}" data-htime="${x.hearing_time || ""}" data-hpurpose="${esc(x.purpose || "")}" data-hproc="${esc(x.proceedings || "")}" data-hnext="${x.next_hearing_date || ""}" title="Edit"><span class="ic ic-sm ic-edit"></span></button><button class="btn-icon" data-hdel="${x.id}" data-cid="${id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div></div>`).join("") : `<div class="empty-box">No hearings yet.</div>`);

  const partiesHtml = p.error ? dim(jcErrMsg(p.error)) : (p.data.length ? p.data.map(x => `<div class="list-row"><div class="main"><div class="t">${esc(x.name)} <span class="tag" style="margin-left:4px">${esc(x.party_role)}</span></div>${x.contact ? `<div class="d">${esc(x.contact)}</div>` : ""}</div><button class="btn-icon" data-pdel="${x.id}" data-cid="${id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div>`).join("") : `<div class="empty-box">No parties added yet.</div>`);

  const IMG_EXT_RE = /\.(jpe?g|png|gif|webp|bmp|svg)$/i;
  const allDocs = docs.error ? [] : (docs.data || []);
  const imageDocs = allDocs.filter(x => IMG_EXT_RE.test(x.file_name || ""));
  const fileDocs = allDocs.filter(x => !IMG_EXT_RE.test(x.file_name || ""));

  const docsHtml = docs.error ? dim(jcErrMsg(docs.error)) : (fileDocs.length ? fileDocs.map(x => `<div class="list-row"><div class="main" style="display:flex;align-items:center;gap:8px"><span class="ic ic-file" style="color:var(--faint)"></span><div><div class="t">${esc(x.file_name)}</div><div class="d">${fmtBytes(x.file_size)}</div></div></div><div class="row-actions"><button class="btn-icon" data-dget="${x.file_path}" title="Download"><span class="ic ic-sm ic-download"></span></button><button class="btn-icon" data-ddel="${x.id}" data-path="${x.file_path}" data-cid="${id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div></div>`).join("") : `<div class="empty-box">No documents uploaded yet.</div>`);

  // Image Gallery — any uploaded case document that looks like an image is shown here
  // instead of the plain file list: a large preview plus a thumbnail strip, exactly the
  // "big image + clickable thumbnails" layout, but backed by real Supabase Storage files
  // (signed URLs, 1 hour) instead of hardcoded local files.
  let galleryHtml = "";
  if (imageDocs.length) {
    const signed = await Promise.all(imageDocs.map(x => supabase.storage.from("case-documents").createSignedUrl(x.file_path, 3600)));
    const urls = signed.map((r, i) => ({ url: r.data?.signedUrl || "", doc: imageDocs[i] })).filter(x => x.url);
    if (urls.length) {
      galleryHtml = `<div class="jg-gallery">
        <div class="jg-large"><img src="${esc(urls[0].url)}" alt="${esc(urls[0].doc.file_name)}" data-gallery-large></div>
        <div class="jg-thumbs">
          ${urls.map((u, i) => `<div class="jg-thumb-wrap">
            <img src="${esc(u.url)}" alt="${esc(u.doc.file_name)}" data-gallery-thumb="${esc(u.url)}" class="${i === 0 ? "active" : ""}">
            <button class="btn-icon jg-thumb-del" data-ddel="${u.doc.id}" data-path="${esc(u.doc.file_path)}" data-cid="${id}" title="Delete"><span class="ic ic-sm ic-trash"></span></button>
          </div>`).join("")}
        </div>
      </div>`;
    }
  }

  const notesHtml = n.error ? dim(jcErrMsg(n.error)) : (n.data.length ? n.data.map(x => `<div class="list-row"><div class="main"><div class="t">${esc(x.body)}</div><div class="d">${new Date(x.created_at).toLocaleString()}</div></div></div>`).join("") : `<div class="empty-box">No notes yet.</div>`);

  d.innerHTML = `<div class="card detail-card">
    <div class="detail-header">
      <div>
        <h2>${esc(k.title)}</h2>
        <div class="detail-meta">${esc(k.ref_number || "No reference")}<span class="sep">·</span>${esc(k.court || "No court set")}<span class="sep">·</span>${esc(k.case_type || "No type set")}<span class="sep">·</span>Filed ${fmtDate(k.filing_date)}</div>
      </div>
      <button class="btn-icon" data-act="close-detail"><span class="ic ic-x"></span></button>
    </div>
    <div class="status-select-row">
      <label class="field-label" style="margin:0">Status</label>
      <select class="input" id="cd-status">${opts}</select>
      <button class="btn btn-ghost btn-sm" data-act="set-status" data-id="${id}">Update</button>
    </div>
    <div class="detail-body">
    <div class="tabs">
      <button class="tab-btn active" data-tab="overview">Overview</button>
      <button class="tab-btn" data-tab="parties">Parties (${p.data?.length||0})</button>
      <button class="tab-btn" data-tab="hearings">Hearings (${h.data?.length||0})</button>
      <button class="tab-btn" data-tab="notes">Notes (${n.data?.length||0})</button>
      <button class="tab-btn" data-tab="documents">Documents (${docs.data?.length||0})</button>
    </div>
    <div class="detail-content">
    <div class="tab-panel active" data-tab="overview">
      <div class="field-row" style="grid-template-columns:1fr 1fr">
        <div><div class="field-label">Jurisdiction</div><div>${esc(k.jurisdiction || "Not set")}</div></div>
        <div><div class="field-label">Created</div><div>${fmtDate(k.created_at?.slice(0,10))}</div></div>
      </div>
    </div>
    <div class="tab-panel" data-tab="parties">
      ${partiesHtml}
      <div class="inline-form">
        <div class="inline-form-row">
          <select class="input" id="pt-pick" style="max-width:220px"><option value="">— Or pick from Parties directory —</option>${allParties.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join("")}</select>
          <input class="input" id="pt-name" placeholder="Party name *">
          <select class="input" id="pt-role" style="max-width:160px"><option value="other" selected>Other</option><option value="petitioner">Petitioner</option><option value="respondent">Respondent</option><option value="complainant">Complainant</option><option value="accused">Accused</option><option value="witness">Witness</option></select>
          <input class="input" id="pt-contact" placeholder="Contact">
          <button class="btn btn-primary btn-sm" data-act="add-party" data-id="${id}">Add party</button>
        </div>
      </div>
    </div>
    <div class="tab-panel" data-tab="hearings">
      ${hearingsHtml}
      <div class="inline-form">
        <div class="inline-form-row">
          <input class="input" type="date" id="hd-date" title="Hearing date" style="max-width:150px">
          <input class="input" type="time" id="hd-time" title="Hearing time" style="max-width:110px">
          <input class="input" id="hd-purpose" placeholder="Purpose">
          <input class="input" id="hd-proc" placeholder="Proceedings">
          <input class="input" type="date" id="hd-next" title="Next hearing" style="max-width:150px">
          <button class="btn btn-primary btn-sm" id="hd-save-btn" data-act="add-hearing" data-id="${id}">Add hearing</button>
        </div>
      </div>
    </div>
    <div class="tab-panel" data-tab="notes">
      ${notesHtml}
      <div class="inline-form">
        <div class="inline-form-row">
          <input class="input" id="nt-body" placeholder="Add a private note">
          <button class="btn btn-primary btn-sm" data-act="add-note" data-id="${id}">Add note</button>
        </div>
      </div>
    </div>
    <div class="tab-panel" data-tab="documents">
      ${galleryHtml}
      ${docsHtml}
      <div class="inline-form">
        <div class="inline-form-row">
          <input type="file" class="input" id="doc-file" style="padding-top:6px">
          <button class="btn btn-primary btn-sm" id="doc-upload-btn" data-act="upload-doc" data-id="${id}">Upload</button>
        </div>
        <div id="doc-msg" class="field-msg"></div>
      </div>
    </div>
    </div>
    </div>
  </div>`;
  d.scrollIntoView({ behavior: "smooth", block: "start" });
}
let NF_EDIT_ID = null; // null = adding a new personal note; set = editing an existing one
let NF_ALL_NOTES = []; // client-side cache of the signed-in user's own notes, for search/sort
async function loadNotes() {
  const box = $("#notes-list"); box.innerHTML = `<div class="state-msg">Loading…</div>`;
  // RLS (notes_select_visible) already scopes this to the caller's own notes
  // (plus public/class-visible ones) — this is the user's private note list.
  const { data, error } = await supabase.from("notes").select("*").order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load notes: " + jcErrMsg(error)); return; }
  NF_ALL_NOTES = data || [];
  renderTagFilterOptions();
  renderMyNotes();
}
// Rebuilds the "Subject/tag" filter's <option> list from whatever tags the
// user's own notes actually use, preserving their current filter choice.
function renderTagFilterOptions() {
  const sel = $("#nf-tag-filter"); if (!sel) return;
  const current = sel.value || "";
  const tags = [...new Set(NF_ALL_NOTES.map(n => n.subject_tag).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  sel.innerHTML = `<option value="">All</option>` + tags.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
  if (tags.includes(current)) sel.value = current;
}
// Search + tag filter + sort over the already-fetched notes — no extra round
// trip, since a personal note list is small enough to filter client-side.
function renderMyNotes() {
  const box = $("#notes-list"); if (!box) return;
  const q = (val("nf-search") || "").trim().toLowerCase();
  const tagFilter = val("nf-tag-filter") || "";
  const sortBy = val("nf-sort") || "newest";
  let rows = NF_ALL_NOTES.filter(x =>
    (!q || (x.title || "").toLowerCase().includes(q) || (x.content_html || "").toLowerCase().includes(q)) &&
    (!tagFilter || x.subject_tag === tagFilter));
  rows = rows.slice().sort((a, b) => {
    if (sortBy === "title") return (a.title || "").localeCompare(b.title || "");
    if (sortBy === "oldest") return new Date(a.created_at) - new Date(b.created_at);
    return new Date(b.created_at) - new Date(a.created_at);
  });
  box.innerHTML = rows.length ? rows.map(x => `<div class="list-row">
    <div class="main"><div class="t">${esc(x.title)}${x.subject_tag ? ` <span style="color:var(--muted);font-size:11px">· ${esc(x.subject_tag)}</span>` : ""}</div><div class="d">${esc(x.content_html)}</div><div class="d" style="margin-top:2px">${new Date(x.created_at).toLocaleString()}</div></div>
    <div style="display:flex;gap:6px;align-items:flex-start">
      <button class="btn btn-ghost btn-sm" onclick="editNote('${x.id}', ${JSON.stringify(x.title)}, ${JSON.stringify(x.content_html)}, ${JSON.stringify(x.subject_tag || "")})">Edit</button>
      <button class="btn btn-ghost btn-sm" onclick="deleteNote('${x.id}')">Delete</button>
    </div>
  </div>`).join("") : `<div class="empty-box">${q || tagFilter ? "No notes match." : "No notes yet."}</div>`;
}
function editNote(id, title, body, tag) {
  NF_EDIT_ID = id;
  $("#nf-title").value = title; $("#nf-body").value = body; $("#nf-tag").value = tag || "";
  $("#nf-save-btn").textContent = "Save changes"; $("#nf-cancel-btn").style.display = "";
  $("#nf-title").scrollIntoView({ behavior: "smooth", block: "center" });
}
function cancelEditNote() {
  NF_EDIT_ID = null;
  $("#nf-title").value = ""; $("#nf-body").value = ""; $("#nf-tag").value = "";
  $("#nf-save-btn").textContent = "Add"; $("#nf-cancel-btn").style.display = "none";
}
async function deleteNote(id) {
  if (!(await confirmModal("Delete this note?", "This cannot be undone."))) return;
  const r = await supabase.from("notes").delete().eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  if (NF_EDIT_ID === id) cancelEditNote();
  loadNotes();
}
async function saveNote() {
  const msg = $("#nf-msg"); msg.textContent = "";
  if (!val("nf-title")) { msg.textContent = "Title is required."; return; }
  if (!val("nf-body")) { msg.textContent = "Note body is required."; return; }
  const payload = { title: val("nf-title"), content_html: val("nf-body"), subject_tag: val("nf-tag") || null };
  // Omit author_id on insert — the column defaults to auth.uid(). Reading
  // session.user.id here instead both risked overriding that default with a
  // stale value and could throw outright if session was still null.
  const r = NF_EDIT_ID
    ? await supabase.from("notes").update(payload).eq("id", NF_EDIT_ID)
    : await supabase.from("notes").insert(payload);
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  const wasEdit = !!NF_EDIT_ID;
  cancelEditNote();
  toast(wasEdit ? "Note updated." : "Note added.");
  loadNotes();
}
// --- Publications (news_articles) ---
// Public homepage only ever shows rows where published_at IS NOT NULL (enforced by RLS
// policy news_articles_select_published_or_owner) — "Save as draft" leaves published_at
// null, "Publish" sets it to now(). author_id defaults to auth.uid() via RLS/insert policy,
// so it's never set from the client (same pattern as notes above).
let pubRowCache = [];
let pubEditId = null;
async function initPublications() { await loadMyPublications(); }
const PUB_TYPE_LABEL = { article: "Article", blog: "Blog", notice: "Notice", announcement: "Announcement", event: "Event" };
async function loadMyPublications() {
  const box = $("#pub-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data: { user } = {} } = await supabase.auth.getUser();
  if (!user) { box.innerHTML = dim("Sign in to manage your publications."); return; }
  let q = supabase.from("news_articles")
    .select("id,title,slug,excerpt,cover_image,published_at,created_at,content_type,event_date,event_location")
    .eq("author_id", user.id);
  const typeFilter = val("pub-filter-type");
  if (typeFilter) q = q.eq("content_type", typeFilter);
  const { data, error } = await q.order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  pubRowCache = data || [];
  if (!pubRowCache.length) { box.innerHTML = `<div class="empty-box">No publications yet — use "+ New publication" to write your first one.</div>`; return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>Type</th><th>Title</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>` +
    pubRowCache.map(p => `<tr>
      <td><span class="tag">${esc(PUB_TYPE_LABEL[p.content_type] || p.content_type)}</span></td>
      <td><div class="row-title">${esc(p.title)}</div><div class="row-sub">${esc(p.excerpt || (p.content_type === "event" && p.event_date ? new Date(p.event_date).toLocaleString() : "") || "")}</div></td>
      <td>${p.published_at ? `<span class="vbadge verified">Published</span>` : `<span class="vbadge unverified">Draft</span>`}</td>
      <td>${p.created_at ? new Date(p.created_at).toLocaleDateString() : "—"}</td>
      <td style="white-space:nowrap">
        <button class="btn-icon" data-act="pub-edit" data-id="${p.id}" title="Edit"><span class="ic ic-sm ic-edit"></span></button>
        ${p.published_at
          ? `<button class="btn btn-ghost btn-sm" data-act="pub-toggle" data-id="${p.id}" data-v="unpublish">Unpublish</button>`
          : `<button class="btn btn-ghost btn-sm" data-act="pub-toggle" data-id="${p.id}" data-v="publish">Publish</button>`}
        <button class="btn-icon" data-act="pub-del" data-id="${p.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
function pubSlugify(title) {
  return (title || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || ("item-" + Date.now());
}
function pubToggleEventFields() {
  const isEvent = val("pub-f-type") === "event";
  const el = $("#pub-event-fields"); if (el) el.style.display = isEvent ? "" : "none";
}
window.pubToggleEventFields = pubToggleEventFields; // called from an inline onchange in the generated form; app-main.js is a module script, so this must be exposed on window explicitly
function pubShowForm() {
  pubEditId = null;
  $("#pub-form-title").textContent = "New publication";
  ["pub-f-title", "pub-f-excerpt", "pub-f-cover", "pub-f-content", "pub-f-event-date", "pub-f-event-loc"].forEach(id => { const e = $("#" + id); if (e) e.value = ""; });
  $("#pub-f-type").value = "article";
  pubToggleEventFields();
  pubUpdateCoverPreview();
  $("#pub-msg").textContent = "";
  $("#pub-form").style.display = "";
  $("#pub-form").scrollIntoView({ behavior: "smooth", block: "center" });
}
function pubEditRow(id) {
  const p = pubRowCache.find(r => r.id === id); if (!p) return;
  pubEditId = id;
  $("#pub-form-title").textContent = "Edit publication";
  // excerpt/cover_image/title/type/event fields are in the list payload already; full
  // content is fetched on demand so the list query above stays light.
  supabase.from("news_articles").select("content").eq("id", id).single().then(({ data }) => {
    $("#pub-f-content").value = (data && data.content) || "";
  });
  $("#pub-f-title").value = p.title || "";
  $("#pub-f-excerpt").value = p.excerpt || "";
  $("#pub-f-cover").value = p.cover_image || "";
  $("#pub-f-type").value = p.content_type || "article";
  $("#pub-f-event-date").value = p.event_date ? new Date(p.event_date).toISOString().slice(0, 16) : "";
  $("#pub-f-event-loc").value = p.event_location || "";
  pubToggleEventFields();
  pubUpdateCoverPreview();
  $("#pub-msg").textContent = "";
  $("#pub-form").style.display = "";
  $("#pub-form").scrollIntoView({ behavior: "smooth", block: "center" });
}
function pubCancelForm() { pubEditId = null; $("#pub-form").style.display = "none"; }
function pubUpdateCoverPreview() {
  const url = val("pub-f-cover");
  const img = $("#pub-f-cover-preview"), rm = $("#pub-f-cover-remove");
  if (url) { img.src = url; img.style.display = ""; if (rm) rm.style.display = ""; }
  else { img.style.display = "none"; img.src = ""; if (rm) rm.style.display = "none"; }
}
document.addEventListener("change", async (e) => {
  if (e.target.id !== "pub-f-cover-file") return;
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const msg = $("#pub-f-cover-msg");
  msg.textContent = "Uploading…";
  const url = await uploadSiteAsset(file, "publications");
  if (!url) { msg.textContent = ""; return; } // uploadSiteAsset already toasts the error
  $("#pub-f-cover").value = url;
  pubUpdateCoverPreview();
  msg.textContent = "Uploaded.";
  setTimeout(() => { if (msg.textContent === "Uploaded.") msg.textContent = ""; }, 2500);
});
document.addEventListener("click", (e) => {
  if (e.target.id !== "pub-f-cover-remove") return;
  $("#pub-f-cover").value = "";
  pubUpdateCoverPreview();
});
document.addEventListener("input", (e) => { if (e.target.id === "pub-f-cover") pubUpdateCoverPreview(); });
async function pubFormSave() {
  const msg = $("#pub-msg"); msg.textContent = "";
  const title = val("pub-f-title");
  const content = val("pub-f-content");
  const contentType = val("pub-f-type") || "article";
  if (!title) { msg.textContent = "Title is required."; return; }
  if (!content) { msg.textContent = "Content is required."; return; }
  if (contentType === "event" && !val("pub-f-event-date")) { msg.textContent = "Event date & time is required for an event."; return; }
  const payload = {
    title, excerpt: val("pub-f-excerpt") || null, cover_image: val("pub-f-cover") || null, content,
    content_type: contentType,
    event_date: contentType === "event" && val("pub-f-event-date") ? new Date(val("pub-f-event-date")).toISOString() : null,
    event_location: contentType === "event" ? (val("pub-f-event-loc") || null) : null,
  };
  let r;
  if (pubEditId) {
    r = await supabase.from("news_articles").update(payload).eq("id", pubEditId);
  } else {
    r = await supabase.from("news_articles").insert({ ...payload, slug: pubSlugify(title) });
  }
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  const wasEdit = !!pubEditId;
  pubCancelForm();
  toast(wasEdit ? "Publication updated." : "Saved as draft — use \"Publish\" when it's ready for the homepage.");
  loadMyPublications();
}
async function pubDeleteRow(id) {
  if (!(await confirmModal("Delete this publication?", "This cannot be undone."))) return;
  const r = await supabase.from("news_articles").delete().eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true); else loadMyPublications();
}
async function pubTogglePublish(id, action) {
  const r = await supabase.from("news_articles").update({ published_at: action === "publish" ? new Date().toISOString() : null }).eq("id", id);
  if (r.error) toast(jcErrMsg(r.error), true);
  else { toast(action === "publish" ? "Published — now visible on the homepage." : "Unpublished — removed from the homepage."); loadMyPublications(); }
}
async function fillTaskCaseOptions() {
  const sel = $("#tf-case"); if (!sel || sel.dataset.filled) return;
  const { data, error } = await supabase.from("cases").select("id, title").order("title");
  if (!error && data) { sel.innerHTML = `<option value="">No case</option>` + data.map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join(""); sel.dataset.filled = "1"; }
}
let TASK_EDIT_ID = null; // null = creating a new task; set = editing an existing one (via editTask())
async function saveTask() {
  const msg = $("#tf-msg"); msg.textContent = "";
  if (!val("tf-title")) { msg.textContent = "Task title is required."; return; }
  const payload = { title: val("tf-title"), due_date: val("tf-due") || null, priority: val("tf-pri"), case_id: val("tf-case") || null };
  const r = TASK_EDIT_ID
    ? await supabase.from("tasks").update(payload).eq("id", TASK_EDIT_ID)
    : await supabase.from("tasks").insert(payload);
  if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  const wasEdit = !!TASK_EDIT_ID;
  resetTaskForm();
  toast(wasEdit ? "Task updated." : "Task added."); loadTasks();
}
function resetTaskForm() {
  TASK_EDIT_ID = null;
  $("#tf-title").value = ""; $("#tf-due").value = ""; $("#tf-case").value = ""; $("#tf-pri").value = "normal";
  const b = $("#tf-save-btn"); if (b) b.textContent = "Add";
}
function editTask(id) {
  const t = allTasks.find(x => x.id === id); if (!t) return;
  TASK_EDIT_ID = id;
  $("#tf-title").value = t.title || "";
  $("#tf-due").value = t.due_date || "";
  $("#tf-pri").value = t.priority || "normal";
  fillTaskCaseOptions().then(() => { $("#tf-case").value = t.case_id || ""; });
  const b = $("#tf-save-btn"); if (b) b.textContent = "Update";
  $("#tf-title").scrollIntoView({ behavior: "smooth", block: "center" });
  $("#tf-title").focus();
}
let allTasks = [];
async function loadTasks() {
  await fillTaskCaseOptions();
  const box = $("#tasks-list"); box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("tasks").select("*, cases(title)").order("status").order("due_date", { ascending: true, nullsFirst: false });
  if (error) { box.innerHTML = dim("Cannot load tasks: " + jcErrMsg(error)); return; }
  allTasks = data || [];
  renderTasksFiltered();
}
function renderTasksFiltered() {
  const box = $("#tasks-list"); if (!box) return;
  const q = (val("task-search") || "").toLowerCase();
  const statusF = val("task-filter-status"), priF = val("task-filter-priority"), dueF = val("task-filter-due");
  const todayStr = new Date().toISOString().slice(0, 10);
  const dueBucket = (t) => {
    if (!t.due_date) return "none";
    if (t.due_date < todayStr) return "overdue";
    if (t.due_date === todayStr) return "today";
    return "upcoming";
  };
  const rows = allTasks.filter(t => {
    const matchQ = !q || (t.title || "").toLowerCase().includes(q) || (t.cases?.title || "").toLowerCase().includes(q);
    const matchS = !statusF || t.status === statusF;
    const matchP = !priF || t.priority === priF;
    const matchD = !dueF || dueBucket(t) === dueF;
    return matchQ && matchS && matchP && matchD;
  });
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No tasks match. ${allTasks.length ? "Try a different search or filter." : "Add your first task above."}</div>`; return; }
  box.innerHTML = rows.map(t => {
    const bucket = dueBucket(t);
    const overdue = bucket === "overdue" && t.status !== "done";
    return `<div class="task-row">
    <button class="task-check ${t.status === "done" ? "done" : ""}" data-tdone="${t.id}" data-to="${t.status === "done" ? "pending" : "done"}">${t.status === "done" ? "✓" : ""}</button>
    <span class="tt ${t.status === "done" ? "done" : ""}">${esc(t.title)}</span>
    <span class="tag"><span class="dot dot-${esc(t.priority)}"></span>${esc(t.priority)}</span>
    ${t.cases?.title ? `<span class="tag" style="cursor:pointer" title="Open linked case" data-topen="${t.case_id}">${esc(t.cases.title)}</span>` : ""}
    <span class="task-due"${overdue ? ' style="color:var(--danger);font-weight:600"' : ""}>${t.due_date ? (overdue ? "Overdue: " : "") + fmtDate(t.due_date) : ""}</span>
    <button class="btn-icon" data-tedit="${t.id}" title="Edit"><span class="ic ic-sm ic-edit"></span></button>
    <button class="btn-icon" data-tdel="${t.id}" title="Delete"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button>
  </div>`;
  }).join("");
}
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
function fmtBytes(n) {
  if (!n && n !== 0) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}
function safeStorageName(name) {
  const dot = name.lastIndexOf(".");
  const hasExt = dot > 0 && dot < name.length - 1 && (name.length - dot) <= 12;
  const base = (hasExt ? name.slice(0, dot) : name).normalize("NFKD").replace(/[^\w\-]+/g, "_").replace(/^_+|_+$/g, "");
  const ext = hasExt ? "." + name.slice(dot + 1).normalize("NFKD").replace(/[^\w]+/g, "") : "";
  return (base || "file") + ext;
}
export function jcErrMsg(error) {
  if (!error) return "Something went wrong.";
  const m = error.message || String(error);
  if (/invalid key/i.test(m)) return "That file name has characters the storage service can't accept.";
  if (/row-level security/i.test(m) || /permission denied/i.test(m)) return "You don't have access to do that.";
  if (/network/i.test(m) || /fetch/i.test(m)) return "Network error — check your connection and try again.";
  // Postgres unique-violation: check which constraint actually fired before
  // falling back to a generic message — different constraints need different wording.
  if (error.code === "23505" || /duplicate key value violates unique constraint/i.test(m)) {
    if (/profiles_cnic_unique_restricted/.test(m)) return "This CNIC is already registered on another account.";
    if (/profiles_member_id_key/.test(m)) return "That member ID is already assigned to another account.";
    if (/profiles_pkey/.test(m)) return "An account for this user already exists.";
    if (!error.code && /already exists/i.test(m)) return "A file with that name already exists.";
    return "This already exists — please use a different value.";
  }
  if (/duplicate/i.test(m)) return "A file with that name already exists.";
  return m;
}
window.jcErrMsg = jcErrMsg; // used by loadNotifications() in a classic <script> block
async function uploadDoc(caseId) {
  const msg = $("#doc-msg"), fileInput = $("#doc-file"), btn = $("#doc-upload-btn");
  const file = fileInput?.files?.[0];
  if (!file) { msg.textContent = "Choose a file first."; return; }
  if (file.size === 0) { msg.textContent = "That file is empty."; return; }
  if (file.size > MAX_UPLOAD_BYTES) { msg.textContent = `File is too large (${fmtBytes(file.size)}). Max is ${fmtBytes(MAX_UPLOAD_BYTES)}.`; return; }
  msg.style.color = ""; msg.textContent = "Uploading…"; if (btn) btn.disabled = true;
  try {
    const path = `${caseId}/${Date.now()}-${safeStorageName(file.name)}`;
    const up = await supabase.storage.from("case-documents").upload(path, file);
    if (up.error) throw up.error;
    const r = await supabase.from("case_documents").insert({ case_id: caseId, file_path: path, file_name: file.name, file_size: file.size });
    if (r.error) { await supabase.storage.from("case-documents").remove([path]); throw r.error; }
    msg.textContent = ""; toast("Document uploaded."); openCase(caseId);
  } catch (err) {
    msg.textContent = jcErrMsg(err);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ======== Site Settings (branding / SEO) — admin-controlled, publicly applied ========
// This section drives everything a non-technical client should be able to change
// without touching code: title, meta description, logo, nav links, hero text,
// hero/background image, and the SEO/social-preview tags. Reads are public (RLS:
// site_settings_public_read); writes require private.is_admin() (see the
// site_settings_migration.sql file for the schema + policies).
// Library & Tools Visibility (Site Settings tab 10): one entry per public tool link that
// appears in every "Library ▾" nav dropdown (scripts/app-part2.js toggleLibraryNavMenu).
// `href` matches the <a> as written in the nav markup (index.html and the static pages'
// shared header) so applyPublicSiteSettings() can find and hide/show it without needing
// a dedicated id on every copy. `selector` additionally targets the standalone public tool
// section/page itself, so turning a tool off both removes its nav link and blocks the tool.
const JC_TOOLS_LIST = [
  { key: "succession", field: "tools_public_succession", href: "/succession" },
  { key: "desk", field: "tools_public_desk", href: "/desk.html" },
  { key: "ict", field: "tools_public_ict", href: "/ict-tools.html" },
  { key: "community", field: "tools_public_community", href: "/community.html" },
  { key: "workflow", field: "tools_public_workflow", href: "/workflows.html" },
  { key: "quickrefs", field: "tools_public_quickrefs", href: "/quick-references.html" },
];

let SITE_SETTINGS_CACHE = null;

async function fetchSiteSettings() {
  const { data, error } = await supabase.from("site_settings").select("*").eq("id", 1).maybeSingle();
  if (error) { console.warn("site_settings load:", error); return null; }
  SITE_SETTINGS_CACHE = data;
  return data;
}

// Runs once at boot, before/independent of login — applies branding + SEO meta tags
// to whatever is on screen (the public homepage, or just the <head> if the user is
// already past it). Safe to call even if the table/row doesn't exist yet.
async function applyPublicSiteSettings() {
  const s = SITE_SETTINGS_CACHE || await fetchSiteSettings();
  if (!s) return;

  if (s.site_title) { document.title = s.site_title; const t = $("#meta-title"); if (t) t.textContent = s.site_title; }
  if (s.site_description) {
    $("#meta-description")?.setAttribute("content", s.site_description);
    $("#og-description")?.setAttribute("content", s.site_description);
    $("#twitter-description")?.setAttribute("content", s.site_description);
  }
  if (s.site_title) { $("#og-title")?.setAttribute("content", s.site_title); $("#twitter-title")?.setAttribute("content", s.site_title); }
  const previewImg = s.og_image_url || s.logo_url;
  if (previewImg) { $("#og-image")?.setAttribute("content", previewImg); $("#twitter-image")?.setAttribute("content", previewImg); $("#twitter-card")?.setAttribute("content", "summary_large_image"); }

  try {
    const ld = JSON.parse($("#jc-jsonld").textContent);
    if (s.site_title) ld.name = s.site_title;
    if (s.site_description) ld.description = s.site_description;
    if (s.logo_url) ld.logo = s.logo_url;
    $("#jc-jsonld").textContent = JSON.stringify(ld);
  } catch (_) {}

  // Brand name text — if the admin has set a custom site title, show that as the
  // wordmark (instead of hard-coded "JurisCraft AI"); the logo image sits next to it,
  // it does NOT replace it.
  if (s.site_title) {
    const wm1 = $("#site-wordmark-text"); if (wm1) wm1.textContent = s.site_title;
    const wm2 = $("#app-wordmark-text"); if (wm2) wm2.textContent = s.site_title;
  }
  // Logo image — two variants (Step 2: Header Consistency). The public nav/header
  // can be light or dark depending on theme, so it picks whichever variant has
  // the right contrast; the dashboard sidebar is ALWAYS dark, so it always uses
  // the light-text ("dark background") variant.
  const navLogo = isJcDark() ? (s.logo_dark_url || s.logo_url) : (s.logo_url || s.logo_dark_url);
  const sidebarLogo = s.logo_dark_url || s.logo_url;
  if (s.site_title) {
    document.querySelectorAll(".jc-dynamic-brand-title").forEach(el => { el.textContent = s.site_title; });
    const profileBrandName = $("#cp-brand-name");
    if (profileBrandName) profileBrandName.textContent = s.site_title;
  }
  if (navLogo) {
    document.querySelectorAll(".jc-dynamic-brand-logo").forEach(img => {
      img.src = navLogo;
      img.alt = "";
      img.hidden = false;
      const fallback = img.parentElement?.querySelector(".jc-brand-logo-fallback");
      if (fallback) fallback.hidden = true;
    });
    const profileLogo = $("#cp-brand-logo");
    if (profileLogo) {
      profileLogo.src = navLogo;
      profileLogo.alt = "";
      profileLogo.hidden = false;
      const profileFallback = $("#cp-brand-fallback");
      if (profileFallback) profileFallback.hidden = true;
    }
  }
  if (navLogo) { const img = $("#site-logo-img"); if (img) { img.src = navLogo; img.alt = s.site_title || "Logo"; img.style.display = ""; } }
  if (sidebarLogo) {
    const img = $("#app-logo-img"); if (img) { img.src = sidebarLogo; img.alt = s.site_title || "Logo"; img.style.display = ""; }
    const mark = $("#app-logo-mark"); if (mark) mark.style.display = "none";
  }
  // Favicon (the small picture at the top of the browser tab).
  if (s.favicon_url) {
    document.querySelectorAll("link[rel='icon'], link[rel='apple-touch-icon']").forEach(l => l.href = s.favicon_url);
  }

  if (s.hero_eyebrow) $("#site-hero-eyebrow").textContent = s.hero_eyebrow;
  if (s.hero_heading) $("#site-hero-heading").textContent = s.hero_heading;
  if (s.hero_subtext) $("#site-hero-subtext").textContent = s.hero_subtext;
  if (s.hero_cta_label) $("#site-hero-cta").textContent = s.hero_cta_label;
  if (s.hero_cta_href) $("#site-hero-cta")?.setAttribute("href", s.hero_cta_href);
  if (s.background_url) { const hero = $("#site-hero"); if (hero) { hero.style.backgroundImage = `url('${s.background_url}')`; hero?.classList?.add("has-bg-image"); } }

  // Admin WhatsApp — drives the "Message Admin" button on the Profile panel.
  const msgAdminBtn = $("#pe-message-admin");
  if (msgAdminBtn) {
    if (s.admin_whatsapp_number) {
      msgAdminBtn.style.display = "";
      msgAdminBtn.href = jcWaLink(s.admin_whatsapp_number, "Assalam o Alaikum, I have a question.");
    } else {
      msgAdminBtn.style.display = "none";
    }
  }

  if (Array.isArray(s.nav_links) && s.nav_links.length) {
    const nav = $("#site-navlinks");
    if (nav) nav.innerHTML = s.nav_links.map(l => `<a href="${esc(l.href || "#")}">${esc(l.label || "")}</a>`).join("");
  }

  // Footer social links — DB-backed (previously hardcoded href="#"). A link with
  // no URL set is hidden rather than left dead, so the footer stays clean.
  jcSetFooterSocial("linkedin", s.footer_linkedin_url || "https://www.linkedin.com/in/juriscraft-pakistan-81b035456/");
  jcSetFooterSocial("whatsapp", s.footer_whatsapp_url || "https://wa.me/923106603523");
  jcSetFooterSocial("facebook", s.footer_facebook_url || "https://www.facebook.com/share/1HFoED9qxm/");
  jcSetFooterSocial("youtube", s.footer_youtube_url);

  // Library & Tools Visibility — hide a tool's link in every "Library ▾" dropdown on the
  // page when the admin has turned it off (missing/undefined is treated as ON, so a site
  // that hasn't saved these flags yet keeps showing every link exactly as before).
  JC_TOOLS_LIST.forEach(t => {
    const on = s[t.field] !== false;
    document.querySelectorAll(`#site-navlinks a[href="${t.href}"], .dropdown-menu a[href="${t.href}"], [id^="library-nav-menu-"] a[href="${t.href}"]`)
      .forEach(a => { a.closest("li")?.style && (a.closest("li").style.display = on ? "" : "none"); a.style.display = on ? "" : "none"; });
  });

  // Maintenance mode — full-site gate for visitors. Logged-in admins pass through
  // (see jcIsCurrentUserAdmin, already used elsewhere for admin-only UI) so whoever
  // turned it on can keep working on the site.
  jcApplyMaintenanceGate(s);

  // Footer contact info — optional, hidden unless the admin has set at least one.
  const contactEl = $("#jc-foot-contact");
  if (contactEl) {
    const bits = [s.footer_contact_email || "info@juriscraftpakistan.com", s.footer_contact_phone || "+92 310 6603523", s.footer_contact_address || "www.juriscraftpakistan.com"].filter(Boolean).map(esc);
    if (bits.length) { contactEl.textContent = bits.join(" · "); contactEl.style.display = ""; }
    else { contactEl.style.display = "none"; }
  }

  // Contact page email — single source of truth. If the admin has set a Contact
  // Email in Site Settings, that one replaces the fallback address on the Contact
  // page too, so the footer and the Contact page never show two different emails.
  const emailLink = $("#jc-contact-email-link");
  if (emailLink) { const email = s.footer_contact_email || "info@juriscraftpakistan.com"; emailLink.href = "mailto:" + email; emailLink.textContent = email; }

  // Contact page WhatsApp row — same admin-set number used for "Message Admin" above.
  const waRow = $("#jc-contact-whatsapp-row"), waLink = $("#jc-contact-whatsapp-link");
  if (waRow && waLink) {
    const whatsapp = s.admin_whatsapp_number || "923106603523";
    waRow.style.display = ""; waLink.href = jcWaLink(whatsapp, "Assalam o Alaikum, I have a question.");
    waLink.textContent = "+" + whatsapp;
  }

  // Google Analytics — only loaded if the admin has set a Measurement ID. Injected
  // once; a changed ID on a later save just needs a page refresh to take effect.
  if (s.ga_measurement_id && !document.getElementById("jc-ga-script")) {
    const s1 = document.createElement("script");
    s1.id = "jc-ga-script"; s1.async = true;
    s1.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(s.ga_measurement_id)}`;
    document.head.appendChild(s1);
    const s2 = document.createElement("script");
    s2.id = "jc-ga-inline";
    s2.textContent = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${s.ga_measurement_id.replace(/[^A-Za-z0-9_-]/g,"")}');`;
    document.head.appendChild(s2);
  }

  // Privacy / Terms — CMS override. Admin pastes HTML in Site Settings; if left
  // blank, the page keeps its built-in default text (nothing happens here).
  if (s.privacy_policy_html) { const el = $("#jc-privacy-body"); if (el) el.innerHTML = s.privacy_policy_html; }
  if (s.terms_of_service_html) { const el = $("#jc-terms-body"); if (el) el.innerHTML = s.terms_of_service_html; }

  // Homepage & Visual Manager copy/SEO takes precedence over the legacy hero fields above.
  try { window.jcHomepageAfterSettings && window.jcHomepageAfterSettings(s); } catch (_) {}
}

function jcSetFooterSocial(key, url) {
  const li = $(`#jc-foot-social-${key}`); if (!li) return;
  const a = li.querySelector("a"); if (!a) return;
  if (url) { a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; li.style.display = ""; }
  else { li.style.display = "none"; }
}

async function jcApplyMaintenanceGate(s) {
  const overlay = $("#jc-maintenance-overlay");
  if (!overlay) return;
  if (!s.maintenance_mode) { overlay.style.display = "none"; return; }
  // Convenience bypass only (same caveat as jcApplyRoleSidebar above) — logged-in
  // admins keep working while visitors see the overlay; real write protection is RLS.
  let isAdmin = false;
  try {
    const user = session?.user;
    if (user) {
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
      isAdmin = profile?.role === "admin";
    }
  } catch (_) {}
  if (isAdmin) { overlay.style.display = "none"; return; }
  $("#jc-maintenance-message").textContent = s.maintenance_message || "This site is temporarily down for maintenance. Please check back shortly.";
  overlay.style.display = "flex";
}

// ---- Admin side: load current values into the Site Settings form ----
async function initSiteSettingsAdmin() {
  const msg = $("#ss-save-msg"); if (msg) msg.textContent = "";
  const s = (await fetchSiteSettings()) || {};
  SID_BRANDING = { ...(SID_BRANDING || {}), certificate_layout: s.certificate_layout || {} };
  $("#ss-title").value = s.site_title || "";
  $("#ss-description").value = s.site_description || "";
  $("#ss-hero-eyebrow").value = s.hero_eyebrow || "";
  $("#ss-hero-heading").value = s.hero_heading || "";
  $("#ss-hero-subtext").value = s.hero_subtext || "";
  $("#ss-hero-cta-label").value = s.hero_cta_label || "";
  $("#ss-hero-cta-href").value = s.hero_cta_href || "";
  if ($("#ss-admin-whatsapp")) $("#ss-admin-whatsapp").value = s.admin_whatsapp_number || "";
  if (s.logo_url) { $("#ss-logo-preview").src = s.logo_url; $("#ss-logo-preview").style.display = ""; }
  if (s.logo_dark_url) { $("#ss-logo-dark-preview").src = s.logo_dark_url; $("#ss-logo-dark-preview").style.display = ""; }
  if (s.background_url) { $("#ss-bg-preview").src = s.background_url; $("#ss-bg-preview").style.display = ""; }
  if (s.favicon_url) { $("#ss-favicon-preview").src = s.favicon_url; $("#ss-favicon-preview").style.display = ""; }
  if (s.ceo_signature_url) { $("#ss-sign-preview").src = s.ceo_signature_url; $("#ss-sign-preview").style.display = ""; }
  if (s.official_seal_url) { $("#ss-seal-preview").src = s.official_seal_url; $("#ss-seal-preview").style.display = ""; }
  if (s.og_image_url) { $("#ss-og-preview").src = s.og_image_url; $("#ss-og-preview").style.display = ""; }
  if ($("#ss-footer-linkedin")) $("#ss-footer-linkedin").value = s.footer_linkedin_url || "";
  if ($("#ss-footer-whatsapp")) $("#ss-footer-whatsapp").value = s.footer_whatsapp_url || "";
  if ($("#ss-footer-facebook")) $("#ss-footer-facebook").value = s.footer_facebook_url || "";
  if ($("#ss-footer-youtube")) $("#ss-footer-youtube").value = s.footer_youtube_url || "";
  if ($("#ss-maintenance-mode")) $("#ss-maintenance-mode").checked = !!s.maintenance_mode;
  if ($("#ss-maintenance-message")) $("#ss-maintenance-message").value = s.maintenance_message || "";
  // Library & Tools Visibility — default to ON (checked) for a site that hasn't saved
  // these flags yet, so existing deployments keep behaving exactly as before.
  JC_TOOLS_LIST.forEach(t => { const el = $("#ss-tools-" + t.key); if (el) el.checked = s[t.field] !== false; });
  if ($("#ss-ga-id")) $("#ss-ga-id").value = s.ga_measurement_id || "";
  if ($("#ss-contact-email")) $("#ss-contact-email").value = s.footer_contact_email || "";
  if ($("#ss-contact-phone")) $("#ss-contact-phone").value = s.footer_contact_phone || "";
  if ($("#ss-contact-address")) $("#ss-contact-address").value = s.footer_contact_address || "";
  if ($("#ss-privacy-html")) $("#ss-privacy-html").value = s.privacy_policy_html || "";
  if ($("#ss-terms-html")) $("#ss-terms-html").value = s.terms_of_service_html || "";
  SS_NAV_LINKS = Array.isArray(s.nav_links) ? JSON.parse(JSON.stringify(s.nav_links)) : [];
  renderSSNavLinks();

  const idl = jcIdCardLayout(s);
  if ($("#ss-idcard-navy")) $("#ss-idcard-navy").value = idl.navy;
  if ($("#ss-idcard-gold")) $("#ss-idcard-gold").value = idl.gold;
  if ($("#ss-idcard-logo-pos")) $("#ss-idcard-logo-pos").value = idl.logo_position;
  if ($("#ss-idcard-logo-height")) $("#ss-idcard-logo-height").value = idl.logo_height;
  if ($("#ss-idcard-logo-width")) $("#ss-idcard-logo-width").value = idl.logo_max_width;
  if ($("#ss-cert-logo-height")) $("#ss-cert-logo-height").value = jcLogoHeight(s.certificate_layout?.logo_height, 34);
  if ($("#ss-cert-logo-width")) $("#ss-cert-logo-width").value = jcLogoWidth(s.certificate_layout?.logo_max_width, 170);
  renderSSIdCardPreview(s);
  ["#ss-idcard-navy", "#ss-idcard-gold", "#ss-idcard-logo-pos", "#ss-idcard-logo-height", "#ss-idcard-logo-width"].forEach(sel => {
    $(sel)?.addEventListener("input", () => renderSSIdCardPreview());
  });

  SS_INITIAL_MAINTENANCE_MODE = !!s.maintenance_mode;
  ssSyncMaintenanceBadges();
  ssInitTabsOnce();
  ssResetDirtyState();
}
// Live preview in the Site Settings form — reuses the exact same cardHtml()/renderQrInto()
// that renders the real "My ID & Certificates" page, so what admin sees here is exactly
// what students will get.
function renderSSIdCardPreview(settingsOverride) {
  const box = $("#ss-idcard-preview"); if (!box) return;
  const s = settingsOverride || SID_BRANDING || {};
  const branding = {
    logo_url: s.logo_url,
    site_title: $("#ss-title")?.value || s.site_title,
    ceo_signature_url: s.ceo_signature_url,
    official_seal_url: s.official_seal_url,
    student_id_card_layout: {
      navy: $("#ss-idcard-navy")?.value || undefined,
      gold: $("#ss-idcard-gold")?.value || undefined,
      logo_position: $("#ss-idcard-logo-pos")?.value || undefined,
      logo_height: jcLogoHeight($("#ss-idcard-logo-height")?.value, 38),
      logo_max_width: jcLogoWidth($("#ss-idcard-logo-width")?.value, 150),
    },
  };
  const rec = { id: "preview", name: "Muhammad Junaid", card_type: "llb_student", id_number: "JC-LLB-2026-56244", valid_until: "2027-11-25" };
  box.innerHTML = cardHtml(rec, branding, "");
  renderQrInto($("#qr-preview"), verifyUrl("preview"));
}

let SS_NAV_LINKS = [];
function renderSSNavLinks() {
  const box = $("#ss-navlinks-list"); if (!box) return;
  if (!SS_NAV_LINKS.length) { box.innerHTML = `<div class="empty-box">No nav links yet — click "+ Add link" below.</div>`; return; }
  box.innerHTML = SS_NAV_LINKS.map((l, i) => `
    <div class="field-row" style="grid-template-columns:1fr 1fr auto;align-items:center;margin-bottom:8px">
      <input class="input" data-ss-nav-label="${i}" placeholder="Label, e.g. Capabilities" value="${esc(l.label || "")}">
      <input class="input" data-ss-nav-href="${i}" placeholder="Link, e.g. #capabilities" value="${esc(l.href || "")}">
      <button class="btn btn-ghost btn-sm" data-act="ss-nav-remove" data-idx="${i}" type="button">Remove</button>
    </div>`).join("");
}

// ---- Site Settings: section tabs (left nav) — kept separate from the generic
// .tab-btn/.detail-card handler (which this panel deliberately doesn't use) so the
// two systems never collide, the way #lib-tabs-wrap already does for the Library. ----
let SS_TABS_BOUND = false;
function ssShowTab(name) {
  document.querySelectorAll("#ss-sidenav .ss-tab-btn").forEach(b => b?.classList?.toggle("active", b.dataset.sstab === name));
  document.querySelectorAll("#ss-content .ss-section").forEach(s => s?.classList?.toggle("active", s.dataset.sspanel === name));
}
function ssInitTabsOnce() {
  if (SS_TABS_BOUND) return;
  SS_TABS_BOUND = true;
  document.addEventListener("click", (e) => {
    const tb = e.target.closest("#ss-sidenav .ss-tab-btn");
    if (tb) { ssShowTab(tb.dataset.sstab); return; }
    if (e.target.closest("[data-act='ss-goto-certmgr']")) { setPanel("certmgr"); return; }
    if (e.target.closest("[data-act='ss-preview-privacy']")) { ssToggleInlinePreview("#ss-privacy-preview-box", val("ss-privacy-html") || "(blank — the built-in default text will show on the public page.)"); return; }
    if (e.target.closest("[data-act='ss-preview-terms']")) { ssToggleInlinePreview("#ss-terms-preview-box", val("ss-terms-html") || "(blank — the built-in default text will show on the public page.)"); return; }
    if (e.target.closest("[data-act='ss-preview-maintenance']")) { ssPreviewMaintenance(); return; }
    if (e.target.closest("[data-act='ss-discard']")) { ssDiscardChanges(); return; }
  });
}

// Inline preview — toggles a box open right under the field being previewed. Kept
// off the confirm modal on purpose: #confirm-body is a <p> (can't hold block HTML)
// and its button is hardcoded "Delete", which is the wrong fit for a non-destructive preview.
function ssToggleInlinePreview(boxId, html) {
  const box = $(boxId); if (!box) return;
  const opening = box.style.display === "none" || !box.style.display;
  if (opening) { box.innerHTML = html; box.style.display = ""; }
  else { box.style.display = "none"; }
}
function ssPreviewMaintenance() {
  const msg = val("ss-maintenance-message") || "This site is temporarily down for maintenance. Please check back shortly.";
  ssToggleInlinePreview("#ss-maint-preview-box", `<div style="font-weight:700;margin-bottom:6px">We'll be back soon</div><div style="color:var(--muted);font-size:13.5px">${esc(msg)}</div>`);
}

// ---- Site Settings: maintenance badges (sidenav dot + section header pill) ----
let SS_INITIAL_MAINTENANCE_MODE = false;
function ssSyncMaintenanceBadges() {
  const on = !!$("#ss-maintenance-mode")?.checked;
  const liveBadge = $("#ss-maint-live-badge");
  if (liveBadge) liveBadge.style.display = on ? "" : "none";
}
document.addEventListener("change", (e) => {
  if (e.target.id === "ss-maintenance-mode") ssSyncMaintenanceBadges();
});

// ---- Site Settings: unsaved-changes tracking across the whole panel ----
let SS_BASELINE_STATE = "";
function ssSerializeFormState() {
  const parts = [];
  document.querySelectorAll("#ss-content input, #ss-content textarea, #ss-content select").forEach(el => {
    if (el.type === "file") return; // files are tracked separately via their change events below
    if (el.closest("[data-ss-ignore]")) return; // Homepage Manager has its own Save button
    parts.push(el.id + "=" + (el.type === "checkbox" ? el.checked : el.value));
  });
  parts.push("navlinks=" + JSON.stringify(SS_NAV_LINKS));
  return parts.join("|");
}
function ssResetDirtyState() {
  SS_BASELINE_STATE = ssSerializeFormState();
  SS_FILE_FIELDS_TOUCHED = {};
  ssUpdateDirtyUI();
}
let SS_FILE_FIELDS_TOUCHED = {};
function ssUpdateDirtyUI() {
  const anyFileTouched = Object.values(SS_FILE_FIELDS_TOUCHED).some(Boolean);
  const dirty = anyFileTouched || ssSerializeFormState() !== SS_BASELINE_STATE;
  const pill = $("#ss-status-pill"), text = $("#ss-status-text"), discardBtn = $("#ss-discard-btn");
  if (pill) pill?.classList?.toggle("dirty", dirty);
  if (pill) pill?.classList?.toggle("saved", !dirty && SS_BASELINE_STATE !== "");
  if (text) text.textContent = dirty ? "Unsaved changes" : "No unsaved changes";
  if (discardBtn) discardBtn.style.display = dirty ? "" : "none";
  // mark which section(s) hold the unsaved edits, so the admin doesn't have to hunt for them
  document.querySelectorAll("#ss-content .ss-section").forEach(sec => {
    const name = sec.dataset.sspanel;
    const tabBtn = document.querySelector(`#ss-sidenav .ss-tab-btn[data-sstab="${name}"]`);
    if (!tabBtn) return;
    let sectionDirty = false;
    sec.querySelectorAll("input,textarea,select").forEach(el => {
      if (el.type === "file") { if (SS_FILE_FIELDS_TOUCHED[el.id]) sectionDirty = true; return; }
    });
    if (!dirty) sectionDirty = false;
    else if (name === "homepage" && JSON.stringify(SS_NAV_LINKS) !== (SS_BASELINE_STATE.match(/navlinks=(.*)$/)?.[1])) sectionDirty = true;
    tabBtn?.classList?.toggle("is-dirty", sectionDirty);
  });
}
document.addEventListener("input", (e) => { if (e.target.closest("#ss-content")) ssUpdateDirtyUI(); });
document.addEventListener("change", (e) => {
  if (!e.target.closest("#ss-content")) return;
  if (e.target.type === "file" && e.target.files?.[0]) SS_FILE_FIELDS_TOUCHED[e.target.id] = true;
  ssUpdateDirtyUI();
});
function ssDiscardChanges() {
  confirmModal("Discard changes?", "This reloads the last saved values and clears anything you've typed or selected here.").then(ok => {
    if (ok) initSiteSettingsAdmin();
  });
}

async function uploadSiteAsset(file, field) {
  if (!file) return null;
  if (file.size > MAX_UPLOAD_BYTES) { toast(`File is too large (${fmtBytes(file.size)}). Max is ${fmtBytes(MAX_UPLOAD_BYTES)}.`, true); return null; }
  const path = `${field}/${Date.now()}-${safeStorageName(file.name)}`;
  const up = await supabase.storage.from("site-assets").upload(path, file, { upsert: true });
  if (up.error) { toast(jcErrMsg(up.error), true); return null; }
  const { data } = supabase.storage.from("site-assets").getPublicUrl(path);
  return data?.publicUrl || null;
}

async function saveSiteSettings() {
  const turningMaintenanceOn = !!$("#ss-maintenance-mode")?.checked && !SS_INITIAL_MAINTENANCE_MODE;
  if (turningMaintenanceOn) {
    const ok = await confirmModal("Enable maintenance mode?", "This immediately hides the public website from every visitor and shows your maintenance message instead. You and other Admins will keep working as normal.");
    if (!ok) return;
  }
  const btn = $("#ss-save-btn"), msg = $("#ss-save-msg");
  if (btn) btn.disabled = true;
  if (msg) msg.textContent = "Saving…";
  try {
    // Sync nav link text fields (in case the user typed but didn't blur) into SS_NAV_LINKS.
    document.querySelectorAll("[data-ss-nav-label]").forEach(inp => { const i = +inp.dataset.ssNavLabel; if (SS_NAV_LINKS[i]) SS_NAV_LINKS[i].label = inp.value.trim(); });
    document.querySelectorAll("[data-ss-nav-href]").forEach(inp => { const i = +inp.dataset.ssNavHref; if (SS_NAV_LINKS[i]) SS_NAV_LINKS[i].href = inp.value.trim(); });

    const payload = {
      site_title: val("ss-title").trim(),
      site_description: val("ss-description").trim(),
      hero_eyebrow: val("ss-hero-eyebrow").trim(),
      hero_heading: val("ss-hero-heading").trim(),
      hero_subtext: val("ss-hero-subtext").trim(),
      hero_cta_label: val("ss-hero-cta-label").trim(),
      hero_cta_href: val("ss-hero-cta-href").trim(),
      admin_whatsapp_number: val("ss-admin-whatsapp").trim() || null,
      nav_links: SS_NAV_LINKS.filter(l => l.label || l.href),
      footer_linkedin_url: (val("ss-footer-linkedin") || "").trim() || null,
      footer_whatsapp_url: (val("ss-footer-whatsapp") || "").trim() || null,
      footer_facebook_url: (val("ss-footer-facebook") || "").trim() || null,
      footer_youtube_url: (val("ss-footer-youtube") || "").trim() || null,
      maintenance_mode: !!$("#ss-maintenance-mode")?.checked,
      maintenance_message: (val("ss-maintenance-message") || "").trim() || null,
      ...Object.fromEntries(JC_TOOLS_LIST.map(t => [t.field, !!$("#ss-tools-" + t.key)?.checked])),
      ga_measurement_id: (val("ss-ga-id") || "").trim() || null,
      footer_contact_email: (val("ss-contact-email") || "").trim() || null,
      footer_contact_phone: (val("ss-contact-phone") || "").trim() || null,
      footer_contact_address: (val("ss-contact-address") || "").trim() || null,
      privacy_policy_html: (val("ss-privacy-html") || "").trim() || null,
      terms_of_service_html: (val("ss-terms-html") || "").trim() || null,
      student_id_card_layout: {
        navy: $("#ss-idcard-navy")?.value || JC_IDCARD_LAYOUT_DEFAULT.navy,
        gold: $("#ss-idcard-gold")?.value || JC_IDCARD_LAYOUT_DEFAULT.gold,
        logo_position: $("#ss-idcard-logo-pos")?.value === "left" ? "left" : "center",
        logo_height: jcLogoHeight($("#ss-idcard-logo-height")?.value, 38),
        logo_max_width: jcLogoWidth($("#ss-idcard-logo-width")?.value, 150),
      },
      certificate_layout: { ...(SID_BRANDING?.certificate_layout || {}), logo_height: jcLogoHeight($("#ss-cert-logo-height")?.value, 34), logo_max_width: jcLogoWidth($("#ss-cert-logo-width")?.value, 170) },
      updated_at: new Date().toISOString(),
    };

    const ogFile = $("#ss-og-file")?.files?.[0];
    if (ogFile) { const url = await uploadSiteAsset(ogFile, "og-image"); if (url) payload.og_image_url = url; }
    const logoFile = $("#ss-logo-file")?.files?.[0];
    if (logoFile) { const url = await uploadSiteAsset(logoFile, "logo"); if (url) payload.logo_url = url; }
    const logoDarkFile = $("#ss-logo-dark-file")?.files?.[0];
    if (logoDarkFile) { const url = await uploadSiteAsset(logoDarkFile, "logo-dark"); if (url) payload.logo_dark_url = url; }
    const bgFile = $("#ss-bg-file")?.files?.[0];
    if (bgFile) { const url = await uploadSiteAsset(bgFile, "background"); if (url) payload.background_url = url; }
    const faviconFile = $("#ss-favicon-file")?.files?.[0];
    if (faviconFile) { const url = await uploadSiteAsset(faviconFile, "favicon"); if (url) payload.favicon_url = url; }
    const signFile = $("#ss-sign-file")?.files?.[0];
    if (signFile) { const url = await uploadSiteAsset(signFile, "ceo-signature"); if (url) payload.ceo_signature_url = url; }
    const sealFile = $("#ss-seal-file")?.files?.[0];
    if (sealFile) { const url = await uploadSiteAsset(sealFile, "official-seal"); if (url) payload.official_seal_url = url; }

    const r = await supabase.from("site_settings").update(payload).eq("id", 1);
    if (r.error) throw r.error;

    if (msg) msg.textContent = "Saved and live.";
    toast("Site settings published.");
    await fetchSiteSettings();
    await applyPublicSiteSettings();
    await initSiteSettingsAdmin(); // also resets the unsaved-changes tracker and maintenance badges
  } catch (err) {
    if (msg) msg.textContent = jcErrMsg(err);
    toast(jcErrMsg(err), true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

document.addEventListener("change", (e) => {
  if (e.target.id === "ss-logo-file" && e.target.files[0]) { $("#ss-logo-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-logo-preview").style.display = ""; }
  if (e.target.id === "ss-logo-dark-file" && e.target.files[0]) { $("#ss-logo-dark-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-logo-dark-preview").style.display = ""; }
  if (e.target.id === "ss-bg-file" && e.target.files[0]) { $("#ss-bg-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-bg-preview").style.display = ""; }
  if (e.target.id === "ss-sign-file" && e.target.files[0]) { $("#ss-sign-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-sign-preview").style.display = ""; }
  if (e.target.id === "ss-seal-file" && e.target.files[0]) { $("#ss-seal-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-seal-preview").style.display = ""; }
  if (e.target.id === "ss-og-file" && e.target.files[0]) { $("#ss-og-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-og-preview").style.display = ""; }
  if (e.target.id === "ss-favicon-file" && e.target.files[0]) { $("#ss-favicon-preview").src = URL.createObjectURL(e.target.files[0]); $("#ss-favicon-preview").style.display = ""; }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const d = b.dataset;
  if (d.act === "ss-nav-add") { SS_NAV_LINKS.push({ label: "", href: "#" }); renderSSNavLinks(); }
  else if (d.act === "ss-nav-remove") { SS_NAV_LINKS.splice(+d.idx, 1); renderSSNavLinks(); }
  else if (d.act === "ss-save") await saveSiteSettings();
});

// ======== Phase 3: Drafting Studio (Sub-phase A — structure + search) ========
export const PARTY_ROLES = ["Petitioner","Applicant","Respondent","State","Defendant","Plaintiff","Witness","Intervenor","Guardian","Minor","Other"];
// Mirrors language_variant.is_legally_citable (design doc section 4.3 / resolveLegalText.js).
// Roman Urdu and Hindi are reference/comprehension only — never filing-grade — so the
// Drafting Studio UI flags them visibly instead of pretending they're equivalent to en/ur.
const DS_LANG_META = {
  "en":    { label: "English",          citable: true,  dir: "ltr", cls: "" },
  "ur":    { label: "اردو (Nastaliq)",   citable: true,  dir: "rtl", cls: "nastaliq" },
  "ur-rm": { label: "Roman Urdu",       citable: false, dir: "ltr", cls: "" },
  "hi":    { label: "हिन्दी",            citable: false, dir: "ltr", cls: "devanagari" },
};
// Full UI-string dictionary for the Drafting Studio preview + its export bar, so the
// WHOLE output — headings, section labels, empty-state placeholders, and the
// Export/Download/Print/Copy controls — switches language together with DS.lang.
// Nothing here is machine-translated at runtime; these are fixed, reviewed strings.
const DS_T = {
  en: {
    inThe: "IN THE", documentTypePh: "[DOCUMENT TYPE]", courtPh: "[Court to be selected]",
    partiesPh: "[Parties to be added]", jurisdictionPh: "[Jurisdiction to be specified]",
    parties: "Parties", jurisdiction: "Jurisdiction", bailCategory: "Bail category",
    proceduralStage: "Procedural stage", facts: "Facts of the case", notYetEntered: "Not yet entered.",
    provisions: "Applicable provisions", workflow: "Workflow", grounds: "Grounds",
    noGrounds: "No grounds entered yet.", caseLaw: "Case-law relied upon",
    checklist: "Court filing checklist", prayer: "Prayer", noPrayer: "No prayer clauses entered yet.",
    selectArea: "Select an area of practice to begin. The preview fills in as you go — nothing here is generated until you select real, sourced data.",
    export: "Export", downloadWord: "Download Word", downloaded: "Downloaded",
    printPdf: "Print / PDF", copyText: "Copy text", listSep: ", ", to: "To,", authorityPh: "[Select addressee]",
  },
  ur: {
    inThe: "عدالتِ ", documentTypePh: "[دستاویز کی قسم]", courtPh: "[عدالت کا انتخاب کریں]",
    partiesPh: "[فریقین کے نام شامل کریں]", jurisdictionPh: "[دائرہ اختیار درج کریں]",
    parties: "فریقین", jurisdiction: "دائرہ اختیار", bailCategory: "ضمانت کی قسم",
    proceduralStage: "مرحلہ", facts: "حقائق", notYetEntered: "ابھی درج نہیں کیا گیا۔",
    provisions: "متعلقہ قانونی دفعات", workflow: "ورک فلو", grounds: "بنیادیں",
    noGrounds: "ابھی کوئی بنیاد درج نہیں کی گئی۔", caseLaw: "زیرِ استناد نظائر",
    checklist: "عدالت میں جمع کرانے کی فہرست", prayer: "دعائے استدعا", noPrayer: "ابھی دعائے استدعا درج نہیں کی گئی۔",
    selectArea: "کام شروع کرنے کے لیے پریکٹس کا شعبہ منتخب کریں۔ یہ پیش منظر خود بخود بھرتا جائے گا — جب تک آپ خود مستند ڈیٹا منتخب نہ کریں کچھ بھی تیار نہیں ہوگا۔",
    export: "ایکسپورٹ", downloadWord: "ورڈ ڈاؤن لوڈ کریں", downloaded: "ڈاؤن لوڈ ہو گیا",
    printPdf: "پرنٹ / پی ڈی ایف", copyText: "متن کاپی کریں", listSep: "، ", to: "بخدمت،", authorityPh: "[پتہ منتخب کریں]",
  },
  "ur-rm": {
    inThe: "Adalat: ", documentTypePh: "[Dastawaiz ki Qisam]", courtPh: "[Adalat muntakhib karen]",
    partiesPh: "[Fareeqain ke naam shamil karen]", jurisdictionPh: "[Da'ira ikhtiyar darj karen]",
    parties: "Fareeqain", jurisdiction: "Da'ira Ikhtiyar", bailCategory: "Zamanat ki Qisam",
    proceduralStage: "Marhala", facts: "Haqaiq", notYetEntered: "Abhi darj nahi kiya gaya.",
    provisions: "Mutaliqa Qanooni Dafaat", workflow: "Workflow", grounds: "Bunyadein",
    noGrounds: "Abhi koi bunyad darj nahi ki gayi.", caseLaw: "Zair-e-Istinad Nazair",
    checklist: "Adalat Filing Checklist", prayer: "Dua-e-Istida", noPrayer: "Abhi dua-e-istida darj nahi ki gayi.",
    selectArea: "Kaam shuru karne ke liye practice ka shoba muntakhib karen. Preview khud bharta jayega — jab tak aap khud mustanad data muntakhib na karen kuch bhi tayyar nahi hoga.",
    export: "Export", downloadWord: "Word Download Karen", downloaded: "Download Ho Gaya",
    printPdf: "Print / PDF", copyText: "Text Copy Karen", listSep: ", ", to: "Bakhidmat,", authorityPh: "[Pata muntakhib karen]",
  },
  hi: {
    inThe: "न्यायालय: ", documentTypePh: "[दस्तावेज़ प्रकार]", courtPh: "[न्यायालय चुनें]",
    partiesPh: "[पक्षकारों के नाम जोड़ें]", jurisdictionPh: "[क्षेत्राधिकार दर्ज करें]",
    parties: "पक्षकार", jurisdiction: "क्षेत्राधिकार", bailCategory: "ज़मानत श्रेणी",
    proceduralStage: "प्रक्रियात्मक चरण", facts: "मामले के तथ्य", notYetEntered: "अभी दर्ज नहीं किया गया।",
    provisions: "लागू प्रावधान", workflow: "कार्यप्रवाह", grounds: "आधार",
    noGrounds: "अभी तक कोई आधार दर्ज नहीं किया गया।", caseLaw: "संदर्भित न्यायिक दृष्टांत",
    checklist: "न्यायालय फाइलिंग सूची", prayer: "प्रार्थना", noPrayer: "अभी तक प्रार्थना खंड दर्ज नहीं किया गया।",
    selectArea: "शुरू करने के लिए अभ्यास क्षेत्र चुनें। जैसे-जैसे आप जानकारी भरेंगे, पूर्वावलोकन अपने आप भरता जाएगा।",
    export: "निर्यात करें", downloadWord: "वर्ड डाउनलोड करें", downloaded: "डाउनलोड हो गया",
    printPdf: "प्रिंट / पीडीएफ", copyText: "टेक्स्ट कॉपी करें", listSep: ", ", to: "सेवा में,", authorityPh: "[पता चुनें]",
  },
};
function dsT(key) { return (DS_T[DS.lang] || DS_T.en)[key] ?? DS_T.en[key]; }
// Practice area / document type / procedural stage / court names come from the database in
// English only (no multilingual column on those tables). dsDisplayLabel shows the English
// text immediately and, if a non-English draft language is active, kicks off a background
// AI translation (batched + cached) and re-renders the preview once it lands — so the preview
// never sits waiting on a network call, it just upgrades in place a moment later.
const DS_LABEL_CACHE = {};
const DS_LABEL_PENDING = new Set();
let dsLabelQueue = new Set();
let dsLabelQueueTimer = null;
function dsDisplayLabel(text, dbTranslations) {
  if (!text || DS.lang === "en") return text;
  // If the row already carries a reviewed DB translation (practice_areas.name_ur etc. —
  // see migration "backfill_*_translations"), use it directly: no AI call, no flicker.
  if (dbTranslations && dbTranslations[DS.lang]) return dbTranslations[DS.lang];
  const key = DS.lang + "|" + text;
  if (key in DS_LABEL_CACHE) return DS_LABEL_CACHE[key];
  if (!DS_LABEL_PENDING.has(key)) {
    DS_LABEL_PENDING.add(key);
    dsLabelQueue.add(text);
    clearTimeout(dsLabelQueueTimer);
    dsLabelQueueTimer = setTimeout(dsFlushLabelQueue, 150);
  }
  return text;
}
async function dsFlushLabelQueue() {
  const lang = DS.lang;
  const items = [...dsLabelQueue]; dsLabelQueue.clear();
  if (!items.length) return;
  if (lang === "en") { items.forEach((t) => DS_LABEL_PENDING.delete(lang + "|" + t)); return; }
  try {
    const r = await fetch("/api/translate-labels", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ labels: items, language: lang }),
    });
    const data = await r.json().catch(() => ({}));
    const translations = data.translations || {};
    items.forEach((t) => { DS_LABEL_CACHE[lang + "|" + t] = translations[t] || t; DS_LABEL_PENDING.delete(lang + "|" + t); });
  } catch (_) {
    items.forEach((t) => DS_LABEL_PENDING.delete(lang + "|" + t));
  }
  if (DS.lang === lang) renderDsPreview(); // only re-render if the language wasn't changed meanwhile
}
// A ground is now a node, not a plain string: it can carry attached conditions
// ("subject to…") and exceptions ("unless…") — design doc section 5. One level deep,
// matching Drafting Studio's actual need (drafting_sessions.grounds stays a plain jsonb
// array; this is additive to the existing {text, order} shape, not a new table).
function dsNewGround() { return { text: "", conditions: [], exceptions: [] }; }
const DS = { sessionId: null, linkedFactRowId: null, area: null, docType: null, bail: null, stage: null, statute: null, sections: [], courtLevel: "", court: null, facts: {}, grounds: [dsNewGround()], prayer: [""], internalNote: "", checklist: [], parties: [{ role: "Petitioner", name: "" }, { role: "Respondent", name: "" }], jurisdiction: "", lang: "en", workflow: null, stagesAvailable: false, workflowOptions: [], previewManuallyEdited: false };
let dsSessionsListVisible = false;
// Verified existing workflow_type check-constraint values on family_case_facts / civil_case_facts.
// Hard-coded here only because Postgres CHECK constraint values aren't queryable as rows —
// every value below was read directly from the live schema, nothing invented.
const DS_WORKFLOWS = {
  "Family Law": [
    { id: "dissolution", label: "Dissolution of marriage" }, { id: "khula", label: "Khula" }, { id: "talaq", label: "Talaq-related proceedings" },
    { id: "dower_haq_mehr", label: "Dower / Haq Mehr" }, { id: "maintenance", label: "Maintenance" }, { id: "dowry_articles", label: "Dowry articles" },
    { id: "custody", label: "Child custody" }, { id: "visitation", label: "Visitation" }, { id: "guardianship", label: "Guardianship" },
    { id: "interim_relief", label: "Interim relief" }, { id: "execution", label: "Execution" }, { id: "appeal", label: "Appeal" }, { id: "revision", label: "Revision" }
  ],
  "Civil Law": [
    { id: "plaint", label: "Plaint" }, { id: "written_statement", label: "Written Statement" }, { id: "replication", label: "Replication" },
    { id: "declaration", label: "Declaration" }, { id: "permanent_injunction", label: "Permanent Injunction" }, { id: "temporary_injunction", label: "Temporary Injunction" },
    { id: "mandatory_injunction", label: "Mandatory Injunction" }, { id: "specific_performance", label: "Specific Performance" },
    { id: "recovery_of_money", label: "Recovery of Money" }, { id: "possession", label: "Possession" }, { id: "cancellation_of_documents", label: "Cancellation of Documents" },
    { id: "partition", label: "Partition" }, { id: "execution_petition", label: "Execution" }, { id: "appeal", label: "Appeal" }, { id: "revision", label: "Revision" },
    { id: "review", label: "Review" }, { id: "misc_application", label: "Misc. Application" }
  ]
};
function dsSetupWorkflowForArea() {
  DS.workflow = null; DS.workflowOptions = DS_WORKFLOWS[DS.area.name] || [];
  if (DS.workflowOptions.length) {
    $("#ds-workflow-input").value = "";
    makeCombo("ds-workflow-input", "combo-workflow-panel", {
      fetchItems: async () => DS.workflowOptions.map(w => ({ id: w.id, label: w.label })),
      onSelect: (item) => { DS.workflow = item; renderDsSteps(); renderDsPreview(); }
    });
  }
}
let dsReady = false;

function makeCombo(inputId, panelId, opts) {
  // opts: {fetchItems: async () => [{id,label,sub}], onSelect: (item)=>void, placeholder}
  const input = document.getElementById(inputId), panel = document.getElementById(panelId);
  let items = [], loaded = false;
  async function ensure() { if (!loaded) { items = await opts.fetchItems(); loaded = true; } }
  function render(filter) {
    const f = (filter || "").toLowerCase();
    const matches = items.filter(it => !f || it.label.toLowerCase().includes(f) || (it.sub || "").toLowerCase().includes(f));
    panel.innerHTML = matches.length ? matches.slice(0, 50).map(it => `<div class="combo-opt" data-id="${esc(it.id)}">${esc(it.label)}${it.sub ? `<div class="sub">${esc(it.sub)}</div>` : ""}</div>`).join("") : `<div class="combo-empty">No matches.</div>`;
  }
  input.addEventListener("focus", async () => { await ensure(); render(input.value); panel?.classList?.add("show"); });
  input.addEventListener("input", () => render(input.value));
  panel.addEventListener("mousedown", (e) => {
    const o = e.target.closest(".combo-opt"); if (!o) return;
    const item = items.find(it => it.id === o.dataset.id);
    if (item) { input.value = item.label; panel?.classList?.remove("show"); opts.onSelect(item); }
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#" + inputId) && !e.target.closest("#" + panelId)) panel?.classList?.remove("show"); });
  return { reload() { loaded = false; }, clear() { input.value = ""; } };
}

function makeSelect(selectId, opts) {
  // Native <select> replacement for a free-text combobox. Same call shape as makeCombo:
  // opts: {fetchItems: async () => [{id,label,sub}], onSelect: (item)=>void, placeholder}.
  // Options are populated immediately (not lazily on focus, since a <select> needs its
  // <option>s present to open at all). Returns { ready, reload, clear } — `ready` is the
  // population promise, so a caller that needs the options to exist before programmatically
  // setting .value (e.g. restoring a saved session) can `await handle.ready` first.
  const sel = document.getElementById(selectId);
  if (!sel) return { ready: Promise.resolve(), reload: async () => {}, clear() {} };
  let items = [];
  function paint() {
    const ph = esc(opts.placeholder || "Select…");
    sel.innerHTML = `<option value="" disabled selected>${ph}</option>` +
      items.map((it) => `<option value="${esc(String(it.id))}">${esc(it.label)}${it.sub ? " — " + esc(it.sub) : ""}</option>`).join("");
  }
  async function load() { items = (await opts.fetchItems()) || []; paint(); }
  const ready = load();
  sel.onchange = () => {
    const item = items.find((it) => String(it.id) === sel.value);
    if (item) opts.onSelect(item);
  };
  return {
    ready,
    reload: load,
    clear() { sel.value = ""; },
  };
}

let DS_WORD_TEMPLATES = [];
function dsTemplateMatches(t, filter) {
  const f = (filter || "").trim().toLowerCase();
  return !f || [t.title, t.category, t.description, t.file_name].some(v => String(v || "").toLowerCase().includes(f));
}
function dsRenderWordTemplates(filter = "") {
  const select = $("#ds-template-select"), cards = $("#ds-template-cards");
  if (!select || !cards) return;
  const rows = DS_WORD_TEMPLATES.filter(t => dsTemplateMatches(t, filter));
  const groups = rows.reduce((m, t) => ((m[t.category] ||= []).push(t), m), {});
  select.innerHTML = rows.length
    ? `<option value="">Select a Word template…</option>${Object.entries(groups).map(([category, items]) => `<optgroup label="${esc(category)}">${items.map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join("")}</optgroup>`).join("")}`
    : `<option value="">No templates match this search.</option>`;
  cards.innerHTML = rows.length ? rows.map(t => `<article class="ds-template-card">
    <div class="ds-template-card-head"><div><div class="ds-template-card-title">${esc(t.title)}</div><div class="ds-template-card-meta">${esc(t.category)} · ${esc(t.file_name)}</div></div><span class="vbadge verified">Word</span></div>
    ${t.description ? `<p class="ds-template-card-description">${esc(t.description)}</p>` : ""}
    <button class="btn btn-ghost btn-sm" type="button" data-ds-template-open="${esc(t.id)}">Open template</button>
  </article>`).join("") : `<div class="state-msg">No active Word templates are available.</div>`;
}
async function dsOpenWordTemplate(id) {
  const t = DS_WORD_TEMPLATES.find(x => x.id === id);
  const msg = $("#ds-template-msg");
  if (!t) { if (msg) msg.textContent = "Select a template first."; return; }
  if (msg) { msg.style.color = "var(--muted)"; msg.textContent = "Preparing secure download…"; }
  const { data, error } = await supabase.storage.from("drafting-templates").createSignedUrl(t.storage_path, 300);
  if (error || !data?.signedUrl) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Could not open this template."; } return; }
  if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Opening secure Word file…"; }
  window.open(data.signedUrl, "_blank", "noopener");
}
async function dsLoadWordTemplates() {
  const msg = $("#ds-template-msg");
  const { data, error } = await supabase.from("drafting_templates")
    .select("id,category,title,description,storage_path,file_name,sort_order")
    .eq("is_active", true).order("category").order("sort_order").order("title").limit(1000);
  if (error) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Template library unavailable."; } return; }
  DS_WORD_TEMPLATES = data || [];
  dsRenderWordTemplates();
}

async function initDrafting() {
  renderDsSteps(); renderDsPreview();
  if (dsReady) return; dsReady = true;

  dsLoadWordTemplates();
  $("#ds-template-search")?.addEventListener("input", (e) => dsRenderWordTemplates(e.target.value));
  $("#ds-template-select")?.addEventListener("change", (e) => { if (e.target.value) dsOpenWordTemplate(e.target.value); });
  document.addEventListener("click", (e) => {
    const cardButton = e.target.closest("[data-ds-template-open]");
    if (cardButton) dsOpenWordTemplate(cardButton.dataset.dsTemplateOpen);
    if (e.target.closest("[data-act='ds-template-open']")) dsOpenWordTemplate($("#ds-template-select")?.value);
  });

  makeCombo("ds-area-input", "combo-area-panel", {
    fetchItems: async () => { const { data } = await supabase.from("practice_areas").select("id,name,name_ur,name_ur_rm,name_hi").order("sort_order"); return (data || []).map(a => ({ id: a.id, label: a.name, name: a.name, _t: { ur: a.name_ur, "ur-rm": a.name_ur_rm, hi: a.name_hi } })); },
    onSelect: async (item) => {
      const hasData = !!(DS.docType || DS.workflow || (DS.facts["ds-f-facts"] || "").trim() || DS.grounds.some(g => g.text.trim()) || DS.prayer.some(g => g.trim()));
      if (hasData) {
        const ok = await confirmModal("Switch area of practice?", "You have entered document type, workflow, facts, grounds or prayer for the current area. Switching will clear these so the new area starts clean. Continue?");
        if (!ok) { $("#ds-area-input").value = DS.area ? DS.area.label : ""; return; }
      }
      DS.area = item; DS.docType = null; DS.bail = null; DS.stage = null; DS.workflow = null; DS.workflowOptions = [];
      DS.grounds = [dsNewGround()]; DS.prayer = [""]; DS.facts = {}; renderGrounds(); renderPrayer();
      dsAfterAreaChange();
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "ds-section-search") { clearTimeout(window.__dsSecT); const v = e.target.value; window.__dsSecT = setTimeout(() => dsSearchSections(v), 220); }
    if (e.target.closest(".ground-block .ground-item[data-i] textarea")) { const idx = +e.target.closest(".ground-block[data-gi]").dataset.gi; DS.grounds[idx].text = e.target.value; renderDsPreview(); }
    const condEl = e.target.closest("[data-ds-cond]");
    if (condEl) { const [gi, ci] = condEl.dataset.dsCond.split(":").map(Number); DS.grounds[gi].conditions[ci] = e.target.value; renderDsPreview(); }
    const excEl = e.target.closest("[data-ds-exc]");
    if (excEl) { const [gi, xi] = excEl.dataset.dsExc.split(":").map(Number); DS.grounds[gi].exceptions[xi] = e.target.value; renderDsPreview(); }
    if (e.target.closest(".ground-item[data-pi] textarea")) { const idx = +e.target.closest(".ground-item[data-pi]").dataset.pi; DS.prayer[idx] = e.target.value; renderDsPreview(); }
    if (e.target.id === "ds-internal-note") { DS.internalNote = e.target.value; /* intentionally NOT passed to renderDsPreview's document content */ }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "ds-court-level") dsOnCourtLevelChange(e.target.value);
    if (e.target.id === "ds-court-specific") dsOnCourtSpecific(e.target.value);
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "ds-subject-preset" && e.target.value) {
      const el = $("#ds-f-subject"); if (el) { el.value = e.target.value; DS.facts["ds-f-subject"] = e.target.value; renderDsPreview(); }
      e.target.value = "";
    }
  });
  ["ds-f-jurisdiction","ds-f-facts","ds-f-caselaw","ds-f-subject"].forEach(id => {
    document.addEventListener("input", (e) => { if (e.target.id === id) { DS.facts[id] = e.target.value; if (id === "ds-f-jurisdiction") DS.jurisdiction = e.target.value; renderDsPreview(); } });
  });
  document.addEventListener("input", (e) => {
    const row = e.target.closest("[data-party-i]"); if (!row) return;
    const i = +row.dataset.partyI;
    if (e.target?.classList?.contains("party-name")) DS.parties[i].name = e.target.value;
    renderDsPreview();
  });
  document.addEventListener("change", (e) => {
    const row = e.target.closest("[data-party-i]"); if (!row) return;
    const i = +row.dataset.partyI;
    if (e.target?.classList?.contains("party-role")) DS.parties[i].role = e.target.value;
    renderDsPreview();
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-act='ds-add-party']")) { DS.parties.push({ role: "Other", name: "" }); renderParties(); renderDsPreview(); }
    const rmp = e.target.closest("[data-ds-rm-party]");
    if (rmp) { DS.parties.splice(+rmp.dataset.dsRmParty, 1); if (!DS.parties.length) DS.parties.push({ role: "Petitioner", name: "" }); renderParties(); renderDsPreview(); }
    const langBtn = e.target.closest("#ds-lang-toggle [data-ds-lang]");
    if (langBtn) {
      DS.lang = langBtn.dataset.dsLang;
      document.querySelectorAll("#ds-lang-toggle button").forEach(b => b?.classList?.toggle("active", b.dataset.dsLang === DS.lang));
      dsApplyLangUI();
      renderDsPreview();
      dsSetupForumFields();
      const bar = document.getElementById("jc-bar-drafting");
      if (bar) bar.outerHTML = jcBarHTML("drafting");
    }
  });
  renderParties(); renderPrayer();
}
// Applies the selected DS.lang everywhere it needs to show up: the preview-pane label,
// the non-citable reference badge (Roman Urdu / Hindi only), script/direction classes on
// the live-editable fields, and re-renders grounds/prayer so their textareas pick up the
// right font. Call this any time DS.lang changes (toggle click, session reopen, reset).
function dsApplyLangUI() {
  const meta = DS_LANG_META[DS.lang] || DS_LANG_META.en;
  const lbl = $("#ds-lang-label"); if (lbl) lbl.textContent = meta.label;
  const note = $("#ds-lang-citability-note"); if (note) note.style.display = meta.citable ? "none" : "";
  ["#ds-f-facts", "#ds-f-caselaw"].forEach(sel => {
    const el = $(sel); if (!el) return;
    el?.classList?.remove("nastaliq", "devanagari"); if (meta.cls) el?.classList?.add(meta.cls);
    el.setAttribute("dir", meta.dir);
  });
  renderGrounds(); renderPrayer();
}
function renderParties() {
  const box = $("#ds-parties-list"); if (!box) return;
  box.innerHTML = DS.parties.map((p, i) => `<div class="party-row" data-party-i="${i}">
    <input class="input party-name" placeholder="Party name" value="${esc(p.name)}">
    <select class="input party-role">${PARTY_ROLES.map(r => `<option ${r === p.role ? "selected" : ""}>${r}</option>`).join("")}</select>
    <button class="btn-icon" data-ds-rm-party="${i}" title="Remove party"><span class="ic ic-sm ic-x" style="color:var(--danger)"></span></button>
  </div>`).join("");
}

function dsAfterAreaChange() {
  $("#block-doctype").style.display = "";
  $("#block-bail").style.display = "none"; $("#block-stage").style.display = "none"; $("#block-statute").style.display = "none";
  $("#block-court").style.display = "none"; $("#block-facts").style.display = "none"; $("#block-grounds").style.display = "none"; $("#block-generate").style.display = "none";
  $("#ds-doctype-input").value = "";
  makeCombo("ds-doctype-input", "combo-doctype-panel", {
    fetchItems: async () => { const { data } = await supabase.from("document_types").select("id,name,name_ur,name_ur_rm,name_hi,forum_type").eq("practice_area_id", DS.area.id).order("sort_order"); return (data || []).map(d => ({ id: d.id, label: d.name, forum_type: d.forum_type, _t: { ur: d.name_ur, "ur-rm": d.name_ur_rm, hi: d.name_hi } })); },
    onSelect: (item) => { DS.docType = item; dsAfterDocTypeChange(); }
  });
  dsSetupStageForArea();
  dsSetupWorkflowForArea();
  renderDsSteps(); renderDsPreview();
}
// Generalized: procedural stages now load for ANY practice area that has rows in
// procedural_stages, not only Criminal Law. Visibility is decided by actual data,
// not by the area's name.
async function dsSetupStageForArea() {
  const { data, error } = await supabase.from("procedural_stages").select("id,name,name_ur,name_ur_rm,name_hi").eq("practice_area_id", DS.area.id).order("sort_order");
  DS.stagesAvailable = !error && !!(data && data.length);
  if (DS.stagesAvailable) {
    $("#ds-stage-input").value = "";
    makeCombo("ds-stage-input", "combo-stage-panel", {
      fetchItems: async () => (data || []).map(s => ({ id: s.id, label: s.name, _t: { ur: s.name_ur, "ur-rm": s.name_ur_rm, hi: s.name_hi } })),
      onSelect: (item) => { DS.stage = item; renderDsSteps(); renderDsPreview(); }
    });
  }
  if ($("#block-stage")) $("#block-stage").style.display = (DS.stagesAvailable && DS.docType) ? "" : "none";
}
function dsAfterDocTypeChange() {
  const isBail = /bail/i.test(DS.docType.label);
  $("#block-bail").style.display = isBail ? "" : "none";
  $("#block-stage").style.display = DS.stagesAvailable ? "" : "none";
  $("#block-workflow").style.display = DS.workflowOptions && DS.workflowOptions.length ? "" : "none";
  $("#block-statute").style.display = ""; $("#block-court").style.display = "";
  $("#block-facts").style.display = ""; $("#block-grounds").style.display = ""; $("#block-prayer").style.display = ""; $("#block-note").style.display = ""; $("#block-generate").style.display = "";
  $("#bail-detail").innerHTML = "";
  if (isBail) {
    $("#ds-bail-input").value = "";
    makeCombo("ds-bail-input", "combo-bail-panel", {
      fetchItems: async () => { const { data } = await supabase.from("bail_categories").select("id,name,statutory_basis,grounds_template,verification_status").order("sort_order"); return (data || []).map(b => ({ id: b.id, label: b.name, sub: b.statutory_basis, _raw: b })); },
      onSelect: (item) => { DS.bail = item; dsRenderBailDetail(item._raw); renderGrounds(); renderDsSteps(); renderDsPreview(); }
    });
  }
  makeCombo("ds-statute-input", "combo-statute-panel", {
    fetchItems: async () => { const { data } = await supabase.from("statutes").select("id,name,short_name,verification_status").order("short_name"); return (data || []).map(s => ({ id: s.id, label: s.short_name, sub: s.name + (s.verification_status !== "verified" ? " — not yet verified" : ""), _raw: s })); },
    onSelect: (item) => { DS.statute = item; const ss = $("#ds-section-search"); ss.disabled = false; ss.value = ""; ss.title = ""; ss.focus(); $("#section-results").innerHTML = ""; renderDsSteps(); }
  });
  initCourtSelect();
  dsSetupForumFields();
  renderDsSteps(); renderDsPreview();
}
// Not every document type is filed "in a court" — an FIR application/complaint goes to the
// police (SHO), a mutation correction to the Revenue Officer/Tehsildar, a utility complaint
// to WAPDA. Toggle between the court selects and a plain authority/addressee select based on
// the chosen document type's forum_type (see migration "add_forum_type_and_authorities").
const DS_AUTHORITY_HINTS = {
  police: { en: "This application is addressed to the police, not filed in a court.", ur: "یہ درخواست عدالت میں نہیں بلکہ پولیس کو دی جاتی ہے۔", "ur-rm": "Yeh darkhwast adalat mein nahi balke police ko di jati hai.", hi: "यह आवेदन न्यायालय में नहीं बल्कि पुलिस को प्रस्तुत किया जाता है।" },
  revenue: { en: "This application is addressed to the Revenue authority, not filed in a court.", ur: "یہ درخواست عدالت میں نہیں بلکہ ریونیو حکام کو دی جاتی ہے۔", "ur-rm": "Yeh darkhwast adalat mein nahi balke revenue hukkam ko di jati hai.", hi: "यह आवेदन न्यायालय में नहीं बल्कि राजस्व प्राधिकरण को प्रस्तुत किया जाता है।" },
  wapda: { en: "This application is addressed to WAPDA, not filed in a court.", ur: "یہ درخواست عدالت میں نہیں بلکہ واپڈا کو دی جاتی ہے۔", "ur-rm": "Yeh darkhwast adalat mein nahi balke WAPDA ko di jati hai.", hi: "यह आवेदन न्यायालय में नहीं बल्कि वाप्डा को प्रस्तुत किया जाता है।" },
  other_authority: { en: "This application is addressed to the relevant authority, not filed in a court.", ur: "یہ درخواست عدالت میں نہیں بلکہ متعلقہ حکام کو دی جاتی ہے۔", "ur-rm": "Yeh darkhwast adalat mein nahi balke mutaliqa hukkam ko di jati hai.", hi: "यह आवेदन न्यायालय में नहीं बल्कि संबंधित प्राधिकरण को प्रस्तुत किया जाता है।" },
};
async function dsSetupForumFields() {
  const ft = DS.docType?.forum_type || "court";
  const courtWrap = $("#ds-court-fields"), authWrap = $("#ds-authority-fields");
  if (ft === "court") {
    if (courtWrap) courtWrap.style.display = "";
    if (authWrap) authWrap.style.display = "none";
    DS.authority = null;
    return;
  }
  if (ft === "internal") {
    // Not filed anywhere (e.g. an internal legal opinion / research memo) — no court, no
    // addressee to pick at all.
    if (courtWrap) courtWrap.style.display = "none";
    if (authWrap) authWrap.style.display = "none";
    DS.authority = null; DS.court = null; DS.courtLevel = null;
    return;
  }
  if (courtWrap) courtWrap.style.display = "none";
  if (authWrap) authWrap.style.display = "";
  DS.court = null; DS.courtLevel = null;
  const hintEl = $("#ds-authority-hint");
  if (hintEl) { const h = DS_AUTHORITY_HINTS[ft]; hintEl.textContent = (h && (h[DS.lang] || h.en)) || ""; }
  const sel = $("#ds-authority-select");
  if (!sel) return;
  const { data } = await supabase.from("authorities").select("*").eq("type", ft).order("sort_order");
  const authName = (a) => (DS.lang === "ur" ? a.name_ur : DS.lang === "ur-rm" ? a.name_ur_rm : DS.lang === "hi" ? a.name_hi : a.name) || a.name;
  sel.innerHTML = `<option value="">Select addressee…</option>` + (data || []).map(a => `<option value="${a.id}">${esc(authName(a))}</option>`).join("");
  sel.onchange = () => {
    const row = (data || []).find((a) => a.id === sel.value);
    DS.authority = row || null;
    renderDsPreview();
  };
}
function dsRenderBailDetail(b) {
  const box = $("#bail-detail"); if (!box) return;
  const badge = b.verification_status === "verified" ? `<span class="vbadge verified">Verified</span>` : `<span class="vbadge unverified">Unverified — manual verification required</span>`;
  box.innerHTML = `<div class="ds-section-block" style="margin-bottom:0;background:var(--surface-2)">
    <div style="display:flex;justify-content:space-between;gap:8px"><strong style="font-size:13px">${esc(b.name)}</strong>${badge}</div>
    <div style="font-size:12.5px;color:var(--muted);margin-top:4px">Statutory basis: ${esc(b.statutory_basis || "Not recorded")}</div>
  </div>`;
}
async function dsSearchSections(q) {
  const box = $("#section-results");
  if (!q || q.trim().length < 2) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="state-msg" style="padding:8px 0">Searching…</div>`;
  let query = supabase.from("statute_sections").select("id,section_number,heading,offence_description,punishment,bailable,cognizable,compoundable,verification_status,source_citation");
  if (DS.statute) query = query.eq("statute_id", DS.statute.id);
  query = query.or(`section_number.ilike.%${q}%,heading.ilike.%${q}%,offence_description.ilike.%${q}%`).limit(15);
  const { data, error } = await query;
  if (error) { box.innerHTML = dim(jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No matching sections${DS.statute ? " in " + esc(DS.statute.label) : ""}. ${DS.statute && DS.statute._raw.verification_status !== "verified" ? "This Act's section database has not yet been verified/imported." : ""}</div>`; return; }
  box.innerHTML = data.map(s => {
    const badge = s.verification_status === "verified" ? `<span class="vbadge verified">Verified</span>` : `<span class="vbadge unverified">Unverified</span>`;
    const already = DS.sections.some(x => x.id === s.id);
    return `<div class="sec-result">
      <div>
        <div class="num">${esc(DS.statute ? DS.statute.label : "")} s.${esc(s.section_number)} <span style="font-weight:400;color:var(--muted);font-size:12.5px">${esc(s.heading || "")}</span></div>
        <div class="head">${esc((s.offence_description || "").slice(0, 140))}${(s.offence_description || "").length > 140 ? "…" : ""}</div>
        <div class="sec-badges">${badge}${s.bailable ? `<span class="tag">${esc(s.bailable)}</span>` : ""}${s.cognizable ? `<span class="tag">${esc(s.cognizable)}</span>` : ""}</div>
      </div>
      <button class="btn btn-ghost btn-sm" data-ds-add-section="${s.id}" ${already ? "disabled" : ""}>${already ? "Added" : "Add"}</button>
    </div>`;
  }).join("");
}
document.addEventListener("click", async (e) => {
  const addBtn = e.target.closest("[data-ds-add-section]");
  if (addBtn) {
    const id = addBtn.dataset.dsAddSection;
    const { data } = await supabase.from("statute_sections").select("*").eq("id", id).single();
    if (data && !DS.sections.some(x => x.id === id)) { DS.sections.push({ id, ...data, statute_label: DS.statute?.label }); renderSectionChips(); renderDsPreview(); addBtn.textContent = "Added"; addBtn.disabled = true; }
  }
  const rm = e.target.closest("[data-ds-rm-section]");
  if (rm) { DS.sections = DS.sections.filter(x => x.id !== rm.dataset.dsRmSection); renderSectionChips(); renderDsPreview(); }
  if (e.target.closest("[data-act='ds-add-ground']")) { DS.grounds.push(dsNewGround()); renderGrounds(); }
  const rmg = e.target.closest("[data-ds-rm-ground]");
  if (rmg) { DS.grounds.splice(+rmg.dataset.dsRmGround, 1); if (!DS.grounds.length) DS.grounds = [dsNewGround()]; renderGrounds(); renderDsPreview(); }
  const addCond = e.target.closest("[data-ds-add-cond]");
  if (addCond) { DS.grounds[+addCond.dataset.dsAddCond].conditions.push(""); renderGrounds(); }
  const rmCond = e.target.closest("[data-ds-rm-cond]");
  if (rmCond) { const [gi, ci] = rmCond.dataset.dsRmCond.split(":").map(Number); DS.grounds[gi].conditions.splice(ci, 1); renderGrounds(); renderDsPreview(); }
  const addExc = e.target.closest("[data-ds-add-exc]");
  if (addExc) { DS.grounds[+addExc.dataset.dsAddExc].exceptions.push(""); renderGrounds(); }
  const rmExc = e.target.closest("[data-ds-rm-exc]");
  if (rmExc) { const [gi, xi] = rmExc.dataset.dsRmExc.split(":").map(Number); DS.grounds[gi].exceptions.splice(xi, 1); renderGrounds(); renderDsPreview(); }
  if (e.target.closest("[data-act='ds-add-prayer']")) { DS.prayer.push(""); renderPrayer(); }
  const rmp2 = e.target.closest("[data-ds-rm-prayer]");
  if (rmp2) { DS.prayer.splice(+rmp2.dataset.dsRmPrayer, 1); if (!DS.prayer.length) DS.prayer = [""]; renderPrayer(); renderDsPreview(); }
  if (e.target.closest("[data-act='ds-toggle-preview']")) { $("#ds-preview")?.classList?.toggle("show-mobile"); }
  if (e.target.closest("[data-act='ds-preview-upload']")) { dsPreviewUploadFile(); }
  if (e.target.closest("[data-act='ds-preview-regenerate']")) { dsPreviewRegenerate(); }
  if (e.target.closest("[data-act='app-preview-upload']")) { appPreviewUploadFile(); }
  if (e.target.closest("[data-act='app-preview-regenerate']")) { appPreviewRegenerate(); }
  if (e.target.closest("[data-act='ds-save-session']")) await dsSaveSession();
  if (e.target.closest("[data-act='ds-toggle-sessions']")) await dsToggleSessionsList();
  if (e.target.closest("[data-act='ds-new-draft']")) dsNewDraft();
  const dsOpenBtn = e.target.closest("[data-ds-open-session]");
  if (dsOpenBtn) await dsOpenSession(dsOpenBtn.dataset.dsOpenSession);
  const dsDelBtn = e.target.closest("[data-ds-del-session]");
  if (dsDelBtn) await dsDeleteSession(dsDelBtn.dataset.dsDelSession);
});
function renderSectionChips() {
  $("#section-selected").innerHTML = DS.sections.map(s => `<span class="sel-chip">${esc(s.statute_label || "")} s.${esc(s.section_number)}<button data-ds-rm-section="${s.id}"><span class="ic ic-sm ic-x"></span></button></span>`).join("");
  renderDsSteps();
}
function renderGrounds() {
  const fontCls = (DS_LANG_META[DS.lang] || DS_LANG_META.en).cls;
  $("#grounds-list").innerHTML = DS.grounds.map((g, i) => {
    const subRow = (kind, tag, list, dataAttr, addAttr) => `
      <div class="ground-sub-list">
        ${list.map((v, j) => `<div class="ground-sub-item"><span class="ground-sub-tag">${tag}</span><textarea rows="1" data-mic="1" class="${fontCls}" placeholder="${tag}…" ${dataAttr}="${i}:${j}">${esc(v)}</textarea><button class="btn-icon" data-ds-rm-${kind}="${i}:${j}"><span class="ic ic-sm ic-x" style="color:var(--danger)"></span></button></div>`).join("")}
      </div>
      <div class="ground-sub-actions"><button class="btn btn-ghost btn-sm" data-ds-add-${kind}="${i}">+ ${tag}</button></div>`;
    return `<div class="ground-block" data-gi="${i}">
      <div class="ground-item" data-i="${i}"><span class="ground-handle">⠿</span><textarea rows="2" data-mic="1" class="${fontCls}" placeholder="Ground ${i + 1}…">${esc(g.text)}</textarea><button class="btn-icon" data-ds-rm-ground="${i}"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div>
      ${subRow("cond", "Subject to", g.conditions, "data-ds-cond", "data-ds-add-cond")}
      ${subRow("exc", "Unless", g.exceptions, "data-ds-exc", "data-ds-add-exc")}
    </div>`;
  }).join("");
  attachMicButtons($("#grounds-list"));
}
function renderPrayer() {
  const fontCls = (DS_LANG_META[DS.lang] || DS_LANG_META.en).cls;
  $("#prayer-list").innerHTML = DS.prayer.map((g, i) => `<div class="ground-item" data-pi="${i}"><span class="ground-handle">⠿</span><textarea rows="2" data-mic="1" class="${fontCls}" placeholder="Prayer clause ${i + 1}…">${esc(g)}</textarea><button class="btn-icon" data-ds-rm-prayer="${i}"><span class="ic ic-sm ic-trash" style="color:var(--danger)"></span></button></div>`).join("");
  attachMicButtons($("#prayer-list"));
}
async function initCourtSelect() {
  const sel = $("#ds-court-specific"); if (sel) sel.innerHTML = `<option value="">Specific court…</option>`;
}
async function dsOnCourtLevelChange(level) {
  DS.courtLevel = level; DS.court = null;
  const sel = $("#ds-court-specific");
  if (!level) { sel.innerHTML = `<option value="">Specific court…</option>`; return; }
  const { data, error } = await supabase.from("courts").select("id,name,province").eq("level", level).order("name");
  sel.innerHTML = `<option value="">Specific court…</option>` + (data || []).map(c => `<option value="${c.id}">${esc(c.name)}${c.province ? " — " + esc(c.province) : ""}</option>`).join("");
  if (error) toast(jcErrMsg(error), true);
}
async function dsOnCourtSpecific(courtId) {
  if (!courtId || !DS.docType) { DS.court = null; $("#ds-checklist-wrap").innerHTML = ""; renderDsSteps(); renderDsPreview(); return; }
  const { data: cdata } = await supabase.from("courts").select("*").eq("id", courtId).single();
  DS.court = cdata;
  const { data, error } = await supabase.from("court_checklists").select("*").eq("document_type_id", DS.docType.id).eq("court_id", courtId).order("sort_order");
  const wrap = $("#ds-checklist-wrap");
  if (error) { wrap.innerHTML = dim(jcErrMsg(error)); }
  else if (!data.length) { wrap.innerHTML = `<div class="empty-box" style="margin-top:10px">No filing checklist recorded yet for this document type at this court. Nothing is assumed — verify requirements independently.</div>`; DS.checklist = []; }
  else {
    DS.checklist = data;
    wrap.innerHTML = `<div class="checklist-box" style="margin-top:10px">` + data.map(c => {
      const badge = c.verification_status === "verified" ? `<span class="vbadge verified">Verified</span>` : `<span class="vbadge unverified">Unverified</span>`;
      return `<div class="chk-row"><input type="checkbox"><div><div>${esc(c.item_text)} ${badge}</div>${c.rule_reference ? `<div class="r">${esc(c.rule_reference)}</div>` : ""}</div></div>`;
    }).join("") + `</div>`;
  }
  renderDsSteps(); renderDsPreview();
}
function renderDsSteps() {
  const steps = [
    { label: "Area", done: !!DS.area },
    { label: "Document type", done: !!DS.docType },
    { label: "Workflow type", done: !!DS.workflow, hide: !DS.workflowOptions || !DS.workflowOptions.length },
    { label: "Bail category", done: !DS.docType || !/bail/i.test(DS.docType.label) || !!DS.bail, hide: !DS.docType || !/bail/i.test(DS.docType.label) },
    { label: "Sections", done: DS.sections.length > 0 },
    { label: "Court", done: !!DS.court },
    { label: "Grounds", done: DS.grounds.some(g => g.text.trim()) },
    { label: "Prayer", done: DS.prayer.some(g => g.trim()) },
  ].filter(s => !s.hide);
  $("#ds-steps").innerHTML = steps.map((s, i) => `<div class="ds-step-pill ${s.done ? "done" : ""}"><span class="n">${i + 1}</span>${esc(s.label)}</div>`).join("");
}
// ======== Shared court-draft layout builder ========
// Used by both Drafting Studio's Live Preview and the Applications draft preview, so a
// petition built either way follows the same sequence the lawyer asked for:
//   1. Heading — centered, at the top (court / addressee)
//   2. Parties — two-column table: in English the first-side party (Petitioner/Applicant)
//      sits on the LEFT with "VERSUS"/"versus" between the blocks and the role label on the
//      RIGHT; in Urdu the layout mirrors (the respondent/opposing side's label moves to the
//      side that reads naturally right-to-left). Each party is numbered 1, 2, 3… only when
//      there is more than one on that side — a lone party gets no "1." prefix.
//   3. Subject line — "filed under" the chosen section(s) of law, editable or dropdown-set.
//   4. "Respectfully Sheweth:" (English) / "سائل عرض گزار ہے:" (Urdu) — placed on the side
//      that matches the draft language's own reading direction.
//   5. Facts, 6. Grounds (optional), 7. Jurisdiction, 8. Prayer — headings sit on the side
//      that matches the draft language (left for English, right for Urdu).
//   9. A closing rule, then a signature block (party name + sign line), alignable.
// None of this invents content: every placeholder names what's missing exactly like the
// old renderer did, and nothing here is machine-translated — it only lays out what the
// lawyer already entered through the existing (unchanged) fields/dropdowns.
function ctPartyRoleLabel(role, lang) {
  const map = {
    en: { Petitioner: "Petitioner", Applicant: "Applicant", Respondent: "Respondent", State: "State", Defendant: "Defendant", Plaintiff: "Plaintiff", Witness: "Witness", Intervenor: "Intervenor", Guardian: "Guardian", Minor: "Minor", Other: "Party" },
    ur: { Petitioner: "درخواست گزار", Applicant: "درخواست گزار", Respondent: "جواب دہندہ", State: "ریاست", Defendant: "مدعا علیہ", Plaintiff: "مدعی", Witness: "گواہ", Intervenor: "فریق ثالث", Guardian: "سرپرست", Minor: "نابالغ", Other: "فریق" },
  };
  const m = map[lang] || map.en;
  return m[role] || role;
}
// Which side a role sits on: "first" = Petitioner/Applicant/Plaintiff/Minor/Guardian side,
// "second" = Respondent/State/Defendant/Other side; Witness/Intervenor join the second block
// (they're not the moving party) unless explicitly re-ordered by the lawyer later.
const CT_FIRST_SIDE_ROLES = ["Petitioner", "Applicant", "Plaintiff", "Guardian", "Minor"];
function ctPartyTable(parties, lang) {
  const withNames = parties.filter(p => p.name && p.name.trim());
  if (!withNames.length) return null;
  const firstSide = withNames.filter(p => CT_FIRST_SIDE_ROLES.includes(p.role));
  const secondSide = withNames.filter(p => !CT_FIRST_SIDE_ROLES.includes(p.role));
  // If every party landed on one side (e.g. only "Petitioner" rows added so far), still
  // show that one block rather than forcing an empty "VERSUS" — nothing invented.
  const numbered = (list) => list.map((p, i) => (list.length > 1 ? (i + 1) + ". " : "") + esc(p.name)).join("<br>");
  const roleLabelFor = (list) => {
    if (!list.length) return "";
    const roles = [...new Set(list.map(p => p.role))];
    return esc(roles.length === 1 ? ctPartyRoleLabel(roles[0], lang) : ctPartyRoleLabel(list[0].role, lang));
  };
  const isUrdu = lang === "ur";
  // English: first side left, role label right. Urdu: mirrored so the block that reads
  // first in RTL (visually on the right) is still the moving party, and the opposing side's
  // label sits on the LEFT, matching how the lawyer described it.
  const row = (list) => list.length ? `<tr><td class="ct-party-names">${numbered(list)}</td><td class="ct-party-role">${roleLabelFor(list)}</td></tr>` : "";
  let out = `<table class="ct-party-table">`;
  out += row(firstSide);
  if (firstSide.length && secondSide.length) out += `<tr><td colspan="2" class="ct-party-versus">${isUrdu ? "بنام" : "VERSUS"}</td></tr>`;
  out += row(secondSide);
  out += `</table>`;
  return out;
}
function renderDsPreview(force) {
  const body = $("#ds-preview-body");
  // Once the lawyer has typed/pasted/formatted directly in this box, stop silently
  // overwriting it every time a field changes — that would wipe manual edits and
  // formatting (highlights, bold, alignment, lists) without warning. They can always
  // rebuild it from the fields with the explicit "Regenerate from fields" button.
  if (DS.previewManuallyEdited && !force) return;
  body?.classList?.remove("nastaliq", "devanagari");
  const previewCls = (DS_LANG_META[DS.lang] || DS_LANG_META.en).cls; if (previewCls) body?.classList?.add(previewCls);
  if (!DS.area) { body.innerHTML = `<div class="ds-preview-empty">${dsT("selectArea")}</div>`; return; }
  const isUrdu = DS.lang === "ur";
  const sideHead = isUrdu ? "text-align:right" : "text-align:left"; // headings sit on the language's own reading side
  const facts = DS.facts["ds-f-facts"] || "";
  const caselaw = DS.facts["ds-f-caselaw"] || "";
  const subject = DS.facts["ds-f-subject"] || "";
  const forumType = DS.docType?.forum_type || "court";
  const courtName = DS.court ? dsDisplayLabel(DS.court.name, { ur: DS.court.name_ur, "ur-rm": DS.court.name_ur_rm, hi: DS.court.name_hi }) : dsT("courtPh");
  const authorityName = DS.authority ? dsDisplayLabel(DS.authority.salutation, { ur: DS.authority.salutation_ur, "ur-rm": DS.authority.salutation_ur_rm, hi: DS.authority.salutation_hi }) : dsT("authorityPh");
  const jurisdictionLine = DS.jurisdiction ? esc(DS.jurisdiction) : dsT("jurisdictionPh");

  // 1 · Heading — centered, top.
  const headingBlock = forumType === "internal" ? ""
    : forumType === "court"
    ? `<div class="ct-court">${esc(dsT("inThe"))}${esc(courtName).toUpperCase()}</div>`
    : `<div class="ct-court" style="text-align:${DS.lang === "en" ? "left" : "right"}">${esc(dsT("to"))}<br>${esc(authorityName)}</div>`;
  let html = `<div class="ct-center">${headingBlock}<div style="margin-top:6px">${esc(DS.docType ? dsDisplayLabel(DS.docType.label, DS.docType._t).toUpperCase() : dsT("documentTypePh"))}</div></div>`;

  // 2 · Parties — two-column table, numbered only when more than one per side; manually
  // editable/removable through the existing "Add party" list, unchanged.
  const partyTable = ctPartyTable(DS.parties, DS.lang);
  html += partyTable || `<div style="color:var(--faint);font-style:italic">${dsT("partiesPh")}</div>`;

  // 3 · Subject — which section(s) of law the application is filed under.
  html += `<div class="ct-subject">${isUrdu ? "بابت: " : "Subject: "}${subject ? esc(subject) : `<span style="color:var(--faint);font-style:italic">${isUrdu ? "[قانون کی دفعہ درج کریں]" : "[Section of law to be specified]"}</span>`}</div>`;

  // 4 · "Respectfully Sheweth" — on the language's own side.
  html += `<div class="ct-sheweth" style="${sideHead}">${isUrdu ? "سائل عرض گزار ہے کہ:" : "Respectfully Sheweth:"}</div>`;

  html += `<h5 style="${sideHead}">${dsT("jurisdiction")}</h5><div>${jurisdictionLine}</div>`;
  if (DS.bail) html += `<h5 style="${sideHead}">${dsT("bailCategory")}</h5><div>${esc(dsDisplayLabel(DS.bail.label))}${DS.bail._raw?.statutory_basis ? " — " + esc(DS.bail._raw.statutory_basis) : ""}</div>`;
  if (DS.stage) html += `<h5 style="${sideHead}">${dsT("proceduralStage")}</h5><div>${esc(dsDisplayLabel(DS.stage.label, DS.stage._t))}</div>`;

  // 5 · Facts
  html += `<h5 style="${sideHead}">${dsT("facts")}</h5><div>${facts ? esc(facts).replace(/\n/g, "<br>") : `<em style="color:var(--faint)">${dsT("notYetEntered")}</em>`}</div>`;

  if (DS.sections.length) {
    html += `<h5 style="${sideHead}">${dsT("provisions")}</h5><ol>` + DS.sections.map(s => `<li>${esc(s.statute_label || "")} s.${esc(s.section_number)} — ${esc(s.heading || "")} ${s.verification_status === "verified" ? '<span class="vbadge verified">Verified</span>' : '<span class="vbadge unverified">Unverified</span>'}<br><span style="font-size:11px;color:var(--muted)">${esc(s.source_citation || "")}</span></li>`).join("") + `</ol>`;
  }
  if (DS.workflow) html += `<h5 style="${sideHead}">${dsT("workflow")}</h5><div>${esc(dsDisplayLabel(DS.workflow.label))}${DS.area && (DS.area.name === "Family Law" || DS.area.name === "Civil Law") ? ` <span style="font-size:11px;color:var(--muted)">— ${DS.area.name === "Family Law" ? "family_case_facts" : "civil_case_facts"}.workflow_type = '${esc(DS.workflow.id)}'</span>` : ""}</div>`;

  // 6 · Grounds — optional, as before.
  const realGrounds = DS.grounds.filter(g => g.text.trim());
  const groundLi = (g) => {
    const conds = (g.conditions || []).filter(c => c.trim());
    const excs = (g.exceptions || []).filter(x => x.trim());
    const subs = [...conds.map(c => `<li style="list-style:none;font-size:12.5px;color:var(--muted)">Subject to: ${esc(c)}</li>`),
                  ...excs.map(x => `<li style="list-style:none;font-size:12.5px;color:var(--muted)">Unless: ${esc(x)}</li>`)];
    return `<li>${esc(g.text)}${subs.length ? `<ul style="margin:4px 0 0 0;padding:0">${subs.join("")}</ul>` : ""}</li>`;
  };
  html += `<h5 style="${sideHead}">${dsT("grounds")}</h5>` + (realGrounds.length ? `<ol>${realGrounds.map(groundLi).join("")}</ol>` : `<div><em style="color:var(--faint)">${dsT("noGrounds")}</em></div>`);
  if (caselaw) html += `<h5 style="${sideHead}">${dsT("caseLaw")}</h5><div>${esc(caselaw)} <span class="vbadge unverified">Unverified — manual verification required</span></div>`;
  if (DS.checklist.length) html += `<h5 style="${sideHead}">${dsT("checklist")} (${esc(courtName)})</h5><ol>${DS.checklist.map(c => `<li>${esc(c.item_text)}</li>`).join("")}</ol>`;

  // 7 · Prayer
  const realPrayer = DS.prayer.filter(g => g.trim());
  html += `<h5 style="${sideHead}">${dsT("prayer")}</h5>` + (realPrayer.length ? `<ol>${realPrayer.map(g => `<li>${esc(g)}</li>`).join("")}</ol>` : `<div><em style="color:var(--faint)">${dsT("noPrayer")}</em></div>`);

  // 8 · Closing rule + signature block — one line for the party, aligned to the language side
  // by default; the lawyer can re-align or edit this freely since the box is contenteditable.
  const firstSideParty = DS.parties.find(p => p.name.trim() && CT_FIRST_SIDE_ROLES.includes(p.role));
  const signName = firstSideParty ? esc(firstSideParty.name) : (isUrdu ? "سائل / درخواست گزار" : "Petitioner / Applicant");
  html += `<hr style="margin:20px 0 0;border:none;border-top:1px solid var(--border-strong)">`;
  html += `<div class="ct-sign-block"><div class="ct-sign-line"><div class="ct-sign-rule"></div><div>${signName}</div><div style="font-size:11px;color:var(--muted)">${isUrdu ? "دستخط" : "Signature"}</div></div></div>`;

  body.innerHTML = html;
  // Internal Drafting Note is intentionally never read here — it must never reach the pleading preview.
}
// ======== Drafting Studio — session list / reopen / resave (Stage 2, item 1) ========
async function dsToggleSessionsList() {
  dsSessionsListVisible = !dsSessionsListVisible;
  const box = $("#ds-sessions-list"); const btn = document.querySelector("[data-act='ds-toggle-sessions']");
  if (box) box.style.display = dsSessionsListVisible ? "" : "none";
  if (btn) btn.textContent = dsSessionsListVisible ? "Hide saved drafts" : "Show saved drafts";
  if (dsSessionsListVisible) await dsLoadSessionsList();
}
async function dsLoadSessionsList() {
  const box = $("#ds-sessions-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("drafting_sessions")
    .select("id,status,created_at,updated_at,practice_area_id,document_type_id")
    .order("updated_at", { ascending: false });
  if (error) { box.innerHTML = dim(jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No saved drafts yet. Fill in the form below and click “Save draft session”.</div>`; return; }
  const paIds = [...new Set(data.map(d => d.practice_area_id).filter(Boolean))];
  const dtIds = [...new Set(data.map(d => d.document_type_id).filter(Boolean))];
  const [{ data: pas }, { data: dts }] = await Promise.all([
    paIds.length ? supabase.from("practice_areas").select("id,name").in("id", paIds) : Promise.resolve({ data: [] }),
    dtIds.length ? supabase.from("document_types").select("id,name").in("id", dtIds) : Promise.resolve({ data: [] })
  ]);
  const paMap = Object.fromEntries((pas || []).map(p => [p.id, p.name]));
  const dtMap = Object.fromEntries((dts || []).map(d => [d.id, d.name]));
  box.innerHTML = `<table class="dtable"><thead><tr><th>Area</th><th>Document type</th><th>Status</th><th>Last updated</th><th></th></tr></thead><tbody>` +
    data.map(d => `<tr ${d.id === DS.sessionId ? 'style="background:var(--accent-soft)"' : ""}>
      <td class="row-title">${esc(paMap[d.practice_area_id] || "—")}</td>
      <td class="row-sub">${esc(dtMap[d.document_type_id] || "—")}</td>
      <td class="row-sub">${esc(d.status)}</td>
      <td class="row-sub">${new Date(d.updated_at || d.created_at).toLocaleString()}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-ghost btn-sm" data-ds-open-session="${d.id}">${d.id === DS.sessionId ? "Open (current)" : "Open"}</button>
        <button class="btn-icon" data-ds-del-session="${d.id}" title="Delete"><span class="ic ic-sm ic-x" style="color:var(--danger)"></span></button>
      </td></tr>`).join("") + `</tbody></table>`;
}
function dsSetSaveButtonLabel() {
  const b = document.querySelector("[data-act='ds-save-session']");
  if (b) b.textContent = DS.sessionId ? "Update draft session" : "Save draft session";
}
function dsResetState() {
  DS.sessionId = null; DS.linkedFactRowId = null;
  DS.area = null; DS.docType = null; DS.bail = null; DS.stage = null; DS.statute = null;
  DS.sections = []; DS.courtLevel = ""; DS.court = null; DS.facts = {};
  DS.grounds = [dsNewGround()]; DS.prayer = [""]; DS.internalNote = ""; DS.checklist = [];
  DS.parties = [{ role: "Petitioner", name: "" }, { role: "Respondent", name: "" }];
  DS.jurisdiction = ""; DS.lang = "en"; DS.workflow = null; DS.stagesAvailable = false; DS.workflowOptions = [];
  DS.previewManuallyEdited = false;
  const editNote = $("#ds-preview-edit-note"); if (editNote) editNote.style.display = "none";
  ["ds-area-input","ds-doctype-input","ds-bail-input","ds-stage-input","ds-statute-input","ds-workflow-input","ds-internal-note","ds-section-search","ds-f-jurisdiction","ds-f-facts","ds-f-caselaw","ds-f-subject"]
    .forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  const lvl = $("#ds-court-level"); if (lvl) lvl.value = "";
  const spec = $("#ds-court-specific"); if (spec) spec.innerHTML = `<option value="">Specific court…</option>`;
  ["#section-selected","#section-results","#bail-detail","#ds-checklist-wrap"].forEach(sel => { const el = $(sel); if (el) el.innerHTML = ""; });
  document.querySelectorAll("#ds-lang-toggle button").forEach(b => b?.classList?.toggle("active", b.dataset.dsLang === "en"));
  dsApplyLangUI();
  ["block-doctype","block-bail","block-stage","block-workflow","block-statute","block-court","block-facts","block-grounds","block-prayer","block-note","block-generate"]
    .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = "none"; });
  dsSetSaveButtonLabel();
  renderParties(); renderGrounds(); renderPrayer(); renderSectionChips(); renderDsSteps(); renderDsPreview();
}
function dsNewDraft() {
  dsResetState();
  toast("Starting a new draft.");
}
async function dsOpenSession(id) {
  dsResetState();
  const { data: s, error } = await supabase.from("drafting_sessions").select("*").eq("id", id).single();
  if (error || !s) { toast(jcErrMsg(error) || "Draft not found.", true); return; }
  DS.sessionId = s.id;
  const f = s.facts || {};
  DS.lang = DS_LANG_META[f.draftLanguage] ? f.draftLanguage : "en";
  DS.internalNote = f.internalNote || "";
  const noteEl = $("#ds-internal-note"); if (noteEl) noteEl.value = DS.internalNote;
  if (f["ds-f-jurisdiction"]) { DS.jurisdiction = f["ds-f-jurisdiction"]; const el = $("#ds-f-jurisdiction"); if (el) el.value = f["ds-f-jurisdiction"]; }
  if (f["ds-f-facts"]) { DS.facts["ds-f-facts"] = f["ds-f-facts"]; const el = $("#ds-f-facts"); if (el) el.value = f["ds-f-facts"]; }
  if (f["ds-f-caselaw"]) { DS.facts["ds-f-caselaw"] = f["ds-f-caselaw"]; const el = $("#ds-f-caselaw"); if (el) el.value = f["ds-f-caselaw"]; }
  if (f["ds-f-subject"]) { DS.facts["ds-f-subject"] = f["ds-f-subject"]; const el = $("#ds-f-subject"); if (el) el.value = f["ds-f-subject"]; }
  // Backward compatible with sessions saved before grounds became nodes: an older row's
  // grounds entries are {text, order} with no conditions/exceptions — default those to [].
  DS.grounds = (Array.isArray(s.grounds) && s.grounds.length)
    ? s.grounds.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map(g => ({ text: g.text || "", conditions: g.conditions || [], exceptions: g.exceptions || [] }))
    : [dsNewGround()];
  if (!DS.grounds.length) DS.grounds = [dsNewGround()];
  DS.prayer = (Array.isArray(f.prayerClauses) && f.prayerClauses.length) ? f.prayerClauses.slice() : [""];
  document.querySelectorAll("#ds-lang-toggle button").forEach(b => b?.classList?.toggle("active", b.dataset.dsLang === DS.lang));
  dsApplyLangUI();
  { const bar = document.getElementById("jc-bar-drafting"); if (bar) bar.outerHTML = jcBarHTML("drafting"); }
  if (s.practice_area_id) {
    const { data: pa } = await supabase.from("practice_areas").select("id,name,name_ur,name_ur_rm,name_hi").eq("id", s.practice_area_id).single();
    if (pa) {
      DS.area = { id: pa.id, label: pa.name, name: pa.name, _t: { ur: pa.name_ur, "ur-rm": pa.name_ur_rm, hi: pa.name_hi } };
      const el = $("#ds-area-input"); if (el) el.value = pa.name;
      dsAfterAreaChange();
    }
  }
  if (s.document_type_id) {
    const { data: dt } = await supabase.from("document_types").select("id,name,name_ur,name_ur_rm,name_hi,forum_type").eq("id", s.document_type_id).single();
    if (dt) {
      DS.docType = { id: dt.id, label: dt.name, forum_type: dt.forum_type, _t: { ur: dt.name_ur, "ur-rm": dt.name_ur_rm, hi: dt.name_hi } };
      const el = $("#ds-doctype-input"); if (el) el.value = dt.name;
      dsAfterDocTypeChange();
      if (dt.forum_type && dt.forum_type !== "court" && f.authorityId) {
        const { data: auth } = await supabase.from("authorities").select("*").eq("id", f.authorityId).single();
        if (auth) {
          DS.authority = auth;
          setTimeout(() => { const sel = $("#ds-authority-select"); if (sel) sel.value = auth.id; }, 0);
        }
      }
    }
  }
  if (s.bail_category_id) {
    const { data: b } = await supabase.from("bail_categories").select("*").eq("id", s.bail_category_id).single();
    if (b) {
      DS.bail = { id: b.id, label: b.name, _raw: b };
      const el = $("#ds-bail-input"); if (el) el.value = b.name;
      dsRenderBailDetail(b);
    }
  }
  if (s.procedural_stage_id) {
    const { data: st } = await supabase.from("procedural_stages").select("id,name,name_ur,name_ur_rm,name_hi").eq("id", s.procedural_stage_id).single();
    if (st) { DS.stage = { id: st.id, label: st.name, _t: { ur: st.name_ur, "ur-rm": st.name_ur_rm, hi: st.name_hi } }; const el = $("#ds-stage-input"); if (el) el.value = st.name; }
  }
  if (s.selected_section_ids && s.selected_section_ids.length) {
    const { data: secs } = await supabase.from("statute_sections").select("*").in("id", s.selected_section_ids);
    if (secs && secs.length) {
      const statuteIds = [...new Set(secs.map(x => x.statute_id).filter(Boolean))];
      let statuteMap = {};
      if (statuteIds.length) {
        const { data: sts } = await supabase.from("statutes").select("id,short_name,name").in("id", statuteIds);
        (sts || []).forEach(st => statuteMap[st.id] = st.short_name || st.name);
      }
      DS.sections = secs.map(sec => ({ ...sec, statute_label: statuteMap[sec.statute_id] || "" }));
    }
  }
  if (s.court_id) {
    const { data: c } = await supabase.from("courts").select("*").eq("id", s.court_id).single();
    if (c) {
      DS.courtLevel = c.level;
      const lvlSel = $("#ds-court-level"); if (lvlSel) lvlSel.value = c.level;
      await dsOnCourtLevelChange(c.level);
      const spSel = $("#ds-court-specific"); if (spSel) spSel.value = c.id;
      await dsOnCourtSpecific(c.id);
    }
  }
  if (DS.area && (DS.area.name === "Family Law" || DS.area.name === "Civil Law")) {
    const table = DS.area.name === "Family Law" ? "family_case_facts" : "civil_case_facts";
    const { data: fc } = await supabase.from(table).select("*").eq("drafting_session_id", s.id).maybeSingle();
    if (fc) {
      DS.linkedFactRowId = fc.id;
      const wfList = DS_WORKFLOWS[DS.area.name] || [];
      const wf = wfList.find(w => w.id === fc.workflow_type);
      if (wf) { DS.workflow = wf; const wi = $("#ds-workflow-input"); if (wi) wi.value = wf.label; }
      if (fc.jurisdiction) { DS.jurisdiction = fc.jurisdiction; const jEl = $("#ds-f-jurisdiction"); if (jEl) jEl.value = fc.jurisdiction; }
    }
  }
  dsSetSaveButtonLabel();
  renderParties(); renderGrounds(); renderPrayer(); renderSectionChips(); renderDsSteps(); renderDsPreview();
  toast("Draft loaded.");
  if (dsSessionsListVisible) dsLoadSessionsList();
}
async function dsDeleteSession(id) {
  if (!(await confirmModal("Delete this draft session?", "This permanently removes the saved drafting session and, if linked, its Family/Civil workflow facts. This cannot be undone."))) return;
  const r = await supabase.from("drafting_sessions").delete().eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  toast("Draft session deleted.");
  if (DS.sessionId === id) dsResetState();
  dsLoadSessionsList();
}
async function dsSaveSession() {
  const msg = $("#ds-msg"); msg.textContent = "";
  if (!DS.area) { msg.textContent = "Select an area of practice first."; return; }
  const realPrayer = DS.prayer.filter(g => g.trim());
  // language + prayer + internal note are stored inside the EXISTING facts jsonb column —
  // no new drafting_sessions columns required for these three.
  const factsPayload = { ...DS.facts, draftLanguage: DS.lang, prayerClauses: realPrayer, internalNote: DS.internalNote || null, authorityId: DS.authority?.id || null };
  const payload = {
    practice_area_id: DS.area.id,
    document_type_id: DS.docType?.id || null,
    bail_category_id: DS.bail?.id || null,
    court_id: DS.court?.id || null,
    procedural_stage_id: DS.stage?.id || null,
    selected_section_ids: DS.sections.map(s => s.id),
    facts: factsPayload,
    grounds: DS.grounds.filter(g => g.text.trim()).map((g, i) => ({
      text: g.text, order: i,
      conditions: (g.conditions || []).filter(c => c.trim()),
      exceptions: (g.exceptions || []).filter(x => x.trim()),
    })),
    status: "draft"
  };
  // Reopen support: update the existing row if DS.sessionId is set (session was loaded
  // via dsOpenSession), otherwise insert a new one — same payload shape either way.
  let sessionId = DS.sessionId;
  if (sessionId) {
    const r = await supabase.from("drafting_sessions").update(payload).eq("id", sessionId);
    if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
  } else {
    const r = await supabase.from("drafting_sessions").insert(payload).select("id").single();
    if (r.error) { msg.textContent = jcErrMsg(r.error); return; }
    sessionId = r.data.id;
    DS.sessionId = sessionId;
    dsSetSaveButtonLabel();
  }
  // Family Law / Civil Law: also write into the existing, already-verified fact tables —
  // never a new table, and only when a workflow type has actually been chosen.
  // Updates the already-linked fact row (DS.linkedFactRowId) when reopening a session
  // that already has one, instead of inserting a duplicate.
  if (DS.workflow && (DS.area.name === "Family Law" || DS.area.name === "Civil Law")) {
    const table = DS.area.name === "Family Law" ? "family_case_facts" : "civil_case_facts";
    const fcPayload = {
      workflow_type: DS.workflow.id,
      applicable_statute: DS.statute?.label || null,
      jurisdiction: DS.jurisdiction || null,
      facts: { caseFacts: DS.facts["ds-f-facts"] || "", prayer: realPrayer, language: DS.lang },
      status: "draft"
    };
    let fr;
    if (DS.linkedFactRowId) {
      fr = await supabase.from(table).update(fcPayload).eq("id", DS.linkedFactRowId);
    } else {
      fr = await supabase.from(table).insert({ drafting_session_id: sessionId, ...fcPayload }).select("id").single();
      if (!fr.error && fr.data) DS.linkedFactRowId = fr.data.id;
    }
    if (fr.error) { msg.style.color = "var(--warn)"; msg.textContent = "Session saved, but " + table + " link failed: " + jcErrMsg(fr.error); toast("Drafting session saved (workflow link failed).", true); return; }
  }
  msg.style.color = "var(--ok)"; msg.textContent = "Draft session saved."; toast("Drafting session saved.");
  if (dsSessionsListVisible) dsLoadSessionsList();
}

// ======== Applications Module (separate from Drafting Studio) ========
// ======== AI Studio — Applications catalogue ========
// Templates now live in DB tables application_categories / application_templates
// (migrated from a static object so admins can add/edit/retire templates from the
// admin UI without a code deploy). AC_COMMON/AC_FG stay static — they're the
// generic court/case/applicant/respondent + facts/grounds fields every template
// reuses, not per-template data.
const AC_COMMON = [["court","Court / Forum","عدالت","text",true],["case_no","Case / FIR / Suit No.","مقدمہ / ایف آئی آر نمبر","text",false],["applicant","Applicant / Petitioner","درخواست گزار","text",true],["respondent","Respondent(s)","جواب دہندہ","text",true]];
const AC_FG = [["facts","Facts and chronology","حقائق و تسلسل","textarea",true],["grounds","Grounds","بنیادات","textarea",true]];

let AC_CATS = {};
let acCatsLoaded = false, acCatsLoadPromise = null;
function ensureACCats() {
  if (acCatsLoaded) return Promise.resolve();
  if (acCatsLoadPromise) return acCatsLoadPromise;
  acCatsLoadPromise = (async () => {
    const [{ data: cats, error: catErr }, { data: tmpls, error: tErr }] = await Promise.all([
      supabase.from("application_categories").select("key,label,sort_order").eq("is_active", true).order("sort_order"),
      supabase.from("application_templates").select("id,category_key,name,name_ur,legal_basis,purpose,who,extra_fields,prayer,documents,requires_affidavit,requires_verification,forum,note,sort_order").eq("is_active", true).order("sort_order"),
    ]);
    if (catErr || tErr) { console.error("ensureACCats failed", catErr || tErr); return; }
    const built = {};
    (cats || []).forEach(c => { built[c.key] = { label: c.label, types: [] }; });
    (tmpls || []).forEach(row => {
      if (!built[row.category_key]) return;
      built[row.category_key].types.push({
        id: row.id, name: row.name, ur: row.name_ur, basis: row.legal_basis,
        purpose: row.purpose, who: row.who, extras: row.extra_fields || [],
        prayer: row.prayer, docs: row.documents || [],
        aff: !!row.requires_affidavit, ver: !!row.requires_verification,
        forum: row.forum || "", note: row.note || "",
      });
    });
    AC_CATS = built;
    acCatsLoaded = true;
  })();
  return acCatsLoadPromise;
}
function acBuildType(catKey, tid){
  const c=AC_CATS[catKey], t=c.types.find(x=>x.id===tid);
  const isConst = catKey==="const";
  const fields=[].concat(AC_COMMON,t.extras,AC_FG).map((f,i)=>({field_key:f[0],label_en:f[1],label_ur:f[2],field_type:f[3],is_required:f[4],help_text:"",sort_order:i}));
  const seen={}; const uf=fields.filter(f=>!seen[f.field_key]&&(seen[f.field_key]=1));
  const tpl=[]; let o=1; const add=(role,text)=>tpl.push({paragraph_order:o++,paragraph_role:role,template_text:text,is_editable:true});
  add("heading","IN THE {{court}}");
  add("parties","{{applicant}} ...Applicant / Petitioner\nVERSUS\n{{respondent}} ...Respondent(s)\n(Case / FIR / Suit No.: {{case_no}})");
  add("title",(t.name.toUpperCase())+" — "+t.basis);
  t.extras.forEach(f=>add("fact",f[1]+": {{"+f[0]+"}}"));
  add("facts","That the facts and chronology are as follows:\n{{facts}}");
  add("legal_basis","That this application / petition is filed under "+t.basis+" [legal basis — verify before filing].");
  add("grounds","GROUNDS:\n{{grounds}}");
  add("prayer","It is therefore respectfully prayed "+t.prayer);
  return {id:"st:"+catKey+":"+tid,static:true,catKey,tid,forum:t.forum||"",extras:t.extras,prayerDefault:t.prayer,basis:t.basis,ur:t.ur,name:t.name,purpose_text:t.purpose,entitled_applicants:t.who,applicable_law:t.basis+"  ⚠ proposed reference — not verified law",requires_affidavit:t.aff,requires_verification:t.ver||isConst,required_documents:t.docs,next_remedy_text:t.note||(isConst?"Maintainability not assumed — confirm jurisdiction, locus standi, alternative remedy and delay.":""),fields:uf,templates:tpl};
}
function appAssembleStatic(){
  const ur=APP.lang==="ur", L=[]; let n=1;
  APP.paragraphs.forEach(p=>{ if(["heading","parties","title"].includes(p.role)) L.push(p.text,""); else if(p.role==="prayer") L.push("",ur?"استدعا:":"PRAYER:",p.text); else { L.push(n+". "+p.text); n++; }});
  if(APP.type.requires_affidavit) L.push("",(ur?"حلف نامہ منسلک ہے۔":"Affidavit attached."));
  if(APP.type.required_documents.length) L.push("",(ur?"منسلکات: ":"Annexures: ")+APP.type.required_documents.join(", "));
  L.push("","Advocate for the Applicant / Petitioner");
  return L.join("\n");
}
function appExportWord(){ if (APP.type && APP.type.static) return acExportWord();
  const t=appAssembleFullText(); if(!t.trim()){toast("Generate the draft first.",true);return;}
  const dir=(APP.lang==="ur"||!APP.type?.static)?"rtl":"ltr";
  const html='<html><head><meta charset="utf-8"></head><body dir="'+dir+'" style="font-family:Times New Roman;font-size:12pt;line-height:1.6;white-space:pre-wrap">'+esc(t)+'</body></html>';
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob(["\ufeff"+html],{type:"application/msword"})); a.download=(APP.type.name||"application")+".doc"; a.click();
}
function appPrint(){ if (APP.type && APP.type.static) return acPrint();
  const t=appAssembleFullText(); if(!t.trim()){toast("Generate the draft first.",true);return;}
  const w=window.open("","_blank"); if(!w){toast("Allow pop-ups to print.",true);return;}
  w.document.write('<html><body dir="'+((APP.lang==="ur"||!APP.type?.static)?"rtl":"ltr")+'" style="font-family:Times New Roman;font-size:12pt;line-height:1.6;white-space:pre-wrap">'+esc(t)+'</body></html>'); w.document.close(); w.print();
}

// ======== AI Studio — structured application builder (parties, facts, grounds, prayer, counsel; Word / PDF / Urdu / English) ========
const AC_ROLES = ["Applicant","Petitioner","Appellant","Plaintiff","Complainant","Respondent","State","Defendant","Other"];
const AC_UR = { Applicant:"درخواست گزار", Petitioner:"پٹیشنر", Appellant:"اپیل کنندہ", Plaintiff:"مدعی", Complainant:"مستغیث", Respondent:"جواب دہندہ", State:"ریاست", Defendant:"مدعا علیہ", Other:"فریق" };
const AC_LET_EN = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""), AC_LET_UR = ["الف","ب","ج","د","ہ","و","ز","ح","ط","ی","ک","ل","م","ن"];
function acInit(t) {
  APP.lang = (document.getElementById("app-lang") || {}).value || "en";
  APP.ac = { court:"", caseNo:"", parties:[{ side:"a", role:"Applicant", name:"", desc:"" }, { side:"r", role: t.catKey === "crim" ? "State" : "Respondent", name:"", desc:"" }],
    extras:{}, facts:"", basis:t.basis, grounds:"", prayer:"That " + t.prayerDefault.replace(/^that /i, "") + "\nAny other relief this Hon'ble Court deems fit and proper.",
    annex:(t.required_documents || []).join("\n"), counsel:"", dateplace:"" };
}
function acRenderBuilder() {
  const a = APP.ac, t = APP.type, box = $("#app-facts-form");
  const lab = (s) => `<label class="field-label">${esc(s)}</label>`;
  const inp = (k, v, ph) => `<input class="input" dir="auto" data-ac="${k}" value="${esc(v)}" placeholder="${esc(ph || "")}">`;
  const ta = (k, v, rows, ph) => `<textarea class="input" dir="auto" data-mic="1" rows="${rows}" data-ac="${k}" placeholder="${esc(ph || "")}">${esc(v)}</textarea>`;
  const sec = (h, body) => { const m = h.match(/^(\w) · ([\s\S]*)$/); const L = m ? m[1] : "", Tt = m ? m[2] : h; return `<details class="ac-sec" ${"ABCDFG".indexOf(L) > -1 ? "open" : ""}><summary><span class="ac-num">${L}</span><span class="ac-st">${Tt}</span></summary><div class="ac-body">${body}</div></details>`; };
  box.innerHTML =
    (t.catKey === "police" && t.forum !== "court"
      ? sec("A · Addressee", `<div class="field-group">${lab("Addressee — e.g. 'The Station House Officer (SHO)' / 'The SDPO' / 'The SP (Investigation)' — مکتوب الیہ")}${inp("court", a.court, "e.g. The Station House Officer (SHO)")}</div><div class="field-group">${lab("Reference No. (optional) — حوالہ نمبر")}${inp("caseNo", a.caseNo)}</div>`)
      : sec("A · Court and case", `<div class="field-group">${lab("Court / forum — عدالت")}${inp("court", a.court, "e.g. IN THE COURT OF SESSIONS JUDGE, LAHORE")}</div><div class="field-group">${lab("Case / FIR / Suit / Petition No. — مقدمہ نمبر")}${inp("caseNo", a.caseNo)}</div>`)) +
    sec("B · Parties — فریقین", `<div id="ac-parties">${a.parties.map((p, i) => `
      <div class="ac-prow">
        <select class="input" data-acp="side" data-i="${i}"><option value="a" ${p.side === "a" ? "selected" : ""}>Applicant side</option><option value="r" ${p.side === "r" ? "selected" : ""}>Respondent side</option></select>
        <select class="input" data-acp="role" data-i="${i}">${AC_ROLES.map(r => `<option ${p.role === r ? "selected" : ""}>${r}</option>`).join("")}</select>
        <input class="input" dir="auto" data-acp="name" data-i="${i}" placeholder="Name — نام" value="${esc(p.name)}">
        <input class="input" dir="auto" data-acp="desc" data-i="${i}" placeholder="Description (s/o, address, through …)" value="${esc(p.desc)}">
        <button class="btn-icon" type="button" data-acp-del="${i}" title="Remove"><span class="ic ic-sm ic-x"></span></button></div>`).join("")}</div>
      <button class="btn btn-ghost btn-sm" type="button" data-act="ac-add-party">+ Add party</button>`) +
    (t.extras.length ? sec("C · Particulars specific to this application", t.extras.map(f => `<div class="field-group">${lab(f[1] + " — " + f[2] + (f[4] ? " *" : ""))}${f[3] === "textarea" ? `<textarea class="input" dir="auto" data-mic="1" rows="2" data-acx="${f[0]}">${esc(a.extras[f[0]] || "")}</textarea>` : `<input class="input" dir="auto" data-acx="${f[0]}" value="${esc(a.extras[f[0]] || "")}">`}</div>`).join("")) : "") +
    sec("D · Facts and chronology — حقائق <span style='font-weight:400;color:var(--muted);font-size:11.5px'>(one paragraph per line; numbered automatically)</span>", ta("facts", a.facts, 6)) +
    sec("E · Legal provisions — قانونی بنیاد <span style='font-weight:400;color:var(--muted);font-size:11.5px'>(proposed reference — verify before filing)</span>", inp("basis", a.basis)) +
    sec("F · Grounds — بنیادات <span style='font-weight:400;color:var(--muted);font-size:11.5px'>(one ground per line; lettered A, B, C…)</span>", ta("grounds", a.grounds, 6)) +
    sec("G · Prayer — استدعا <span style='font-weight:400;color:var(--muted);font-size:11.5px'>(one relief per line; edit freely)</span>", ta("prayer", a.prayer, 4)) +
    sec("H · Annexures — منسلکات <span style='font-weight:400;color:var(--muted);font-size:11.5px'>(one per line)</span>", ta("annex", a.annex, 3)) +
    sec("I · Counsel, date and place — وکیل، تاریخ و مقام", `<div class="field-group">${lab("Counsel name / enrolment / address (one per line)")}${ta("counsel", a.counsel, 3)}</div><div class="field-group">${lab("Date and place")}${inp("dateplace", a.dateplace, "e.g. Lahore, 23-12-2026")}</div>`);
  attachMicButtons(box);
}
function acLines(s) { return (s || "").split("\n").map(x => x.trim()).filter(Boolean); }
function acTitle(t, ur) {
  const n = t.name, low = n.toLowerCase();
  if (ur) return t.ur;
  const U = (x) => x.toUpperCase();
  if (t.catKey === "const" && ["c_stay","c_early","c_addl"].indexOf(t.tid) < 0 && ["c_reply","c_args"].indexOf(t.tid) < 0) return U(t.tid === "c_petition" ? "Constitutional petition" : "Writ petition — " + n.replace(/ \(.*\)/, ""));
  if (t.catKey === "gen" || /application|petition|reply|arguments/.test(low)) return U(n);
  return U("Application for " + n);
}
const AC_HEAD = { territorial:["TERRITORIAL JURISDICTION","علاقائی دائرہ اختیار"], locus:["LOCUS STANDI","محلِ دعویٰ"], alt_remedy:["ALTERNATIVE REMEDY","متبادل چارہ جوئی"], delay:["DELAY / LACHES","تاخیر"], impugned:["IMPUGNED ORDER / ACTION","چیلنج کردہ حکم / اقدام"], duty:["LEGAL DUTY AND DEMAND","قانونی فرض اور مطالبہ"], allegation:["ALLEGATION AGAINST THE APPLICANT","الزام"], further_inquiry:["CASE OF FURTHER INQUIRY","مزید انکوائری"], delay_fir:["DELAY IN FIR","ایف آئی آر میں تاخیر"], prior_bail:["PREVIOUS BAIL APPLICATIONS","سابقہ ضمانتیں"], misuse:["MISUSE OF CONCESSION OF BAIL","ضمانت کا غلط استعمال"], prima_facie:["PRIMA FACIE CASE, BALANCE OF CONVENIENCE, IRREPARABLE LOSS","تین لازمی اجزا"], income:["FINANCIAL POSITION OF THE OTHER SIDE","مالی حیثیت"], welfare:["WELFARE OF THE MINOR","فلاحِ بچہ"], child:["THE MINOR","بچہ"], urgency:["GROUNDS OF URGENCY","فوری ضرورت"], prelim:["PRELIMINARY OBJECTIONS","ابتدائی اعتراضات"], issues:["ISSUES FOR DETERMINATION","نکات"], decree:["THE DECREE","ڈگری"], amend:["PROPOSED AMENDMENT","مجوزہ ترمیم"], why:["WHY AMENDMENT IS NECESSARY","ترمیم کی ضرورت"], cause:["SUFFICIENT CAUSE","معقول وجہ"], reason:["REASONS","وجوہات"], docs:["DOCUMENTS SOUGHT","مطلوبہ دستاویزات"], witness:["WITNESS","گواہ"], relief:["INTERIM RELIEF SOUGHT","مطلوبہ ریلیف"], sentence:["CONVICTION AND SENTENCE","سزا"], bail_order:["BAIL ORDER SOUGHT TO BE CANCELLED","حکمِ ضمانت"] };
const AC_TH = { bail_pre:["GROUNDS FOR BAIL","ضمانت کے بنیادات"], bail_post:["GROUNDS FOR BAIL","ضمانت کے بنیادات"], bail_interim:["GROUNDS FOR INTERIM BAIL","عبوری ضمانت کے بنیادات"], bail_confirm:["GROUNDS FOR CONFIRMATION","تصدیق کے بنیادات"], bail_cancel:["GROUNDS FOR CANCELLATION OF BAIL","منسوخی کے بنیادات"], acquit:["GROUNDS FOR ACQUITTAL","بریت کے بنیادات"], temp_inj:["GROUNDS FOR INTERIM RELIEF","عبوری ریلیف کے بنیادات"], c_reply:["SUBMISSIONS ON MERITS","میرٹ پر گزارشات"], c_args:["ARGUMENTS ADVANCED","دلائل"], c_stay:["GROUNDS FOR STAY","التوا کے بنیادات"] };
const AC_CS = { crim:{ f:["BRIEF FACTS OF THE CASE","مختصر حقائق"], pr:"It is therefore most respectfully prayed that this Hon'ble Court may graciously be pleased to:", prU:"لہٰذا مؤدبانہ استدعا ہے کہ:" }, civil:{ f:["FACTS OF THE CASE","حقائق"], pr:"It is therefore respectfully prayed that this Hon'ble Court may be pleased to:", prU:"لہٰذا استدعا ہے کہ:" }, family:{ f:["FACTS","حقائق"], pr:"It is therefore respectfully prayed that this Hon'ble Family Court may be pleased to:", prU:"لہٰذا استدعا ہے کہ فیملی کورٹ:" }, const:{ f:["FACTS OF THE CASE","حقائق"], pr:"It is therefore most respectfully prayed that this Hon'ble Court may be pleased, in exercise of its jurisdiction under Article 199, to:", prU:"لہٰذا آئین کے آرٹیکل 199 کے تحت مؤدبانہ استدعا ہے کہ:" }, gen:{ f:["FACTS","حقائق"], pr:"It is therefore respectfully prayed that:", prU:"لہٰذا استدعا ہے کہ:" }, police:{ f:["FACTS OF THE CASE","حقائق"], pr:"It is therefore most respectfully prayed that this Hon'ble Court may be pleased to:", prU:"لہٰذا مؤدبانہ استدعا ہے کہ:" } };
function acHeadFor(f, ur) { const h = AC_HEAD[f[0]]; return h ? (ur ? h[1] : h[0]) : (ur ? f[2] : f[1].toUpperCase()); }
function acItemsGen() {
  const a = APP.ac, t = APP.type, ur = APP.lang === "ur", T = (e, u) => ur ? u : e, I = [], ph = (s, d) => (s || "").trim() || d;
  const A = a.parties.filter(p => p.side === "a"), R = a.parties.filter(p => p.side === "r");
  const nm = (p) => ph(p.name, "__________") + (p.desc ? ", " + p.desc : "");
  const facts = acLines(a.facts), ex = {}; t.extras.forEach(f => ex[f[0]] = (a.extras[f[0]] || "").trim());
  let n = 1; const paras = (ls) => ls.forEach(l => I.push(["n", n++, l]));
  const sig = (first) => { const s = [first, T("Through Counsel", "بذریعہ وکیل")].concat(acLines(a.counsel)); if (a.dateplace.trim()) s.push("", T("Date / Place: ", "تاریخ و مقام: ") + a.dateplace.trim()); I.push(["sig", s]); };
  const ver = () => { I.push(["h", T("VERIFICATION", "تصدیق")]); I.push(["p", T("Verified on oath at ________ on this ____ day of ________ 20__ that the contents above are true and correct to the best of my knowledge and belief and nothing has been concealed.", "تصدیق کی جاتی ہے کہ مندرجہ بالا مندرجات میرے علم اور یقین کے مطابق درست ہیں اور کچھ چھپایا نہیں گیا۔")]); I.push(["sig", [T("DEPONENT", "دستخط حلف دہندہ")]]); };
  if (t.tid === "g_aff") {
    I.push(["c", T("AFFIDAVIT", "حلف نامہ"), 1, "u"]);
    if (a.court.trim()) I.push(["c", T("In the matter of " + (a.caseNo.trim() || "________") + " before " + a.court.trim(), a.court.trim() + " — " + (a.caseNo.trim() || "________")), 0]);
    I.push(["sp"]); I.push(["p", T("I, " + ph(ex.deponent, "__________") + ", do hereby solemnly affirm and declare on oath as under:", "میں، " + ph(ex.deponent, "__________") + "، حلفاً بیان کرتا/کرتی ہوں کہ:")]);
    paras(facts); I.push(["n", n++, T("That the contents of this affidavit are true and correct to the best of my knowledge and belief and nothing has been concealed.", "اس حلف نامے کے مندرجات میرے علم اور یقین کے مطابق درست ہیں اور کچھ چھپایا نہیں گیا۔")]);
    I.push(["sp"]); I.push(["sig", [T("DEPONENT", "حلف دہندہ")]]); ver(); return I;
  }
  if (t.tid === "g_notice" || t.tid === "g_reply_notice") {
    const reply = t.tid === "g_reply_notice";
    I.push(["c", reply ? T("REPLY TO LEGAL NOTICE", "جوابِ لیگل نوٹس") : T("LEGAL NOTICE", "لیگل نوٹس"), 1, "u"]);
    if (a.dateplace.trim()) I.push(["r", T("Date / Place: ", "تاریخ و مقام: ") + a.dateplace.trim()]);
    I.push(["h", T("To:", "بنام:")]); R.forEach((p, i) => I.push(["p", (R.length > 1 ? (i + 1) + ". " : "") + nm(p)]));
    if (reply) I.push(["p", T("Reference: your notice dated " + ph(ex.notice_date, "________"), "حوالہ: آپ کا نوٹس " + ph(ex.notice_date, "________"))]);
    I.push(["sp"]); I.push(["p", T("Under instructions from and on behalf of my client, " + A.map(nm).join("; ") + ", I serve you with this " + (reply ? "reply" : "notice") + " as under:", "اپنے موکل " + A.map(nm).join("؛ ") + " کی ہدایت پر میں آپ کو درج ذیل " + (reply ? "جواب" : "نوٹس") + " دیتا ہوں:")]);
    paras(facts); if (ex.demand) { I.push(["h", T("DEMAND", "مطالبہ")]); I.push(["n", n++, ex.demand]); }
    I.push(["n", n++, reply ? T("That the claims in your notice are denied; the notice be treated as withdrawn, failing which my client shall proceed in accordance with law.", "آپ کے نوٹس کے دعوے مسترد کیے جاتے ہیں؛ بصورتِ دیگر موکل قانونی چارہ جوئی کرے گا۔") : T("That if the above is not complied with within the time stated, my client shall be constrained to initiate legal proceedings at your risk as to cost and consequences.", "مقررہ مدت میں تعمیل نہ ہوئی تو موکل آپ کے خرچ اور ذمہ داری پر قانونی کارروائی کرنے پر مجبور ہوگا۔")]);
    I.push(["sp"]); sig(T("Advocate", "ایڈووکیٹ")); return I;
  }
  if (t.tid === "g_undertake") {
    I.push(["c", T("UNDERTAKING", "تحریری یقین دہانی"), 1, "u"]);
    I.push(["p", T("I, " + A.map(nm).join("; ") + ", do hereby undertake as follows:", "میں، " + A.map(nm).join("؛ ") + "، یہ یقین دہانی کراتا/کراتی ہوں کہ:")]);
    paras(acLines(ex.undertaking || a.facts)); I.push(["sp"]); sig(T("Undertaker", "یقین دہندہ")); return I;
  }
  I.push(["c", T("POWER OF ATTORNEY", "مختار نامہ"), 1, "u"]);
  I.push(["p", T("I, " + A.map(nm).join("; ") + ", do hereby appoint and authorise the counsel named below to act on my behalf in " + (a.court.trim() || "the above matter") + " " + (a.caseNo.trim() ? "(" + a.caseNo.trim() + ") " : "") + "with the following powers:", "میں، " + A.map(nm).join("؛ ") + "، مندرجہ ذیل وکیل کو " + (a.court.trim() || "مذکورہ مقدمے") + " میں اپنی جانب سے درج ذیل اختیارات کے ساتھ مقرر کرتا/کرتی ہوں:")]);
  paras(acLines(ex.powers || a.facts)); I.push(["sp"]); sig(T("Principal", "مختار دہندہ")); return I;
}
function acItemsPolice() {
  const a = APP.ac, t = APP.type, ur = APP.lang === "ur", T = (e, u) => ur ? u : e, I = [];
  const ph = (s, d) => (s || "").trim() || d;
  const ex = {}; t.extras.forEach(f => ex[f[0]] = (a.extras[f[0]] || "").trim());
  const A = a.parties.filter(p => p.side === "a"), R = a.parties.filter(p => p.side === "r");
  const nm = (p) => ph(p.name, "__________") + (p.desc ? ", " + p.desc : "");
  I.push(["r", T("Dated: ", "تاریخ: ") + (a.dateplace.trim() || "__________")]);
  I.push(["sp"]);
  I.push(["c", T("To,", "بخدمت,")]);
  I.push(["c", ph(a.court, "__________"), 1]);
  I.push(["c", T("Police Station ", "تھانہ ") + ph(ex.police_station, "__________") + ", " + T("District ", "ضلع ") + ph(ex.district, "__________") + (ex.province ? ", " + ex.province : ""), 1]);
  I.push(["sp"]);
  I.push(["c", T("Subject: ", "مضمون: ") + t.name + (t.basis && t.basis !== "—" ? " — " + t.basis.replace(/\s*⚠.*/, "") : ""), 1, "u"]);
  if (ex.fir_no) I.push(["c", T("FIR No. & Date: ", "ایف آئی آر نمبر و تاریخ: ") + ex.fir_no]);
  if (a.caseNo.trim()) I.push(["c", T("Reference No.: ", "حوالہ نمبر: ") + a.caseNo.trim()]);
  I.push(["sp"]);
  I.push(["h", T("Respected Sir/Madam,", "محترم جناب,")]);
  let n = 1;
  if (A.length) I.push(["n", n++, T("Applicant(s) / Complainant(s): ", "درخواست گزار / مستغیث: ") + A.map(nm).join("; ")]);
  if (R.length && R.some(p => p.name.trim())) I.push(["n", n++, T("Respondent(s) / Accused: ", "جواب دہندہ / ملزم: ") + R.map(nm).join("; ")]);
  else if (R.length) I.push(["n", n++, T("Respondent(s) / Accused: unknown at this stage.", "جواب دہندہ / ملزم: تاحال نامعلوم۔")]);
  t.extras.forEach(f => { if (["police_station","district","province","fir_no"].indexOf(f[0]) === -1 && ex[f[0]]) I.push(["n", n++, (ur ? f[2] : f[1]) + ": " + ex[f[0]]]); });
  const facts = acLines(a.facts);
  if (facts.length) { I.push(["h", T("FACTS / CHRONOLOGY", "حقائق / تسلسل")]); facts.forEach(f => I.push(["n", n++, f])); }
  const gr = acLines(a.grounds);
  if (gr.length) { I.push(["h", T("GROUNDS", "بنیادات")]); gr.forEach((g, i) => I.push(["n", (ur ? AC_LET_UR : AC_LET_EN)[i] || (i + 1), g])); }
  I.push(["h", T("PRAYER", "استدعا")]);
  I.push(["p", T("It is, therefore, most respectfully prayed that:", "لہٰذا مؤدبانہ استدعا ہے کہ:")]);
  acLines(a.prayer).forEach((x, i) => I.push(["n", "(" + (ur ? AC_LET_UR : AC_LET_EN.map(c => c.toLowerCase()))[i] + ")", x]));
  const an = acLines(a.annex);
  if (an.length) { I.push(["h", T("ANNEXURES", "منسلکات")]); an.forEach((x, i) => I.push(["p", T("Annexure-", "ضمیمہ-") + (ur ? AC_LET_UR : AC_LET_EN)[i] + ": " + x])); }
  if (t.requires_verification) { I.push(["h", T("VERIFICATION", "تصدیق")]); I.push(["p", T("Verified at __________ on __________ that the contents of this application are true and correct to the best of my knowledge and belief and nothing has been concealed.", "تصدیق کی جاتی ہے کہ اس درخواست کے مندرجات میرے علم اور یقین کے مطابق درست ہیں اور کچھ چھپایا نہیں گیا۔")]); }
  I.push(["sp"]);
  const sg = [T("Applicant's Signature: __________", "درخواست گزار کے دستخط: __________"), T("Contact No.: __________", "رابطہ نمبر: __________")];
  if (a.dateplace.trim()) sg.push(T("Date: ", "تاریخ: ") + a.dateplace.trim());
  I.push(["sig", sg]);
  return I;
}
function acItems() {
  const a = APP.ac, t = APP.type, ur = APP.lang === "ur", T = (e, u) => ur ? u : e;
  if (t.catKey === "gen" && ["g_aff","g_notice","g_reply_notice","g_undertake","g_poa"].indexOf(t.tid) > -1) return acItemsGen();
  if (t.catKey === "police" && t.forum !== "court") return acItemsPolice();
  const I = [], cs = AC_CS[t.catKey] || AC_CS.gen;
  const ph = (s, d) => (s || "").trim() || d;
  I.push(["c", ph(a.court, T("IN THE ____________ COURT", "____________ عدالت میں")).toUpperCase(), 1]);
  if (a.caseNo.trim()) I.push(["r", T("Case / FIR / Suit No.: ", "مقدمہ نمبر: ") + a.caseNo.trim()]);
  const A = a.parties.filter(p => p.side === "a"), R = a.parties.filter(p => p.side === "r");
  const lbl = (ps) => { const rs = [...new Set(ps.map(p => p.role))], r = rs.length === 1 ? rs[0] : (ps[0].side === "a" ? "Applicant" : "Respondent"); return ur ? "..." + (AC_UR[r] || r) : "..." + r + (ps.length > 1 ? "s" : ""); };
  const nm = (p, n, tot) => (tot > 1 ? (n + 1) + ". " : "") + ph(p.name, "__________") + (p.desc ? ", " + p.desc : "");
  if (A.length) I.push(["party", A.map((p, i) => nm(p, i, A.length)), lbl(A)]);
  if (R.length) { I.push(["c", T("VERSUS", "بنام"), 1]); I.push(["party", R.map((p, i) => nm(p, i, R.length)), lbl(R)]); }
  I.push(["sp"]); I.push(["c", acTitle(t, ur), 1, "u"]);
  if (t.basis && t.basis !== "—") I.push(["c", T("UNDER " + a.basis.toUpperCase(), "زیر " + a.basis), 1]);
  I.push(["sp"]); I.push(["h", T("RESPECTFULLY SHEWETH:", "مؤدبانہ گزارش ہے:")]);
  const filled = t.extras.filter(f => (a.extras[f[0]] || "").trim());
  const sh = filled.filter(f => f[3] !== "textarea"), lg = filled.filter(f => f[3] === "textarea");
  if (sh.length) { I.push(["h", T("PARTICULARS", "تفصیلات")]); sh.forEach(f => I.push(["p", (ur ? f[2] : f[1]) + ": " + a.extras[f[0]].trim()])); }
  let n = 1; const facts = acLines(a.facts);
  if (facts.length) { I.push(["h", ur ? cs.f[1] : cs.f[0]]); facts.forEach(f => I.push(["n", n++, f])); }
  lg.forEach(f => { I.push(["h", acHeadFor(f, ur)]); acLines(a.extras[f[0]]).forEach(l => I.push(["n", n++, l])); });
  if (a.basis.trim() && t.basis !== "—") { I.push(["h", T(t.catKey === "const" ? "MAINTAINABILITY AND LEGAL BASIS" : "LEGAL BASIS", t.catKey === "const" ? "قابلِ سماعت ہونا اور قانونی بنیاد" : "قانونی بنیاد")]); I.push(["n", n++, T("That this is filed under " + a.basis.trim().replace(/\.$/, "") + ".", "یہ درخواست زیر " + a.basis.trim().replace(/۔$/, "") + " دائر کی جاتی ہے۔")]); }
  const gr = acLines(a.grounds), gh = AC_TH[t.tid];
  if (gr.length) { I.push(["h", gh ? (ur ? gh[1] : gh[0]) : T("GROUNDS", "بنیادات")]); gr.forEach((g, i) => I.push(["n", (ur ? AC_LET_UR : AC_LET_EN)[i] || (i + 1), g])); }
  I.push(["h", T("PRAYER", "استدعا")]); I.push(["p", ur ? cs.prU : cs.pr]);
  acLines(a.prayer).forEach((x, i) => I.push(["n", "(" + (ur ? AC_LET_UR : AC_LET_EN.map(c => c.toLowerCase()))[i] + ")", x]));
  const an = acLines(a.annex);
  if (an.length) { I.push(["h", T("ANNEXURES", "منسلکات")]); an.forEach((x, i) => I.push(["p", T("Annexure-", "ضمیمہ-") + (ur ? AC_LET_UR : AC_LET_EN)[i] + ": " + x])); }
  I.push(["sp"]);
  const sg = [(A[0] ? (ur ? (AC_UR[A[0].role] || A[0].role) : A[0].role) : T("Applicant", "درخواست گزار")), T("Through Counsel", "بذریعہ وکیل")].concat(acLines(a.counsel));
  if (a.dateplace.trim()) sg.push("", T("Date / Place: ", "تاریخ و مقام: ") + a.dateplace.trim());
  I.push(["sig", sg]);
  if (["civil", "family", "const"].indexOf(t.catKey) > -1) { I.push(["h", T("VERIFICATION", "تصدیق")]); I.push(["p", T("Verified on oath at ________ on this ____ day of ________ 20__ that the contents of paras 1 to " + (n - 1) + " are true and correct to the best of my knowledge and belief and nothing has been concealed.", "تصدیق کی جاتی ہے کہ پیرا 1 تا " + (n - 1) + " کے مندرجات میرے علم اور یقین کے مطابق درست ہیں اور کچھ چھپایا نہیں گیا۔")]); I.push(["sig", [T("DEPONENT", "حلف دہندہ")]]); }
  else if (t.requires_affidavit) { I.push(["h", T("AFFIDAVIT", "حلف نامہ")]); I.push(["p", T("An affidavit in support of this application is attached.", "اس درخواست کی تائید میں حلف نامہ منسلک ہے۔")]); }
  return I;
}
function acText() {
  return acItems().map(it => {
    if (it[0] === "party") return it[1].join("\n") + "\n" + it[2];
    if (it[0] === "n") return it[1] + (/^\(/.test(String(it[1])) ? " " : ". ") + it[2];
    if (it[0] === "sig") return it[1].join("\n");
    if (it[0] === "sp") return "";
    if (it[0] === "h") return "\n" + it[1];
    return it[1];
  }).join("\n");
}
const WORD_HEAD_STYLE = `
  <!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->
  <style>
    @page{size:A4;margin:1in}
    body{margin:0}
    h1.jc-doc-title{mso-style-name:"Heading 1";mso-style-link:"Heading 1 Char";text-align:center;font-weight:bold;text-decoration:underline;font-size:14pt;margin:4px 0 10px}
    h2.jc-doc-head{mso-style-name:"Heading 2";mso-style-link:"Heading 2 Char";font-weight:bold;text-decoration:underline;font-size:12pt;margin:14px 0 4px}
  </style>`;
function acHTML() {
  const ur = APP.lang === "ur", e = esc;
  const font = ur ? "'Noto Nastaliq Urdu','Jameel Noori Nastaleeq','Times New Roman',serif" : "'Times New Roman',Times,serif";
  const base = `font-family:${font};font-size:${ur ? 13 : 12}pt;line-height:${ur ? 2.1 : 1.6}`;
  const body = acItems().map(it => {
    switch (it[0]) {
      case "c": return it[3] ? `<h2 class="jc-doc-title" style="font-family:${font}">${e(it[1])}</h2>` : `<p style="text-align:center;font-weight:${it[2] ? "bold" : "normal"};margin:4px 0">${e(it[1])}</p>`;
      case "r": return `<p style="text-align:${ur ? "left" : "right"};margin:4px 0">${e(it[1])}</p>`;
      case "party": return `<table style="width:100%;border-collapse:collapse;margin:6px 0"><tr><td style="width:62%;vertical-align:top">${it[1].map(x => e(x)).join("<br>")}</td><td style="vertical-align:bottom;text-align:${ur ? "left" : "right"};font-weight:bold">${e(it[2])}</td></tr></table>`;
      case "h": return `<h2 class="jc-doc-head" style="font-family:${font}">${e(it[1])}</h2>`;
      case "n": return `<table style="width:100%;border-collapse:collapse;margin:3px 0"><tr><td style="width:7%;vertical-align:top">${e(String(it[1]))}${/^\d+$/.test(String(it[1])) ? "." : ""}</td><td style="text-align:justify">${e(it[2])}</td></tr></table>`;
      case "sp": return "<p style='margin:6px 0'>&nbsp;</p>";
      case "sig": return `<div style="margin-top:20px;text-align:${ur ? "left" : "right"}">${it[1].map(x => x ? `<div style="font-weight:${it[1].indexOf(x) < 2 ? "bold" : "normal"}">${e(x)}</div>` : "<br>").join("")}</div>`;
      default: return `<p style="text-align:justify;margin:4px 0">${e(it[1])}</p>`;
    }
  }).join("");
  return `<div dir="${ur ? "rtl" : "ltr"}" style="${base}">${body}</div>`;
}
// Reads the live, possibly-hand-edited draft box when present (so manual formatting —
// bold, highlight, alignment, bullets — survives into Word/Print export), and only falls
// back to a fresh acHTML() render when the box isn't on screen (e.g. exporting right after
// "Generate" before the draft panel has painted).
function acCurrentHTML() { const live = document.getElementById("app-static-editable"); return live ? live.innerHTML : acHTML(); }
function acFullDoc() { return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(APP.type.name)}</title>${WORD_HEAD_STYLE}</head><body>${acCurrentHTML()}</body></html>`; }
function acExportWord() {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + acFullDoc()], { type: "application/msword" })); a.download = APP.type.name.replace(/[^\w\- ]+/g, "") + ".doc"; a.click();
}
function acPrint() { const w = window.open("", "_blank"); if (!w) { toast("Allow pop-ups to print / save as PDF.", true); return; } w.document.write(acFullDoc()); w.document.close(); w.focus(); setTimeout(() => w.print(), 400); }
function acRefresh() {
  const box = $("#app-paragraphs"); if (!box || !APP.type || !APP.type.static || $("#block-app-draft").style.display === "none") return;
  const toolrow = $("#app-static-toolrow"); if (toolrow) toolrow.style.display = "";
  // Same manual-edit lock as Drafting Studio's Live Preview: once the lawyer has typed,
  // pasted or formatted directly in the draft, stop silently overwriting it on every field
  // change — only the explicit "Regenerate from fields" button rebuilds it after that.
  if (APP.previewManuallyEdited) return;
  box.innerHTML = `${rtToolbarHtml()}<div class="ac-paper rt-editable" contenteditable="true" dir="auto" id="app-static-editable">${acHTML()}</div>`;
}
function acGenerate() {
  const msg = $("#app-gen-msg"); msg.textContent = ""; const a = APP.ac, miss = [];
  if (!a.court.trim()) miss.push("Court"); if (!a.parties.some(p => p.side === "a" && p.name.trim())) miss.push("Applicant name"); if (!a.parties.some(p => p.side === "r" && p.name.trim())) miss.push("Respondent name");
  APP.type.extras.forEach(f => { if (f[4] && !(a.extras[f[0]] || "").trim()) miss.push(f[1]); });
  if (!acLines(a.facts).length) miss.push("Facts"); if (!acLines(a.prayer).length) miss.push("Prayer");
  if (miss.length) { msg.style.color = "var(--danger)"; msg.textContent = "Missing: " + miss.join(", "); return; }
  APP.lang = $("#app-lang").value; $("#app-view-toggle").style.display = "none"; $("#app-code-view").style.display = "none"; $("#app-paragraphs").style.display = "";
  $("#block-app-draft").style.display = ""; acRefresh(); acSteps();
  msg.style.color = "var(--ok)"; msg.textContent = "Draft generated below — review every line before filing.";
  $("#app-docs-note").innerHTML = `<div class="lawyer-warn"><span>Legal provisions shown are proposed references — verify every section, rule and court practice before filing. Draft is not legal advice.</span></div>`;
  $("#app-remedy-note").innerHTML = APP.type.next_remedy_text ? `<div class="lawyer-warn"><span>${esc(APP.type.next_remedy_text)}</span></div>` : "";
}
document.addEventListener("input", (e) => {
  const t = e.target; if (!APP.ac || !APP.type || !APP.type.static || !t.closest("#app-facts-form")) return;
  if (t.dataset.ac) APP.ac[t.dataset.ac] = t.value; else if (t.dataset.acx) APP.ac.extras[t.dataset.acx] = t.value; else if (t.dataset.acp) APP.ac.parties[+t.dataset.i][t.dataset.acp] = t.value; else return;
  acRefresh();
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "app-lang") { APP.lang = t.value; acRefresh(); }
  else if (APP.ac && APP.type && APP.type.static && t.dataset && t.dataset.acp) { APP.ac.parties[+t.dataset.i][t.dataset.acp] = t.value; acRefresh(); }
});
document.addEventListener("click", (e) => {
  if (!APP.ac || !APP.type || !APP.type.static) return;
  if (e.target.closest("[data-act='ac-add-party']")) { APP.ac.parties.push({ side: "r", role: "Respondent", name: "", desc: "" }); acRenderBuilder(); acRefresh(); }
  const d = e.target.closest("[data-acp-del]"); if (d) { APP.ac.parties.splice(+d.dataset.acpDel, 1); acRenderBuilder(); acRefresh(); }
});

const APP = { ac: null, lang: "en", static: false, dept: null, type: null, fields: [], templates: [], facts: {}, sessionId: null, paragraphs: [], previewManuallyEdited: false };
let appReady = false;
let appSessionsListVisible = false;

let appDeptSelect = null, appTypeSelect = null;
async function initApplications() {
  await ensureACCats();
  acSteps(); acRenderCats();
  if (appReady) return; appReady = true;
  appDeptSelect = makeSelect("app-dept-input", {
    placeholder: "Select department / category…",
    fetchItems: async () => {
      const { data } = await supabase.from("v_application_departments").select("id,name_resolved,name_urdu_resolved").order("sort_order");
      const cats = Object.keys(AC_CATS).map(k => ({ id: "cat:" + k, label: AC_CATS[k].label }));
      return cats.concat((data || []).map(d => ({ id: d.id, label: d.name_resolved + (d.name_urdu_resolved ? " — " + d.name_urdu_resolved : "") })));
    },
    onSelect: (item) => appPickDept(item)
  });
}
function dsSetupAppTypesForDept() {
  appTypeSelect = makeSelect("app-type-input", {
    placeholder: "Select application type…",
    fetchItems: async () => {
      if (APP.static) { const k = String(APP.dept.id).slice(4); return AC_CATS[k].types.map(t => ({ id: "st:" + k + ":" + t.id, label: t.name + " — " + t.ur })); }
      const { data } = await supabase.from("v_application_types").select("id,name_resolved,name_urdu_resolved").eq("department_id", APP.dept.id).order("sort_order");
      return (data || []).map(t => ({ id: t.id, label: t.name_resolved + (t.name_urdu_resolved ? " — " + t.name_urdu_resolved : "") }));
    },
    onSelect: async (item) => {
      if (String(item.id).startsWith("st:")) { const [, k, tid] = item.id.split(":"); appLoadStatic(k, tid); } else await appLoadType(item.id); }
  });
  return appTypeSelect.ready;
}

function acSteps() {
  const box = document.getElementById("ac-steps"); if (!box) return;
  const draftOn = $("#block-app-draft") && $("#block-app-draft").style.display !== "none";
  const st = [["Category", "زمرہ", !!APP.dept], ["Application", "درخواست", !!APP.type], ["Details", "تفصیل", !!APP.type && draftOn], ["Review & export", "جائزہ", false]];
  let cur = st.findIndex((x, i) => i < 3 && !x[2]); if (cur < 0) cur = 3;
  box.innerHTML = st.map((x, i) => `<div class="ac-step ${i < cur ? "done" : i === cur ? "cur" : ""}"><span class="ac-dot">${i < cur ? "✓" : i + 1}</span><span>${x[0]}<small>${x[1]}</small></span></div>`).join("");
}
function acSel() {
  document.querySelectorAll("[data-acat]").forEach(b => b?.classList?.toggle("sel", !!APP.dept && b.dataset.acat === String(APP.dept.id)));
  document.querySelectorAll("[data-atype]").forEach(b => b?.classList?.toggle("sel", !!APP.type && b.dataset.atype === String(APP.type.id)));
}
const AC_ICONS = { crim: "⚖️", civil: "📜", family: "🏠", const: "🏛️", gen: "🗂️", police: "🚓", jail: "🔒", wapda: "💡" };
function acCatCard(c) {
  return `<button type="button" class="ac-cat" data-acat="${c.id}" data-label="${esc(c.en)}"><span class="ac-cat-ic">${c.icon}</span><b>${esc(c.en)}</b><span>${esc(c.ur)}</span>${c.n ? `<small>${c.n} application${c.n > 1 ? "s" : ""}</small>` : `<small>Department letters</small>`}</button>`;
}
async function acRenderCats() {
  const box = $("#ac-cats"); if (!box) return;
  box.style.display = "block";
  const cats = Object.keys(AC_CATS).map(k => { const l = AC_CATS[k].label.split(" — "); return { id: "cat:" + k, en: l[0], ur: l[1] || "", n: AC_CATS[k].types.length, icon: AC_ICONS[k] || "📁" }; });
  let deps = []; try { const { data } = await supabase.from("v_application_departments").select("id,name_resolved,name_urdu_resolved").order("sort_order"); deps = (data || []).map(d => ({ id: d.id, en: d.name_resolved, ur: d.name_urdu_resolved || "", n: null, icon: "🏢" })); } catch (_) {}
  box.innerHTML = `<div class="ac-group-label">Core practice areas</div><div class="ac-cats">${cats.map(acCatCard).join("")}</div>`
    + (deps.length ? `<div class="ac-group-label">Departments</div><div class="ac-cats">${deps.map(acCatCard).join("")}</div>` : "");
  acSel();
}
async function acRenderTypes() {
  const box = $("#ac-types"); if (!box || !APP.dept) return; box.innerHTML = "";
  if (APP.static) { const k = String(APP.dept.id).slice(4); box.innerHTML = AC_CATS[k].types.map(t => `<button type="button" class="ac-chip" data-atype="st:${k}:${t.id}">${esc(t.name)}<i>${esc(t.ur)}</i></button>`).join(""); }
  else { const { data } = await supabase.from("v_application_types").select("id,name_resolved,name_urdu_resolved").eq("department_id", APP.dept.id).order("sort_order"); box.innerHTML = (data || []).map(t => `<button type="button" class="ac-chip" data-atype="${t.id}">${esc(t.name_resolved)}<i>${esc(t.name_urdu_resolved || "")}</i></button>`).join(""); }
  acSel();
}
async function appPickDept(item) {
  APP.dept = item; APP.static = String(item.id).startsWith("cat:"); APP.type = null;
  $("#block-app-type").style.display = ""; $("#block-app-facts").style.display = "none"; $("#block-app-generate").style.display = "none"; $("#block-app-draft").style.display = "none";
  $("#app-type-meta").innerHTML = "";
  await dsSetupAppTypesForDept(); // options must exist before the select below can be set to a value
  $("#app-type-input").value = "";
  if (appDeptSelect) await appDeptSelect.ready;
  $("#app-dept-input").value = String(item.id);
  acRenderTypes(); acSteps(); acSel();
  const bt = $("#block-app-type"); if (bt && bt.scrollIntoView) bt.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
document.addEventListener("click", async (e) => {
  const c = e.target.closest("[data-acat]"); if (c) { await appPickDept({ id: c.dataset.acat, label: c.dataset.label }); return; }
  const t = e.target.closest("[data-atype]"); if (!t) return;
  $("#app-type-input").value = t.dataset.atype;
  if (t.dataset.atype.startsWith("st:")) { const [, k, tid] = t.dataset.atype.split(":"); appLoadStatic(k, tid); } else await appLoadType(t.dataset.atype);
});
function appLoadStatic(k, tid) {
  const t = acBuildType(k, tid); acInit(t); APP.type = t; APP.facts = {}; APP.fields = t.fields; APP.templates = t.templates; APP.sessionId = null;
  APP.previewManuallyEdited = false; const editNote = $("#app-preview-edit-note"); if (editNote) editNote.style.display = "none";
  $("#app-type-meta").innerHTML = `<div class="card" style="padding:12px 14px;font-size:13px"><div style="margin-bottom:4px"><strong>Purpose:</strong> ${esc(t.purpose_text)}</div><div style="margin-bottom:4px"><strong>Who may apply:</strong> ${esc(t.entitled_applicants)}</div><div style="margin-bottom:4px"><strong>Applicable law:</strong> ${esc(t.applicable_law)}</div>${t.requires_affidavit ? '<div style="color:var(--warn)">Requires affidavit.</div>' : ""}</div>`;
  renderAppFactsForm(); $("#block-app-facts").style.display = ""; $("#block-app-generate").style.display = ""; $("#block-app-draft").style.display = "none"; acSteps(); acSel(); { const f = $("#app-facts-form"); if (f && f.scrollIntoView) f.scrollIntoView({ behavior: "smooth", block: "start" }); }
}
async function appLoadType(typeId) {
  const { data: t, error } = await supabase.from("application_types").select("*").eq("id", typeId).single();
  if (error) { toast(jcErrMsg(error), true); return; }
  APP.type = t; APP.facts = {}; { const tg = $("#app-view-toggle"); if (tg) tg.style.display = ""; }
  const [{ data: fields }, { data: templates }] = await Promise.all([
    supabase.from("application_fact_fields").select("*").eq("application_type_id", typeId).order("sort_order"),
    supabase.from("application_paragraph_templates").select("*").eq("application_type_id", typeId).order("paragraph_order")
  ]);
  APP.fields = fields || []; APP.templates = templates || [];
  $("#app-type-meta").innerHTML = `
    <div class="card" style="padding:12px 14px;font-size:13px">
      <div style="margin-bottom:4px"><strong>Purpose:</strong> ${esc(t.purpose_text || "—")}</div>
      <div style="margin-bottom:4px"><strong>Who may apply:</strong> ${esc(t.entitled_applicants || "—")}</div>
      <div style="margin-bottom:4px"><strong>Applicable law:</strong> ${esc(t.applicable_law || "—")}</div>
      ${t.requires_affidavit ? '<div style="color:var(--warn)">Requires affidavit.</div>' : ""}
      ${t.requires_verification ? '<div style="color:var(--warn)">Requires verification.</div>' : ""}
    </div>`;
  renderAppFactsForm();
  $("#block-app-facts").style.display = ""; $("#block-app-generate").style.display = "";
  $("#block-app-draft").style.display = "none"; acSteps(); acSel();
}
function renderAppFactsForm() {
  if (APP.type && APP.type.static) { acRenderBuilder(); return; }
  const box = $("#app-facts-form");
  box.innerHTML = APP.fields.map(f => {
    const id = "af-" + f.field_key;
    const label = (f.label_ur ? f.label_ur + " — " : "") + f.label_en + (f.is_required ? " *" : "");
    const el = f.field_type === "textarea"
      ? `<textarea class="input" id="${id}" data-mic="1" rows="2" placeholder="${esc(f.help_text || "")}"></textarea>`
      : `<input class="input" id="${id}" type="${f.field_type === 'date' ? 'date' : 'text'}" placeholder="${esc(f.help_text || "")}">`;
    return `<div class="field-group"><label class="field-label">${esc(label)}</label>${el}</div>`;
  }).join("");
  attachMicButtons(box);
}
function appFillTemplate(tpl) {
  return (tpl || "").replace(/\{\{(\w+)\}\}/g, (_, k) => APP.facts[k] || "__________");
}
function appGenerate() {
  APP.lang = (document.getElementById("app-lang")||{}).value || "en";
  if (APP.type && APP.type.static) { acGenerate(); return; }
  const msg = $("#app-gen-msg"); msg.textContent = "";
  const missing = [];
  APP.facts = {};
  APP.fields.forEach(f => {
    const v = (document.getElementById("af-" + f.field_key)?.value || "").trim();
    if (f.is_required && !v) missing.push(f.label_en);
    APP.facts[f.field_key] = v;
  });
  if (missing.length) { msg.style.color = "var(--danger)"; msg.textContent = "Missing required facts: " + missing.join(", "); return; }
  const fill = appFillTemplate;
  APP.paragraphs = APP.templates.map(t => ({ order: t.paragraph_order, role: t.paragraph_role, text: fill(t.template_text), editable: t.is_editable }));
  appSetView("preview");
  const toolrow = $("#app-static-toolrow"); if (toolrow) toolrow.style.display = "none"; // per-paragraph textareas are already freely editable; the Word-upload/regenerate toolbar is for the single rich-text draft box (static types)
  renderAppParagraphs();
  msg.style.color = "var(--ok)"; msg.textContent = "Draft generated below.";
  $("#block-app-draft").style.display = ""; acSteps();
  const docs = (APP.type.required_documents || []);
  $("#app-docs-note").innerHTML = docs.length ? `<div class="vbadge" style="display:block;white-space:normal">Required documents: ${docs.map(esc).join("، ")}</div>` : "";
  $("#app-remedy-note").innerHTML = APP.type.next_remedy_text ? `<div class="lawyer-warn"><span>${esc(APP.type.next_remedy_text)}</span></div>` : "";
}
let appViewMode = "preview";
function renderAppParagraphs() {
  const box = $("#app-paragraphs");
  box.innerHTML = APP.paragraphs.map((p, i) => `
    <div class="field-group">
      <label class="field-label">${esc(p.role)} #${p.order}</label>
      <textarea class="input" rows="3" data-app-para="${i}" ${p.editable ? "" : "readonly"} style="font-family:'Noto Nastaliq Urdu',var(--font-ui);direction:${(APP.type && APP.type.static && APP.lang === "en") ? "ltr" : "rtl"}">${esc(p.text)}</textarea>
    </div>`).join("");
  box.querySelectorAll("[data-app-para]").forEach(ta => ta.addEventListener("input", (e) => { APP.paragraphs[+e.target.dataset.appPara].text = e.target.value; if (appViewMode === "code") appRefreshCodeView(); }));
  if (appViewMode === "code") appRefreshCodeView();
}
function appRefreshCodeView() { const el = $("#app-code-text"); if (el) el.value = appAssembleFullText(); }
function appSetView(view) {
  appViewMode = view;
  $("#app-paragraphs").style.display = view === "preview" ? "" : "none";
  $("#app-code-view").style.display = view === "code" ? "" : "none";
  $("#app-view-toggle").querySelectorAll("button").forEach(b => b?.classList?.toggle("active", b.dataset.appView === view));
  if (view === "code") appRefreshCodeView();
}
function appAssembleFullText() {
  if (!APP.type) return "";
  if (APP.type.static) return acText();
  const lines = [];
  if (APP.type.opening_wording_template) lines.push(appFillTemplate(APP.type.opening_wording_template));
  if (APP.type.subject_line_template) lines.push("", "موضوع: " + appFillTemplate(APP.type.subject_line_template));
  lines.push("");
  let n = 1;
  APP.paragraphs.forEach(p => {
    if (p.role === "prayer") return;
    lines.push(n + "۔ " + p.text); n++;
  });
  const prayer = APP.paragraphs.find(p => p.role === "prayer");
  if (prayer) lines.push("", "استدعا:", prayer.text);
  if ((APP.type.required_documents || []).length) lines.push("", "منسلکات: " + APP.type.required_documents.join("، "));
  return lines.join("\n");
}
async function appCopyDraft() {
  const msg = $("#app-save-msg");
  const text = appAssembleFullText();
  if (!text.trim()) { msg.style.color = "var(--danger)"; msg.textContent = "Generate the draft first."; return; }
  try {
    await navigator.clipboard.writeText(text);
    toast("Draft copied to clipboard.");
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Draft copied to clipboard."); }
    catch (e) { msg.style.color = "var(--danger)"; msg.textContent = "Could not copy — select and copy manually."; }
    document.body.removeChild(ta);
  }
}
async function appSaveSession() {
  const msg = $("#app-save-msg"); msg.textContent = "";
  if (!APP.type) { msg.textContent = "Select an application type first."; return; }
  const payload = APP.type.static
    ? { static_type_key: String(APP.type.id), facts: APP.facts, paragraphs: APP.paragraphs, status: "draft" }
    : { application_type_id: APP.type.id, facts: APP.facts, paragraphs: APP.paragraphs, status: "draft" };
  let r;
  if (APP.sessionId) r = await supabase.from("application_drafting_sessions").update(payload).eq("id", APP.sessionId);
  else { r = await supabase.from("application_drafting_sessions").insert(payload).select("id").single(); if (!r.error) APP.sessionId = r.data.id; }
  if (r.error) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(r.error); return; }
  msg.style.color = "var(--ok)"; msg.textContent = "Saved."; toast("Application draft saved.");
  if (appSessionsListVisible) appLoadSessionsList();
}
async function appLoadSessionsList() {
  const box = $("#app-sessions-list"); box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const { data, error } = await supabase.from("application_drafting_sessions")
    .select("id,status,created_at,application_type_id,static_type_key")
    .order("created_at", { ascending: false });
  if (error) { box.innerHTML = dim("Cannot load: " + jcErrMsg(error)); return; }
  // Resolved type names come from v_application_types (legal_content_variant,
  // falling back to the old name column) via a second bulk lookup, since
  // PostgREST's embed syntax always targets the real FK table (application_types),
  // not a view, so it can't be swapped inline — see phase-4 follow-up notes.
  const typeIds = [...new Set(data.map(s => s.application_type_id).filter(Boolean))];
  let typeNameById = {};
  if (typeIds.length) {
    const { data: types } = await supabase.from("v_application_types").select("id,name_resolved").in("id", typeIds);
    (types || []).forEach(t => { typeNameById[t.id] = t.name_resolved; });
  }
  // Static-catalogue rows resolve their name from AC_CATS (category/template templates
  // loaded via ensureACCats) instead, keyed by the "st:<catKey>:<templateId>" string.
  const staticKeys = [...new Set(data.map(s => s.static_type_key).filter(Boolean))];
  if (staticKeys.length) await ensureACCats();
  const staticName = (key) => {
    const [, k, tid] = String(key).split(":");
    const t = AC_CATS[k]?.types.find(x => x.id === tid);
    return t ? t.name : "—";
  };
  const nameFor = (s) => s.static_type_key ? staticName(s.static_type_key) : (typeNameById[s.application_type_id] || "—");
  box.innerHTML = data.length ? `<div class="table-scroll"><table class="dtable"><thead><tr><th>Type</th><th>Status</th><th>Created</th><th></th></tr></thead><tbody>` +
    data.map(s => `<tr><td>${esc(nameFor(s))}</td><td>${esc(s.status)}</td><td>${fmtDate((s.created_at||"").slice(0,10))}</td>
      <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" data-app-open="${s.id}">Open</button> <button class="btn btn-ghost btn-sm" data-app-del="${s.id}">Delete</button></td></tr>`).join("") +
    `</tbody></table></div>` : `<div class="empty-box">No saved applications yet.</div>`;
}
async function appOpenSession(id) {
  const { data: s, error } = await supabase.from("application_drafting_sessions").select("*").eq("id", id).single();
  if (error) { toast(jcErrMsg(error), true); return; }
  APP.sessionId = s.id;
  if (s.static_type_key) { await appOpenStaticSession(s); return; }
  const { data: t } = await supabase.from("application_types").select("*").eq("id", s.application_type_id).single();
  if (!t) { toast("That application type could not be found.", true); return; }
  // Same reason as appLoadSessionsList: fetch the resolved department name as
  // its own small lookup against the view, rather than an embed (which can
  // only target the real application_departments table, not v_application_departments).
  const { data: dept } = await supabase.from("v_application_departments").select("id,name_resolved").eq("id", t.department_id).single();
  APP.dept = { id: t.department_id, label: dept ? dept.name_resolved : "" };
  await dsSetupAppTypesForDept(); // populate the type <select>'s options for this department first
  if (appDeptSelect) await appDeptSelect.ready;
  $("#app-dept-input").value = String(APP.dept.id);
  $("#block-app-type").style.display = "";
  await appLoadType(t.id);
  $("#app-type-input").value = String(t.id);
  APP.facts = s.facts || {};
  APP.fields.forEach(f => { const el = document.getElementById("af-" + f.field_key); if (el) el.value = APP.facts[f.field_key] || ""; });
  APP.paragraphs = s.paragraphs || [];
  renderAppParagraphs();
  $("#block-app-draft").style.display = "";
  toast("Application draft loaded.");
  if (appSessionsListVisible) appLoadSessionsList();
}
async function appOpenStaticSession(s) {
  const [, k, tid] = String(s.static_type_key).split(":");
  await ensureACCats();
  const cat = AC_CATS[k];
  if (!cat) { toast("That application category could not be found.", true); return; }
  await appPickDept({ id: "cat:" + k, label: cat.label });
  appLoadStatic(k, tid);
  $("#app-type-input").value = s.static_type_key;
  APP.sessionId = s.id;
  APP.facts = s.facts || {};
  APP.fields.forEach(f => { const el = document.getElementById("af-" + f.field_key); if (el) el.value = APP.facts[f.field_key] || ""; });
  APP.paragraphs = s.paragraphs || [];
  renderAppParagraphs();
  $("#block-app-draft").style.display = "";
  toast("Application draft loaded.");
  if (appSessionsListVisible) appLoadSessionsList();
}
async function appDeleteSession(id) {
  if (!(await confirmModal("Delete this application draft?", "This permanently removes the saved draft. This cannot be undone."))) return;
  const r = await supabase.from("application_drafting_sessions").delete().eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  toast("Application draft deleted.");
  if (APP.sessionId === id) { APP.sessionId = null; APP.paragraphs = []; renderAppParagraphs(); }
  appLoadSessionsList();
}
function appResetState() {
  APP.dept = null; APP.type = null; APP.fields = []; APP.templates = []; APP.facts = {}; APP.sessionId = null; APP.paragraphs = [];
  $("#app-dept-input").value = ""; $("#app-type-input").value = ""; $("#app-type-meta").innerHTML = "";
  $("#block-app-type").style.display = "none"; $("#block-app-facts").style.display = "none";
  $("#block-app-generate").style.display = "none"; $("#block-app-draft").style.display = "none";
  APP.static = false; { const ty = $("#ac-types"); if (ty) ty.innerHTML = ""; } acSteps(); acSel();
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act],[data-app-open],[data-app-del],[data-app-view]"); if (!b) return;
  const d = b.dataset;
  if (d.act === "app-generate") appGenerate();
  else if (d.act === "app-save") await appSaveSession();
  else if (d.act === "app-copy") await appCopyDraft();
  else if (d.act === "app-new-draft") appResetState();
  else if (d.act === "app-word") appExportWord();
  else if (d.act === "app-print") appPrint();
  else if (d.act === "app-toggle-sessions") { appSessionsListVisible = !appSessionsListVisible; const box = $("#app-sessions-list"); box.style.display = appSessionsListVisible ? "" : "none"; if (appSessionsListVisible) appLoadSessionsList(); }
  else if (d.appOpen) await appOpenSession(d.appOpen);
  else if (d.appDel) await appDeleteSession(d.appDel);
  else if (d.appView) appSetView(d.appView);
});

// ======== Moot Court Memorial (prototype + Supabase persistence) ========
// Moved to /scripts/moot-court.js (its own <script type="module">, imported here
// for the 7 functions the router/click-dispatcher below still call by name).
// MOVED: Legal Library (fully Supabase-backed) -> scripts/legal-library.js (see import below)
initLibraryReaderModal();
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const d = b.dataset;
  if (d.act === "moot-generate") mootGenerate();
  else if (d.act === "moot-copy") await mootCopy();
  else if (d.act === "moot-save") await mootSaveSession();
  else if (d.act === "moot-toggle-sessions") await mootToggleSessionsList();
  else if (d.act === "moot-party-add") { MOOT.parties.push({ role: "Petitioner", name: "", desc: "" }); renderMootParties(); }
  else if (d.act === "moot-abbrev-add") { MOOT.abbrevs.push({ abbr: "", meaning: "" }); renderMootAbbrevs(); }
  else if (d.act === "moot-authority-add") { MOOT.authorities.push({ category: AUTHORITY_CATEGORIES[0], text: "" }); renderMootAuthorities(); }
  else if (d.act === "moot-jur-add") { MOOT.jurisdiction.push(""); renderMootList("jurisdiction"); }
  else if (d.act === "moot-fact-add") { MOOT.facts.push(""); renderMootList("facts"); }
  else if (d.act === "moot-counter-add") { MOOT.counters.push(""); renderMootList("counters"); }
  else if (d.act === "moot-prayer-add") { MOOT.prayer.push(""); renderMootList("prayer"); }
  else if (d.act === "moot-issue-add") { MOOT.issues.push({ title: "Issue " + (MOOT.issues.length+1) + ": ", summary: "", subpoints: [{heading:"A. ",body:""}], conclusion: "" }); renderMootIssues(); }
});
document.addEventListener("click", async (e) => {
  const openBtn = e.target.closest("[data-moot-open-session]");
  if (openBtn) { await mootOpenSession(openBtn.dataset.mootOpenSession); return; }
  const delBtn = e.target.closest("[data-moot-del-session]");
  if (delBtn) { await mootDeleteSession(delBtn.dataset.mootDelSession); return; }
});
$("#moot-writ")?.addEventListener?.("change", (e) => { MOOT.writ = e.target.value; });
document.addEventListener("change", (e) => { if (e.target.id === "moot-writ") MOOT.writ = e.target.value; });

let __realtimeStarted = false;
sb.auth.onAuthStateChange(async (event, s) => {
  session = s;
  await jcLoadProfileCompletion();
  if (event === "PASSWORD_RECOVERY") {
    jcRecoveryActive = true;
    if (location.pathname !== "/login") history.replaceState({}, "", "/login?mode=recovery");
    route();
  }
  if (event === "SIGNED_IN") route(); // covers the OAuth redirect round-trip landing here with a fresh session
  if (s && !__realtimeStarted) { __realtimeStarted = true; initRealtimeSync(); }
});
window.addEventListener("hashchange", route);
window.addEventListener("popstate", route);
window.addEventListener("hashchange", jcMountVisibleAuthCaptcha);
window.addEventListener("popstate", jcMountVisibleAuthCaptcha);
applyPublicSiteSettings();
sb.auth.getSession().then(async ({ data }) => { session = data.session; await jcLoadProfileCompletion(); if (session && !__realtimeStarted) { __realtimeStarted = true; initRealtimeSync(); } route(); jcMountVisibleAuthCaptcha(); });

// This is an ES module, so functions are not automatically attached to `window`.
// Keep the OAuth handler available for existing integrations; auth-card controls use delegation.
window.signInWithProvider = signInWithProvider;
window.signInWithGoogle = () => signInWithProvider("google");
window.jcGalleryAdd = jcGalleryAdd;
window.jcGalleryRemove = jcGalleryRemove;
window.jcGallerySelect = jcGallerySelect;
window.applyPublicSiteSettings = applyPublicSiteSettings; // called from toggleTheme() in the classic <script> block
// --- Fix: the functions below are called from classic <script> blocks and/or inline
// onclick="" attributes in the HTML (both run in plain window/global scope), but they
// are declared inside this module script, which has its own private scope. Without
// exposing them on window, calling them throws "X is not defined" at runtime — this is
// exactly what caused "setPanel is not defined" (notification click handler, a classic
// <script>, calling the module-scoped setPanel) and the cascading failures after it.
window.setPanel = setPanel;
window.openCase = openCase;
window.aptEditTemplate = aptEditTemplate;
window.aptToggleActive = aptToggleActive;
window.jcToggleLectureList = jcToggleLectureList;
window.jcMarkLectureWatched = jcMarkLectureWatched;
window.jcToggleQuizList = jcToggleQuizList;
window.jcTakeQuiz = jcTakeQuiz;
window.jcStartQuizQuestions = jcStartQuizQuestions;
window.jcSubmitQuiz = jcSubmitQuiz;
window.jcRefreshQuizList = jcRefreshQuizList;
window.loadMyCourses = loadMyCourses;
window.jcEnroll = jcEnroll;
window.jcMarkEnrollmentComplete = jcMarkEnrollmentComplete;
window.jcToggleCourseTimeline = jcToggleCourseTimeline;
window.jcToggleTimelineModule = jcToggleTimelineModule;
window.jcOpenEnrolledCourse = jcOpenEnrolledCourse;
window.jcGoToMyCourse = jcGoToMyCourse;
window.crsOpenCourse = crsOpenCourse;
window.crsToggleCourseStatus = crsToggleCourseStatus;
window.crsAddUnitQuiz = crsAddUnitQuiz;
window.crsAddFinalQuiz = crsAddFinalQuiz;
window.crsManageQuiz = crsManageQuiz;
window.crsAddQuizQuestion = crsAddQuizQuestion;
window.crsAddModule = crsAddModule;
window.crsAddUnit = crsAddUnit;
window.crsAddLecture = crsAddLecture;
window.cbmLoadPayments = cbmLoadPayments;

// --- Fix: Notes Management functions (editor, categories, course-notes hub) are
// all declared inside this module too, and were being called from onclick="" HTML
// attributes without being exposed on window — same class of bug as above, just
// not yet triggered until someone actually clicked a notes-related button.
window.cnhApplyFilters = cnhApplyFilters;
window.cnhDeleteNote = cnhDeleteNote;
window.cnhPublishNote = cnhPublishNote;
window.cnhArchiveNote = cnhArchiveNote;
window.cnhRestoreNote = cnhRestoreNote;
window.cnhOpenCreateChooser = cnhOpenCreateChooser;
window.cnhManageAudience = cnhManageAudience;
window.renderMyNotes = renderMyNotes;
window.cnhSelectChip = cnhSelectChip;
// Personal "My Notes" (Add/Edit/Delete) — same missed-exposure bug as the
// Course Notes Hub functions above; their onclick="" attributes were calling
// module-scoped functions that window never saw.
window.editNote = editNote;
window.deleteNote = deleteNote;
window.saveNote = saveNote;
window.cancelEditNote = cancelEditNote;
window.crsDeleteNote = crsDeleteNote;
window.crsQuickPublish = crsQuickPublish;
window.jcDownloadNoteFile = jcDownloadNoteFile;
window.jcPasswordStrength = jcPasswordStrength;
window.jcReadNote = jcReadNote;
window.jcToggleNotesList = jcToggleNotesList;
window.jcToggleWebinarNotes = jcToggleWebinarNotes;
window.ncAdd = ncAdd;
window.ncClose = ncClose;
window.ncDelete = ncDelete;
window.ncMove = ncMove;
window.ncOpen = ncOpen;
window.ncRename = ncRename;
window.ncSetPerm = ncSetPerm;
window.neClearFieldError = neClearFieldError;
window.neAlign = neAlign;
window.neClose = neClose;
window.neCmd = neCmd;
window.neManualSaveNow = neManualSaveNow;
window.neOpenExisting = neOpenExisting;
window.neOpenNew = neOpenNew;
window.neSetFontSize = neSetFontSize;
window.neSetHeading = neSetHeading;
window.neSetLink = neSetLink;
window.neStartFile = neStartFile;
window.neStartManual = neStartManual;
window.neTogglePublish = neTogglePublish;
window.neUploadFile = neUploadFile;
window.tcnOpenFromCourse = tcnOpenFromCourse;
window.tcnOpenFromWebinar = tcnOpenFromWebinar;
// Student ID card & certificate "Print / Save as PDF" buttons call this via inline
// onclick from every profile's card/certificate view; it was never exposed on
// window, so module scoping caused "jcPrintCard is not defined" everywhere it's used.
window.jcPrintCard = jcPrintCard;


// Report/profile-management search boxes (unrelated to Pakistan Case Law,
// but previously shared a line with its listeners before that code moved
// to scripts/pcl-case-law.js):
document.addEventListener("keydown", e => { if (e.key !== "Enter") return; if (e.target.id === "rep-legal-search") repLoadLegal(true); else if (e.target.id === "rep-student-search") repLoadStudent(true); else if (e.target.id === "pm-search") loadProfileMgmtList(); });

// ======== JLSC account/portal workflow ========
let jlscAdminPortalReady = false;
let jlscAdminApprovedUnits = [];
// Constitution Table 2 order. A null code has no database code yet, so it cannot be assigned.
const jlscCentralDesignations = [
  ["JLSC-01", "National President"], ["JLSC-02", "Senior National Vice President"],
  [null, "National Scoped Vice President"], ["JLSC-03", "National General Secretary"],
  ["JLSC-04", "National Joint Secretary"], ["JLSC-05", "National Finance Secretary"],
  ["JLSC-06", "Membership & Registration Secretary"], ["JLSC-08", "Student Support & Rights Secretary"],
  ["JLSC-09", "Media & Communications Secretary"], ["JLSC-10", "National IT Secretary"],
  [null, "National Audit and Compliance Secretary"],
];
const jlscScopedDesignations = [["SCOPED-PRESIDENT", "Scoped President"], ["SCOPED-SECRETARY", "Scoped Secretary"], ["SCOPED-MEMBER", "Student / Society Member"],
  ["SCOPED-FOUNDER_CHIEF_OFFICER", "Founder and Founding Chief Officer (Seat 1)"],
  ["SCOPED-FOUNDER_OPERATIONS", "Co-Founder — Operations and Governance (Seat 2)"],
  ["SCOPED-FOUNDER_TECHNOLOGY", "Co-Founder — Technology and AI Tools (Seat 3)"],
  ["SCOPED-FOUNDER_LEGAL_EDUCATION", "Co-Founder — Legal Education and Teaching Hub (Seat 4)"],
  ["SCOPED-FOUNDER_FINANCE", "Co-Founder — Finance and Sustainability (Seat 5)"],
  ["SCOPED-FOUNDER_MOOT_EVENTS", "Co-Founder — Moot, Advocacy and Events (Seat 6)"],
  ["SCOPED-FOUNDER_MEDIA_BRAND", "Co-Founder — Media, Brand and Community (Seat 7)"],
  ["SCOPED-FOUNDER_PARTNERSHIPS", "Co-Founder — Partnerships and Institutional Relations (Seat 8)"],
  ["SCOPED-FOUNDER_STUDENT_AFFAIRS", "Co-Founder — Student Affairs, Rights and Welfare (Seat 9)"],
  ["SCOPED-FOUNDER_RESEARCH_COMPLIANCE", "Co-Founder — Research, Publications and Compliance (Seat 10)"]];
function updateJlscAppointmentChoices() {
  const scope = $("#jlsc-admin-scope")?.value || "central";
  const central = scope === "central";
  const unitSelect = $("#jlsc-admin-unit");
  const codeSelect = $("#jlsc-admin-code");
  const titleInput = $("#jlsc-admin-title");
  const units = jlscAdminApprovedUnits.filter(u => central ? u.unit_level === "national" && u.slug === "pakistan" : u.unit_level !== "national");
  const roles = central ? jlscCentralDesignations : jlscScopedDesignations;
  if (unitSelect) unitSelect.innerHTML = `<option value="">${units.length ? "Select approved unit" : central ? "National Council unavailable" : "No approved regional or local units"}</option>${units.map(u => `<option value="${esc(u.id)}">${esc(u.name)} · ${esc(u.unit_level)}</option>`).join("")}`;
  if (codeSelect) codeSelect.innerHTML = `<option value="">Select designation</option>${roles.map(([code, title]) => code ? `<option value="${esc(code)}">${esc(title)}</option>` : `<option value="" disabled>${esc(title)} (not yet assignable)</option>`).join("")}`;
  if (titleInput) { titleInput.disabled = central; titleInput.required = !central; titleInput.placeholder = central ? "Central title is set by the backend" : "Scoped office title, e.g. Society President"; titleInput.value = ""; }
}
const jlscAdminSearchUsers = async () => {
  const search = $("#jlsc-admin-user-search")?.value.trim(); const select = $("#jlsc-admin-user"); if (!select) return;
  if (!search || search.length < 2) { select.innerHTML = `<option value="">Enter at least 2 characters</option>`; return; }
  const { data, error } = await supabase.from("profiles").select("id,full_name,role,is_blocked").ilike("full_name", `%${search}%`).eq("is_blocked", false).limit(20);
  select.innerHTML = error ? `<option value="">Account search failed</option>` : `<option value="">Select account (${data?.length || 0})</option>${(data || []).map(u => `<option value="${esc(u.id)}">${esc(u.full_name || "Unnamed")} · ${esc(u.role || "student")}</option>`).join("")}`;
};
async function loadJlscAdminAssignments() {
  const list=$("#jlsc-admin-assignments"), docs=$("#jlsc-admin-doc-list"), sel=$("#jlsc-admin-doc-assignment"); if(!list) return;
  const {data,error}=await supabase.from("jlsc_role_assignments").select("id,user_id,unit_id,designation_code,designation_title,status,starts_at,ends_at,approved_at").order("created_at",{ascending:false}).limit(100);
  if(error){list.innerHTML=`<div class="state-msg">${esc(error.message)}</div>`;return;}
  const rows=data||[], ids=[...new Set(rows.map(x=>x.user_id))], unitIds=[...new Set(rows.map(x=>x.unit_id))];
  const [profiles,units,documents]=await Promise.all([ids.length?supabase.from("profiles").select("id,full_name,role").in("id",ids):Promise.resolve({data:[]}),unitIds.length?supabase.from("jlsc_directory_units").select("id,name,unit_level").in("id",unitIds):Promise.resolve({data:[]}),supabase.from("jlsc_controlled_documents").select("id,role_assignment_id,title,document_type,file_name,storage_path,lifecycle_status,created_at").not("role_assignment_id","is",null).order("created_at",{ascending:false}).limit(100)]);
  const people=new Map((profiles.data||[]).map(x=>[x.id,x.full_name])), unitMap=new Map((units.data||[]).map(x=>[x.id,x.name]));
  list.innerHTML=rows.length?`<div class="table-scroll"><table class="table"><thead><tr><th>Account</th><th>Designation / unit</th><th>Portal state</th><th>Term</th><th>Approval</th><th>Documents</th><th>Action</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(people.get(r.user_id)||r.user_id)}</td><td>${esc(r.designation_title)}<div class="row-sub">${esc(unitMap.get(r.unit_id)||"Unit")}</div></td><td>${statusBadge(r.status)}</td><td>${esc(r.starts_at||"Open")} – ${esc(r.ends_at||"Open")}</td><td>${r.approved_at?esc(new Date(r.approved_at).toLocaleDateString()):"Pending Admin"}</td><td>${(documents.data||[]).filter(d=>d.role_assignment_id===r.id).length}</td><td>${r.status==="pending"?`<button class="btn btn-primary btn-sm" data-act="jlsc-admin-approve" data-id="${esc(r.id)}">Approve / activate</button> <button class="btn btn-ghost btn-sm" data-act="jlsc-admin-reject" data-id="${esc(r.id)}">Reject</button>`:"Active"}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty-box">No JLSC appointments yet.</div>`;
  if(sel) sel.innerHTML=`<option value="">Select assignment</option>${rows.filter(x=>x.status==="active").map(r=>`<option value="${esc(r.id)}">${esc(people.get(r.user_id)||"Account")} · ${esc(r.designation_title)} · ${esc(unitMap.get(r.unit_id)||"Unit")}</option>`).join("")}`;
  const profileSel=$("#jlsc-profile-assignment"); if(profileSel) profileSel.innerHTML=`<option value="">Select active assignment</option>${rows.filter(x=>x.status==="active").map(r=>`<option value="${esc(r.id)}">${esc(people.get(r.user_id)||"Account")} · ${esc(r.designation_title)}</option>`).join("")}`;
  await loadJlscPendingDocuments();
  if(docs){const assignmentNames=new Map(rows.map(r=>[r.id,people.get(r.user_id)||"Account"]));renderJlscAdminDocList(docs, documents.data||[], assignmentNames);}
}
function renderJlscAdminDocList(docs, docRows, assignmentNames){
  if(!docs) return;
  if(!docRows.length){docs.innerHTML=`<div class="empty-box" style="margin-top:10px">No documents issued yet.</div>`;return;}
  docs.innerHTML=`<div class="table-scroll" style="margin-top:10px"><table class="table"><thead><tr><th>Title</th><th>Account</th><th>Type</th><th>Issued</th><th>Actions</th></tr></thead><tbody>${docRows.map(d=>`<tr data-doc-id="${esc(d.id)}" data-doc-path="${esc(d.storage_path)}"><td>${esc(d.title)}<div class="row-sub">${esc(d.file_name||"")}</div></td><td>${esc(assignmentNames.get(d.role_assignment_id)||"")}</td><td>${esc(d.document_type||"")}</td><td>${d.created_at?esc(new Date(d.created_at).toLocaleDateString()):""}</td><td><button class="btn btn-ghost btn-sm" data-act="jlsc-doc-view" data-id="${esc(d.id)}" data-path="${esc(d.storage_path)}">View</button> <button class="btn btn-ghost btn-sm" data-act="jlsc-doc-rename" data-id="${esc(d.id)}">Edit</button> <button class="btn btn-ghost btn-sm" data-act="jlsc-doc-delete" data-id="${esc(d.id)}" data-path="${esc(d.storage_path)}">Delete</button></td></tr>`).join("")}</tbody></table></div>`;
}
async function viewJlscControlledDocument(path){
  const {data,error}=await supabase.storage.from("jlsc-private-documents").createSignedUrl(path,300);
  if(error||!data?.signedUrl){toast(error?.message||"Could not open document.",true);return;}
  window.open(data.signedUrl,"_blank","noopener");
}
async function renameJlscControlledDocument(id){
  const current=document.querySelector(`tr[data-doc-id="${CSS.escape(id)}"] td:first-child`)?.firstChild?.textContent?.trim()||"";
  const title=window.prompt("New document title:",current);
  if(!title||!title.trim())return;
  const {error}=await supabase.from("jlsc_controlled_documents").update({title:title.trim()}).eq("id",id);
  if(error){toast(error.message,true);return;}
  toast("Document title updated.");await loadJlscAdminAssignments();
}
async function replaceJlscControlledDocumentFile(id,oldPath){
  const input=document.createElement("input");input.type="file";input.accept=".pdf,.doc,.docx,.txt";
  input.onchange=async()=>{
    const file=input.files?.[0];if(!file)return;
    if(file.size>25*1024*1024){toast("Maximum file size is 25 MB.",true);return;}
    const ext=file.name.split(".").pop().toLowerCase(),mime={pdf:"application/pdf",doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",txt:"text/plain"}[ext];
    if(!mime){toast("Use PDF, DOC, DOCX or TXT.",true);return;}
    const newPath=`${oldPath.split("/").slice(0,-1).join("/")}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"-").slice(-100)}`;
    const up=await supabase.storage.from("jlsc-private-documents").upload(newPath,file,{upsert:false,contentType:mime});
    if(up.error){toast(up.error.message,true);return;}
    const {error}=await supabase.from("jlsc_controlled_documents").update({storage_path:newPath,file_name:file.name,mime_type:mime,file_size_bytes:file.size}).eq("id",id);
    if(error){await supabase.storage.from("jlsc-private-documents").remove([newPath]);toast(error.message,true);return;}
    await supabase.storage.from("jlsc-private-documents").remove([oldPath]);
    toast("Document file replaced.");await loadJlscAdminAssignments();
  };
  input.click();
}
async function deleteJlscControlledDocument(id,path){
  if(!window.confirm("Delete this document permanently? This cannot be undone."))return;
  const {error}=await supabase.from("jlsc_controlled_documents").delete().eq("id",id);
  if(error){toast(error.message,true);return;}
  if(path) await supabase.storage.from("jlsc-private-documents").remove([path]);
  toast("Document deleted.");await loadJlscAdminAssignments();
}
document.addEventListener("click",async e=>{
  const v=e.target.closest("[data-act='jlsc-doc-view']"); if(v){await viewJlscControlledDocument(v.dataset.path);return;}
  const r=e.target.closest("[data-act='jlsc-doc-rename']"); if(r){
    if(window.confirm("Press OK to edit the title, or Cancel to replace the file instead.")) await renameJlscControlledDocument(r.dataset.id);
    else { const row=r.closest("tr"); await replaceJlscControlledDocumentFile(r.dataset.id,row?.dataset.docPath); }
    return;
  }
  const d=e.target.closest("[data-act='jlsc-doc-delete']"); if(d){await deleteJlscControlledDocument(d.dataset.id,d.dataset.path);return;}
});
const jlscLines = value => String(value || "").split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
async function loadJlscRoleProfile(id){
  if(!id)return; const {data,error}=await supabase.from("jlsc_role_profiles").select("profile_picture_url,about,responsibilities,duties,accountability,safeguard_notice,is_public").eq("role_assignment_id",id).maybeSingle();
  if(error)return; const p=data||{}; const set=(s,v)=>{const el=$(s);if(el)el.value=v||""}; set("#jlsc-profile-picture",p.profile_picture_url);set("#jlsc-profile-about",p.about);set("#jlsc-profile-responsibilities",(p.responsibilities||[]).join("\n"));set("#jlsc-profile-duties",(p.duties||[]).join("\n"));set("#jlsc-profile-accountability",p.accountability);set("#jlsc-profile-safeguard",p.safeguard_notice);const pub=$("#jlsc-profile-public");if(pub)pub.checked=!!p.is_public;
}
async function saveJlscRoleProfile(){
  const assignment=$("#jlsc-profile-assignment")?.value,msg=$("#jlsc-profile-msg"); if(!assignment){if(msg)msg.textContent="Select an active assignment first.";return;}
  const {data:ra,error:raError}=await supabase.from("jlsc_role_assignments").select("user_id").eq("id",assignment).single(); if(raError){if(msg)msg.textContent=raError.message;return;}
  const payload={role_assignment_id:assignment,user_id:ra.user_id,profile_picture_url:$("#jlsc-profile-picture")?.value.trim()||null,about:$("#jlsc-profile-about")?.value.trim()||"",responsibilities:jlscLines($("#jlsc-profile-responsibilities")?.value),duties:jlscLines($("#jlsc-profile-duties")?.value),accountability:$("#jlsc-profile-accountability")?.value.trim()||"",safeguard_notice:$("#jlsc-profile-safeguard")?.value.trim()||"This profile shows only JLSC-approved public information.",is_public:!!$("#jlsc-profile-public")?.checked};
  const {data:userData}=await supabase.auth.getUser();payload.updated_by=userData.user?.id||null;payload.created_by=userData.user?.id||null;const {error}=await supabase.from("jlsc_role_profiles").upsert(payload,{onConflict:"role_assignment_id"});if(msg)msg.textContent=error?.message||"Role profile saved.";
}
async function loadJlscPendingDocuments(){
  const box=$("#jlsc-document-review-list");if(!box)return;const {data,error}=await supabase.from("jlsc_documents").select("id,role_assignment_id,recipient_id,doc_type,title,description,attachments,status,reference_number,created_at,review_note").eq("status","pending_review").order("created_at",{ascending:false}).limit(100);if(error){box.innerHTML=`<div class="state-msg">${esc(error.message)}</div>`;return;}const rows=data||[];if(!rows.length){box.innerHTML=`<div class="empty-box">No President documents are waiting for review.</div>`;return;}const ids=[...new Set(rows.map(x=>x.recipient_id))];const people=ids.length?(await supabase.from("profiles").select("id,full_name").in("id",ids)).data||[]:[];const names=new Map(people.map(x=>[x.id,x.full_name]));box.innerHTML=`<div class="table-scroll"><table class="table"><thead><tr><th>Reference / recipient</th><th>Type and title</th><th>Submitted</th><th>Action</th></tr></thead><tbody>${rows.map(d=>`<tr><td><strong>${esc(d.reference_number)}</strong><div class="row-sub">${esc(names.get(d.recipient_id)||"Officer")}</div></td><td>${esc(d.doc_type)}<div class="row-sub">${esc(d.title)}</div><div class="row-sub">${esc(d.description||"")}</div></td><td>${esc(new Date(d.created_at).toLocaleString())}</td><td><button class="btn btn-primary btn-sm" data-act="jlsc-doc-approve" data-id="${esc(d.id)}">Issue publicly</button> <button class="btn btn-ghost btn-sm" data-act="jlsc-doc-changes" data-id="${esc(d.id)}">Request changes</button></td></tr>`).join("")}</tbody></table></div>`;
}
async function reviewJlscDocument(id,approve){const note=approve?null:window.prompt("Tell the President what needs correction:","");if(!approve&&note===null)return;const {error}=await supabase.rpc("jlsc_admin_review_document",{p_document_id:id,p_approve:approve,p_note:note||null});if(error)toast(error.message,true);else{toast(approve?"JLSC document issued publicly.":"Changes requested; document returned to draft.");await loadJlscPendingDocuments();}}
async function saveMemberDocument(submit){
  const assignment=$("#jlsc-member-assignment")?.value,type=$("#jlsc-member-doc-type")?.value,title=$("#jlsc-member-doc-title")?.value.trim(),description=$("#jlsc-member-doc-description")?.value.trim(),attachment=$("#jlsc-member-doc-attachment")?.value.trim(),msg=$("#jlsc-member-doc-msg");if(!assignment||!type||!title){if(msg)msg.textContent="Choose your assignment, document type, and title.";return;}const {data:{user}}=await supabase.auth.getUser();if(!user){if(msg)msg.textContent="Please sign in.";return;}const attachments=attachment?[{url:attachment,label:"Attachment"}]:[];const {data,error}=await supabase.from("jlsc_documents").insert({role_assignment_id:assignment,recipient_id:user.id,created_by:user.id,doc_type:type,title,description,attachments,status:"draft",is_public:false}).select("id").single();if(error){if(msg)msg.textContent=error.message;return;}if(submit){const r=await supabase.rpc("jlsc_member_submit_document",{p_document_id:data.id});if(r.error){if(msg)msg.textContent=r.error.message;return;}}if(msg)msg.textContent=submit?"Submitted to Admin for review.":"Draft saved privately.";$("#jlsc-member-doc-title").value="";$("#jlsc-member-doc-description").value="";$("#jlsc-member-doc-attachment").value="";}
async function initJlscAdminAccounts(){
  const panel=$("#pn-jlscaccounts"); if(!panel) return;
  const {data:units,error}=await supabase.from("jlsc_directory_units").select("id,name,slug,unit_level").eq("status","approved").order("name").limit(200);
  if(error){jlscAdminApprovedUnits=[];const us=$("#jlsc-admin-unit");if(us)us.innerHTML=`<option>Unable to load approved units</option>`;}else jlscAdminApprovedUnits=units||[];
  updateJlscAppointmentChoices();
  await loadJlscAdminAssignments(); jlscAdminPortalReady=true; await initJlscRegistrationAdmin();
}
// ======== Team Members (JLSC Documents / /my-teams) — full CRUD ========
let jtmTeamsCache = [];
let jtmEditingId = null;
async function jtmLoadTeamOptions() {
  const {data,error} = await supabase.from("site_teams").select("id,name,slug").order("sort_order",{ascending:true}).order("name").limit(100);
  jtmTeamsCache = error ? [] : (data||[]);
  const mainSel=$("#jtm-team"), filterSel=$("#jtm-filter-team");
  const opts = jtmTeamsCache.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
  if (mainSel) mainSel.innerHTML = `<option value="">${jtmTeamsCache.length?"Select cabinet":"No cabinets found"}</option>` + opts;
  if (filterSel) filterSel.innerHTML = `<option value="">All cabinets</option>` + opts;
}
function jtmClearForm() {
  jtmEditingId = null;
  ["jtm-name","jtm-role","jtm-title","jtm-location","jtm-email","jtm-bio"].forEach(id=>{const el=$("#"+id); if(el) el.value="";});
  if ($("#jtm-team")) $("#jtm-team").value = "";
  if ($("#jtm-order")) $("#jtm-order").value = "1";
  if ($("#jtm-verified")) $("#jtm-verified").value = "true";
  if ($("#jtm-photo")) $("#jtm-photo").value = "";
  const msg=$("#jtm-msg"); if (msg) msg.textContent = "";
}
async function loadJlscTeamPhotos() {
  const box = $("#jlsc-team-photo-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const teamFilter = $("#jtm-filter-team")?.value || "";
  const q = ($("#jtm-search")?.value || "").trim();
  let query = supabase.from("site_team_members").select("id,team_id,name,slug,role,title,description,image_url,alt_text,sort_order,is_published,review_status,site_teams(name)").order("sort_order",{ascending:true}).limit(200);
  if (teamFilter) query = query.eq("team_id", teamFilter);
  if (q) query = query.or(`name.ilike.%${q}%,role.ilike.%${q}%,title.ilike.%${q}%`);
  const {data,error} = await query;
  if (error) { box.innerHTML = dim("Cannot load team members: " + jcErrMsg(error)); return; }
  const rows = data || [];
  if (!rows.length) { box.innerHTML = `<div class="empty-box">No team members match.</div>`; return; }
  box.innerHTML = rows.map(m => `
    <div class="card detail-card" style="padding:12px;margin-bottom:8px" data-mid="${esc(m.id)}" data-review-status="${esc(m.review_status || "")}">
      <div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap">
        <div style="width:48px;height:48px;border-radius:999px;overflow:hidden;background:var(--surface-2);flex-shrink:0">
          ${m.image_url ? `<img src="${esc(m.image_url)}" alt="Photo of ${esc(m.name)}" style="width:100%;height:100%;object-fit:cover">` : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-weight:700">${esc((m.name||"?")[0].toUpperCase())}</div>`}
        </div>
        <div style="flex:1;min-width:220px">
          <div style="font-weight:600">${esc(m.name)} <span class="plan-tag">${esc(m.site_teams?.name || "No cabinet")}</span> ${m.review_status === "approved" ? `<span class="plan-tag" style="color:var(--success,#16a34a)">Verified</span>` : `<span class="plan-tag" style="color:var(--muted)">Not yet verified</span>`} ${m.is_published ? "" : `<span class="plan-tag" style="color:var(--danger)">Archived</span>`}</div>
          <div style="font-size:13px;color:var(--muted)">${esc(m.role || "")}${m.title ? " · " + esc(m.title) : ""} · order ${esc(String(m.sort_order ?? ""))}</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" data-act="jtm-edit" data-id="${esc(m.id)}">Edit</button>
          <button class="btn btn-ghost btn-sm" data-act="jtm-docs-toggle" data-id="${esc(m.id)}">CV / Documents</button>
          ${m.is_published ? `<button class="btn btn-ghost btn-sm" data-act="jtm-archive" data-id="${esc(m.id)}">Archive</button>` : `<button class="btn btn-ghost btn-sm" data-act="jtm-restore" data-id="${esc(m.id)}">Restore</button>`}
          <button class="btn btn-ghost btn-sm" data-act="jtm-delete" data-id="${esc(m.id)}" style="color:var(--danger)">Delete</button>
        </div>
      </div>
      <div id="jtm-docs-panel-${esc(m.id)}" style="display:none;margin-top:10px;padding-top:10px;border-top:1px solid var(--border,#2a2a2a)"></div>
    </div>`).join("");
}
function jtmFindRowData(id) {
  // Pull the row's current full record freshly rather than relying on cached list markup.
  return supabase.from("site_team_members").select("*").eq("id", id).maybeSingle();
}
async function jtmEdit(id) {
  const {data,error} = await jtmFindRowData(id);
  if (error || !data) { toast("Could not load that member: " + (error ? jcErrMsg(error) : "not found"), true); return; }
  jtmEditingId = id;
  if ($("#jtm-name")) $("#jtm-name").value = data.name || "";
  if ($("#jtm-role")) $("#jtm-role").value = data.role || "";
  if ($("#jtm-title")) $("#jtm-title").value = data.title || "";
  if ($("#jtm-team")) $("#jtm-team").value = data.team_id || "";
  if ($("#jtm-order")) $("#jtm-order").value = data.sort_order ?? 1;
  if ($("#jtm-verified")) $("#jtm-verified").value = data.review_status === "approved" ? "true" : "false";
  // description holds "institution/location · email" on the first line, then bio/highlights after a blank line (see jtmBuildDescription)
  const desc = data.description || "";
  const parts = desc.split("\n\n");
  const metaLine = parts[0] || "";
  const bioRest = parts.slice(1).join("\n\n");
  const metaBits = metaLine.split(" · ");
  const email = metaBits.find(b => b.includes("@")) || "";
  const location = metaBits.filter(b => b && b !== email).join(" · ");
  if ($("#jtm-location")) $("#jtm-location").value = location;
  if ($("#jtm-email")) $("#jtm-email").value = email;
  if ($("#jtm-bio")) $("#jtm-bio").value = bioRest;
  if ($("#jtm-photo")) $("#jtm-photo").value = "";
  const msg = $("#jtm-msg"); if (msg) msg.textContent = `Editing "${data.name}". Save to update, or "Clear / new entry" to cancel.`;
  $("#jtm-name")?.scrollIntoView({behavior:"smooth", block:"center"});
}
function jtmBuildDescription() {
  const location = ($("#jtm-location")?.value || "").trim();
  const email = ($("#jtm-email")?.value || "").trim();
  const bio = ($("#jtm-bio")?.value || "").trim();
  const metaLine = [location, email].filter(Boolean).join(" · ");
  return [metaLine, bio].filter(Boolean).join("\n\n");
}
function jtmSlugify(name) {
  return (name || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || `member-${Date.now()}`;
}
// NOTE on jc_prepublish_gate (database trigger, not modified here):
// any UPDATE that changes a "content" column (name, role, title, team_id,
// description, image_url, alt_text, slug) is treated as a fresh edit and
// silently resets review_status -> 'draft' and is_published -> false in
// the SAME statement, even if that statement also tried to set
// review_status: 'approved' / is_published: true. Approving an already-
// approved record whose content didn't change is also rejected unless it
// first passes through 'pending_review' (old.review_status must be
// 'pending_review' before it can become 'approved').
// The previous jtmSave() sent content fields and review_status/is_published
// in one combined UPDATE, so a "Verified" save always lost to the content
// reset in the same statement -- it saved with no error, then immediately
// showed "Not yet verified" / "Archived" again.
// Fix (no schema/trigger changes): split the save into separate statements
// that follow the gate's own required sequence, content first, status after.
async function jtmSave() {
  const msg = $("#jtm-msg");
  const name = ($("#jtm-name")?.value || "").trim();
  const role = ($("#jtm-role")?.value || "").trim();
  const title = ($("#jtm-title")?.value || "").trim() || null;
  const teamId = $("#jtm-team")?.value || "";
  const sortOrder = Number($("#jtm-order")?.value || 1);
  const verified = $("#jtm-verified")?.value === "true";
  const photoFile = $("#jtm-photo")?.files?.[0];
  if (!name || !role || !teamId) { if (msg) msg.textContent = "Full name, role and cabinet are required."; return; }

  // Step 1: content only. If any of these columns differ from what's
  // stored, the gate will reset review_status to 'draft' and is_published
  // to false on its own -- that's expected, so warn before saving rather
  // than let it happen silently.
  if (jtmEditingId && msg) {
    const wasVerified = $(`[data-mid="${jtmEditingId}"]`)?.dataset.reviewStatus === "approved";
    if (wasVerified && !await confirmModal(
      "This member is currently Verified.",
      "Saving will resubmit them for review, and they will show as \"Not yet verified\" until you verify them again in this same Save."
    )) { msg.textContent = "Cancelled."; return; }
  }
  if (msg) msg.textContent = "Saving…";
  const contentPatch = {
    name, role, title, team_id: teamId,
    sort_order: Number.isFinite(sortOrder) ? sortOrder : 1,
    description: jtmBuildDescription(),
  };
  if (photoFile) {
    if (!photoFile.type.startsWith("image/")) { if (msg) msg.textContent = "Choose an image file for the photo."; return; }
    if (photoFile.size > 5 * 1024 * 1024) { if (msg) msg.textContent = "Maximum photo size is 5 MB."; return; }
    const ext = (photoFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `team/${jtmEditingId || jtmSlugify(name)}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from("site-assets").upload(path, photoFile, { upsert: true, cacheControl: "3600" });
    if (up.error) { if (msg) msg.textContent = "Photo upload failed: " + jcErrMsg(up.error); return; }
    contentPatch.image_url = supabase.storage.from("site-assets").getPublicUrl(path).data?.publicUrl;
    contentPatch.alt_text = `Photo of ${name}, ${role}`;
  }

  let error, memberId = jtmEditingId;
  if (jtmEditingId) {
    ({ error } = await supabase.from("site_team_members").update(contentPatch).eq("id", jtmEditingId));
  } else {
    contentPatch.slug = jtmSlugify(name);
    contentPatch.review_status = "pending_review"; // gate forces INSERT to 'draft' unless already pending_review
    const ins = await supabase.from("site_team_members").insert(contentPatch).select("id").maybeSingle();
    error = ins.error; memberId = ins.data?.id;
  }
  if (error) { if (msg) msg.textContent = "Failed: " + jcErrMsg(error); return; }

  // Step 2: move to pending_review (required before 'approved' can be set,
  // and a no-op the gate accepts whether the member was 'draft' or already
  // 'pending_review'). Only needed on update; the insert above already did it.
  if (jtmEditingId) {
    ({ error } = await supabase.from("site_team_members").update({ review_status: "pending_review" }).eq("id", memberId));
    if (error) { if (msg) msg.textContent = "Saved content, but could not submit for review: " + jcErrMsg(error); toast("Content saved; review step failed.", true); jtmClearForm(); loadJlscTeamPhotos(); return; }
  }

  // Step 3: approve + publish, only if the admin asked for Verified.
  // This is the one step the gate requires private.is_admin() for.
  if (verified) {
    ({ error } = await supabase.from("site_team_members").update({ review_status: "approved", is_published: true }).eq("id", memberId));
    if (error) { if (msg) msg.textContent = "Saved, but verification failed: " + jcErrMsg(error); toast("Content saved; verification step failed.", true); jtmClearForm(); loadJlscTeamPhotos(); return; }
  } else {
    // keep it unpublished/unverified explicitly, matching what the form showed
    ({ error } = await supabase.from("site_team_members").update({ is_published: false }).eq("id", memberId));
    if (error) { if (msg) msg.textContent = "Saved, but status update failed: " + jcErrMsg(error); toast("Content saved; status step failed.", true); jtmClearForm(); loadJlscTeamPhotos(); return; }
  }

  if (msg) msg.textContent = jtmEditingId ? "Member updated." : "Member added.";
  toast(jtmEditingId ? "Team member updated." : "Team member added.");
  jtmClearForm();
  loadJlscTeamPhotos();
}
async function jtmSetPublished(id, published) {
  const { error } = await supabase.from("site_team_members").update({ is_published: published }).eq("id", id);
  if (error) { toast("Failed: " + jcErrMsg(error), true); return; }
  toast(published ? "Member restored to the public directory." : "Member archived (hidden from /my-teams).");
  loadJlscTeamPhotos();
}
// ---- Founder/President CV & verification documents (reuses jlsc_controlled_documents; no schema change) ----
let jtmNationalUnitId = null;
async function jtmGetNationalUnitId() {
  if (jtmNationalUnitId) return jtmNationalUnitId;
  const { data } = await supabase.from("jlsc_directory_units").select("id").eq("unit_level", "national").limit(1).maybeSingle();
  jtmNationalUnitId = data?.id || null;
  return jtmNationalUnitId;
}
function jtmDocKindLabel(kind) { return kind === "cv" ? "CV" : "Verification document"; }
async function jtmToggleDocs(id) {
  const panel = $("#jtm-docs-panel-" + id); if (!panel) return;
  if (panel.style.display !== "none") { panel.style.display = "none"; return; }
  panel.style.display = "block";
  await jtmLoadDocs(id);
}
async function jtmLoadDocs(id) {
  const panel = $("#jtm-docs-panel-" + id); if (!panel) return;
  panel.innerHTML = `<div class="state-msg">Loading documents…</div>`;
  const { data, error } = await supabase.from("jlsc_controlled_documents").select("id,title,public_url,lifecycle_status,is_public,metadata,created_at").contains("metadata", { site_team_member_id: id }).order("created_at", { ascending: false });
  if (error) { panel.innerHTML = dim("Cannot load documents: " + jcErrMsg(error)); return; }
  const rows = data || [];
  const list = rows.length ? rows.map(d => `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px dashed var(--border,#2a2a2a)">
      <span class="plan-tag">${esc(jtmDocKindLabel(d.metadata?.doc_kind))}</span>
      ${d.public_url ? `<a href="${esc(d.public_url)}" target="_blank" rel="noopener">${esc(d.title)}</a>` : esc(d.title)}
      <span class="plan-tag" style="color:${d.lifecycle_status === "issued" ? "var(--success,#16a34a)" : "var(--muted)"}">${d.lifecycle_status === "issued" ? "Verified" : "Pending"}</span>
      <span class="plan-tag">${d.is_public ? "Public on profile" : "Admin only"}</span>
      <button class="btn btn-ghost btn-sm" data-act="jtm-doc-toggle-verified" data-id="${esc(d.id)}" data-member="${esc(id)}">${d.lifecycle_status === "issued" ? "Mark pending" : "Mark verified"}</button>
      <button class="btn btn-ghost btn-sm" data-act="jtm-doc-toggle-public" data-id="${esc(d.id)}" data-member="${esc(id)}">${d.is_public ? "Make admin-only" : "Make public"}</button>
      <button class="btn btn-ghost btn-sm" data-act="jtm-doc-delete" data-id="${esc(d.id)}" data-member="${esc(id)}" style="color:var(--danger)">Delete</button>
    </div>`).join("") : `<div class="empty-box">No documents uploaded yet.</div>`;
  panel.innerHTML = `${list}
    <div class="field-row" style="grid-template-columns:1fr 1fr;margin-top:10px">
      <div class="field-group"><label class="field-label">Upload CV (PDF/DOC/DOCX/TXT, max 25 MB)</label><input class="input" type="file" accept=".pdf,.doc,.docx,.txt" id="jtm-doc-file-cv-${esc(id)}"><button class="btn btn-primary btn-sm" style="margin-top:6px" data-act="jtm-doc-upload" data-id="${esc(id)}" data-kind="cv">Upload CV</button></div>
      <div class="field-group"><label class="field-label">Upload verification/credential document</label><input class="input" type="file" accept=".pdf,.doc,.docx,.txt" id="jtm-doc-file-credential-${esc(id)}"><button class="btn btn-primary btn-sm" style="margin-top:6px" data-act="jtm-doc-upload" data-id="${esc(id)}" data-kind="credential">Upload document</button></div>
    </div>
    <span class="field-msg" id="jtm-doc-msg-${esc(id)}"></span>`;
}
async function jtmUploadDoc(memberId, kind) {
  const msg = $("#jtm-doc-msg-" + memberId);
  const file = $(`#jtm-doc-file-${kind}-${memberId}`)?.files?.[0];
  if (!file) { if (msg) msg.textContent = "Choose a file first."; return; }
  if (file.size > 25 * 1024 * 1024) { if (msg) msg.textContent = "Maximum file size is 25 MB."; return; }
  const ext = file.name.split(".").pop()?.toLowerCase();
  const mime = jlscPublicDocumentMimes[ext];
  if (!mime) { if (msg) msg.textContent = "Use PDF, DOC, DOCX or TXT."; return; }
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) { if (msg) msg.textContent = "Sign in with an authorised JurisCraft Admin account."; return; }
  const unitId = await jtmGetNationalUnitId();
  if (!unitId) { if (msg) msg.textContent = "Could not resolve the National unit; cannot file this document."; return; }
  if (msg) msg.textContent = "Uploading…";
  const safeName = String(file.name || "").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(-120) || `document.${ext}`;
  // The public_url DB constraint requires the jlsc/governance/ storage prefix; the "team-docs" scoping
  // is expressed in the file name itself (team-cv-/team-credential-) rather than a sub-folder.
  const path = `jlsc/governance/team-${kind}-${memberId}-${crypto.randomUUID()}-${safeName}`;
  const up = await supabase.storage.from("site-assets").upload(path, file, { upsert: false, contentType: mime, cacheControl: "3600" });
  if (up.error) { if (msg) msg.textContent = "Upload failed: " + jcErrMsg(up.error); return; }
  const publicUrl = supabase.storage.from("site-assets").getPublicUrl(path).data?.publicUrl;
  const memberRow = (await jtmFindRowData(memberId)).data;
  const { error } = await supabase.from("jlsc_controlled_documents").insert({
    unit_id: unitId,
    document_type: "certificate",
    title: `${memberRow?.name || "Team member"} — ${jtmDocKindLabel(kind)}`,
    storage_path: path, public_url: publicUrl, file_name: safeName, mime_type: mime, file_size_bytes: file.size,
    lifecycle_status: "review", is_public: false,
    created_by: authData.user.id,
    metadata: { site_team_member_id: memberId, doc_kind: kind },
  });
  if (error) { await supabase.storage.from("site-assets").remove([path]); if (msg) msg.textContent = "Failed: " + jcErrMsg(error); return; }
  if (msg) msg.textContent = "Uploaded. Mark it verified and public when ready.";
  toast("Document uploaded.");
  jtmLoadDocs(memberId);
}
async function jtmDocSetVerified(docId, memberId, verified) {
  const { error } = await supabase.from("jlsc_controlled_documents").update({ lifecycle_status: verified ? "issued" : "review", issued_at: verified ? new Date().toISOString() : null }).eq("id", docId);
  if (error) { toast("Failed: " + jcErrMsg(error), true); return; }
  toast(verified ? "Document marked verified." : "Document marked pending.");
  jtmLoadDocs(memberId);
}
async function jtmDocSetPublic(docId, memberId, isPublic) {
  const { error } = await supabase.from("jlsc_controlled_documents").update({ is_public: isPublic }).eq("id", docId);
  if (error) { toast("Failed: " + jcErrMsg(error), true); return; }
  toast(isPublic ? "Document will show on the public profile." : "Document hidden from the public profile.");
  jtmLoadDocs(memberId);
}
async function jtmDocDelete(docId, memberId) {
  if (!await confirmModal("Delete this document permanently?", "This removes the file and its record; it cannot be undone.")) return;
  const { data: row } = await supabase.from("jlsc_controlled_documents").select("storage_path").eq("id", docId).maybeSingle();
  const { error } = await supabase.from("jlsc_controlled_documents").delete().eq("id", docId);
  if (error) { toast("Failed: " + jcErrMsg(error), true); return; }
  if (row?.storage_path) await supabase.storage.from("site-assets").remove([row.storage_path]);
  toast("Document deleted.");
  jtmLoadDocs(memberId);
}
async function jtmDelete(id) {
  const {data} = await jtmFindRowData(id);
  if (!await confirmModal(`Permanently delete ${data?.name || "this team member"}?`, "This removes the entry and cannot be undone. Their uploaded photo (if any) is also removed from storage.")) return;
  if (data?.image_url) {
    const marker = "/site-assets/";
    const idx = data.image_url.indexOf(marker);
    if (idx !== -1) { const path = data.image_url.slice(idx + marker.length).split("?")[0]; await supabase.storage.from("site-assets").remove([path]); }
  }
  const { error } = await supabase.from("site_team_members").delete().eq("id", id);
  if (error) { toast("Failed: " + jcErrMsg(error), true); return; }
  toast("Team member deleted.");
  if (jtmEditingId === id) jtmClearForm();
  loadJlscTeamPhotos();
}
async function createJlscAssignment(){
  const userId=$("#jlsc-admin-user")?.value, unitId=$("#jlsc-admin-unit")?.value, code=$("#jlsc-admin-code")?.value, central=$("#jlsc-admin-scope")?.value==="central";
  const title=central?jlscCentralDesignations.find(([role])=>role===code)?.[1]:$("#jlsc-admin-title")?.value.trim();
  const starts=$("#jlsc-admin-starts")?.value||null, ends=$("#jlsc-admin-ends")?.value||null;
  const msg=$("#jlsc-admin-msg");
  if(!userId||!unitId||!code){if(msg)msg.textContent="Choose an account, approved unit, and designation.";return;}
  if(!central&&!title){if(msg)msg.textContent="Enter the scoped office title.";return;}
  if(starts&&ends&&ends<starts){if(msg)msg.textContent="The term end date must be on or after the start date.";return;}
  const {error}=await supabase.rpc("jlsc_admin_create_assignment",{p_user_id:userId,p_unit_id:unitId,p_designation_code:code,p_designation_title:title,p_starts_at:starts,p_ends_at:ends});
  if(msg)msg.textContent=error?.message||"Appointment created as pending. A second Admin must approve it before portal access begins.";
  if(!error) await loadJlscAdminAssignments();
}
async function decideJlscAssignment(id,approve){const {error}=await supabase.rpc("jlsc_admin_decide_assignment",{p_assignment_id:id,p_approve:approve});if(error)toast(error.message,true);else{toast(approve?"JLSC appointment approved and account notified.":"Appointment rejected and account notified.");await loadJlscAdminAssignments();}}
async function issueJlscPortalDocument(){
 const msg=$("#jlsc-admin-doc-msg"), assignment=$("#jlsc-admin-doc-assignment")?.value, title=$("#jlsc-admin-doc-title")?.value.trim(), file=$("#jlsc-admin-doc-file")?.files?.[0], type=$("#jlsc-admin-doc-type")?.value;
 if(!assignment||!title||!file){if(msg)msg.textContent="Select an assignment, enter a title, and choose a file.";return;}
 if(file.size>25*1024*1024){msg.textContent="Maximum file size is 25 MB.";return;}
 const ext=file.name.split(".").pop().toLowerCase(), mime={pdf:"application/pdf",doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",txt:"text/plain"}[ext]; if(!mime){msg.textContent="Use PDF, DOC, DOCX or TXT.";return;}
 let path=`accounts/${assignment}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"-").slice(-100)}`;
 try{msg.textContent="Uploading privately…";const {data:userData}=await supabase.auth.getUser();if(!userData.user)throw Error("Please sign in as Admin.");
  let up=await supabase.storage.from("jlsc-private-documents").upload(path,file,{upsert:false,contentType:mime});if(up.error)throw up.error;
  const {data:ra,error:raError}=await supabase.from("jlsc_role_assignments").select("user_id,unit_id").eq("id",assignment).single();if(raError)throw raError;
  const {error:ins}=await supabase.from("jlsc_controlled_documents").insert({role_assignment_id:assignment,unit_id:ra.unit_id,document_type:type,title,storage_path:path,file_name:file.name,mime_type:mime,file_size_bytes:file.size,lifecycle_status:"issued",is_public:false,issued_at:(new Date()).toISOString(),created_by:userData.user.id,issued_by:userData.user.id});if(ins){await supabase.storage.from("jlsc-private-documents").remove([path]);throw ins;}
  const {error:notifyError}=await supabase.rpc("jlsc_admin_notify_assignment_document",{p_assignment_id:assignment,p_document_title:title});if(notifyError)throw notifyError;
  msg.textContent="Private document issued; the assigned portal account has been notified.";$("#jlsc-admin-doc-title").value="";$("#jlsc-admin-doc-file").value="";await loadJlscAdminAssignments();
 }catch(e){msg.textContent=e.message||"Document upload failed.";}
}
function jlscPortalTrackerMarkup(){
 return `<div class="card detail-card"><h3>Track JLSC application</h3><p class="panel-sub">Portal users can check a submitted JLSC application with the reference code and the last 4 characters of the CNIC used in the application.</p><form id="jlsc-portal-tracker-form" class="field-row" style="grid-template-columns:1.2fr 1fr auto;align-items:end"><div class="field-group"><label class="field-label" for="jlsc-portal-tracker-reference">Application reference</label><input class="input" id="jlsc-portal-tracker-reference" name="reference_code" placeholder="JLSC-01-2026" maxlength="80" autocomplete="off" required></div><div class="field-group"><label class="field-label" for="jlsc-portal-tracker-cnic">CNIC last 4</label><input class="input" id="jlsc-portal-tracker-cnic" name="cnic_last4" inputmode="numeric" maxlength="4" pattern="[0-9A-Za-z]{4}" placeholder="1234" autocomplete="off" required></div><div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Check status</button></div></form><p id="jlsc-portal-tracker-message" class="field-msg" role="status" aria-live="polite"></p><div id="jlsc-portal-tracker-result" hidden></div></div>`;
}

async function initJlscMemberPortal(){
 const box=$("#jlsc-portal-assignments");if(!box)return;box.innerHTML=`<div class="state-msg">Loading your JLSC portal…</div>`;
 const {data:{user}}=await supabase.auth.getUser();if(!user){box.innerHTML=`<div class="empty-box">Sign in to open your JLSC portal.</div>`;return;}
 const [ra,apps,notifs]=await Promise.all([supabase.from("jlsc_role_assignments").select("id,unit_id,designation_code,designation_title,status,starts_at,ends_at,approved_at").eq("user_id",user.id).limit(50),supabase.from("jlsc_membership_applications").select("id,target_unit_id,status,submitted_at,decided_at").eq("applicant_id",user.id).limit(50),supabase.from("notifications").select("id,title,body,is_read,created_at").eq("owner_id",user.id).eq("type","jlsc_portal").order("created_at",{ascending:false}).limit(20)]);
 const roles=ra.data||[], units=[...new Set(roles.map(x=>x.unit_id))], names=units.length?(await supabase.from("jlsc_directory_units").select("id,name").in("id",units)).data||[]:[], nm=new Map(names.map(x=>[x.id,x.name]));
 const docIds=roles.filter(x=>x.status==="active").map(x=>x.id);let docs=[];if(docIds.length){const d=await supabase.from("jlsc_controlled_documents").select("id,role_assignment_id,title,file_name,storage_path,issued_at").in("role_assignment_id",docIds).eq("is_public",false).eq("lifecycle_status","issued").limit(100);docs=d.data||[];}
 const links=await Promise.all(docs.map(async d=>{const {data}=await supabase.storage.from("jlsc-private-documents").createSignedUrl(d.storage_path,300);return data?.signedUrl?`<a class="btn btn-ghost btn-sm" href="${esc(data.signedUrl)}" target="_blank" rel="noopener noreferrer">Open securely</a>`:"Access pending"}));
 const activeOfficers=roles.filter(r=>r.status==="active");
 box.innerHTML=`${jlscPortalTrackerMarkup()}<div class="card detail-card"><h3>Your JLSC roles / portal access</h3>${roles.length?`<table class="table"><tbody>${roles.map(r=>`<tr><td>${esc(r.designation_title)} · ${esc(nm.get(r.unit_id)||"JLSC unit")}</td><td>${statusBadge(r.status)}</td><td>${r.status==="active"?"Portal active":"Waiting for Admin approval"}</td></tr>`).join("")}</tbody></table>`:`<p>No JLSC role is assigned yet. Apply to join an approved society or unit.</p>`}</div>${activeOfficers.length?`<div class="card detail-card"><h3>Office document desk</h3><p class="panel-sub">Available to every active Central Cabinet / JLSC office-holder, not just the President. Save privately as a draft, then submit to Admin. It will not appear publicly until approved and issued.</p><div class="field-group"><label class="field-label">Assignment</label><select class="input" id="jlsc-member-assignment">${activeOfficers.map(r=>`<option value="${esc(r.id)}">${esc(r.designation_title)} · ${esc(nm.get(r.unit_id)||"JLSC unit")}</option>`).join("")}</select></div><div class="field-row" style="grid-template-columns:1fr 2fr"><div class="field-group"><label class="field-label">Document type</label><select class="input" id="jlsc-member-doc-type"><option value="appointment">Appointment</option><option value="rejection">Rejection</option><option value="leave_application">Leave application</option><option value="general_notice">General notice</option></select></div><div class="field-group"><label class="field-label">Title</label><input class="input" id="jlsc-member-doc-title" maxlength="180"></div></div><div class="field-group"><label class="field-label">Description / official text</label><textarea class="input" id="jlsc-member-doc-description" rows="5"></textarea></div><div class="field-group"><label class="field-label">Attachment URL (optional; use an approved public asset URL)</label><input class="input" id="jlsc-member-doc-attachment" type="url"></div><div class="form-actions"><button class="btn btn-ghost btn-sm" data-act="jlsc-member-save">Save draft</button><button class="btn btn-primary btn-sm" data-act="jlsc-member-submit">Submit for Admin review</button><span id="jlsc-member-doc-msg" class="field-msg" role="status" aria-live="polite"></span></div></div>`:""}<div class="card detail-card"><h3>Your approved portal documents</h3>${docs.length?docs.map((d,i)=>`<div class="list-row"><div class="main"><div class="t">${esc(d.title)}</div><div class="d">${esc(d.file_name)}</div></div>${links[i]}</div>`).join(""):`<div class="empty-box">No issued private documents are linked to your active JLSC assignments yet.</div>`}</div><div class="card detail-card"><h3>Membership / society applications</h3>${apps.data?.length?apps.data.map(a=>`<div class="list-row"><div class="main"><div class="t">Application ${esc(a.id.slice(0,8))}</div><div class="d">Submitted ${fmtDate(a.submitted_at)}</div></div>${statusBadge(a.status)}</div>`).join(""):`<div class="empty-box">No applications yet.</div>`}<a class="btn btn-ghost btn-sm" href="/law-students-councils.html#registration">Join a society / submit application</a></div><div class="card detail-card"><h3>JLSC notifications</h3>${notifs.data?.length?notifs.data.map(n=>`<div class="list-row"><div class="main"><div class="t">${n.is_read?"":`<span class="tag">New</span> `}${esc(n.title)}</div><div class="d">${esc(n.body)}</div></div><div class="d">${fmtDate(n.created_at)}</div></div>`).join(""):`<div class="empty-box">No JLSC notifications.</div>`}</div>`;

 const trackerForm=$("#jlsc-portal-tracker-form");
 trackerForm?.addEventListener("submit",async e=>{
  e.preventDefault();
  const message=$("#jlsc-portal-tracker-message"), result=$("#jlsc-portal-tracker-result"), button=trackerForm.querySelector("button[type=submit]");
  const reference=String(trackerForm.elements.reference_code.value||"").replace(/\s+/g,"").toUpperCase();
  const cnicLast4=String(trackerForm.elements.cnic_last4.value||"").replace(/[^0-9A-Za-z]/g,"").slice(-4);
  result.hidden=true; result.innerHTML="";
  if(!reference || cnicLast4.length!==4){ message.textContent="Enter a valid reference code and exactly the last 4 CNIC characters."; message.className="field-msg is-error"; return; }
  button.disabled=true; message.textContent="Checking your application securely…"; message.className="field-msg";
  try{
   const {data,error}=await supabase.rpc("jlsc_track_application",{p_reference_code:reference,p_cnic_last4:cnicLast4});
   if(error) throw error;
   const row=Array.isArray(data)?data[0]:data;
   if(!row){ message.textContent="No application matched that reference and CNIC ending."; message.className="field-msg is-error"; return; }
   const labels={submitted:"Submitted",under_review:"Under review",shortlisted:"Shortlisted",selected:"Selected",rejected:"Not selected",changes_requested:"Changes requested"};
   const label=labels[row.status]||String(row.status||"Status unavailable").replace(/_/g," ");
   result.innerHTML=`<div class="jlsc-portal-tracker-result"><strong>${esc(row.reference_code||reference)}</strong><span>${esc(row.full_name||"")}</span><span>${esc(row.tier_level||"")} · ${esc(row.applied_position||"")}</span><span class="${esc(statusBadge(row.status).match(/class="([^"]+)/)?.[1]||"")}">${esc(label)}</span>${row.review_note?`<p class="panel-sub">Review note: ${esc(row.review_note)}</p>`:""}<small>Last updated ${esc(row.updated_at?new Date(row.updated_at).toLocaleString():"—")}</small></div>`;
   result.hidden=false; message.textContent="Application found."; message.className="field-msg is-success";
  }catch(error){ message.textContent=error?.message||"The application tracker is temporarily unavailable. Please try again."; message.className="field-msg is-error"; }
  finally{ button.disabled=false; }
 });

}
document.addEventListener("click",async e=>{const b=e.target.closest("[data-act]");if(!b)return;if(b.dataset.act==="jlsc-admin-appoint")await createJlscAssignment();if(b.dataset.act==="jlsc-admin-doc-issue")await issueJlscPortalDocument();if(b.dataset.act==="jlsc-admin-approve")await decideJlscAssignment(b.dataset.id,true);if(b.dataset.act==="jlsc-admin-reject")await decideJlscAssignment(b.dataset.id,false);if(b.dataset.act==="jlsc-profile-save")await saveJlscRoleProfile();if(b.dataset.act==="jlsc-doc-approve")await reviewJlscDocument(b.dataset.id,true);if(b.dataset.act==="jlsc-doc-changes")await reviewJlscDocument(b.dataset.id,false);if(b.dataset.act==="jlsc-member-save")await saveMemberDocument(false);if(b.dataset.act==="jlsc-member-submit")await saveMemberDocument(true);});
document.addEventListener("input",e=>{if(e.target.id==="jlsc-admin-user-search")jlscAdminSearchUsers();});
document.addEventListener("change",async e=>{if(e.target.id==="jlsc-admin-scope")updateJlscAppointmentChoices();if(e.target.id==="jlsc-profile-assignment")await loadJlscRoleProfile(e.target.value);});
