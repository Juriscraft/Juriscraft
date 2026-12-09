// Pakistan Case Law Integration — split out of app-main.js.
// Uses the Anthropic API via a Supabase Edge Function (pcl-search) to search
// live Pakistani judgments and save them to case_law_references. Wired to
// three independent trigger points: the Library tab's own search box, the
// Admin "Import from Pakistan Case Law" button, the Library reader's
// per-section search (reads legal-library.js's libReaderItem), and a
// post-research auto-suggest hook on any [data-act='research-law'] button.
// NOTE: the keydown listener for #rep-legal-search / #rep-student-search /
// #pm-search stayed behind in app-main.js — it shares a line with the PCL
// listeners here but belongs to unrelated report/profile-management search
// boxes (repLoadLegal / repLoadStudent / loadProfileMgmtList), which aren't
// exported from app-main.js.
import { session, SUPABASE_URL, SUPABASE_ANON_KEY, esc, supabase, jcErrMsg } from "./app-main.js";
import { libReaderItem } from "./legal-library.js";

// =====================================================================

/** Call the Pakistan Case Law MCP server via our own backend proxy (/api/pcl-search).
 *  The Anthropic API key must never live in browser code — see api/pcl-search.js for why
 *  this used to be a direct, always-401 call straight from here to api.anthropic.com. */
