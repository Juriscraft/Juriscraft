import "./jc-supabase.js";

const supabase = window.jcSupabase;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const trackNames = { llb_course: "LL.B. Courses", lat: "LAT Preparation", gat: "GAT Preparation", llm: "LLM in Law", phd_law: "PhD in Law", bar_vocational: "Bar Vocational Course", judiciary_prep: "Judiciary Preparation" };
const trackParam = new URLSearchParams(location.search).get("track");
const trackKey = ({ llb: "llb_course", "phd-law": "phd_law", "bar-vocational": "bar_vocational", judiciary: "judiciary_prep" }[trackParam] || trackParam || "");

// Fixed display order: test-prep / admission tracks first (what students need
// right now - LAT, GAT, Judiciary, Bar Vocational), then the full-length LLB
// degree (sorted by semester), then postgraduate tracks last.
const TRACK_ORDER = ["lat", "gat", "judiciary_prep", "bar_vocational", "llb_course", "llm", "phd_law"];
const TRACK_SECTION_LABEL = {
  lat: "Test Preparation — LAT",
  gat: "Test Preparation — GAT",
  judiciary_prep: "Test Preparation — Judiciary",
  bar_vocational: "Bar Vocational Course",
  llb_course: "LL.B. Courses — by Semester",
  llm: "LLM in Law",
  phd_law: "PhD in Law",
};

async function loadPublishedCourses() {
  const { data, error } = await supabase.from("courses")
    .select("id,title,track,semester_number,format,status,description,poster_url")
    .eq("status", "published").eq("format", "course")
    .order("sort_order", { ascending: true }).order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

async function loadPublishedWebinars() {
  const { data, error } = await supabase.from("courses")
    .select("id,title,track,description,poster_url,format,status")
    .eq("status", "published").eq("format", "webinar")
    .order("sort_order", { ascending: true }).order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Sort within a track: by semester number first (nulls/Open-track last), then title.
function sortWithinTrack(courses) {
  return [...courses].sort((a, b) => {
    const sa = a.semester_number ?? 999;
    const sb = b.semester_number ?? 999;
    if (sa !== sb) return sa - sb;
    return (a.title || "").localeCompare(b.title || "");
  });
}

function groupByTrack(courses) {
  const groups = {};
  courses.forEach((c) => {
    const key = c.track || "other";
    (groups[key] = groups[key] || []).push(c);
  });
  return groups;
}

function card(course, opts) {
  const track = trackNames[course.track] || course.track || "Course";
  const semester = course.semester_number ? `Semester ${course.semester_number}` : "Open track";
  // On the course-index page, link through to the track listing; on a track
  // page (opts.inTrack), link straight to this course's own module list.
  const href = opts && opts.inTrack
    ? `/course-detail?course=${course.id}`
    : `/course-track?track=${encodeURIComponent(course.track || "")}`;
  const label = opts && opts.inTrack ? "View modules →" : opts && opts.webinar ? "View details →" : "View track";
  const publicHref = opts && opts.webinar ? `/course-detail?course=${course.id}` : href;
  return `<article class="card" style="padding:16px;margin:10px 0">
    ${course.poster_url ? `<img src="${esc(course.poster_url)}" alt="" style="width:100%;max-height:150px;object-fit:cover;border-radius:8px;margin-bottom:10px">` : ""}
    <div style="font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">${esc(track)} · ${esc(semester)}</div>
    <h2 style="font-size:19px;margin:5px 0 6px">${esc(course.title)}</h2>
    ${course.description ? `<p style="margin:0;color:var(--muted)">${esc(course.description)}</p>` : ""}
    <p style="margin:12px 0 0"><a class="cta" href="${publicHref}">${label}</a></p>
  </article>`;
}

function sectionHeading(label) {
  return `<h2 style="margin:28px 0 6px;font-size:16px;letter-spacing:.03em;text-transform:uppercase;color:var(--muted)">${esc(label)}</h2>`;
}

async function renderCourseIndex() {
  const box = document.querySelector("#public-course-catalog"); if (!box) return;
  try {
    const [courses, webinars] = await Promise.all([loadPublishedCourses(), loadPublishedWebinars()]);
    if (!courses.length && !webinars.length) { box.innerHTML = `<p>No published courses or webinars are available yet.</p>`; return; }
    const groups = groupByTrack(courses);
    const orderedKeys = [...TRACK_ORDER, ...Object.keys(groups).filter((k) => !TRACK_ORDER.includes(k))];
    const courseHtml = orderedKeys
      .filter((key) => groups[key] && groups[key].length)
      .map((key) => {
        const label = TRACK_SECTION_LABEL[key] || trackNames[key] || key;
        const sorted = sortWithinTrack(groups[key]);
        return sectionHeading(label) + sorted.map((c) => card(c, { inTrack: false })).join("");
      }).join("");
    const webinarHtml = webinars.length
      ? sectionHeading("Webinars & Live Sessions") + webinars.map((w) => card(w, { webinar: true })).join("")
      : "";
    box.innerHTML = courseHtml + webinarHtml;
  } catch (error) {
    box.innerHTML = `<p role="alert">Courses are temporarily unavailable. Please try again later.</p>`;
    console.error("Public course catalog failed", error);
  }
}

async function renderTrack() {
  const box = document.querySelector("#public-track-catalog"); if (!box) return;
  try {
    const courses = sortWithinTrack((await loadPublishedCourses()).filter((course) => course.track === trackKey));
    const name = trackNames[trackKey] || trackKey || "Course track";
    document.title = `${name} | JurisCraft AI`;
    const title = document.querySelector("#public-track-title"); if (title) title.textContent = name;
    box.innerHTML = courses.length ? courses.map((c) => card(c, { inTrack: true })).join("") : `<p>No published courses are available in this track yet.</p>`;
  } catch (error) {
    box.innerHTML = `<p role="alert">This course track is temporarily unavailable. Please try again later.</p>`;
    console.error("Public course track failed", error);
  }
}

renderCourseIndex();
renderTrack();
