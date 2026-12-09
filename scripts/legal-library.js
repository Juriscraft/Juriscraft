import { $, supabase, esc, jcErrMsg, session } from "./app-main.js";

// ======== Legal Library — fully Supabase-backed (PPC/CrPC/Constitution now live in statute_sections.full_text) ========
// The source text runs every sub-clause of a section together on one line — e.g.
// "...1898. (2) It extends to the whole of Pakistan..." — which is accurate to the Act but
// unreadable in a reading pane. This puts a paragraph break before each numbered sub-section
// "(1)", "(2)"... so a section reads the way it's actually printed, without touching the words.
function libFormatSectionText(text) {
  if (!text) return text;
  return text
    .replace(/\s+(?=\(\d{1,3}[A-Za-z]?\)\s)/g, "\n\n")   // before (1), (2), (3A)…
    .replace(/\n\n(?=\(\d{1,3}[A-Za-z]?\)\s*\([a-z]\)\s)/g, "") // don't break "(1) (a)…" apart
    .trim();
}
let libData = null, libReady = false, libDebounce = null;
// Single source of truth: statute_sections now holds every PPC/CrPC/Constitution section
// (bulk-imported into full_text) alongside any hand-curated rows (offence_description/
// essential_ingredients/punishment). A row counts as "curated" only once a lawyer has actually
// filled those curated fields in (via libSaveCorrection) — bulk rows fall back to full_text.
async function libLoadData() {
  if (libData) return libData;
  // Statute display order follows legal hierarchy, not alphabetical: Constitution, then
  // substantive criminal law (PPC), then criminal procedure (CrPC), civil procedure (CPC),
  // evidence (QSO), then the remaining special-law Acts, then court rules — set once in
  // statutes.display_order (see migration add_statute_display_order) so this, the statute
  // filter dropdown, and admin pickers all agree on one ordering.
  const { data: statutesData } = await supabase.from("statutes").select("id,short_name,name,display_order").order("display_order");
  libStatuteOrder = (statutesData || []);
  const orderByKey = {}; libStatuteOrder.forEach((s, i) => { orderByKey[s.short_name] = s.display_order ?? (900 + i); });
  libStatuteOrderByKey = orderByKey;

  // section_number is TEXT ("1", "109-A", "498-B"), so a plain .order("section_number") sorts
  // lexicographically ("103" before "28"). statute_sections now has two generated, indexed
  // columns that solve this permanently at the DB level: sort_key_num (the numeric part, as an
  // integer) and sort_key_suffix (the trailing letter, e.g. "A"/"B"). sort_key_num/suffix give
  // correct numeric order within each Act; the final statute grouping/order is applied
  // client-side via libStatuteOrderByKey (see libGroupByStatute), not alphabetically here.
  const { data, error } = await supabase.from("statute_sections")
    .select("id,section_number,sort_key_num,sort_key_suffix,heading,full_text,chapter_or_part,offence_description,essential_ingredients,punishment,bailable,cognizable,compoundable,notes,verification_status,statutes(short_name,name)")
    .order("sort_key_num", { ascending: true, nullsFirst: false })
    .order("sort_key_suffix", { ascending: true });
  if (error || !data) { libData = []; return []; }
  libData = data.map(s => {
    const curatedText = [s.offence_description, s.essential_ingredients, s.punishment].filter(Boolean).join(" — ");
    const isCurated = !!curatedText;
    return {
      id: s.id, statuteKey: s.statutes?.short_name || "?", statute: s.statutes?.name || s.statutes?.short_name || "",
      number: s.section_number, sortNum: s.sort_key_num, sortSuffix: s.sort_key_suffix || "",
      heading: s.heading || "",
      text: isCurated ? curatedText : libFormatSectionText(s.full_text || ""),
      notes: [s.bailable, s.cognizable, s.compoundable].filter(Boolean).join(" · ") || s.chapter_or_part || s.notes || "",
      verified: s.verification_status === "verified",
      curated: isCurated,
    };
  });
  return libData;
}
let libStatuteOrder = [], libStatuteOrderByKey = {};
// Fills the "All statutes" filter dropdown dynamically, in legal hierarchy order, from the
// live statutes table — it used to be hardcoded to just 3 of the 11 Acts (PPC/Constitution/
// CrPC), so the other 8 (CPC, QSO, Limitation Act, etc.) could never be selected even once
// their sections were imported.
async function libPopulateStatuteFilter() {
  const sel = $("#lib-statute-filter"); if (!sel || sel.dataset.filled) return;
  if (!libStatuteOrder.length) await libLoadData();
  sel.dataset.filled = "1";
  sel.innerHTML = `<option value="">All statutes</option>` +
    libStatuteOrder.map(s => `<option value="${esc(s.short_name)}">${esc(s.name || s.short_name)}</option>`).join("");
}
// All three ids are hardcoded (confirmed against the live statutes table) rather than
// resolved at runtime: the old CrPC lookup ran as a fire-and-forget async IIFE with no
// await anywhere downstream, so libSaveCorrection() could run BEFORE it resolved — any
// "Save" on an uncurated CrPC section hit a race condition and failed with "Unknown
// statute — cannot save." the first time a lawyer tried it after a fresh page load.
const LIB_STATUTE_IDS = {
  PPC: "3bca4e02-5c3a-418f-b765-0545f9f199b9",
  Constitution: "8dd34e46-e833-4c3c-9701-48a53f82665f",
  CrPC: "4769d22f-0e70-4387-b3ab-a5b58d17d5a6",
};
let libResults = [];
async function libSaveCorrection(idx) {
  const item = libResults[idx]; if (!item) return;
  const headingEl = $("#lib-edit-heading-" + idx), textEl = $("#lib-edit-text-" + idx);
  const newHeading = headingEl.value, newText = textEl.value;
  const msg = $("#lib-edit-msg-" + idx);
  msg.textContent = "Saving…";
  try {
    if (item.id) {
      // Existing DB row (curated or a prior correction) — just update it and mark verified.
      const r = await supabase.from("statute_sections").update({
        heading: newHeading, offence_description: newText, verification_status: "verified",
      }).eq("id", item.id);
      if (r.error) throw r.error;
      if (item.content_node_id) {
        await supabase.from("legal_content_variant").update({ text: newText, legal_validity_status: "verified_legal_grade" }).eq("node_id", item.content_node_id).eq("language_code", "en");
      }
    } else {
      // Was a static (unverified) entry with no DB row yet — create one now, promoted to verified.
      // IMPORTANT: statute_sections row must exist FIRST, because legal_content_node.owning_row_id
      // is NOT NULL and must point at that row's real id — it cannot be created beforehand.
      const statuteId = LIB_STATUTE_IDS[item.statuteKey];
      if (!statuteId) throw new Error("Unknown statute — cannot save.");
      const { data: sec, error: sErr } = await supabase.from("statute_sections").insert({
        statute_id: statuteId, section_number: item.number, heading: newHeading,
        offence_description: newText, verification_status: "verified",
      }).select("id").single();
      if (sErr) throw sErr;
      const { data: node, error: nErr } = await supabase.from("legal_content_node").insert({
        node_kind: "statement", owning_table: "statute_sections", owning_row_id: String(sec.id),
        content_type: "text", source_language: "en", jurisdiction: "Pakistan",
      }).select("id").single();
      if (nErr) throw nErr;
      const { error: vErr } = await supabase.from("legal_content_variant").insert({
        node_id: node.id, language_code: "en", text: newText, legal_validity_status: "verified_legal_grade",
      });
      if (vErr) throw vErr;
      const { error: linkErr } = await supabase.from("statute_sections").update({ content_node_id: node.id }).eq("id", sec.id);
      if (linkErr) throw linkErr;
      item.id = sec.id; item.content_node_id = node.id;
    }
    item.heading = newHeading; item.text = newText; item.curated = true; item.verified = true;
    msg.style.color = "var(--ok)"; msg.textContent = "Saved as verified.";
    toast("Correction saved.");
    setTimeout(libRunSearch, 600);
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(err) || "Could not save.";
  }
}
function libRenderEditForm(idx) {
  const item = libResults[idx];
  return `<div style="margin-top:8px">
    <input class="input" id="lib-edit-heading-${idx}" value="${esc(item.heading)}" style="margin-bottom:6px">
    <textarea class="input" id="lib-edit-text-${idx}" rows="6" dir="auto">${esc(item.text)}</textarea>
    <div class="form-actions" style="margin-top:6px">
      <button class="btn btn-primary btn-sm" data-lib-save="${idx}">Save as verified</button>
      <button class="btn btn-ghost btn-sm" data-lib-cancel="${idx}">Cancel</button>
      <span id="lib-edit-msg-${idx}" class="field-msg"></span>
    </div>
  </div>`;
}
// ---- Reader: full, readable text + per-user highlights + notes/comments ----
export let libReaderItem = null;       // the open section/article { statuteKey, number, heading, text, content_node_id } — read directly by pclSearchForSection() in app-main.js (Pakistan Case Law integration)
let libReaderHighlights = [];   // this visitor's saved highlights for the open section (signed-in or anonymous)
let libReaderNotes = [];        // this user's saved private notes for the open section (sign-in required)
let libReaderComments = [];     // public comments on the open section (everyone)
let libPendingHighlightId = null; // set when "Add note on selection" pre-saves a highlight, so the next Add note attaches to it
const LIB_HL_COLORS = { yellow: "#f5e05a", green: "#86d48a", blue: "#8ec8f0", pink: "#f0a6c8" };

