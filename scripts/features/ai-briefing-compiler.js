// scripts/features/ai-briefing-compiler.js
// Pure, deterministic helpers for the JurisCraft AI Briefing Compiler.
// No DOM access, no Supabase calls, no AI calls — those live in
// ai-briefing-compiler.html. Kept here (same pattern as legal-calculators.js)
// so validation/formatting logic is directly unit-testable with `node --test`.

export const MAX_DOCUMENT_CHARS = 20000;
export const MAX_FILES_PER_KIND = 6;

export const SUPPORTED_DOCUMENT_TYPES = ["pdf", "txt", "docx"];
export const SUPPORTED_IMAGE_TYPES = ["png", "jpg", "jpeg", "webp"];
export const SUPPORTED_AUDIO_TYPES = ["ogg", "mp3", "m4a", "wav"];

// A format JurisCraft can read client-side today without a binary parser.
// PDF/DOCX are accepted as uploads (per the brief) but their bytes cannot be
// turned into text in this build, so they are routed to unreadable_items
// with an honest reason instead of silently dropped or faked.
export const CLIENT_READABLE_DOCUMENT_EXTENSIONS = ["txt", "md"];

function extOf(filename) {
  const m = /\.([a-z0-9]+)$/i.exec(String(filename || ""));
  return m ? m[1].toLowerCase() : "";
}

/**
 * Any one input is enough; the rest are optional. Returns true if the
 * compiler has at least one usable source: pasted text, a document file,
 * an image file, or an audio file.
 */
export function hasAnyInput({ pastedText, documentFiles, imageFiles, audioFiles } = {}) {
  if (typeof pastedText === "string" && pastedText.trim()) return true;
  if (Array.isArray(documentFiles) && documentFiles.length) return true;
  if (Array.isArray(imageFiles) && imageFiles.length) return true;
  if (Array.isArray(audioFiles) && audioFiles.length) return true;
  return false;
}

/**
 * Validates a proposed compile request before it is sent anywhere.
 * Returns { ok: true } or { ok: false, error: string }.
 */
export function validateCompileRequest(input = {}) {
  if (!hasAnyInput(input)) {
    return { ok: false, error: "Add at least one input: pasted/legal document text, a screenshot, or a voice note." };
  }
  const { documentFiles = [], imageFiles = [], audioFiles = [] } = input;
  if (documentFiles.length > MAX_FILES_PER_KIND) {
    return { ok: false, error: `Choose no more than ${MAX_FILES_PER_KIND} documents.` };
  }
  if (imageFiles.length > MAX_FILES_PER_KIND) {
    return { ok: false, error: `Choose no more than ${MAX_FILES_PER_KIND} screenshots/images.` };
  }
  if (audioFiles.length > MAX_FILES_PER_KIND) {
    return { ok: false, error: `Choose no more than ${MAX_FILES_PER_KIND} voice notes.` };
  }
  return { ok: true };
}

/**
 * Classifies one uploaded File-like object ({ name, size }) into a supported
 * kind, or marks it unreadable with a plain-language reason. Never throws.
 */
export function classifyUpload(file, kind) {
  const name = file?.name || "upload";
  const ext = extOf(name);
  if (kind === "document") {
    if (!SUPPORTED_DOCUMENT_TYPES.includes(ext)) {
      return { ok: false, name, reason: `${ext || "this file"} is not a supported document format (use PDF, TXT, or DOCX).` };
    }
    if (!CLIENT_READABLE_DOCUMENT_EXTENSIONS.includes(ext)) {
      return { ok: false, name, reason: `${ext.toUpperCase()} text could not be extracted in this build — paste the relevant text instead for a complete briefing.` };
    }
    return { ok: true, name, ext };
  }
  if (kind === "image") {
    if (!SUPPORTED_IMAGE_TYPES.includes(ext)) {
      return { ok: false, name, reason: `${ext || "this file"} is not a supported image format (use PNG, JPG, or WebP).` };
    }
    return { ok: true, name, ext };
  }
  if (kind === "audio") {
    if (!SUPPORTED_AUDIO_TYPES.includes(ext)) {
      return { ok: false, name, reason: `${ext || "this file"} is not a supported audio format (use OGG, MP3, M4A, or WAV).` };
    }
    return { ok: true, name, ext };
  }
  return { ok: false, name, reason: "Unknown input kind." };
}

