// =====================================================================
// JurisCraft — Case Law Archive (list/filter/paginate) + Reader
// Wired the same way as legal-library.js: imports supabase/esc/$ from
// app-main.js, renders into a container already in the host HTML page.
// =====================================================================
import { $, supabase, esc } from "./app-main.js";

const PAGE_SIZE = 10;
let state = { year: null, courtLevel: null, province: null, judgeId: null, q: null, page: 1 };

// ---- URL <-> state sync (shareable/bookmarkable filtered views) ------
function stateFromUrl() {
  const p = new URLSearchParams(location.search);
  state = {
    year: p.get("year") || null,
    courtLevel: p.get("court") || null,   // "Supreme Court" | "High Court" | "Federal Shariat Court" | "Tribunal"
    province: p.get("province") || null,  // e.g. "Sindh"
    judgeId: p.get("judge") || null,
    q: p.get("q") || null,
    page: Math.max(1, parseInt(p.get("page") || "1", 10) || 1),
  };
}
function urlFromState(replace = false) {
  const p = new URLSearchParams();
  if (state.year) p.set("year", state.year);
  if (state.courtLevel) p.set("court", state.courtLevel);
  if (state.province) p.set("province", state.province);
  if (state.judgeId) p.set("judge", state.judgeId);
  if (state.q) p.set("q", state.q);
  if (state.page > 1) p.set("page", String(state.page));
  const url = `${location.pathname}?${p.toString()}`;
  history[replace ? "replaceState" : "pushState"](null, "", url);
}

// ---- Data loading ------------------------------------------------------
let _judgesCache = null;
async function loadJudgesForFilter() {
  if (_judgesCache) return _judgesCache;
  const { data } = await supabase.from("judges").select("id,name").order("name");
  _judgesCache = data || [];
  return _judgesCache;
}

async function loadPage() {
  let query = supabase
    .from("case_law_judgments")
    .select(
      "id,citation_text,case_title,court_label,province,case_number,decision_date,bench,summary_short,summary,subject_tags,pdf_url,verification_status",
      { count: "exact" }
    )
    .eq("is_published", true)
    .eq("verification_status", "verified") // excludes 'not_yet_verified' and 'flagged' alike
    .order("decision_date", { ascending: false });

  if (state.year) {
    query = query.gte("decision_date", `${state.year}-01-01`).lte("decision_date", `${state.year}-12-31`);
  }
  if (state.courtLevel === "Supreme Court") query = query.eq("court_label", "Supreme Court of Pakistan");
  else if (state.courtLevel === "High Court") query = query.ilike("court_label", "%High Court%");
  else if (state.courtLevel === "Federal Shariat Court") query = query.eq("court_label", "Federal Shariat Court");
  if (state.province) query = query.eq("province", state.province);
  if (state.judgeId) {
    const { data: links } = await supabase.from("case_law_judgment_judges").select("judgment_id").eq("judge_id", state.judgeId);
    const ids = (links || []).map(l => l.judgment_id);
    query = query.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  if (state.q) query = query.textSearch("search_vector", state.q, { type: "websearch" });

  const from = (state.page - 1) * PAGE_SIZE;
  const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
  if (error) { console.error(error); return { rows: [], total: 0 }; }
  return { rows: data || [], total: count || 0 };
}

// ---- Rendering -----------------------------------------------------
function cardHtml(row) {
  const date = row.decision_date ? new Date(row.decision_date).toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric" }) : "—";
  const bench = Array.isArray(row.bench) && row.bench.length ? row.bench.join(", ") : "";
  return `
  <li class="cl-card" data-id="${esc(row.id)}">
    <a class="cl-card-title" href="/case-law-reader.html?id=${esc(row.id)}">${esc(row.case_title)}</a>
    <div class="cl-card-meta">
      <span>${esc(row.court_label || "")}</span>
      ${row.province ? `<span>· ${esc(row.province)}</span>` : ""}
      <span>· ${esc(date)}</span>
      ${row.citation_text ? `<span>· ${esc(row.citation_text)}</span>` : ""}
    </div>
    ${bench ? `<div class="cl-card-bench">Bench: ${esc(bench)}</div>` : ""}
    <p class="cl-card-summary">${esc(row.summary_short || row.summary || "").slice(0, 220)}</p>
  </li>`;
}

function paginationHtml(total) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const cur = state.page;
  return `
  <nav class="cl-pagination" aria-label="Case law pages">
    <button class="cl-page-btn" data-page="${cur - 1}" ${cur <= 1 ? "disabled" : ""}>Previous</button>
    <span class="cl-page-jump">
      Page <input type="number" id="cl-page-input" min="1" max="${pages}" value="${cur}" style="width:4em"> of ${pages}
    </span>
    <button class="cl-page-btn" data-page="${cur + 1}" ${cur >= pages ? "disabled" : ""}>Next</button>
  </nav>`;
}