// Same per-browser anonymous id the Supabase client sends as the x-anon-id header (see client
// setup above) — reused here for display logic, e.g. "is this my own comment/highlight?".
function libAnonId() { return window.JC_ANON_ID || null; }

function libOpenReader(idx) {
  const item = libResults[idx]; if (!item) return;
  libReaderItem = item;
  libPendingHighlightId = null;
  $("#lib-reader-kicker").textContent = item.statute || item.statuteKey;
  $("#lib-reader-title").textContent = `${item.statuteKey} ${item.number} — ${item.heading || ""}`;
  $("#lib-reader-selection-bar").style.display = "none";
  $("#lib-reader-body").innerHTML = `<div class="state-msg">Loading…</div>`;
  $("#lib-reader-notes").innerHTML = `<div class="state-msg">Loading…</div>`;
  $("#lib-reader-comments").innerHTML = `<div class="state-msg">Loading…</div>`;
  const commentInput = $("#lib-reader-comment-input"); if (commentInput) commentInput.value = "";
  const nameRow = $("#lib-reader-comment-name-row");
  if (nameRow) nameRow.style.display = session?.user ? "none" : "";
  const noteInputRow = $("#lib-reader-note-input")?.closest(".field-row");
  if (noteInputRow) noteInputRow.style.display = session?.user ? "" : "none";
  // Reading, highlighting, and notes are open to everyone — public visitors included.
  // Adding a case-law citation is not: case_law_references only accepts writes from
  // admins (case_law_references_admin_write), so these two controls would otherwise
  // sit there, visible, and fail for every signed-in lawyer/teacher/student and every
  // anonymous reader alike. Show them to admins only — everyone else just doesn't see
  // a button they were never going to be allowed to use.
  const isAdmin = window.JC_CURRENT_ROLE === "admin";
  const citeAddBtn = $("#lib-reader-cite-add"), pclSearchBtn = $("#lib-reader-pcl-search");
  if (citeAddBtn) citeAddBtn.style.display = isAdmin ? "" : "none";
  if (pclSearchBtn) pclSearchBtn.style.display = isAdmin ? "" : "none";
  const pclResultsBox = $("#lib-pcl-results"); if (pclResultsBox) pclResultsBox.style.display = "none";
  document.getElementById("lib-reader-modal").classList.add("show");
  libLoadReaderExtras();
}
function libCloseReader() {
  document.getElementById("lib-reader-modal").classList.remove("show");
  libReaderItem = null; libReaderHighlights = []; libReaderNotes = []; libPendingHighlightId = null;
}
let libReaderCitations = [];
async function libLoadReaderExtras() {
  const item = libReaderItem; if (!item) return;
  const citeRes = await supabase.from("case_law_references")
    .select("id,citation_text,case_title,court,year,source_url,category,verification_status")
    .eq("statute_key", item.statuteKey).eq("section_number", String(item.number)).order("year", { ascending: false });
  libReaderCitations = citeRes.data || [];
  libRenderReaderCitations();

  // Public comments load for every visitor, signed in or not.
  const commentsRes = await supabase.from("library_comments").select("id,author_name,comment_text,created_at,user_id,anon_id")
    .eq("statute_key", item.statuteKey).eq("section_number", String(item.number)).order("created_at");
  libReaderComments = commentsRes.data || [];
  libRenderReaderComments();

  if (!session?.user) {
    // Anonymous visitor: load this browser's own highlights by anon_id; private notes stay sign-in only.
    const anonId = libAnonId();
    const hlRes = anonId
      ? await supabase.from("library_highlights").select("id,quote_text,start_offset,end_offset,color")
          .eq("anon_id", anonId).eq("statute_key", item.statuteKey).eq("section_number", String(item.number)).order("start_offset")
      : { data: [] };
    libReaderHighlights = hlRes.data || [];
    libReaderNotes = [];
    libRenderReaderBody(); libRenderReaderNotes();
    return;
  }
  const uid = session.user.id;
  const [hlRes, noteRes] = await Promise.all([
    supabase.from("library_highlights").select("id,quote_text,start_offset,end_offset,color")
      .eq("user_id", uid).eq("statute_key", item.statuteKey).eq("section_number", String(item.number)).order("start_offset"),
    supabase.from("library_notes").select("id,note_text,highlight_id,created_at")
      .eq("user_id", uid).eq("statute_key", item.statuteKey).eq("section_number", String(item.number)).order("created_at"),
  ]);
  libReaderHighlights = hlRes.data || [];
  libReaderNotes = noteRes.data || [];
  libRenderReaderBody();
  libRenderReaderNotes();
}
function libRenderReaderComments() {
  const box = $("#lib-reader-comments"); if (!box) return;
  if (!libReaderComments.length) { box.innerHTML = `<div class="empty-box">No public comments yet on this section — be the first to add one.</div>`; return; }
  const anonId = libAnonId();
  const canDelete = (c) => (session?.user && c.user_id === session.user.id) || (!session?.user && c.anon_id && c.anon_id === anonId) || window.JC_CURRENT_ROLE === "admin";
  box.innerHTML = libReaderComments.map(c => `
    <div class="ds-section-block" style="margin-bottom:6px;padding:8px 10px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
        <strong style="font-size:12.5px">${esc(c.author_name || "Anonymous")}</strong>
        <span style="font-size:11px;color:var(--muted)">${new Date(c.created_at).toLocaleDateString()}</span>
      </div>
      <div dir="auto" style="font-size:13.5px;white-space:pre-wrap;margin-top:2px">${esc(c.comment_text)}</div>
      ${canDelete(c) ? `<div class="form-actions" style="margin-top:4px"><button class="btn-icon" data-lib-comment-del="${c.id}" title="Delete comment"><span class="ic ic-sm ic-x"></span></button></div>` : ""}
    </div>`).join("");
}
async function libAddComment() {
  const item = libReaderItem; if (!item) return;
  const input = $("#lib-reader-comment-input");
  const text = input?.value.trim();
  if (!text) { toast("Write a comment first.", true); return; }
  const nameInput = $("#lib-reader-comment-name");
  const row = {
    statute_key: item.statuteKey, section_number: String(item.number), comment_text: text,
    author_name: session?.user ? ($("#who-name")?.textContent || null) : ((nameInput?.value || "").trim() || null),
  };
  if (session?.user) { row.user_id = session.user.id; row.anon_id = null; }
  else { row.user_id = null; row.anon_id = libAnonId(); }
  const { data, error } = await supabase.from("library_comments")
    .insert(row).select("id,author_name,comment_text,created_at,user_id,anon_id").single();
  if (error) { toast(jcErrMsg(error) || "Could not post comment.", true); return; }
  libReaderComments.push(data);
  libRenderReaderComments();
  input.value = "";
  toast("Comment posted.");
}
async function libDeleteComment(id) {
  if (!(await confirmModal("Delete this comment?", "This cannot be undone."))) return;
  const { error } = await supabase.from("library_comments").delete().eq("id", id);
  if (error) { toast(jcErrMsg(error) || "Could not delete.", true); return; }
  libReaderComments = libReaderComments.filter(c => c.id !== id);
  libRenderReaderComments();
}
function libRenderReaderCitations() {
  const box = $("#lib-reader-citations"); if (!box) return;
  if (!libReaderCitations.length) { box.innerHTML = `<div class="empty-box">No citations linked to this section yet — add one with "+ Add citation".</div>`; return; }
  box.innerHTML = libReaderCitations.map(c => `
    <div class="ds-section-block" style="margin-bottom:6px;padding:8px 10px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <div>
        <strong>${esc(c.case_title || c.citation_text || "—")}</strong>${c.case_title && c.citation_text ? ` — ${esc(c.citation_text)}` : ""}
        <div style="font-size:12px;color:var(--muted)">${esc(c.court || "—")}${c.year ? " · " + c.year : ""}${c.category ? " · " + esc(c.category) : ""}</div>
      </div>
      <div style="display:flex;gap:6px;align-items:center">
        ${c.verification_status === "verified" ? '<span class="lock-badge" style="background:var(--accent-soft)">Verified</span>' : '<span class="lock-badge" title="Not yet lawyer-verified">Unverified</span>'}
        ${c.source_url ? `<a href="${esc(c.source_url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Source</a>` : ""}
        ${window.JC_CURRENT_ROLE === "admin" ? `<button class="btn-icon" data-lib-cite-del="${c.id}" title="Delete"><span class="ic ic-sm ic-x"></span></button>` : ""}
      </div>
    </div>`).join("");
}
async function libAddSectionCitation() {
  const item = libReaderItem; if (!item) return;
  const citation_text = prompt("Full citation (e.g. PLD 2015 SC 1):"); if (!citation_text) return;
  const case_title = prompt("Case title (optional):") || null;
  const court = prompt("Court (optional, e.g. Lahore High Court):") || null;
  const yearStr = prompt("Year (optional):"); const year = yearStr ? Number(yearStr) : null;
  const source_url = prompt("Source URL (optional — official reporter link):") || null;
  const category = prompt("Practice-area table this belongs to (optional): Family / Criminal — Bail / Criminal — Trial / Civil / Constitutional") || null;
  const { data, error } = await supabase.from("case_law_references").insert({
    citation_text, case_title, court, year, source_url, category,
    statute_key: item.statuteKey, section_number: String(item.number), verification_status: "not_yet_verified",
  }).select("id,citation_text,case_title,court,year,source_url,category,verification_status").single();
  if (error) { toast(jcErrMsg(error) || "Could not save citation.", true); return; }
  libReaderCitations.unshift(data);
  libRenderReaderCitations();
  toast("Citation added — unverified until reviewed.");
}
async function libDeleteSectionCitation(id) {
  if (!(await confirmModal("Delete this citation?", "This cannot be undone."))) return;
  const { error } = await supabase.from("case_law_references").delete().eq("id", id);
  if (error) { toast(jcErrMsg(error) || "Could not delete.", true); return; }
  libReaderCitations = libReaderCitations.filter(c => c.id !== id);
  libRenderReaderCitations();
}
function libRenderReaderBody() {
  const item = libReaderItem; if (!item) return;
  const text = item.text || "";
  // Build highlighted HTML by splicing <mark> spans in at stored offsets (non-overlapping, sorted).
  const hls = [...libReaderHighlights].sort((a, b) => a.start_offset - b.start_offset);
  let html = "", cursor = 0;
  for (const h of hls) {
    const s = Math.max(cursor, Math.min(h.start_offset, text.length));
    const e = Math.max(s, Math.min(h.end_offset, text.length));
    if (s > cursor) html += esc(text.slice(cursor, s));
    if (e > s) html += `<mark data-hl-id="${h.id}" title="Saved highlight — click to remove" style="background:${LIB_HL_COLORS[h.color] || LIB_HL_COLORS.yellow};cursor:pointer;border-radius:2px">${esc(text.slice(s, e))}</mark>`;
    cursor = Math.max(cursor, e);
  }
  if (cursor < text.length) html += esc(text.slice(cursor));
  $("#lib-reader-body").innerHTML = html || `<span style="color:var(--muted)">No text available for this entry.</span>`;
}
function libRenderReaderNotes() {
  const box = $("#lib-reader-notes");
  if (!session?.user) { box.innerHTML = `<div class="empty-box">Private notes are saved to your account. <a href="#login" style="color:var(--accent);font-weight:600">Sign in</a> to add one — highlighting and public comments above don't need an account.</div>`; return; }
  if (!libReaderNotes.length) { box.innerHTML = `<div class="empty-box">No notes yet on this section.</div>`; return; }
  box.innerHTML = libReaderNotes.map(n => {
    const hl = n.highlight_id ? libReaderHighlights.find(h => h.id === n.highlight_id) : null;
    return `<div class="ds-section-block" style="margin-bottom:6px;padding:8px 10px">
      ${hl ? `<div style="font-size:12px;color:var(--muted);margin-bottom:4px">On: “${esc(hl.quote_text.slice(0,140))}${hl.quote_text.length>140?"…":""}”</div>` : ""}
      <div dir="auto" style="font-size:13.5px;white-space:pre-wrap">${esc(n.note_text)}</div>
      <div class="form-actions" style="margin-top:4px">
        <button class="btn-icon" data-lib-note-del="${n.id}" title="Delete note"><span class="ic ic-sm ic-x"></span></button>
      </div>
    </div>`;
  }).join("");
}
// Walk text nodes inside #lib-reader-body to turn a DOM Range into plain-text character offsets
// (the container also holds <mark> spans from already-saved highlights, so we can't just use
// range.startOffset/endOffset directly — those are relative to whichever node was clicked into).
function libRangeToOffsets(container, range) {
  let pos = 0, start = null, end = null;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  let node;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (start === null && node === range.startContainer) start = pos + range.startOffset;
    if (node === range.endContainer) end = pos + range.endOffset;
    pos += len;
  }
  if (start === null) start = 0;
  if (end === null) end = pos;
  return { start, end };
}
function libCurrentSelectionRange() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0);
  const container = document.getElementById("lib-reader-body");
  if (!container.contains(range.commonAncestorContainer)) return null;
  return range;
}
async function libSaveHighlight(color) {
  const item = libReaderItem; if (!item) return;
  const range = libCurrentSelectionRange();
  if (!range) { toast("Select some text first.", true); return; }
  const { start, end } = libRangeToOffsets(document.getElementById("lib-reader-body"), range);
  if (end <= start) return;
  const quote = (item.text || "").slice(start, end);
  const row = {
    statute_key: item.statuteKey, section_number: String(item.number),
    content_node_id: item.content_node_id || null, quote_text: quote, start_offset: start, end_offset: end, color,
  };
  if (session?.user) { row.user_id = session.user.id; row.anon_id = null; }
  else {
    const anonId = libAnonId();
    if (!anonId) { toast("Your browser is blocking local storage, so highlights can't be saved here.", true); return; }
    row.user_id = null; row.anon_id = anonId;
  }
  const { data, error } = await supabase.from("library_highlights").insert(row)
    .select("id,quote_text,start_offset,end_offset,color").single();
  if (error) { toast(jcErrMsg(error) || "Could not save highlight.", true); return; }
  libReaderHighlights.push(data);
  window.getSelection()?.removeAllRanges();
  $("#lib-reader-selection-bar").style.display = "none";
  libRenderReaderBody();
  return data;
}
async function libDeleteHighlight(id) {
  if (!(await confirmModal("Remove this highlight?", "The notes attached to it are kept, just unlinked."))) return;
  const { error } = await supabase.from("library_highlights").delete().eq("id", id);
  if (error) { toast(jcErrMsg(error) || "Could not remove.", true); return; }
  libReaderHighlights = libReaderHighlights.filter(h => h.id !== id);
  libReaderNotes.forEach(n => { if (n.highlight_id === id) n.highlight_id = null; });
  libRenderReaderBody(); libRenderReaderNotes();
}
async function libAddNote() {
  if (!session?.user) { toast("Sign in to add notes.", true); return; }
  const item = libReaderItem; if (!item) return;
  const ta = $("#lib-reader-note-input");
  const text = (ta.value || "").trim();
  if (!text) return;
  const { data, error } = await supabase.from("library_notes").insert({
    user_id: session.user.id, statute_key: item.statuteKey, section_number: String(item.number),
    content_node_id: item.content_node_id || null, highlight_id: libPendingHighlightId, note_text: text,
  }).select("id,note_text,highlight_id,created_at").single();
  if (error) { toast(jcErrMsg(error) || "Could not save note.", true); return; }
  libReaderNotes.push(data);
  ta.value = ""; libPendingHighlightId = null;
  libRenderReaderNotes();
}
async function libDeleteNote(id) {
  if (!(await confirmModal("Delete this note?", "This cannot be undone."))) return;
  const { error } = await supabase.from("library_notes").delete().eq("id", id);
  if (error) { toast(jcErrMsg(error) || "Could not delete.", true); return; }
  libReaderNotes = libReaderNotes.filter(n => n.id !== id);
  libRenderReaderNotes();
}

