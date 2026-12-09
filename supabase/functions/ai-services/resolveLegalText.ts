// resolveLegalText.ts
// Ported 1:1 from the old Vercel api/_lib/resolveLegalText.js — logic is unchanged,
// only process.env -> Deno.env.get and added TS types for the edge runtime.
//
// Shared helper implementing design doc section 4.3 ("Hard constraint at the
// application layer"). This is the ONE place that decides whether a piece of
// multilingual legal text is safe to show as filing-grade — nothing else in
// the codebase should re-implement this logic.
//
// Rules enforced here, taken directly from the design doc:
//   - forFiling:true NEVER returns 'ur-rm' (Roman Urdu) or 'hi' (Hindi) text.
//     It falls back to 'en' (or 'ur' if that's the requested language and
//     'ur' itself is fine) and the fallback is visibly flagged, never silent.
//   - forFiling:true NEVER returns text whose legal_validity_status is
//     'machine_draft' or 'needs_review' unless the caller explicitly passes
//     override:true — and even then the result is stamped `unverified: true`
//     so the caller can render the same "unverified translation" watermark
//     already used for citations ([NEEDS RESEARCH]-style).
//   - Never invents text. If nothing has been backfilled for a node yet,
//     this returns null so the caller can fall back to whatever old
//     name/name_urdu-style column it already had.
//
// This module does not fetch node_ids on its own — call fetchVariantsForNodes
// once with every node_id you'll need (batched), then call resolveLegalText
// per field against that result.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "https://uvldpkeomlzzhivfvkef.supabase.co";
const SUPABASE_ANON_KEY =
  Deno.env.get("SUPABASE_ANON_KEY") ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV2bGRwa2VvbWx6emhpdmZ2a2VmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NTc2MDEsImV4cCI6MjExMDMzMzYwMX0.917JdhC6TDdYaHcKH5GBSkPhDu7Txe6F3sfiV233Qno";

const CITABLE_LANGUAGES = new Set(["en", "ur"]);
const FILING_SAFE_STATUSES = new Set(["source", "verified_legal_grade"]);

async function restFetch(path: string, token?: string | null) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
    },
  });
  if (!r.ok) throw new Error(`supabase ${path.split("?")[0]} -> HTTP ${r.status}`);
  return r.json();
}

export type VariantRow = {
  node_id: string;
  language_code: string;
  text: string;
  legal_validity_status: string;
  sync_status: string;
};

export type VariantsByNode = Record<string, Record<string, VariantRow>>;

/**
 * Batch-fetch every legal_content_variant row for a set of content_node_ids.
 * Call this ONCE per request with every node_id you'll need, then pass the
 * result into resolveLegalText() per field — do not call this in a loop per row.
 */
export async function fetchVariantsForNodes(nodeIds: (string | null | undefined)[], token?: string | null): Promise<VariantsByNode> {
  const ids = [...new Set((nodeIds || []).filter(Boolean))] as string[];
  if (!ids.length) return {};
  const rows: VariantRow[] = await restFetch(
    `legal_content_variant?select=node_id,language_code,text,legal_validity_status,sync_status&node_id=in.(${ids.join(",")})`,
    token
  );
  const byNode: VariantsByNode = {};
  for (const row of rows) {
    byNode[row.node_id] = byNode[row.node_id] || {};
    byNode[row.node_id][row.language_code] = row;
  }
  return byNode;
}

export type ResolvedText = {
  text: string;
  language: string;
  fallback: boolean;
  unverified: boolean;
  status: string;
  syncStatus: string;
} | null;

/**
 * Resolve one node's text in one language, under filing-grade rules.
 *
 * forFiling: true for anything headed into a filed document (Drafting Studio
 * preview, Moot Court doc, Applications draft, docx export). false for
 * comprehension-only display.
 * override: lawyer has explicitly chosen to use unverified text anyway. Only
 * ever set this from an explicit UI action, never as a default.
 *
 * Returns null when nothing has been backfilled for this node/language yet,
 * or when forFiling text was requested, is unverified, and override wasn't
 * set — in both cases the caller should fall back to its own old column
 * rather than treat this as "no translation exists".
 */
export function resolveLegalText(
  variantsByNode: VariantsByNode,
  nodeId: string,
  language: string,
  opts: { forFiling?: boolean; override?: boolean } = {}
): ResolvedText {
  const { forFiling = false, override = false } = opts;
  const variants = variantsByNode[nodeId];
  if (!variants) return null;

  let lang = language;
  let fallback = false;

  if (forFiling && !CITABLE_LANGUAGES.has(lang)) {
    lang = "en";
    fallback = true;
  }

  let variant = variants[lang];
  if (!variant && lang !== "en") {
    variant = variants["en"];
    lang = "en";
    fallback = true;
  }
  if (!variant) return null;

  const isUnsafeStatus = forFiling && !FILING_SAFE_STATUSES.has(variant.legal_validity_status);
  if (isUnsafeStatus && !override) {
    return null;
  }

  return {
    text: variant.text,
    language: lang,
    fallback,
    unverified: isUnsafeStatus && override,
    status: variant.legal_validity_status,
    syncStatus: variant.sync_status,
  };
}
