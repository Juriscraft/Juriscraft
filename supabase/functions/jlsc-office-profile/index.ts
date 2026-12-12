import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const OFFICE_CODES = new Set(Array.from({ length: 10 }, (_, index) => `JLSC-${String(index + 1).padStart(2, "0")}`));
const PUBLIC_FIELDS = new Set(["display_name", "institution", "biography", "public_commitments", "photo"]);
type RoleAssignment = {
  id: string;
  designation_code: string;
  starts_at: string | null;
  ends_at: string | null;
};
type PublishedField = { field_key: string; field_value: string | null; published_at: string | null };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS_HEADERS },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);

  const code = new URL(request.url).searchParams.get("designation_code") || "";
  if (!OFFICE_CODES.has(code)) return jsonResponse({ error: "A valid Central Cabinet designation is required" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return jsonResponse({ error: "Profile service is unavailable" }, 503);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const { data: unit, error: unitError } = await admin
      .from("jlsc_directory_units")
      .select("id")
      .eq("slug", "pakistan")
      .eq("unit_level", "national")
      .eq("status", "approved")
      .limit(1)
      .maybeSingle();
    if (unitError) throw unitError;
    if (!unit) return jsonResponse({ profile: null });

    const { data: assignments, error: assignmentError } = await admin
      .from("jlsc_role_assignments")
      .select("id,designation_code,starts_at,ends_at")
      .eq("unit_id", unit.id)
      .eq("designation_code", code)
      .eq("status", "active")
      .limit(3);
    if (assignmentError) throw assignmentError;
    const today = new Date().toISOString().slice(0, 10);
    const current = ((assignments || []) as RoleAssignment[]).filter((row) =>
      (!row.starts_at || row.starts_at <= today) && (!row.ends_at || row.ends_at >= today)
    );
    // Never select an arbitrary person if the governance data has duplicate active office assignments.
    if (current.length !== 1) return jsonResponse({ profile: null });
    const assignment = current[0];

    const { data: rows, error: fieldsError } = await admin
      .from("jlsc_office_profile_field_versions")
      .select("field_key,field_value,published_at")
      .eq("role_assignment_id", assignment.id)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(10);
    if (fieldsError) throw fieldsError;

    const fields: Record<string, string> = {};
    const seen = new Set<string>();
    for (const row of (rows || []) as PublishedField[]) {
      if (!PUBLIC_FIELDS.has(row.field_key) || seen.has(row.field_key) || typeof row.field_value !== "string") continue;
      seen.add(row.field_key);
      if (row.field_key === "photo") {
        const { data: signed, error: signError } = await admin.storage
          .from("jlsc-office-profile-private")
          .createSignedUrl(row.field_value, 300);
        if (!signError && signed?.signedUrl) fields.photoUrl = signed.signedUrl;
      } else {
        const fieldName: Record<string, string> = {
          display_name: "displayName",
          institution: "institution",
          biography: "biography",
          public_commitments: "publicCommitments",
        };
        fields[fieldName[row.field_key]] = row.field_value;
      }
    }

    if (!Object.keys(fields).length) return jsonResponse({ profile: null });
    // Deliberately omit account IDs, assignment IDs, internal field IDs, consent, and review metadata.
    return jsonResponse({
      profile: {
        designationCode: assignment.designation_code,
        fields,
      },
    });
  } catch (error) {
    console.error("JLSC office profile lookup failed", error);
    return jsonResponse({ error: "Published profile could not be loaded" }, 500);
  }
});
