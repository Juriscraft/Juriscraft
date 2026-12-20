import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { generateAIJSON, verifyClaimWithSearch, transcribeImage, transcribeAudio } from "./ai_fallback.ts";
import { fetchVerifiedLibrary, sbInsert } from "./db.ts";
import { validateLegalContent } from "./validate-legal-content.ts";

// ai-services/index.ts
// Deno/Supabase Edge Function port of the old Vercel api/*.js handlers:
//   extract-facts.js, generate-draft.js, research-citations.js, verify-citation.js,
//   ingest-notes.js, import-legal-content.js (+ its validate-legal-content.js lib).
// Mirrors legal-tools/index.ts's single-file action-switch pattern for consistency.
//
// Per app-main.js's /api/* shim, every action here is called with the signed-in
// user's Supabase access token (Authorization: Bearer <session token>), never the
// bare anon key — this function requires a real session for every action (unlike
// legal-tools, which is intentionally public). A missing/invalid Authorization
// header is rejected with 401 before any AI call is made.
//
// AUDIT NOTE — api/validate-legal-content.js (the old standalone route) is NOT
// ported as its own action: it duplicated what import-legal-content already does
// via { validateOnly: true }. validateLegalContent() lives only in
// validate-legal-content.ts now, imported by the import-legal-content action.

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.get("Authorization") || req.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m ? m[1] : null;
}

// ================= extract-facts =================
async function handleExtractFacts(body: any) {
  const transcript = typeof body.transcript === "string" ? body.transcript : "";
  const targets = body.targets;
  if (!transcript.trim()) return jsonResponse({ error: "transcript (non-empty string) is required" }, 400);
  if (!Array.isArray(targets) || targets.length === 0 || !targets.every((t: any) => typeof t === "string")) {
    return jsonResponse({ error: "targets (non-empty array of field-label strings) is required" }, 400);
  }
  if (transcript.length > 20000) return jsonResponse({ error: "transcript is too long" }, 400);

  const fieldList = targets.map((label: string, i: number) => `${i}: ${label}`).join("\n");
  const prompt =
    "You are helping a Pakistani lawyer split a client's spoken statement into the correct form fields of a " +
    "legal drafting application. Below is a numbered list of the available fields, followed by the transcript " +
    "(it may be Urdu, English, or a mix of both, and may contain speech-recognition errors).\n\n" +
    "Rules:\n" +
    "- For each distinct fact in the transcript, assign it to the single most appropriate field by its number.\n" +
    "- Do not invent, infer, or add facts that are not stated in the transcript.\n" +
    "- Keep the speaker's own wording (lightly cleaned of filler words like \"um\", repeated words) — do not " +
    "translate, paraphrase, or summarize beyond trimming filler.\n" +
    "- If a fact does not clearly belong to any listed field, leave it out rather than forcing it into the wrong field.\n" +
    "- A field may end up with one fact, several facts (joined naturally), or none at all.\n" +
    "- Never guess information such as dates, CNIC numbers, or amounts that were not actually said.\n\n" +
    "FIELDS:\n" + fieldList + "\n\n" +
    "TRANSCRIPT:\n" + transcript;

  const schema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { index: { type: "integer" }, value: { type: "string" } },
          required: ["index", "value"],
        },
      },
    },
    required: ["items"],
  };

  try {
    const { result, provider, model, attempts } = await generateAIJSON(prompt, schema, { temperature: 0.1 });
    const items = Array.isArray(result.items)
      ? result.items.filter(
          (it: any) =>
            it && Number.isInteger(it.index) && it.index >= 0 && it.index < targets.length &&
            typeof it.value === "string" && it.value.trim().length > 0
        )
      : [];
    return jsonResponse({ items, _meta: { provider, model, attempts } });
  } catch (e: any) {
    return jsonResponse({ error: "Every configured AI provider failed (likely free-tier quota exhausted on all of them).", attempts: e.attempts || [] }, e.status || 500);
  }
}

// ================= research-citations =================
function buildLibraryText(lib: any) {
  const statuteName = new Map((lib.statutes || []).map((s: any) => [String(s.id), s.short_name || s.name]));
  const sections = (lib.sections || [])
    .map((s: any) => `SECTION:${s.id} | ${statuteName.get(String(s.statute_id)) || s.statute_id} | s.${s.section_number} ${s.heading || ""}`)
    .join("\n") || "(none verified)";
  const grounds = (lib.grounds || []).map((g: any) => `GROUND:${g.id} | ${String(g.ground_text || "").slice(0, 160)}`).join("\n") || "(none verified)";
  const caseLaw = (lib.caseLaw || []).map((c: any) => `CASE:${c.id} | ${c.case_title || "Unreported"} | ${c.citation_text || ""} | ${c.court || ""} ${c.year || ""}`).join("\n") || "(none verified)";
  return `VERIFIED STATUTE SECTIONS:\n${sections}\n\nVERIFIED GROUNDS:\n${grounds}\n\nVERIFIED CASE LAW:\n${caseLaw}`;
}