// ---- Case-law citation tables, grouped by practice-area category ----
const LIB_CITE_CATEGORIES = ["Family", "Criminal — Bail", "Criminal — Trial", "Civil", "Constitutional", "Other / uncategorized"];
let libCiteAll = [];
function libCiteCategoryOf(c) { return (c.category && LIB_CITE_CATEGORIES.includes(c.category)) ? c.category : "Other / uncategorized"; }
async function libLoadCiteTables() {
  const status = $("#lib-cite-status"), box = $("#lib-cite-tables");
  status.textContent = "Loading…";
  const { data, error } = await supabase.from("case_law_references")
    .select("id,citation_text,case_title,court,year,source_url,category,verification_status,bail_categories(name)")
    .order("year", { ascending: false });
  if (error) { status.textContent = ""; box.innerHTML = `<div class="empty-box">${esc(jcErrMsg(error) || "Could not load citations.")}</div>`; return; }
  libCiteAll = data || [];
  status.textContent = `${libCiteAll.length} citation(s)`;
  libRenderCiteTables();
}
function libRenderCiteTables() {
  const catFilter = $("#lib-cite-category")?.value || "";
  const q = ($("#lib-cite-search")?.value || "").trim().toLowerCase();
  let rows = libCiteAll;
  if (q) rows = rows.filter(c => `${c.case_title||""} ${c.citation_text||""} ${c.court||""}`.toLowerCase().includes(q));
  const groups = {};
  rows.forEach(c => { const cat = libCiteCategoryOf(c); (groups[cat] = groups[cat] || []).push(c); });
  const order = catFilter ? [catFilter] : LIB_CITE_CATEGORIES;
  const box = $("#lib-cite-tables");
  const sections = order.filter(cat => groups[cat] && groups[cat].length).map(cat => `
    <div class="card detail-card" style="margin-bottom:14px">
      <h4 style="margin:0 0 8px;font-size:14px">${esc(cat)} <span style="color:var(--muted);font-weight:400;font-size:12.5px">(${groups[cat].length})</span></h4>
      <div class="table-scroll"><table class="dtable">
        <thead><tr><th>Case / citation</th><th>Court</th><th>Year</th><th>Bail category</th><th>Status</th><th></th></tr></thead>
        <tbody>${groups[cat].map(c => `
          <tr>
            <td>${esc(c.case_title || c.citation_text || "—")}${c.case_title && c.citation_text ? `<div style="font-size:12px;color:var(--muted)">${esc(c.citation_text)}</div>` : ""}</td>
            <td>${esc(c.court || "—")}</td>
            <td>${c.year || "—"}</td>
            <td>${esc(c.bail_categories?.name || "—")}</td>
            <td>${c.verification_status === "verified" ? '<span class="lock-badge" style="background:var(--accent-soft)">Verified</span>' : '<span class="lock-badge" title="Not yet lawyer-verified">Unverified</span>'}</td>
            <td>${c.source_url ? `<a href="${esc(c.source_url)}" target="_blank" rel="noopener">Source</a>` : ""}</td>
          </tr>`).join("")}</tbody>
      </table></div>
    </div>`);
  box.innerHTML = sections.length ? sections.join("") : `<div class="empty-box">No citations match.</div>`;
}
function libPopulateCiteCategorySelect() {
  const sel = $("#lib-cite-category"); if (!sel || sel.dataset.filled) return;
  sel.dataset.filled = "1";
  LIB_CITE_CATEGORIES.forEach(c => { const o = document.createElement("option"); o.value = c; o.textContent = c; sel.appendChild(o); });
}

