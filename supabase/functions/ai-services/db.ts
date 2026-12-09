// db.ts
// Ported 1:1 from the old Vercel api/_lib/db.js — logic unchanged, process.env ->
// Deno.env.get. Fetches ONLY verified legal reference rows from Supabase. All six
// tables have public SELECT policies, so the anon key is enough; if the user's
// access token is supplied it is used instead (so RLS sees the logged-in user).

import { fetchVariantsForNodes, resolveLegalText, type VariantsByNode } from "./resolveLegalText.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "https://uvldpkeomlzzhivfvkef.supabase.co";
const SUPABASE_ANON_KEY =
  Deno.env.get("SUPABASE_ANON_KEY") ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV2bGRwa2VvbWx6emhpdmZ2a2VmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NTc2MDEsImV4cCI6MjExMDMzMzYwMX0.917JdhC6TDdYaHcKH5GBSkPhDu7Txe6F3sfiV233Qno";

// Which old text column, per table, carries the row's primary display name —
// used only to decide which new field name to attach the resolved Urdu text
// to below. Purely additive: the old column itself is never touched.
const PRIMARY_TEXT_FIELD: Record<string, string> = {
  statutes: "name",
  sections: "heading",
  bailCategories: "name",
  grounds: "ground_text",
  caseLaw: "case_title",
};

async function rest(path: string, token?: string | null) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
    },
  });
  if (!r.ok) throw new Error(`supabase ${path.split("?")[0]} -> HTTP ${r.status}`);
  return r.json();
}

// sbInsert — used by the import-legal-content action (admin Bulk Import). Inserts
// rows as the signed-in user (their access token, not the anon key alone), so
// RLS's private.is_admin() check runs against the real caller — there is no
// service-role bypass here, by design.
export async function sbInsert(table: string, rows: any[], userToken?: string | null) {
  if (!rows || !rows.length) return [];
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${userToken || SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(rows),
  });
  const text = await r.text();
  let data: any;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const err: any = new Error((data && (data.message || data.error || data.hint)) || `HTTP ${r.status}`);
    err.status = r.status === 401 || r.status === 403 ? r.status : 400;
    err.detail = data && (data.message || data.hint || JSON.stringify(data));
    throw err;
  }
  return data;
}

export async function fetchVerifiedLibrary(userToken?: string | null) {
  const v = "verification_status=eq.verified";
  const jobs: Record<string, string> = {
    // practice_areas has no content_node_id (design doc phase 2 deliberately
    // excluded it), so nothing to resolve there — left exactly as before.
    practiceAreas: "practice_areas?select=id,name,description&order=sort_order",
    statutes: `statutes?select=id,name,short_name,year,content_node_id&${v}&order=short_name`,
    sections: `statute_sections?select=id,statute_id,section_number,heading,bailable,source_citation,content_node_id&${v}&limit=400`,
    bailCategories: `bail_categories?select=id,name,statutory_basis,content_node_id&${v}&order=sort_order`,
    grounds: `grounds_library?select=id,bail_category_id,ground_text,source_citation,content_node_id&${v}&limit=300`,
    caseLaw: `case_law_references?select=id,citation_text,case_title,court,year,content_node_id&${v}&limit=200`,
  };
  const keys = Object.keys(jobs);
  const settled = await Promise.allSettled(keys.map((k) => rest(jobs[k], userToken)));
  const lib: Record<string, any[]> = {};
  keys.forEach((k, i) => {
    const s = settled[i];
    lib[k] = s.status === "fulfilled" && Array.isArray(s.value) ? s.value : [];
  });

  // -----------------------------------------------------------------------
  // Attach the filing-grade Urdu variant (design doc section 4.3), additive
  // only: every row keeps its original English columns untouched, and gets
  // one new field — `<primaryField>_ur_resolved` — containing the resolved
  // result object ({text, language, fallback, unverified, status,
  // syncStatus}), or null if nothing is backfilled/verified for it yet.
  // Nothing currently reads these new fields (the drafting prompt stays
  // English-only, by design — English is the source of legal truth), but
  // this is the plumbing a future bilingual drafting view will consume.
  // -----------------------------------------------------------------------
  const allNodeIds: string[] = [];
  for (const k of Object.keys(PRIMARY_TEXT_FIELD)) {
    for (const row of lib[k] || []) if (row.content_node_id) allNodeIds.push(row.content_node_id);
  }
  if (allNodeIds.length) {
    let variantsByNode: VariantsByNode = {};
    try {
      variantsByNode = await fetchVariantsForNodes(allNodeIds, userToken);
    } catch {
      variantsByNode = {}; // resolution is best-effort — never block the English library on this
    }
    for (const [k, field] of Object.entries(PRIMARY_TEXT_FIELD)) {
      for (const row of lib[k] || []) {
        const resolvedField = `${field}_ur_resolved`;
        row[resolvedField] = row.content_node_id
          ? resolveLegalText(variantsByNode, row.content_node_id, "ur", { forFiling: true })
          : null;
      }
    }
  }

  return lib;
}
