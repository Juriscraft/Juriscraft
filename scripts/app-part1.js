function jkOpenAssistant() {
  document.getElementById("jk-assistant-modal").style.display = "flex";
  jkSwitchTab("verified");
}
function jkCloseAssistant() { document.getElementById("jk-assistant-modal").style.display = "none"; }
function jkSwitchTab(tab) {
  document.querySelectorAll(".jk-modal-tab").forEach(b => b.classList.toggle("active", b.dataset.jkTab === tab));
  document.querySelectorAll("[data-jk-panel]").forEach(p => p.style.display = p.dataset.jkPanel === tab ? "" : "none");
}
function jkEsc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }
async function jkSearchVerified(event) {
  if (event) event.preventDefault();
  const query = (document.getElementById("jk-verified-query")?.value || "").trim();
  const msg = document.getElementById("jk-verified-msg");
  const results = document.getElementById("jk-verified-results");
  results.innerHTML = "";
  if (!query) { msg.style.color = "var(--danger)"; msg.textContent = "Enter a section, heading, or legal term."; return; }
  msg.style.color = "var(--muted)"; msg.textContent = "Searching verified records…";
  try {
    const { createJurisCraftClient, getAnonymousLibraryId } = await import("/scripts/core/supabase-client.js");
    const db = createJurisCraftClient(getAnonymousLibraryId());
    const pattern = `%${query.replace(/[%_,]/g, " ")}%`;
    const [sections, terms] = await Promise.all([
      db.from("statute_sections").select("id,section_number,heading,text,statute_id").eq("verification_status", "verified").or(`section_number.ilike.${pattern},heading.ilike.${pattern},text.ilike.${pattern}`).limit(12),
      db.from("legal_glossary_terms").select("id,term,definition").eq("verification_status", "verified").or(`term.ilike.${pattern},definition.ilike.${pattern}`).limit(12)
    ]);
    if (sections.error) throw sections.error;
    if (terms.error) throw terms.error;
    const sectionRows = (sections.data || []).map(row => `<article style="padding:10px 0;border-bottom:1px solid var(--border)"><b>Verified statute section ${jkEsc(row.section_number || "")}${row.heading ? ` — ${jkEsc(row.heading)}` : ""}</b><div dir="auto" style="white-space:pre-wrap;margin-top:4px">${jkEsc(row.text || "")}</div></article>`);
    const termRows = (terms.data || []).map(row => `<article style="padding:10px 0;border-bottom:1px solid var(--border)"><b>Verified glossary term: ${jkEsc(row.term)}</b><div dir="auto" style="white-space:pre-wrap;margin-top:4px">${jkEsc(row.definition || "")}</div></article>`);
    const rows = sectionRows.concat(termRows);
    msg.style.color = "var(--ok)"; msg.textContent = rows.length ? `${rows.length} verified record${rows.length === 1 ? "" : "s"} found.` : "No verified record matched that search.";
    results.innerHTML = rows.length ? rows.join("") : `<p style="color:var(--muted)">No answer is available from the verified library for this query.</p>`;
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "Verified library unavailable. Please try again."; console.error(err);
  }
}
let __jkStudioLang = "en";
document.addEventListener("click", (e) => {
  const b = e.target.closest("#jk-st-lang-toggle button[data-ds-lang]");
  if (!b) return;
  __jkStudioLang = b.dataset.dsLang;
  document.querySelectorAll("#jk-st-lang-toggle button").forEach(x => x.classList.toggle("active", x === b));
});
let __jkStudioRec = null;
function jkStudioToggleMic() {
  const btn = document.getElementById("jk-st-mic"), status = document.getElementById("jk-st-mic-status"), ta = document.getElementById("jk-st-input");
  if (__jkStudioRec) { __jkStudioRec.stop(); return; }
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
  };
  rec.onerror = () => { status.style.color = "var(--danger)"; status.textContent = "Microphone error — please try again or type instead."; };
  rec.onend = () => { __jkStudioRec = null; btn.style.background = "var(--surface)"; btn.style.color = ""; btn.style.borderColor = "var(--border)"; status.style.color = "var(--muted)"; status.textContent = "Stopped."; };
  try { rec.start(); __jkStudioRec = rec; } catch (_) { status.style.color = "var(--danger)"; status.textContent = "Could not start the microphone."; }
}

