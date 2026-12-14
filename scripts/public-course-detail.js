// Public (signed-out) course curriculum pages: course-detail.html, module-detail.html,
// lecture.html, quiz.html. Each render function below no-ops if its page's container
// isn't present, so this one file can be safely imported by all four pages — same
// pattern as public-course-catalog.js.
import "./jc-supabase.js";

const supabase = window.jcSupabase;
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const params = new URLSearchParams(location.search);
const LOGIN_HREF = "/login";

function badge(isFree) {
  return isFree
    ? `<span class="jc-badge jc-badge--free">Free</span>`
    : `<span class="jc-badge jc-badge--paid">🔒 Paid</span>`;
}
function loginBtn(label, extraStyle) {
  return `<a href="${LOGIN_HREF}" class="cta jc-login-btn" style="${extraStyle || ""}">${esc(label || "Login to access")}</a>`;
}
function backLink(href, label) {
  return `<p style="margin:18px 0"><a href="${esc(href)}">← ${esc(label)}</a></p>`;
}

// ---- data access -----------------------------------------------------
async function loadCourse(courseId) {
  const { data, error } = await supabase.from("courses")
    .select("id,title,title_ur,track,semester_number,description,poster_url,format")
    .eq("id", courseId).eq("status", "published").single();
  if (error) throw error;
  return data;
}
async function loadModules(courseId) {
  const { data, error } = await supabase.from("course_modules")
    .select("id,title,title_ur,sort_order,status").eq("course_id", courseId).eq("status", "published").order("sort_order");
  if (error) throw error;
  return data || [];
}
async function loadAccessRules(courseId) {
  // Non-fatal: if this table isn't publicly readable, treat every module as open
  // rather than breaking the page — better to show the curriculum than nothing.
  const { data, error } = await supabase.from("course_access_rules")
    .select("module_id,access_level,preview_enabled").eq("course_id", courseId);
  if (error) return {};
  const map = {};
  (data || []).forEach((r) => { map[r.module_id] = r; });
  return map;
}
function isModuleFree(rule) {
  if (!rule) return true; // no explicit rule recorded for this module -> treat as open
  if (rule.access_level === "free") return true;
  return !!rule.preview_enabled;
}
async function loadModule(moduleId) {
  const { data, error } = await supabase.from("course_modules")
    .select("id,title,title_ur,course_id,sort_order").eq("id", moduleId).eq("status", "published").single();
  if (error) throw error;
  return data;
}
async function loadUnits(moduleId) {
  const { data, error } = await supabase.from("course_units")
    .select("id,title,sort_order,status").eq("module_id", moduleId).eq("status", "published").order("sort_order");
  if (error) throw error;
  return data || [];
}
async function loadLectures(unitIds) {
  if (!unitIds.length) return [];
  const { data, error } = await supabase.from("lectures")
    .select("id,unit_id,title,duration_minutes,sort_order,status").in("unit_id", unitIds).eq("status", "published").order("sort_order");
  if (error) return [];
  return data || [];
}
async function loadQuizzes(courseId) {
  const { data, error } = await supabase.from("quizzes").select("id,title,unit_id,course_id,quiz_kind").eq("course_id", courseId);
  if (error) return [];
  return data || [];
}
async function loadLecture(id) {
  const { data, error } = await supabase.from("lectures")
    .select("id,title,duration_minutes,video_url,unit_id,status").eq("id", id).eq("status", "published").single();
  if (error) throw error;
  return data;
}
async function loadQuiz(id) {
  const { data, error } = await supabase.from("quizzes").select("id,title,quiz_kind,course_id,unit_id").eq("id", id).single();
  if (error) throw error;
  return data;
}

// ---- row/card renderers ------------------------------------------------
function moduleCard(course, module, free) {
  return `<article class="card jc-row-card">
    <div>
      <div class="jc-eyebrow-sm">Module ${module.sort_order ?? ""}</div>
      <h2 class="jc-row-title">${esc(module.title)}</h2>
      ${module.title_ur ? `<p lang="ur" dir="rtl" class="jc-row-sub">${esc(module.title_ur)}</p>` : ""}
    </div>
    <div class="jc-row-action">
      ${badge(free)}
      ${free
        ? `<a class="cta jc-row-btn" href="/module-detail?module=${module.id}&course=${course.id}">View module →</a>`
        : loginBtn("Login to unlock", "margin-top:8px")}
    </div>
  </article>`;
}
function lectureRow(lecture, free) {
  return `<div class="jc-sub-row">
    <div>▶ ${esc(lecture.title)}${lecture.duration_minutes ? ` <span class="jc-muted-sm">· ${lecture.duration_minutes} min</span>` : ""}</div>
    ${free ? `<a class="cta jc-row-btn-sm" href="/lecture?lecture=${lecture.id}">Watch →</a>` : loginBtn("Login", "")}
  </div>`;
}
function quizRow(quiz) {
  return `<div class="jc-sub-row">
    <div>📝 ${esc(quiz.title)} <span class="jc-muted-sm">· ${quiz.quiz_kind === "course_final" ? "Final quiz" : "Quiz"}</span></div>
    ${loginBtn("Login to attempt", "")}
  </div>`;
}
function unitBlock(unit, lectures, quizzes, free) {
  const unitLectures = lectures.filter((l) => l.unit_id === unit.id);
  const unitQuizzes = quizzes.filter((q) => q.unit_id === unit.id);
  return `<article class="card jc-unit-card">
    <h3 class="jc-unit-title">${esc(unit.title)}</h3>
    ${unitLectures.map((l) => lectureRow(l, free)).join("") || `<p class="jc-muted-sm" style="margin:8px 0">Lectures coming soon.</p>`}
    ${unitQuizzes.map(quizRow).join("")}
  </article>`;
}