async function pclCallMCP(userMessage) {
  // Routed to the Supabase Edge Function (not a same-origin /api/* route — this app has
  // no Node/Vercel-style API layer, only Supabase). Requires the caller to be signed in:
  // the function is deployed with verify_jwt=true, so the user's access token must be sent.
  if (!session?.access_token) throw new Error("Please sign in to search Pakistan Case Law.");
  const resp = await fetch(`${SUPABASE_URL}/functions/v1/pcl-search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${session.access_token}`, "apikey": SUPABASE_ANON_KEY },
    body: JSON.stringify({ prompt: userMessage }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

/** Parse MCP tool results from Anthropic response — handles all PCL response shapes */
function pclExtractResults(data) {
  if (!data || !Array.isArray(data.content)) return [];
  const results = [];
  const seen = new Set(); // deduplicate by case_title+citation

  function tryPush(obj) {
    if (!obj || typeof obj !== "object") return;
    // Normalise field names — PCL MCP uses various shapes
    const norm = {
      case_title: obj.case_title || obj.title || obj.name || obj.case_name || null,
      citation:   obj.citation || obj.citation_text || obj.citation_number || obj.citation_ref || null,
      court:      obj.court || obj.court_name || obj.tribunal || null,
      year:       obj.year || obj.decision_year || obj.date_decided || null,
      url:        obj.url || obj.judgment_url || obj.link || obj.full_text_url || null,
      headnotes:  obj.headnotes || obj.summary || obj.head_notes || obj.abstract || obj.snippet || obj.excerpt || null,
      id:         obj.id || obj.case_id || null,
    };
    if (!norm.case_title && !norm.citation) return; // skip empty
    const key = (norm.case_title||"") + "|" + (norm.citation||"");
    if (seen.has(key)) return;
    seen.add(key);
    results.push(norm);
  }

  function tryParseText(text) {
    if (!text) return;
    // Try direct JSON
    try { const p = JSON.parse(text); if (Array.isArray(p)) p.forEach(tryPush); else tryPush(p); return; } catch {}
    // Try JSON inside ```json … ```
    const fenced = text.match(/```(?:json)?\s*\n?([\s\S]+?)\n?```/g);
    if (fenced) {
      for (const f of fenced) {
        const inner = f.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```$/, "");
        try { const p = JSON.parse(inner); if (Array.isArray(p)) p.forEach(tryPush); else tryPush(p); } catch {}
      }
    }
    // Try extracting JSON array anywhere in text
    const arrMatch = text.match(/\[[\s\S]*?\]/g);
    if (arrMatch) {
      for (const m of arrMatch) {
        try { const p = JSON.parse(m); if (Array.isArray(p) && p.length) p.forEach(tryPush); } catch {}
      }
    }
  }

  for (const block of data.content) {
    if (block.type === "mcp_tool_result") {
      // content can be string or array
      if (typeof block.content === "string") tryParseText(block.content);
      else if (Array.isArray(block.content)) {
        for (const c of block.content) {
          if (c.type === "text") tryParseText(c.text);
          else if (typeof c === "string") tryParseText(c);
        }
      } else if (block.content && typeof block.content === "object") {
        tryPush(block.content);
      }
    } else if (block.type === "text" && block.text) {
      tryParseText(block.text);
    }
  }
  return results;
}

/** Render a list of PCL case results as cards */
function pclRenderCaseCards(cases, container, {
  onSave, // async fn(caseObj) → void
  onView, // fn(caseObj) → void
  compact = false
} = {}) {
  if (!cases || !cases.length) {
    container.innerHTML = `<div class="empty-box">کوئی فیصلہ نہیں ملا۔ No judgments found — try different search terms.</div>`;
    return;
  }
  container.innerHTML = cases.map((c, i) => {
    const title = esc(c.case_title || c.title || c.name || "Untitled");
    const citation = esc(c.citation || c.citation_text || c.citation_number || "");
    const court = esc(c.court || c.court_name || "");
    const year = c.year || c.decision_year || "";
    const snippet = esc((c.headnotes || c.summary || c.snippet || "").slice(0, 220));
    const url = c.url || c.judgment_url || c.link || "";
    return `<div class="ds-section-block" style="margin-bottom:8px;padding:10px 12px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap">
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;font-size:13px;color:var(--ink)">${title}</div>
          ${citation ? `<div style="font-size:12px;color:var(--accent);font-weight:500;margin-top:2px">${citation}</div>` : ""}
          <div style="font-size:12px;color:var(--muted);margin-top:2px">${court}${year ? " · " + year : ""}</div>
          ${snippet ? `<div style="font-size:12px;color:var(--ink-soft);margin-top:5px;line-height:1.5" dir="auto">${snippet}${(c.headnotes||c.summary||"").length > 220 ? "…" : ""}</div>` : ""}
        </div>
        <div style="display:flex;gap:5px;flex-shrink:0;flex-direction:column;align-items:flex-end">
          ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm" style="font-size:11px">📄 Read Judgment</a>` : ""}
          ${onView ? `<button class="btn btn-ghost btn-sm" style="font-size:11px" data-pcl-view="${i}">👁 Details</button>` : ""}
          ${onSave ? `<button class="btn btn-primary btn-sm" style="font-size:11px" data-pcl-save="${i}">💾 Save to DB</button>` : ""}
        </div>
      </div>
    </div>`;
  }).join("");

  // Wire up save/view buttons
  if (onSave) {
    container.querySelectorAll("[data-pcl-save]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const idx = +btn.dataset.pclSave;
        btn.disabled = true; btn.textContent = "Saving…";
        try {
          await onSave(cases[idx]);
          btn.textContent = "✓ Saved";
          btn.style.background = "var(--ok)";
        } catch (e) {
          btn.disabled = false; btn.textContent = "💾 Save to DB";
          toast("Could not save: " + (e.message || e), true);
        }
      });
    });
  }
  if (onView) {
    container.querySelectorAll("[data-pcl-view]").forEach(btn => {
      btn.addEventListener("click", () => onView(cases[+btn.dataset.pclView]));
    });
  }
}

/** Save a PCL case object to Supabase case_law_references */
async function pclSaveToSupabase(c, extraFields = {}) {
  const citation_text = c.citation || c.citation_text || c.citation_number || (c.case_title || c.title || "");
  const case_title = c.case_title || c.title || c.name || null;
  const court = c.court || c.court_name || null;
  const year = c.year || c.decision_year ? Number(c.year || c.decision_year) : null;
  const source_url = c.url || c.judgment_url || c.link || null;
  // Guard against duplicate citations: the same PCL result can be saved more than once
  // (double-click, or re-saved while drafting a different document) — case_law_references
  // has no DB-level unique constraint on citation_text, so check here first.
  if (citation_text) {
    const { data: existing } = await supabase.from("case_law_references").select("id").eq("citation_text", citation_text).limit(1).maybeSingle();
    if (existing) { toast(`Already saved — see it in Admin → Case-Law References.`); return existing; }
  }
  const { data, error } = await supabase.from("case_law_references").insert({
    citation_text, case_title, court, year, source_url,
    verification_status: "not_yet_verified",
    ...extraFields
  }).select("id").single();
  if (error) throw new Error(jcErrMsg(error) || "DB insert failed");
  toast(`Case saved — verify it in Admin → Case-Law References.`);
  return data;
}

/** Show case details in a small modal */
function pclShowCaseDetail(c) {
  const title = c.case_title || c.title || c.name || "Case Details";
  const citation = c.citation || c.citation_text || c.citation_number || "";
  const court = c.court || c.court_name || "";
  const year = c.year || c.decision_year || "";
  const url = c.url || c.judgment_url || c.link || "";
  const full = c.headnotes || c.summary || c.full_text || c.text || "";
  const html = `
    <div class="modal-backdrop show" id="pcl-detail-modal" style="z-index:900">
      <div class="modal-box" style="max-width:680px;max-height:80vh;overflow-y:auto">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:12px">
          <div>
            <h3 style="margin:0;font-family:var(--font-head);font-size:16px" dir="auto">${esc(title)}</h3>
            ${citation ? `<div style="color:var(--accent);font-weight:600;font-size:13px;margin-top:3px">${esc(citation)}</div>` : ""}
            <div style="color:var(--muted);font-size:12.5px;margin-top:2px">${esc(court)}${year ? " · " + year : ""}</div>
          </div>
          <button class="btn-icon" id="pcl-detail-close" style="flex-shrink:0"><span class="ic ic-sm ic-x"></span></button>
        </div>
        ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm" style="margin-bottom:12px;display:inline-flex">📄 Open Full Judgment on Pakistan Case Law</a>` : ""}
        ${full ? `<div style="font-size:13.5px;line-height:1.75;white-space:pre-wrap;border:1px solid var(--border);border-radius:var(--radius);padding:12px;background:var(--surface-2)" dir="auto">${esc(full)}</div>` : `<div class="empty-box">Full text not available in search results — open judgment link above.</div>`}
        <div style="margin-top:12px;display:flex;gap:8px">
          <button class="btn btn-primary btn-sm" id="pcl-detail-save">💾 Save to My Database</button>
          <button class="btn btn-ghost btn-sm" id="pcl-detail-close2">Close</button>
        </div>
      </div>
    </div>`;
  const div = document.createElement("div");
  div.innerHTML = html;
  document.body.appendChild(div.firstElementChild);
  const modal = document.getElementById("pcl-detail-modal");
  const close = () => modal.remove();
  document.getElementById("pcl-detail-close").addEventListener("click", close);
  document.getElementById("pcl-detail-close2").addEventListener("click", close);
  modal.addEventListener("click", e => { if (e.target.id === "pcl-detail-modal") close(); });
  document.getElementById("pcl-detail-save").addEventListener("click", async (ev) => {
    ev.target.disabled = true; ev.target.textContent = "Saving…";
    try { await pclSaveToSupabase(c); ev.target.textContent = "✓ Saved"; ev.target.style.background = "var(--ok)"; }
    catch (e) { ev.target.disabled = false; ev.target.textContent = "💾 Save to My Database"; toast("Error: " + e.message, true); }
  });
}

// --- Library tab: Pakistan Case Law main search ---
async function pclMainSearch() {
  const query = document.getElementById("pcl-main-search")?.value.trim();
  const court = document.getElementById("pcl-court-filter")?.value || "";
  const statusEl = document.getElementById("pcl-search-status");
  const resultsEl = document.getElementById("pcl-search-results");
  if (!query) { if (statusEl) { statusEl.style.color = "var(--danger)"; statusEl.textContent = "Please enter a search term."; } return; }
  if (statusEl) { statusEl.style.color = "var(--muted)"; statusEl.textContent = "Searching Pakistan Case Law…"; }
  if (resultsEl) resultsEl.innerHTML = `<div style="color:var(--muted);font-size:12.5px;padding:8px">Searching live database…</div>`;
  try {
    const courtClause = court ? ` Filter by court: ${court}.` : "";
    const prompt = `Use the caselaw_search tool to search for: "${query}".${courtClause} Find up to 10 relevant Pakistani judgments. After getting results, output ONLY a JSON array (no other text) where each object has: case_title, citation, court, year, url, headnotes.`;
    const data = await pclCallMCP(prompt);
    const cases = pclExtractResults(data);
    if (statusEl) statusEl.textContent = cases.length ? `${cases.length} judgment(s) found.` : "No results — try different keywords.";
    if (resultsEl) {
      pclRenderCaseCards(cases, resultsEl, {
        onSave: (c) => pclSaveToSupabase(c),
        onView: (c) => pclShowCaseDetail(c)
      });
    }
  } catch (err) {
    if (statusEl) { statusEl.style.color = "var(--danger)"; statusEl.textContent = "Search failed: " + (err.message || err); }
    if (resultsEl) resultsEl.innerHTML = "";
    console.error("PCL search error:", err);
  }
}

// --- Library reader: search case law for current section ---
async function pclSearchForSection() {
  const item = libReaderItem; if (!item) return;
  const btn = document.getElementById("lib-reader-pcl-search");
  const resultsEl = document.getElementById("lib-pcl-results");
  if (!btn || !resultsEl) return;
  btn.disabled = true; btn.textContent = "Searching…";
  resultsEl.style.display = "block";
  resultsEl.innerHTML = `<div class="state-msg">Searching Pakistan Case Law for ${esc(item.statuteKey)} s.${esc(String(item.number))}…</div>`;
  try {
    const query = `${item.statuteKey} section ${item.number}${item.heading ? " " + item.heading : ""}`;
    const prompt = `Use the caselaw_search tool to find Pakistani judgments that interpret or apply: "${query}". Find up to 8 relevant cases. After getting results, output ONLY a JSON array (no other text) where each object has: case_title, citation, court, year, url, headnotes.`;
    const data = await pclCallMCP(prompt);
    const cases = pclExtractResults(data);
    if (!cases.length) {
      resultsEl.innerHTML = `<div class="empty-box" style="font-size:12.5px">No judgments found for this section in Pakistan Case Law database.</div>`;
    } else {
      resultsEl.innerHTML = `<div style="font-size:12px;color:var(--accent);font-weight:600;margin-bottom:8px">📚 ${cases.length} judgment(s) from Pakistan Case Law — Save any to your database to use in AI drafts:</div>`;
      const cardsDiv = document.createElement("div");
      resultsEl.appendChild(cardsDiv);
      pclRenderCaseCards(cases, cardsDiv, {
        onSave: async (c) => pclSaveToSupabase(c, {
          statute_key: item.statuteKey,
          section_number: String(item.number)
        }),
        onView: (c) => pclShowCaseDetail(c)
      });
    }
  } catch (err) {
    resultsEl.innerHTML = `<div style="color:var(--danger);font-size:12.5px;padding:8px">Error: ${esc(err.message || String(err))}</div>`;
    console.error("PCL section search:", err);
  } finally {
    btn.disabled = false; btn.textContent = "🔍 Search Pakistan Case Law";
  }
}

// --- Admin: import from Pakistan Case Law ---
async function pclAdminImport() {
  const query = document.getElementById("adm-pcl-query")?.value.trim();
  const statusEl = document.getElementById("adm-case-msg");
  const resultsEl = document.getElementById("adm-pcl-import-results");
  if (!query) { if (statusEl) { statusEl.style.color = "var(--danger)"; statusEl.textContent = "Enter a search term first."; } return; }
  if (statusEl) { statusEl.style.color = "var(--muted)"; statusEl.textContent = "Searching Pakistan Case Law…"; }
  if (resultsEl) { resultsEl.style.display = "block"; resultsEl.innerHTML = `<div class="state-msg">Searching…</div>`; }
  try {
    const prompt = `Use the caselaw_search tool to search for: "${query}". Find up to 10 relevant Pakistani judgments. After getting results, output ONLY a JSON array (no other text) where each object has: case_title, citation, court, year, url, headnotes.`;
    const data = await pclCallMCP(prompt);
    const cases = pclExtractResults(data);
    if (statusEl) statusEl.textContent = cases.length ? `${cases.length} result(s) found.` : "No results.";
    if (resultsEl) {
      pclRenderCaseCards(cases, resultsEl, {
        onSave: async (c) => { await pclSaveToSupabase(c); loadAdminCaseLaw(); },
        onView: (c) => pclShowCaseDetail(c)
      });
    }
  } catch (err) {
    if (statusEl) { statusEl.style.color = "var(--danger)"; statusEl.textContent = "Error: " + (err.message || err); }
    if (resultsEl) resultsEl.style.display = "none";
    console.error("PCL admin import:", err);
  }
}

// --- Drafting Studio: auto-suggest case law ---
async function pclSuggestForDraft(panel) {
  const factsEl = panel.querySelector("#ds-f-facts") || panel.querySelector("[data-vs-ta]");
  const facts = factsEl?.value?.trim();
  if (!facts || facts.length < 30) return;
  const statusEl = panel.querySelector("[data-vs-research-msg]");
  const reviewBox = panel.querySelector("[data-vs-research-review]");
  if (statusEl) { statusEl.style.color = "var(--muted)"; statusEl.textContent = "Also searching Pakistan Case Law for live judgments…"; }
  try {
    const prompt = `Use the caselaw_search tool to find Pakistani judgments relevant to this legal matter: "${facts.slice(0, 500)}". Find up to 5 most relevant cases. After getting results, output ONLY a JSON array (no other text) where each object has: case_title, citation, court, year, url, headnotes.`;
    const data = await pclCallMCP(prompt);
    const cases = pclExtractResults(data);
    if (!cases.length) return;
    // Insert PCL results below research review
    let pclBox = panel.querySelector("[data-pcl-draft-results]");
    if (!pclBox) {
      pclBox = document.createElement("div");
      pclBox.setAttribute("data-pcl-draft-results", "1");
      pclBox.style.cssText = "margin-top:12px;border:1px solid var(--accent);border-radius:var(--radius);padding:10px";
      if (reviewBox) reviewBox.after(pclBox);
      else if (statusEl) statusEl.after(pclBox);
    }
    pclBox.innerHTML = `<div style="font-size:12px;font-weight:600;color:var(--accent);margin-bottom:8px">📚 Live Pakistan Case Law suggestions (save to DB to cite in AI draft):</div>`;
    const cardsDiv = document.createElement("div");
    pclBox.appendChild(cardsDiv);
    pclRenderCaseCards(cases, cardsDiv, {
      onSave: async (c) => { await pclSaveToSupabase(c); },
      onView: (c) => pclShowCaseDetail(c),
      compact: true
    });
    if (statusEl) { statusEl.style.color = "var(--ok)"; statusEl.textContent = `Verified DB search done. Also found ${cases.length} live Pakistan Case Law judgment(s) below.`; }
  } catch (err) {
    console.warn("PCL draft suggest:", err);
    // silent fail — this is a bonus feature
  }
}

// --- Wire up Library tab: Pakistan Case Law main search ---
document.getElementById("pcl-search-btn")?.addEventListener("click", pclMainSearch);
document.getElementById("pcl-main-search")?.addEventListener("keydown", e => { if (e.key === "Enter") pclMainSearch(); });

// --- Wire up Library reader: Pakistan Case Law button ---
document.getElementById("lib-reader-pcl-search")?.addEventListener("click", pclSearchForSection);

// --- Wire up Admin: Pakistan Case Law import ---
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-act='adm-pcl-import']")) { await pclAdminImport(); }
});
document.getElementById("adm-pcl-query")?.addEventListener("keydown", e => { if (e.key === "Enter") pclAdminImport(); });

// --- Patch jcResearchLaw to also trigger PCL suggestions ---
// The research button uses data-act="research-law" (not data-vs-research)
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act='research-law']");
  if (btn) {
    const panel = btn.closest("[id^='pn-']");
    if (panel) {
      // After a short delay (let the original handler run first), trigger PCL
      setTimeout(() => pclSuggestForDraft(panel), 2800);
    }
  }
});

// END Pakistan Case Law Integration