/**
 * Merges the briefing sources (pasted text + successfully-read files) into
 * one prompt-ready block, trimmed to MAX_DOCUMENT_CHARS, alongside an
 * unreadable_items list for anything that could not be used.
 */
export function buildCompileSources({ pastedText, readSources = [], preUnreadable = [] } = {}) {
  const sources = [];
  if (typeof pastedText === "string" && pastedText.trim()) {
    sources.push({ label: "Pasted text", text: pastedText.trim() });
  }
  for (const s of readSources) {
    if (s && typeof s.text === "string" && s.text.trim()) {
      sources.push({ label: s.label || "Source", text: s.text.trim() });
    }
  }
  const unreadable = [...preUnreadable];
  let combined = sources.map((s, i) => `SOURCE ${i + 1} — ${s.label}\n${s.text}`).join("\n\n");
  let truncated = false;
  if (combined.length > MAX_DOCUMENT_CHARS) {
    combined = combined.slice(0, MAX_DOCUMENT_CHARS);
    truncated = true;
  }
  return { combinedText: combined, sourceCount: sources.length, unreadable, truncated };
}

/**
 * Normalises whatever the AI returns (plus any client-side unreadable items
 * gathered before the call) into the briefing shape the UI renders. Never
 * drops the unreadable_items list — that is the "do not crash, report it"
 * requirement made concrete.
 */
export function normalizeBriefing(aiResult = {}, clientUnreadable = []) {
  const unreadable = [
    ...clientUnreadable.map((u) => (typeof u === "string" ? { item: u, note: "" } : { item: u.name || "item", note: u.reason || "" })),
    ...(Array.isArray(aiResult.unreadable_items) ? aiResult.unreadable_items.map((u) =>
      typeof u === "string" ? { item: u, note: "" } : { item: u.item || u.name || "item", note: u.note || u.reason || "" }
    ) : []),
  ];
  return {
    matter_summary: aiResult.matter_summary || aiResult.summary || "",
    timeline: Array.isArray(aiResult.timeline) ? aiResult.timeline : [],
    parties: Array.isArray(aiResult.parties) ? aiResult.parties : [],
    next_steps: Array.isArray(aiResult.next_steps) ? aiResult.next_steps : [],
    unreadable_items: unreadable,
  };
}

/** Plain-text rendering used by both "Copy Briefing" and "Download Briefing". */
export function briefingToText(briefing = {}, title = "Briefing") {
  const lines = [];
  lines.push(title, "");
  lines.push("CASE / MATTER SUMMARY", briefing.matter_summary || "—", "");
  lines.push("KEY DATES & TIMELINE");
  if (briefing.timeline?.length) {
    for (const t of briefing.timeline) lines.push(`- ${t.date ? t.date + ": " : ""}${t.event || t}`);
  } else lines.push("—");
  lines.push("");
  lines.push("PARTIES & RELIEF / CLAIMS");
  if (briefing.parties?.length) {
    for (const p of briefing.parties) lines.push(`- ${p.name ? p.name + " — " : ""}${p.role || p.relief || p}`);
  } else lines.push("—");
  lines.push("");
  lines.push("ACTIONABLE NEXT STEPS");
  if (briefing.next_steps?.length) {
    briefing.next_steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  } else lines.push("—");
  lines.push("");
  lines.push("UNREADABLE OR UNPROCESSED ITEMS");
  if (briefing.unreadable_items?.length) {
    for (const u of briefing.unreadable_items) lines.push(`- ${u.item}${u.note ? ": " + u.note : ""}`);
  } else lines.push("None — every input was read successfully.");
  return lines.join("\n");
}

/** True once a signed-in gate should unlock Compile/Save-to-Desk actions. */
export function isAuthGated(currentUser) {
  return !currentUser;
}