// ---- page: course-detail.html ------------------------------------------
async function renderCourseDetail() {
  const box = document.querySelector("#course-detail-box"); if (!box) return;
  const courseId = params.get("course");
  if (!courseId) { box.innerHTML = `<p role="alert">No course selected.</p>`; return; }
  try {
    const course = await loadCourse(courseId);
    document.title = `${course.title} | JurisCraft AI`;
    const titleEl = document.querySelector("#course-detail-title"); if (titleEl) titleEl.textContent = course.title;
    const eyebrowEl = document.querySelector("#course-detail-kind");
    if (eyebrowEl) eyebrowEl.textContent = course.format === "webinar" ? "Webinar / Live Session" : "Course";
    const descEl = document.querySelector("#course-detail-desc"); if (descEl) descEl.textContent = course.description || "";
    const backEl = document.querySelector("#course-detail-back");
    if (backEl) backEl.outerHTML = backLink(course.format === "webinar" ? "/courses" : `/course-track?track=${encodeURIComponent(course.track || "")}`, course.format === "webinar" ? "Back to courses and webinars" : "Back to track");
    const [modules, rules] = await Promise.all([loadModules(courseId), loadAccessRules(courseId)]);
    box.innerHTML = modules.length
      ? modules.map((m) => moduleCard(course, m, isModuleFree(rules[m.id]))).join("")
      : `<p>Modules for this course are being prepared — check back soon.</p>`;
  } catch (error) {
    box.innerHTML = `<p role="alert">This course is temporarily unavailable. Please try again later.</p>`;
    console.error("Course detail failed", error);
  }
}

// ---- page: module-detail.html -------------------------------------------
async function renderModuleDetail() {
  const box = document.querySelector("#module-detail-box"); if (!box) return;
  const moduleId = params.get("module");
  if (!moduleId) { box.innerHTML = `<p role="alert">No module selected.</p>`; return; }
  try {
    const module = await loadModule(moduleId);
    const rules = await loadAccessRules(module.course_id);
    const free = isModuleFree(rules[module.id]);
    document.title = `${module.title} | JurisCraft AI`;
    const titleEl = document.querySelector("#module-detail-title"); if (titleEl) titleEl.textContent = module.title;
    const backEl = document.querySelector("#module-detail-back");
    if (backEl) backEl.outerHTML = backLink(`/course-detail?course=${module.course_id}`, "Back to course");
    const units = await loadUnits(moduleId);
    const unitIds = units.map((u) => u.id);
    const [lectures, quizzes] = await Promise.all([loadLectures(unitIds), loadQuizzes(module.course_id)]);
    const notice = free ? "" : `<div class="card jc-lock-card" style="margin-bottom:14px"><p>This module's lectures and quizzes unlock after enrollment.</p>${loginBtn("Login / Enroll to unlock", "margin-top:8px")}</div>`;
    box.innerHTML = notice + (units.length
      ? units.map((u) => unitBlock(u, lectures, quizzes, free)).join("")
      : `<p>Lessons for this module are being prepared — check back soon.</p>`);
  } catch (error) {
    box.innerHTML = `<p role="alert">This module is temporarily unavailable. Please try again later.</p>`;
    console.error("Module detail failed", error);
  }
}

// ---- page: lecture.html -------------------------------------------------
async function renderLecture() {
  const box = document.querySelector("#lecture-box"); if (!box) return;
  const id = params.get("lecture");
  if (!id) { box.innerHTML = `<p role="alert">No lecture selected.</p>`; return; }
  try {
    const lecture = await loadLecture(id);
    document.title = `${lecture.title} | JurisCraft AI`;
    const titleEl = document.querySelector("#lecture-title"); if (titleEl) titleEl.textContent = lecture.title;
    box.innerHTML = `
      ${lecture.video_url
        ? `<div class="card jc-video-card"><iframe src="${esc(lecture.video_url)}" class="jc-video-frame" allowfullscreen></iframe></div>`
        : `<div class="card jc-lock-card"><p>Video for this lecture isn't available for public preview.</p></div>`}
      <div class="card jc-row-card" style="margin-top:14px">
        <p class="jc-muted-sm" style="margin:0">${lecture.duration_minutes ? lecture.duration_minutes + " min · " : ""}Sign in to mark this lecture complete and take its quiz.</p>
        ${loginBtn("Login to track progress", "")}
      </div>`;
  } catch (error) {
    box.innerHTML = `<div class="card jc-lock-card"><p>This lecture requires a workspace account.</p>${loginBtn("Login to watch", "margin-top:10px")}</div>`;
  }
}

// ---- page: quiz.html -----------------------------------------------------
async function renderQuiz() {
  const box = document.querySelector("#quiz-box"); if (!box) return;
  const id = params.get("quiz");
  if (!id) { box.innerHTML = `<p role="alert">No quiz selected.</p>`; return; }
  try {
    const quiz = await loadQuiz(id);
    document.title = `${quiz.title} | JurisCraft AI`;
    const titleEl = document.querySelector("#quiz-title"); if (titleEl) titleEl.textContent = quiz.title;
    box.innerHTML = `<div class="card jc-lock-card">
      <p class="jc-muted-sm">${quiz.quiz_kind === "course_final" ? "Final course quiz" : "Unit quiz"}</p>
      <p>Sign in to your JurisCraft workspace to attempt this quiz and save your score.</p>
      ${loginBtn("Login to attempt quiz", "margin-top:8px")}
    </div>`;
  } catch (error) {
    box.innerHTML = `<div class="card jc-lock-card"><p>This quiz requires a workspace account.</p>${loginBtn("Login", "margin-top:10px")}</div>`;
  }
}

renderCourseDetail();
renderModuleDetail();
renderLecture();
renderQuiz();
