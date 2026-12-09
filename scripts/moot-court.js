// Moot Court Memorial — split out of app-main.js (prototype builder + its
// Supabase-backed persistence onto drafting_sessions.facts.moot). Kept as one
// file because both halves share the single MOOT state object.
//
// Shared utilities below are the SAME functions app-main.js uses everywhere
// else — they're imported, not copied, so there is exactly one implementation
// of each. `toast` and `confirmModal` are NOT imported because they're
// declared as plain globals by /scripts/app-part2.js (a classic, non-module
// <script> loaded before this one) — module scripts can still see them
// because they attach to the shared window global, same as before the split.
import { $, esc, attachMicButtons, supabase, jcErrMsg, dim, PARTY_ROLES } from "./app-main.js";

// ======== Moot Court Memorial (PROTOTYPE — no persistence yet) ========
const WRIT_LABELS = { habeas_corpus:"Habeas Corpus", mandamus:"Mandamus", certiorari:"Certiorari", prohibition:"Prohibition", quo_warranto:"Quo Warranto", declaratory_199_1c:"Article 199(1)(c) — Fundamental Rights", other:"Other constitutional relief" };
const MOOT = {
  sessionId: null,
  writ: "certiorari", side: "petitioner",
  court: "", wpno: "", caseTitle: "", group: "", course: "", date: "", counsel: "",
  parties: [{ role: "Petitioner", name: "", desc: "" }, { role: "Respondent", name: "", desc: "" }],
  abbrevs: [{ abbr: "", meaning: "" }],
  authorities: [{ category: "Constitutional Provisions and Statutes", text: "" }],
  jurisdiction: [""], facts: [""],
  issues: [{ title: "Issue I: ", summary: "", subpoints: [{ heading: "A. ", body: "" }], conclusion: "" }],
  counters: [""], prayer: [""]
};
let mootReady = false, mootViewMode = "preview";
export function initMoot() {
  if (mootReady) return; mootReady = true;
  $("#moot-side-toggle").addEventListener("click", (e) => {
    const b = e.target.closest("[data-moot-side]"); if (!b) return;
    MOOT.side = b.dataset.mootSide;
    $("#moot-side-toggle").querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
  });
  $("#moot-view-toggle").addEventListener("click", (e) => {
    const b = e.target.closest("[data-moot-view]"); if (!b) return;
    mootSetView(b.dataset.mootView);
  });
  ["court","wpno","case-title","group","course","date","counsel"].forEach(k => {
    const el = $("#moot-" + k); const key = k.replace(/-([a-z])/g, (_,c)=>c.toUpperCase());
    el.addEventListener("input", () => { MOOT[key] = el.value; });
  });
  renderMootParties(); renderMootAbbrevs(); renderMootAuthorities();
  renderMootList("jurisdiction"); renderMootList("facts"); renderMootList("counters"); renderMootList("prayer");
  renderMootIssues();
}
function mootSetView(view) {
  mootViewMode = view;
  $("#moot-preview").style.display = view === "preview" ? "" : "none";
  $("#moot-code-text").style.display = view === "code" ? "" : "none";
  $("#moot-view-toggle").querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.mootView === view));
  if (view === "code") $("#moot-code-text").value = mootAssemble();
}
function renderMootParties() {
  const box = $("#moot-parties");
  box.innerHTML = MOOT.parties.map((p, i) => `
    <div class="field-row" style="grid-template-columns:1fr 2fr 2fr auto;align-items:end">
      <div class="field-group" style="margin-bottom:0"><select class="input" data-mp="role" data-i="${i}">${PARTY_ROLES.map(r => `<option ${p.role===r?"selected":""}>${esc(r)}</option>`).join("")}</select></div>
      <div class="field-group" style="margin-bottom:0"><input class="input" data-mp="name" data-i="${i}" placeholder="Name" value="${esc(p.name)}"></div>
      <div class="field-group" style="margin-bottom:0"><input class="input" data-mp="desc" data-i="${i}" placeholder="e.g. through the Secretary, Ministry of Interior" value="${esc(p.desc)}"></div>
      <button class="btn-icon" data-mp-del="${i}"><span class="ic ic-sm ic-x"></span></button>
    </div>`).join("");
  box.querySelectorAll("[data-mp]").forEach(el => el.addEventListener("input", (e) => { MOOT.parties[+e.target.dataset.i][e.target.dataset.mp] = e.target.value; }));
  box.querySelectorAll("[data-mp-del]").forEach(b => b.addEventListener("click", () => { MOOT.parties.splice(+b.dataset.mpDel, 1); renderMootParties(); }));
}
function renderMootAbbrevs() {
  const box = $("#moot-abbrevs");
  box.innerHTML = MOOT.abbrevs.map((a, i) => `
    <div class="field-row" style="grid-template-columns:1fr 3fr auto;align-items:end">
      <div class="field-group" style="margin-bottom:0"><input class="input" data-ab="abbr" data-i="${i}" placeholder="e.g. NBR" value="${esc(a.abbr)}"></div>
      <div class="field-group" style="margin-bottom:0"><input class="input" data-ab="meaning" data-i="${i}" placeholder="Full form" value="${esc(a.meaning)}"></div>
      <button class="btn-icon" data-ab-del="${i}"><span class="ic ic-sm ic-x"></span></button>
    </div>`).join("");
  box.querySelectorAll("[data-ab]").forEach(el => el.addEventListener("input", (e) => { MOOT.abbrevs[+e.target.dataset.i][e.target.dataset.ab] = e.target.value; }));
  box.querySelectorAll("[data-ab-del]").forEach(b => b.addEventListener("click", () => { MOOT.abbrevs.splice(+b.dataset.abDel, 1); renderMootAbbrevs(); }));
}
const AUTHORITY_CATEGORIES = ["Constitutional Provisions and Statutes","Case Law of Pakistan","Foreign Decisions (Persuasive)","International Instruments"];
function renderMootAuthorities() {
  const box = $("#moot-authorities");
  box.innerHTML = MOOT.authorities.map((a, i) => `
    <div class="field-row" style="grid-template-columns:1.3fr 3fr auto;align-items:end">
      <div class="field-group" style="margin-bottom:0"><select class="input" data-au="category" data-i="${i}">${AUTHORITY_CATEGORIES.map(c => `<option ${a.category===c?"selected":""}>${esc(c)}</option>`).join("")}</select></div>
      <div class="field-group" style="margin-bottom:0"><input class="input" data-au="text" data-i="${i}" placeholder="Exact citation — never invented" value="${esc(a.text)}"></div>
      <button class="btn-icon" data-au-del="${i}"><span class="ic ic-sm ic-x"></span></button>
    </div>`).join("");
  box.querySelectorAll("[data-au]").forEach(el => el.addEventListener("input", (e) => { MOOT.authorities[+e.target.dataset.i][e.target.dataset.au] = e.target.value; }));
  box.querySelectorAll("[data-au-del]").forEach(b => b.addEventListener("click", () => { MOOT.authorities.splice(+b.dataset.auDel, 1); renderMootAuthorities(); }));
}
function renderMootList(key) {
  const box = $("#moot-" + key);
  box.innerHTML = MOOT[key].map((v, i) => `
    <div class="field-group" style="display:flex;gap:8px;align-items:flex-start">
      <textarea class="input" rows="2" data-mic="1" data-ml="${key}" data-i="${i}" style="flex:1">${esc(v)}</textarea>
      <button class="btn-icon" data-ml-del="${key}:${i}"><span class="ic ic-sm ic-x"></span></button>
    </div>`).join("");
  box.querySelectorAll(`[data-ml="${key}"]`).forEach(el => el.addEventListener("input", (e) => { MOOT[key][+e.target.dataset.i] = e.target.value; }));
  attachMicButtons(box);
  box.querySelectorAll("[data-ml-del]").forEach(b => b.addEventListener("click", () => { const [k,i] = b.dataset.mlDel.split(":"); MOOT[k].splice(+i, 1); renderMootList(k); }));
}
function renderMootIssues() {
  const box = $("#moot-issues");
  box.innerHTML = MOOT.issues.map((iss, i) => `
    <div class="card" style="padding:12px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong style="font-size:13px">Issue ${i+1}</strong>
        <button class="btn-icon" data-iss-del="${i}"><span class="ic ic-sm ic-x"></span></button>
      </div>
      <div class="field-group"><label class="field-label">Title</label><input class="input" data-iss="title" data-i="${i}" value="${esc(iss.title)}"></div>
      <div class="field-group"><label class="field-label">Summary of argument (one paragraph)</label><textarea class="input" rows="2" data-mic="1" data-iss="summary" data-i="${i}">${esc(iss.summary)}</textarea></div>
      <div id="moot-sub-${i}"></div>
      <button class="btn btn-ghost btn-sm" data-iss-sub-add="${i}">+ Add sub-point (A, B, C…)</button>
      <div class="field-group" style="margin-top:8px"><label class="field-label">Conclusion on this issue</label><textarea class="input" rows="2" data-mic="1" data-iss="conclusion" data-i="${i}">${esc(iss.conclusion)}</textarea></div>
    </div>`).join("");
  MOOT.issues.forEach((iss, i) => renderMootSubpoints(i));
  attachMicButtons(box);
  box.querySelectorAll("[data-iss]").forEach(el => el.addEventListener("input", (e) => { MOOT.issues[+e.target.dataset.i][e.target.dataset.iss] = e.target.value; }));
  box.querySelectorAll("[data-iss-del]").forEach(b => b.addEventListener("click", () => { MOOT.issues.splice(+b.dataset.issDel, 1); renderMootIssues(); }));
  box.querySelectorAll("[data-iss-sub-add]").forEach(b => b.addEventListener("click", () => {
    const idx = +b.dataset.issSubAdd; const letter = String.fromCharCode(65 + MOOT.issues[idx].subpoints.length);
    MOOT.issues[idx].subpoints.push({ heading: letter + ". ", body: "" }); renderMootSubpoints(idx);
  }));
}
function renderMootSubpoints(issueIdx) {
  const box = $("#moot-sub-" + issueIdx); if (!box) return;
  box.innerHTML = MOOT.issues[issueIdx].subpoints.map((sp, j) => `
    <div class="field-row" style="grid-template-columns:1fr 3fr auto;align-items:start;margin-top:6px">
      <input class="input" data-sp="heading" data-ii="${issueIdx}" data-ji="${j}" value="${esc(sp.heading)}">
      <textarea class="input" rows="2" data-mic="1" data-sp="body" data-ii="${issueIdx}" data-ji="${j}">${esc(sp.body)}</textarea>
      <button class="btn-icon" data-sp-del="${issueIdx}:${j}"><span class="ic ic-sm ic-x"></span></button>
    </div>`).join("");
  attachMicButtons(box);
  box.querySelectorAll("[data-sp]").forEach(el => el.addEventListener("input", (e) => { MOOT.issues[+e.target.dataset.ii].subpoints[+e.target.dataset.ji][e.target.dataset.sp] = e.target.value; }));
  box.querySelectorAll("[data-sp-del]").forEach(b => b.addEventListener("click", () => { const [ii,ji] = b.dataset.spDel.split(":"); MOOT.issues[+ii].subpoints.splice(+ji, 1); renderMootSubpoints(+ii); }));
}
function mootAssemble() {
  const sideLabel = MOOT.side === "petitioner" ? "PETITIONER" : "RESPONDENTS";
  const petitioners = MOOT.parties.filter(p => p.role === "Petitioner");
  const respondents = MOOT.parties.filter(p => p.role === "Respondent");
  const L = [];
  L.push((MOOT.court || "IN THE _____ HIGH COURT, _____").toUpperCase());
  petitioners.forEach(p => L.push((p.name || "__________").toUpperCase()));
  L.push("... Petitioner" + (petitioners.length > 1 ? "s" : ""));
  L.push("Versus");
  respondents.forEach((r, i) => L.push((i+1) + ".\t" + (r.name || "__________") + (r.desc ? ", " + r.desc + "." : "")));
  L.push("... Respondent" + (respondents.length > 1 ? "s" : ""));
  L.push("", "WRIT PETITION", "UNDER ARTICLE 199 OF THE CONSTITUTION OF THE ISLAMIC REPUBLIC OF PAKISTAN, 1973");
  L.push("[" + WRIT_LABELS[MOOT.writ] + "]");
  L.push("MEMORIAL ON BEHALF OF THE " + sideLabel);
  if (MOOT.group) L.push("GROUP NO. " + MOOT.group);
  if (MOOT.course) L.push(MOOT.course);
  L.push("", "TABLE OF CONTENTS", "LIST OF ABBREVIATIONS", "INDEX OF AUTHORITIES", "STATEMENT OF JURISDICTION", "STATEMENT OF FACTS", "ISSUES RAISED", "SUMMARY OF ARGUMENTS", "ARGUMENTS ADVANCED",
    ...MOOT.issues.map(iss => "  " + iss.title), "ANTICIPATED COUNTER-ARGUMENTS", "PRAYER");
  L.push("", "LIST OF ABBREVIATIONS");
  MOOT.abbrevs.filter(a => a.abbr).forEach(a => L.push(a.abbr + "\t" + a.meaning));
  L.push("", "INDEX OF AUTHORITIES");
  AUTHORITY_CATEGORIES.forEach(cat => {
    const items = MOOT.authorities.filter(a => a.category === cat && a.text);
    if (items.length) { L.push(cat + ":"); items.forEach((a,i) => L.push((i+1) + ".\t" + a.text)); }
  });
  L.push("", "STATEMENT OF JURISDICTION");
  MOOT.jurisdiction.filter(Boolean).forEach(t => L.push("That " + t));
  L.push("", "STATEMENT OF FACTS");
  MOOT.facts.filter(Boolean).forEach(t => L.push("That " + t));
  L.push("", "ISSUES RAISED");
  MOOT.issues.forEach(iss => L.push(iss.title));
  L.push("", "SUMMARY OF ARGUMENTS");
  MOOT.issues.forEach(iss => { if (iss.summary) L.push("On " + iss.title.replace(/:.*/, "") + ". " + iss.summary); });
  L.push("", "ARGUMENTS ADVANCED");
  MOOT.issues.forEach(iss => {
    L.push("", iss.title.toUpperCase());
    iss.subpoints.forEach(sp => { L.push(sp.heading); if (sp.body) L.push(sp.body); });
    if (iss.conclusion) L.push("Conclusion: " + iss.conclusion);
  });
  L.push("", "ANTICIPATED COUNTER-ARGUMENTS");
  MOOT.counters.filter(Boolean).forEach(t => L.push("\u2022 " + t));
  L.push("", "PRAYER", "In view of the above, it is most respectfully prayed that this Honourable Court may be pleased to:");
  MOOT.prayer.filter(Boolean).forEach(t => L.push("\u2022 " + t));
  L.push("", sideLabel === "PETITIONER" ? "Petitioner" : "Respondents", "Through Counsel" + (MOOT.group ? ", Group No. " + MOOT.group : ""));
  (MOOT.counsel || "").split("\n").map(s=>s.trim()).filter(Boolean).forEach(c => L.push(c));
  if (MOOT.date) L.push(MOOT.date);
  return L.join("\n");
}
export function mootGenerate() {
  const html = mootAssemble().split("\n").map(l => l ? `<p style="margin:4px 0">${esc(l)}</p>` : `<div style="height:10px"></div>`).join("");
  $("#moot-preview").innerHTML = html;
  $("#moot-gen-msg").style.color = "var(--ok)"; $("#moot-gen-msg").textContent = "Assembled below — nothing saved yet (prototype).";
  if (mootViewMode === "code") $("#moot-code-text").value = mootAssemble();
}
export async function mootCopy() {
  const text = mootAssemble();
  try { await navigator.clipboard.writeText(text); toast("Memorial text copied to clipboard."); }
  catch (_) {
    const ta = document.createElement("textarea"); ta.value = text; ta.style.position="fixed"; ta.style.opacity="0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Memorial text copied to clipboard."); } catch(e){ toast("Could not copy — select manually.", true); }
    document.body.removeChild(ta);
  }
}
// ======== Moot Court Memorial — persistence onto drafting_sessions (facts.moot) ========
const MOOT_DOC_TYPE_NAME = "Moot Court Memorial (Constitutional)";
let mootDocTypeId = null, mootSessionsListVisible = false;
async function mootResolveDocTypeId() {
  if (mootDocTypeId) return mootDocTypeId;
  const { data, error } = await supabase.from("document_types").select("id").eq("name", MOOT_DOC_TYPE_NAME).maybeSingle();
  if (error || !data) { toast("Setup needed: run the Moot Court Memorial SQL migration first (document_types row missing).", true); return null; }
  mootDocTypeId = data.id;
  return mootDocTypeId;
}
function mootSetSaveButtonLabel() {
  const b = document.querySelector("[data-act='moot-save']");
  if (b) b.textContent = MOOT.sessionId ? "Update memorial" : "Save memorial";
}
export async function mootSaveSession() {
  const msg = $("#moot-gen-msg"); if (msg) { msg.style.color = ""; msg.textContent = "Saving…"; }
  const docTypeId = await mootResolveDocTypeId();
  if (!docTypeId) { if (msg) msg.textContent = ""; return; }
  const { sessionId, ...mootData } = MOOT;
  const payload = { document_type_id: docTypeId, facts: { moot: mootData }, status: "draft" };
  let id = MOOT.sessionId, r;
  if (id) r = await supabase.from("drafting_sessions").update(payload).eq("id", id);
  else { r = await supabase.from("drafting_sessions").insert(payload).select("id").single(); if (!r.error) id = r.data.id; }
  if (r.error) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(r.error); } return; }
  MOOT.sessionId = id;
  mootSetSaveButtonLabel();
  if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Memorial saved."; }
  toast("Memorial saved.");
  if (mootSessionsListVisible) mootLoadSessionsList();
}
export async function mootToggleSessionsList() {
  mootSessionsListVisible = !mootSessionsListVisible;
  const box = $("#moot-sessions-list"); const btn = document.querySelector("[data-act='moot-toggle-sessions']");
  if (box) box.style.display = mootSessionsListVisible ? "" : "none";
  if (btn) btn.textContent = mootSessionsListVisible ? "Hide saved memorials" : "Show saved memorials";
  if (mootSessionsListVisible) await mootLoadSessionsList();
}
async function mootLoadSessionsList() {
  const box = $("#moot-sessions-list"); if (!box) return;
  box.innerHTML = `<div class="state-msg">Loading…</div>`;
  const docTypeId = await mootResolveDocTypeId();
  if (!docTypeId) { box.innerHTML = ""; return; }
  const { data, error } = await supabase.from("drafting_sessions")
    .select("id,status,created_at,updated_at,facts").eq("document_type_id", docTypeId)
    .order("updated_at", { ascending: false });
  if (error) { box.innerHTML = dim(jcErrMsg(error)); return; }
  if (!data.length) { box.innerHTML = `<div class="empty-box">No saved memorials yet.</div>`; return; }
  box.innerHTML = `<table class="dtable"><thead><tr><th>Case title</th><th>Side</th><th>Status</th><th>Last updated</th><th></th></tr></thead><tbody>` +
    data.map(d => {
      const m = (d.facts && d.facts.moot) || {};
      return `<tr ${d.id === MOOT.sessionId ? 'style="background:var(--accent-soft)"' : ""}>
        <td class="row-title">${esc(m.caseTitle || "—")}</td>
        <td class="row-sub">${esc(m.side || "—")}</td>
        <td class="row-sub">${esc(d.status)}</td>
        <td class="row-sub">${new Date(d.updated_at || d.created_at).toLocaleString()}</td>
        <td style="white-space:nowrap">
          <button class="btn btn-ghost btn-sm" data-moot-open-session="${d.id}">${d.id === MOOT.sessionId ? "Open (current)" : "Open"}</button>
          <button class="btn-icon" data-moot-del-session="${d.id}" title="Delete"><span class="ic ic-sm ic-x" style="color:var(--danger)"></span></button>
        </td></tr>`;
    }).join("") + `</tbody></table>`;
}
export async function mootOpenSession(id) {
  const { data: s, error } = await supabase.from("drafting_sessions").select("*").eq("id", id).single();
  if (error || !s || !s.facts || !s.facts.moot) { toast(jcErrMsg(error) || "Memorial not found.", true); return; }
  const m = s.facts.moot;
  Object.assign(MOOT, {
    sessionId: s.id, writ: m.writ || "certiorari", side: m.side || "petitioner",
    court: m.court || "", wpno: m.wpno || "", caseTitle: m.caseTitle || "", group: m.group || "",
    course: m.course || "", date: m.date || "", counsel: m.counsel || "",
    parties: Array.isArray(m.parties) && m.parties.length ? m.parties : [{ role: "Petitioner", name: "", desc: "" }, { role: "Respondent", name: "", desc: "" }],
    abbrevs: Array.isArray(m.abbrevs) && m.abbrevs.length ? m.abbrevs : [{ abbr: "", meaning: "" }],
    authorities: Array.isArray(m.authorities) && m.authorities.length ? m.authorities : [{ category: AUTHORITY_CATEGORIES[0], text: "" }],
    jurisdiction: Array.isArray(m.jurisdiction) && m.jurisdiction.length ? m.jurisdiction : [""],
    facts: Array.isArray(m.facts) && m.facts.length ? m.facts : [""],
    issues: Array.isArray(m.issues) && m.issues.length ? m.issues : [{ title: "Issue I: ", summary: "", subpoints: [{ heading: "A. ", body: "" }], conclusion: "" }],
    counters: Array.isArray(m.counters) && m.counters.length ? m.counters : [""],
    prayer: Array.isArray(m.prayer) && m.prayer.length ? m.prayer : [""],
  });
  ["court","wpno","caseTitle","group","course","date","counsel"].forEach(k => {
    const id2 = "moot-" + k.replace(/([A-Z])/g, "-$1").toLowerCase();
    const el = $("#" + id2); if (el) el.value = MOOT[k] || "";
  });
  const writEl = $("#moot-writ"); if (writEl) writEl.value = MOOT.writ;
  document.querySelectorAll("#moot-side-toggle button").forEach(b => b.classList.toggle("active", b.dataset.mootSide === MOOT.side));
  renderMootParties(); renderMootAbbrevs(); renderMootAuthorities();
  renderMootList("jurisdiction"); renderMootList("facts"); renderMootList("counters"); renderMootList("prayer");
  renderMootIssues();
  mootSetSaveButtonLabel();
  mootGenerate();
  toast("Memorial loaded.");
  if (mootSessionsListVisible) mootLoadSessionsList();
}
export async function mootDeleteSession(id) {
  if (!(await confirmModal("Delete this memorial?", "This permanently removes the saved memorial. This cannot be undone."))) return;
  const r = await supabase.from("drafting_sessions").delete().eq("id", id);
  if (r.error) { toast(jcErrMsg(r.error), true); return; }
  toast("Memorial deleted.");
  if (MOOT.sessionId === id) { MOOT.sessionId = null; mootSetSaveButtonLabel(); }
  mootLoadSessionsList();
}