// Search matches on section/article NUMBER ("109", "109-A", "302") and on HEADING/NAME
// ("abetment", "qatl", "search warrant") and on body text — a lawyer should be able to find
// a section either way. Query terms are matched as substrings across these fields; a term
// that looks like a bare number (or "109-a") is also checked against the section number
// specifically so "109 a" still matches "109-A" even with the space instead of the hyphen.
function libMatch(item, q) {
  const numNorm = String(item.number || "").toLowerCase().replace(/[\s-]+/g, "");
  const hay = (item.number + " " + item.heading + " " + item.text + " " + item.notes).toLowerCase();
  return q.split(/\s+/).filter(Boolean).every(term => {
    if (hay.includes(term)) return true;
    const termNorm = term.replace(/[\s-]+/g, "");
    return /^\d+[a-z]?$/.test(termNorm) && numNorm.includes(termNorm);
  });
}
// Numeric section ordering now comes straight from the DB's generated sort_key_num /
// sort_key_suffix columns (see libLoadData) — this is only a fallback for any item that
// somehow lacks them (e.g. a freshly-saved correction before a reload).
function libSectionSortKey(item) {
  if (item.sortNum != null) return [item.sortNum, (item.sortSuffix || "").toUpperCase()];
  const m = String(item.number || "").match(/(\d+)\s*-?\s*([A-Za-z]*)/);
  return m ? [parseInt(m[1], 10), m[2].toUpperCase()] : [Number.MAX_SAFE_INTEGER, String(item.number || "")];
}
function libCompareSections(a, b) {
  const [an, al] = libSectionSortKey(a), [bn, bl] = libSectionSortKey(b);
  if (an !== bn) return an - bn;
  return al < bl ? -1 : al > bl ? 1 : 0;
}
// Group results by statute (short_name) and sort sections numerically within each group, so a
// search across PPC/CrPC/Constitution renders each Act as its own block — "PENAL CODE" with its
// own sections in order, then "CODE OF CRIMINAL PROCEDURE" with its own sections in order —
// never interleaved and never out of numeric sequence, however the match query was phrased.
function libGroupByStatute(items) {
  const order = [], groups = {};
  items.forEach(it => {
    const key = it.statuteKey || "?";
    if (!groups[key]) { groups[key] = []; order.push(key); }
    groups[key].push(it);
  });
  // Legal hierarchy order (Constitution → PPC → CrPC → CPC → QSO → …), not alphabetical —
  // see libStatuteOrderByKey, populated from statutes.display_order in libLoadData.
  order.sort((a, b) => (libStatuteOrderByKey[a] ?? 999) - (libStatuteOrderByKey[b] ?? 999));
  order.forEach(key => groups[key].sort(libCompareSections));
  return order.map(key => ({ statuteKey: key, items: groups[key] }));
}
function libSnippet(text, q) {
  const idx = text.toLowerCase().indexOf(q.split(/\s+/)[0] || "");
  if (idx < 0) return esc(text.slice(0, 220)) + (text.length > 220 ? "…" : "");
  const start = Math.max(0, idx - 80);
  return (start > 0 ? "…" : "") + esc(text.slice(start, start + 260)) + "…";
}
async function libRunSearch() {
  const q = ($("#lib-search-input")?.value || "").trim().toLowerCase();
  const filter = $("#lib-statute-filter")?.value || "";
  const box = $("#lib-results"), status = $("#lib-status");
  if (!q) { box.innerHTML = `<div class="empty-box">Type a section/article number, heading, or keyword to search.</div>`; status.textContent = ""; return; }
  status.textContent = "Searching…";
  let all = await libLoadData();
  if (filter) all = all.filter(i => i.statuteKey === filter);
  const matched = all.filter(i => libMatch(i, q));
  // Sort the FULL match set numerically within statute BEFORE truncating to 50, so the cap
  // doesn't cut off low-numbered sections of a statute that happens to come later alphabetically.
  const grouped = libGroupByStatute(matched);
  const flatSorted = [];
  grouped.forEach(g => g.items.forEach(it => flatSorted.push(it)));
  const truncated = flatSorted.length > 50;
  const results = flatSorted.slice(0, 50);
  libResults = results;
  status.textContent = results.length ? `${flatSorted.length} result(s)` + (truncated ? " (showing first 50)" : "") : "No matches.";
  if (!results.length) {
    // If a statute filter is selected and that Act has ZERO sections in the database at all
    // (not just zero matches for this query), say so plainly instead of implying the search
    // just didn't find the term — a lawyer should know the data isn't there yet, not keep
    // trying different keywords against an empty Act.
    if (filter && !all.some(i => i.statuteKey === filter)) {
      const name = libStatuteOrder.find(s => s.short_name === filter)?.name || filter;
      box.innerHTML = `<div class="empty-box">${esc(name)} has no sections loaded yet — it hasn't been imported into the Library. Use Admin → Sections → "Load a full Act from a JSON file" to add it.</div>`;
    } else {
      box.innerHTML = `<div class="empty-box">No matches.</div>`;
    }
    return;
  }
  // Re-group the truncated/display slice for rendering, grouped by statute with a heading per
  // statute block, so e.g. "PPC §1" renders together, then "CrPC §4, §5, §28, §35…" in numeric
  // order — never interleaved, never out of numeric sequence.
  const displayGroups = libGroupByStatute(results);
  let idx = -1;
  box.innerHTML = displayGroups.map(g => `
    <div class="lib-statute-group" style="margin-bottom:16px">
      <h4 style="margin:0 0 8px;font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.03em">${esc(g.items[0]?.statute || g.statuteKey)} <span style="font-weight:400">(${g.items.length})</span></h4>
      ${g.items.map(r => { idx++; return `
      <div class="ds-section-block" style="margin-bottom:8px" id="lib-card-${idx}">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div><strong>${esc(r.statuteKey)} ${esc(r.number)}</strong> — ${esc(r.heading)}</div>
          <div style="display:flex;gap:6px;align-items:center">
            ${r.verified ? '<span class="lock-badge" style="background:var(--accent-soft)">Verified</span>' : r.curated ? '<span class="lock-badge" style="background:var(--accent-soft)">Curated</span>' : '<span class="lock-badge" title="Bulk-compiled, not yet lawyer-verified">Unverified</span>'}
            <button class="btn btn-primary btn-sm" data-lib-read="${idx}">Read</button>
            <button class="btn btn-ghost btn-sm" data-lib-edit="${idx}">Edit</button>
          </div>
        </div>
        <div class="lib-view-${idx}">
          <div style="margin-top:6px;color:var(--muted);font-size:13px">${libSnippet(r.text, q)}</div>
          ${r.notes ? `<div style="margin-top:4px;font-size:12px;color:var(--faint)">${esc(r.notes)}</div>` : ""}
        </div>
        <div class="lib-edit-${idx}" style="display:none"></div>
      </div>`; }).join("")}
    </div>`).join("");
}
document.addEventListener("click", async (e) => {
  const readBtn = e.target.closest("[data-lib-read]");
  if (readBtn) { libOpenReader(readBtn.dataset.libRead); return; }
  const editBtn = e.target.closest("[data-lib-edit]");
  if (editBtn) {
    const idx = editBtn.dataset.libEdit;
    document.querySelector(`.lib-view-${idx}`).style.display = "none";
    const editWrap = document.querySelector(`.lib-edit-${idx}`);
    editWrap.style.display = ""; editWrap.innerHTML = libRenderEditForm(idx);
    editBtn.style.display = "none";
    return;
  }
  const cancelBtn = e.target.closest("[data-lib-cancel]");
  if (cancelBtn) {
    const idx = cancelBtn.dataset.libCancel;
    document.querySelector(`.lib-view-${idx}`).style.display = "";
    document.querySelector(`.lib-edit-${idx}`).style.display = "none";
    const card = document.getElementById("lib-card-" + idx);
    if (card) { const b = card.querySelector("[data-lib-edit]"); if (b) b.style.display = ""; }
    return;
  }
  const saveBtn = e.target.closest("[data-lib-save]");
  if (saveBtn) { await libSaveCorrection(saveBtn.dataset.libSave); return; }
  const citeRefreshBtn = e.target.closest("[data-act='lib-cite-refresh']");
  if (citeRefreshBtn) { await libLoadCiteTables(); return; }
});
export function initLibrary() {
  if (libReady) return; libReady = true;
  $("#lib-search-input").addEventListener("input", () => { clearTimeout(libDebounce); libDebounce = setTimeout(libRunSearch, 250); });
  $("#lib-statute-filter").addEventListener("change", libRunSearch);
  $("#lib-results").innerHTML = `<div class="empty-box">Type a section/article number, heading, or keyword to search.</div>`;
  libPopulateStatuteFilter();

  // Read & Search / Citation Tables sub-tabs (scoped to this panel; the generic .tab-btn
  // handler elsewhere only fires inside .detail-card wrappers, which this panel isn't).
  $("#lib-tabs-wrap").addEventListener("click", (e) => {
    const tb = e.target.closest(".tab-btn"); if (!tb) return;
    $("#lib-tabs-wrap").querySelectorAll(".tab-btn").forEach(x => x.classList.toggle("active", x === tb));
    $("#lib-panel-read").classList.toggle("active", tb.dataset.tab === "lib-read");
    $("#lib-panel-cite").classList.toggle("active", tb.dataset.tab === "lib-cite");
    const _pclP = document.getElementById("lib-panel-pcl"); if (_pclP) _pclP.classList.toggle("active", tb.dataset.tab === "lib-pcl");
    if (tb.dataset.tab === "lib-cite") { libPopulateCiteCategorySelect(); if (!libCiteAll.length) libLoadCiteTables(); }
  });
  $("#lib-cite-category").addEventListener("change", libRenderCiteTables);
  $("#lib-cite-search").addEventListener("input", () => { clearTimeout(libDebounce); libDebounce = setTimeout(libRenderCiteTables, 200); });
}
let libReaderModalReady = false;
// The reader modal (#lib-reader-modal) is shared by the dashboard "Library" panel AND the
// public homepage search (loadPublicLibraryList/initPublicLibrarySearch, reached at /#library
// before being redirected to "home" since "library" isn't a route in VIEWS). Its own wiring
// — close button, text-selection → highlight bar, swatches, notes, public comments, citations —
// used to live inside initLibrary(), which only ever runs for a signed-in visitor on the
// dashboard panel. A public, not-signed-in visitor could open the modal (libOpenReader doesn't
// need initLibrary) but every control inside it, close button included, had no listener at all.
// Call this once, unconditionally, at page load so the modal works the same everywhere it opens.
export function initLibraryReaderModal() {
  if (libReaderModalReady) return; libReaderModalReady = true;
  $("#lib-reader-close").addEventListener("click", libCloseReader);
  document.getElementById("lib-reader-modal").addEventListener("click", (e) => { if (e.target.id === "lib-reader-modal") libCloseReader(); });
  $("#lib-reader-body").addEventListener("mouseup", () => {
    const bar = $("#lib-reader-selection-bar");
    bar.style.display = libCurrentSelectionRange() ? "flex" : "none";
  });
  $("#lib-reader-body").addEventListener("click", async (e) => {
    const mark = e.target.closest("mark[data-hl-id]");
    if (mark) await libDeleteHighlight(mark.dataset.hlId);
  });
  document.querySelectorAll(".lib-hl-swatch").forEach(btn => {
    btn.addEventListener("click", () => libSaveHighlight(btn.dataset.color));
  });
  $("#lib-reader-note-from-selection").addEventListener("click", async () => {
    const range = libCurrentSelectionRange();
    if (!range) { toast("Select some text first.", true); return; }
    const data = await libSaveHighlight("yellow");
    if (data) { libPendingHighlightId = data.id; $("#lib-reader-note-input").focus(); toast("Highlighted — now add your note below."); }
  });
  $("#lib-reader-note-add").addEventListener("click", libAddNote);
  $("#lib-reader-notes").addEventListener("click", async (e) => {
    const delBtn = e.target.closest("[data-lib-note-del]");
    if (delBtn) await libDeleteNote(delBtn.dataset.libNoteDel);
  });
  $("#lib-reader-comment-add").addEventListener("click", libAddComment);
  $("#lib-reader-comments").addEventListener("click", async (e) => {
    const delBtn = e.target.closest("[data-lib-comment-del]");
    if (delBtn) await libDeleteComment(delBtn.dataset.libCommentDel);
  });
  $("#lib-reader-cite-add").addEventListener("click", libAddSectionCitation);
  $("#lib-reader-citations").addEventListener("click", async (e) => {
    const delBtn = e.target.closest("[data-lib-cite-del]");
    if (delBtn) await libDeleteSectionCitation(delBtn.dataset.libCiteDel);
  });
}