function jkStudioStarter(prefix) {
  const ta = document.getElementById("jk-st-input");
  ta.value = prefix; ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

// Manual draft builder — no AI call. Whatever the lawyer typed/dictated into jk-st-input
// becomes the STARTING text of a real rich-text box (same mini toolbar used in the
// Drafting Studio: bold/italic/underline/strike/colour/align/lists). The lawyer then
// formats and structures it by hand; Download .docx turns that real formatting into real
// Word formatting (see api/export-docx.js's html path) — nothing here is auto-generated
// or auto-structured.
function jkStudioGenerate() {
  const ta = document.getElementById("jk-st-input"), msg = document.getElementById("jk-st-msg"),
        box = document.getElementById("jk-st-result");
  const starter = ta.value.trim();
  box.innerHTML = "";
  msg.style.color = "var(--ok)"; msg.textContent = "Format and structure it yourself below, then download.";
  const startHtml = starter
    ? starter.split("\n").map(l => `<div>${jkEsc(l) || "<br>"}</div>`).join("")
    : `<div><br></div>`;
  box.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <input type="file" id="jk-st-file-input" accept=".txt,.md,.docx,.pdf,.jpg,.jpeg,.png,.webp,.bmp,image/*" style="display:none">
        <button class="btn btn-ghost btn-sm" type="button" onclick="jkStudioUploadFile()" title="Insert text from a .txt, Word (.docx), PDF, or a picture — extracted and dropped straight into the box below">📄 Upload file (PDF / Word / Text / Image)</button>
        <button class="btn btn-ghost btn-sm" type="button" onclick="jkStudioPasteClipboard()" title="Paste text copied elsewhere directly into the box below">📋 Paste</button>
        <span id="jk-st-file-msg" class="field-msg"></span>
      </div>
      ${rtToolbarHtml()}
      <div class="input rt-editable" id="jk-st-draft" contenteditable="true" dir="auto" style="font-size:14px;min-height:260px;white-space:pre-wrap">${startHtml}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <label class="jc-dl-label">
          <input type="checkbox" class="jc-dl-input" onchange="jkStudioDownloadDocx(this)">
          <span class="jc-dl-circle">
            <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 14-4-4m4 4 4-4"></path></svg>
            <span class="jc-dl-square"></span>
          </span>
          <span class="jc-dl-text">Download .docx</span>
          <span class="jc-dl-text done">Downloaded</span>
        </label>
        <button class="btn btn-ghost btn-sm" type="button" onclick="jkStudioSaveAs('tasks')">Save as Task</button>
        <button class="btn btn-ghost btn-sm" type="button" onclick="jkStudioSaveAs('notes')">Save as Note</button>
        <span id="jk-st-save-msg" class="field-msg"></span>
      </div>`;
}

// Reuses the same jcExtractFileText() the Drafting Studio preview already uses (defined in
// app-main.js — handles .txt/.md, .docx via mammoth, .pdf via pdf.js, and photos via OCR),
// so a PDF, a Word file, a plain text file, or a scanned picture can all be dropped straight
// into the manual draft box, inserted as real editable lines (no AI involved).
function jkStudioUploadFile() {
  const input = document.getElementById("jk-st-file-input");
  const msg = document.getElementById("jk-st-file-msg");
  const draftEl = document.getElementById("jk-st-draft");
  if (!input || !draftEl) return;
  input.value = "";
  input.onchange = async () => {
    const file = input.files && input.files[0]; if (!file) return;
    if (msg) { msg.style.color = "var(--muted)"; msg.textContent = "Reading file…"; }
    try {
      const text = await jcExtractFileText(file);
      if (!text) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "No text found in that file."; } return; }
      const htmlChunk = text.split("\n").map(l => l ? jkEsc(l) : "<br>").map(l => `<div>${l}</div>`).join("");
      const hasRealContent = draftEl.innerText.trim();
      const insertAtEnd = !hasRealContent || confirm("Insert into the current draft?\n\nOK = add at the end (keep what's already there)\nCancel = replace the whole draft with this file's text");
      draftEl.innerHTML = insertAtEnd ? (draftEl.innerHTML + htmlChunk) : htmlChunk;
      if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Inserted — now editable: format, reorder, or correct as needed."; }
    } catch (err) {
      if (msg) { msg.style.color = "var(--danger)"; msg.textContent = (err && err.message) || "Could not read that file."; }
    }
  };
  input.click();
}
// Direct paste: reads whatever text is currently on the clipboard (something the lawyer
// copied from elsewhere — another app, a browser tab, etc.) and drops it straight into the
// box at the cursor, same as a normal Ctrl+V would, for browsers/contexts where the
// keyboard shortcut alone doesn't reach a contenteditable reliably (e.g. some mobile
// browsers) or where a visible button is just clearer than "press Ctrl+V".
async function jkStudioPasteClipboard() {
  const msg = document.getElementById("jk-st-file-msg");
  const draftEl = document.getElementById("jk-st-draft");
  if (!draftEl) return;
  draftEl.focus();
  try {
    const text = await navigator.clipboard.readText();
    if (!text) { if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Clipboard is empty."; } return; }
    document.execCommand("insertText", false, text);
    if (msg) { msg.style.color = "var(--ok)"; msg.textContent = "Pasted."; }
  } catch (err) {
    if (msg) { msg.style.color = "var(--danger)"; msg.textContent = "Couldn't read the clipboard automatically — use Ctrl+V (or long-press → Paste) in the box instead."; }
  }
}

async function jkStudioDownloadDocx(checkboxEl) {
  const draftEl = document.getElementById("jk-st-draft");
  const html = draftEl ? draftEl.innerHTML : "";
  const msg = document.getElementById("jk-st-save-msg");
  if (!draftEl || !draftEl.innerText.trim()) { if (checkboxEl) checkboxEl.checked = false; return; }
  msg.style.color = "var(--muted)"; msg.textContent = "Preparing file…";
  try {
    const r = await fetch("/api/export-docx", {
      method: "POST", headers: { "Content-Type": "application/json" },
      // Sends the lawyer's own manually-formatted HTML — nothing is re-generated or
      // re-guessed server-side. See api/export-docx.js's `usingHtml` path.
      body: JSON.stringify({ title: "Draft", html })
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      msg.style.color = "var(--danger)"; msg.textContent = data.error || ("Export failed (" + r.status + ").");
      if (checkboxEl) checkboxEl.checked = false; // the animation only plays "Downloaded" once this succeeds
      return;
    }
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "draft.docx"; document.body.appendChild(a); a.click();
    a.remove(); URL.revokeObjectURL(url);
    msg.style.color = "var(--ok)"; msg.textContent = "Downloaded.";
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "Could not prepare the file — " + (err && err.message || err); console.error(err);
    if (checkboxEl) checkboxEl.checked = false;
  }
}

async function jkStudioSaveAs(kind) {
  const draftEl = document.getElementById("jk-st-draft");
  const body = draftEl ? draftEl.innerText : "";
  const msg = document.getElementById("jk-st-save-msg");
  if (!body.trim()) return;
  // Re-check the session fresh, right before saving — the global `session`
  // variable can still be null here if onAuthStateChange / getSession() at
  // page load hasn't resolved yet, even though the user is actually signed in.
  const { data: { session: freshSession } = {} } = await supabase.auth.getSession();
  if (!freshSession) {
    msg.style.color = "var(--danger)";
    msg.textContent = "Please sign in before saving.";
    return;
  }
  const firstLine = body.trim().split("\n")[0].slice(0, 80) || "Untitled draft";
  msg.style.color = "var(--muted)"; msg.textContent = "Saving…";
  try {
    let r;
    if (kind === "tasks") {
      r = await supabase.from("tasks").insert({ title: firstLine, status: "pending" });
    } else {
      // Don't pass author_id at all: the column defaults to auth.uid() on insert,
      // and that default only applies when the column is omitted — sending an
      // explicit null (as the old code did whenever `session` was stale) overrides
      // the default and makes the RLS WITH CHECK (auth.uid() = author_id) fail,
      // which looked like a permissions error but was really this line.
      r = await supabase.from("notes").insert({ title: firstLine, content_html: jkEsc(body).replace(/\n/g, "<br>") });
    }
    if (r.error) { msg.style.color = "var(--danger)"; msg.textContent = jcErrMsg(r.error); return; }
    msg.style.color = "var(--ok)"; msg.textContent = kind === "tasks" ? "Saved as a task." : "Saved as a note.";
  } catch (err) {
    msg.style.color = "var(--danger)"; msg.textContent = "Could not save — " + (err && err.message || err); console.error(err);
  }
}

async function jkCopyGrammar() {
  const t = window.__jkLastCorrected || "";
  if (!t) return;
  try { await navigator.clipboard.writeText(t); toast("Corrected text copied — کاپی ہو گیا۔"); }
  catch (_) { toast("Could not copy — select manually.", true); }
}