async function handleResearchCitations(body: any, userToken: string | null) {
  const transcript = typeof body.transcript === "string" ? body.transcript : "";
  if (!transcript.trim()) return jsonResponse({ error: "transcript (non-empty string) is required" }, 400);
  if (transcript.length > 20000) return jsonResponse({ error: "transcript is too long" }, 400);

  let library;
  try {
    library = await fetchVerifiedLibrary(userToken);
  } catch {
    return jsonResponse({ candidates: [], note: "Could not reach the verified database — no candidates to show." });
  }
  const hasAny = (library.sections || []).length || (library.grounds || []).length || (library.caseLaw || []).length;
  if (!hasAny) {
    return jsonResponse({ candidates: [], note: "The verified database currently has no sections, grounds, or case law entered." });
  }

  const prompt =
    "You are a legal research assistant. You may ONLY use the VERIFIED LIBRARY below — a closed list from our " +
    "own database. You must NEVER suggest a statute, section, ground, or case that is not in this exact list, " +
    "even if you believe one exists from general knowledge. This is a closed-book search, not open research.\n\n" +
    "Read the transcript and find every entry in the VERIFIED LIBRARY that is actually relevant to it. For each " +
    "one, copy its exact id token (e.g. \"SECTION:14\", \"GROUND:3\", \"CASE:7\") into `token`, state your " +
    "confidence (high/medium/low), and a short one-line reason addressed directly to the lawyer explaining why " +
    "it's relevant (\"This covers the offence you described\" style, never \"the user described...\"). If " +
    "nothing in the library is genuinely relevant, return an empty list — do not force a weak match.\n\n" +
    "=== VERIFIED LIBRARY ===\n" + buildLibraryText(library) + "\n=== END LIBRARY ===\n\n" +
    "TRANSCRIPT:\n" + transcript;

  const schema = {
    type: "object",
    properties: {
      candidates: {
        type: "array",
        items: {
          type: "object",
          properties: { token: { type: "string" }, confidence: { type: "string", enum: ["high", "medium", "low"] }, reason: { type: "string" } },
          required: ["token", "reason"],
        },
      },
    },
    required: ["candidates"],
  };

  let aiOut;
  try {
    aiOut = await generateAIJSON(prompt, schema, { temperature: 0.1 });
  } catch (e: any) {
    return jsonResponse({ error: "Every configured AI provider failed.", attempts: e.attempts || [] }, e.status || 500);
  }

  const secIds = new Set((library.sections || []).map((s: any) => String(s.id)));
  const groundIds = new Set((library.grounds || []).map((g: any) => String(g.id)));
  const caseIds = new Set((library.caseLaw || []).map((c: any) => String(c.id)));
  const statuteName = new Map((library.statutes || []).map((s: any) => [String(s.id), s.short_name || s.name]));
  const secById = new Map((library.sections || []).map((s: any) => [String(s.id), s]));
  const groundById = new Map((library.grounds || []).map((g: any) => [String(g.id), g]));
  const caseById = new Map((library.caseLaw || []).map((c: any) => [String(c.id), c]));

  const raw = Array.isArray(aiOut.result?.candidates) ? aiOut.result.candidates : [];
  const candidates: any[] = [];
  for (const c of raw) {
    const m = /^(SECTION|GROUND|CASE):(.+)$/.exec(String(c?.token || "").trim());
    if (!m) continue;
    const [, kind, id] = m;
    if (kind === "SECTION" && secIds.has(id)) {
      const s: any = secById.get(id);
      candidates.push({ type: "section", id, label: `s.${s.section_number} ${s.heading || ""} — ${statuteName.get(String(s.statute_id)) || ""}`.trim(), confidence: c.confidence || "medium", reason: typeof c.reason === "string" ? c.reason : "" });
    } else if (kind === "GROUND" && groundIds.has(id)) {
      const g: any = groundById.get(id);
      candidates.push({ type: "ground", id, label: g.ground_text.slice(0, 100), confidence: c.confidence || "medium", reason: typeof c.reason === "string" ? c.reason : "" });
    } else if (kind === "CASE" && caseIds.has(id)) {
      const cs: any = caseById.get(id);
      candidates.push({ type: "case", id, label: `${cs.case_title || "Unreported"} — ${cs.citation_text || ""}`, confidence: c.confidence || "medium", reason: typeof c.reason === "string" ? c.reason : "" });
    }
    // anything that doesn't match a real verified id is silently dropped — never shown, never invented
  }

  return jsonResponse({ candidates, _meta: { provider: aiOut.provider, model: aiOut.model, attempts: aiOut.attempts } });
}

// ================= generate-draft =================
function formatLibraryForPrompt(lib: any) {
  const pa = (lib.practiceAreas || []).map((p: any) => `${p.id} | ${p.name}${p.description ? " — " + p.description : ""}`).join("\n") || "(none in database)";
  const statuteName = new Map((lib.statutes || []).map((s: any) => [String(s.id), s.short_name || s.name]));
  const statutes = (lib.statutes || []).map((s: any) => `${s.id} | ${s.short_name || s.name}${s.year ? " (" + s.year + ")" : ""}`).join("\n") || "(none verified)";
  const sections = (lib.sections || [])
    .map((s: any) => `${s.id} | statute:${statuteName.get(String(s.statute_id)) || s.statute_id} | s.${s.section_number} ${s.heading || ""}${s.bailable != null ? " | bailable:" + s.bailable : ""}`)
    .join("\n") || "(none verified)";
  const bail = (lib.bailCategories || []).map((b: any) => `${b.id} | ${b.name}${b.statutory_basis ? " | " + b.statutory_basis : ""}`).join("\n") || "(none verified)";
  const grounds = (lib.grounds || []).map((g: any) => `${g.id} | bail_category:${g.bail_category_id || "-"} | ${String(g.ground_text || "").slice(0, 160)}`).join("\n") || "(none verified)";
  const caseLaw = (lib.caseLaw || []).map((c: any) => `${c.id} | ${c.case_title || "Unreported"} | ${c.citation_text || ""} | ${c.court || ""} ${c.year || ""}`).join("\n") || "(none verified)";
  return (
    `PRACTICE AREAS (id | name):\n${pa}\n\n` +
    `VERIFIED STATUTES (id | name):\n${statutes}\n\n` +
    `VERIFIED STATUTE SECTIONS (id | statute | section + heading):\n${sections}\n\n` +
    `VERIFIED BAIL CATEGORIES (id | name):\n${bail}\n\n` +
    `VERIFIED GROUNDS (id | bail_category | text):\n${grounds}\n\n` +
    `VERIFIED CASE LAW (id | title | citation | court year):\n${caseLaw}`
  );
}

function resolveTokens(draftWithTokens: string, lib: any) {
  const secMap = new Map((lib.sections || []).map((s: any) => [String(s.id), s]));
  const caseMap = new Map((lib.caseLaw || []).map((c: any) => [String(c.id), c]));
  const groundMap = new Map((lib.grounds || []).map((g: any) => [String(g.id), g]));
  const statuteMap = new Map((lib.statutes || []).map((s: any) => [String(s.id), s]));
  const used: any = { sections: [], caseLaw: [], grounds: [] };
  let researchNeeded = 0;

  const text = String(draftWithTokens || "").replace(/\{\{(SECTION|CASE|GROUND):([^}]+)\}\}/g, (m, kind, id) => {
    id = id.trim();
    if (kind === "SECTION") {
      const s: any = secMap.get(id);
      if (!s) { researchNeeded++; return "[NEEDS RESEARCH — section not in verified database]"; }
      used.sections.push(s);
      const statute: any = statuteMap.get(String(s.statute_id));
      const statuteName = statute ? statute.short_name || statute.name : "";
      return `Section ${s.section_number}${s.heading ? " (" + s.heading + ")" : ""}${statuteName ? ", " + statuteName : ""}${s.source_citation ? " [" + s.source_citation + "]" : ""}`;
    }
    if (kind === "CASE") {
      const c: any = caseMap.get(id);
      if (!c) { researchNeeded++; return "[NEEDS RESEARCH — case not in verified database]"; }
      used.caseLaw.push(c);
      return `${c.case_title || "Unreported"}${c.citation_text ? ", " + c.citation_text : ""}${c.court ? " (" + c.court + (c.year ? " " + c.year : "") + ")" : ""}`;
    }
    if (kind === "GROUND") {
      const g: any = groundMap.get(id);
      if (!g) { researchNeeded++; return "[NEEDS RESEARCH — ground not in verified database]"; }
      used.grounds.push(g);
      return g.ground_text + (g.source_citation ? ` [${g.source_citation}]` : "");
    }
    return m;
  });

  const manualPlaceholders = (text.match(/\[NEEDS RESEARCH[:\]]/gi) || []).length;
  return { text, used, researchNeeded: Math.max(researchNeeded, manualPlaceholders) };
}

