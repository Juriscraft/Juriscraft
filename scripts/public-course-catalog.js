import "./jc-supabase.js";

const supabase = window.jcSupabase;
const ORIGIN = "https://juriscraftpakistan.com";
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Display-only typo fixes. The stored rows are never modified.
const DISPLAY_FIXES = [
  [/\bEnglish grammer\b/gi, "English Grammar"],
  [/\bgrammer\b/g, "grammar"],
  [/\bGrammer\b/g, "Grammar"],
  [/\bJurisCraft AI\b/g, "JurisCraft Pakistan"],
];
export const fixText = (value) => DISPLAY_FIXES.reduce((text, [re, to]) => text.replace(re, to), String(value ?? ""));

// slug = URL/hash key, db = courses.track value.
const TRACKS = {
  lat:            { slug: "lat",            label: "LAT Preparation",       short: "LAT",           section: "Test Preparation — LAT" },
  gat:            { slug: "gat",            label: "GAT Preparation",       short: "GAT",           section: "Test Preparation — GAT" },
  judiciary_prep: { slug: "judiciary",      label: "Judiciary Preparation", short: "Judiciary",     section: "Test Preparation — Judiciary" },
  bar_vocational: { slug: "bar-vocational", label: "Bar Vocational Course", short: "Bar Vocational", section: "Bar Vocational Course" },
  llb_course:     { slug: "llb",            label: "LL.B. Courses",         short: "LL.B.",         section: "LL.B. Courses — by Semester" },
  llm:            { slug: "llm",            label: "LLM in Law",            short: "LLM",           section: "LLM in Law" },
  phd_law:        { slug: "phd-law",        label: "PhD in Law",            short: "PhD Law",       section: "PhD in Law" },
};
// Test-prep / admission tracks first, then the LL.B. degree, then postgraduate tracks.
const TRACK_ORDER = ["lat", "gat", "judiciary_prep", "bar_vocational", "llb_course", "llm", "phd_law"];
const SLUG_TO_DB = Object.fromEntries(Object.entries(TRACKS).map(([db, t]) => [t.slug, db]));
const resolveTrack = (value) => (TRACKS[value] ? value : SLUG_TO_DB[value] || "");
const trackInfo = (key) => TRACKS[key] || { slug: encodeURIComponent(key || ""), label: key || "Course", short: key || "Course", section: key || "Courses" };

