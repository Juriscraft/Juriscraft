// scripts/features/ai-briefing-compiler.js
// Pure, deterministic helpers for the JurisCraft AI Briefing Compiler.
// No DOM access, Supabase calls, or AI calls: validation and output shaping
// stay unit-testable with `node --test`.

export const MAX_DOCUMENT_CHARS = 20000;
export const MAX_FILES_PER_KIND = 6;
export const MAX_MEDIA_FILE_BYTES = 12 * 1024 * 1024;

export const SUPPORTED_DOCUMENT_TYPES = ["pdf", "txt", "docx"];
export const SUPPORTED_IMAGE_TYPES = ["png", "jpg", "jpeg", "webp"];
export const SUPPORTED_AUDIO_TYPES = ["ogg", "mp3", "m4a", "wav"];

// PDF/DOCX are accepted but are not extracted client-side in this build.
export const CLIENT_READABLE_DOCUMENT_EXTENSIONS = ["txt", "md"];

function extOf(filename) {
  const m = /\.([a-z0-9]+)$/i.exec(String(filename || ""));
  return m ? m[1].toLowerCase() : "";
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeUnreadableItem(value) {
  if (typeof value === "string") return { item: value || "item", note: "" };
  if (!value || typeof value !== "object") return null;
  return {
    item: typeof value.item === "string" ? value.item : (typeof value.name === "string" ? value.name : "item"),
    note: typeof value.note === "string" ? value.note : (typeof value.reason === "string" ? value.reason : ""),
  };
}

/** Any supported input category may start a request; unusable files are later
 * retained as explicit unreadable_items rather than silently discarded. */
export function hasAnyInput({ pastedText, documentFiles, imageFiles, audioFiles } = {}) {
  if (typeof pastedText === "string" && pastedText.trim()) return true;
  return [documentFiles, imageFiles, audioFiles].some((files) => Array.isArray(files) && files.length > 0);
}

/** Validate before reading/uploading. Returns { ok: true } or { ok: false, error }. */
export function validateCompileRequest(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "The briefing request is invalid. Refresh the page and try again." };
  }
  if (!hasAnyInput(input)) {
    return { ok: false, error: "Add at least one input: pasted/legal document text, a screenshot, or a voice note." };
  }
  const documentFiles = asArray(input.documentFiles);
  const imageFiles = asArray(input.imageFiles);
  const audioFiles = asArray(input.audioFiles);
  for (const [files, label] of [[documentFiles, "documents"], [imageFiles, "screenshots/images"], [audioFiles, "voice notes"]]) {
    if (files.length > MAX_FILES_PER_KIND) return { ok: false, error: `Choose no more than ${MAX_FILES_PER_KIND} ${label}.` };
  }
  return { ok: true };
}

/** Classify one File-like object. Invalid/unreadable inputs return a reason, never throw. */
export function classifyUpload(file, kind) {
  const name = typeof file?.name === "string" && file.name ? file.name : "upload";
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
    if (Number.isFinite(file?.size) && file.size > MAX_MEDIA_FILE_BYTES) {
      return { ok: false, name, reason: `This image is larger than the ${Math.round(MAX_MEDIA_FILE_BYTES / 1024 / 1024)} MB per-file limit.` };
    }
    return { ok: true, name, ext };
  }
  if (kind === "audio") {
    if (!SUPPORTED_AUDIO_TYPES.includes(ext)) {
      return { ok: false, name, reason: `${ext || "this file"} is not a supported audio format (use OGG, MP3, M4A, or WAV).` };
    }
    if (Number.isFinite(file?.size) && file.size > MAX_MEDIA_FILE_BYTES) {
      return { ok: false, name, reason: `This audio file is larger than the ${Math.round(MAX_MEDIA_FILE_BYTES / 1024 / 1024)} MB per-file limit.` };
    }
    return { ok: true, name, ext };
  }
  return { ok: false, name, reason: "Unknown input kind." };
}

/** Merge pasted/extracted material, cap the prompt text, and retain failed inputs. */
export function buildCompileSources({ pastedText, readSources = [], preUnreadable = [] } = {}) {
  const sources = [];
  if (typeof pastedText === "string" && pastedText.trim()) {
    sources.push({ label: "Pasted text", text: pastedText.trim() });
  }
  for (const source of asArray(readSources)) {
    if (source && typeof source.text === "string" && source.text.trim()) {
      sources.push({ label: typeof source.label === "string" && source.label ? source.label : "Source", text: source.text.trim() });
    }
  }
  const unreadable = asArray(preUnreadable).map(normalizeUnreadableItem).filter(Boolean);
  const combined = sources.map((source, i) => `SOURCE ${i + 1} — ${source.label}\n${source.text}`).join("\n\n");
  const truncated = combined.length > MAX_DOCUMENT_CHARS;
  return {
    combinedText: truncated ? combined.slice(0, MAX_DOCUMENT_CHARS) : combined,
    sourceCount: sources.length,
    unreadable,
    truncated,
  };
}