async function handleGenerateDraft(body: any, userToken: string | null) {
  const { transcript, mode, approvedCitations, language } = body || {};
  const isGeneral = mode === "general";
  const LANG_NAMES: Record<string, string> = {
    en: "English",
    ur: "Urdu (Nastaliq/Perso-Arabic script — اردو رسم الخط)",
    "ur-rm": "Roman Urdu (Urdu language written in Latin letters, NOT English and NOT Nastaliq script)",
    hi: "Hindi (Devanagari script — हिन्दी)",
  };
  const langCode = ["en", "ur", "ur-rm", "hi"].includes(language) ? language : null;
  const langName = langCode ? LANG_NAMES[langCode] : null;
  const languageInstruction = langName
    ? "LANGUAGE — NON-NEGOTIABLE: The lawyer has explicitly chosen " + langName + " as the draft language. " +
      "Write draftWithTokens ENTIRELY in " + langName + " — every heading (court name, cause title, \"IN THE ... " +
      "COURT\", party labels, \"Jurisdiction\", \"Facts\", \"Grounds\", \"Prayer\" etc.), every sentence, and every " +
      "label, with no exceptions. Do NOT mix in English words, headings, or phrases if the chosen language is not " +
      "English, and do NOT mix in Urdu/Hindi if the chosen language is English. Proper nouns, party names, and " +
      "statute/case citation tokens ({{SECTION:id}}, {{CASE:id}}, {{GROUND:id}}) may keep their original form, but " +
      "every surrounding word, heading, and label must be in " + langName + " only. This rule overrides any " +
      "instinct to default to the transcript's own language or to English legal convention.\n\n"
    : "";

  if (typeof transcript !== "string" || !transcript.trim()) return jsonResponse({ error: "transcript (non-empty string) is required" }, 400);
  if (transcript.length > 20000) return jsonResponse({ error: "transcript is too long" }, 400);

  let library: any = { practiceAreas: [], statutes: [], sections: [], bailCategories: [], grounds: [], caseLaw: [] };
  if (!isGeneral) {
    try {
      library = await fetchVerifiedLibrary(userToken);
    } catch {
      // fall through with empty library — a draft with zero verified citations, all flagged
      // [NEEDS RESEARCH], is safe to show; failing the whole request over a DB hiccup is not necessary.
    }
  }
  if (approvedCitations && typeof approvedCitations === "object") {
    const keep = (arr: any[], key: string) => {
      const allow = new Set((approvedCitations[key] || []).map(String));
      return allow.size ? (arr || []).filter((x) => allow.has(String(x.id))) : [];
    };
    library.sections = Array.isArray(approvedCitations.sections) && approvedCitations.sections.length ? keep(library.sections, "sections") : [];
    library.grounds = Array.isArray(approvedCitations.grounds) && approvedCitations.grounds.length ? keep(library.grounds, "grounds") : [];
    library.caseLaw = Array.isArray(approvedCitations.caseLaw) && approvedCitations.caseLaw.length ? keep(library.caseLaw, "caseLaw") : [];
  }

  const libraryText = formatLibraryForPrompt(library);
  const hasAnyVerifiedContent = Boolean(
    (library.statutes || []).length || (library.sections || []).length || (library.bailCategories || []).length ||
    (library.grounds || []).length || (library.caseLaw || []).length
  );

  const generalPrompt =
    "You are a careful, clear drafting assistant. You will read a raw spoken or typed transcript (Urdu, " +
    "English, or mixed, possibly with speech-recognition errors) and produce a well-structured first draft of " +
    "whatever kind of document, letter, note, or piece of writing it is asking for. Nothing you produce is final.\n\n" +
    "IMPORTANT — write every message meant for the user (missingInfo, review.strengths, review.weaknesses) as " +
    "direct, second-person address (\"آپ نے ... نہیں بتایا\" / \"Please confirm ...\"). Never write about them " +
    "in the third person.\n\n" +
    "Do the following, in order:\n" +
    "1. Correct the transcript's grammar, spelling, and punctuation only (Urdu, English, or mixed), without " +
    "changing meaning or adding anything, and return it as correctedTranscript. Use this corrected version for " +
    "every step below.\n" +
    "2. Work out what kind of document or writing this should become (a letter, an essay, class/meeting notes, " +
    "a plan, an email, etc.) from context, and set practiceAreaReason to a one-line description of that choice " +
    "(e.g. \"Formal letter\" or \"Lecture notes\"). Leave practiceAreaId and bailCategoryId as empty strings — " +
    "they are not used in this mode.\n" +
    "3. Sort the content actually present into: jurisdiction (use for any background/context/heading info), " +
    "facts (the main body content), and prayer (use for a closing request/action/conclusion, if any — leave the " +
    "array empty if there isn't one). Do not add facts that were not stated. Keep the user's own wording, " +
    "lightly cleaned of filler words only.\n" +
    "4. If a piece of information this writing would normally need is missing or unclear, list a short, direct " +
    "question for each one in missingInfo. If nothing important is missing, return an empty list.\n" +
    "5. Write a FULL, thorough, well-developed first draft in draftWithTokens — not a short outline or a few " +
    "bullet points. Each section must be properly elaborated in complete sentences and full paragraphs, with " +
    "clear headings, the level of detail and length a real finished document of this kind actually needs. A " +
    "short, skeletal, or summary-style draft is not acceptable here, no {{SECTION}}/{{CASE}}/{{GROUND}} tokens " +
    "needed in this mode — write normally.\n" +
    "6. Critically review your own draft: concrete strengths and weaknesses, addressed directly to the user.\n\n" +
    languageInstruction +
    "TRANSCRIPT:\n" + transcript;

  const legalPrompt =
    "You are assisting a Pakistani lawyer. You will read a raw spoken transcript (Urdu, English, or mixed, " +
    "possibly with speech-recognition errors) and produce a structured first draft for their review. Nothing " +
    "you produce is final or filed.\n\n" +
    "You are given below the VERIFIED REFERENCE LIBRARY from our own legal content database — this is the ONLY " +
    "source you may cite specific statutes, sections, grounds, or case law from. You must NEVER write a specific " +
    "statute name, section number, or case citation yourself in the draft text. Instead:\n" +
    "- To cite a verified statute section, write the token {{SECTION:<id>}} using the exact id from the list below.\n" +
    "- To cite a verified case, write {{CASE:<id>}}.\n" +
    "- To use a verified ground for bail/relief, write {{GROUND:<id>}}.\n" +
    "- If a citation would help here but nothing in the verified library fits, write a plain-language placeholder " +
    "like \"[NEEDS RESEARCH: provision on <topic>]\" — never invent a section number or case name yourself under " +
    "any circumstance, even if you are confident it exists.\n\n" +
    "IMPORTANT — write every message meant for the lawyer (practiceAreaReason, missingInfo, review.strengths, " +
    "review.weaknesses) as direct, second-person address to them (\"آپ نے ... بتایا نہیں\" / \"Please confirm ...\" " +
    "/ \"I could not find ...\"). Never write about them in the third person (\"the user has not provided...\", " +
    "\"it appears the client is asking...\") — speak to them directly, plainly, with no narration of your own " +
    "internal process.\n\n" +
    "Do the following, in order:\n" +
    "1. Stage 1 — Correct the transcript's grammar, spelling, and punctuation only (Urdu, English, or mixed), " +
    "without changing meaning or adding anything, and return it as correctedTranscript. Use this corrected " +
    "version, not the raw one, for every step below.\n" +
    "2. Pick the single best-matching practiceAreaId from the PRACTICE AREAS list below (copy its id exactly), " +
    "or leave practiceAreaId as an empty string if none genuinely fits. State your confidence and a one-line reason.\n" +
    "3. If relevant, pick the best-matching bailCategoryId from VERIFIED BAIL CATEGORIES (empty string if none/n-a).\n" +
    "4. Sort the facts actually present in the corrected transcript into: jurisdiction-related statements, factual " +
    "narrative statements, and the relief/prayer the client appears to want. Do not add facts that were not " +
    "stated. Keep the speaker's own wording, lightly cleaned of filler words only.\n" +
    "5. If a piece of information a document like this normally needs is missing or unclear (e.g. a date, an " +
    "address, a party's full name, which court/forum), list a short, direct question to the lawyer for each one " +
    "in missingInfo, instead of guessing or inventing it. If nothing important is missing, return an empty list.\n" +
    "6. Write a FULL, properly detailed first-draft application/petition" +
    (langName ? " in " + langName + " (see the LANGUAGE instruction below — it governs, not the transcript's own language)" : " (formal legal English, or Urdu if the transcript was mainly Urdu)") +
    " — not a short or skeletal draft. ADDRESSEE — decide this BEFORE writing the heading: not every " +
    "document is filed \"IN THE ... COURT\". From what the facts actually describe, work out who this is really " +
    "addressed to, and head it accordingly: (a) an FIR application, or any application asking police to act " +
    "(register a case, investigate, return property, provide protection) — addressed to the police, heading " +
    "\"To, The Station House Officer (SHO), Police Station ___\" (or SP/DPO for a complaint against police " +
    "inaction) — NOT a court, unless the facts are specifically an application under s.22-A/22-B Cr.P.C. because " +
    "police already refused to register an FIR, which does go to a Magistrate; (b) a mutation/Intikal correction " +
    "or revenue-record dispute — addressed to \"The Tehsildar / Revenue Officer\" or \"The Assistant Commissioner " +
    "(Revenue)\", not a court; (c) a utility/billing/connection complaint against WAPDA — addressed to \"The " +
    "Sub-Divisional Officer (SDO), WAPDA\" or \"The Executive Engineer (XEN), WAPDA\", not a court; (d) a " +
    "departmental appeal against an employer's internal order — addressed to \"The Appellate Authority\" within " +
    "that department, not a court; (e) anything else that is a suit, petition, appeal, revision, or bail " +
    "application in the ordinary sense — addressed \"IN THE [COURT NAME]\" as usual. If facts don't make this " +
    "clear, ask in missingInfo instead of guessing which forum, and default to the ordinary court-heading form. " +
    "Fully develop every section (title/cause " +
    "heading, jurisdiction (or, for a non-court addressee, the equivalent — e.g. the police station/circle, or " +
    "the revenue estate/mauza — instead of a court's jurisdiction), facts narrated in complete numbered " +
    "paragraphs, grounds, and prayer) in the complete " +
    "formal language such a document actually requires in practice, citing only via {{SECTION:id}}/{{CASE:id}}/" +
    "{{GROUND:id}} tokens or [NEEDS RESEARCH: ...] placeholders as instructed above.\n" +
    "7. Critically review your own draft: concrete strengths and weaknesses (missing facts, weak arguments, " +
    "maintainability risk, placeholders still needing research, etc), addressed directly to the lawyer.\n\n" +
    "=== VERIFIED REFERENCE LIBRARY ===\n" + libraryText + "\n=== END LIBRARY ===\n\n" +
    languageInstruction +
    "TRANSCRIPT:\n" + transcript;

  const schema = {
    type: "object",
    properties: {
      correctedTranscript: { type: "string" },
      practiceAreaId: { type: "string" },
      practiceAreaConfidence: { type: "string", enum: ["high", "medium", "low"] },
      practiceAreaReason: { type: "string" },
      bailCategoryId: { type: "string" },
      sections: {
        type: "object",
        properties: {
          jurisdiction: { type: "array", items: { type: "string" } },
          facts: { type: "array", items: { type: "string" } },
          prayer: { type: "array", items: { type: "string" } },
        },
      },
      missingInfo: { type: "array", items: { type: "string" } },
      draftWithTokens: { type: "string" },
      review: {
        type: "object",
        properties: {
          strengths: { type: "array", items: { type: "string" } },
          weaknesses: { type: "array", items: { type: "string" } },
        },
      },
    },
    required: ["practiceAreaId", "sections", "draftWithTokens", "review"],
  };

  let aiOut;
  try {
    aiOut = await generateAIJSON(isGeneral ? generalPrompt : legalPrompt, schema, { temperature: 0.2 });
  } catch (e: any) {
    return jsonResponse({ error: "Every configured AI provider failed (likely free-tier quota exhausted on all of them).", attempts: e.attempts || [] }, e.status || 500);
  }
  const parsed = aiOut.result;

  const paIds = new Set((library.practiceAreas || []).map((p: any) => String(p.id)));
  const bailIds = new Set((library.bailCategories || []).map((b: any) => String(b.id)));
  const practiceArea = paIds.has(String(parsed.practiceAreaId)) ? (library.practiceAreas || []).find((p: any) => String(p.id) === String(parsed.practiceAreaId)) : null;
  const bailCategory = bailIds.has(String(parsed.bailCategoryId)) ? (library.bailCategories || []).find((b: any) => String(b.id) === String(parsed.bailCategoryId)) : null;

  const clean = (arr: any) => (Array.isArray(arr) ? arr.filter((s: any) => typeof s === "string" && s.trim()) : []);
  const { text: draft, used, researchNeeded } = resolveTokens(parsed.draftWithTokens, library);

  return jsonResponse({
    correctedTranscript: typeof parsed.correctedTranscript === "string" && parsed.correctedTranscript.trim() ? parsed.correctedTranscript : transcript,
    missingInfo: clean(parsed.missingInfo),
    suggestedPracticeArea: practiceArea ? practiceArea.name : "",
    suggestedApplicationType: bailCategory ? bailCategory.name : "",
    typeConfidence: ["high", "medium", "low"].includes(parsed.practiceAreaConfidence) ? parsed.practiceAreaConfidence : "low",
    typeReason: typeof parsed.practiceAreaReason === "string" ? parsed.practiceAreaReason : "",
    sections: {
      jurisdiction: clean(parsed?.sections?.jurisdiction),
      facts: clean(parsed?.sections?.facts),
      prayer: clean(parsed?.sections?.prayer),
    },
    draft,
    verifiedCitationsUsed: {
      sections: used.sections.map((s: any) => `s.${s.section_number} ${s.heading || ""} (${s.source_citation || "verified in database"})`.trim()),
      caseLaw: used.caseLaw.map((c: any) => `${c.case_title || "Unreported"} — ${c.citation_text || ""}`.trim()),
      grounds: used.grounds.map((g: any) => g.ground_text),
    },
    citationsNeedingResearch: researchNeeded,
    hasVerifiedLibraryContent: hasAnyVerifiedContent,
    review: { strengths: clean(parsed?.review?.strengths), weaknesses: clean(parsed?.review?.weaknesses) },
    _meta: { provider: aiOut.provider, model: aiOut.model, attempts: aiOut.attempts },
  });
}