async function loadPublished(format) {
  const { data, error } = await supabase.from("courses")
    .select("id,title,track,semester_number,course_category,format,status,description,poster_url")
    .eq("status", "published").eq("format", format)
    .order("sort_order", { ascending: true }).order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Within a track: semester first (null / open track last), then title.
function sortWithinTrack(courses) {
  return [...courses].sort((a, b) => {
    const sa = a.semester_number ?? 999, sb = b.semester_number ?? 999;
    return sa !== sb ? sa - sb : fixText(a.title).localeCompare(fixText(b.title));
  });
}
function groupByTrack(courses) {
  const groups = {};
  courses.forEach((c) => { (groups[c.track || "other"] = groups[c.track || "other"] || []).push(c); });
  return groups;
}

function card(course, opts = {}) {
  const info = trackInfo(course.track);
  const title = fixText(course.title), desc = fixText(course.description || "");
  const href = opts.inTrack || opts.webinar ? `/course-detail?course=${encodeURIComponent(course.id)}` : `/course-track?track=${info.slug}`;
  const label = opts.inTrack ? "View modules →" : opts.webinar ? "View details →" : "View track →";
  const meta = course.semester_number ? `Semester ${course.semester_number}` : "";
  const search = `${title} ${desc} ${info.short} ${meta}`.toLowerCase();
  return `<article class="card cs-card" data-search="${esc(search)}">` +
    (course.poster_url ? `<img class="cs-poster" src="${esc(course.poster_url)}" alt="" loading="lazy">` : "") +
    `<span class="cs-badge">${esc(opts.webinar ? "Webinar" : (course.course_category || info.short || "Open Track"))}</span>` +
    `<h3>${esc(title)}</h3>` +
    (meta ? `<p class="cs-meta">${esc(meta)}</p>` : "") +
    (desc ? `<p class="cs-desc">${esc(desc)}</p>` : "") +
    `<a class="cs-cta" href="${href}">${label}</a></article>`;
}
const grid = (courses, opts) => `<div class="cs-grid">${courses.map((c) => card(c, opts)).join("")}</div>`;

// LL.B.: semester tabs on top, one accordion per semester.
function llbBlock(courses, opts) {
  const bySem = {};
  sortWithinTrack(courses).forEach((c) => { (bySem[c.semester_number || 0] = bySem[c.semester_number || 0] || []).push(c); });
  const keys = Object.keys(bySem).map(Number).sort((a, b) => (a || 999) - (b || 999));
  const semLabel = (n) => (n ? `Semester ${n}` : "Open track");
  const tabs = `<div class="cs-semtabs" role="group" aria-label="LL.B. semesters"><button type="button" class="cs-chip" data-sem="all" aria-pressed="true">All semesters</button>` +
    keys.map((n) => `<button type="button" class="cs-chip" data-sem="${n}" aria-pressed="false">${n ? `Sem ${n}` : "Open"}</button>`).join("") + `</div>`;
  const sems = keys.map((n) => `<details class="cs-sem" id="llb-sem-${n || "open"}" data-sem="${n}"><summary>${esc(semLabel(n))}<span class="cs-sem-count">${bySem[n].length} course${bySem[n].length === 1 ? "" : "s"}</span></summary>${grid(bySem[n], opts)}</details>`).join("");
  return tabs + sems;
}

function sectionHtml(key, courses, opts) {
  const info = trackInfo(key);
  const body = key === "llb_course" ? llbBlock(courses, opts) : grid(sortWithinTrack(courses), opts);
  return `<section class="cs-section" id="sec-${info.slug}" data-track="${esc(key)}" aria-labelledby="h-${info.slug}"><h2 id="h-${info.slug}">${esc(info.section)}</h2>${body}</section>`;
}

// ---------- hash <-> state (#lat, #llb, #llb-sem-3, #llb-sem-open, #webinars) ----------
function parseHash() {
  const h = decodeURIComponent(location.hash.replace(/^#/, "")).toLowerCase();
  if (!h || h === "all") return { track: "all", sem: "all" };
  if (h === "webinars") return { track: "webinars", sem: "all" };
  const m = h.match(/^llb-sem-(\d+|open)$/);
  if (m) return { track: "llb_course", sem: m[1] === "open" ? "0" : m[1] };
  return { track: resolveTrack(h) || "all", sem: "all" };
}
function hashFor(state) {
  if (state.track === "all") return "";
  if (state.track === "webinars") return "#webinars";
  if (state.track === "llb_course" && state.sem !== "all") return `#llb-sem-${state.sem === "0" ? "open" : state.sem}`;
  return `#${trackInfo(state.track).slug}`;
}

async function renderCourseIndex() {
  const box = document.querySelector("#public-course-catalog"); if (!box) return;
  try {
    const [courses, webinars] = await Promise.all([loadPublished("course"), loadPublished("webinar")]);
    if (!courses.length && !webinars.length) { box.innerHTML = `<p class="cs-status">No published courses or webinars are available yet.</p>`; return; }
    const groups = groupByTrack(courses);
    const keys = [...TRACK_ORDER, ...Object.keys(groups).filter((k) => !TRACK_ORDER.includes(k))].filter((k) => groups[k] && groups[k].length);
    box.innerHTML = keys.map((k) => sectionHtml(k, groups[k], { inTrack: false })).join("") +
      (webinars.length ? `<section class="cs-section" id="sec-webinars" data-track="webinars" aria-labelledby="h-webinars"><h2 id="h-webinars">Webinars &amp; Live Sessions</h2>${grid(webinars, { webinar: true })}</section>` : "");

    const chipsEl = document.querySelector("#cs-chips");
    const chips = [["all", "All"], ...keys.map((k) => [k, trackInfo(k).short]), ...(webinars.length ? [["webinars", "Webinars"]] : [])];
    chipsEl.innerHTML = chips.map(([k, l]) => `<button type="button" class="cs-chip" data-track="${esc(k)}" aria-pressed="false">${esc(l)}</button>`).join("");

    const searchEl = document.querySelector("#cs-search");
    const state = { ...parseHash(), q: "" };
    if (state.track !== "all" && !chips.some(([k]) => k === state.track)) { state.track = "all"; state.sem = "all"; }

    const apply = (writeHash) => {
      const q = state.q.trim().toLowerCase();
      let shown = 0;
      box.querySelectorAll(".cs-section").forEach((sec) => {
        const trackOk = state.track === "all" || sec.dataset.track === state.track;
        let secShown = 0;
        sec.querySelectorAll(".cs-card").forEach((c) => {
          const semEl = c.closest(".cs-sem");
          const semOk = !semEl || state.track !== "llb_course" || state.sem === "all" || semEl.dataset.sem === state.sem;
          const ok = trackOk && semOk && (!q || c.dataset.search.includes(q));
          c.hidden = !ok; if (ok) secShown++;
        });
        sec.querySelectorAll(".cs-sem").forEach((d) => {
          const has = d.querySelector(".cs-card:not([hidden])");
          d.hidden = !has;
          if (has && (q || (state.track === "llb_course" && state.sem !== "all"))) d.open = true;
        });
        sec.querySelectorAll(".cs-semtabs").forEach((t) => { t.hidden = !trackOk; });
        sec.hidden = !secShown; shown += secShown;
      });
      chipsEl.querySelectorAll(".cs-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.track === state.track)));
      box.querySelectorAll(".cs-semtabs .cs-chip").forEach((b) => b.setAttribute("aria-pressed", String(state.track === "llb_course" ? b.dataset.sem === state.sem : b.dataset.sem === "all")));
      const empty = document.querySelector("#cs-empty"); if (empty) empty.hidden = shown > 0;
      if (writeHash) history.replaceState(null, "", location.pathname + location.search + hashFor(state));
    };
    chipsEl.addEventListener("click", (e) => { const b = e.target.closest(".cs-chip"); if (!b) return; state.track = b.dataset.track; state.sem = "all"; apply(true); });
    box.addEventListener("click", (e) => {
      const b = e.target.closest(".cs-semtabs .cs-chip"); if (!b) return;
      state.track = "llb_course"; state.sem = b.dataset.sem;
      if (state.sem === "all") box.querySelectorAll(".cs-sem").forEach((d) => { d.open = false; });
      apply(true);
    });
    searchEl && searchEl.addEventListener("input", () => { state.q = searchEl.value; apply(false); });
    window.addEventListener("hashchange", () => { Object.assign(state, parseHash()); apply(false); });
    apply(false);
    if (state.track === "llb_course" && state.sem !== "all") document.getElementById(`llb-sem-${state.sem === "0" ? "open" : state.sem}`)?.scrollIntoView({ block: "start" });
  } catch (error) {
    box.innerHTML = `<p class="cs-status" role="alert">Courses are temporarily unavailable. Please try again later.</p>`;
    console.error("Public course catalog failed", error);
  }
}

function setMeta(sel, attr, value) { const el = document.querySelector(sel); if (el) el.setAttribute(attr, value); }

async function renderTrack() {
  const box = document.querySelector("#public-track-catalog"); if (!box) return;
  const trackKey = resolveTrack((new URLSearchParams(location.search).get("track") || "").toLowerCase());
  if (!trackKey) { location.replace("/courses"); return; }
  const info = trackInfo(trackKey);
  document.title = `${info.label} | JurisCraft Pakistan`;
  setMeta('link[rel="canonical"]', "href", `${ORIGIN}/course-track?track=${info.slug}`);
  setMeta("#meta-description", "content", `${info.label} on JurisCraft Pakistan: published courses and modules for law students and trainees in Pakistan.`);
  const title = document.querySelector("#public-track-title"); if (title) title.textContent = info.label;
  try {
    const all = await loadPublished("course");
    const courses = sortWithinTrack(all.filter((c) => c.track === trackKey));
    const nav = document.querySelector("#public-track-nav");
    if (nav) {
      const present = TRACK_ORDER.filter((k) => all.some((c) => c.track === k));
      nav.innerHTML = `<a class="cs-chip" href="/courses">All courses</a>` + present.map((k) => `<a class="cs-chip" href="/course-track?track=${trackInfo(k).slug}"${k === trackKey ? ' aria-current="page"' : ""}>${esc(trackInfo(k).short)}</a>`).join("");
    }
    if (!courses.length) { box.innerHTML = `<p class="cs-empty">No published courses are available in this track yet.</p>`; return; }
    box.innerHTML = trackKey === "llb_course" ? llbBlock(courses, { inTrack: true }) : grid(courses, { inTrack: true });
    if (trackKey === "llb_course") {
      const apply = (sem) => {
        box.querySelectorAll(".cs-sem").forEach((d) => { const show = sem === "all" || d.dataset.sem === sem; d.hidden = !show; if (sem !== "all") d.open = show; });
        box.querySelectorAll(".cs-semtabs .cs-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sem === sem)));
      };
      const fromHash = () => { const m = location.hash.match(/^#llb-sem-(\d+|open)$/i); return m ? (m[1].toLowerCase() === "open" ? "0" : m[1]) : "all"; };
      box.addEventListener("click", (e) => {
        const b = e.target.closest(".cs-semtabs .cs-chip"); if (!b) return;
        apply(b.dataset.sem);
        history.replaceState(null, "", location.pathname + location.search + (b.dataset.sem === "all" ? "" : `#llb-sem-${b.dataset.sem === "0" ? "open" : b.dataset.sem}`));
      });
      window.addEventListener("hashchange", () => apply(fromHash()));
      apply(fromHash());
    }
  } catch (error) {
    box.innerHTML = `<p class="cs-status" role="alert">This course track is temporarily unavailable. Please try again later.</p>`;
    console.error("Public course track failed", error);
  }
}

renderCourseIndex();
renderTrack();