let jcPubLibWired = false;
// Results here are pushed into the SAME libResults array that libOpenReader() reads —
// that's the one reader modal used everywhere (dashboard search and this public search
// alike), with its full text, citations, and — once signed in — highlights/notes. Before
// this, the public rows were plain, unclickable text: the backend had a working reader,
// the public page just never called it.
export function initPublicLibrarySearch() {
  const input = $("#jc-pub-lib-search"), results = $("#jc-pub-lib-results");
  if (!input || !results) return;
  if (jcPubLibWired) return; jcPubLibWired = true;
  let t = null;
  input.addEventListener("input", () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (q.length < 2) { results.innerHTML = ""; return; }
    t = setTimeout(async () => {
      results.innerHTML = `<div class="state-msg">Searching…</div>`;
      // A real query is rarely a single clean token — people type "PPC s.302", "302 PPC",
      // "Section 302 qatl-i-amd", "QSO 1984 art 17", etc. The old query ran the WHOLE string
      // as one ILIKE pattern against each column, so "PPC s.302" never matched a row whose
      // section_number is literally "302" — hence "No matching section found" on almost every
      // realistic query. This instead: (1) pulls out a bare number/number-letter token (the
      // likely section/article number) and matches it against section_number directly if
      // present, OR (2) falls back to matching the full query text across heading/body for a
      // free-text search — so both "302" and "qatl-i-amd" style queries work.
      const numToken = (q.match(/\b(\d+)\s*-?\s*([A-Za-z]?)\b/) || [])[0];
      const orParts = [`heading.ilike.%${q}%`, `offence_description.ilike.%${q}%`, `full_text.ilike.%${q}%`];
      if (numToken) orParts.push(`section_number.ilike.%${numToken.replace(/\s+/g, "")}%`);
      const { data, error } = await supabase.from("statute_sections")
        .select("id,section_number,sort_key_num,sort_key_suffix,heading,full_text,offence_description,essential_ingredients,punishment,chapter_or_part,notes,bailable,cognizable,compoundable,verification_status,statutes(short_name,name,display_order,unit_label)")
        .or(orParts.join(","))
        .order("sort_key_num", { ascending: true, nullsFirst: false })
        .order("sort_key_suffix", { ascending: true })
        .limit(12);
      if (error) { results.innerHTML = `<div class="state-msg" style="color:var(--danger)">${esc(error.message)}</div>`; return; }
      if (!data || !data.length) { results.innerHTML = `<div class="empty-box">No matching section found. Full research tools are in the Workspace.</div>`; return; }
      // Group by statute in legal-hierarchy order (same display_order as the Library panel and
      // the homepage statute pills) first, then by section number within each — so results
      // read as "Constitution §x, §y" then "PPC §a, §b…" rather than scattered across statutes.
      data.sort((a, b) => {
        const byStatute = (a.statutes?.display_order ?? 999) - (b.statutes?.display_order ?? 999);
        if (byStatute !== 0) return byStatute;
        const an = a.sort_key_num ?? Number.MAX_SAFE_INTEGER, bn = b.sort_key_num ?? Number.MAX_SAFE_INTEGER;
        if (an !== bn) return an - bn;
        return (a.sort_key_suffix || "").localeCompare(b.sort_key_suffix || "");
      });
      // Rebuild libResults fresh for this result set — indices below (data-lib-read)
      // map 1:1 onto it, same contract libOpenReader() already expects.
      libResults = data.map(s => {
        const curatedText = [s.offence_description, s.essential_ingredients, s.punishment].filter(Boolean).join(" — ");
        const isCurated = !!curatedText;
        return {
          id: s.id, statuteKey: s.statutes?.short_name || "?", statute: s.statutes?.name || s.statutes?.short_name || "",
          // Article-based statutes (Constitution, QSO) already store the number as "Art. 1" etc,
          // so the display label must not re-prefix those — only plain numeric section_number
          // values (PPC, CrPC, …) get "Section " added here.
          number: /^\d/.test(String(s.section_number || "")) ? `Section ${s.section_number}` : s.section_number,
          heading: s.heading || "",
          text: isCurated ? curatedText : libFormatSectionText(s.full_text || ""),
          notes: [s.bailable, s.cognizable, s.compoundable].filter(Boolean).join(" · ") || s.chapter_or_part || s.notes || "",
          verified: s.verification_status === "verified",
          curated: isCurated,
        };
      });
      results.innerHTML = libResults.map((s, i) => `
        <div style="border-top:1px solid var(--border);padding:10px 0;display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
          <div>
            <div style="font-weight:600;font-size:13.5px">${esc(s.statute)} — ${esc(s.number || "")}</div>
            <div style="color:var(--muted);font-size:12.5px;margin-top:2px">${esc(s.heading || "")}</div>
          </div>
          <button class="btn btn-ghost btn-sm" data-lib-read="${i}" style="flex-shrink:0">Read</button>
        </div>`).join("");
      results.querySelectorAll("[data-lib-read]").forEach(btn => {
        btn.addEventListener("click", () => libOpenReader(Number(btn.dataset.libRead)));
      });
    }, 350);
  });
}