async function renderFilters() {
  const judges = await loadJudgesForFilter();
  const bar = $("#cl-filters");
  if (!bar) return;
  bar.innerHTML = `
    <select id="cl-f-year"><option value="">All years</option>${[2026,2025,2024].map(y => `<option value="${y}" ${state.year == y ? "selected" : ""}>${y}</option>`).join("")}</select>
    <select id="cl-f-court">
      <option value="">All courts</option>
      <option value="Supreme Court" ${state.courtLevel === "Supreme Court" ? "selected" : ""}>Supreme Court</option>
      <option value="High Court" ${state.courtLevel === "High Court" ? "selected" : ""}>High Courts</option>
      <option value="Federal Shariat Court" ${state.courtLevel === "Federal Shariat Court" ? "selected" : ""}>Federal Shariat Court</option>
    </select>
    <select id="cl-f-province">
      <option value="">All provinces</option>
      ${["Sindh","Punjab","Khyber Pakhtunkhwa","Balochistan","Islamabad","Federal"].map(p => `<option value="${p}" ${state.province === p ? "selected" : ""}>${p}</option>`).join("")}
    </select>
    <select id="cl-f-judge">
      <option value="">All judges</option>
      ${judges.map(j => `<option value="${j.id}" ${state.judgeId === j.id ? "selected" : ""}>${esc(j.name)}</option>`).join("")}
    </select>
    <input id="cl-f-q" type="search" placeholder="Search case law…" value="${esc(state.q || "")}">
  `;
  bar.querySelectorAll("select, input").forEach(el => {
    el.addEventListener("change", () => {
      state.year = $("#cl-f-year").value || null;
      state.courtLevel = $("#cl-f-court").value || null;
      state.province = $("#cl-f-province").value || null;
      state.judgeId = $("#cl-f-judge").value || null;
      state.page = 1;
      urlFromState(); render();
    });
  });
  $("#cl-f-q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { state.q = e.target.value.trim() || null; state.page = 1; urlFromState(); render(); }
  });
}

async function render() {
  const list = $("#cl-results");
  const pager = $("#cl-pager");
  if (!list) return;
  list.innerHTML = `<li class="state-msg">Loading…</li>`;
  const { rows, total } = await loadPage();
  list.innerHTML = rows.length ? rows.map(cardHtml).join("") : `<li class="state-msg">No published case law matches these filters yet.</li>`;
  if (pager) {
    pager.innerHTML = paginationHtml(total);
    pager.querySelectorAll(".cl-page-btn").forEach(btn => btn.addEventListener("click", () => {
      const p = parseInt(btn.dataset.page, 10);
      if (p >= 1) { state.page = p; urlFromState(); render(); }
    }));
    const input = $("#cl-page-input");
    input?.addEventListener("change", () => {
      const p = Math.max(1, parseInt(input.value, 10) || 1);
      state.page = p; urlFromState(); render();
    });
  }
}

export async function initCaseLawArchive() {
  stateFromUrl();
  await renderFilters();
  await render();
  window.addEventListener("popstate", async () => { stateFromUrl(); await renderFilters(); await render(); });
}
