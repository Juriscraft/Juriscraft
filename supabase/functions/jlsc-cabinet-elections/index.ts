import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const TURNSTILE_SITE_KEY = Deno.env.get("TURNSTILE_SITE_KEY") || "";
const TURNSTILE_SECRET_KEY = Deno.env.get("TURNSTILE_SECRET_KEY") || "";
const DEFAULT_ORIGINS = ["https://juriscraftpakistan.com", "http://localhost:3000", "http://localhost:4173"];
const ALLOWED_ORIGINS = new Set([
  ...DEFAULT_ORIGINS,
  ...(Deno.env.get("JLSC_ALLOWED_ORIGINS") || "").split(",").map((item) => item.trim()).filter(Boolean),
]);
const ALLOWED_HOSTS = new Set([...ALLOWED_ORIGINS].flatMap((item) => {
  try { return [new URL(item).hostname]; } catch { return []; }
}));
const ADMIN = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const OFFICES = new Set([
  "National President",
  "Senior National Vice President",
  "National General Secretary",
  "National Joint Secretary",
  "National Finance Secretary / Treasurer",
  "National Membership & Registration Secretary",
  "National Societies & Training Secretary",
  "National Student Support & Rights Secretary",
  "National Media & Communications Secretary",
  "National IT, Audit & Compliance Secretary",
]);
const TERMS_VERSION = "jlsc-central-cabinet-interim-2026-12-12";
type Json = Record<string, unknown>;

function response(body: Json, status: number, origin: string | null): Response {
  const safeOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://juriscraftpakistan.com";
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Access-Control-Allow-Origin": safeOrigin,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      Vary: "Origin",
    },
  });
}
function corsHeaders(origin: string | null): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://juriscraftpakistan.com",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

function text(body: Json, key: string, max = 1000): string {
  const value = body[key];
  return (typeof value === "string" ? value : "").trim().slice(0, max);
}
function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

async function requireAdmin(req: Request): Promise<string> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) fail("Sign in with an active JurisCraft Admin account.", 401);
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await client.auth.getUser(token);
  if (authError || !authData.user) fail("Your Admin session could not be verified.", 401);
  const { data: profile, error } = await ADMIN.from("profiles").select("role,is_blocked").eq("id", authData.user.id).maybeSingle();
  if (error || profile?.role !== "admin" || profile?.is_blocked) fail("Only an active JurisCraft Admin can manage Cabinet elections.", 403);
  return authData.user.id;
}

async function getPublicStages() {
  const { data, error } = await ADMIN.from("jlsc_cabinet_election_stages")
    .select("id,slug,phase_order,title,positions,announcement,status,opens_at,closes_at")
    .neq("status", "draft").order("phase_order").limit(20);
  if (error) throw error;
  const now = Date.now();
  return (data || []).map((stage) => ({
    ...stage,
    can_apply: stage.status === "open"
      && (!stage.opens_at || new Date(stage.opens_at).getTime() <= now)
      && (!stage.closes_at || new Date(stage.closes_at).getTime() > now)
      && Boolean(TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY),
  }));
}

async function publicOptions(body: Json) {
  const provinceId = text(body, "province_id", 80);
  const { data: provinces, error: provinceError } = await ADMIN.from("jlsc_directory_units")
    .select("id,name,slug").eq("unit_level", "province").eq("status", "approved").eq("is_public", true).order("name").limit(30);
  if (provinceError) throw provinceError;
  if (!provinceId) return { provinces: provinces || [], districts: [] };
  const province = (provinces || []).find((item) => item.id === provinceId);
  if (!province) fail("Select an approved province or territory.");
  const { data: units, error: unitError } = await ADMIN.from("jlsc_directory_units")
    .select("id,parent_id,name,unit_level,status,is_public").eq("status", "approved").eq("is_public", true).limit(5000);
  if (unitError) throw unitError;
  const byId = new Map((units || []).map((unit) => [unit.id, unit]));
  const districts = (units || []).filter((unit) => {
    if (unit.unit_level !== "district") return false;
    let parentId = unit.parent_id;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      if (parentId === provinceId) return true;
      seen.add(parentId);
      parentId = byId.get(parentId)?.parent_id || null;
    }
    return false;
  }).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  return { provinces: provinces || [], districts };
}