// ================= verify-citation =================
// The ONLY place in the app that lets the AI touch the open internet for a legal claim
// (via Gemini's Google Search grounding) — everything else stays closed-book against our
// own verified database. Meant to run on a "[NEEDS RESEARCH: ...]" placeholder the
// generate-draft/research-citations pipeline couldn't resolve.
async function handleVerifyCitation(body: any) {
  const claim = typeof body.claim === "string" ? body.claim : "";
  if (!claim.trim()) return jsonResponse({ error: "claim (non-empty string) is required" }, 400);
  const cleanClaim = claim.trim().replace(/^\[|\]$/g, "").replace(/^NEEDS RESEARCH:?\s*/i, "");
  if (cleanClaim.length > 2000) return jsonResponse({ error: "claim is too long" }, 400);

  let out;
  try {
    out = await verifyClaimWithSearch(cleanClaim);
  } catch (e: any) {
    return jsonResponse({
      error: e.status === 503 && e.message === "gemini_not_configured_for_search"
        ? "GEMINI_API_KEY is not configured on the server — live verification is unavailable."
        : "Could not complete the live search check." + (e.detail ? " " + e.detail : ""),
    }, e.status || 500);
  }

  const raw = out.raw || "";
  const verdictM = /VERDICT:\s*(VERIFIED|UNCERTAIN|INCORRECT)/i.exec(raw);
  const correctedM = /CORRECTED:\s*([\s\S]*?)(?:\nNOTE:|$)/i.exec(raw);
  const noteM = /NOTE:\s*([\s\S]*)$/i.exec(raw);

  const verdict = verdictM ? verdictM[1].toUpperCase() : "UNCERTAIN";
  const corrected = correctedM ? correctedM[1].trim() : cleanClaim;
  const note = noteM ? noteM[1].trim() : (raw ? raw.slice(0, 300) : "");

  return jsonResponse({ verdict, corrected, note, sources: out.sources || [] });
}

