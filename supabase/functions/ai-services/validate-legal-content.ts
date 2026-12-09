// validate-legal-content.ts
// Ported 1:1 from the old Vercel api/_lib/validate-legal-content.js — pure
// validation, no DB calls, no process.env usage, so the port is purely
// mechanical (ES module -> export function, same as before, plus TS types).
//
// Pure validation for the Legal Content Management Bulk Import JSON. No DB calls —
// *_ref fields are checked against temp_id's declared earlier in the SAME payload.
//
// NOTE (audit finding): the old codebase had a second, standalone
// api/validate-legal-content.js file duplicating a route for this. That duplicate
// route is NOT ported — this file is only ever imported by index.ts's
// "import-legal-content" action (with validateOnly:true), never exposed as its
// own separate action, which is the single source of truth going forward.

const SECTIONS = [
  "practice_areas", "statutes", "statute_sections", "bail_categories",
  "grounds_library", "case_law_references", "court_checklists",
] as const;

export type ValidationError = { section: string; index: number; field: string | null; problem: string };

function isStr(v: unknown): v is string { return typeof v === "string" && v.trim().length > 0; }
function isYear(v: unknown): boolean { return v == null || (Number.isInteger(v) && (v as number) > 1800 && (v as number) < 2100); }

export function validateLegalContent(payload: any): { valid: boolean; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const push = (section: string, index: number, field: string | null, problem: string) =>
    errors.push({ section, index, field, problem });

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, errors: [{ section: "payload", index: -1, field: null, problem: "Body must be a JSON object, e.g. { \"practice_areas\": [...] }." }] };
  }

  const unknown = Object.keys(payload).filter((k) => !(SECTIONS as readonly string[]).includes(k));
  if (unknown.length) push("payload", -1, null, `Unknown section(s): ${unknown.join(", ")}. Allowed: ${SECTIONS.join(", ")}.`);

  for (const s of SECTIONS) {
    if (payload[s] !== undefined && !Array.isArray(payload[s])) push(s, -1, null, `"${s}" must be an array.`);
  }
  if (errors.length) return { valid: false, errors };

  const declaredStatuteTempIds = new Set((payload.statutes || []).map((r: any) => r.temp_id).filter(Boolean));
  const declaredBailCategoryTempIds = new Set((payload.bail_categories || []).map((r: any) => r.temp_id).filter(Boolean));

  (payload.practice_areas || []).forEach((r: any, i: number) => {
    if (!isStr(r.name)) push("practice_areas", i, "name", "required");
  });

  (payload.statutes || []).forEach((r: any, i: number) => {
    if (!isStr(r.name)) push("statutes", i, "name", "required");
    if (!isStr(r.jurisdiction)) push("statutes", i, "jurisdiction", "required (e.g. \"Federal\", \"Punjab\")");
    if (!isYear(r.year)) push("statutes", i, "year", "must be a 4-digit year if given");
  });

  (payload.statute_sections || []).forEach((r: any, i: number) => {
    if (!r.statute_id && !isStr(r.statute_ref)) push("statute_sections", i, "statute_ref", "required if statute_id is not given — must match a temp_id declared under statutes[]");
    if (r.statute_ref && !declaredStatuteTempIds.has(r.statute_ref) && !r.statute_id) push("statute_sections", i, "statute_ref", `no statutes[] row declares temp_id "${r.statute_ref}"`);
    if (r.section_number == null || String(r.section_number).trim() === "") push("statute_sections", i, "section_number", "required");
    if (!isStr(r.heading)) push("statute_sections", i, "heading", "required");
  });

  (payload.bail_categories || []).forEach((r: any, i: number) => {
    if (!isStr(r.name)) push("bail_categories", i, "name", "required");
    if (!isStr(r.statutory_basis)) push("bail_categories", i, "statutory_basis", "required");
  });

  (payload.grounds_library || []).forEach((r: any, i: number) => {
    if (!isStr(r.ground_text)) push("grounds_library", i, "ground_text", "required");
    if (!r.bail_category_id && !isStr(r.bail_category_ref)) push("grounds_library", i, "bail_category_ref", "required if bail_category_id is not given — must match a temp_id declared under bail_categories[]");
    if (r.bail_category_ref && !declaredBailCategoryTempIds.has(r.bail_category_ref) && !r.bail_category_id) push("grounds_library", i, "bail_category_ref", `no bail_categories[] row declares temp_id "${r.bail_category_ref}"`);
  });

  (payload.case_law_references || []).forEach((r: any, i: number) => {
    if (!isStr(r.citation_text) && !isStr(r.case_title)) push("case_law_references", i, "citation_text", "need at least one of citation_text or case_title");
    if (!isYear(r.year)) push("case_law_references", i, "year", "must be a 4-digit year if given");
    if (r.bail_category_ref && !declaredBailCategoryTempIds.has(r.bail_category_ref) && !r.bail_category_id) push("case_law_references", i, "bail_category_ref", `no bail_categories[] row declares temp_id "${r.bail_category_ref}"`);
  });

  (payload.court_checklists || []).forEach((r: any, i: number) => {
    if (!isStr(r.item_text)) push("court_checklists", i, "item_text", "required");
    if (!isStr(r.document_type_id)) push("court_checklists", i, "document_type_id", "required — must be an existing document type's UUID");
    if (!isStr(r.court_id)) push("court_checklists", i, "court_id", "required — must be an existing court's UUID");
  });

  return { valid: errors.length === 0, errors };
}