async function hasSelectableDistrict(): Promise<boolean> {
  const { data: units, error } = await ADMIN.from("jlsc_directory_units")
    .select("id,parent_id,unit_level").eq("status", "approved").eq("is_public", true).limit(5000);
  if (error) throw error;
  const byId = new Map((units || []).map((unit) => [unit.id, unit]));
  return (units || []).some((unit) => {
    if (unit.unit_level !== "district") return false;
    let parentId = unit.parent_id;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      const parent = byId.get(parentId);
      if (!parent) return false;
      if (parent.unit_level === "province") return true;
      seen.add(parentId);
      parentId = parent.parent_id;
    }
    return false;
  });
}

async function verifyCaptcha(token: string, remoteIp: string | null, origin: string | null) {
  if (!TURNSTILE_SITE_KEY || !TURNSTILE_SECRET_KEY) fail("Applications are temporarily unavailable while CAPTCHA protection is being configured.", 503);
  if (token.length < 10 || token.length > 2048) fail("Complete the CAPTCHA check before submitting.");
  const payload = new URLSearchParams({ secret: TURNSTILE_SECRET_KEY, response: token });
  if (remoteIp) payload.set("remoteip", remoteIp);
  let result: { success?: boolean; hostname?: string; action?: string };
  try {
    const captchaResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: payload,
    });
    if (!captchaResponse.ok) fail("CAPTCHA verification service is unavailable. Please try again.", 503);
    result = await captchaResponse.json();
  } catch (error) {
    if (error instanceof Error && "status" in error) throw error;
    fail("CAPTCHA verification failed. Please try again.", 503);
  }
  if (!result.success) fail("CAPTCHA verification failed. Please try again.");
  if (!result.hostname || !ALLOWED_HOSTS.has(result.hostname)) fail("CAPTCHA verification was issued for a different website.");
  if (origin && result.hostname !== new URL(origin).hostname) fail("CAPTCHA verification was issued for a different website.");
}

async function submitApplication(body: Json, req: Request) {
  const stageId = text(body, "stage_id", 80);
  const office = text(body, "office_designation", 180);
  const fullName = text(body, "full_name", 180);
  const email = text(body, "email", 320).toLowerCase();
  const provinceId = text(body, "province_unit_id", 80);
  const districtId = text(body, "district_unit_id", 80);
  const city = text(body, "city", 120);
  const captchaToken = text(body, "captcha_token", 2048);
  if (!stageId || !office || !fullName || !email || !provinceId || !districtId || city.length < 2 || body.accept_terms !== true) {
    fail("Complete every required field and accept the Central Cabinet Terms & Conditions.");
  }
  if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Enter a valid full name and email address.");

  const { data: stage, error: stageError } = await ADMIN.from("jlsc_cabinet_election_stages")
    .select("id,positions,status,opens_at,closes_at").eq("id", stageId).maybeSingle();
  if (stageError) throw stageError;
  const now = Date.now();
  if (!stage || stage.status !== "open"
      || (stage.opens_at && new Date(stage.opens_at).getTime() > now)
      || (stage.closes_at && new Date(stage.closes_at).getTime() <= now)) fail("This application phase is not currently open.", 409);
  if (!Array.isArray(stage.positions) || !stage.positions.includes(office) || !OFFICES.has(office)) fail("Select an office available in this phase.");

  const { data: units, error: unitError } = await ADMIN.from("jlsc_directory_units")
    .select("id,parent_id,name,unit_level,status,is_public").in("id", [provinceId, districtId]).limit(2);
  if (unitError) throw unitError;
  const province = units?.find((unit) => unit.id === provinceId);
  const district = units?.find((unit) => unit.id === districtId);
  if (!province || province.unit_level !== "province" || province.status !== "approved" || !province.is_public) fail("Select an approved public province or territory.");
  if (!district || district.unit_level !== "district" || district.status !== "approved" || !district.is_public) fail("Select an approved public district.");
  const { data: allUnits, error: allUnitsError } = await ADMIN.from("jlsc_directory_units")
    .select("id,parent_id").eq("status", "approved").eq("is_public", true).limit(5000);
  if (allUnitsError) throw allUnitsError;
  const parentMap = new Map((allUnits || []).map((unit) => [unit.id, unit.parent_id]));
  let parentId = district.parent_id;
  const seen = new Set<string>();
  let belongsToProvince = false;
  while (parentId && !seen.has(parentId)) {
    if (parentId === provinceId) { belongsToProvince = true; break; }
    seen.add(parentId);
    parentId = parentMap.get(parentId) || null;
  }
  if (!belongsToProvince) fail("The selected district does not belong to the selected province or territory.");

  await verifyCaptcha(captchaToken, req.headers.get("cf-connecting-ip"), req.headers.get("Origin"));
  const { data, error } = await ADMIN.from("jlsc_cabinet_election_applications").insert({
    stage_id: stageId,
    office_designation: office,
    full_name: fullName,
    email,
    province_unit_id: provinceId,
    province_name: province.name,
    district_unit_id: districtId,
    district_name: district.name,
    city,
    terms_version: TERMS_VERSION,
    terms_accepted_at: new Date().toISOString(),
    status: "submitted",
  }).select("id,stage_id,office_designation,status,submitted_at").single();
  if (error?.code === "23505") fail("An application for this office and phase has already been submitted with this email address.", 409);
  if (error) throw error;
  try {
    await ADMIN.from("jlsc_cabinet_election_events").insert({
      stage_id: stageId, application_id: data.id, event_type: "application_submitted",
      details: { office_designation: office, terms_version: TERMS_VERSION },
    });
  } catch (auditError) { console.error("Cabinet application audit insert failed", auditError); }
  return data;
}