// ================= ingest-notes =================
// Only parses — never writes to Supabase itself. The frontend ("AI Ingestion Hub") shows
// the parsed result to the lawyer for review/edit, and only on "Apply" does it insert/update
// cases, case_hearings and parties with the user's own Supabase session (so RLS sees the
// real logged-in user, and nothing is written based on an AI guess the lawyer never looked at).
async function handleIngestNotes(body: any) {
  const notes = typeof body.notes === "string" ? body.notes : "";
  if (!notes.trim()) return jsonResponse({ error: "notes (non-empty string) is required" }, 400);
  if (notes.length > 20000) return jsonResponse({ error: "notes is too long" }, 400);

  const caseList = Array.isArray(body.existingCases) ? body.existingCases.slice(0, 200) : [];
  const caseListText = caseList.length
    ? caseList.map((c: any) => `${c.id}: ${c.title}${c.ref_number ? ` (${c.ref_number})` : ""}`).join("\n")
    : "(none provided)";

  const today = new Date().toISOString().slice(0, 10);

  const prompt =
    "You are helping a Pakistani lawyer turn a dictated or typed note into structured updates for a case " +
    "management system. The note may be Urdu, English, Roman Urdu, or a mix, and may contain speech-recognition " +
    "errors.\n\n" +
    "Today's date is " + today + " (YYYY-MM-DD) — resolve any relative date mentioned in the note (\"kal\", " +
    "\"parson\", \"agle hafte\", \"next Monday\", etc.) against it.\n\n" +
    "EXISTING CASES (id: title) — if the note clearly refers to one of these (by title, reference/FIR number, " +
    "or a named party), set matched_case_id to its id and leave new_case null. Only propose a NEW case if the " +
    "note is clearly about a matter not in this list. Never guess a match you are not reasonably confident about " +
    "— when unsure, leave matched_case_id null and fill new_case instead so the lawyer can decide.\n" +
    caseListText + "\n\n" +
    "Rules:\n" +
    "- Do not invent facts, dates, case numbers, or names that are not stated or clearly implied.\n" +
    "- Keep names and quoted facts in the speaker's own wording (lightly cleaned of filler words).\n" +
    "- hearings: only include an entry if a hearing/court date is actually mentioned. Include hearing_time " +
    "(24-hour HH:MM) only if a specific time was actually stated — do not guess a typical court time.\n" +
    "- parties: only include people/entities the note actually names, with the role it implies (e.g. client, " +
    "opposing party, witness) — leave role null if unclear rather than guessing.\n" +
    "- If the note contains nothing usable for a field, leave it as an empty array/null rather than forcing content.\n\n" +
    "NOTE:\n" + notes;

  const schema = {
    type: "object",
    properties: {
      matched_case_id: { type: ["string", "null"] },
      new_case: {
        type: ["object", "null"],
        properties: {
          title: { type: "string" },
          ref_number: { type: ["string", "null"] },
          case_type: { type: ["string", "null"] },
          court: { type: ["string", "null"] },
        },
        required: ["title"],
      },
      hearings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            hearing_date: { type: "string", description: "YYYY-MM-DD" },
            hearing_time: { type: ["string", "null"], description: "24-hour HH:MM, only if explicitly stated" },
            purpose: { type: ["string", "null"] },
            proceedings: { type: ["string", "null"] },
            next_hearing_date: { type: ["string", "null"] },
          },
          required: ["hearing_date"],
        },
      },
      parties: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, party_role: { type: ["string", "null"] }, contact: { type: ["string", "null"] } },
          required: ["name"],
        },
      },
      summary: { type: "string", description: "one-line plain summary of what this note was about" },
    },
    required: ["hearings", "parties", "summary"],
  };

  let aiOut;
  try {
    aiOut = await generateAIJSON(prompt, schema, { temperature: 0.1 });
  } catch (e: any) {
    return jsonResponse({ error: "Every configured AI provider failed (likely free-tier quota exhausted on all of them).", attempts: e.attempts || [] }, e.status || 500);
  }

  const parsed = aiOut.result || {};
  const clean = {
    matched_case_id: typeof parsed.matched_case_id === "string" && caseList.some((c: any) => c.id === parsed.matched_case_id) ? parsed.matched_case_id : null,
    new_case: parsed.new_case && typeof parsed.new_case === "object" && typeof parsed.new_case.title === "string" && parsed.new_case.title.trim()
      ? { title: parsed.new_case.title.trim(), ref_number: parsed.new_case.ref_number || null, case_type: parsed.new_case.case_type || null, court: parsed.new_case.court || null }
      : null,
    hearings: Array.isArray(parsed.hearings)
      ? parsed.hearings
          .filter((h: any) => h && typeof h.hearing_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h.hearing_date))
          .map((h: any) => ({
            hearing_date: h.hearing_date,
            hearing_time: /^\d{2}:\d{2}$/.test(h.hearing_time || "") ? h.hearing_time : null,
            purpose: h.purpose || null,
            proceedings: h.proceedings || null,
            next_hearing_date: /^\d{4}-\d{2}-\d{2}$/.test(h.next_hearing_date || "") ? h.next_hearing_date : null,
          }))
      : [],
    parties: Array.isArray(parsed.parties)
      ? parsed.parties.filter((p: any) => p && typeof p.name === "string" && p.name.trim()).map((p: any) => ({ name: p.name.trim(), party_role: p.party_role || "other", contact: p.contact || null }))
      : [],
    summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 300) : "",
  };

  return jsonResponse({ parsed: clean, _meta: { provider: aiOut.provider, model: aiOut.model, attempts: aiOut.attempts } });
}