function normalizeStringArray(value) {
  return asArray(value).filter((item) => typeof item === "string" && item.trim()).map((item) => item.trim());
}

function normalizeCaseBriefing(value) {
  if (typeof value === "string") {
    return { factual_background: value, issues: [], procedural_posture: "", evidence_notes: [] };
  }
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    factual_background: typeof source.factual_background === "string" ? source.factual_background : "",
    issues: normalizeStringArray(source.issues),
    procedural_posture: typeof source.procedural_posture === "string" ? source.procedural_posture : "",
    evidence_notes: normalizeStringArray(source.evidence_notes),
  };
}

/** Stable output shape for full, partial, malformed, or failed model responses. */
export function normalizeBriefing(aiResult = {}, clientUnreadable = []) {
  const result = aiResult && typeof aiResult === "object" && !Array.isArray(aiResult) ? aiResult : {};
  const clientItems = asArray(clientUnreadable).map(normalizeUnreadableItem).filter(Boolean);
  const serverItems = asArray(result.unreadable_items).map(normalizeUnreadableItem).filter(Boolean);
  const timeline = asArray(result.timeline).map((item) => {
    if (typeof item === "string") return { date: "", event: item };
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    return { date: typeof item.date === "string" ? item.date : "", event: typeof item.event === "string" ? item.event : "" };
  }).filter((item) => item && item.event);
  const parties = asArray(result.parties).map((item) => {
    if (typeof item === "string") return { name: item, role: "", relief: "" };
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    return {
      name: typeof item.name === "string" ? item.name : "",
      role: typeof item.role === "string" ? item.role : "",
      relief: typeof item.relief === "string" ? item.relief : "",
    };
  }).filter((item) => item && (item.name || item.role || item.relief));
  const unreadableItems = [];
  const seenUnreadable = new Set();
  for (const item of [...clientItems, ...serverItems]) {
    const key = `${item.item}\u0000${item.note}`;
    if (seenUnreadable.has(key)) continue;
    seenUnreadable.add(key);
    unreadableItems.push(item);
  }
  return {
    matter_summary: typeof result.matter_summary === "string" ? result.matter_summary : (typeof result.summary === "string" ? result.summary : ""),
    case_briefing: normalizeCaseBriefing(result.case_briefing),
    timeline,
    parties,
    next_steps: normalizeStringArray(result.next_steps),
    unreadable_items: unreadableItems,
  };
}

/** Shared plain-text representation for Copy, Download, and Save to Desk. */
export function briefingToText(briefing = {}, title = "Briefing") {
  const b = normalizeBriefing(briefing);
  const lines = [title, "", "CASE BRIEFING"];
  lines.push("Factual background", b.case_briefing.factual_background || "—", "");
  lines.push("Issues");
  if (b.case_briefing.issues.length) b.case_briefing.issues.forEach((item) => lines.push(`- ${item}`));
  else lines.push("—");
  lines.push("", "Procedural posture", b.case_briefing.procedural_posture || "—", "", "Evidence notes");
  if (b.case_briefing.evidence_notes.length) b.case_briefing.evidence_notes.forEach((item) => lines.push(`- ${item}`));
  else lines.push("—");
  lines.push("", "CASE / MATTER SUMMARY", b.matter_summary || "—", "", "KEY DATES & TIMELINE");
  if (b.timeline.length) for (const item of b.timeline) lines.push(`- ${item.date ? item.date + ": " : ""}${item.event}`);
  else lines.push("—");
  lines.push("", "PARTIES & RELIEF / CLAIMS");
  if (b.parties.length) for (const item of b.parties) lines.push(`- ${item.name}${item.role ? " — " + item.role : ""}${item.relief ? " · " + item.relief : ""}`);
  else lines.push("—");
  lines.push("", "ACTIONABLE NEXT STEPS");
  if (b.next_steps.length) b.next_steps.forEach((item, i) => lines.push(`${i + 1}. ${item}`));
  else lines.push("—");
  lines.push("", "UNREADABLE OR UNPROCESSED ITEMS");
  if (b.unreadable_items.length) for (const item of b.unreadable_items) lines.push(`- ${item.item}${item.note ? ": " + item.note : ""}`);
  else lines.push("None — every input was read successfully.");
  return lines.join("\n");
}

/** True once a signed-in gate should unlock Compile/Save-to-Desk actions. */
export function isAuthGated(currentUser) {
  return !currentUser;
}