async function adminListApplications(body: Json, exportAll = false) {
  const stageId = text(body, "stage_id", 80);
  const status = text(body, "status", 32);
  const requestedOffset = Number(body.offset);
  const offset = Number.isSafeInteger(requestedOffset)
    ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER - 500, requestedOffset))
    : 0;
  const requestedLimit = Number(body.limit) || (exportAll ? 500 : 100);
  const limit = Math.max(1, Math.min(exportAll ? 500 : 200, requestedLimit));
  let query = ADMIN.from("jlsc_cabinet_election_applications")
    .select("id,stage_id,office_designation,full_name,email,province_unit_id,province_name,district_unit_id,district_name,city,status,decision_note,reviewed_at,submitted_at,terms_version,terms_accepted_at")
    .order("submitted_at", { ascending: false }).range(offset, offset + limit - 1);
  if (stageId) query = query.eq("stage_id", stageId);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw error;
  return { rows: data || [], offset, limit };
}

async function adminSaveStage(body: Json, actorId: string) {
  const id = text(body, "id", 80);
  const slug = text(body, "slug", 100);
  const title = text(body, "title", 180);
  const order = Number(body.phase_order);
  const announcement = text(body, "announcement", 6000);
  const status = text(body, "status", 32);
  const positions = Array.isArray(body.positions) ? body.positions.map((item) => String(item).trim()).filter(Boolean) : [];
  const opensAt = text(body, "opens_at", 40) || null;
  const closesAt = text(body, "closes_at", 40) || null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || title.length < 3 || !Number.isInteger(order) || order < 1 || order > 20) fail("Enter a valid phase title, URL slug and order.");
  if (!positions.length || positions.length > 5 || positions.some((item) => !OFFICES.has(item))) fail("Choose one to five valid JLSC Central Cabinet designations.");
  if (!["draft", "announced", "open", "closed", "completed"].includes(status)) fail("Select a valid phase status.");
  if (status === "open" && (!TURNSTILE_SITE_KEY || !TURNSTILE_SECRET_KEY)) fail("Configure TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY before opening public applications.", 503);
  if (opensAt && closesAt && new Date(closesAt).getTime() <= new Date(opensAt).getTime()) fail("The closing date must be later than the opening date.");
  if (status === "open") {
    if (!await hasSelectableDistrict()) fail("Approve at least one public district under an approved province or territory before opening applications.", 503);
    let query = ADMIN.from("jlsc_cabinet_election_stages").select("id,phase_order,status");
    if (id) query = query.neq("id", id);
    const { data: otherStages, error: phaseError } = await query.limit(20);
    if (phaseError) throw phaseError;
    if ((otherStages || []).some((stage) => stage.status === "open")) fail("Close or complete the currently open phase before opening another.", 409);
    if ((otherStages || []).some((stage) => stage.phase_order < order && stage.status !== "completed")) fail("Complete every earlier phase before opening this later phase.", 409);
  }
  const payload = { slug, phase_order: order, title, positions, announcement, status, opens_at: opensAt, closes_at: closesAt, updated_by: actorId };
  const query = id
    ? ADMIN.from("jlsc_cabinet_election_stages").update(payload).eq("id", id).select("*").single()
    : ADMIN.from("jlsc_cabinet_election_stages").insert({ ...payload, created_by: actorId }).select("*").single();
  const { data, error } = await query;
  if (error?.code === "23505") fail("That phase order or URL slug is already in use.", 409);
  if (error) throw error;
  try {
    await ADMIN.from("jlsc_cabinet_election_events").insert({ actor_id: actorId, stage_id: data.id, event_type: "stage_saved", details: { status, phase_order: order } });
  } catch (auditError) { console.error("Cabinet stage audit insert failed", auditError); }
  return data;
}