// ================= import-legal-content =================
// Admin-only bulk import for Legal Content Management.
//
// SAFETY RULES (deliberate, not configurable via the payload):
// 1. Validation is atomic: if any row anywhere in the payload fails validation, NOTHING is
//    written. The full list of problems is returned in one pass.
// 2. Every row this function inserts is forced to verification_status = "not_yet_verified",
//    no matter what the incoming JSON says. This endpoint only saves the typing, not the
//    review step — rows must still go through "Mark verified" in the admin panel.
// 3. Writes happen as the signed-in user (their Supabase access token is forwarded), so the
//    same RLS policies that already govern the admin panel govern this too — there is no
//    service-role bypass here.
function slugify(s: string) {
  return String(s || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function decodeJwtSubUnsafe(token: string): string | null {
  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    return payload.sub || null;
  } catch {
    return null;
  }
}

async function handleImportLegalContent(body: any, userToken: string | null) {
  const { payload, validateOnly } = body || {};
  const { valid, errors } = validateLegalContent(payload);
  if (validateOnly) return jsonResponse({ valid, errors });
  if (!userToken) return jsonResponse({ error: "userToken is required — sign in and import as an authenticated admin." }, 401);
  if (!valid) return jsonResponse({ error: "Validation failed — nothing was imported.", validationErrors: errors }, 400);

  const userId = decodeJwtSubUnsafe(userToken);
  const idMap: any = { practice_areas: {}, statutes: {}, bail_categories: {} };
  const inserted: any = { practice_areas: 0, statutes: 0, statute_sections: 0, bail_categories: 0, grounds_library: 0, case_law_references: 0, court_checklists: 0 };
  const auditRows: any[] = [];

  async function insertSection(table: string, rows: any[]) {
    if (!rows || !rows.length) return [];
    try {
      const result = await sbInsert(table, rows, userToken);
      result.forEach((r: any) => auditRows.push({ table_name: table, record_id: r.id, action: "bulk_import", performed_by: userId, source_note: "legal-content JSON import" }));
      return result;
    } catch (e: any) {
      const err: any = new Error(`Writing to "${table}" failed: ${e.detail || e.message}`);
      err.status = e.status || 500;
      err.table = table;
      throw err;
    }
  }

  try {
    if (payload.practice_areas?.length) {
      const rows = payload.practice_areas.map((r: any) => ({
        name: r.name, description: r.description || null, slug: slugify(r.name),
        ...(r.sort_order != null ? { sort_order: r.sort_order } : {}),
      }));
      const result = await insertSection("practice_areas", rows);
      payload.practice_areas.forEach((r: any, i: number) => { if (r.temp_id) idMap.practice_areas[r.temp_id] = result[i].id; });
      inserted.practice_areas = result.length;
    }

    if (payload.statutes?.length) {
      const rows = payload.statutes.map((r: any) => ({
        name: r.name, short_name: r.short_name || r.name, jurisdiction: r.jurisdiction,
        year: r.year ?? null, source_url: r.source_url || null, verification_status: "not_yet_verified",
      }));
      const result = await insertSection("statutes", rows);
      payload.statutes.forEach((r: any, i: number) => { if (r.temp_id) idMap.statutes[r.temp_id] = result[i].id; });
      inserted.statutes = result.length;
    }

    if (payload.statute_sections?.length) {
      const rows = payload.statute_sections.map((r: any) => ({
        statute_id: r.statute_id || idMap.statutes[r.statute_ref],
        section_number: String(r.section_number), heading: r.heading,
        offence_description: r.offence_description || null, punishment: r.punishment || null,
        bailable: r.bailable ?? null, cognizable: r.cognizable ?? null, compoundable: r.compoundable ?? null,
        source_citation: r.source_citation || null, verification_status: "not_yet_verified",
      }));
      const result = await insertSection("statute_sections", rows);
      inserted.statute_sections = result.length;
    }

    if (payload.bail_categories?.length) {
      const rows = payload.bail_categories.map((r: any) => ({
        name: r.name, statutory_basis: r.statutory_basis, required_fields: r.required_fields || null,
        grounds_template: r.grounds_template || null, ...(r.sort_order != null ? { sort_order: r.sort_order } : {}),
        verification_status: "not_yet_verified",
      }));
      const result = await insertSection("bail_categories", rows);
      payload.bail_categories.forEach((r: any, i: number) => { if (r.temp_id) idMap.bail_categories[r.temp_id] = result[i].id; });
      inserted.bail_categories = result.length;
    }

    if (payload.grounds_library?.length) {
      const rows = payload.grounds_library.map((r: any) => ({
        bail_category_id: r.bail_category_id || idMap.bail_categories[r.bail_category_ref],
        ground_text: r.ground_text, source_citation: r.source_citation || null, source_url: r.source_url || null,
        ...(r.sort_order != null ? { sort_order: r.sort_order } : {}), verification_status: "not_yet_verified",
      }));
      const result = await insertSection("grounds_library", rows);
      inserted.grounds_library = result.length;
    }

    if (payload.case_law_references?.length) {
      const rows = payload.case_law_references.map((r: any) => ({
        bail_category_id: r.bail_category_id || (r.bail_category_ref ? idMap.bail_categories[r.bail_category_ref] : null),
        case_title: r.case_title || null, citation_text: r.citation_text || null, court: r.court || null,
        year: r.year ?? null, source_url: r.source_url || null, verification_status: "not_yet_verified",
      }));
      const result = await insertSection("case_law_references", rows);
      inserted.case_law_references = result.length;
    }

    if (payload.court_checklists?.length) {
      const rows = payload.court_checklists.map((r: any) => ({
        document_type_id: r.document_type_id, court_id: r.court_id, item_text: r.item_text,
        rule_reference: r.rule_reference || null, is_mandatory: r.is_mandatory ?? false,
        ...(r.sort_order != null ? { sort_order: r.sort_order } : {}), verification_status: "not_yet_verified",
      }));
      const result = await insertSection("court_checklists", rows);
      inserted.court_checklists = result.length;
    }
  } catch (e: any) {
    return jsonResponse({ error: e.message, failedAt: e.table || null, insertedSoFar: inserted }, e.status || 500);
  }

  if (auditRows.length) {
    try { await sbInsert("legal_content_audit", auditRows, userToken); } catch { /* non-fatal */ }
  }

  return jsonResponse({
    ok: true,
    inserted,
    note: "All imported rows are marked not_yet_verified. Go to Legal Content Management and verify each one before it is used in drafting.",
  });
}

// ================= compile-briefing (AI Briefing Compiler) =================
// Additive action for the JurisCraft AI Briefing Compiler (desk.html / Legal
// Tools Hub "AI Analyze" link). Accepts any mix of pasted/extracted document
// text, screenshot images (OCR'd here via transcribeImage), and short audio
// voice notes (transcribed here via transcribeAudio), then asks the model for
// a structured briefing. Anything that fails to OCR/transcribe is added to
// unreadable_items instead of failing the whole request — a bad screenshot or
// voice note must never take down an otherwise-usable briefing.
const BRIEFING_SCHEMA = {
  type: "object",
  properties: {
    matter_summary: { type: "string" },
    case_briefing: {
      type: "object",
      properties: {
        factual_background: { type: "string" },
        issues: { type: "array", items: { type: "string" } },
        procedural_posture: { type: "string" },
        evidence_notes: { type: "array", items: { type: "string" } },
      },
      required: ["factual_background", "issues", "procedural_posture", "evidence_notes"],
    },
    timeline: {
      type: "array",
      items: { type: "object", properties: { date: { type: "string" }, event: { type: "string" } }, required: ["event"] },
    },
    parties: {
      type: "array",
      items: { type: "object", properties: { name: { type: "string" }, role: { type: "string" }, relief: { type: "string" } }, required: ["name"] },
    },
    next_steps: { type: "array", items: { type: "string" } },
  },
  required: ["matter_summary", "case_briefing", "timeline", "parties", "next_steps"],
};

const MAX_BRIEFING_MEDIA_FILES = 6;
const MAX_BRIEFING_MEDIA_BASE64_CHARS = 16 * 1024 * 1024;
const MAX_BRIEFING_MEDIA_TOTAL_CHARS = 24 * 1024 * 1024;

function emptyCaseBriefing() {
  return { factual_background: "", issues: [], procedural_posture: "", evidence_notes: [] };
}

function safeBriefingString(value: any): string {
  return typeof value === "string" ? value : "";
}

function normalizeCaseBriefing(value: any) {
  if (typeof value === "string") return { ...emptyCaseBriefing(), factual_background: value };
  if (!value || typeof value !== "object" || Array.isArray(value)) return emptyCaseBriefing();
  const strings = (items: any) => Array.isArray(items) ? items.filter((item: any) => typeof item === "string" && item.trim()).map((item: string) => item.trim()) : [];
  return {
    factual_background: safeBriefingString(value.factual_background),
    issues: strings(value.issues),
    procedural_posture: safeBriefingString(value.procedural_posture),
    evidence_notes: strings(value.evidence_notes),
  };
}

function normalizeUnreadableItem(value: any, fallback = "item") {
  if (typeof value === "string") return { item: value || fallback, note: "" };
  if (!value || typeof value !== "object" || Array.isArray(value)) return { item: fallback, note: "Input metadata was invalid and could not be processed." };
  return {
    item: typeof value.item === "string" ? value.item : (typeof value.name === "string" ? value.name : fallback),
    note: typeof value.note === "string" ? value.note : (typeof value.reason === "string" ? value.reason : ""),
  };
}

function normalizeBriefingMedia(value: any, kind: "image" | "audio", unreadable: { item: string; note: string }[], budget: { remaining: number }) {
  const label = kind === "image" ? "screenshot" : "voice note";
  const allowed = kind === "image"
    ? new Set(["image/png", "image/jpeg", "image/webp", "image/jpg"])
    : new Set(["audio/ogg", "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/wav", "audio/wave", "audio/x-wav"]);
  if (value != null && !Array.isArray(value)) {
    unreadable.push({ item: `${label} inputs`, note: "The submitted input list was invalid." });
    return [];
  }
  const entries = Array.isArray(value) ? value : [];
  const usable: any[] = [];
  for (const entry of entries.slice(0, MAX_BRIEFING_MEDIA_FILES)) {
    const name = typeof entry?.name === "string" && entry.name ? entry.name.slice(0, 180) : label;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      unreadable.push({ item: name, note: "Media metadata was invalid; this item was skipped." });
      continue;
    }
    const base64 = typeof entry.base64 === "string" ? entry.base64 : "";
    let mimeType = typeof entry.mimeType === "string" ? entry.mimeType.toLowerCase() : (kind === "image" ? "image/jpeg" : "audio/ogg");
    if (mimeType === "image/jpg") mimeType = "image/jpeg";
    if (mimeType === "audio/mp3") mimeType = "audio/mpeg";
    if (mimeType === "audio/x-m4a") mimeType = "audio/mp4";
    if (mimeType === "audio/wave" || mimeType === "audio/x-wav") mimeType = "audio/wav";
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length > MAX_BRIEFING_MEDIA_BASE64_CHARS) {
      unreadable.push({ item: name, note: "The media data was empty, malformed, or larger than the processing limit." });
      continue;
    }
    if (!allowed.has(mimeType)) {
      unreadable.push({ item: name, note: `Unsupported ${kind} content type (${mimeType}).` });
      continue;
    }
    if (base64.length > budget.remaining) {
      unreadable.push({ item: name, note: "This item exceeded the remaining media-processing budget and was skipped." });
      continue;
    }
    budget.remaining -= base64.length;
    usable.push({ name, mimeType, base64 });
  }
  for (const entry of entries.slice(MAX_BRIEFING_MEDIA_FILES)) {
    unreadable.push(normalizeUnreadableItem(entry, label));
  }
  return usable;
}

async function handleCompileBriefing(body: any) {
  const payload = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const unreadable: { item: string; note: string }[] = [];
  if (Array.isArray(payload.clientUnreadable)) {
    for (const item of payload.clientUnreadable.slice(0, 30)) unreadable.push(normalizeUnreadableItem(item));
    if (payload.clientUnreadable.length > 30) unreadable.push({ item: "Additional input notes", note: "Some notes were omitted because the list exceeded the processing limit." });
  } else if (payload.clientUnreadable != null) {
    unreadable.push({ item: "Client input notes", note: "The submitted unreadable-items list was invalid." });
  }

  const rawText = payload.documentText;
  let documentText = typeof rawText === "string" ? rawText.slice(0, 20000) : "";
  if (rawText != null && typeof rawText !== "string") {
    unreadable.push({ item: "Document text", note: "The submitted text was not a string and could not be processed." });
  } else if (typeof rawText === "string" && rawText.length > 20000) {
    unreadable.push({ item: "Document text", note: "Text exceeded the 20,000-character limit; only the first 20,000 characters were included." });
  }
  const budget = { remaining: MAX_BRIEFING_MEDIA_TOTAL_CHARS };
  const images = normalizeBriefingMedia(payload.images, "image", unreadable, budget);
  const audioNotes = normalizeBriefingMedia(payload.audioNotes, "audio", unreadable, budget);

  if (!documentText.trim() && images.length === 0 && audioNotes.length === 0 && unreadable.length === 0) {
    return jsonResponse({ error: "Provide at least one input: document text, a screenshot, or a voice note." }, 400);
  }

  const extractedBlocks: string[] = [];
  if (documentText.trim()) extractedBlocks.push(`DOCUMENT TEXT:\n${documentText.trim()}`);

  for (const img of images) {
    try {
      const text = await transcribeImage(img.base64, img.mimeType);
      extractedBlocks.push(`SCREENSHOT (${img.name || "image"}):\n${text}`);
    } catch (e: any) {
      unreadable.push({ item: img.name || "screenshot", note: `Could not read this image (${String(e?.message || "OCR failed").slice(0, 240)}).` });
    }
  }

  for (const note of audioNotes) {
    try {
      const text = await transcribeAudio(note.base64, note.mimeType);
      extractedBlocks.push(`VOICE NOTE (${note.name || "audio"}):\n${text}`);
    } catch (e: any) {
      unreadable.push({ item: note.name || "voice note", note: `Could not transcribe this audio (${String(e?.message || "transcription failed").slice(0, 240)}).` });
    }
  }

  if (!extractedBlocks.length) {
    return jsonResponse({
      matter_summary: "",
      case_briefing: emptyCaseBriefing(),
      timeline: [],
      parties: [],
      next_steps: [],
      unreadable_items: unreadable,
      error: "None of the provided inputs could be read. See unreadable_items.",
    }, 200);
  }

  const prompt =
    "You are preparing a briefing for a Pakistani lawyer from raw case material (pasted/extracted legal " +
    "document text, OCR'd screenshots, and transcribed WhatsApp voice notes). Organise it into a clear, " +
    "professional briefing. Do not invent facts, dates, names, or relief that are not supported by the " +
    "material below — leave a field empty or omit an entry rather than guessing. Distinguish what a document " +
    "says from what is independently established; do not invent legal authorities or procedural events.\n\n" +
    "Return:\n" +
    "- case_briefing: factual_background (concise material facts only), issues (questions apparent from the " +
    "provided material, not assumed legal conclusions), procedural_posture (stated current stage/history), and " +
    "evidence_notes (identified documents, gaps, conflicts, or verification points). Use strings/arrays exactly " +
    "as shown in the schema; use empty values where unsupported.\n" +
    "- matter_summary: a concise paragraph describing the case/matter.\n" +
    "- timeline: key dates and events, in chronological order, each with a date (if stated) and event text.\n" +
    "- parties: the people/entities involved, each with a name and role, and relief/claims where stated.\n" +
    "- next_steps: concrete, actionable next steps a lawyer handling this matter should take.\n\n" +
    "MATERIAL:\n" + extractedBlocks.join("\n\n").slice(0, 20000);

  try {
    const { result } = await generateAIJSON(prompt, BRIEFING_SCHEMA, { temperature: 0.2, maxOutputTokens: 3072 });
    const generated = result && typeof result === "object" && !Array.isArray(result) ? result : {};
    return jsonResponse({
      matter_summary: safeBriefingString(generated.matter_summary),
      case_briefing: normalizeCaseBriefing(generated.case_briefing),
      timeline: Array.isArray(generated.timeline) ? generated.timeline.filter((item: any) => item && typeof item === "object" && !Array.isArray(item)).map((item: any) => ({ date: safeBriefingString(item.date), event: safeBriefingString(item.event) })).filter((item: any) => item.event) : [],
      parties: Array.isArray(generated.parties) ? generated.parties.filter((item: any) => item && typeof item === "object" && !Array.isArray(item)).map((item: any) => ({ name: safeBriefingString(item.name), role: safeBriefingString(item.role), relief: safeBriefingString(item.relief) })).filter((item: any) => item.name || item.role || item.relief) : [],
      next_steps: Array.isArray(generated.next_steps) ? generated.next_steps.filter((item: any) => typeof item === "string" && item.trim()).map((item: string) => item.trim()) : [],
      unreadable_items: unreadable,
    });
  } catch (e: any) {
    // The AI step itself failed (all providers down/unconfigured) — still return
    // whatever was readable plus the failure as an unreadable_items-style note,
    // rather than a bare 500 that discards the OCR/transcription work already done.
    return jsonResponse({
      matter_summary: "",
      case_briefing: emptyCaseBriefing(),
      timeline: [],
      parties: [],
      next_steps: [],
      unreadable_items: [...unreadable, { item: "AI compilation step", note: String(e?.message || "All configured AI providers failed.").slice(0, 300) }],
      error: "The briefing could not be compiled right now. Extracted text/OCR/transcription above was not lost — try again shortly.",
    }, 200);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "POST only" }, 405);

  const userToken = getBearerToken(req);
  if (!userToken) {
    return jsonResponse({ error: "Authorization: Bearer <session token> is required — sign in as a verified lawyer/admin." }, 401);
  }

  let body: any;
  try { body = await req.json(); } catch { return jsonResponse({ error: "Invalid JSON body" }, 400); }

  switch (body?.action) {
    case "extract-facts": return handleExtractFacts(body);
    case "research-citations": return handleResearchCitations(body, userToken);
    case "generate-draft": return handleGenerateDraft(body, userToken);
    case "verify-citation": return handleVerifyCitation(body);
    case "ingest-notes": return handleIngestNotes(body);
    case "import-legal-content": return handleImportLegalContent(body, userToken);
    case "compile-briefing": return handleCompileBriefing(body);
    default: return jsonResponse({ error: `Unknown or not-yet-implemented action: ${String(body?.action)}` }, 400);
  }
});