async function adminReviewApplication(body: Json, actorId: string) {
  const id = text(body, "id", 80);
  const status = text(body, "status", 32);
  const note = text(body, "decision_note", 1200);
  if (!id || !["under_review", "selected", "rejected"].includes(status)) fail("Select a valid application decision.");
  if (status === "rejected" && note.length < 3) fail("Add a brief reason before rejecting an application.");
  const { data: current, error: readError } = await ADMIN.from("jlsc_cabinet_election_applications")
    .select("id,stage_id,office_designation,status").eq("id", id).maybeSingle();
  if (readError) throw readError;
  if (!current) fail("Application not found.", 404);
  if (current.status === "selected" || current.status === "rejected") fail("This application already has a final decision. Reload the list.", 409);
  const { data, error } = await ADMIN.from("jlsc_cabinet_election_applications")
    .update({ status, decision_note: note || null, reviewed_by: actorId, reviewed_at: new Date().toISOString() })
    .eq("id", id).in("status", ["submitted", "under_review"]).select("id,status,reviewed_at").maybeSingle();
  if (error?.code === "23505") fail("Another applicant is already selected for this office in this phase.", 409);
  if (error) throw error;
  if (!data) fail("Application changed while being reviewed. Reload and try again.", 409);
  try {
    await ADMIN.from("jlsc_cabinet_election_events").insert({
      actor_id: actorId, stage_id: current.stage_id, application_id: id,
      event_type: `application_${status}`, details: { office_designation: current.office_designation, note: note || null },
    });
  } catch (auditError) { console.error("Cabinet decision audit insert failed", auditError); }
  return data;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== "POST") return response({ error: "Only POST is supported." }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return response({ error: "This website is not allowed to use the JLSC election service." }, 403, origin);
  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > 20000) return response({ error: "Request is too large." }, 413, origin);
  try {
    const body = await req.json() as Json;
    const action = text(body, "action", 50);
    let result: unknown;
    if (action === "bootstrap") {
      const stages = await getPublicStages();
      result = { stages, captcha: { enabled: Boolean(TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY), site_key: TURNSTILE_SITE_KEY || null } };
    } else if (action === "options") {
      result = await publicOptions(body);
    } else if (action === "submit_application") {
      result = await submitApplication(body, req);
    } else {
      const actorId = await requireAdmin(req);
      if (action === "admin_list_stages") {
        const { data, error } = await ADMIN.from("jlsc_cabinet_election_stages").select("*").order("phase_order").limit(50);
        if (error) throw error;
        result = data || [];
      } else if (action === "admin_save_stage") {
        result = await adminSaveStage(body, actorId);
      } else if (action === "admin_list_applications") {
        result = await adminListApplications(body, false);
      } else if (action === "admin_export_applications") {
        result = await adminListApplications(body, true);
      } else if (action === "admin_review_application") {
        result = await adminReviewApplication(body, actorId);
      } else {
        fail("Unsupported action.");
      }
    }
    return response({ ok: true, data: result }, 200, origin);
  } catch (error) {
    const status = Number((error as { status?: number })?.status) || 400;
    console.error("JLSC Cabinet Elections error", error);
    return response({ error: error instanceof Error ? error.message : "The election request failed." }, status, origin);
  }
});
